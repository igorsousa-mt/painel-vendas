import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirSessao, exigirTela } from "@/lib/auth";
import { getDados, STATUS, FONTES, type StatusKey, type FonteKey, type Lancamento } from "@/lib/data";
import { lerFiltros, visiveis, aplicar, resumir, temStatus, ranking, mesesDisponiveis, montarLink, chavePraca, verValorEstorno, type Filtros } from "@/lib/consulta";
import { rotuloPraca, ordemPraca } from "@/lib/pracas";
import { brl, brlCurto, int, dataBR, mesBR, titulo, mascararCpf } from "@/lib/formato";
import { isDemo } from "@/lib/config";
import Topo from "@/components/Topo";
import FiltrosForm from "@/components/FiltrosForm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const POR_PAGINA = 50;

async function atualizar(formData: FormData) {
  "use server";
  await exigirSessao();
  await getDados(true);
  const volta = String(formData.get("volta") || "/");
  redirect(volta.startsWith("/") ? volta : "/");
}

function href(f: Filtros, muda: Partial<Record<keyof Filtros, string | number | string[]>>) {
  return montarLink("/", { origem: ([] as string[]).concat(f.fonte).filter(Boolean), periodo: f.periodo, praca: f.praca, supervisor: f.supervisor, vendedor: f.vendedor, status: f.status, q: f.q, ...muda });
}

function Selo({ s }: { s: StatusKey }) {
  const st = STATUS[s];
  return (
    <span className={`selo c-${st.cor}`} title={st.ajuda}>
      <i className={`dot d-${st.cor}`} />
      {st.label}
    </span>
  );
}

function Parcelas({ l, so1, ate3 }: { l: Lancamento; so1?: boolean; ate3?: boolean }) {
  if (l.status === "estorno")
    // estorno: sempre as bolinhas cinzas (1, 2 e 3), em qualquer origem
    return (
      <span className="parc" title="Estorno">
        <i className="nao_prevista">1</i>
        {!so1 && <i className="nao_prevista">2</i>}
        {!so1 && <i className="nao_prevista">3</i>}
      </span>
    );
  if (l.parcelasPim) {
    // PIM SP: parcelas da empresa na aba PIM 2025/26 (verde = paga, amarelo = ainda não paga)
    // ate3: vendedor e supervisor não veem da 4ª à 7ª (o vendedor não recebe nada nelas); master e cobrança veem tudo
    const ps = l.parcelasPim
      .split(",")
      .map((x) => x.split(":") as [string, "paga" | "pendente"])
      .filter(([n]) => (!so1 || n === "1") && !(ate3 && Number(n) >= 4 && Number(n) <= 7));
    const mostra = ps.length > 6 ? ps.slice(-6) : ps;
    return (
      <span className="parc" title={ps.map(([n, st]) => `${n}ª ${st === "paga" ? "paga" : "não paga"}`).join(" · ")}>
        {ps.length > 6 && <span className="muted small">…</span>}
        {mostra.map(([n, st]) => (
          <i key={n} className={st}>{n}</i>
        ))}
      </span>
    );
  }
  if (l.fonte !== "ind_ne") return <span className="muted small">Parcela {l.parcela || "—"}</span>;
  const p1 = l.status === "pago" ? "paga" : l.status === "programado" || l.status === "auditoria" ? "pendente" : "nao_prevista";
  const t = { paga: "paga", pendente: "pendente", nao_prevista: "ainda não prevista" };
  return (
    <span className="parc" title={so1 ? `1ª ${t[p1]}` : `1ª ${t[p1]} · 2ª ${t[l.parcela2]} · 3ª ${t[l.parcela3]}`}>
      <i className={p1}>1</i>
      {!so1 && <i className={l.parcela2}>2</i>}
      {!so1 && <i className={l.parcela3}>3</i>}
    </span>
  );
}

