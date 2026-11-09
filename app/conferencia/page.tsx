import Link from "next/link";
import { exigirSessao } from "@/lib/auth";
import { garantirApelidos, apelidar, getDados, norm, STATUS, type Lancamento } from "@/lib/data";
import { getOrcamentos, type Orcamento } from "@/lib/hapvida";
import { analisarNdi, type GrupoNdi } from "@/lib/analiseNdi";
import { getProducao } from "@/lib/producao";
import { getRelatorios, type ContratoHap, type ParcelaHap } from "@/lib/hapvidaRel";
import { brl, int, dataBR, titulo } from "@/lib/formato";
import Topo from "@/components/Topo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const INATIVO = /CANCEL|SUSPEN|INATIV|EXCLU|RESCI|DESLIG|INADIMP|BLOQ/;
const chave = (c: string) => String(c || "").trim().toUpperCase().slice(0, 11);

type Aba = "parcelas" | "portal" | "repique" | "adesao" | "cancelados";
const ABAS: Aba[] = ["parcelas", "portal", "repique", "adesao", "cancelados"];

export default async function Conferencia({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirSessao();
  const sp = await searchParams;
  await garantirApelidos();
  const master = sessao.perfil === "master";
  const [rel, dados, prod, orc] = await Promise.all([getRelatorios(), getDados(), getProducao(), getOrcamentos()]);

  // desde o 1º dia do mês passado (mesma janela da coleta)
  const hoje = new Date();
  const desde = rel.coleta ? rel.coleta.inicio.split("/").reverse().join("-") : new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1).toISOString().slice(0, 10);

  // lançamentos da planilha por contrato (primeiros 11 caracteres: contrato NE ou CD USUARIO SP)
  const porContrato = new Map<string, Lancamento[]>();
  const supPag = new Map<string, string>();
  for (const l of dados.lancamentos) {
    const k = chave(l.contrato);
    if (k) (porContrato.get(k) || porContrato.set(k, []).get(k)!).push(l);
    if (l.codVendedor && !supPag.has(l.codVendedor)) supPag.set(l.codVendedor, l.supervisor);
  }
  const supDe = (cod: string) => apelidar(prod.vend.get(cod)?.sup || supPag.get(cod) || "SEM SUPERVISOR");
  const nomeDe = (cod: string) => prod.vend.get(cod)?.nome || "";
  const meus = new Set(sessao.supervisores.map(apelidar));
  const visivel = (sup: string) => master || meus.has(sup);
  const fSup = sp.supervisor || "";

  // 2) cancelados/inativos na Hapvida, mas na planilha como pago / a pagar
  const cancelados: (ContratoHap & { supervisor: string; l: Lancamento })[] = [];
  for (const c of rel.contratos) {
    if (!INATIVO.test(c.situacao)) continue;
    for (const l of porContrato.get(chave(c.contrato)) || []) {
      if (!["pago", "programado", "auditoria"].includes(l.status)) continue;
      if (visivel(l.supervisor) && (!fSup || l.supervisor === fSup)) cancelados.push({ ...c, supervisor: l.supervisor, l });
    }
  }

  // 3) parcela confirmada na Hapvida, ainda não paga na planilha (Pgtos 150%)
  const vistos = new Set<string>();
  const parcelas: (ParcelaHap & { supervisor: string; l: Lancamento; naPlanilha: string })[] = [];
  for (const p of rel.parcelas) {
    const k = `${p.contrato}|${p.parcela}`;
    if (vistos.has(k)) continue;
    vistos.add(k);
    const l = (porContrato.get(p.contrato) || []).find((x) => x.fonte === "ind_ne");
    if (!l) continue;
    const st = p.parcela === "2" ? l.parcela2 : l.parcela3;
    if (st === "paga") continue;
    if (visivel(l.supervisor) && (!fSup || l.supervisor === fSup)) parcelas.push({ ...p, supervisor: l.supervisor, l, naPlanilha: st === "pendente" ? "pendente" : "não lançada" });
  }

  // 4) processado no Portal do Corretor, mas ainda sem contrato no Analítico do Controle de Relatórios
  //    (casa pelo código do vendedor + nome do beneficiário; o analítico corta o nome em ~20 letras)
  const nomeK = (s: string) => norm(s).replace(/[^A-Z ]/g, "").slice(0, 18);
  const noAnalitico = new Set(rel.contratos.map((c) => `${c.codVendedor}|${nomeK(c.usuario)}`));
  const procPortal = orc.linhas.filter((o) => o.etapa === "processado" && (o.dataStatus || o.dataEnvio) >= desde && visivel(o.supervisor) && (!fSup || o.supervisor === fSup));
  const portal: Orcamento[] = rel.contratos.length ? procPortal.filter((o) => !noAnalitico.has(`${o.codVendedor}|${nomeK(o.beneficiario)}`)) : [];

  // 5) repique e 6) sem adesão (planilha NDI SP: PIM + Vitalício PIM)
  const ndi = analisarNdi(dados.lancamentos, dados.pimInfo);
  const filtraNdi = (gs: GrupoNdi[]) => gs.map((g) => ({ ...g, supervisor: apelidar(g.supervisor) })).filter((g) => visivel(g.supervisor) && (!fSup || g.supervisor === fSup));
  const repique = filtraNdi(ndi.repique);
  const adesao = filtraNdi(ndi.semAdesao);

  // tudo do mais novo para o mais antigo
  cancelados.sort((a, b) => b.dataCadastro.localeCompare(a.dataCadastro));
  parcelas.sort((a, b) => b.dataCadastro.localeCompare(a.dataCadastro));
  portal.sort((a, b) => (b.dataStatus || b.dataEnvio).localeCompare(a.dataStatus || a.dataEnvio));
  repique.sort((a, b) => b.ultimoVenc.localeCompare(a.ultimoVenc));
  adesao.sort((a, b) => b.ultimoVenc.localeCompare(a.ultimoVenc));

  const aba: Aba = ABAS.includes(sp.aba as Aba) ? (sp.aba as Aba) : "parcelas";
  const qtd: Record<Aba, number> = { cancelados: cancelados.length, parcelas: parcelas.length, portal: portal.length, repique: repique.length, adesao: adesao.length };
  const NOMES_ABA: Record<Aba, string> = { parcelas: "Parcelas confirmadas", portal: "Portal × analítico", repique: "Repiques", adesao: "Sem adesão", cancelados: "Canceladas" };
  const sups = [...new Set([...parcelas, ...portal, ...repique, ...adesao, ...cancelados].map((x) => x.supervisor))].sort();
  const link = (muda: Record<string, string>) => `/conferencia?${new URLSearchParams(Object.entries({ aba, supervisor: fSup, ...muda }).filter(([, v]) => v))}`;
  const coleta = rel.coleta;
  const falhas = coleta?.pracas.filter((p) => !p.ok) || [];

  return (
    <>
      <Topo sessao={sessao} ativo="conferencia" />
      <main>
        {rel.erro && <div className="aviso">{rel.erro}</div>}
        {master && falhas.length > 0 && (
          <div className="aviso erro">Não consegui ler {falhas.map((p) => `${p.codigo} (${p.nome}: ${p.erro})`).join("; ")} na última coleta — mantive os dados anteriores.</div>
        )}

        <div className="secao-titulo" style={{ marginTop: 0 }}>
          <h2>Controle de Relatórios</h2>
          <span className="muted small">desde {dataBR(desde)}</span>
        </div>

        <div className="kpis">
          <Link href={link({ aba: "parcelas" })} className={`card kpi ${aba === "parcelas" ? "destaque" : ""}`}>
            <div className="rot">Parcelas confirmadas</div><div className="val num" style={{ color: "var(--verde)" }}>{int(parcelas.length)}</div>
            <div className="sub">2ª/3ª paga pelo cliente, ainda não paga ao vendedor</div>
          </Link>
          <Link href={link({ aba: "portal" })} className={`card kpi ${aba === "portal" ? "destaque" : ""}`}>
            <div className="rot">Portal × analítico</div>
            <div className="val num">{procPortal.length ? `${Math.round(((procPortal.length - portal.length) / procPortal.length) * 100)}%` : "—"}</div>
            <div className="sub">{int(procPortal.length - portal.length)} de {int(procPortal.length)} processados já no analítico</div>
          </Link>
          <Link href={link({ aba: "repique" })} className={`card kpi ${aba === "repique" ? "destaque" : ""}`}>
            <div className="rot">Repiques</div><div className="val num" style={{ color: "var(--laranja)" }}>{int(repique.length)}</div>
            <div className="sub">empresas que entraram a partir da 5ª parcela</div>
          </Link>
          <Link href={link({ aba: "adesao" })} className={`card kpi ${aba === "adesao" ? "destaque" : ""}`}>
            <div className="rot">Sem adesão</div><div className="val num" style={{ color: "var(--vermelho)" }}>{int(adesao.length)}</div>
            <div className="sub">não pagaram a 1ª parcela</div>
          </Link>
        </div>

        <div className="fontes" style={{ marginTop: 12 }}>
          {ABAS.map((a) => (
            <Link key={a} href={link({ aba: a })} className={aba === a ? "ativo" : ""}>{NOMES_ABA[a]} · {int(qtd[a])}</Link>
          ))}
        </div>

        {(master || meus.size > 1) && sups.length > 1 && (
          <div className="fontes" style={{ marginTop: 12 }}>
            <Link href={link({ supervisor: "" })} className={!fSup ? "ativo" : ""}>Todos</Link>
            {sups.map((s) => <Link key={s} href={link({ supervisor: s })} className={fSup === s ? "ativo" : ""}>{titulo(s)}</Link>)}
          </div>
        )}

        <div className="card tabela-wrap" style={{ marginTop: 12 }}>
          {aba === "cancelados" && (
            <table className="cartoes">
              <thead><tr><th>Cadastro</th><th>Cliente / contrato</th><th>Vendedor</th><th>Situação na Hapvida</th><th>Pagamento</th><th className="r">Comissão</th></tr></thead>
              <tbody>
                {cancelados.map((c) => (
                  <tr key={`${c.l.id}-${c.contrato}`}>
                    <td className="num" data-r="Cadastro">{dataBR(c.dataCadastro)}</td>
                    <td className="lead"><span className="nome">{titulo(c.l.cliente || c.usuario)}</span><div className="muted small">{c.contrato}</div></td>
                    <td data-r="Vendedor">{titulo(c.l.vendedor)}<div className="muted small">{titulo(c.supervisor)}</div></td>
                    <td data-r="Hapvida"><span className="selo c-vermelho">{titulo(c.situacao)}</span></td>
                    <td data-r="Pagamento"><span className={`selo c-${STATUS[c.l.status].cor}`}>{STATUS[c.l.status].label}</span>{c.l.dataPgto && <div className="muted small">pago {dataBR(c.l.dataPgto)}</div>}</td>
                    <td className="r num" data-r="Comissão">{brl(c.l.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {aba === "parcelas" && (
            <table className="cartoes">
              <thead><tr><th>Parcela</th><th>Cliente / usuário</th><th>Vendedor</th><th>Cadastro</th><th>Pagamento</th><th className="r">Valor base</th></tr></thead>
              <tbody>
                {parcelas.map((p) => (
                  <tr key={`${p.codUsuario}-${p.parcela}`}>
                    <td data-r="Parcela"><span className="selo c-verde">{p.parcela}ª confirmada</span></td>
                    <td className="lead"><span className="nome">{titulo(p.l.cliente || p.usuario)}</span><div className="muted small">{p.codUsuario}</div></td>
                    <td data-r="Vendedor">{titulo(p.l.vendedor)}<div className="muted small">{titulo(p.supervisor)}</div></td>
                    <td className="num" data-r="Cadastro">{dataBR(p.dataCadastro)}</td>
                    <td data-r="Pagamento">{p.naPlanilha === "pendente" ? <span className="selo c-amarelo">Pendente</span> : <span className="selo c-cinza">Não lançada</span>}</td>
                    <td className="r num" data-r="Valor base">{brl(p.l.valorBase)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {aba === "portal" && (
            <>
              <div className="muted small" style={{ padding: "10px 14px" }}>Processados no Portal do Corretor que ainda não aparecem no Analítico Individual. Costuma levar alguns dias; o que estiver parado há mais tempo merece atenção.</div>
              <table className="cartoes">
                <thead><tr><th>Processado em</th><th>Cliente / orçamento</th><th>Vendedor</th><th>Praça</th><th className="r">Vidas</th><th className="r">Valor</th></tr></thead>
                <tbody>
                  {portal.map((o) => (
                    <tr key={`${o.praca}-${o.orcamento}`}>
                      <td className="num" data-r="Processado">{dataBR(o.dataStatus || o.dataEnvio)}</td>
                      <td className="lead"><span className="nome">{titulo(o.beneficiario)}</span><div className="muted small">Orç. {o.orcamento}</div></td>
                      <td data-r="Vendedor">{titulo(o.vendedor)}<div className="muted small">{titulo(o.supervisor)}</div></td>
                      <td data-r="Praça">{titulo(o.nomePraca)}</td>
                      <td className="r num" data-r="Vidas">{int(o.vidas)}</td>
                      <td className="r num" data-r="Valor">{brl(o.valor)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {(aba === "repique" || aba === "adesao") && (
            <>
              <div className="muted small" style={{ padding: "10px 14px" }}>
                {aba === "repique"
                  ? "Empresas que entraram direto no vitalício, a partir da 5ª parcela — as parcelas 1ª a 4ª não entraram por ser repique."
                  : "Clientes que não pagaram a 1ª parcela (adesão), mas pagaram a 2ª, 3ª ou 4ª."}
              </div>
              <table className="cartoes">
                <thead><tr><th>Empresa</th><th>Vendedor</th><th className="r">1ª parcela</th><th className="r">Última</th><th>Último venc.</th><th className="r">Lançamentos</th><th className="r">Usuários</th></tr></thead>
                <tbody>
                  {(aba === "repique" ? repique : adesao).map((g) => (
                    <tr key={g.codEmpresa}>
                      <td className="lead"><span className="nome">{titulo(g.empresa)}</span><div className="muted small">{g.codEmpresa}</div></td>
                      <td data-r="Vendedor">{titulo(g.vendedor)}<div className="muted small">{titulo(g.supervisor)}</div></td>
                      <td className="r num" data-r="1ª parcela">{g.primeira}ª</td>
                      <td className="r num" data-r="Última">{g.ultima}ª</td>
                      <td className="num" data-r="Último venc.">{dataBR(g.ultimoVenc)}</td>
                      <td className="r num" data-r="Lançamentos">{int(g.lancamentos)}</td>
                      <td className="r num" data-r="Usuários">{int(g.usuarios)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {qtd[aba] === 0 && (
            <div className="vazio">{aba === "repique" || aba === "adesao" || rel.contratos.length ? "Nada para conferir aqui." : "Aguardando a primeira atualização."}</div>
          )}
        </div>

        <div className="rodape-info">
          <span>
            {coleta ? `Atualizado em ${new Date(coleta.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })} · atualiza toda madrugada` : ""}
          </span>
        </div>
      </main>
    </>
  );
}
