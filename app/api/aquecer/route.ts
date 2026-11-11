import { NextResponse } from "next/server";
import { getDados, garantirApelidos, salvarSnapshotDados } from "@/lib/data";
import { getProducao, salvarSnapshotProducao } from "@/lib/producao";
import { getOrcamentos } from "@/lib/hapvida";
import { getRelatorios } from "@/lib/hapvidaRel";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Atualização automática (Vercel Cron, a cada 5 min — ver vercel.json):
//   relê todas as planilhas, deixa o servidor com os dados novos na memória e grava a
//   "fotografia" no Vercel Blob, para que qualquer servidor novo abra o painel na hora.
// Chamadas de fora (monitor externo) só garantem que o servidor está ligado, sem gastar processamento.
let aquecido = false;

export async function GET(req: Request) {
  const t0 = Date.now();
  const doCron = (req.headers.get("user-agent") || "").includes("vercel-cron");
  const segredo = process.env.CRON_SECRET;
  if (doCron && segredo && req.headers.get("authorization") !== `Bearer ${segredo}`) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }
  if (doCron) {
    await garantirApelidos().catch(() => {});
    await Promise.all([getDados(true).catch(() => null), getProducao(true).catch(() => null), getOrcamentos(true).catch(() => null), getRelatorios(true).catch(() => null)]);
    await Promise.all([salvarSnapshotDados(), salvarSnapshotProducao()]);
    aquecido = true;
    return NextResponse.json({ ok: true, atualizou: true, ms: Date.now() - t0 });
  }
  if (!aquecido) {
    await garantirApelidos().catch(() => {});
    await Promise.all([getDados().catch(() => null), getProducao().catch(() => null), getOrcamentos().catch(() => null), getRelatorios().catch(() => null)]);
    aquecido = true;
    return NextResponse.json({ ok: true, carregou: true, ms: Date.now() - t0 });
  }
  return NextResponse.json({ ok: true, carregou: false });
}
