// Estornos do Portal de Comissão da Hapvida (robô scripts/hapvida/estornos.mjs),
// gravados na planilha "Acessos Painel", aba "Hapvida Estornos" (+ resumo da coleta em "Hapvida Coleta" E1:F2).
// Não importa nada de ./data (data.ts é que usa este arquivo).
import { config, isDemo } from "./config";
import { appendRows, batchGet, clearRange, garantirAba, updateRange } from "./sheets";

const ABA = "Hapvida Estornos";
const ABA_META = "Hapvida Coleta";
const CAB = ["Código", "Ref", "Lote", "Tipo comissão", "Cód. beneficiário", "Beneficiário", "Dt. cadastro", "Dt. cancelamento", "Mensalidade", "Comissão", "% multa", "Desconto", "Comissionado"];

export type EstornoHap = {
  codigo: string; // código da concessionária (praça)
  ref: string; // mm/aaaa do lote
  lote: string;
  tipo: string; // PIM HAPVIDA / INDIVIDUAL HAPVIDA / INDIVIDUAL PERICIA ...
  codBenef: string; // CD USUARIO / contrato
  beneficiario: string;
  dtCadastro: string; // yyyy-mm-dd
  dtCancelamento: string; // yyyy-mm-dd
  mensalidade: number;
  comissao: number;
  desconto: number; // valor estornado
};
export type ColetaEst = { em: string; refs: string[]; pracas: { codigo: string; ok: boolean; lotes?: number; estornos?: number; erro?: string }[] };

const num = (s: string) => {
  const t = String(s || "").replace(/[R$\s]/g, "");
  const n = parseFloat(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? Math.abs(n) : 0;
};
const data = (s: string) => {
  const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{2,4})/);
  return m ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2]}-${m[1]}` : "";
};

type Cache = { estornos: EstornoHap[]; coleta: ColetaEst | null; em: number };
let cache: Cache | null = null;

export async function getEstornos(forcar = false): Promise<Cache> {
  if (isDemo || !config.acessosSheetId) return { estornos: [], coleta: null, em: Date.now() };
  if (cache && !forcar && Date.now() - cache.em < config.cacheMinutos * 60_000) return cache;
  try {
    const [rows, meta] = await batchGet(config.acessosSheetId, [`'${ABA}'!A2:M`, `'${ABA_META}'!E1:F2`]);
    const estornos = rows
      .filter((r) => r[4])
      .map((r) => ({
        codigo: String(r[0] || ""),
        ref: String(r[1] || ""),
        lote: String(r[2] || ""),
        tipo: String(r[3] || "").toUpperCase(),
        codBenef: String(r[4] || "").trim().toUpperCase(),
        beneficiario: String(r[5] || "").trim(),
        dtCadastro: data(String(r[6] || "")),
        dtCancelamento: data(String(r[7] || "")),
        mensalidade: num(String(r[8] || "")),
        comissao: num(String(r[9] || "")),
        desconto: num(String(r[11] || "")),
      }));
    let coleta: ColetaEst | null = null;
    try {
      coleta = meta[1]?.[0] ? JSON.parse(meta[1][0]) : null;
    } catch {}
    return (cache = { estornos, coleta, em: Date.now() });
  } catch {
    // aba ainda não existe (antes da 1ª coleta) ou falha momentânea do Google
    if (cache) return (cache = { ...cache, em: Date.now() - (config.cacheMinutos - 0.5) * 60_000 });
    return { estornos: [], coleta: null, em: Date.now() };
  }
}

/**
 * Grava o resultado do robô (pode vir em partes: parte 0 limpa a aba, as seguintes acrescentam).
 * Guarda o histórico: só troca os meses coletados agora (e mantém os códigos que falharam).
 */
export async function gravarEstornos(d: { coletadoEm: string; refs: string[]; pracas: ColetaEst["pracas"]; estornos: string[][]; parte?: number; partes?: number }) {
  const id = config.acessosSheetId;
  const parte = d.parte ?? 0;
  const partes = d.partes ?? 1;
  const fix = (rows: string[][]) => rows.map((r) => CAB.map((_, i) => String(r[i] ?? "")));
  let mantidos: string[][] = [];
  if (parte === 0) {
    await garantirAba(id, ABA);
    await garantirAba(id, ABA_META);
    // mantém da coleta anterior: códigos que falharam agora e meses que não foram coletados desta vez (histórico)
    const falharam = new Set(d.pracas.filter((p) => !p.ok).map((p) => p.codigo));
    const refs = new Set(d.refs);
    const [ant] = await batchGet(id, [`'${ABA}'!A2:M`]);
    mantidos = ant.filter((r) => r[4] && (falharam.has(String(r[0])) || !refs.has(String(r[1]))));
    await clearRange(id, `'${ABA}'!A:M`);
    await updateRange(id, `'${ABA}'!A1`, [CAB, ...fix(mantidos), ...fix(d.estornos)]);
  } else if (d.estornos.length) {
    await appendRows(id, `'${ABA}'!A:M`, fix(d.estornos));
  }
  if (parte === partes - 1) {
    const coleta: ColetaEst = { em: d.coletadoEm, refs: d.refs, pracas: d.pracas };
    await updateRange(id, `'${ABA_META}'!E1:F2`, [["Estornos (JSON)", "Atualizado em"], [JSON.stringify(coleta), new Date(d.coletadoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })]]);
  }
  cache = null;
  return { parte: parte + 1, partes, estornos: d.estornos.length, mantidos: mantidos.length };
}