export default async function Painel({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sessao = await exigirTela("pagamentos");
  const vvEst = verValorEstorno(sessao); // valor do estorno: só master e cobrança
  const sp = await searchParams;
  const dados = await getDados();
  const meus = visiveis(dados.lancamentos, sessao);
  const mesAtual = new Date().toISOString().slice(0, 7);
  const f = lerFiltros(sp, mesAtual);
  const master = sessao.perfil === "master";

  // opções dos filtros (calculadas sem o próprio filtro, para não "sumir" opção)
  const meses = mesesDisponiveis(meus);
  if (!meses.includes(mesAtual)) meses.unshift(mesAtual);
  // "Este mês" e os atalhos ("Últimos…", "Todo o histórico") no topo, para ninguém deixar de ver
  const periodos = [
    { valor: mesAtual, rotulo: `Este mês (${mesBR(mesAtual)})` },
    { valor: "3m", rotulo: "Últimos 3 meses" },
    { valor: "6m", rotulo: "Últimos 6 meses" },
    { valor: "12m", rotulo: "Últimos 12 meses" },
    { valor: "todos", rotulo: "Todo o histórico" },
    ...meses.filter((m) => m !== mesAtual).slice(0, 17).map((m) => ({ valor: m, rotulo: mesBR(m) })),
  ];
  const pracasLista = [...new Set(aplicar(meus, f, ["praca", "status", "q", "pagina"]).map((l) => chavePraca(l.filial)).filter(Boolean))].sort(ordemPraca);
  const baseSup = aplicar(meus, f, ["supervisor", "vendedor", "status", "q", "pagina"]);
  const supervisoresLista = [...new Set(meus.map((l) => l.supervisor).filter(Boolean))].sort();
  const mostrarSup = master || supervisoresLista.length > 1;
  const baseVend = aplicar(meus, f, ["vendedor", "status", "q", "pagina"]);
  const todosVend = [...new Set(baseVend.map((l) => l.vendedor).filter(Boolean))].sort();
  // lista muito grande deixa a página pesada: só mostra quando há poucos (ou um supervisor escolhido)
  const vendedores = todosVend; // a busca do filtro dá conta de listas grandes

  // origens escolhidas (filtro de várias)
  const fontesSel = ([] as string[]).concat(f.fonte).filter(Boolean) as FonteKey[];
  // fontes que existem para este usuário
  const porFonte = new Map<FonteKey, number>();
  for (const l of aplicar(meus, f, ["fonte", "status", "q", "pagina"])) porFonte.set(l.fonte, (porFonte.get(l.fonte) || 0) + 1);

  const semStatus = aplicar(meus, f, ["status", "pagina"]);
  const resumo = resumir(semStatus);
  const lista = f.status.length ? semStatus.filter((l) => f.status.some((s) => temStatus(l, s))) : semStatus;
  const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  const pagina = Math.min(f.pagina, totalPaginas);
  const pageItems = lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);

  const aPagar = resumo.porStatus.programado.valor + resumo.porStatus.auditoria.valor;
  const qtdAPagar = resumo.porStatus.programado.qtd + resumo.porStatus.auditoria.qtd;
  const problemas = (["retido", "cancelado", "estorno"] as StatusKey[]).reduce(
    (a, k) => ({ qtd: a.qtd + resumo.porStatus[k].qtd, valor: a.valor + resumo.porStatus[k].valor }),
    { qtd: 0, valor: 0 },
  );
  const pctPago = resumo.valor ? (resumo.valorPago / resumo.valor) * 100 : 0;
  // próximo pagamento programado (entre os "a pagar" do filtro atual)
  const proximo = semStatus
    .filter((l) => l.status === "programado" && l.dataPrevista)
    .reduce((m, l) => (!m || l.dataPrevista < m ? l.dataPrevista : m), "");

  const agruparPorSup = master && !f.supervisor.length && !f.vendedor.length;
  const rank = f.vendedor.length === 1 ? [] : ranking(semStatus, agruparPorSup ? "supervisor" : "vendedor");
  const maxRank = Math.max(1, ...rank.map((r) => r.valor));

  const urlAtual = href(f, { pagina });
  const qsExport = montarLink("", { origem: fontesSel, periodo: f.periodo, praca: f.praca, supervisor: f.supervisor, vendedor: f.vendedor, status: f.status, q: f.q }).replace(/^\?/, "");

  return (
    <>
      <Topo sessao={sessao} ativo="painel" />
      <main>
        {isDemo && (
          <div className="aviso demo">
            <b>Modo demonstração</b> — dados fictícios. Ao configurar a conta Google na Vercel, o painel passa a ler as planilhas reais.
          </div>
        )}
        {dados.erros.map((e) => (
          <div key={e} className="aviso erro">{e}</div>
        ))}
        {!master && sessao.perfil !== "vendedor" && sessao.supervisores.length === 0 && (
          <div className="aviso erro">Seu login ainda não está ligado a nenhum supervisor. Fale com o controle.</div>
        )}

        <div className="card card-pad">
          <FiltrosForm
            periodos={periodos}
            periodoPadrao={`Este mês (${mesBR(mesAtual)})`}
            pracas={pracasLista.map((p) => ({ valor: p, rotulo: rotuloPraca(p) }))}
            manter={[]}
            origens={(Object.keys(FONTES) as FonteKey[])
              .filter((k) => porFonte.has(k) || fontesSel.includes(k))
              .map((k) => ({ valor: k, rotulo: `${FONTES[k].curto} (${int(porFonte.get(k) || 0)})` }))}
            supervisores={mostrarSup ? supervisoresLista.map((s) => ({ valor: s, rotulo: titulo(s) })) : null}
            vendedores={vendedores.map((v) => ({ valor: v, rotulo: titulo(v) }))}
            status={(Object.keys(STATUS) as StatusKey[]).filter((k) => !(sessao.semEstorno && k === "estorno")).map((k) => ({ valor: k, rotulo: STATUS[k].label }))}
            valores={{ periodo: f.periodo, praca: f.praca, origem: fontesSel, supervisor: f.supervisor, vendedor: f.vendedor, status: f.status, q: f.q }}
          />
        </div>

        <div className="kpis">
          <div className="card kpi">
            <div className="rot">Lançamentos</div>
            <div className="val num">{int(resumo.qtd)}</div>
            <div className="sub">{int(new Set(semStatus.map((l) => l.vendedor)).size)} vendedores</div>
          </div>
          <div className="card kpi">
            <div className="rot">Comissão total</div>
            <div className="val num">{brlCurto(resumo.valor)}</div>
            <div className="sub num">{brl(resumo.valor)}</div>
          </div>
          <div className="card kpi">
            <div className="rot">Pago</div>
            <div className="val num" style={{ color: "var(--verde)" }}>{brlCurto(resumo.valorPago)}</div>
            <div className="barra"><i style={{ width: `${pctPago}%`, background: "var(--verde)" }} /></div>
            <div className="sub">{pctPago.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}% do total</div>
          </div>
          <div className="card kpi">
            <div className="rot">A pagar · Problemas</div>
            <div className="val num">
              <span style={{ color: "var(--azul)" }}>{brlCurto(aPagar)}</span>
            </div>
            <div className="sub">
              {int(qtdAPagar)} a pagar{proximo ? ` · próximo ${dataBR(proximo).slice(0, 5)}` : ""} · <span style={{ color: problemas.qtd ? "var(--vermelho)" : undefined }}>{int(problemas.qtd)} com problema</span>
            </div>
          </div>
        </div>

        <div className="status-grid">
          {(Object.keys(STATUS) as StatusKey[]).filter((k) => !(sessao.semEstorno && k === "estorno")).map((k) => {
            const st = STATUS[k];
            const ps = resumo.porStatus[k];
            const ativo = f.status.length === 1 && f.status[0] === k;
            return (
              <Link key={k} href={href(f, { status: ativo ? [] : [k] })} className={`st-card ${ativo ? "ativo" : ""}`} title={st.ajuda}>
                <div className="t"><i className={`dot d-${st.cor}`} />{st.label}</div>
                <div className="n num">{int(ps.qtd)}</div>
                <div className="v num">{k === "estorno" && !vvEst ? "" : brl(ps.valor)}</div>
              </Link>
            );
          })}
        </div>

        {rank.length > 0 && (
          <>
            <div className="secao-titulo">
              <h2>{agruparPorSup ? "Por supervisor" : "Por vendedor"}</h2>
              <span className="muted small">{agruparPorSup ? "clique para ver a equipe" : "clique para ver as vendas do vendedor"}</span>
            </div>
            <div className="card tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr>
                    <th>{agruparPorSup ? "Supervisor" : "Vendedor"}</th>
                    <th className="r">Lançamentos</th>
                    <th className="r">Comissão</th>
                    <th className="r">Pago</th>
                    <th className="r">A pagar</th>
                    <th className="r">Problemas</th>
                  </tr>
                </thead>
                <tbody>
                  {rank.slice(0, agruparPorSup ? 100 : 60).map((r) => (
                    <tr key={r.chave}>
                      <td className="lead">
                        <Link className="nome" href={agruparPorSup ? href(f, { supervisor: [r.chave], vendedor: [] }) : href(f, { vendedor: [r.chave] })}>
                          {titulo(r.nome || "(sem nome)")}
                        </Link>
                        {!agruparPorSup && mostrarSup && f.supervisor.length !== 1 && <div className="muted small">{titulo(r.supervisor)}</div>}
                      </td>
                      <td className="r num" data-r="Lançamentos">{int(r.qtd)}</td>
                      <td className="r num" data-r="Comissão">
                        {brl(r.valor)}
                        <span className="mini-barra so-pc"><i style={{ width: `${(r.valor / maxRank) * 100}%`, background: "var(--brand-2)" }} /></span>
                      </td>
                      <td className="r num" data-r="Pago">
                        {brl(r.valorPago)}
                        <span className="mini-barra so-pc"><i style={{ width: `${r.valor ? (r.valorPago / r.valor) * 100 : 0}%` }} /></span>
                      </td>
                      <td className="r num" data-r="A pagar">{int(r.pendente)}</td>
                      <td className="r num" data-r="Problemas" style={{ color: r.problemas ? "var(--vermelho)" : undefined }}>{int(r.problemas)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="secao-titulo">
          <h2>Lançamentos{f.vendedor.length === 1 ? ` · ${titulo(f.vendedor[0])}` : ""}</h2>
          <span className="muted small">{int(lista.length)} encontrados</span>
          <a className="small" style={{ marginLeft: "auto" }} href={`/api/exportar?${qsExport}`}>Baixar planilha (CSV)</a>
        </div>
        <div className="card">
          {pageItems.length === 0 ? (
            <div className="vazio">Nenhum lançamento com esses filtros.</div>
          ) : (
            <div className="tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Cliente / contrato</th>
                    <th>Vendedor</th>
                    <th>Origem</th>
                    <th className="r">Comissão</th>
                    <th>Status</th>
                    <th>Parcelas</th>
                    <th>Pagamento</th>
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
                          {l.repique ? " · repique" : ""}
                        </div>
                        {l.beneficiarios && l.beneficiarios.length > 1 && (
                          <details className="benef">
                            <summary>
                              Mais informações · {l.beneficiarios.length} beneficiárias
                              {` (${l.beneficiarios.filter((b) => b.repique).length} repique)`}
                            </summary>
                            <ul>
                              {l.beneficiarios.map((b) => (
                                <li key={b.codigo}>
                                  <span className={b.repique ? "tag rep" : "tag tit"}>{b.repique ? "Repique" : "Titular"}</span>
                                  <b>{titulo(b.nome)}</b>
                                  <span className="muted small">
                                    {b.codigo}
                                    {b.anterior ? ` · usuário anterior ${b.anterior}` : ""}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </td>
                      <td data-r="Vendedor">
                        {titulo(l.vendedor)}
                        {mostrarSup && <div className="muted small so-pc">{titulo(l.supervisor)}</div>}
                      </td>
                      <td data-r="Origem"><span className="tag">{FONTES[l.fonte].curto}</span></td>
                      <td className="r num" data-r="Comissão">
                        {l.status === "estorno" && !vvEst ? "—" : brl(l.valor)}
                        {l.percentual && <div className="muted small">{l.percentual}</div>}
                      </td>
                      <td data-r="Status"><Selo s={l.status} /></td>
                      <td data-r="Parcelas"><Parcelas l={l} so1={sessao.soParcela1} ate3={!vvEst} /></td>
                      <td className="num" data-r="Pagamento">
                        {l.dataPgto ? (
                          dataBR(l.dataPgto)
                        ) : l.dataPrevista ? (
                          <span className="previsto" title="Pagamento programado">previsto {dataBR(l.dataPrevista)}</span>
                        ) : (
                          "—"
                        )}
                      </td>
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
                {pagina > 1 ? <Link href={href(f, { pagina: pagina - 1 })}>‹ Anterior</Link> : <span className="desab">‹ Anterior</span>}
                {pagina < totalPaginas ? <Link href={href(f, { pagina: pagina + 1 })}>Próxima ›</Link> : <span className="desab">Próxima ›</span>}
              </div>
            </div>
          )}
        </div>

        <div className="rodape-info">
          <span>
            Atualizado às{" "}
            {dados.atualizadoEm.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })} de{" "}
            {dados.atualizadoEm.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}
          </span>
          <form action={atualizar}>
            <input type="hidden" name="volta" value={urlAtual} />
            <button className="btn sec" type="submit" style={{ height: 32 }}>Atualizar agora</button>
          </form>
        </div>
      </main>
    </>
  );
}

const TRIVIAL = new Set(["PROGRAMADO", "REALIZADA", "PAGO", "EMPRESA", "REPIQUE", "RECEBIDO", "AG. LIB. AUDITORIA", "CANCELADA", "CANCELADO"]);

function norm2(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toUpperCase();
}
