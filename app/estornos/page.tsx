import Link from "next/link";
import { exigirTela } from "@/lib/auth";
import { getDados, FONTES, type FonteKey, type Lancamento, type StatusKey } from "@/lib/data";
import { lerFiltros, visiveis, aplicar, mesesDisponiveis, mesesAtras, montarLink, chavePraca, multi, verValorEstorno, type Filtros } from "@/lib/consulta";
import { rotuloPraca, ordemPraca } from "@/lib/pracas";
import { brl, brlCurto, int, dataBR, mesBR, titulo, mascararCpf } from "@/lib/formato";
import Topo from "@/components/Topo";
import FiltrosForm from "@/components/FiltrosForm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const POR_PAGINA = 50;
const MIN_VENDAS = 5; // para entrar no "menos estornos" (quem quase não vendeu não conta)
// comissão que o vendedor gerou (base para o % de estorno)
const GERADA = new Set<StatusKey>(["pago", "programado", "auditoria", "retido"]);
type Ordem = "valor" | "qtd" | "taxa" | "nome";

type Extra = { origem: FonteKey[]; ordem: Ordem; todos: boolean };

function href(f: Filtros, x: Extra, muda: Record<string, string | number | string[] | boolean> = {}) {
  const v: Record<string, string | number | string[] | undefined> = {
    periodo: f.periodo,
    praca: f.praca,
    origem: x.origem,
    supervisor: f.supervisor,
    vendedor: f.vendedor,
    q: f.q,
    ordem: x.ordem === "valor" ? "" : x.ordem,
    todos: x.todos ? "1" : "",
    pagina: f.pagina,
  };
  for (const [k, val] of Object.entries(muda)) v[k] = typeof val === "boolean" ? (val ? "1" : "") : val;
  return montarLink("/estornos", v);
}

type LinhaVend = { nome: string; supervisor: string; qtdEst: number; valorEst: number; vendas: number; comissao: number };
const taxa = (r: { valorEst: number; comissao: number }) => (r.comissao ? r.valorEst / r.comissao : r.valorEst ? Infinity : 0);
const pct = (t: number) => (t === Infinity ? "—" : `${(t * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`);
const valorEst = (l: Lancamento) => Math.abs(l.valor);

function porChave(lista: Lancamento[], chave: (l: Lancamento) => string) {
  const m = new Map<string, LinhaVend>();
  for (const l of lista) {
    const k = chave(l);
    let x = m.get(k);
    if (!x) m.set(k, (x = { nome: k, supervisor: l.supervisor, qtdEst: 0, valorEst: 0, vendas: 0, comissao: 0 }));
    if (l.status === "estorno") {
      x.qtdEst++;
      x.valorEst += valorEst(l);
    } else if (GERADA.has(l.status)) {
      x.vendas++;
      x.comissao += l.valor;
    }
  }
  return [...m.values()].filter((x) => x.qtdEst || x.vendas);
}

