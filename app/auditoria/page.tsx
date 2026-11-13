import Link from "next/link";
import { exigirTela } from "@/lib/auth";
import { garantirApelidos } from "@/lib/data";
import { getAuditoria, STATUS_AUD, type StatusAud } from "@/lib/auditoria";
import { daEquipe } from "@/lib/consulta";
import { int, dataBR, titulo } from "@/lib/formato";
import Topo from "@/components/Topo";
import MultiSelect from "@/components/MultiSelect";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Clientes em auditoria pela empresa (o que a cobrança mandava por print para cada supervisor).
const ORDEM: StatusAud[] = ["analise", "erro", "liberado", "outro"];
const PERIODOS = [
  { valor: "7d", rotulo: "Últimos 7 dias" },
  { valor: "30d", rotulo: "Últimos 30 dias" },
  { valor: "todos", rotulo: "Tudo" },
];
const lista = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => x.trim()).filter(Boolean);
const hojeSP = () => new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const diasAtras = (n: number) => {
  const d = hojeSP();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default async function Auditoria({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sessao = await exigirTela("auditoria");
  const sp = await searchParams;
  await garantirApelidos();
  const aud = await getAuditoria();
  const base = daEquipe(aud.itens, sessao);
  const todos = sessao.perfil === "master" || sessao.perfil === "cobranca";

  // ---- filtros ----
  const statusSel = new Set(lista(sp.status).filter((s): s is StatusAud => s in STATUS_AUD));
  const supsSel = new Set(lista(sp.sup));
  const filiaisSel = new Set(lista(sp.filial));
  const periodo = PERIODOS.some((p) => p.valor === sp.periodo) ? String(sp.periodo) : "todos";
  const busca = (typeof sp.q === "string" ? sp.q : "").trim();
  const desde = periodo === "7d" ? diasAtras(7) : periodo === "30d" ? diasAtras(30) : "";

  const semStatus = base.filter(
    (a) =>
      (!supsSel.size || supsSel.has(a.supervisor)) &&
      (!filiaisSel.size || filiaisSel.has(a.filial)) &&
      (!desde || a.data >= desde) &&
      (!busca || `${a.proposta} ${a.cliente} ${a.vendedor}`.toUpperCase().includes(busca.toUpperCase())),
  );
  const itens = (statusSel.size ? semStatus.filter((a) => statusSel.has(a.status)) : semStatus).sort(
    (a, b) => ORDEM.indexOf(a.status) - ORDEM.indexOf(b.status) || b.data.localeCompare(a.data) || a.cliente.localeCompare(b.cliente),
  );
  const conta = Object.fromEntries(ORDEM.map((k) => [k, semStatus.filter((a) => a.status === k).length])) as Record<StatusAud, number>;

  const supervisores = [...new Set(base.map((a) => a.supervisor))].sort();
  const filiais = [...new Set(base.map((a) => a.filial).filter(Boolean))].sort();
  const mostrarSup = todos || supervisores.length > 1;

  const link = (muda: Record<string, string[]>) => {
    const p = new URLSearchParams();
    const tudo: Record<string, string[]> = {
      status: [...statusSel],
      sup: [...supsSel],
      filial: [...filiaisSel],
      periodo: periodo !== "todos" ? [periodo] : [],
      q: busca ? [busca] : [],
      ...muda,
    };
    for (const [k, vs] of Object.entries(tudo)) for (const v of vs) p.append(k, v);
    return `/auditoria?${p}`;
  };
  const umSup = !todos && supervisores.length === 1 ? supervisores[0] : supsSel.size === 1 ? [...supsSel][0] : "";

  return (
    <>
      <Topo sessao={sessao} ativo="auditoria" />
      <main>
        {aud.erro && <div className="aviso erro">{aud.erro}</div>}

        <div className="secao-titulo" style={{ marginTop: 0 }}>
          <h2>Auditoria{umSup ? ` · ${titulo(umSup)}` : ""}</h2>
          <span className="muted small">clientes em auditoria pela empresa e a situação de cada caso</span>
        </div>

        <div className="card card-pad">
          <form className="filtros filtros-indice" action="/auditoria">
            <div>
              <label>Status</label>
              <MultiSelect name="status" opcoes={ORDEM.filter((k) => k !== "outro" || conta.outro).map((k) => ({ valor: k, rotulo: STATUS_AUD[k].label }))} marcados={[...statusSel]} />
            </div>
            {mostrarSup && (
              <div>
                <label>Supervisor (salão)</label>
                <MultiSelect name="sup" opcoes={supervisores.map((s) => ({ valor: s, rotulo: titulo(s) }))} marcados={[...supsSel]} />
              </div>
            )}
            <div>
              <label>Filial</label>
              <MultiSelect name="filial" opcoes={filiais.map((f) => ({ valor: f, rotulo: f }))} marcados={[...filiaisSel]} todos="Todas" />
            </div>
            <div>
              <label>Última atualização</label>
              <select name="periodo" defaultValue={periodo}>
                {PERIODOS.map((p) => (
                  <option key={p.valor} value={p.valor}>{p.rotulo}</option>
                ))}
              </select>
            </div>
            <div>
              <label>Buscar</label>
              <input name="q" defaultValue={busca} placeholder="Cliente, proposta ou vendedor" />
            </div>
            <div className="filtrar">
              <button className="btn" type="submit">Filtrar</button>
              <Link className="btn-sair" href="/auditoria" style={{ height: 38, display: "inline-flex", alignItems: "center" }}>Limpar</Link>
            </div>
          </form>
        </div>

        <div className="status-grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", marginTop: 14 }}>
          {ORDEM.filter((k) => k !== "outro" || conta.outro).map((k) => {
            const st = STATUS_AUD[k];
            const ativo = statusSel.size === 1 && statusSel.has(k);
            return (
              <Link key={k} href={link({ status: ativo ? [] : [k] })} className={`st-card ${ativo ? "ativo" : ""}`} title={st.dica}>
                <div className="t"><i className={`dot d-${st.cor}`} />{st.label}</div>
                <div className="n num">{int(conta[k])}</div>
                <div className="v muted small">{k === "analise" ? "aguardando o cliente" : k === "erro" ? "não seguiu / com problema" : k === "liberado" ? "tudo ok" : "outras situações"}</div>
              </Link>
            );
          })}
        </div>

        <div className="secao-titulo">
          <h2>Clientes{statusSel.size === 1 ? ` · ${STATUS_AUD[[...statusSel][0]].label}` : ""}</h2>
          <span className="muted small">{int(itens.length)} no filtro · em análise primeiro, depois os mais recentes</span>
        </div>
        <div className="card tabela-wrap">
          <table className="cartoes">
            <thead>
              <tr>
                <th>Atualizado</th>
                <th>Cliente / proposta</th>
                <th>Vendedor</th>
                <th>Filial</th>
                <th>Status</th>
                <th>Observação</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((a, i) => (
                <tr key={`${a.proposta}-${i}`}>
                  <td className="num" data-r="Atualizado" style={{ whiteSpace: "nowrap" }}>{dataBR(a.data)}</td>
                  <td className="lead">
                    <span className="nome">{titulo(a.cliente)}</span>
                    <div className="muted small">Proposta {a.proposta}</div>
                  </td>
                  <td data-r="Vendedor">
                    {titulo(a.vendedor) || <span className="muted">—</span>}
                    {mostrarSup && <div className="muted small">{titulo(a.supervisor)}</div>}
                  </td>
                  <td data-r="Filial">{a.filial || <span className="muted">—</span>}</td>
                  <td data-r="Status">
                    <span className={`selo c-${STATUS_AUD[a.status].cor}`}>{a.status === "outro" ? titulo(a.statusTexto) || "—" : STATUS_AUD[a.status].label}</span>
                  </td>
                  <td data-r="Observação" className="small" style={{ minWidth: 260, maxWidth: 460 }}>{a.obs || <span className="muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {itens.length === 0 && <div className="vazio">{base.length ? "Nenhum cliente com esses filtros." : "Nenhum cliente em auditoria por aqui."}</div>}
        </div>

        <div className="rodape-info">
          <span>Dados da auditoria da cobrança · o painel relê a cada 5 minutos</span>
        </div>
      </main>
    </>
  );
}
