import Link from "next/link";
import { exigirTela } from "@/lib/auth";
import { getDados, garantirApelidos, apelidar } from "@/lib/data";
import { getProducao } from "@/lib/producao";
import { getRelatorios, type ConfVend } from "@/lib/hapvidaRel";
import { daEquipe } from "@/lib/consulta";
import { int, mesBR, titulo } from "@/lib/formato";
import Topo from "@/components/Topo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Índice de confirmação da 2ª e 3ª parcela (Relatório de Confirmação de Parcelas por Vendedor, do Controle de Relatórios da Hapvida).
// Mesma conta das planilhas CONFIRMAÇÃO 2ª e 3º: Usu. Conf. ÷ Usu. Novos.

type Soma = { novos: number; conf: number; contratos: number };
type Linha = { nome: string; sup: string; p2: Soma; p3: Soma };
const zero = (): Soma => ({ novos: 0, conf: 0, contratos: 0 });
const pct = (s: Soma) => (s.novos ? s.conf / s.novos : 0);
const fmtPct = (v: number) => (v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + "%";
const faltam = (s: Soma, meta: number) => (meta > 0 ? Math.max(0, Math.ceil((meta / 100) * s.novos - s.conf - 1e-9)) : null);

export default async function IndiceConfirmacao({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirTela("confirmacao");
  const sp = await searchParams;
  await garantirApelidos();
  const [rel, prod, dados] = await Promise.all([getRelatorios(), getProducao(), getDados()]);
  const todosSup = sessao.perfil === "master" || sessao.perfil === "cobranca";

  // supervisor de cada vendedor: TABELA VENDEDORES (produção); se não tiver, a última venda na Pagamentos
  const supPag = new Map<string, string>();
  for (const l of dados.lancamentos) if (l.codVendedor && !supPag.has(l.codVendedor)) supPag.set(l.codVendedor, l.supervisor);
  const supDe = (cod: string) => apelidar(prod.vend.get(cod)?.sup || supPag.get(cod) || "") || "SEM SUPERVISOR";
  const linhas = daEquipe(
    rel.confirmacao.map((c) => ({ ...c, supervisor: supDe(c.codVendedor) })),
    sessao,
  );

  const competencias = [...new Set(linhas.map((c) => c.competencia))].sort().reverse();
  const comp = sp.comp && competencias.includes(sp.comp) ? sp.comp : competencias[0] || "";
  const supervisor = sp.supervisor || "";
  const q = (sp.q || "").trim().toUpperCase();
  const ordem = sp.ordem === "maior" ? "maior" : "menor";

  const daComp = linhas.filter((c) => c.competencia === comp);
  const supervisores = [...new Set(daComp.map((c) => c.supervisor))].sort();
  const mostrarSup = todosSup || supervisores.length > 1;
  let filtradas = supervisor ? daComp.filter((c) => c.supervisor === supervisor) : daComp;
  if (q) filtradas = filtradas.filter((c) => c.vendedor.toUpperCase().includes(q) || c.codVendedor.includes(q));

  // metas: linha do supervisor; se não tiver, a linha PADRÃO
  const metaDe = (sup: string) => {
    const m = rel.metas.find((x) => apelidar(x.supervisor) === sup) || rel.metas.find((x) => /PADR/.test(x.supervisor));
    return { m2: m?.meta2 || 0, m3: m?.meta3 || 0 };
  };
  const somar = (ls: (ConfVend & { supervisor: string })[], chave: (c: ConfVend & { supervisor: string }) => string) => {
    const m = new Map<string, Linha>();
    for (const c of ls) {
      const k = chave(c);
      const x = m.get(k) || m.set(k, { nome: k, sup: c.supervisor, p2: zero(), p3: zero() }).get(k)!;
      const s = c.parcela === "2" ? x.p2 : x.p3;
      s.novos += c.novos;
      s.conf += c.conf;
      s.contratos += c.contratos;
    }
    return [...m.values()];
  };
  const total = somar(filtradas, () => "TOTAL")[0] || { nome: "TOTAL", sup: "", p2: zero(), p3: zero() };
  const porSup = somar(filtradas, (c) => c.supervisor).sort((a, b) => (a.p2.novos ? 0 : 1) - (b.p2.novos ? 0 : 1) || pct(b.p2) - pct(a.p2) || b.p2.novos - a.p2.novos);
  // o mesmo vendedor tem um código em cada praça: junta pelo nome
  const semVenda = (l: Linha) => (l.p2.novos ? 0 : 1);
  const porVend = somar(filtradas, (c) => c.vendedor.toUpperCase().replace(/\s+/g, " ").trim())
    .filter((l) => l.p2.novos || l.p3.novos)
    .sort(
      (a, b) =>
        semVenda(a) - semVenda(b) ||
        (ordem === "menor" ? pct(a.p2) - pct(b.p2) : pct(b.p2) - pct(a.p2)) ||
        (ordem === "menor" ? pct(a.p3) - pct(b.p3) : pct(b.p3) - pct(a.p3)) ||
        b.p2.novos - a.p2.novos,
    );

  // meta do total: do supervisor filtrado (ou do único da equipe); senão a PADRÃO
  const supMeta = supervisor || (supervisores.length === 1 ? supervisores[0] : "");
  const metaTotal = metaDe(supMeta);
  const temMeta = rel.metas.some((m) => m.meta2 || m.meta3);

  const venda2 = comp ? mesBR(somaMes(comp, -2)) : "";
  const venda3 = comp ? mesBR(somaMes(comp, -3)) : "";
  const link = (muda: Record<string, string>) => {
    const p = new URLSearchParams(Object.entries({ comp, supervisor, q: sp.q || "", ordem, ...muda }).filter(([, v]) => v));
    return `/confirmacao/indice?${p}`;
  };
  const coleta = rel.coleta;

  const Kpi = ({ titulo: t, s, meta, venda }: { titulo: string; s: Soma; meta: number; venda: string }) => {
    const p = pct(s);
    const f = faltam(s, meta);
    return (
      <div className="card kpi">
        <div className="rot">{t}</div>
        <div className="val num" style={{ color: meta ? (p * 100 >= meta ? "var(--verde)" : "var(--vermelho)") : undefined }}>{fmtPct(p)}</div>
        <div className="barra">
          <i style={{ width: `${Math.min(100, p * 100)}%`, background: meta && p * 100 >= meta ? "var(--verde)" : "var(--azul)" }} />
        </div>
        <div className="sub">
          {int(s.conf)} de {int(s.novos)} vidas · vendas de {venda}
          {meta ? <> · meta {meta}%{f ? <b> · faltam {int(f)} vidas</b> : " · meta batida"}</> : null}
        </div>
      </div>
    );
  };

  const Celulas = ({ s, meta }: { s: Soma; meta: number }) => {
    const p = pct(s);
    const f = faltam(s, meta);
    return (
      <>
        <td className="r num" data-r="Vidas">{int(s.conf)}/{int(s.novos)}</td>
        <td className="r num" data-r="%" style={{ fontWeight: 600, color: s.novos ? (meta ? (p * 100 >= meta ? "var(--verde)" : "var(--vermelho)") : undefined) : "var(--muted)" }}>
          {s.novos ? fmtPct(p) : "—"}
        </td>
        {temMeta && <td className="r num" data-r="Faltam">{f === null ? "—" : f ? int(f) : "✓"}</td>}
      </>
    );
  };

  return (
    <>
      <Topo sessao={sessao} ativo="confirmacao" />
      <main>
        <div className="fontes">
          <Link href="/confirmacao/indice" className="ativo">Índice 2ª e 3ª</Link>
          <Link href="/confirmacao">Pagamentos ao vendedor</Link>
        </div>

        <div className="secao-titulo" style={{ marginTop: 0 }}>
          <h2>Confirmação da 2ª e 3ª parcela</h2>
          <span className="muted small">vidas confirmadas ÷ vidas vendidas, do Relatório de Confirmação de Parcelas da Hapvida</span>
        </div>

        {!comp ? (
          <div className="card card-pad vazio">
            O índice de confirmação aparece depois da próxima coleta do robô do Controle de Relatórios.
          </div>
        ) : (
          <>
            <div className="card card-pad">
              <form className="filtros" action="/confirmacao/indice">
                <div>
                  <label>Competência</label>
                  <select name="comp" defaultValue={comp}>
                    {competencias.map((c) => (
                      <option key={c} value={c}>{mesBR(c)}{c === competencias[0] ? " (atual)" : ""}</option>
                    ))}
                  </select>
                </div>
                {mostrarSup && (
                  <div>
                    <label>Supervisor</label>
                    <select name="supervisor" defaultValue={supervisor}>
                      <option value="">Todos</option>
                      {supervisores.map((s) => (
                        <option key={s} value={s}>{titulo(s)}</option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label>Ordem dos vendedores</label>
                  <select name="ordem" defaultValue={ordem}>
                    <option value="menor">Menor confirmação primeiro</option>
                    <option value="maior">Maior confirmação primeiro</option>
                  </select>
                </div>
                <div>
                  <label>Buscar vendedor</label>
                  <input name="q" defaultValue={sp.q || ""} placeholder="Nome ou código" />
                </div>
                <div style={{ display: "flex", alignItems: "end" }}>
                  <button className="btn" type="submit">Filtrar</button>
                </div>
              </form>
              <p className="muted small" style={{ margin: "8px 2px 0" }}>
                Competência {mesBR(comp)}: a 2ª parcela é das vendas de {venda2} e a 3ª das vendas de {venda3}. Os números mudam ao longo do mês, conforme os clientes pagam.
              </p>
            </div>

            <div className="kpis">
              <Kpi titulo="Confirmação da 2ª parcela" s={total.p2} meta={metaTotal.m2} venda={venda2} />
              <Kpi titulo="Confirmação da 3ª parcela" s={total.p3} meta={metaTotal.m3} venda={venda3} />
              <div className="card kpi">
                <div className="rot">Contratos confirmados</div>
                <div className="val num">{int(total.p2.contratos)}</div>
                <div className="sub">na 2ª · {int(total.p3.contratos)} na 3ª</div>
              </div>
              <div className="card kpi">
                <div className="rot">Vidas sem confirmar</div>
                <div className="val num" style={{ color: "var(--vermelho)" }}>{int(total.p2.novos - total.p2.conf)}</div>
                <div className="sub">na 2ª · {int(total.p3.novos - total.p3.conf)} na 3ª</div>
              </div>
            </div>

            {mostrarSup && !supervisor && porSup.length > 1 && (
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
                        <th className="r">2ª · vidas</th>
                        <th className="r">2ª · %</th>
                        {temMeta && <th className="r">2ª · faltam</th>}
                        <th className="r">3ª · vidas</th>
                        <th className="r">3ª · %</th>
                        {temMeta && <th className="r">3ª · faltam</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {porSup.map((l, i) => {
                        const m = metaDe(l.nome);
                        return (
                          <tr key={l.nome}>
                            <td className="num muted" data-r="#">{i + 1}º</td>
                            <td className="lead">
                              <Link className="nome" href={link({ supervisor: l.nome })}>{titulo(l.nome)}</Link>
                            </td>
                            <Celulas s={l.p2} meta={m.m2} />
                            <Celulas s={l.p3} meta={m.m3} />
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            <div className="secao-titulo">
              <h2>Por vendedor{supervisor ? ` · ${titulo(supervisor)}` : ""}</h2>
              <span className="muted small">
                {int(porVend.length)} vendedores · {ordem === "menor" ? "menor confirmação da 2ª primeiro" : "maior confirmação da 2ª primeiro"}
              </span>
            </div>
            <div className="card tabela-wrap">
              {porVend.length === 0 ? (
                <div className="vazio">Nenhum vendedor nesta competência.</div>
              ) : (
                <table className="cartoes">
                  <thead>
                    <tr>
                      <th>Vendedor</th>
                      <th className="r">2ª · vidas</th>
                      <th className="r">2ª · %</th>
                      {temMeta && <th className="r">2ª · faltam</th>}
                      <th className="r">3ª · vidas</th>
                      <th className="r">3ª · %</th>
                      {temMeta && <th className="r">3ª · faltam</th>}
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
                          <Celulas s={l.p2} meta={m.m2} />
                          <Celulas s={l.p3} meta={m.m3} />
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
            <li>Os números vêm do <b>Relatório de Confirmação de Parcelas por Vendedor</b> do Controle de Relatórios da Hapvida, lido pelo robô de madrugada e às 13h, em todas as praças.</li>
            <li>
              <b>% de confirmação</b> = vidas confirmadas (Usu. Conf.) ÷ vidas vendidas (Usu. Novos). Na competência de um mês, a 2ª parcela é das vendas de 2 meses antes e a 3ª das vendas de 3 meses antes.
            </li>
            {temMeta && <li><b>Faltam</b>: quantas vidas ainda precisam confirmar para chegar à meta do supervisor.</li>}
          </ul>
        </div>

        <div className="rodape-info">
          <span>
            {coleta?.em
              ? "Coletado da Hapvida em " + new Date(coleta.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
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
