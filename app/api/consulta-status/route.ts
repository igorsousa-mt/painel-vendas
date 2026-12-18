import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { getDados } from "@/lib/data";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Consulta do vendas-form (sistema da TI): dado um lote de contratos/propostas, diz só
// se a venda já está implantada na Hapvida e até qual parcela ela chegou.
// De propósito NÃO devolve valores, estornos, status de pagamento, datas, vendedor nem supervisor:
// a TI não tem acesso a nada do financeiro. Só leitura; protegido pelo token VENDAS_FORM_TOKEN.
const MAX_CONTRATOS = 200;

const chave = (c: unknown) => String(c ?? "").trim().toUpperCase();

export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.vendasFormToken || token !== config.vendasFormToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });

  const d = await req.json().catch(() => null);
  if (!Array.isArray(d?.contratos) || !d.contratos.every((c: unknown) => typeof c === "string"))
    return NextResponse.json({ erro: "formato inválido: esperado { contratos: string[] }" }, { status: 400 });
  if (d.contratos.length > MAX_CONTRATOS) return NextResponse.json({ erro: `no máximo ${MAX_CONTRATOS} contratos por consulta` }, { status: 400 });

  const { lancamentos, pimInfo, periciaInfo, mpeInfo } = await getDados();
  // maior parcela conhecida de cada contrato (estornos ficam de fora)
  const parcela = new Map<string, number>();
  for (const l of [...lancamentos, ...pimInfo, ...periciaInfo, ...(mpeInfo || [])]) {
    if (l.status === "estorno") continue;
    const k = chave(l.contrato);
    if (!k) continue;
    const n = parseInt(l.parcela, 10) || 1;
    parcela.set(k, Math.max(parcela.get(k) || 0, n));
  }
  // o mesmo contrato pode vir como contrato (3010X374868) ou como código do usuário (3010X374868009)
  const achar = (k: string) => {
    if (parcela.has(k)) return parcela.get(k)!;
    let max = 0;
    if (k.length >= 9) for (const [c, n] of parcela) if ((c.startsWith(k) || k.startsWith(c)) && Math.abs(c.length - k.length) <= 3) max = Math.max(max, n);
    return max;
  };

  const resultados: Record<string, { implantada: boolean; parcela: number | null }> = {};
  for (const contrato of d.contratos as string[]) {
    const n = achar(chave(contrato));
    resultados[contrato] = n ? { implantada: true, parcela: n } : { implantada: false, parcela: null };
  }
  return NextResponse.json({ resultados });
}
