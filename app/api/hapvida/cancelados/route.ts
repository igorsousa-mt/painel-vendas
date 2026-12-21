import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { batchGet, batchUpdateDigitado } from "@/lib/sheets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recebe do robô hapvida-cobrancas (cancelados.mjs) o Relatório Analítico de Vendas Por Escritório Individual:
// [praça, contrato, cadastro, usuário, situação, vidas]. Acha a linha da planilha de cobrança pelo nome do cliente
// (coluna CLIENTE) e a data da venda (coluna DATA, até 7 dias do cadastro; havendo mais de uma, a mais próxima) e:
//   - CARTEIRINHA (se a coluna existir e estiver vazia) ← contrato;
//   - situação CANCELADO → "CANCELADO" nas colunas SEGUNDA…SEXTA que estão NP ou vazias (PG e o resto ficam).
// { contratos: [...][], simular?: boolean }
const PARCELAS = ["SEGUNDA", "TERCEIRA", "QUARTA", "QUINTA", "SEXTA"];
const col = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));
const up = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
const nomeChave = (v: unknown) => up(v).replace(/[^A-Z ]/g, " ").replace(/\s+/g, " ").trim();
const data = (s: unknown): number | null => {
  const m = String(s ?? "").trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  return m ? Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]) : null;
};
const DIA = 86_400_000;

export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const body = await req.json();
  const contratos: string[][] = Array.isArray(body?.contratos) ? body.contratos : [];
  if (!contratos.length) return NextResponse.json({ erro: "nenhum contrato recebido" }, { status: 400 });
  const planilhas = [
    { nome: "COBRANÇAS", id: config.cobrancasSheetId, aba: config.abaCobrancas, pracas: ["156", "735", "9050", "9876"] },
    { nome: "COBRANÇAS IND SÃO PAULO", id: config.cobrancasSpSheetId, aba: config.abaCobrancasSp, pracas: ["0241", "194A"] },
  ];
  const out = [];
  for (const pl of planilhas) {
    const r = {
      nome: pl.nome,
      contratos: 0,
      casados: 0,
      semLinha: 0,
      semLinhaPorMes: {} as Record<string, number>,
      colunaCarteirinha: false,
      carteirinhas: 0,
      cancelados: 0,
      celulasCancelado: 0,
      jaCancelados: 0,
      canceladoNaPlanilhaMasAtivo: 0,
      linhasCancelado: [] as number[],
      erro: undefined as string | undefined,
    };
    try {
      const daPl = contratos.filter((c) => pl.pracas.includes(String(c[0]).toUpperCase()));
      r.contratos = daPl.length;
      const [linhas] = await batchGet(pl.id, [`'${pl.aba}'!A1:BZ`]);
      const cab = (linhas[0] || []).map(up);
      const cNome = cab.indexOf("CLIENTE");
      const cData = cab.indexOf("DATA");
      const cCart = cab.indexOf("CARTEIRINHA");
      r.colunaCarteirinha = cCart >= 0;
      const cParc = PARCELAS.map((p) => cab.indexOf(p)).filter((c) => c >= 0);
      if (cNome < 0 || cData < 0 || !cParc.length) throw new Error("colunas CLIENTE / DATA / parcelas não encontradas");

      const porNome = new Map<string, { i: number; d: number }[]>();
      for (let i = 1; i < linhas.length; i++) {
        const n = nomeChave(linhas[i][cNome]);
        const d = data(linhas[i][cData]);
        if (!n || d === null) continue;
        if (!porNome.has(n)) porNome.set(n, []);
        porNome.get(n)!.push({ i, d });
      }
      const dados: { range: string; values: string[][] }[] = [];
      const usadas = new Set<number>();
      const linhasCanc = new Set<number>();
      // os mais recentes primeiro não importa: cada contrato procura a sua linha pela data mais próxima
      for (const [, contrato, cad, usuario, situacao] of daPl) {
        const dCad = data(cad);
        const cand = porNome.get(nomeChave(usuario)) || [];
        const melhor = dCad === null || !cand.length ? null : cand.reduce((a, b) => (Math.abs(b.d - dCad) < Math.abs(a.d - dCad) ? b : a));
        if (!melhor || Math.abs(melhor.d - (dCad as number)) > 7 * DIA) {
          r.semLinha++;
          const mes = String(cad).slice(3);
          r.semLinhaPorMes[mes] = (r.semLinhaPorMes[mes] || 0) + 1;
          continue;
        }
        if (usadas.has(melhor.i)) continue; // a mesma linha já casou com outro contrato
        usadas.add(melhor.i);
        r.casados++;
        const l = linhas[melhor.i];
        if (cCart >= 0 && !String(l[cCart] ?? "").trim()) {
          dados.push({ range: `'${pl.aba}'!${col(cCart)}${melhor.i + 1}`, values: [[contrato]] });
          r.carteirinhas++;
        }
        const cancelado = up(situacao).startsWith("CANCEL");
        const marcadas = cParc.filter((c) => up(l[c]).startsWith("CANCEL"));
        if (!cancelado) {
          if (marcadas.length) r.canceladoNaPlanilhaMasAtivo++;
          continue;
        }
        r.cancelados++;
        if (marcadas.length) r.jaCancelados++;
        for (const c of cParc) {
          const v = up(l[c]);
          if (v !== "" && v !== "NP") continue;
          dados.push({ range: `'${pl.aba}'!${col(c)}${melhor.i + 1}`, values: [["CANCELADO"]] });
          r.celulasCancelado++;
          linhasCanc.add(melhor.i + 1);
        }
      }
      r.linhasCancelado = [...linhasCanc].sort((a, b) => a - b).slice(0, 50);
      if (!body.simular) for (let k = 0; k < dados.length; k += 500) await batchUpdateDigitado(pl.id, dados.slice(k, k + 500));
    } catch (e) {
      r.erro = String(e);
    }
    out.push(r);
  }
  const erro = out.some((r) => r.erro);
  return NextResponse.json({ ok: !erro, simulado: !!body.simular, planilhas: out }, { status: erro ? 500 : 200 });
}
