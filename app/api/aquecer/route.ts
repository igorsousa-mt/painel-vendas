import { NextResponse } from "next/server";
import { getDados, garantirApelidos } from "@/lib/data";
import { getProducao } from "@/lib/producao";
import { getOrcamentos } from "@/lib/hapvida";
import { getRelatorios } from "@/lib/hapvidaRel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Mantém o servidor acordado e com os dados já carregados (chamado pelo robô "manter acordado").
export async function GET() {
  const t0 = Date.now();
  await garantirApelidos().catch(() => {});
  await Promise.all([getDados().catch(() => null), getProducao().catch(() => null), getOrcamentos().catch(() => null), getRelatorios().catch(() => null)]);
  return NextResponse.json({ ok: true, ms: Date.now() - t0 });
}
