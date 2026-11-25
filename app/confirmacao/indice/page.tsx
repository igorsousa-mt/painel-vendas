import { Fragment } from "react";
import Link from "next/link";
import { exigirTela } from "@/lib/auth";
import { getDados, garantirApelidos, apelidar } from "@/lib/data";
import { getProducao } from "@/lib/producao";
import { getRelatorios } from "@/lib/hapvidaRel";
import { getConfHistorico } from "@/lib/confHist";
import { daEquipe } from "@/lib/consulta";
import { int, mesBR, titulo } from "@/lib/formato";
import Topo from "@/components/Topo";
import MultiSelect from "@/components/MultiSelect";
import { rotuloPraca, ordemPraca, codigoPraca } from "@/lib/pracas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Índice de confirmação da 2ª, 3ª e 4ª parcela (Relatório de Confirmação de Parcelas por Vendedor — individual — e o mesmo por Canal — PIM —,
// do Controle de Relatórios da Hapvida).
// Mesma conta das planilhas CONFIRMAÇÃO 2ª e 3º: Usu. Conf. ÷ Usu. Novos.

const semZero = (s: string) => String(s).toUpperCase().replace(/^0+/, "");
const CANAIS = [
  { valor: "IND", rotulo: "Individual" },
  { valor: "PIM", rotulo: "PIM (empresa)" },
];
const PARCS = ["2", "3", "4"] as const;
type Parc = (typeof PARCS)[number];

type Soma = { novos: number; conf: number; contratos: number };
type Linha = { nome: string; sup: string; p: Record<Parc, Soma> };
const zero = (): Soma => ({ novos: 0, conf: 0, contratos: 0 });
const pct = (s: Soma) => (s.novos ? s.conf / s.novos : 0);
const fmtPct = (v: number) => (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const faltam = (s: Soma, meta: number) => (meta > 0 ? Math.max(0, Math.ceil((meta / 100) * s.novos - s.conf - 1e-9)) : null);
const lista = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => x.trim()).filter(Boolean);

