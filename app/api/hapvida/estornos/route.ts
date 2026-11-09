import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { gravarEstornos } from "@/lib/hapvidaEst";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recebe os estornos do Portal de Comissão (robô no GitHub Actions) e grava na planilha "Acessos Painel".
export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const d = await req.json();
  if (!Array.isArray(d?.estornos) || !Array.isArray(d?.pracas) || !Array.isArray(d?.refs)) return NextResponse.json({ erro: "formato inválido" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await gravarEstornos(d)) });
  } catch (e) {
    console.error("Falha gravando estornos Hapvida:", e);
    return NextResponse.json({ erro: String(e) }, { status: 500 });
  }
}
