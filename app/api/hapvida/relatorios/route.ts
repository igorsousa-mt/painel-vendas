import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { gravarRelatorios } from "@/lib/hapvidaRel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recebe os relatórios do Controle de Relatórios (robô no GitHub Actions) e grava na planilha "Acessos Painel".
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const d = await req.json();
  if (!Array.isArray(d?.contratos) || !Array.isArray(d?.parcelas) || !Array.isArray(d?.pracas)) return NextResponse.json({ erro: "formato inválido" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await gravarRelatorios(d)) });
  } catch (e) {
    console.error("Falha gravando relatórios Hapvida:", e);
    return NextResponse.json({ erro: String(e) }, { status: 500 });
  }
}
