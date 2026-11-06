import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { gravarColeta } from "@/lib/hapvida";
import { getDados, garantirApelidos } from "@/lib/data";
import { getProducao } from "@/lib/producao";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recebe os orçamentos coletados pelo robô (GitHub Actions) e grava na planilha "Acessos Painel".
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const dados = await req.json();
  if (!Array.isArray(dados?.linhas) || !Array.isArray(dados?.pracas)) return NextResponse.json({ erro: "formato inválido" }, { status: 400 });
  try {
    // supervisor de cada vendedor: TABELA VENDEDORES (produção); se não tiver, a última venda na Pagamentos
    await garantirApelidos();
    const [prod, pag] = await Promise.all([getProducao(), getDados()]);
    const supPag = new Map<string, string>();
    for (const l of pag.lancamentos) if (l.codVendedor && !supPag.has(l.codVendedor)) supPag.set(l.codVendedor, l.supervisor);
    const supDe = (cod: string) => prod.vend.get(cod)?.sup || supPag.get(cod) || "";
    const r = await gravarColeta(dados, supDe);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    console.error("Falha gravando coleta Hapvida:", e);
    return NextResponse.json({ erro: String(e) }, { status: 500 });
  }
}
