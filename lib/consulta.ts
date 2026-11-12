import type { Lancamento, StatusKey, FonteKey } from "./data";
import { norm, STATUS, FONTES, apelidar } from "./data";
import type { Sessao } from "./auth";

export type Filtros = {
  fonte: FonteKey | "";
  periodo: string; // "yyyy-mm" | "3m" | "6m" | "todos"
  supervisor: string;
  vendedor: string;
  status: StatusKey | "";
  q: string;
  pagina: number;
};

export function lerFiltros(sp: Record<string, string | string[] | undefined>, mesPadrao: string): Filtros {
  const s = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || "";
  const fonte = s("fonte") as FonteKey;
  const status = s("status") as StatusKey;
  return {
    fonte: fonte in FONTES ? fonte : "",
    periodo: s("periodo") || mesPadrao,
    supervisor: norm(s("supervisor")),
    vendedor: s("vendedor"),
    status: status in STATUS ? status : "",
    q: s("q").trim(),
    pagina: Math.max(1, Number(s("pagina")) || 1),
  };
}

/** O que o usuário pode ver: master vê tudo; supervisor só os seus. */
export function visiveis(todos: Lancamento[], s: Sessao) {
  if (s.perfil === "master") return todos;
  const meus = new Set(s.supervisores.map(apelidar));
  // supervisores não veem o vitalício (PIM e Individual)
  return todos.filter((l) => meus.has(l.supervisor) && l.fonte !== "vit_pim" && l.fonte !== "vit_ind");
}

/** Mesma regra para as outras telas (confirmação, inadimplência): só os supervisores do usuário. */
export function daEquipe<T extends { supervisor: string }>(todos: T[], s: Sessao): T[] {
  if (s.perfil === "master" || s.perfil === "cobranca") return todos; // cobrança vê todas as equipes
  const meus = new Set(s.supervisores.map(apelidar));
  return todos.filter((l) => meus.has(l.supervisor));
}

export function mesesAtras(n: number) {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - (n - 1));
  return d.toISOString().slice(0, 7);
}

export function filtrarPeriodo<T extends { mes: string }>(lista: T[], periodo: string): T[] {
  if (periodo === "todos") return lista;
  if (periodo === "3m" || periodo === "6m" || periodo === "12m") {
    const ini = mesesAtras(Number(periodo.replace("m", "")));
    return lista.filter((l) => l.mes >= ini);
  }
  return lista.filter((l) => l.mes === periodo);
}

export function aplicar(lista: Lancamento[], f: Filtros, ignorar: (keyof Filtros)[] = []) {
  const usa = (k: keyof Filtros) => !ignorar.includes(k);
  let r = lista;
  if (usa("fonte") && f.fonte) r = r.filter((l) => l.fonte === f.fonte);
  if (usa("periodo")) r = filtrarPeriodo(r, f.periodo);
  if (usa("supervisor") && f.supervisor) r = r.filter((l) => l.supervisor === f.supervisor);
  if (usa("vendedor") && f.vendedor) r = r.filter((l) => l.vendedor === f.vendedor);
  if (usa("status") && f.status) r = r.filter((l) => l.status === f.status);
  if (usa("q") && f.q) {
    const q = norm(f.q);
    const qd = f.q.replace(/\D/g, "");
    r = r.filter(
      (l) =>
        norm(l.cliente).includes(q) ||
        norm(l.contrato).includes(q) ||
        norm(l.vendedor).includes(q) ||
        norm(l.empresa).includes(q) ||
        (qd.length >= 4 && l.cpf.replace(/\D/g, "").includes(qd)),
    );
  }
  return r;
}

export type Resumo = {
  qtd: number;
  valor: number;
  valorPago: number;
  porStatus: Record<StatusKey, { qtd: number; valor: number }>;
};

export function resumir(lista: Lancamento[]): Resumo {
  const porStatus = Object.fromEntries(
    (Object.keys(STATUS) as StatusKey[]).map((k) => [k, { qtd: 0, valor: 0 }]),
  ) as Resumo["porStatus"];
  let valor = 0,
    valorPago = 0;
  for (const l of lista) {
    valor += l.valor;
    valorPago += l.valorPago;
    porStatus[l.status].qtd++;
    porStatus[l.status].valor += l.valor;
  }
  return { qtd: lista.length, valor, valorPago, porStatus };
}

export type LinhaRanking = {
  chave: string;
  nome: string;
  supervisor: string;
  qtd: number;
  valor: number;
  valorPago: number;
  pendente: number; // a pagar + auditoria
  problemas: number; // retido + cancelado + estorno
};

export function ranking(lista: Lancamento[], por: "vendedor" | "supervisor"): LinhaRanking[] {
  const m = new Map<string, LinhaRanking>();
  for (const l of lista) {
    const chave = por === "vendedor" ? l.vendedor : l.supervisor;
    let x = m.get(chave);
    if (!x) {
      x = { chave, nome: chave, supervisor: l.supervisor, qtd: 0, valor: 0, valorPago: 0, pendente: 0, problemas: 0 };
      m.set(chave, x);
    }
    x.qtd++;
    x.valor += l.valor;
    x.valorPago += l.valorPago;
    if (l.status === "programado" || l.status === "auditoria") x.pendente++;
    if (l.status === "retido" || l.status === "cancelado" || l.status === "estorno") x.problemas++;
  }
  return [...m.values()].sort((a, b) => b.valor - a.valor);
}

export function mesesDisponiveis(lista: Lancamento[]) {
  const s = new Set<string>();
  for (const l of lista) if (l.mes) s.add(l.mes);
  const hoje = new Date().toISOString().slice(0, 7);
  return [...s].filter((m) => m <= hoje).sort().reverse();
}
