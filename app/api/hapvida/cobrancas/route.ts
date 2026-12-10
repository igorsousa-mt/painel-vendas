import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { batchGet, batchUpdateDigitado } from "@/lib/sheets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recebe do robô hapvida-cobrancas as matrículas (= nº da proposta) com parcela confirmada no
// "Relatório de Confirmação Parcelas Vendedor" e marca "PG" na coluna da parcela (SEGUNDA … SEXTA).
// Só mexe na célula da parcela, e só quando ela está como NP (ou vazia). Não toca em DATA PG nem nas outras colunas.
// Cada parcela só olha as linhas dos meses de venda que vieram em `meses` (antecipada e confirmada daquela parcela),
// pela coluna MÊS + ANO da planilha, e só cruza com o relatório do mesmo mês.
// { confirmados: [praça, parcela, matrícula, "aaaa-mm"][], meses: [parcela, "aaaa-mm"][], simular?: boolean }
const MESES = ["JANEIRO", "FEVEREIRO", "MARCO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO", "NOVEMBRO", "DEZEMBRO"];
const PARCELAS: Record<number, string> = { 2: "SEGUNDA", 3: "TERCEIRA", 4: "QUARTA", 5: "QUINTA", 6: "SEXTA" };
const col = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));
const norm = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();

export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const body = await req.json();
  const confirmados: [string, number, string, string][] = Array.isArray(body?.confirmados) ? body.confirmados : [];
  const mesesDaParcela = new Map<number, Set<string>>();
  for (const [parc, mes] of (Array.isArray(body?.meses) ? body.meses : []) as [number, string][]) {
    if (!mesesDaParcela.has(Number(parc))) mesesDaParcela.set(Number(parc), new Set());
    mesesDaParcela.get(Number(parc))!.add(mes);
  }
  const planilhas = [
    { nome: "COBRANÇAS", id: config.cobrancasSheetId, aba: config.abaCobrancas, pracas: ["156", "735", "9050", "9876"] },
    { nome: "COBRANÇAS IND SÃO PAULO", id: config.cobrancasSpSheetId, aba: config.abaCobrancasSp, pracas: ["0241", "194A"] },
  ];
  const out = [];
  for (const pl of planilhas) {
    const r: { nome: string; marcados: number; porParcela: Record<string, number>; valoresAntes: Record<string, number>; linhasNoMes: Record<string, number>; erro?: string } = { nome: pl.nome, marcados: 0, porParcela: {}, valoresAntes: {}, linhasNoMes: {} };
    try {
      // parcela → matrículas confirmadas (das praças desta planilha)
      const pagos = new Map<number, Set<string>>(); // parcela → "matrícula|aaaa-mm"
      for (const [praca, parc, mat, mes] of confirmados) {
        if (!pl.pracas.includes(String(praca).toUpperCase())) continue;
        if (!pagos.has(Number(parc))) pagos.set(Number(parc), new Set());
        pagos.get(Number(parc))!.add(`${String(mat).replace(/\D/g, "")}|${mes}`);
      }
      const [linhas] = await batchGet(pl.id, [`'${pl.aba}'!A1:BZ`]);
      const cab = (linhas[0] || []).map(norm);
      const cMes = cab.indexOf("MES");
      const cAno = cab.indexOf("ANO");
      if (cMes < 0 || cAno < 0) throw new Error("colunas MÊS / ANO não encontradas");
      const mesDaLinha = (l: string[]) => {
        const m = MESES.indexOf(norm(l[cMes]));
        const a = String(l[cAno] || "").replace(/\D/g, "");
        return m >= 0 && a.length === 4 ? `${a}-${String(m + 1).padStart(2, "0")}` : "";
      };
      const dados: { range: string; values: string[][] }[] = [];
      for (const [parc, nomeCol] of Object.entries(PARCELAS)) {
        const c = cab.indexOf(nomeCol);
        const set = pagos.get(Number(parc));
        const meses = mesesDaParcela.get(Number(parc));
        if (c < 0 || !set?.size || !meses?.size) continue;
        for (let i = 1; i < linhas.length; i++) {
          const prop = String(linhas[i][0] || "").replace(/\D/g, "");
          const mes = mesDaLinha(linhas[i]);
          if (!prop || !meses.has(mes)) continue; // só os meses que a cobrança trabalha nesta parcela
          r.linhasNoMes[`${parc}ª`] = (r.linhasNoMes[`${parc}ª`] || 0) + 1;
          if (!set.has(`${prop}|${mes}`)) continue;
          const atual = norm(linhas[i][c]);
          if (atual !== "" && atual !== "NP") continue; // só troca NP (ou vazio); PG, CANCELADO, ADM, FALECIMENTO… ficam como estão
          r.valoresAntes[atual || "(vazio)"] = (r.valoresAntes[atual || "(vazio)"] || 0) + 1;
          dados.push({ range: `'${pl.aba}'!${col(c)}${i + 1}`, values: [["PG"]] });
          r.porParcela[`${parc}ª`] = (r.porParcela[`${parc}ª`] || 0) + 1;
        }
      }
      r.marcados = dados.length;
      if (!body.simular) for (let k = 0; k < dados.length; k += 500) await batchUpdateDigitado(pl.id, dados.slice(k, k + 500));
    } catch (e) {
      r.erro = String(e);
    }
    out.push(r);
  }
  const erro = out.some((r) => r.erro);
  return NextResponse.json({ ok: !erro, simulado: !!body.simular, planilhas: out }, { status: erro ? 500 : 200 });
}
