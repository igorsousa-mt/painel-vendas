import Link from "next/link";
import { exigirSessao } from "@/lib/auth";
import { garantirApelidos, apelidar, getDados, STATUS, type Lancamento } from "@/lib/data";
import { getProducao } from "@/lib/producao";
import { getRelatorios, type ContratoHap, type ParcelaHap } from "@/lib/hapvidaRel";
import { brl, int, dataBR, titulo } from "@/lib/formato";
import Topo from "@/components/Topo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const INATIVO = /CANCEL|SUSPEN|INATIV|EXCLU|RESCI|DESLIG|INADIMP|BLOQ/;
const chave = (c: string) => String(c || "").trim().toUpperCase().slice(0, 11);

type Aba = "fora" | "cancelados" | "parcelas";

export default async function Conferencia({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sessao = await exigirSessao();
  const sp = await searchParams;
  await garantirApelidos();
  const master = sessao.perfil === "master";
  const [rel, dados, prod] = await Promise.all([getRelatorios(), getDados(), getProducao()]);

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

  // 1) processados na Hapvida que não estão na planilha
  const fora = rel.contratos
    .filter((c) => c.dataCadastro >= desde && !porContrato.has(chave(c.contrato)) && !INATIVO.test(c.situacao))
    .map((c) => ({ ...c, supervisor: supDe(c.codVendedor) }))
    .filter((c) => visivel(c.supervisor) && (!fSup || c.supervisor === fSup));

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

  const aba: Aba = sp.aba === "cancelados" || sp.aba === "parcelas" ? sp.aba : "fora";
  const sups = [...new Set([...fora, ...cancelados, ...parcelas].map((x) => x.supervisor))].sort();
  const link = (muda: Record<string, string>) => `/conferencia?${new URLSearchParams(Object.entries({ aba, supervisor: fSup, ...muda }).filter(([, v]) => v))}`;
  const coleta = rel.coleta;
  const falhas = coleta?.pracas.filter((p) => !p.ok) || [];
  const situacoes = Object.entries(rel.contratos.reduce<Record<string, number>>((a, c) => ((a[c.situacao || "—"] = (a[c.situacao || "—"] || 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);

  return (
    <>
      <Topo sessao={sessao} ativo="conferencia" />
      <main>
        {rel.erro && <div className="aviso">{rel.erro}</div>}
        {master && falhas.length > 0 && (
          <div className="aviso erro">Não consegui ler {falhas.map((p) => `${p.codigo} (${p.nome}: ${p.erro})`).join("; ")} na última coleta — mantive os dados anteriores.</div>
        )}

        <div className="secao-titulo" style={{ marginTop: 0 }}>
          <h2>Conferência Hapvida × planilha</h2>
          <span className="muted small">desde {dataBR(desde)} · Controle de Relatórios da Hapvida comparado com Pagamentos / Pgtos 150% / NDI</span>
        </div>

        <div className="kpis">
          <Link href={link({ aba: "fora" })} className={`card kpi ${aba === "fora" ? "destaque" : ""}`}>
            <div className="rot">Na Hapvida, fora da planilha</div><div className="val num" style={{ color: "var(--azul)" }}>{int(fora.length)}</div>
            <div className="sub">contratos processados ainda sem lançamento</div>
          </Link>
          <Link href={link({ aba: "cancelados" })} className={`card kpi ${aba === "cancelados" ? "destaque" : ""}`}>
            <div className="rot">Cancelados na Hapvida</div><div className="val num" style={{ color: "var(--vermelho)" }}>{int(cancelados.length)}</div>
            <div className="sub">mas pagos ou a pagar na planilha</div>
          </Link>
          <Link href={link({ aba: "parcelas" })} className={`card kpi ${aba === "parcelas" ? "destaque" : ""}`}>
            <div className="rot">Parcelas confirmadas</div><div className="val num" style={{ color: "var(--verde)" }}>{int(parcelas.length)}</div>
            <div className="sub">2ª/3ª paga pelo cliente, não paga na planilha</div>
          </Link>
          <div className="card kpi">
            <div className="rot">Contratos lidos na Hapvida</div><div className="val num">{int(rel.contratos.length)}</div>
            <div className="sub">{int(rel.parcelas.length)} parcelas confirmadas</div>
          </div>
        </div>

        {(master || meus.size > 1) && sups.length > 1 && (
          <div className="fontes" style={{ marginTop: 12 }}>
            <Link href={link({ supervisor: "" })} className={!fSup ? "ativo" : ""}>Todos</Link>
            {sups.map((s) => <Link key={s} href={link({ supervisor: s })} className={fSup === s ? "ativo" : ""}>{titulo(s)}</Link>)}
          </div>
        )}

        <div className="card tabela-wrap" style={{ marginTop: 12 }}>
          {aba === "fora" && (
            <table className="cartoes">
              <thead><tr><th>Cadastro</th><th>Cliente / contrato</th><th>Vendedor</th><th>Praça</th><th>Situação</th><th className="r">Vidas</th><th className="r">Valor</th></tr></thead>
              <tbody>
                {fora.sort((a, b) => b.dataCadastro.localeCompare(a.dataCadastro)).slice(0, 500).map((c) => (
                  <tr key={`${c.praca}-${c.contrato}-${c.usuario}`}>
                    <td className="num" data-r="Cadastro">{dataBR(c.dataCadastro)}</td>
                    <td className="lead"><span className="nome">{titulo(c.usuario)}</span><div className="muted small">{c.contrato}</div></td>
                    <td data-r="Vendedor">{titulo(nomeDe(c.codVendedor)) || c.codVendedor}<div className="muted small">{titulo(c.supervisor)}</div></td>
                    <td data-r="Praça">{titulo(c.nomePraca)}</td>
                    <td data-r="Situação">{titulo(c.situacao)}</td>
                    <td className="r num" data-r="Vidas">{int(c.vidas)}</td>
                    <td className="r num" data-r="Valor">{brl(c.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {aba === "cancelados" && (
            <table className="cartoes">
              <thead><tr><th>Cadastro</th><th>Cliente / contrato</th><th>Vendedor</th><th>Situação na Hapvida</th><th>Na planilha</th><th className="r">Comissão</th></tr></thead>
              <tbody>
                {cancelados.map((c) => (
                  <tr key={`${c.l.id}-${c.contrato}`}>
                    <td className="num" data-r="Cadastro">{dataBR(c.dataCadastro)}</td>
                    <td className="lead"><span className="nome">{titulo(c.l.cliente || c.usuario)}</span><div className="muted small">{c.contrato}</div></td>
                    <td data-r="Vendedor">{titulo(c.l.vendedor)}<div className="muted small">{titulo(c.supervisor)}</div></td>
                    <td data-r="Hapvida"><span className="selo c-vermelho">{titulo(c.situacao)}</span></td>
                    <td data-r="Planilha"><span className={`selo c-${STATUS[c.l.status].cor}`}>{STATUS[c.l.status].label}</span>{c.l.dataPgto && <div className="muted small">pago {dataBR(c.l.dataPgto)}</div>}</td>
                    <td className="r num" data-r="Comissão">{brl(c.l.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {aba === "parcelas" && (
            <table className="cartoes">
              <thead><tr><th>Parcela</th><th>Cliente / usuário</th><th>Vendedor</th><th>Cadastro</th><th>Na planilha</th><th className="r">Valor base</th></tr></thead>
              <tbody>
                {parcelas.sort((a, b) => a.supervisor.localeCompare(b.supervisor) || a.l.vendedor.localeCompare(b.l.vendedor)).map((p) => (
                  <tr key={`${p.codUsuario}-${p.parcela}`}>
                    <td data-r="Parcela"><span className="selo c-verde">{p.parcela}ª confirmada</span></td>
                    <td className="lead"><span className="nome">{titulo(p.l.cliente || p.usuario)}</span><div className="muted small">{p.codUsuario}</div></td>
                    <td data-r="Vendedor">{titulo(p.l.vendedor)}<div className="muted small">{titulo(p.supervisor)}</div></td>
                    <td className="num" data-r="Cadastro">{dataBR(p.dataCadastro)}</td>
                    <td data-r="Planilha">{p.naPlanilha === "pendente" ? <span className="selo c-amarelo">Pendente</span> : <span className="selo c-cinza">Não lançada</span>}</td>
                    <td className="r num" data-r="Valor base">{brl(p.l.valorBase)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {((aba === "fora" && !fora.length) || (aba === "cancelados" && !cancelados.length) || (aba === "parcelas" && !parcelas.length)) && (
            <div className="vazio">{rel.contratos.length ? "Nada para conferir aqui." : "Aguardando a primeira coleta dos relatórios da Hapvida."}</div>
          )}
          {aba === "fora" && fora.length > 500 && <div className="paginacao"><span className="muted">Mostrando 500 de {int(fora.length)}</span></div>}
        </div>

        <div className="rodape-info">
          <span>
            Fonte: Controle de Relatórios Hapvida{coleta ? ` · coletado em ${new Date(coleta.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" })} (${coleta.pracas.filter((p) => p.ok).length} de ${coleta.pracas.length} praças) · atualiza toda madrugada` : ""}
            {master && situacoes.length > 0 && ` · situações: ${situacoes.map(([s, n]) => `${titulo(s)} ${n}`).join(", ")}`}
          </span>
        </div>
      </main>
    </>
  );
}
