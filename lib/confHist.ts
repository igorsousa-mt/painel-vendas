// Histórico do índice de confirmação: aba "Período" das planilhas CONFIRMAÇÃO 2ª e CONFIRMAÇÃO 3º.
// Só individual (sem PIM) e sem 4ª parcela. O robô do Controle de Relatórios só tem os meses recentes,
// então a tela usa este histórico apenas nas competências/parcelas que o robô não trouxe.
import { config, isDemo } from "./config";
import { batchGet } from "./sheets";
import { parseNum } from "./data";
import type { ConfVend } from "./hapvidaRel";

export type ConfHist = ConfVend & { salao: string };

const DESDE = "2025-01"; // competências a partir daqui (ano passado e este)
const MES: Record<string, string> = { JAN: "01", FEV: "02", MAR: "03", ABR: "04", MAI: "05", JUN: "06", JUL: "07", AGO: "08", SET: "09", OUT: "10", NOV: "11", DEZ: "12" };
// Empresa da planilha -> praça do relatório da Hapvida
const PRACA: Record<string, [string, string]> = {
  AMELS: ["156", "AMELS MATRIZ"],
  CONCEITO: ["735", "CONCEITO"],
  JUAZEIRO: ["1061", "JUAZEIRO"],
  "SAO PAULO": ["0241", "SP CAPITAL"],
};
const sem = (s: string) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim();

/** "V: JAN 2026 - C: MAR 2026" / "V: JANEIRO 2021 - C: MARÇO - 2021" -> { venda: "2026-01", comp: "2026-03" } */
export function lerCompetencia(s: string) {
  const m = sem(s).match(/V:\s*([A-Z]{3})[A-Z]*\W*(\d{4}).*C:\s*([A-Z]{3})[A-Z]*\W*(\d{4})/);
  if (!m || !MES[m[1]] || !MES[m[3]]) return null;
  return { venda: `${m[2]}-${MES[m[1]]}`, comp: `${m[4]}-${MES[m[3]]}` };
}

type Cache = { linhas: ConfHist[]; em: number; erro?: string };
let cache: Cache | null = null;
let lendo: Promise<Cache> | null = null;

export async function getConfHistorico(): Promise<Cache> {
  if (isDemo) return { linhas: [], em: Date.now() };
  if (cache && Date.now() - cache.em < 30 * 60_000) return cache;
  return (lendo ??= ler().finally(() => (lendo = null)));
}

async function ler(): Promise<Cache> {
  try {
    const aba = `'${config.abaConfPeriodo}'!A2:K`;
    const [[p2], [p3]] = await Promise.all([batchGet(config.confirma2SheetId, [aba]), batchGet(config.confirma3SheetId, [aba])]);
    // a 2ª deixou de preencher a coluna Empresa: a praça vem do mesmo código em outra linha (das duas planilhas)
    const empDoCod = new Map<string, string>();
    for (const r of [...p3, ...p2]) {
      const e = sem(r[8]);
      if (r[0] && PRACA[e] && !empDoCod.has(String(r[0]).trim())) empDoCod.set(String(r[0]).trim(), e);
    }
    const linhas: ConfHist[] = [];
    const vistos = new Set<string>();
    for (const [parcela, rows] of [["2", p2], ["3", p3]] as const) {
      for (const r of rows) {
        const cod = String(r[0] || "").trim();
        const c = lerCompetencia(String(r[10] || ""));
        if (!cod || !/^\d+$/.test(cod) || !c || c.comp < DESDE) continue;
        const chave = parcela + "|" + cod + "|" + c.comp;
        if (vistos.has(chave)) continue; // a planilha às vezes repete o mês inteiro
        vistos.add(chave);
        const [praca, nomePraca] = PRACA[sem(r[8])] || PRACA[empDoCod.get(cod) || ""] || ["", "SEM PRAÇA"];
        linhas.push({
          praca,
          nomePraca,
          parcela,
          venda: c.venda,
          competencia: c.comp,
          codVendedor: cod,
          vendedor: String(r[1] || "").trim(),
          salao: String(r[2] || "").trim(),
          novos: parseNum(String(r[3] || "")),
          conf: parseNum(String(r[4] || "")),
          contratos: parseNum(String(r[5] || "")),
          ctPct: parseNum(String(r[6] || "")),
          usPct: parseNum(String(r[7] || "")),
          canal: "IND",
        });
      }
    }
    return (cache = { linhas, em: Date.now() });
  } catch (e) {
    const erro = "Não consegui ler o histórico das planilhas CONFIRMAÇÃO 2ª e 3º (compartilhe as duas com painel-vendas@painel-amels.iam.gserviceaccount.com).";
    console.error(erro, e);
    if (cache) return (cache = { ...cache, em: Date.now() - 25 * 60_000 });
    return (cache = { linhas: [], em: Date.now() - 25 * 60_000, erro });
  }
}
