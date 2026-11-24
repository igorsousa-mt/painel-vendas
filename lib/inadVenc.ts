// Inadimplência pelos Relatórios de Vencimento da Hapvida (aba "Hapvida Vencimentos", robô de vencimentos).
// Cada contrato (Individual) ou empresa (PIM) traz as parcelas que venceram e se foram pagas, direto da Hapvida.
// Vendedor, supervisor e praça: pelo código do vendedor na TABELA VENDEDORES (base de produção); no PIM, que não traz
// vendedor, pela empresa na aba PIM da NDI SP (SP) ou na COBRANÇAS PIM (coluna Login, fora de SP).
import type { Lancamento } from "./data";
import type { ContratoPim } from "./pimGeral";
import type { InfoVendedor } from "./producao";
import { pagou, type RegVenc } from "./hapvidaVenc";
import { somaMes, type BaseInad, type Contrato150, type ItemInad, type Situacao } from "./cobranca";

/** Primeiro mês de cadastro que vem dos relatórios de vencimento (antes disso, a tela usa as planilhas de antes). */
export const VENC_DESDE = "2025-01";

const ord = (n: number) => n + "ª";

export type FontesVend = {
  vend: Map<string, InfoVendedor>; // código do vendedor -> nome, supervisor (já com apelido), praça
  contratos150: Contrato150[];
  pimInfo: Lancamento[]; // aba PIM da NDI SP
  periciaInfo: Lancamento[]; // aba PERICIA da NDI SP
  pimNe: ContratoPim[]; // COBRANÇAS PIM
  apelidar: (s: string) => string;
};

type Dono = { vendedor: string; codVendedor: string; supervisor: string };

/** Base da tela para cada registro: Individual / Individual SP / PIM fora de SP / PIM SP. */
export function baseDoReg(r: RegVenc): BaseInad {
  const sp = r.praca.replace(/^0+/, "") === "241";
  return r.tipo === "IND" ? (sp ? "pericia" : "ne") : sp ? "pim" : "pim_ne";
}

