import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Agenda dos robôs (Vercel Cron — ver vercel.json):
//   o agendamento do próprio GitHub Actions estava pulando execuções, então quem marca a hora
//   agora é a Vercel, que pede ao GitHub para rodar o robô na hora certa.
// Precisa da variável GITHUB_DISPATCH_TOKEN (token do GitHub com permissão de Actions: escrita).
const REPO = "igorsousa-mt/painel-vendas";
const ROBOS: Record<string, string> = {
  relatorios: "hapvida-relatorios.yml",
  auditoria: "hapvida-auditoria.yml",
  cobrancas: "hapvida-cobrancas.yml",
  cancelados: "hapvida-cancelados.yml",
  orcamentos: "hapvida.yml",
  estornos: "hapvida-estornos.yml",
  vencimentos: "hapvida-vencimentos.yml",
  adiantamentos: "hapvida-adiantamentos.yml",
};

export async function GET(req: Request) {
  const doCron = (req.headers.get("user-agent") || "").includes("vercel-cron");
  const segredo = process.env.CRON_SECRET;
  if (!doCron || (segredo && req.headers.get("authorization") !== `Bearer ${segredo}`)) {
    return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  }
  const robo = new URL(req.url).searchParams.get("robo") || "";
  const arquivo = ROBOS[robo];
  if (!arquivo) return NextResponse.json({ erro: "robô desconhecido" }, { status: 400 });

  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return NextResponse.json({ erro: "GITHUB_DISPATCH_TOKEN não configurado" }, { status: 500 });

  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${arquivo}/dispatches`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "painel-amels",
    },
    body: JSON.stringify({ ref: "main" }),
    cache: "no-store",
  });
  if (!r.ok) {
    const txt = (await r.text().catch(() => "")).slice(0, 300);
    console.error("disparar", robo, r.status, txt);
    return NextResponse.json({ ok: false, robo, status: r.status, erro: txt }, { status: 502 });
  }
  return NextResponse.json({ ok: true, robo });
}
