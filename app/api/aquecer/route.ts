import { NextResponse } from "next/server";
import { getDados, garantirApelidos } from "@/lib/data";
import { getProducao } from "@/lib/producao";
import { getOrcamentos } from "@/lib/hapvida";
import { getRelatorios } from "@/lib/hapvidaRel";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Mantém o servidor acordado (chamado a cada 5 min por um monitor externo).
// Só carrega os dados quando o servidor acabou de ligar; nas outras vezes responde na hora,
// sem gastar processamento (os dados se atualizam quando alguém usa o painel).
let aquecido = false;

export async function GET() {
  const t0 = Date.now();
  if (!aquecido) {
    await garantirApelidos().catch(() => {});
    await Promise.all([getDados().catch(() => null), getProducao().catch(() => null), getOrcamentos().catch(() => null), getRelatorios().catch(() => null)]);
    aquecido = true;
    return NextResponse.json({ ok: true, carregou: true, ms: Date.now() - t0 });
  }
  return NextResponse.json({ ok: true, carregou: false });
}