export function inadVencimentos(regs: RegVenc[], f: FontesVend, ref: string, ate: number): ItemInad[] {
  // donos alternativos (quando o código do vendedor não está na TABELA VENDEDORES, ou no PIM que não traz vendedor)
  const p150 = new Map(f.contratos150.map((c) => [c.contrato.toUpperCase(), c]));
  const porFamilia = new Map<string, Lancamento>();
  for (const l of f.periciaInfo) {
    const k = String(l.contrato || "").trim().toUpperCase().slice(0, 11);
    if (k && !porFamilia.has(k)) porFamilia.set(k, l);
  }
  const porEmpresaSp = new Map<string, Lancamento>();
  for (const l of f.pimInfo) {
    const k = String(l.contrato || "").trim().toUpperCase().slice(0, 5);
    if (k && (!porEmpresaSp.has(k) || (l.dataVenda || "") > (porEmpresaSp.get(k)!.dataVenda || ""))) porEmpresaSp.set(k, l);
  }
  const porLogin = new Map<string, ContratoPim>();
  for (const c of f.pimNe) if (c.login) porLogin.set(c.login.toUpperCase(), c);

  const dono = (r: RegVenc): Dono => {
    let cod = r.codVendedor;
    let nome = "";
    let sup = "";
    if (r.tipo === "IND") {
      const c = p150.get(r.codigo) || null;
      const l = porFamilia.get(r.codigo);
      nome = c?.vendedor || l?.vendedor || "";
      sup = c?.supervisor || l?.supervisor || "";
    } else {
      const l = porEmpresaSp.get(r.codigo);
      const c = porLogin.get(r.codigo);
      cod = l?.codVendedor || c?.codVendedor || "";
      nome = l?.vendedor || c?.vendedor || "";
      sup = l?.supervisor || c?.supervisor || "";
    }
    const v = cod ? f.vend.get(cod) : undefined;
    return { codVendedor: cod, vendedor: (v?.nome || nome || (cod ? `Vendedor ${cod}` : "")).toUpperCase(), supervisor: f.apelidar(v?.sup || sup || "") };
  };

  const out: ItemInad[] = [];
  for (const r of regs) {
    const mv = r.cadastro.slice(0, 7);
    if (mv < VENC_DESDE || mv > ref) continue;
    const base = baseDoReg(r);
    const antiga = mv <= "2026-03";
    const regraTab: Record<number, number> =
      base === "pim" ? { 1: 1, 2: 1, 3: 1, 4: 0.5 } : base === "pericia" ? (antiga ? { 1: 1, 2: 1, 6: 0.5, 13: 0.5 } : { 1: 1, 2: 1, 3: 1 }) : { 1: 1, 2: 1, 3: 1, 4: 1 };
    const limite = base === "pericia" && ate >= 4 ? 99 : ate; // Individual SP: na visão completa, todas as parcelas da regra
    const daRegra = Object.keys(regraTab).map(Number).filter((n) => n <= limite);
    const cancelado = r.situacao.startsWith("CANCEL");
    // situação de cada parcela: paga / não paga / sem informação
    const estado = (n: number): "paga" | "aberta" | "?" => {
      const p = r.parcelas.get(n);
      if (pagou(p)) return "paga";
      if (p) return "aberta";
      if (n === 1 && r.tipo === "PIM") return "paga"; // a 1ª do PIM é paga na adesão e não aparece no relatório
      // sem a linha do mês (o portal às vezes não devolve um mês): se uma parcela depois dela foi paga, ela também foi
      if ([...r.parcelas].some(([k, q]) => k > n && pagou(q))) return "paga";
      return cancelado ? "aberta" : "?";
    };
    const vence = (n: number) => somaMes(mv, n - 1);
    const devidas = daRegra.filter((n) => n > 1 && vence(n) <= ref);
    const faltam = devidas.filter((n) => estado(n) === "aberta");
    const inad = faltam.filter((n) => vence(n) <= somaMes(ref, -1));
    const todas = daRegra.filter((n) => n > 1).every((n) => estado(n) === "paga");
    const situacao: Situacao = inad.length ? "inadimplente" : faltam.length ? "atencao" : todas ? "completo" : "em_dia";
    const pagas = [...r.parcelas.keys(), ...(r.tipo === "PIM" ? [1] : [])].filter((n) => n <= Math.max(...daRegra) && estado(n) === "paga");
    const ultima = pagas.length ? Math.max(...pagas) : 0;
    const pu = r.parcelas.get(ultima);
    const ultimoMes = (pu?.pg || "").slice(0, 7) || (ultima ? vence(ultima) : "");
    const d = dono(r);
    if (r.tipo === "PIM" && !d.codVendedor && !d.vendedor) continue; // empresa sem vendedor nas planilhas (não dá para atribuir)
    const c = base === "ne" ? p150.get(r.codigo) : undefined;
    const emAberto = faltam.reduce((a, n) => a + r.valor * (regraTab[n] ?? 1), 0);
    const travada = base === "ne" ? faltam.filter((n) => n === 2 || n === 3).reduce((a, n) => a + (c ? (n === 2 ? c.v2 : c.v3) : r.valor * 0.5), 0) : 0;
    out.push({
      id: `${base}|${r.codigo}|${r.praca}`,
      base,
      codigo: r.codigo,
      cliente: r.nome || r.fantasia,
      vendedor: d.vendedor,
      codVendedor: d.codVendedor,
      supervisor: d.supervisor,
      entrada: mv,
      ultima,
      ultimoMes,
      faltando: faltam.map(ord).join(", "),
      situacao,
      avaliado: mv <= somaMes(ref, -2),
      valorParcela: r.valor,
      recebido: pagas.filter((n) => daRegra.includes(n) || base === "ne" || base === "pim_ne").reduce((a, n) => a + r.valor * (regraTab[n] ?? 1), 0),
      emAberto,
      comissaoTravada: travada,
      regra: base === "pericia" ? (antiga ? "Até mar/26" : "A partir de abr/26") : c?.pct,
      mes: mv,
    });
  }
  return out;
}
