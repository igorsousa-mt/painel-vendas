import Link from "next/link";
import { exigirTela } from "@/lib/auth";
import { getDados, apelidar, garantirApelidos } from "@/lib/data";
import { getPimGeral } from "@/lib/pimGeral";
import { getVencimentos } from "@/lib/hapvidaVenc";
import { getProducao } from "@/lib/producao";
import { inadVencimentos, baseDoReg, VENC_DESDE, praca50 } from "@/lib/inadVenc";
import { codigoPraca } from "@/lib/pracas";
import { daEquipe, filtrarPeriodo, multi, um, montarLink } from "@/lib/consulta";
import {
  inadNe, inadPimNe, inadPim, inadPericia, inadVitalicio, mesReferencia, somaMes, hoje,
  SITUACAO, BASES, type Situacao, type BaseInad, type ItemInad, type Contrato150,
} from "@/lib/cobranca";
import { brl, brlCurto, int, mesBR, titulo } from "@/lib/formato";
import Topo from "@/components/Topo";
import FiltrosForm from "@/components/FiltrosForm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const POR_PAGINA = 50;
const ORDEM: Situacao[] = ["inadimplente", "atencao", "em_dia", "completo"];
const pct = (v: number) => `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const corPct = (v: number) => (v >= 0.25 ? "var(--vermelho)" : v >= 0.12 ? "var(--amarelo)" : "var(--verde)");

// cálculo pesado: guarda por base de dados (troca a cada atualização das planilhas)
// itens3: a mesma conta só até a 3ª parcela (visão de supervisor e vendedor); perd3: comissão perdida de cada item (até a 3ª), para todos
let memo: { ref: unknown; ref2: unknown; ref3: unknown; ref4: unknown; mes: string; itens: Partial<Record<BaseInad, ItemInad[]>>; itens3?: Partial<Record<BaseInad, ItemInad[]>>; perd3?: Map<string, number>; pctVend?: Map<string, number>; p150?: Map<string, Contrato150> } | null = null;

function Selo({ s }: { s: Situacao }) {
  const st = SITUACAO[s];
  return (
    <span className={`selo c-${st.cor}`} title={st.ajuda}>
      <i className={`dot d-${st.cor}`} />
      {st.label}
    </span>
  );
}

type Linha = { nome: string; sup: string; aval: number; inad: number; aten: number; aberto: number; recebido: number };
function agrupar(ls: ItemInad[], chave: (i: ItemInad) => string) {
  const m = new Map<string, Linha>();
  for (const i of ls) {
    const k = chave(i);
    const x = m.get(k) || m.set(k, { nome: k, sup: i.supervisor, aval: 0, inad: 0, aten: 0, aberto: 0, recebido: 0 }).get(k)!;
    if (i.avaliado) {
      x.aval++;
      if (i.situacao === "inadimplente") x.inad++;
    }
    if (i.situacao === "atencao") x.aten++;
    x.aberto += i.emAberto;
    x.recebido += i.recebido;
  }
  return [...m.values()];
}

export default async function Inadimplencia({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sessao = await exigirTela("inadimplencia");
  const spTodos = await searchParams;
  const sp = um(spTodos); // filtros de uma opção; os de várias usam multi(spTodos.x)
  // apelidos antes do PIM Fortaleza (quando o painel liga pelo snapshot, eles ainda não foram lidos)
  const [dados, pimNe, , venc, prod] = await Promise.all([getDados(), getPimGeral(), garantirApelidos(), getVencimentos(), getProducao()]);
  const master = sessao.perfil === "master";
  const eVend = sessao.perfil === "vendedor";
  // supervisor e vendedor: só até a 3ª parcela (master, gerente e cobrança veem tudo); comissão perdida aparece para todos
  const restrito = eVend || sessao.perfil === "supervisor";
  const ref = mesReferencia();

  // Relatórios de Vencimento da Hapvida (quando o robô já rodou): Individual, PIM e Individual SP a partir de jan/25
  // saem deles; o que entrou antes continua pelas planilhas de antes.
  const comVenc = new Set(venc.regs.map(baseDoReg));
  const fontes = { vend: prod.vend, contratos150: dados.contratos150, pimInfo: dados.pimInfo, periciaInfo: dados.periciaInfo, pimNe: pimNe.lista, apelidar };
  const juntar = (antigos: Partial<Record<BaseInad, ItemInad[]>>, ate: number) => {
    if (!comVenc.size) return antigos;
    const novos = inadVencimentos(venc.regs, fontes, ref, ate);
    const out = { ...antigos };
    for (const b of comVenc) out[b] = [...(antigos[b] || []).filter((i) => i.mes < VENC_DESDE), ...novos.filter((i) => i.base === b)];
    return out;
  };
  if (!memo || memo.ref !== dados || memo.ref2 !== pimNe || memo.ref3 !== venc || memo.ref4 !== prod || memo.mes !== ref) {
    memo = {
      ref: dados,
      ref2: pimNe,
      ref3: venc,
      ref4: prod,
      mes: ref,
      itens: juntar({
        ne: inadNe(dados.contratos150, ref),
        pim_ne: inadPimNe(pimNe.lista, ref).map((i) => ({ ...i, supervisor: apelidar(i.supervisor) })),
        pim: inadPim(dados.pimInfo, ref),
        pericia: inadPericia(dados.periciaInfo, ref),
        vitalicio: inadVitalicio(dados.pimInfo, dados.lancamentos.filter((l) => l.fonte === "vit_pim"), ref),
      }, 4),
    };
  }
  if (!memo.itens3) {
    memo.itens3 = juntar({
      ne: inadNe(dados.contratos150, ref, 3),
      pim_ne: inadPimNe(pimNe.lista, ref, 3).map((i) => ({ ...i, supervisor: apelidar(i.supervisor) })),
      pim: inadPim(dados.pimInfo, ref, 3),
      pericia: inadPericia(dados.periciaInfo, ref, 3),
    }, 3);
    memo.perd3 = new Map(Object.values(memo.itens3).flatMap((ls) => (ls || []).map((i) => [i.id, i.emAberto * 0.5] as [string, number])));
  }
  const fonte = restrito ? memo.itens3! : memo.itens;
  // supervisor e gerente não veem o vitalício
  const bases = (Object.keys(BASES) as BaseInad[]).filter((b) => master || b !== "vitalicio");
  const meus = Object.fromEntries(bases.map((b) => [b, daEquipe(fonte[b] || [], sessao)])) as Record<BaseInad, ItemInad[]>;
  // origem: vazio = Individual + PIM Fortaleza + PIM SP + Individual SP juntos (o vitalício só aparece escolhendo a origem)
  const origens = bases.filter((b) => meus[b].length);
  const origensSel = multi(spTodos.origem).filter((o): o is BaseInad => bases.includes(o as BaseInad));
  const origem = origensSel.length === 1 ? origensSel[0] : ""; // uma origem só: textos e colunas dela
  const incluidas: BaseInad[] = origensSel.length ? origensSel : (["ne", "pim_ne", "pim", "pericia"] as BaseInad[]).filter((b) => bases.includes(b));
  const todos = incluidas.flatMap((b) => meus[b] || []);
  const base: BaseInad | "todas" = origem || "todas";
  const B = origem
    ? BASES[origem]
    : { label: incluidas.map((b) => BASES[b].curto).join(", "), curto: origensSel.length ? incluidas.map((b) => BASES[b].curto).join(" + ") : "Geral", unidade: "clientes" };
  const tem = (b: BaseInad) => incluidas.includes(b);

  const f = {
    periodo: multi(spTodos.periodo).length ? multi(spTodos.periodo) : ["12m"],
    supervisor: multi(spTodos.supervisor),
    vendedor: multi(spTodos.vendedor),
    status: multi(spTodos.status).filter((x): x is Situacao => x in SITUACAO),
    q: (sp.q || "").trim(),
    pagina: Math.max(1, Number(sp.pagina) || 1),
  };
  const link = (muda: Record<string, string | number | string[]>) =>
    montarLink("/inadimplencia", { origem: origensSel, periodo: f.periodo, supervisor: f.supervisor, vendedor: f.vendedor, status: f.status, q: f.q, ...muda });
  const filtrar = (ls: ItemInad[], ignorar: string[] = []) => {
    let r = ignorar.includes("periodo") ? ls : filtrarPeriodo(ls, f.periodo);
    if (!ignorar.includes("supervisor") && f.supervisor.length) r = r.filter((i) => f.supervisor.includes(i.supervisor));
    if (!ignorar.includes("vendedor") && f.vendedor.length) r = r.filter((i) => f.vendedor.includes(i.vendedor));
    if (!ignorar.includes("q") && f.q) {
      const q = f.q.toUpperCase();
      r = r.filter((i) => i.cliente.toUpperCase().includes(q) || i.codigo.toUpperCase().includes(q) || i.vendedor.toUpperCase().includes(q));
    }
    return r;
  };

  const mesAtual = hoje().slice(0, 7);
  const meses = [...new Set(todos.map((i) => i.mes).filter(Boolean))].sort().reverse();
  const periodos = [
    { valor: "12m", rotulo: "Últimos 12 meses" },
    { valor: "6m", rotulo: "Últimos 6 meses" },
    { valor: "3m", rotulo: "Últimos 3 meses" },
    { valor: "todos", rotulo: "Todo o histórico" },
    ...meses.slice(0, 24).map((m) => ({ valor: m, rotulo: `${mesBR(m)}${m === mesAtual ? " (este mês)" : ""}` })),
  ];
  const supervisoresLista = [...new Set(todos.map((i) => i.supervisor).filter(Boolean))].sort();
  const mostrarSup = master || supervisoresLista.length > 1;
  const todosVend = [...new Set(filtrar(todos, ["vendedor", "q"]).map((i) => i.vendedor).filter(Boolean))].sort();
  const vendedores = todosVend; // a busca do filtro dá conta de listas grandes

  const doFiltro = filtrar(todos);
  const avaliados = doFiltro.filter((i) => i.avaliado);
  const inad = avaliados.filter((i) => i.situacao === "inadimplente");
  const taxa = avaliados.length ? inad.length / avaliados.length : 0;
  const por = Object.fromEntries(ORDEM.map((k) => [k, { qtd: 0, aberto: 0 }])) as Record<Situacao, { qtd: number; aberto: number }>;
  for (const i of doFiltro) {
    por[i.situacao].qtd++;
    por[i.situacao].aberto += i.emAberto;
  }
  const emAberto = por.inadimplente.aberto + por.atencao.aberto;
  const so1 = doFiltro.filter((i) => i.situacao === "inadimplente" && i.ultima === 1).length;
  const travada = doFiltro.reduce((a, i) => a + i.comissaoTravada, 0);
  // comissão perdida: o que o vendedor deixa de receber na 2ª e 3ª parcela que não entraram, pelo % de cada contrato
  //   Individual: pela Pgtos 150% (quem é 100% já recebeu tudo na 1ª e não perde nada; quem é 50% perde o VALOR 2 / VALOR 3)
  //   PIM SP e Individual SP: pelo % que o vendedor recebe nas parcelas pagas do cliente (coluna STATUS DE PGTO, ex. "PAGO 50%")
  //   PIM fora de SP: 50% da mensalidade
  if (!memo.pctVend) {
    const pct = new Map<string, number>();
    for (const [ls, tam, pre] of [[dados.pimInfo, 5, "pim|"], [dados.periciaInfo, 11, "per|"]] as const)
      for (const l of ls) {
        const m = (l.statusTexto || "").match(/PAGO\s*(\d+(?:[.,]\d+)?)\s*%/i);
        const k = pre + String(l.contrato || "").trim().toUpperCase().slice(0, tam);
        if (m && !pct.has(k)) pct.set(k, Number(m[1].replace(",", ".")) / 100);
      }
    memo.pctVend = pct;
    memo.p150 = new Map(dados.contratos150.map((c) => [c.contrato.trim().toUpperCase(), c]));
  }
  const pctVend = memo.pctVend!;
  const p150 = memo.p150!;
  const perdas = new Map<string, number>();
  const perdida = (i: ItemInad) => {
    if (i.perdaVend !== undefined) return i.perdaVend; // dos Relatórios de Vencimento: já vem pela regra do vendedor
    const ja = perdas.get(i.id);
    if (ja !== undefined) return ja;
    const ns = (i.faltando.match(/\d+/g) || []).map(Number).filter((n) => n === 2 || n === 3);
    let v = 0;
    if (ns.length) {
      if (i.base === "ne") {
        // % do contrato na Pgtos 150% (ou, sem ele, a regra da praça); quem é 100% recebe só a 1ª (já paga aqui)
        const c = p150.get(i.codigo.toUpperCase());
        if (c?.pct ? !/^100/.test(c.pct.trim()) : praca50(codigoPraca(c?.filial || ""))) v = ns.length * i.valorParcela * 0.5;
      } else if (i.base === "pericia") {
        v = 0; // Individual SP: o vendedor recebe só a 1ª
      } else if (i.base === "pim") {
        const k = i.base === "pim" ? "pim|" + i.codigo.toUpperCase().slice(0, 5) : "per|" + i.codigo.toUpperCase().slice(0, 11);
        v = ns.length * i.valorParcela * (pctVend.get(k) ?? 0.5);
      } // PIM fora de SP: 100% só da 1ª (paga na adesão), sem perda
    }
    perdas.set(i.id, v);
    return v;
  };
  const perdidaTotal = doFiltro.reduce((a, i) => a + perdida(i), 0);

  // lista: sem filtro de situação, mostra só inadimplentes e atenção
  const lista = (f.status.length ? doFiltro.filter((i) => f.status.includes(i.situacao)) : doFiltro.filter((i) => i.situacao === "inadimplente" || i.situacao === "atencao"))
    .sort((a, b) => ORDEM.indexOf(a.situacao) - ORDEM.indexOf(b.situacao) || b.emAberto - a.emAberto);
  const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const pagina = Math.min(f.pagina, totalPaginas);
  const itens = lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const agruparPorSup = mostrarSup && !f.supervisor.length && !f.vendedor.length;
  const rank = f.vendedor.length === 1
    ? []
    : agrupar(doFiltro, (i) => (agruparPorSup ? i.supervisor : i.vendedor))
        .filter((r) => r.aval || r.aten)
        .sort((a, b) => b.aberto - a.aberto || b.inad - a.inad);

  // por mês de entrada
  const porMes = agrupar(avaliados, (i) => i.mes).sort((a, b) => a.nome.localeCompare(b.nome)).slice(-18);
  const maxPct = Math.max(0.1, ...porMes.map((m) => (m.aval ? m.inad / m.aval : 0)));

  const vit = base === "vitalicio";
  const rotAberto = base === "ne" || base === "pim_ne" ? "Mensalidades em aberto" : vit ? "Vitalício perdido por mês" : base === "todas" ? "Em aberto" : "Deixou de receber";
  const subAberto =
    base === "ne" || base === "pim_ne"
      ? "valor das parcelas do cliente que não entraram"
      : vit
        ? "4% da parcela de cada empresa sem vitalício"
        : base === "todas"
          ? "mensalidades do Individual e PIM Fortaleza + comissão do SP que não entrou"
          : "comissão da empresa nas parcelas que não entraram";
  const colAberto = base === "ne" || base === "pim_ne" ? "Em aberto" : vit ? "Por mês" : base === "todas" ? "Em aberto" : "Deixou de receber";

  return (
    <>
      <Topo sessao={sessao} ativo="inadimplencia" />
      <main>
        {dados.erros.map((e) => <div key={e} className="aviso erro">{e}</div>)}
        {master && pimNe.erro && <div className="aviso">{pimNe.erro}</div>}

        <div className="secao-titulo" style={{ marginTop: 0 }}>
          <h2>Inadimplência{origensSel.length ? ` · ${B.curto}` : ""}</h2>
          <span className="muted small">referência {mesBR(ref)} (último mês fechado) · {B.label}</span>
        </div>

        <div className="card card-pad">
          <FiltrosForm
            rota="/inadimplencia"
            manter={[]}
            origens={origens.map((b) => ({ valor: b, rotulo: BASES[b].curto }))}
            rotuloStatus="Situação"
            periodos={periodos}
            periodoPadrao="Últimos 12 meses"
            supervisores={mostrarSup ? supervisoresLista.map((s) => ({ valor: s, rotulo: titulo(s) })) : null}
            vendedores={vendedores.map((v) => ({ valor: v, rotulo: titulo(v) }))}
            status={ORDEM.map((k) => ({ valor: k, rotulo: SITUACAO[k].label }))}
            valores={{ periodo: f.periodo, supervisor: f.supervisor, vendedor: f.vendedor, status: f.status, q: f.q, origem: origensSel }}
          />
        </div>

        <div className={vit ? "kpis" : "kpis kpis-5"}>
          <div className="card kpi">
            <div className="rot">Taxa de inadimplência</div>
            <div className="val num" style={{ color: corPct(taxa) }}>{pct(taxa)}</div>
            <div className="sub">
              {int(inad.length)} de {int(avaliados.length)} {B.unidade}
              {vit ? " que já deveriam estar no vitalício" : ` com entrada até ${mesBR(somaMes(ref, -2))}`}
            </div>
          </div>
          <div className="card kpi">
            <div className="rot">{rotAberto}</div>
            <div className="val num" style={{ color: emAberto ? "var(--vermelho)" : undefined }}>{brlCurto(emAberto)}</div>
            <div className="sub">{subAberto}</div>
          </div>
          {!vit && (
            <div className="card kpi">
              <div className="rot">Comissão perdida</div>
              <div className="val num" style={{ color: perdidaTotal ? "var(--vermelho)" : undefined }}>{brlCurto(perdidaTotal)}</div>
              <div className="sub">{eVend ? "sua comissão na 2ª e 3ª parcela que não entraram" : "comissão dos vendedores na 2ª e 3ª parcela que não entraram"}</div>
            </div>
          )}
          <div className="card kpi">
            <div className="rot">{vit ? "Sem vitalício lançado" : "Pararam na 1ª parcela"}</div>
            <div className="val num">{int(vit ? por.inadimplente.qtd : so1)}</div>
            <div className="sub">{vit ? `nada em ${mesBR(somaMes(ref, -1))} nem em ${mesBR(ref)}` : "pagaram só a 1ª e nada depois"}</div>
          </div>
          <div className="card kpi">
            <div className="rot">{tem("ne") ? "Em atenção · comissão travada" : "Em atenção"}</div>
            <div className="val num" style={{ color: "var(--amarelo)" }}>{int(por.atencao.qtd)}</div>
            <div className="sub">
              {tem("ne") ? `${brl(travada)} de 2ª/3ª do vendedor (Individual) que não sai` : `falta só a parcela de ${mesBR(ref)}`}
            </div>
          </div>
        </div>

        <div className="status-grid">
          {ORDEM.filter((k) => !vit || k !== "completo").map((k) => {
            const st = SITUACAO[k];
            const ativo = f.status.length === 1 && f.status[0] === k;
            return (
              <Link key={k} href={link({ status: ativo ? [] : [k] })} className={`st-card ${ativo ? "ativo" : ""}`} title={st.ajuda}>
                <div className="t"><i className={`dot d-${st.cor}`} />{st.label}</div>
                <div className="n num">{int(por[k].qtd)}</div>
                <div className="v num">{por[k].aberto ? brl(por[k].aberto) : B.unidade}</div>
              </Link>
            );
          })}
        </div>

        {rank.length > 0 && (
          <>
            <div className="secao-titulo">
              <h2>{agruparPorSup ? "Por supervisor" : "Por vendedor"}</h2>
              <span className="muted small">{agruparPorSup ? "clique para ver a equipe" : "clique para ver os clientes do vendedor"}</span>
            </div>
            <div className="card tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr>
                    <th>{agruparPorSup ? "Supervisor" : "Vendedor"}</th>
                    <th className="r">Avaliados</th>
                    <th className="r">Inadimpl.</th>
                    <th className="r">% inadimpl.</th>
                    <th className="r">Atenção</th>
                    <th className="r">{colAberto}</th>
                  </tr>
                </thead>
                <tbody>
                  {rank.slice(0, 100).map((r) => {
                    const p = r.aval ? r.inad / r.aval : 0;
                    return (
                      <tr key={r.nome}>
                        <td className="lead">
                          <Link className="nome" href={agruparPorSup ? link({ supervisor: [r.nome], vendedor: [] }) : link({ vendedor: [r.nome] })}>
                            {titulo(r.nome || "(sem nome)")}
                          </Link>
                          {!agruparPorSup && mostrarSup && f.supervisor.length !== 1 && <div className="muted small">{titulo(r.sup)}</div>}
                        </td>
                        <td className="r num" data-r="Avaliados">{int(r.aval)}</td>
                        <td className="r num" data-r="Inadimpl.">{int(r.inad)}</td>
                        <td className="r num" data-r="% inadimpl." style={{ color: r.aval ? corPct(p) : undefined, fontWeight: 600 }}>{r.aval ? pct(p) : "—"}</td>
                        <td className="r num" data-r="Atenção">{int(r.aten)}</td>
                        <td className="r num" data-r="Em aberto">{brl(r.aberto)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {porMes.length > 1 && !vit && (
          <>
            <div className="secao-titulo">
              <h2>Por mês de entrada</h2>
              <span className="muted small">% dos {B.unidade} de cada mês que ficaram inadimplentes</span>
            </div>
            <div className="card card-pad">
              {porMes.map((m) => {
                const p = m.aval ? m.inad / m.aval : 0;
                return (
                  <div key={m.nome} style={{ display: "grid", gridTemplateColumns: "70px 1fr 120px", gap: 10, alignItems: "center", margin: "4px 0" }}>
                    <span className="small num">{mesBR(m.nome)}</span>
                    <span className="barra" style={{ margin: 0 }}><i style={{ width: `${(p / maxPct) * 100}%`, background: corPct(p) }} /></span>
                    <span className="small num r" style={{ textAlign: "right" }}>{pct(p)} · {int(m.inad)}/{int(m.aval)}</span>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="secao-titulo">
          <h2>{f.status.length === 1 ? SITUACAO[f.status[0]].label : f.status.length ? f.status.map((k) => SITUACAO[k].label).join(" + ") : "Inadimplentes e em atenção"}{f.vendedor.length === 1 ? ` · ${titulo(f.vendedor[0])}` : ""}</h2>
          <span className="muted small">{int(lista.length)} {B.unidade}</span>
        </div>
        <div className="card">
          {itens.length === 0 ? (
            <div className="vazio">Nenhum cliente com esses filtros.</div>
          ) : (
            <div className="tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr>
                    <th>{base === "ne" ? "Cliente / contrato" : base === "pericia" ? "Cliente / código" : base === "todas" ? "Cliente / código" : "Empresa / código"}</th>
                    <th>Vendedor</th>
                    <th>Origem</th>
                    <th>Entrada</th>
                    <th>Última parcela</th>
                    <th>Faltando</th>
                    {!eVend && <th className="r">{base === "ne" || base === "pim_ne" ? "Mensalidade" : "Parcela"}</th>}
                    {!eVend && <th className="r">{colAberto}</th>}
                    <th>Situação</th>
                    {!vit && <th className="r">Comissão perdida</th>}
                  </tr>
                </thead>
                <tbody>
                  {itens.map((i) => (
                    <tr key={i.id}>
                      <td className="lead">
                        <div className="nome">{titulo(i.cliente || "—")}</div>
                        <div className="muted small">
                          {i.codigo}
                          {i.regra ? ` · ${i.regra}` : ""}
                        </div>
                      </td>
                      <td data-r="Vendedor">
                        {titulo(i.vendedor)}
                        {mostrarSup && <div className="muted small so-pc">{titulo(i.supervisor)}</div>}
                      </td>
                      <td data-r="Origem"><span className="tag">{BASES[i.base].curto}</span></td>
                      <td className="num" data-r="Entrada">{mesBR(i.entrada)}</td>
                      <td className="num" data-r="Última parcela">{i.ultima}ª · {i.ultimoMes ? mesBR(i.ultimoMes) : "—"}</td>
                      <td data-r="Faltando">{i.faltando || "—"}</td>
                      {!eVend && <td className="r num" data-r="Parcela">{brl(i.valorParcela)}</td>}
                      {!eVend && <td className="r num" data-r="Em aberto">{brl(i.emAberto)}</td>}
                      <td data-r="Situação"><Selo s={i.situacao} /></td>
                      {!vit && <td className="r num" data-r="Comissão perdida">{perdida(i) ? brl(perdida(i)) : "—"}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {totalPaginas > 1 && (
            <div className="paginacao">
              <span className="muted">Página {pagina} de {totalPaginas}</span>
              <div className="bts">
                {pagina > 1 ? <Link href={link({ pagina: pagina - 1 })}>‹ Anterior</Link> : <span className="desab">‹ Anterior</span>}
                {pagina < totalPaginas ? <Link href={link({ pagina: pagina + 1 })}>Próxima ›</Link> : <span className="desab">Próxima ›</span>}
              </div>
            </div>
          )}
        </div>

        <div className="card card-pad" style={{ marginTop: 16 }}>
          <h3 style={{ margin: "0 0 6px" }}>Como foi calculado</h3>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
            {comVenc.size > 0 && (
              <li>
                <b>Fonte</b>: Relatórios de Vencimento da Hapvida (Individual e Empresa), de todas as praças, atualizados todo dia
                {venc.coleta?.em ? ` (último: ${new Date(venc.coleta.em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })})` : ""}. Para quem entrou a partir de {mesBR(VENC_DESDE)},
                cada parcela vem com o status da própria Hapvida (liquidada ou em aberto). Vendedor e supervisor pelo código do vendedor na base de produção.
              </li>
            )}
            <li>
              <b>Referência</b>: {mesBR(ref)}, o último mês fechado. A parcela de cada mês vence um mês depois da anterior (a 2ª no mês seguinte à entrada, e assim por diante).
              <b> Inadimplente</b>: uma parcela que venceu até {mesBR(somaMes(ref, -1))} não entrou. <b>Atenção</b>: falta só a de {mesBR(ref)}, que pode ser atraso de lançamento.
              A taxa usa só quem entrou até {mesBR(somaMes(ref, -2))}.
            </li>
            {tem("ne") && (
              <li>
                <b>Individual</b>: cada contrato vendido a partir de jan/2024. Olha a {restrito ? "2ª e 3ª" : "2ª, 3ª e 4ª"} parcela do cliente.
                <b> Em aberto</b>: mensalidade × parcelas que não entraram. <b>Comissão travada</b>: 2ª/3ª do vendedor de 50% que não sai enquanto a parcela não entrar.
              </li>
            )}
            {tem("pim_ne") && (
              <li>
                <b>PIM Fortaleza</b> (planilha COBRANÇAS PIM, separada do SP): cada empresa, pela coluna Ano/Mês. Olha a {restrito ? "2ª e 3ª parcela do cliente (Segunda e Terceira = PG)" : "2ª, 3ª e 4ª parcela do cliente (Segunda, Terceira e Quarta = PG)"}, como no Individual.
                <b> Em aberto</b>: mensalidade × parcelas que não entraram. Empresas canceladas ficam de fora.
              </li>
            )}
            {tem("pim") && (
              <li>
                <b>PIM SP</b>: cada empresa. Regra: 1ª, 2ª e 3ª 100%{restrito ? "" : ", 4ª 50%"}. Inadimplente quando parou antes da {restrito ? "3ª" : "4ª"} e não entrou nada em {mesBR(somaMes(ref, -1))} nem em {mesBR(ref)}.
                <b> Deixou de receber</b>: valor médio da parcela × % da regra, para cada parcela que faltou. Empresas sem a 1ª (sem adesão) ficam de fora.
              </li>
            )}
            {tem("pericia") && (
              <li>
                <b>Individual SP</b>: cada cliente. Até mar/26: 1ª e 2ª 100%, 6ª e 13ª 50%. A partir de abr/26: 1ª, 2ª e 3ª 100%; da 4ª em diante é vitalício e não entra.{restrito ? " Aqui conta só até a 3ª parcela." : ""}
                <b> Deixou de receber</b>: valor médio da parcela × % da regra, para cada parcela que faltou.
              </li>
            )}
            {!vit && (
              <li>
                <b>Comissão perdida</b>: a comissão que o vendedor deixa de receber nas parcelas até a 3ª que já venceram e o cliente não pagou. A 1ª só conta se não foi paga ao vendedor (sem pagamento ou "PGTO RETIDO" na Pgtos 150%). O valor é o % do vendedor sobre a parcela mostrada na tela (ex.: parcela de R$ 1.000, vendedor 50%, faltaram a 2ª e a 3ª = R$ 1.000).
                Individual: pelo % de cada contrato na Pgtos 150% ("50%" = 50% nas 3 primeiras; "100%" = só a 1ª). Contrato que não está na planilha: Fortaleza (Matriz, VH Amels, Conceito e VH Conceito), Ribeirão Preto e Minas Gerais 50% nas 3 primeiras; as outras praças, 100% só da 1ª.
                Individual SP: 100% só da 1ª (adesão). PIM SP: 50% nas 3 primeiras e na 8ª (a 1ª é paga na adesão), exceto vendedores 100% (na NDI SP aparece "PAGO" em vez de "PAGO 50%"), que recebem só a 1ª.
                PIM fora de SP: 100% só da 1ª, que é paga na adesão, então não há comissão perdida.
              </li>
            )}
            {vit && (
              <li>
                <b>Vitalício PIM</b> (só master): empresas que pagaram as 4 parcelas e já deveriam estar no vitalício, mas não têm vitalício lançado em {mesBR(somaMes(ref, -1))} nem em {mesBR(ref)}. Perdido por mês: 4% da parcela.
              </li>
            )}
          </ul>
        </div>

        <div className="rodape-info">
          <span>
            Atualizado às {dados.atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })} de{" "}
            {dados.atualizadoEm.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
          </span>
        </div>
      </main>
    </>
  );
}