export default async function Estornos({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sessao = await exigirTela("estornos");
  const sp = await searchParams;
  const dados = await getDados();
  // gerente de cobrança vê os estornos como o master (todas as equipes)
  const comoMaster = sessao.perfil === "master" || sessao.perfil === "cobranca";
  const meus = visiveis(dados.lancamentos, comoMaster ? { ...sessao, perfil: "master" } : sessao);
  const mesAtual = new Date().toISOString().slice(0, 7);
  const f = lerFiltros(sp, "12m");
  const s1 = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) || "";
  const x: Extra = {
    origem: multi(sp.origem).filter((o): o is FonteKey => o in FONTES),
    ordem: (["valor", "qtd", "taxa", "nome"].includes(s1("ordem")) ? s1("ordem") : "valor") as Ordem,
    todos: s1("todos") === "1",
  };
  const master = comoMaster;
  // valor do estorno: só master e cobrança (é o que a Hapvida cobra da empresa, não a comissão do vendedor); os outros veem a quantidade
  const vv = verValorEstorno(sessao);
  const medida = (p: { qtd: number; valor: number }) => (vv ? p.valor : p.qtd);
  const comOrigem = (l: Lancamento[]) => (x.origem.length ? l.filter((i) => x.origem.includes(i.fonte)) : l);
  const filtra = (ignorar: (keyof Filtros)[]) => comOrigem(aplicar(meus, f, ["status", "pagina", ...ignorar]));

  // opções dos filtros
  const meses = mesesDisponiveis(meus);
  const periodos = [
    { valor: "12m", rotulo: "Últimos 12 meses" },
    { valor: "6m", rotulo: "Últimos 6 meses" },
    { valor: "3m", rotulo: "Últimos 3 meses" },
    { valor: "todos", rotulo: "Todo o histórico" },
    ...meses.slice(0, 24).map((m) => ({ valor: m, rotulo: m === mesAtual ? `Este mês (${mesBR(m)})` : mesBR(m) })),
  ];
  const pracasLista = [...new Set(filtra(["praca"]).filter((l) => l.status === "estorno").map((l) => chavePraca(l.filial)).filter(Boolean))].sort(ordemPraca);
  const origensLista = (Object.keys(FONTES) as FonteKey[]).filter((k) => meus.some((l) => l.fonte === k && l.status === "estorno"));
  const supervisoresLista = [...new Set(meus.map((l) => l.supervisor).filter(Boolean))].sort();
  const mostrarSup = master || supervisoresLista.length > 1;
  const vendedoresLista = [...new Set(filtra(["vendedor", "q"]).map((l) => l.vendedor).filter(Boolean))].sort();

  // números
  const base = filtra([]);
  const est = base.filter((l) => l.status === "estorno").sort((a, b) => (b.dataVenda || "").localeCompare(a.dataVenda || ""));
  const totalEst = est.reduce((s, l) => s + valorEst(l), 0);
  const comissaoGerada = base.filter((l) => GERADA.has(l.status)).reduce((s, l) => s + l.valor, 0);
  const vend = porChave(base, (l) => l.vendedor || "(sem vendedor)");
  const comEst = vend.filter((v) => v.qtdEst);
  const comVendas = vend.filter((v) => v.vendas);
  const maior = est.reduce<Lancamento | null>((m, l) => (!m || valorEst(l) > valorEst(m) ? l : m), null);
  const taxaGeral = comissaoGerada ? totalEst / comissaoGerada : 0;

  // mês a mês (últimos 12 meses, com os outros filtros)
  const ini = mesesAtras(12);
  const mesesGraf: string[] = [];
  for (let i = 11; i >= 0; i--) mesesGraf.push(mesesAtras(i + 1));
  const porMes = new Map<string, { qtd: number; valor: number }>(mesesGraf.map((m) => [m, { qtd: 0, valor: 0 }]));
  for (const l of filtra(["periodo"])) if (l.status === "estorno" && l.mes >= ini && porMes.has(l.mes)) {
    const p = porMes.get(l.mes)!;
    p.qtd++;
    p.valor += valorEst(l);
  }
  const maxMes = Math.max(1, ...[...porMes.values()].map(medida));

  // mais / menos
  const mais = [...comEst].sort((a, b) => b.valorEst - a.valorEst || b.qtdEst - a.qtdEst).slice(0, 10);
  const menos = comVendas
    .filter((v) => v.vendas >= MIN_VENDAS)
    .sort((a, b) => (vv ? taxa(a) - taxa(b) : a.qtdEst / a.vendas - b.qtdEst / b.vendas) || b.comissao - a.comissao)
    .slice(0, 10);
  const maxMais = Math.max(1, ...mais.map((v) => (vv ? v.valorEst : v.qtdEst)));

  // por supervisor
  const agruparSup = mostrarSup && f.supervisor.length !== 1 && !f.vendedor.length;
  const sups = agruparSup
    ? porChave(base, (l) => l.supervisor || "SEM SUPERVISOR")
        .map((s) => ({ ...s, vendComEst: new Set(est.filter((l) => (l.supervisor || "SEM SUPERVISOR") === s.nome).map((l) => l.vendedor)).size }))
        .sort((a, b) => b.valorEst - a.valorEst || b.qtdEst - a.qtdEst)
    : [];

  // ranking completo
  const ordenar = (a: LinhaVend, b: LinhaVend) =>
    x.ordem === "nome" ? a.nome.localeCompare(b.nome) : x.ordem === "qtd" ? b.qtdEst - a.qtdEst || b.valorEst - a.valorEst : x.ordem === "taxa" ? taxa(b) - taxa(a) || b.valorEst - a.valorEst : b.valorEst - a.valorEst || b.qtdEst - a.qtdEst;
  const rankTodos = [...vend].sort(ordenar);
  const rank = x.todos ? rankTodos : rankTodos.slice(0, 30);

  // lista
  const totalPaginas = Math.max(1, Math.ceil(est.length / POR_PAGINA));
  const pagina = Math.min(f.pagina, totalPaginas);
  const pageItems = est.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const qsExport = montarLink("", {
    periodo: f.periodo,
    praca: f.praca,
    origem: x.origem,
    supervisor: f.supervisor,
    vendedor: f.vendedor,
    q: f.q,
    status: "estorno",
  }).replace(/^\?/, "");

  const Th = ({ o, children, r = true }: { o: Ordem; children: React.ReactNode; r?: boolean }) => (
    <th className={r ? "r" : undefined}>
      <Link href={href(f, x, { ordem: o === "valor" ? "" : o, pagina: 1 })} style={{ color: x.ordem === o ? "var(--brand-2)" : "inherit", textDecoration: "none" }}>
        {children}
        {x.ordem === o ? " ▾" : ""}
      </Link>
    </th>
  );

  return (
    <>
      <Topo sessao={sessao} ativo="estornos" />
      <style>{`
        .est-duas { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
        .est-lista { list-style: none; margin: 0; padding: 4px 0; }
        .est-lista li { display: grid; grid-template-columns: 26px 1fr auto; gap: 8px; align-items: center; padding: 8px 16px; border-top: 1px solid var(--line); }
        .est-lista li:first-child { border-top: 0; }
        .est-lista .pos { font-weight: 700; color: var(--muted); font-size: 13px; text-align: center; }
        .est-lista .nome { font-weight: 600; }
        .est-lista .b { height: 4px; border-radius: 99px; background: var(--line); margin-top: 5px; overflow: hidden; }
        .est-lista .b i { display: block; height: 100%; }
        .est-cab { display: flex; align-items: baseline; gap: 8px; padding: 14px 16px 6px; }
        .est-cab h3 { margin: 0; font-size: 15px; color: var(--navy); }
        .est-graf { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 6px; align-items: end; height: 170px; padding: 16px 18px 8px; }
        .est-graf a { display: flex; flex-direction: column; justify-content: flex-end; align-items: center; height: 100%; text-decoration: none; color: inherit; gap: 4px; }
        .est-graf .barra-m { width: 100%; max-width: 44px; border-radius: 6px 6px 2px 2px; background: var(--roxo); opacity: .35; min-height: 2px; }
        .est-graf a.sel .barra-m { opacity: 1; }
        .est-graf a:hover .barra-m { opacity: .8; }
        .est-graf .v { font-size: 11px; color: var(--muted); white-space: nowrap; }
        .est-graf .m { font-size: 11px; color: var(--muted); }
        @media (max-width: 1000px) { .est-duas { grid-template-columns: 1fr; } .est-graf .v { display: none; } }
      `}</style>
      <main>
        {dados.erros.map((e) => (
          <div key={e} className="aviso erro">{e}</div>
        ))}

        <div className="card card-pad">
          <FiltrosForm
            rota="/estornos"
            semStatus
            manter={["ordem"]}
            periodos={periodos}
            periodoPadrao="Últimos 12 meses"
            pracas={pracasLista.map((p) => ({ valor: p, rotulo: rotuloPraca(p) }))}
            origens={origensLista.map((k) => ({ valor: k, rotulo: FONTES[k].curto }))}
            supervisores={mostrarSup ? supervisoresLista.map((s) => ({ valor: s, rotulo: titulo(s) })) : null}
            vendedores={vendedoresLista.map((v) => ({ valor: v, rotulo: titulo(v) }))}
            status={[]}
            valores={{ periodo: f.periodo, praca: f.praca, origem: x.origem, supervisor: f.supervisor, vendedor: f.vendedor, status: [], q: f.q }}
          />
        </div>

        <div className={vv ? "kpis kpis-5" : "kpis"}>
          {vv && (
          <div className="card kpi">
            <div className="rot">Total estornado</div>
            <div className="val num" style={{ color: "var(--roxo)" }}>{brlCurto(totalEst)}</div>
            <div className="sub num">{brl(totalEst)}</div>
          </div>
          )}
          <div className="card kpi">
            <div className="rot">Estornos</div>
            <div className="val num">{int(est.length)}</div>
            <div className="sub">{!est.length ? "nenhum no período" : vv ? `média de ${brl(totalEst / est.length)}` : "no período"}</div>
          </div>
          <div className="card kpi">
            <div className="rot">Vendedores com estorno</div>
            <div className="val num">{int(comEst.length)}</div>
            <div className="sub">de {int(comVendas.length)} com vendas no período</div>
          </div>
          {vv && (
          <>
          <div className="card kpi">
            <div className="rot">% da comissão</div>
            <div className="val num" style={{ color: taxaGeral > 0.1 ? "var(--vermelho)" : undefined }}>{pct(taxaGeral)}</div>
            <div className="barra"><i style={{ width: `${Math.min(100, taxaGeral * 100)}%`, background: "var(--roxo)" }} /></div>
            <div className="sub">estornado ÷ comissão gerada ({brlCurto(comissaoGerada)})</div>
          </div>
          <div className="card kpi">
            <div className="rot">Maior estorno</div>
            <div className="val num">{maior ? brlCurto(valorEst(maior)) : "—"}</div>
            <div className="sub">{maior ? `${titulo(maior.vendedor || "(sem vendedor)")} · ${dataBR(maior.dataVenda)}` : "—"}</div>
          </div>
          </>
          )}
        </div>

        <div className="secao-titulo">
          <h2>Mês a mês</h2>
          <span className="muted small">últimos 12 meses · clique no mês para filtrar</span>
        </div>
        <div className="card">
          <div className="est-graf">
            {mesesGraf.map((m) => {
              const p = porMes.get(m)!;
              const sel = f.periodo.includes(m) || f.periodo.includes("todos") || f.periodo.some((q) => /^\d+m$/.test(q) && m >= mesesAtras(Number(q.replace("m", ""))));
              return (
                <Link key={m} href={href(f, x, { periodo: [m], pagina: 1 })} className={sel ? "sel" : ""} title={`${mesBR(m)}: ${int(p.qtd)} estornos${vv ? ` · ${brl(p.valor)}` : ""}`}>
                  <span className="v num">{!medida(p) ? "" : vv ? brlCurto(p.valor) : int(p.qtd)}</span>
                  <span className="barra-m" style={{ height: `${(medida(p) / maxMes) * 100}%` }} />
                  <span className="m">{mesBR(m).replace(/\/20/, "/")}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {vend.length > 0 && (
          <>
            <div className="secao-titulo">
              <h2>Destaques</h2>
              <span className="muted small">no período e filtros escolhidos</span>
            </div>
            <div className="est-duas">
              <div className="card">
                <div className="est-cab">
                  <h3>🔻 Mais estornos</h3>
                  <span className="muted small">{vv ? "por valor estornado" : "por quantidade"}</span>
                </div>
                {mais.length === 0 ? (
                  <div className="vazio">Nenhum estorno no período. 🎉</div>
                ) : (
                  <ul className="est-lista">
                    {mais.map((v, i) => (
                      <li key={v.nome}>
                        <span className="pos">{i + 1}</span>
                        <div>
                          <Link className="nome" href={href(f, x, { vendedor: [v.nome], pagina: 1 })}>{titulo(v.nome)}</Link>
                          <div className="muted small">
                            {vv ? `${int(v.qtdEst)} ${v.qtdEst === 1 ? "estorno" : "estornos"} · ${pct(taxa(v))} da comissão` : `${int(v.vendas)} vendas`}
                            {mostrarSup && f.supervisor.length !== 1 ? ` · ${titulo(v.supervisor)}` : ""}
                          </div>
                          <div className="b"><i style={{ width: `${((vv ? v.valorEst : v.qtdEst) / maxMais) * 100}%`, background: "var(--roxo)" }} /></div>
                        </div>
                        <b className="num" style={{ color: "var(--roxo)" }}>{vv ? brl(v.valorEst) : `${int(v.qtdEst)} ${v.qtdEst === 1 ? "estorno" : "estornos"}`}</b>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="card">
                <div className="est-cab">
                  <h3>✅ Menos estornos</h3>
                  <span className="muted small">{vv ? "menor % da comissão" : "menos estornos por venda"} · mín. {MIN_VENDAS} vendas</span>
                </div>
                {menos.length === 0 ? (
                  <div className="vazio">Ninguém com {MIN_VENDAS}+ vendas no período.</div>
                ) : (
                  <ul className="est-lista">
                    {menos.map((v, i) => (
                      <li key={v.nome}>
                        <span className="pos">{i + 1}</span>
                        <div>
                          <Link className="nome" href={href(f, x, { vendedor: [v.nome], pagina: 1 })}>{titulo(v.nome)}</Link>
                          <div className="muted small">
                            {int(v.vendas)} vendas · {brl(v.comissao)} de comissão
                            {mostrarSup && f.supervisor.length !== 1 ? ` · ${titulo(v.supervisor)}` : ""}
                          </div>
                        </div>
                        {v.qtdEst ? (
                          <b className="num">{vv ? pct(taxa(v)) : `${int(v.qtdEst)} ${v.qtdEst === 1 ? "estorno" : "estornos"}`}</b>
                        ) : (
                          <span className="selo c-verde">sem estorno</span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </>
        )}

        {sups.length > 1 && (
          <>
            <div className="secao-titulo">
              <h2>Por supervisor</h2>
              <span className="muted small">clique para ver a equipe</span>
            </div>
            <div className="card tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr>
                    <th>Supervisor</th>
                    <th className="r">Estornos</th>
                    {vv && <th className="r">Valor estornado</th>}
                    {vv && <th className="r">% da comissão</th>}
                    <th className="r">Vendedores com estorno</th>
                  </tr>
                </thead>
                <tbody>
                  {sups.map((s) => (
                    <tr key={s.nome}>
                      <td className="lead">
                        <Link className="nome" href={href(f, x, { supervisor: [s.nome], vendedor: [], pagina: 1 })}>{titulo(s.nome)}</Link>
                      </td>
                      <td className="r num" data-r="Estornos">{int(s.qtdEst)}</td>
                      {vv && <td className="r num" data-r="Valor estornado" style={{ color: s.valorEst ? "var(--roxo)" : undefined }}>{brl(s.valorEst)}</td>}
                      {vv && <td className="r num" data-r="% da comissão" style={{ color: taxa(s) > 0.1 ? "var(--vermelho)" : undefined }}>{pct(taxa(s))}</td>}
                      <td className="r num" data-r="Vendedores com estorno">{int(s.vendComEst)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {rankTodos.length > 0 && f.vendedor.length !== 1 && (
          <>
            <div className="secao-titulo">
              <h2>Ranking de vendedores</h2>
              <span className="muted small">{int(rankTodos.length)} vendedores · clique no título da coluna para ordenar</span>
            </div>
            <div className="card tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr>
                    <Th o="nome" r={false}>Vendedor</Th>
                    <Th o="qtd">Estornos</Th>
                    {vv && <Th o="valor">Valor estornado</Th>}
                    <th className="r">Vendas</th>
                    <th className="r">Comissão gerada</th>
                    {vv && <Th o="taxa">% da comissão</Th>}
                  </tr>
                </thead>
                <tbody>
                  {rank.map((v) => (
                    <tr key={v.nome}>
                      <td className="lead">
                        <Link className="nome" href={href(f, x, { vendedor: [v.nome], pagina: 1 })}>{titulo(v.nome)}</Link>
                        {mostrarSup && f.supervisor.length !== 1 && <div className="muted small">{titulo(v.supervisor)}</div>}
                      </td>
                      <td className="r num" data-r="Estornos">{int(v.qtdEst)}</td>
                      {vv && <td className="r num" data-r="Valor estornado" style={{ color: v.valorEst ? "var(--roxo)" : undefined }}>{v.valorEst ? brl(v.valorEst) : "—"}</td>}
                      <td className="r num" data-r="Vendas">{int(v.vendas)}</td>
                      <td className="r num" data-r="Comissão gerada">{brl(v.comissao)}</td>
                      {vv && <td className="r num" data-r="% da comissão" style={{ color: taxa(v) > 0.1 ? "var(--vermelho)" : undefined }}>{v.qtdEst ? pct(taxa(v)) : "0%"}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
              {rankTodos.length > 30 && (
                <div className="paginacao">
                  <span className="muted">{x.todos ? `Mostrando todos os ${int(rankTodos.length)}` : `Mostrando 30 de ${int(rankTodos.length)}`}</span>
                  <div className="bts">
                    <Link href={href(f, x, { todos: !x.todos })}>{x.todos ? "Mostrar só os 30 primeiros" : "Mostrar todos"}</Link>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        <div className="secao-titulo">
          <h2>Estornos{f.vendedor.length === 1 ? ` · ${titulo(f.vendedor[0])}` : ""}</h2>
          <span className="muted small">{int(est.length)} encontrados</span>
          <a className="small" style={{ marginLeft: "auto" }} href={`/api/exportar?${qsExport}`}>Baixar planilha (CSV)</a>
        </div>
        <div className="card">
          {pageItems.length === 0 ? (
            <div className="vazio">Nenhum estorno com esses filtros.</div>
          ) : (
            <div className="tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Cliente / contrato</th>
                    <th>Vendedor</th>
                    <th>Origem</th>
                    <th>Praça</th>
                    {vv && <th className="r">Valor estornado</th>}
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((l) => (
                    <tr key={l.id}>
                      <td className="num" data-r="Data">{dataBR(l.dataVenda)}</td>
                      <td className="lead">
                        <div className="nome">{titulo(l.cliente || "—")}</div>
                        <div className="muted small">
                          {l.contrato}
                          {l.empresa ? ` · ${titulo(l.empresa)}` : ""}
                          {l.cpf ? ` · ${mascararCpf(l.cpf)}` : ""}
                        </div>
                      </td>
                      <td data-r="Vendedor">
                        {titulo(l.vendedor || "(sem vendedor)")}
                        {mostrarSup && <div className="muted small so-pc">{titulo(l.supervisor)}</div>}
                      </td>
                      <td data-r="Origem"><span className="tag">{FONTES[l.fonte].curto}</span></td>
                      <td data-r="Praça">{rotuloPraca(chavePraca(l.filial)) || "—"}</td>
                      {vv && <td className="r num" data-r="Valor estornado" style={{ color: "var(--roxo)", fontWeight: 600 }}>{brl(valorEst(l))}</td>}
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
                {pagina > 1 ? <Link href={href(f, x, { pagina: pagina - 1 })}>‹ Anterior</Link> : <span className="desab">‹ Anterior</span>}
                {pagina < totalPaginas ? <Link href={href(f, x, { pagina: pagina + 1 })}>Próxima ›</Link> : <span className="desab">Próxima ›</span>}
              </div>
            </div>
          )}
        </div>

        <div className="rodape-info">
          <span>
            Estorno = comissão descontada do vendedor (planilhas e Portal de Comissão da Hapvida).{vv ? " % da comissão = valor estornado ÷ comissão gerada no mesmo período." : ""}
          </span>
        </div>
      </main>
    </>
  );
}
