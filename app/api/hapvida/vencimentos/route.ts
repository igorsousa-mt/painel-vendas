import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { gravarVencimentos } from "@/lib/hapvidaVenc";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recebe os Relatórios de Vencimento (robô no GitHub Actions) e grava na planilha "Acessos Painel".
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const d = await req.json();
  if (!Array.isArray(d?.linhas) || !Array.isArray(d?.pracas) || !/^\d{4}-\d{2}$/.test(String(d?.inicio || ""))) return NextResponse.json({ erro: "formato inválido" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await gravarVencimentos(d)) });
  } catch (e) {
    console.error("Falha gravando vencimentos Hapvida:", e);
    return NextResponse.json({ erro: String(e) }, { status: 500 });
  }
}
