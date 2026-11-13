import Link from "next/link";
import { exigirTela } from "@/lib/auth";
import { garantirApelidos, apelidar } from "@/lib/data";
import { getOrcamentos, ETAPAS, type Etapa, type Orcamento } from "@/lib/hapvida";
import { brl, int, dataBR, mesBR, titulo, mascararCpf } from "@/lib/formato";
import Topo from "@/components/Topo";
import MultiSelect from "@/components/MultiSelect";
import { multi, um, montarLink } from "@/lib/consulta";
import AutoForm from "@/components/AutoForm";
import { rotuloPraca, ordemPraca } from "@/lib/pracas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ORDEM: Etapa[] = ["digitacao", "cliente", "pagamento", "auditoria", "processado", "cancelado"];

/** telefone do cliente: (85) 99999-9999; se não reconhecer, mostra como veio */
function formatarFone(t: string) {
  const d = t.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  if (d.length === 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
  return t;
}

export default async function Andamento({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sessao = await exigirTela("andamento");
  const spTodos = await searchParams;
  const sp = um(spTodos); // filtros de uma opção; os de várias usam multi(spTodos.x)
  await garantirApelidos();
  const master = sessao.perfil === "master" || sessao.perfil === "cobranca"; // vê todas as equipes

  const orc = await getOrcamentos();

  const meus = new Set(sessao.supervisores.map(apelidar));
  let base: Orcamento[] = orc.linhas;
  if (!master) base = base.filter((o) => meus.has(o.supervisor));
  const soEquipe = !master && meus.size <= 1;

  const meses = [...new Set(base.map((o) => o.mes).filter(Boolean))].sort().reverse();
  const mes = sp.mes && (sp.mes === "todos" || meses.includes(sp.mes)) ? sp.mes : meses[0] || "todos";
  const f = {
    supervisor: multi(spTodos.supervisor),
    praca: multi(spTodos.praca),
    vendedor: multi(spTodos.vendedor),
    etapa: multi(spTodos.etapa).filter((e): e is Etapa => e in ETAPAS),
    busca: (sp.busca || "").trim(),
  };

  const filtrar = (ls: Orcamento[], ignorar: string[] = []) =>
    ls.filter(
      (o) =>
        (mes === "todos" || o.mes === mes) &&
        (ignorar.includes("supervisor") || !f.supervisor.length || f.supervisor.includes(o.supervisor)) &&
        (ignorar.includes("praca") || !f.praca.length || f.praca.includes(o.nomePraca)) &&
        (ignorar.includes("vendedor") || !f.vendedor.length || f.vendedor.includes(o.vendedor)) &&
        (!f.busca || `${o.orcamento} ${o.beneficiario} ${o.cpf} ${o.vendedor}`.toUpperCase().includes(f.busca.toUpperCase())),
    );
  const semEtapa = filtrar(base);
  const linhas = f.etapa.length ? semEtapa.filter((o) => f.etapa.includes(o.etapa)) : semEtapa;
  const opcoes = (campo: string, get: (o: Orcamento) => string) => [...new Set(filtrar(base, [campo]).map(get).filter(Boolean))].sort();

  const porEtapa = Object.fromEntries(ORDEM.map((e) => [e, { qtd: 0, vidas: 0, valor: 0 }])) as Record<Etapa, { qtd: number; vidas: number; valor: number }>;
  for (const o of semEtapa) {
    porEtapa[o.etapa].qtd++;
    porEtapa[o.etapa].vidas += o.vidas;
    porEtapa[o.etapa].valor += o.valor;
  }
  const emAberto = semEtapa.filter((o) => o.etapa !== "processado" && o.etapa !== "cancelado");

  // agrupado por supervisor (master) ou vendedor
  const visao = master && !f.supervisor.length && !f.vendedor.length ? "supervisor" : "vendedor";
  const grupos = new Map<string, { nome: string; sup: string; total: number; vidas: number; valor: number } & Record<Etapa, number>>();
  for (const o of linhas) {
    const k = visao === "supervisor" ? o.supervisor : o.vendedor;
    if (!grupos.has(k)) grupos.set(k, { nome: k, sup: o.supervisor, total: 0, vidas: 0, valor: 0, digitacao: 0, cliente: 0, pagamento: 0, auditoria: 0, processado: 0, cancelado: 0 });
    const g = grupos.get(k)!;
    g.total++;
    g[o.etapa]++;
    if (o.etapa === "processado") {
      g.vidas += o.vidas;
      g.valor += o.valor;
    }
  }
  const ranking = [...grupos.values()].sort((a, b) => b.processado - a.processado || b.total - a.total);

  const LIMITE = 300;
  const lista = [...linhas].sort((a, b) => (b.dataStatus || b.dataEnvio).localeCompare(a.dataStatus || a.dataEnvio));
  const listaVend = opcoes("vendedor", (o) => o.vendedor);
  const vendOpcoes = listaVend.length > 300 && !f.supervisor.length ? [] : listaVend;

  const link = (muda: Record<string, string | string[]>) => montarLink("/andamento", { mes, ...f, ...muda });
  const coleta = orc.coleta;
  const falhas = coleta?.pracas.filter((p) => !p.ok) || [];
  const hora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

  return (
    <>
      <Topo sessao={sessao} ativo="andamento" />
      <main>
        {orc.erro && <div className="aviso">{orc.erro}</div>}
        {master && falhas.length > 0 && (
          <div className="aviso erro">
            Não consegui ler {falhas.length === 1 ? "a praça" : "as praças"} {falhas.map((p) => `${p.codigo} (${p.nome}: ${p.erro})`).join("; ")} na última coleta — mantive os dados anteriores dela{falhas.length > 1 ? "s" : ""}.
          </div>
        )}

        <div className="secao-titulo" style={{ marginTop: 0 }}>
          <h2>Vendas em andamento{soEquipe && meus.size ? ` · ${titulo([...meus][0])}` : ""}</h2>
          <span className="muted small">vendas digitadas, antes do processamento</span>
        </div>

        <div className="card card-pad">
          <AutoForm className="filtros">
            {f.etapa.map((e) => <input key={e} type="hidden" name="etapa" value={e} />)}
            <div><label>Mês (envio)</label>
              <select name="mes" defaultValue={mes}>
                {meses.map((m) => <option key={m} value={m}>{mesBR(m)}</option>)}
                <option value="todos">Todos</option>
              </select></div>
            {(master || sessao.supervisores.length > 1) && (
              <div><label>Supervisor</label>
                <MultiSelect name="supervisor" opcoes={opcoes("supervisor", (o) => o.supervisor).map((o) => ({ valor: o, rotulo: titulo(o) }))} marcados={f.supervisor} /></div>
            )}
            <div><label>Praça</label>
              <MultiSelect name="praca" opcoes={opcoes("praca", (o) => o.nomePraca).sort(ordemPraca).map((o) => ({ valor: o, rotulo: rotuloPraca(o) }))} marcados={f.praca} todos="Todas" /></div>
            <div><label>Vendedor</label>
              <MultiSelect name="vendedor" opcoes={vendOpcoes.map((o) => ({ valor: o, rotulo: titulo(o) }))} marcados={f.vendedor} vazio="Escolha um supervisor para listar os vendedores" /></div>
            <div><label>Buscar</label><input name="busca" defaultValue={f.busca} placeholder="Orçamento, cliente, CPF" /></div>
            <div className="acao"><button className="btn" type="submit">Filtrar</button></div>
          </AutoForm>
        </div>

        <div className="kpis">
          <div className="card kpi"><div className="rot">Orçamentos</div><div className="val num">{int(semEtapa.length)}</div><div className="sub num">{int(semEtapa.reduce((a, o) => a + o.vidas, 0))} vidas</div></div>
          <div className="card kpi"><div className="rot">Em aberto</div><div className="val num" style={{ color: "var(--azul)" }}>{int(emAberto.length)}</div><div className="sub">ainda não processados nem cancelados</div></div>
          <div className="card kpi"><div className="rot">Processados</div><div className="val num" style={{ color: "var(--verde)" }}>{int(porEtapa.processado.qtd)}</div><div className="sub num">{int(porEtapa.processado.vidas)} vidas · {brl(porEtapa.processado.valor)}</div></div>
          <div className="card kpi"><div className="rot">Aproveitamento</div><div className="val num">{semEtapa.length ? `${Math.round((porEtapa.processado.qtd / semEtapa.length) * 100)}%` : "—"}</div><div className="sub num">{int(porEtapa.cancelado.qtd)} cancelados/recusados</div></div>
        </div>

        <div className="status-grid andamento-grid">
          {ORDEM.map((k) => {
            const st = ETAPAS[k];
            const ativo = f.etapa.length === 1 && f.etapa[0] === k;
            return (
              <Link key={k} href={link({ etapa: ativo ? [] : [k] })} className={`st-card ${ativo ? "ativo" : ""}`} title={st.dica}>
                <div className="t"><i className={`dot d-${st.cor}`} />{st.label}</div>
                <div className="n num">{int(porEtapa[k].qtd)}</div>
                <div className="v num">{brl(porEtapa[k].valor)}</div>
              </Link>
            );
          })}
        </div>

        {ranking.length > 1 ? (
          <>
            <div className="secao-titulo">
              <h2>{visao === "supervisor" ? "Por supervisor" : "Por vendedor"}</h2>
              <span className="muted small">{visao === "supervisor" ? "clique para ver a equipe" : "clique para ver os orçamentos do vendedor"}</span>
            </div>
            <div className="card tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr>
                    <th>{visao === "supervisor" ? "Supervisor" : "Vendedor"}</th>
                    <th className="r">Total</th>
                    {ORDEM.map((k) => <th key={k} className="r">{ETAPAS[k].label}</th>)}
                    <th className="r">R$ processado</th>
                  </tr>
                </thead>
                <tbody>
                  {ranking.map((r) => (
                    <tr key={r.nome}>
                      <td className="lead">
                        <Link className="nome" href={link(visao === "supervisor" ? { supervisor: [r.nome] } : { vendedor: [r.nome] })}>{titulo(r.nome)}</Link>
                        {visao === "vendedor" && f.supervisor.length !== 1 && !soEquipe && <div className="muted small">{titulo(r.sup)}</div>}
                      </td>
                      <td className="r num forte" data-r="Total">{int(r.total)}</td>
                      {ORDEM.map((k) => <td key={k} className="r num" data-r={ETAPAS[k].label}>{r[k] ? int(r[k]) : "—"}</td>)}
                      <td className="r num" data-r="R$ processado">{brl(r.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        <div className="secao-titulo">
          <h2>Orçamentos{f.etapa.length ? ` · ${f.etapa.map((e) => ETAPAS[e].label).join(" + ")}` : ""}</h2>
          <span className="muted small">{int(lista.length)} no filtro</span>
        </div>
        <div className="card tabela-wrap">
          <table className="cartoes">
            <thead>
              <tr><th>Envio</th><th>Cliente / orçamento</th><th>Vendedor</th><th>Telefone</th><th>Praça</th><th className="r">Vidas</th><th className="r">Valor</th><th>Status</th></tr>
            </thead>
            <tbody>
              {lista.slice(0, LIMITE).map((o) => (
                <tr key={`${o.praca}-${o.orcamento}`}>
                  <td className="num" data-r="Envio">{dataBR(o.dataEnvio)}</td>
                  <td className="lead">
                    <span className="nome">{titulo(o.beneficiario)}</span>
                    <div className="muted small">Orç. {o.orcamento}{o.cpf ? ` · CPF ${mascararCpf(o.cpf)}` : ""}</div>
                  </td>
                  <td data-r="Vendedor">{titulo(o.vendedor)}{!soEquipe && <div className="muted small">{titulo(o.supervisor)}</div>}</td>
                  <td className="num" data-r="Telefone" style={{ whiteSpace: "nowrap" }}>
                    {o.telefone ? <a href={"tel:" + o.telefone.replace(/\D/g, "")}>{formatarFone(o.telefone)}</a> : <span className="muted">—</span>}
                  </td>
                  <td data-r="Praça" style={{ whiteSpace: "nowrap" }}>{rotuloPraca(o.praca || o.nomePraca)}</td>
                  <td className="r num" data-r="Vidas">{int(o.vidas)}</td>
                  <td className="r num" data-r="Valor">{brl(o.valor)}</td>
                  <td data-r="Status">
                    <span className={`selo c-${ETAPAS[o.etapa].cor}`}>{titulo(o.status)}</span>
                    {o.dataStatus && <div className="muted small">{dataBR(o.dataStatus)}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {lista.length === 0 && <div className="vazio">{orc.linhas.length ? "Nenhum orçamento com esses filtros." : "Aguardando a primeira atualização."}</div>}
          {lista.length > LIMITE && <div className="paginacao"><span className="muted">Mostrando os {LIMITE} mais recentes de {int(lista.length)} — use os filtros para refinar</span></div>}
        </div>

        <div className="rodape-info">
          <span>
            {coleta ? `Atualizado em ${hora(coleta.em)} · atualiza de hora em hora, das 8h às 20h` : ""}
          </span>
        </div>
      </main>
    </>
  );
}
