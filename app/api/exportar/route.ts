import { getSessao } from "@/lib/auth";
import { getDados, STATUS, FONTES } from "@/lib/data";
import { lerFiltros, visiveis, aplicar, verValorEstorno } from "@/lib/consulta";
import { dataBR } from "@/lib/formato";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const sessao = await getSessao();
  if (!sessao) return new Response("Não autorizado", { status: 401 });
  const sp: Record<string, string[]> = {};
  for (const [k, v] of new URL(req.url).searchParams) (sp[k] ??= []).push(v);
  const f = lerFiltros(sp, new Date().toISOString().slice(0, 7));
  const dados = await getDados();
  const lista = aplicar(visiveis(dados.lancamentos, sessao), f, ["pagina"]);
  const vvEst = verValorEstorno(sessao);

  const cab = ["Data", "Origem", "Supervisor", "Vendedor", "Cod. Vendedor", "Cliente", "Contrato/Usuário", "Empresa", "Filial", "Parcela", "%", "Valor base", "Comissão", "Valor pago", "Status", "Situação original", "Pago em", "Pagamento previsto", "2ª parcela", "3ª parcela"];
  if (sessao.soParcela1) cab.splice(-2); // acesso restrito: só a 1ª parcela
  const esc = (v: string | number) => {
    const s = typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v ?? "");
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const linhas = lista.map((l) =>
    [dataBR(l.dataVenda), FONTES[l.fonte].curto, l.supervisor, l.vendedor, l.codVendedor, l.cliente, l.contrato, l.empresa, l.filial, l.parcela, l.percentual, l.valorBase, l.valor, l.valorPago, STATUS[l.status].label, l.statusTexto, dataBR(l.dataPgto), l.dataPrevista ? dataBR(l.dataPrevista) : "", l.fonte === "ind_ne" ? l.parcela2 : "", l.fonte === "ind_ne" ? l.parcela3 : ""]
      .map((v, i) => (l.status === "estorno" && !vvEst && i >= 11 && i <= 13 ? "" : v)) // valor do estorno: só master e cobrança
      .slice(0, cab.length)
      .map(esc)
      .join(";"),
  );
  const csv = "﻿" + [cab.join(";"), ...linhas].join("\r\n");
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="lancamentos-${f.periodo.join("_")}.csv"`,
    },
  });
}