export default async function IndiceConfirmacao({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sessao = await exigirTela("confirmacao");
  const sp = await searchParams;
  await garantirApelidos();
  const todosSup = sessao.perfil === "master" || sessao.perfil === "cobranca";
  // histórico das planilhas: só no master e na cobrança (supervisores e gerentes continuam só com o robô)
  const [rel, prod, dados, hist] = await Promise.all([
    getRelatorios(),
    getProducao(),
    getDados(),
    todosSup ? getConfHistorico() : Promise.resolve({ linhas: [], em: 0, erro: undefined as string | undefined }),
  ]);

  // supervisor de cada vendedor: TABELA VENDEDORES (produção); se não tiver, a última venda na Pagamentos
  const supPag = new Map<string, string>();
  for (const l of dados.lancamentos) if (l.codVendedor && !supPag.has(l.codVendedor)) supPag.set(l.codVendedor, l.supervisor);
  const supDe = (cod: string) => apelidar(prod.vend.get(cod)?.sup || supPag.get(cod) || "") || "SEM SUPERVISOR";
  // histórico das planilhas CONFIRMAÇÃO 2ª e 3º: só nas competências/parcelas que o robô não trouxe (sem contar duas vezes)
  const doRobo = new Set(rel.confirmacao.filter((c) => c.canal === "IND").map((c) => c.parcela + "|" + c.competencia));
  // só master e cobrança (Marina) veem o histórico; supervisores e gerentes seguem só com os meses do robô
  const histUsado = todosSup ? hist.linhas.filter((h) => !doRobo.has(h.parcela + "|" + h.competencia)) : [];
  const compsHist = new Set(histUsado.map((h) => h.competencia));
  const supHist = (cod: string, salao: string) => {
    const s = supDe(cod);
    return s !== "SEM SUPERVISOR" ? s : apelidar(salao) || s;
  };
  const linhas = daEquipe(
    [
      ...rel.confirmacao.map((c) => ({ ...c, supervisor: supDe(c.codVendedor) })),
      ...histUsado.map(({ salao, ...h }) => ({ ...h, supervisor: supHist(h.codVendedor, salao) })),
    ],
    sessao,
  );

  // ---- filtros (todos aceitam várias opções; nenhuma marcada = todas) ----
  const competencias = [...new Set(linhas.map((c) => c.competencia))].sort().reverse();
  const compsSel = lista(sp.comp).filter((c) => competencias.includes(c));
  const comps = compsSel.length ? compsSel : competencias.slice(0, 1);
  const pracasSel = new Set(lista(sp.praca).map(semZero));
  const canaisSel = new Set(lista(sp.canal).filter((c) => c === "IND" || c === "PIM"));
  const supsSel = new Set(lista(sp.sup));
  const q = (typeof sp.q === "string" ? sp.q : "").trim().toUpperCase();
  const ordem = sp.ordem === "maior" ? "maior" : "menor";

  const daComp = linhas.filter(
    (c) =>
      comps.includes(c.competencia) &&
      (!pracasSel.size || pracasSel.has(semZero(c.praca))) &&
      (!canaisSel.size || canaisSel.has(c.canal)),
  );
  // opções: as praças e supervisores que aparecem nos dados (de qualquer competência)
  const pracasDados = new Set(linhas.map((c) => semZero(c.praca)));
  const nomePraca = new Map(linhas.map((c) => [semZero(c.praca), c.nomePraca]));
  const opPracas = [...pracasDados]
    .sort(ordemPraca)
    .map((c) => ({ valor: c, rotulo: codigoPraca(c) ? rotuloPraca(c) : `${titulo(nomePraca.get(c) || c)} (${c})` }));
  const supervisores = [...new Set(linhas.filter((c) => comps.includes(c.competencia)).map((c) => c.supervisor))].sort();
  const mostrarSup = todosSup || supervisores.length > 1;
  let filtradas = supsSel.size ? daComp.filter((c) => supsSel.has(c.supervisor)) : daComp;
  if (q) filtradas = filtradas.filter((c) => c.vendedor.toUpperCase().includes(q) || c.codVendedor.includes(q));

  // metas: linha do supervisor; se não tiver, a linha PADRÃO
  const metaDe = (sup: string): Record<Parc, number> => {
    const m = rel.metas.find((x) => apelidar(x.supervisor) === sup) || rel.metas.find((x) => /PADR/.test(x.supervisor));
    return { "2": m?.meta2 || 0, "3": m?.meta3 || 0, "4": m?.meta4 || 0 };
  };
  type L = (typeof filtradas)[number];
  const somar = (ls: L[], chave: (c: L) => string) => {
    const m = new Map<string, Linha>();
    for (const c of ls) {
      const k = chave(c);
      const x = m.get(k) || m.set(k, { nome: k, sup: c.supervisor, p: { "2": zero(), "3": zero(), "4": zero() } }).get(k)!;
      const s = x.p[c.parcela];
      s.novos += c.novos;
      s.conf += c.conf;
      s.contratos += c.contratos;
    }
    return [...m.values()];
  };
  const total = somar(filtradas, () => "TOTAL")[0] || { nome: "TOTAL", sup: "", p: { "2": zero(), "3": zero(), "4": zero() } };
  const porSup = somar(filtradas, (c) => c.supervisor).sort(
    (a, b) => (a.p["2"].novos ? 0 : 1) - (b.p["2"].novos ? 0 : 1) || pct(b.p["2"]) - pct(a.p["2"]) || b.p["2"].novos - a.p["2"].novos,
  );
  // o mesmo vendedor tem um código em cada praça: junta pelo nome
  const semVenda = (l: Linha) => (l.p["2"].novos ? 0 : 1);
  const porVend = somar(filtradas, (c) => c.vendedor.toUpperCase().replace(/\s+/g, " ").trim())
    .filter((l) => PARCS.some((k) => l.p[k].novos))
    .sort(
      (a, b) =>
        semVenda(a) - semVenda(b) ||
        (ordem === "menor" ? pct(a.p["2"]) - pct(b.p["2"]) : pct(b.p["2"]) - pct(a.p["2"])) ||
        (ordem === "menor" ? pct(a.p["3"]) - pct(b.p["3"]) : pct(b.p["3"]) - pct(a.p["3"])) ||
        b.p["2"].novos - a.p["2"].novos,
    );

  // meta do total: do supervisor filtrado (ou do único da equipe); senão a PADRÃO
  const supMeta = supsSel.size === 1 ? [...supsSel][0] : supervisores.length === 1 ? supervisores[0] : "";
  const metaTotal = metaDe(supMeta);
  const temMeta = rel.metas.some((m) => m.meta2 || m.meta3 || m.meta4);

  const umaComp = comps.length === 1 ? comps[0] : "";
  const vendaDe = (parc: Parc) => (umaComp ? "vendas de " + mesBR(somaMes(umaComp, -Number(parc))) : "competências " + [...comps].sort().map(mesBR).join(", "));
  const link = (muda: Record<string, string[]>) => {
    const base: Record<string, string[]> = {
      comp: compsSel,
      praca: [...pracasSel],
      canal: [...canaisSel],
      sup: [...supsSel],
      q: q ? [String(sp.q)] : [],
      ordem: ordem === "maior" ? ["maior"] : [],
      ...muda,
    };
    const p = new URLSearchParams();
    for (const [k, vs] of Object.entries(base)) for (const v of vs) p.append(k, v);
    return `/confirmacao/indice?${p}`;
  };
  const coleta = rel.coleta;

  // cartão de uma parcela: % grande, barra com o marcador da meta e três números embaixo
  const Cartao = ({ parcela, s, meta, venda }: { parcela: string; s: Soma; meta: number; venda: string }) => {
    const p = pct(s);
    const f = faltam(s, meta);
    const bateu = meta > 0 && p * 100 >= meta;
    const cor = !meta ? "var(--navy)" : bateu ? "var(--verde)" : "var(--vermelho)";
    if (!s.novos)
      return (
        <div className="card" style={{ padding: "18px 20px" }}>
          <div style={{ fontWeight: 700, color: "var(--navy)", fontSize: 15 }}>{parcela} parcela</div>
          <div className="muted small">{venda}</div>
          <div className="muted" style={{ marginTop: 18 }}>Sem dados nesta competência.</div>
        </div>
      );
    return (
      <div className="card" style={{ padding: "18px 20px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12 }}>
          <div>
            <div style={{ fontWeight: 700, color: "var(--navy)", fontSize: 15 }}>{parcela} parcela</div>
            <div className="muted small">{venda}</div>
          </div>
          {meta > 0 && (
            <span className={"selo " + (bateu ? "c-verde" : "c-vermelho")} style={{ whiteSpace: "nowrap" }}>
              {bateu ? "Meta batida" : "Abaixo da meta"}
            </span>
          )}
        </div>
        <div className="num" style={{ fontSize: 38, fontWeight: 800, letterSpacing: -1, color: cor, margin: "10px 0 8px" }}>{fmtPct(p)}</div>
        <div style={{ position: "relative", height: 8, borderRadius: 99, background: "var(--line)" }}>
          <div style={{ width: Math.min(100, p * 100) + "%", height: "100%", borderRadius: 99, background: cor }} />
          {meta > 0 && (
            <div title={"Meta " + meta + "%"} style={{ position: "absolute", left: meta + "%", top: -4, bottom: -4, width: 2, background: "var(--navy)", borderRadius: 2 }} />
          )}
        </div>
        {meta > 0 && (
          <div className="muted small" style={{ position: "relative", height: 16, marginTop: 4 }}>
            <span style={{ position: "absolute", left: meta + "%", transform: "translateX(-50%)", whiteSpace: "nowrap" }}>meta {meta}%</span>
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
          <div>
            <div className="muted small">Vendidas</div>
            <div className="num" style={{ fontWeight: 700, fontSize: 18 }}>{int(s.novos)}</div>
          </div>
          <div>
            <div className="muted small">Confirmadas</div>
            <div className="num" style={{ fontWeight: 700, fontSize: 18 }}>{int(s.conf)}</div>
          </div>
          <div>
            <div className="muted small">{meta ? "Faltam p/ meta" : "Sem confirmar"}</div>
            <div className="num" style={{ fontWeight: 700, fontSize: 18, color: meta ? (f ? "var(--vermelho)" : "var(--verde)") : undefined }}>
              {meta ? (f ? int(f) : "✓") : int(s.novos - s.conf)}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const Celulas = ({ s, meta }: { s: Soma; meta: number }) => {
    const p = pct(s);
    const f = faltam(s, meta);
    return (
      <>
        <td className="r num" data-r="Vidas">{s.novos ? `${int(s.conf)}/${int(s.novos)}` : "—"}</td>
        <td className="r num" data-r="%">
          <span style={{ fontWeight: 600, color: s.novos ? (meta ? (p * 100 >= meta ? "var(--verde)" : "var(--vermelho)") : undefined) : "var(--muted)" }}>
            {s.novos ? fmtPct(p) : "—"}
          </span>
          {s.novos > 0 && f !== null && (
            <div className="small" style={{ color: f ? "var(--vermelho)" : "var(--verde)", fontWeight: 500 }}>{f ? `faltam ${int(f)}` : "meta ✓"}</div>
          )}
        </td>
      </>
    );
  };
  const Cabecalho = () => (
    <>
      {PARCS.map((k) => (
        <Fragment key={k}>
          <th className="r">{k}ª · vidas</th>
          <th className="r">{k}ª · %</th>
        </Fragment>
      ))}
    </>
  );

  return (
    <>
      <Topo sessao={sessao} ativo="confirmacao" />
      <main>
        <div className="fontes">
          <Link href="/confirmacao/indice" className="ativo">Índice 2ª, 3ª e 4ª</Link>
          <Link href="/confirmacao">Pagamentos ao vendedor</Link>
        </div>

        <div className="secao-titulo" style={{ marginTop: 0 }}>
          <h2>Confirmação da 2ª, 3ª e 4ª parcela</h2>
          <span className="muted small">vidas confirmadas ÷ vidas vendidas</span>
        </div>

        {!competencias.length ? (
          <div className="card card-pad vazio">
            O índice de confirmação aparece depois da próxima coleta do robô do Controle de Relatórios.
          </div>
        ) : (
          <>
            <div className="card card-pad">
              <form className="filtros filtros-indice" action="/confirmacao/indice">
                <div>
                  <label>Competência</label>
                  <MultiSelect
                    name="comp"
                    opcoes={competencias.map((c, i) => ({ valor: c, rotulo: mesBR(c) + (i === 0 ? " (atual)" : "") }))}
                    marcados={comps}
                    todos="Todas"
                  />
                </div>
                <div>
                  <label>Praças</label>
                  <MultiSelect name="praca" opcoes={opPracas} marcados={[...pracasSel]} todos="Todas" />
                </div>
                {mostrarSup && (
                  <div>
                    <label>Supervisor</label>
                    <MultiSelect name="sup" opcoes={supervisores.map((s) => ({ valor: s, rotulo: titulo(s) }))} marcados={[...supsSel]} />
                  </div>
                )}
                <div>
                  <label>Individual / PIM</label>
                  <MultiSelect name="canal" opcoes={CANAIS} marcados={[...canaisSel]} />
                </div>
                <div>
                  <label>Ordem dos vendedores</label>
                  <select name="ordem" defaultValue={ordem}>
                    <option value="menor">Menor confirmação primeiro</option>
                    <option value="maior">Maior confirmação primeiro</option>
                  </select>
                </div>
                <div>
                  <label>Buscar vendedor</label>
                  <input name="q" defaultValue={typeof sp.q === "string" ? sp.q : ""} placeholder="Nome ou código" />
                </div>
                <div className="filtrar">
                  <button className="btn" type="submit">Filtrar</button>
                  <Link className="btn-sair" href="/confirmacao/indice" style={{ height: 38, display: "inline-flex", alignItems: "center" }}>Limpar</Link>
                </div>
              </form>
              <p className="muted small" style={{ margin: "8px 2px 0" }}>
                {umaComp
                  ? `Competência ${mesBR(umaComp)}: a 2ª parcela é das vendas de ${mesBR(somaMes(umaComp, -2))}, a 3ª de ${mesBR(somaMes(umaComp, -3))} e a 4ª de ${mesBR(somaMes(umaComp, -4))}.`
                  : `Somando as competências ${[...comps].sort().map(mesBR).join(", ")}.`}{" "}
                Os números mudam ao longo do mês, conforme os clientes pagam.
                {comps.some((c) => compsHist.has(c)) && (
                  <> Meses antigos vêm do histórico das planilhas CONFIRMAÇÃO 2ª e 3º (só individual, sem 4ª parcela, praças AMELS, Conceito, Juazeiro e SP).</>
                )}
              </p>
              {todosSup && hist.erro && <p className="small" style={{ margin: "6px 2px 0", color: "var(--vermelho)" }}>{hist.erro}</p>}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12, marginTop: 14 }}>
              {PARCS.map((k) => (
                <Cartao key={k} parcela={k + "ª"} s={total.p[k]} meta={metaTotal[k]} venda={vendaDe(k)} />
              ))}
            </div>

            {mostrarSup && supsSel.size !== 1 && porSup.length > 1 && (
              <>
                <div className="secao-titulo">
                  <h2>Ranking por supervisor</h2>
                  <span className="muted small">pela confirmação da 2ª · clique para ver a equipe</span>
                </div>
                <div className="card tabela-wrap">
                  <table className="cartoes">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Supervisor</th>
                        <Cabecalho />
                      </tr>
                    </thead>
                    <tbody>
                      {porSup.map((l, i) => {
                        const m = metaDe(l.nome);
                        return (
                          <tr key={l.nome}>
                            <td className="num muted" data-r="#">{i + 1}º</td>
                            <td className="lead">
                              <Link className="nome" href={link({ sup: [l.nome] })}>{titulo(l.nome)}</Link>
                            </td>
                            {PARCS.map((k) => (
                              <Celulas key={k} s={l.p[k]} meta={m[k]} />
                            ))}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <div className="secao-titulo">
              <h2>Por vendedor{supsSel.size === 1 ? ` · ${titulo([...supsSel][0])}` : ""}</h2>
              <span className="muted small">
                {int(porVend.length)} vendedores · {ordem === "menor" ? "menor confirmação da 2ª primeiro" : "maior confirmação da 2ª primeiro"}
              </span>
            </div>
            <div className="card tabela-wrap">
              {porVend.length === 0 ? (
                <div className="vazio">Nenhum vendedor com esses filtros.</div>
              ) : (
                <table className="cartoes">
                  <thead>
                    <tr>
                      <th>Vendedor</th>
                      <Cabecalho />
                    </tr>
                  </thead>
                  <tbody>
                    {porVend.map((l) => {
                      const m = metaDe(l.sup);
                      return (
                        <tr key={l.nome}>
                          <td className="lead">
                            <div className="nome">{titulo(l.nome)}</div>
                            {mostrarSup && <div className="muted small">{titulo(l.sup)}</div>}
                          </td>
                          {PARCS.map((k) => (
                            <Celulas key={k} s={l.p[k]} meta={m[k]} />
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </>
        )}

        <div className="card card-pad" style={{ marginTop: 16 }}>
          <h3 style={{ margin: "0 0 6px" }}>Como funciona</h3>
          <ul className="small muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.6 }}>
            <li><b>Vendidas</b>: vidas vendidas que deveriam pagar a parcela nesta competência. <b>Confirmadas</b>: dessas, as que pagaram. <b>Sem confirmar</b>: as que ainda não pagaram.</li>
            <li>
              <b>% de confirmação</b> = confirmadas ÷ vendidas. Na competência de um mês, a 2ª parcela é das vendas de 2 meses antes, a 3ª de 3 meses antes e a 4ª de 4 meses antes.
            </li>
            <li><b>2ª · vidas</b> (e 3ª, 4ª): vidas confirmadas / vidas vendidas naquela parcela. <b>2ª · %</b>: o % de confirmação dela.</li>
            {temMeta && <li><b>Faltam</b>: quantas vidas ainda precisam confirmar para chegar à meta do supervisor. <b>Meta ✓</b>: meta batida.</li>}
          </ul>
        </div>

        <div className="rodape-info">
          <span>
            {coleta?.em
              ? "Atualizado em " + new Date(coleta.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " · atualiza às 9h e às 17h"
              : ""}
          </span>
        </div>
      </main>
    </>
  );
}

function somaMes(ym: string, n: number) {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return Math.floor(t / 12) + "-" + String((t % 12) + 1).padStart(2, "0");
}
