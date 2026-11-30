import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { batchGet, garantirLinhas, updateRangeDigitado } from "@/lib/sheets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recebe os adiantamentos do robô (Portal do Corretor > Relatório > Adiantamentos) e preenche a aba
// "Rascunho " da planilha "1 Parcela do Vendedor - copia":
//   A-G: um por documento (nº, CLIENTE, valor recebido, avulso, adiantado, data, praça)
//   I-R: uma por linha do "Visualizar" (nº, praça, cód. vendedor, vendedor, PROGRAMADO, valor, data, contrato, titular, repique)
// Cada lado continua depois da última linha preenchida dele; documento que já está na aba não entra de novo.
const ABA = "Rascunho ";

export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const d = await req.json();
  if (!Array.isArray(d?.esquerda) || !Array.isArray(d?.direita)) return NextResponse.json({ erro: "formato inválido" }, { status: 400 });
  try {
    const [colA, colI] = await batchGet(config.vendasSheetId, [`'${ABA}'!A:A`, `'${ABA}'!I:I`]);
    const doc = (s: unknown) => String(s ?? "").replace(/\D/g, "");
    const jaA = new Set(colA.map((r) => doc(r[0])).filter(Boolean));
    const jaI = new Set(colI.map((r) => doc(r[0])).filter(Boolean));
    const ultima = (col: string[][]) => {
      let n = col.length;
      while (n > 0 && !String(col[n - 1]?.[0] ?? "").trim()) n--;
      return n;
    };
    const esq = (d.esquerda as string[][]).filter((r) => doc(r[0]) && !jaA.has(doc(r[0])));
    const dir = (d.direita as string[][]).filter((r) => doc(r[0]) && !jaI.has(doc(r[0])));
    const iniA = ultima(colA) + 1;
    const iniI = ultima(colI) + 1;
    await garantirLinhas(config.vendasSheetId, ABA, Math.max(iniA + esq.length, iniI + dir.length));
    if (esq.length) await updateRangeDigitado(config.vendasSheetId, `'${ABA}'!A${iniA}:G${iniA + esq.length - 1}`, esq);
    if (dir.length) await updateRangeDigitado(config.vendasSheetId, `'${ABA}'!I${iniI}:R${iniI + dir.length - 1}`, dir);
    return NextResponse.json({
      ok: true,
      documentos: esq.length,
      linhas: dir.length,
      repetidosIgnorados: d.esquerda.length - esq.length + (d.direita.length - dir.length),
      aPartirDe: { esquerda: iniA, direita: iniI },
    });
  } catch (e) {
    console.error("Falha gravando adiantamentos:", e);
    return NextResponse.json({ erro: String(e) }, { status: 500 });
  }
}
