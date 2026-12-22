import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { batchGet, batchUpdateDigitado } from "@/lib/sheets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Planilha COBRANÇAS PIM SÃO PAULO (aba PIM). Recebe do robô hapvida-cobrancas (cobrancas-pim.mjs) o
// Relatório de Vencimento Empresa das praças 0241 e 194A: uma mensalidade (o boleto de maior valor) por empresa e
// mês de vencimento (o mês anterior), com a parcela (meses entre cadastro e vencimento + 1) e se está LIQUIDADA.
//  1) Relatório: acha a linha da aba PIM pela razão social (e, se houver mais de uma, pela data da venda mais
//     próxima do cadastro, até 45 dias). Mensalidade liquidada → "PG" na coluna da parcela (SEGUNDA…SEXTA, as que existirem na aba),
//     se estiver NP, #N/A ou vazia; e preenche "Data pg" (data do pagamento) e "Data atual" (hoje) se estiverem vazias.
//  2) NDI: as que continuam #N/A (vendas de outras filiais, que não saem no relatório) → "PG" se a empresa está na
//     planilha "Parcela do Vendedor NDI SP" (aba PIM 2025/26) com aquela parcela, vencendo depois da data da venda.
// Nunca mexe em PG, CANCELADO etc. { empresas: [praça, código, nome, cadastro, mês venc, parcela, pago, data pg][], simular? }
const PARCELAS: Record<number, string> = { 2: "SEGUNDA", 3: "TERCEIRA", 4: "QUARTA", 5: "QUINTA", 6: "SEXTA" };
const col = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26)));
const up = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();
/** Razão social para cruzar: sem acento, só letras, sem LTDA/ME/EPP/EIRELI/SA/SS. */
const nomeChave = (v: unknown) =>
  up(v).replace(/[^A-Z ]/g, " ").replace(/\b(LTDA|ME|EPP|EIRELI|S A|SA|SS)\b/g, " ").replace(/\s+/g, " ").trim();
