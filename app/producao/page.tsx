import Link from "next/link";
import { exigirTela } from "@/lib/auth";
import { garantirApelidos, apelidar } from "@/lib/data";
import { getProducao, agrupar, somar, somaVazia, type LinhaProd } from "@/lib/producao";
import { brl, brlCurto, int, mesBR, titulo } from "@/lib/formato";
import { isDemo } from "@/lib/config";
import Topo from "@/components/Topo";
import MultiSelect from "@/components/MultiSelect";
import { multi, um, montarLink } from "@/lib/consulta";
import AutoForm from "@/components/AutoForm";
import { rotuloPraca, ordemPraca } from "@/lib/pracas";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export default async function Producao({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sessao = await exigirTela("producao");
  const spTodos = await searchParams;
  const sp = um(spTodos); // filtros de uma opção; os de várias usam multi(spTodos.x)
  await garantirApelidos(); // nomes unificados de supervisor
  const prod = await getProducao();
  const master = sessao.perfil === "master";

  // o que este login pode ver
  let base: LinhaProd[] = prod.linhas;
  const meus = new Set(sessao.supervisores.map(apelidar));
  if (!master) base = base.filter((l) => meus.has(l.supervisor));
  // login de um supervisor só: não faz sentido ranking/top 3 de supervisores
  const soEquipe = !master && meus.size <= 1;

  const hoje = new Date();
  const anos = [...new Set(base.map((l) => l.mes.slice(0, 4)))].sort().reverse();
  // nos primeiros 10 dias do mês, abre no mês anterior (o atual ainda está quase vazio)
  const ref = new Date(hoje.getFullYear(), hoje.getMonth() - (hoje.getDate() <= 10 ? 1 : 0), 1);
  const ano = sp.ano && anos.includes(sp.ano) ? sp.ano : String(ref.getFullYear());
  const mes = sp.mes ?? String(ref.getMonth() + 1);
  const visao = soEquipe ? "vendedor" : sp.visao === "vendedor" || sp.visao === "supervisor" ? sp.visao : master ? "supervisor" : "vendedor";
  const f = {
    classificacao: multi(spTodos.classificacao),
    supervisor: multi(spTodos.supervisor),
    praca: multi(spTodos.praca),
    vendedor: multi(spTodos.vendedor),
  };

  const filtrar = (ls: LinhaProd[], ignorar: string[] = []) =>
    ls.filter(
      (l) =>
        (ignorar.includes("classificacao") || !f.classificacao.length || f.classificacao.includes(l.classificacao)) &&
        (ignorar.includes("supervisor") || !f.supervisor.length || f.supervisor.includes(l.supervisor)) &&
        (ignorar.includes("praca") || !f.praca.length || f.praca.includes(l.praca)) &&
        (ignorar.includes("vendedor") || !f.vendedor.length || f.vendedor.includes(l.vendedor)),
    );
  const doAno = base.filter((l) => l.mes.startsWith(ano));
  const doPeriodo = mes === "todos" ? doAno : doAno.filter((l) => Number(l.mes.slice(5)) === Number(mes));
  const linhas = filtrar(doPeriodo);
  const tot = linhas.reduce(somar, somaVazia());

  const opcoes = (campo: keyof typeof f, get: (l: LinhaProd) => string) =>
    [...new Set(filtrar(doPeriodo, [campo]).map(get).filter(Boolean))].sort();

  const ranking = agrupar(linhas, (l) => (visao === "supervisor" ? l.supervisor : l.vendedor));
  const LIMITE = 100;
  const mostrarTodos = sp.todos === "1";
  const rankingVis = mostrarTodos ? ranking : ranking.slice(0, LIMITE);
  const listaVend = opcoes("vendedor", (l) => l.vendedor);
  const vendOpcoes = listaVend.length > 300 && !f.supervisor.length && !f.vendedor.length ? [] : listaVend;
  const top3 = ranking.slice(0, 3);

  // mês a mês (ano selecionado, mesmos filtros)
  const porMes = Array.from({ length: 12 }, (_, i) => {
    const m = `${ano}-${String(i + 1).padStart(2, "0")}`;
    return { m, v: filtrar(doAno).filter((l) => l.mes === m).reduce((a, l) => a + l.vidas, 0) };
  }).filter((x) => x.m <= hoje.toISOString().slice(0, 7));
  const maxMes = Math.max(1, ...porMes.map((x) => x.v));

  const tkt = (total: number, vidas: number) => (vidas ? brl(total / vidas) : "—");
  const link = (muda: Record<string, string | string[]>) => montarLink("/producao", { ano, mes, visao, ...f, ...muda });

  return (
    <>
      <Topo sessao={sessao} ativo="producao" />
      <main>
        {isDemo && <div className="aviso demo"><b>Modo demonstração</b> — dados fictícios.</div>}
        {prod.erros.map((e) => <div key={e} className="aviso erro">{e}</div>)}

        {soEquipe ? (
          <div className="secao-titulo" style={{ marginTop: 0 }}>
            <h2>Produção da equipe{meus.size ? ` · ${titulo([...meus][0])}` : ""}</h2>
          </div>
        ) : (
          <div className="fontes">
            <Link href={link({ visao: "supervisor" })} className={visao === "supervisor" ? "ativo" : ""}>Produção por supervisor</Link>
            <Link href={link({ visao: "vendedor" })} className={visao === "vendedor" ? "ativo" : ""}>Produção por vendedor</Link>
          </div>
        )}

        <div className="card card-pad">
          <AutoForm className="filtros filtros-prod">
            <input type="hidden" name="visao" value={visao} />
            <div><label>Ano</label>
              <select name="ano" defaultValue={ano}>{(anos.length ? anos : [ano]).map((a) => <option key={a}>{a}</option>)}</select></div>
            <div><label>Mês</label>
              <select name="mes" defaultValue={mes}>
                <option value="todos">Ano inteiro</option>
                {MESES.map((n, i) => <option key={n} value={String(i + 1)}>{n}</option>)}
              </select></div>
            <div><label>Classificação</label>
              <MultiSelect name="classificacao" opcoes={opcoes("classificacao", (l) => l.classificacao).map((o) => ({ valor: o, rotulo: titulo(o) }))} marcados={f.classificacao} /></div>
            {(master || sessao.supervisores.length > 1) && (
              <div><label>Supervisor</label>
                <MultiSelect name="supervisor" opcoes={opcoes("supervisor", (l) => l.supervisor).map((o) => ({ valor: o, rotulo: titulo(o) }))} marcados={f.supervisor} /></div>
            )}
            <div><label>Praça</label>
              <MultiSelect name="praca" opcoes={opcoes("praca", (l) => l.praca).sort(ordemPraca).map((o) => ({ valor: o, rotulo: rotuloPraca(o) }))} marcados={f.praca} todos="Todas" /></div>
            <div><label>Vendedor</label>
              <MultiSelect name="vendedor" opcoes={vendOpcoes.map((o) => ({ valor: o, rotulo: titulo(o) }))} marcados={f.vendedor} vazio="Escolha um supervisor para listar os vendedores" /></div>
            <div className="acao"><button className="btn" type="submit">Filtrar</button></div>
          </AutoForm>
        </div>

        <div className="kpis kpis-prod">
          <div className="card kpi"><div className="rot">Vidas IND</div><div className="val num">{int(tot.ind)}</div><div className="sub num">{brl(tot.rInd)}</div></div>
          <div className="card kpi"><div className="rot">Vidas PIM</div><div className="val num">{int(tot.pim)}</div><div className="sub num">{brl(tot.rPim)}</div></div>
          <div className="card kpi"><div className="rot">Vidas PME</div><div className="val num">{int(tot.pme)}</div><div className="sub num">{brl(tot.rPme)}</div></div>
          <div className="card kpi destaque"><div className="rot">Total</div><div className="val num">{int(tot.vidas)} vidas</div><div className="sub num"><b>{brl(tot.total)}</b> · ticket {tkt(tot.total, tot.vidas)}</div></div>
        </div>

        <div className="prod-grid">
          <div>
            <div className="secao-titulo"><h2>Top 3 {visao === "supervisor" ? "supervisores" : "vendedores"}</h2><span className="muted small">{mes === "todos" ? ano : `${MESES[Number(mes) - 1]}/${ano}`}</span></div>
            <div className="card card-pad podio">
              {top3.length === 0 && <span className="muted">Sem produção no período.</span>}
              {top3.map((r, i) => (
                <div key={r.nome} className={`podio-item p${i + 1}`}>
                  <div className="medalha">{i + 1}º</div>
                  <div className="nome">{titulo(r.nome)}</div>
                  <div className="muted small num">{int(r.vidas)} vidas · {brlCurto(r.total)}</div>
                </div>
              ))}
            </div>
          </div>
          <div>
            <div className="secao-titulo"><h2>Total de vidas mês a mês</h2><span className="muted small">{ano}</span></div>
            <div className="card card-pad">
              <div className="barras-mes">
                {porMes.map((x) => (
                  <div key={x.m} className={`bm ${mes !== "todos" && Number(x.m.slice(5)) === Number(mes) ? "sel" : ""}`} title={`${mesBR(x.m)}: ${int(x.v)} vidas`}>
                    <span className="bm-v num">{x.v ? int(x.v) : ""}</span>
                    <i style={{ height: `${(x.v / maxMes) * 100}%` }} />
                    <span className="bm-m">{mesBR(x.m).slice(0, 3)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="secao-titulo"><h2>Ranking de produção</h2><span className="muted small">{int(ranking.length)} {visao === "supervisor" ? "supervisores" : "vendedores"}</span></div>
        <div className="card tabela-wrap">
          <table className="cartoes ranking-prod">
            <thead>
              <tr>
                <th className="r">RK</th><th>{visao === "supervisor" ? "Supervisor" : "Vendedor"}</th>
                <th className="r">Vidas IND</th><th className="r">Vidas PIM</th><th className="r">Vidas PME</th><th className="r">Total vidas</th>
                <th className="r">R$ IND</th><th className="r">R$ PIM</th><th className="r">R$ PME</th><th className="r">R$ Total</th><th className="r">Ticket</th>
              </tr>
            </thead>
            <tbody>
              {rankingVis.map((r, i) => (
                <tr key={r.nome}>
                  <td className="r num so-pc">{i + 1}</td>
                  <td className="lead">
                    <span className="so-celular muted small">{i + 1}º </span>
                    {visao === "supervisor" ? (
                      <Link className="nome" href={link({ visao: "vendedor", supervisor: [r.nome] })}>{titulo(r.nome)}</Link>
                    ) : (
                      <span className="nome">{titulo(r.nome)}</span>
                    )}
                    {visao === "vendedor" && f.supervisor.length !== 1 && !soEquipe && <div className="muted small">{titulo(r.sup)}</div>}
                  </td>
                  <td className="r num" data-r="Vidas IND">{int(r.ind)}</td>
                  <td className="r num" data-r="Vidas PIM">{int(r.pim)}</td>
                  <td className="r num" data-r="Vidas PME">{r.pme ? int(r.pme) : "—"}</td>
                  <td className="r num forte" data-r="Total vidas">{int(r.vidas)}</td>
                  <td className="r num" data-r="R$ IND">{brl(r.rInd)}</td>
                  <td className="r num" data-r="R$ PIM">{brl(r.rPim)}</td>
                  <td className="r num" data-r="R$ PME">{r.rPme ? brl(r.rPme) : "—"}</td>
                  <td className="r num forte" data-r="R$ Total">{brl(r.total)}</td>
                  <td className="r num" data-r="Ticket">{tkt(r.total, r.vidas)}</td>
                </tr>
              ))}
              {ranking.length > 0 && (
                <tr className="total-linha">
                  <td className="so-pc"></td><td className="lead nome">Total</td>
                  <td className="r num" data-r="Vidas IND">{int(tot.ind)}</td><td className="r num" data-r="Vidas PIM">{int(tot.pim)}</td>
                  <td className="r num" data-r="Vidas PME">{int(tot.pme)}</td><td className="r num" data-r="Total vidas">{int(tot.vidas)}</td>
                  <td className="r num" data-r="R$ IND">{brl(tot.rInd)}</td><td className="r num" data-r="R$ PIM">{brl(tot.rPim)}</td>
                  <td className="r num" data-r="R$ PME">{brl(tot.rPme)}</td><td className="r num" data-r="R$ Total">{brl(tot.total)}</td>
                  <td className="r num" data-r="Ticket">{tkt(tot.total, tot.vidas)}</td>
                </tr>
              )}
            </tbody>
          </table>
          {ranking.length === 0 && <div className="vazio">Nenhuma produção com esses filtros.</div>}
          {!mostrarTodos && ranking.length > LIMITE && (
            <div className="paginacao">
              <span className="muted">Mostrando os {LIMITE} primeiros de {int(ranking.length)}</span>
              <div className="bts"><Link href={link({ todos: "1" })}>Mostrar todos</Link></div>
            </div>
          )}
        </div>

        <div className="rodape-info">
          <span>Atualizado às {prod.em.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })}</span>
        </div>
      </main>
    </>
  );
}