/** dd/mm/aa(aa) ou aaaa-mm-dd → Date (meia-noite UTC) */
const data = (s: unknown): Date | null => {
  const t = String(s ?? "").trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) return new Date(Date.UTC(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2] - 1, +m[1]));
  return null;
};
const DIA = 86_400_000;
const br = (d: Date) => `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;

export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const body = await req.json();
  const empresas: [string, string, string, string, string, number, boolean, string][] = Array.isArray(body?.empresas) ? body.empresas : [];
  if (!empresas.length && !(Array.isArray(body?.codigos) && body.codigos.length)) return NextResponse.json({ erro: "nenhuma empresa recebida" }, { status: 400 });

  try {
    // destino "fortaleza" = COBRANÇAS PIM (praças de Fortaleza, sem NDI); senão COBRANÇAS PIM SÃO PAULO (com NDI)
    const fortaleza = body?.destino === "fortaleza";
    const PLAN = fortaleza ? config.cobrancasPimSheetId : config.cobrancasPimSpSheetId;
    const ABA = fortaleza ? config.abaCobrancasPim : config.abaCobrancasPimSp;
    const [[linhas], [ndi]] = await Promise.all([
      batchGet(PLAN, [`'${ABA}'!A1:BZ`]),
      fortaleza ? Promise.resolve([[] as string[][]]) : batchGet(config.ndiSheetId, [`'${config.abaPim}'!H2:R`]),
    ]);
    const cab = (linhas[0] || []).map(up);
    const cNome = cab.indexOf("RAZAO SOCIAL");
    const cData = cab.indexOf("DATA");
    if (cNome < 0 || cData < 0) throw new Error("colunas Razão Social / Data não encontradas na aba PIM");
    const cParc: Record<number, number> = {};
    for (const [p, nome] of Object.entries(PARCELAS)) {
      const c = cab.indexOf(nome);
      if (c < 0) { if (+p <= 4) throw new Error(`coluna ${nome} não encontrada`); continue; } // QUINTA/SEXTA: só se a aba tiver
      cParc[+p] = c;
    }

    // aba PIM: razão social → linhas (índice, data da venda)
    const porNome = new Map<string, { i: number; d: Date }[]>();
    for (let i = 1; i < linhas.length; i++) {
      const n = nomeChave(linhas[i][cNome]);
      const d = data(linhas[i][cData]);
      if (!n || !d) continue;
      if (!porNome.has(n)) porNome.set(n, []);
      porNome.get(n)!.push({ i, d });
    }

    const hoje = br(new Date(Date.now() - 3 * 3600_000));
    const celulas = new Map<string, string>(); // "linha|coluna" → valor (para não escrever 2x)
    const marcarPG = new Set<string>(); // "linha|parcela" já marcadas nesta rodada
    const res = {
      relatorio: { empresas: empresas.length, casadas: 0, semLinha: 0, marcados: {} as Record<string, number>, antes: {} as Record<string, number>, naoPagasNP: 0, semColuna: {} as Record<string, number> },
      ndi: { marcados: {} as Record<string, number> },
      linhasAlteradas: [] as number[],
    };
    const atual = (i: number, c: number) => up(linhas[i]?.[c]);
    const vazia = (i: number, c: number) => !String(linhas[i]?.[c] ?? "").trim();

    // 0) CÓDIGO DA EMPRESA na coluna "Login" (R): o que já está lá vale; para as vazias, acha a empresa pelo nome e pela
    //    data da venda mais próxima do cadastro (até 45 dias). Cada código vai para uma linha só (a de data mais próxima).
    const cLogin = cab.indexOf("LOGIN");
    const porCodigo = new Map<string, number>();
    const codigosRes = { recebidos: 0, jaNaPlanilha: 0, preenchidos: 0, semLinha: 0, daNdi: 0 };
    if (cLogin >= 0) {
      for (let i = 1; i < linhas.length; i++) {
        const v = up(linhas[i][cLogin]);
        if (v) porCodigo.set(v, i);
      }
      const codigos: string[][] = Array.isArray(body?.codigos) ? body.codigos : [];
      codigosRes.recebidos = codigos.length;
      const propostas: { cod: string; i: number; dist: number }[] = [];
      for (const [, codRaw, nome, cad] of codigos) {
        const cod = up(codRaw);
        if (!cod) continue;
        if (porCodigo.has(cod)) { codigosRes.jaNaPlanilha++; continue; }
        const dCad = data(cad);
        const cand = (porNome.get(nomeChave(nome)) || []).filter((x) => vazia(x.i, cLogin));
        if (!dCad || !cand.length) { codigosRes.semLinha++; continue; }
        for (const x of cand) {
          const dist = Math.abs(+x.d - +dCad);
          if (dist <= 45 * DIA) propostas.push({ cod, i: x.i, dist });
        }
      }
      propostas.sort((a, b) => a.dist - b.dist);
      const linhaUsada = new Set<number>();
      for (const pr of propostas) {
        if (porCodigo.has(pr.cod) || linhaUsada.has(pr.i)) continue;
        porCodigo.set(pr.cod, pr.i);
        linhaUsada.add(pr.i);
        celulas.set(`${pr.i}|${cLogin}`, pr.cod);
        codigosRes.preenchidos++;
      }
      codigosRes.semLinha = codigos.length - codigosRes.jaNaPlanilha - codigosRes.preenchidos;

      // as que continuam sem código (vendas de outras filiais, que não saem no relatório): CD EMPRESA da planilha da NDI,
      // só quando o nome é de uma única linha vazia na aba e de um único código na NDI que ainda não está na aba.
      const ndiCod = new Map<string, Set<string>>();
      for (const r of ndi) {
        const n = nomeChave(r[1]);
        const cod = up(r[0]);
        if (!n || !cod) continue;
        if (!ndiCod.has(n)) ndiCod.set(n, new Set());
        ndiCod.get(n)!.add(cod);
      }
      for (const [n, lista] of porNome) {
        const vazias = lista.filter((x) => vazia(x.i, cLogin) && !celulas.has(`${x.i}|${cLogin}`));
        if (vazias.length !== 1 || lista.length !== 1) continue;
        const cods = [...(ndiCod.get(n) || [])].filter((c) => !porCodigo.has(c));
        if (cods.length !== 1) continue;
        porCodigo.set(cods[0], vazias[0].i);
        celulas.set(`${vazias[0].i}|${cLogin}`, cods[0]);
        codigosRes.daNdi++;
      }
    }

    // 1) Relatório de Vencimento Empresa
    for (const [, codRaw, nome, cad, , parc, pago, dtPg] of empresas) {
      const c = cParc[Number(parc)];
      const dCad = data(cad);
      if (!dCad) continue;
      if (c === undefined) { res.relatorio.semColuna[`${parc}ª`] = (res.relatorio.semColuna[`${parc}ª`] || 0) + 1; continue; }
      // pelo código da empresa (coluna Login), se a linha já tiver; senão pelo nome + data da venda
      const iCod = porCodigo.get(up(codRaw));
      let melhor: { i: number; d: Date } | undefined;
      if (iCod !== undefined) melhor = { i: iCod, d: dCad };
      else {
        const cand = porNome.get(nomeChave(nome));
        if (!cand?.length) { res.relatorio.semLinha++; continue; }
        melhor = cand.reduce((a, b) => (Math.abs(+b.d - +dCad) < Math.abs(+a.d - +dCad) ? b : a));
        if (Math.abs(+melhor.d - +dCad) > 45 * DIA) { res.relatorio.semLinha++; continue; }
      }
      res.relatorio.casadas++;
      const v = atual(melhor.i, c);
      if (!pago) { if (v === "NP") res.relatorio.naoPagasNP++; continue; }
      if (v !== "" && v !== "NP" && v !== "#N/A") continue;
      const k = `${melhor.i}|${parc}`;
      if (marcarPG.has(k)) continue;
      marcarPG.add(k);
      res.relatorio.antes[v || "(vazio)"] = (res.relatorio.antes[v || "(vazio)"] || 0) + 1;
      res.relatorio.marcados[`${parc}ª`] = (res.relatorio.marcados[`${parc}ª`] || 0) + 1;
      celulas.set(`${melhor.i}|${c}`, "PG");
      const dp = data(dtPg);
      if (dp && vazia(melhor.i, c + 1)) celulas.set(`${melhor.i}|${c + 1}`, br(dp));
      if (vazia(melhor.i, c + 2)) celulas.set(`${melhor.i}|${c + 2}`, hoje);
    }

    // 2) NDI para as #N/A: empresa → [parcela, vencimento]
    const ndiPorNome = new Map<string, { p: number; v: Date }[]>();
    for (const r of ndi) {
      const n = nomeChave(r[1]);
      const p = Number(String(r[10] ?? "").trim());
      const v = data(r[3]);
      if (!n || !p || !v) continue;
      if (!ndiPorNome.has(n)) ndiPorNome.set(n, []);
      ndiPorNome.get(n)!.push({ p, v });
    }
    for (const [n, lista] of porNome) {
      const parcs = ndiPorNome.get(n);
      if (!parcs) continue;
      for (const { i, d } of lista) {
        for (const [p, c] of Object.entries(cParc)) {
          if (atual(i, c) !== "#N/A" || marcarPG.has(`${i}|${p}`)) continue;
          const ok = parcs.some((x) => x.p === +p && +x.v >= +d - 10 * DIA && +x.v <= +d + 31 * (+p + 1) * DIA);
          if (!ok) continue;
          marcarPG.add(`${i}|${p}`);
          celulas.set(`${i}|${c}`, "PG");
          res.ndi.marcados[`${p}ª`] = (res.ndi.marcados[`${p}ª`] || 0) + 1;
        }
      }
    }

    const dados = [...celulas.entries()].map(([k, v]) => {
      const [i, c] = k.split("|").map(Number);
      return { range: `'${ABA}'!${col(c)}${i + 1}`, values: [[v]] };
    });
    res.linhasAlteradas = [...new Set([...marcarPG].map((k) => Number(k.split("|")[0]) + 1))].sort((a, b) => a - b);
    if (!body.simular) for (let k = 0; k < dados.length; k += 500) await batchUpdateDigitado(PLAN, dados.slice(k, k + 500));
    return NextResponse.json({ ok: true, simulado: !!body.simular, celulas: dados.length, codigos: codigosRes, ...res, linhasAlteradas: res.linhasAlteradas.length });
  } catch (e) {
    console.error("Falha COBRANÇAS PIM SP:", e);
    return NextResponse.json({ erro: String(e) }, { status: 500 });
  }
}
