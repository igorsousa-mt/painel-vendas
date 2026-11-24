// Relatórios de Vencimento da Hapvida (robô scripts/hapvida/vencimentos.mjs), gravados na planilha "Acessos Painel",
// aba "Hapvida Vencimentos": uma linha por contrato (Individual) ou empresa (PIM), com as parcelas que venceram
// e o status de cada uma (pago ou não). É a base da tela de Inadimplência.
// Não importa nada de ./data.
import { config, isDemo } from "./config";
import { appendRows, batchGet, clearRange, garantirAba, updateRange } from "./sheets";

export const ABA_VENC = "Hapvida Vencimentos";
const ABA_META = "Hapvida Coleta";
const CAB = ["Tipo", "Praça", "Filial", "Cod. vendedor", "Contrato / empresa", "Dt. cadastro", "Nome", "Fantasia", "Situação / classif.", "Vidas", "Valor", "Dia venc.", "Parcelas (n:status:pagamento)", "Último mês"];

/** L = liquidado, N = liquidado n/cob (paga na adesão), P = liquidado parcial, E = enviado cobrança, A = em aberto/cobrança, C = cancelado */
export type StParc = "L" | "N" | "P" | "E" | "A" | "C" | "X" | "";
export type ParcVenc = { st: StParc; pg: string };
export type RegVenc = {
  tipo: "IND" | "PIM";
  praca: string;
  codVendedor: string;
  codigo: string; // contrato (11) ou empresa (5)
  cadastro: string; // yyyy-mm-dd
  nome: string;
  fantasia: string;
  situacao: string;
  vidas: number;
  valor: number;
  parcelas: Map<number, ParcVenc>;
};
export type ColetaVenc = { em: string; inicio: string; fim: string; pracas: { codigo: string; nome: string; ok: boolean; ind?: number; pim?: number; erro?: string }[] };

export const pagou = (p?: ParcVenc) => !!p && (p.st === "L" || p.st === "N" || p.st === "P");

const num = (s: string) => {
  const t = String(s || "").replace(/[R$\s]/g, "");
  const n = parseFloat(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : 0;
};

type Cache = { regs: RegVenc[]; coleta: ColetaVenc | null; em: number };
let cache: Cache | null = null;
let lendo: Promise<Cache> | null = null;

function montar(rows: string[][]): RegVenc[] {
  const out: RegVenc[] = [];
  for (const r of rows) {
    const codigo = String(r[4] || "").trim().toUpperCase();
    const cadastro = String(r[5] || "").trim();
    if (!codigo || !/^\d{4}-\d{2}-\d{2}$/.test(cadastro)) continue;
    const parcelas = new Map<number, ParcVenc>();
    for (const t of String(r[12] || "").split(/\s+/)) {
      const [n, st, pg] = t.split(":");
      const k = Number(n);
      if (k > 0) parcelas.set(k, { st: (st || "") as StParc, pg: pg || "" });
    }
    out.push({
      tipo: String(r[0]) === "PIM" ? "PIM" : "IND",
      praca: String(r[1] || "").trim(),
      codVendedor: String(r[3] || "").trim(),
      codigo,
      cadastro,
      nome: String(r[6] || "").trim(),
      fantasia: String(r[7] || "").trim(),
      situacao: String(r[8] || "").trim().toUpperCase(),
      vidas: num(String(r[9] || "")) || 1,
      valor: num(String(r[10] || "")),
      parcelas,
    });
  }
  return out;
}

async function ler(): Promise<Cache> {
  try {
    const [rows, meta] = await batchGet(config.acessosSheetId, [`'${ABA_VENC}'!A2:N`, `'${ABA_META}'!G1:H2`]);
    let coleta: ColetaVenc | null = null;
    try {
      coleta = meta[1]?.[0] ? JSON.parse(meta[1][0]) : null;
    } catch {}
    return (cache = { regs: montar(rows), coleta, em: Date.now() });
  } catch {
    // aba ainda não existe (antes da 1ª coleta) ou falha momentânea do Google
    if (cache) return (cache = { ...cache, em: Date.now() - (config.cacheMinutos - 0.5) * 60_000 });
    return { regs: [], coleta: null, em: Date.now() };
  }
}

/** Devolve o que já está na memória; se estiver velho, atualiza em segundo plano (uma leitura por vez). */
export async function getVencimentos(forcar = false): Promise<Cache> {
  if (isDemo || !config.acessosSheetId) return { regs: [], coleta: null, em: Date.now() };
  const atualizar = () => (lendo ??= ler().finally(() => (lendo = null)));
  if (cache && !forcar) {
    if (Date.now() - cache.em >= config.cacheMinutos * 60_000) atualizar().catch(() => {});
    return cache;
  }
  return atualizar();
}

/**
 * Grava o resultado do robô (em partes: a parte 0 monta a aba, as seguintes acrescentam).
 * O robô manda os contratos cadastrados a partir de `inicio`; os mais antigos (e os das praças que falharam) ficam como estavam.
 */
export async function gravarVencimentos(d: { coletadoEm: string; inicio: string; fim: string; pracas: ColetaVenc["pracas"]; linhas: string[][]; parte?: number; partes?: number }) {
  const id = config.acessosSheetId;
  const parte = d.parte ?? 0;
  const partes = d.partes ?? 1;
  const fix = (rows: string[][]) => rows.map((r) => CAB.map((_, i) => String(r[i] ?? "")));
  let mantidos: string[][] = [];
  if (parte === 0) {
    await garantirAba(id, ABA_VENC);
    await garantirAba(id, ABA_META);
    const ok = new Set(d.pracas.filter((p) => p.ok).map((p) => p.codigo));
    const [ant] = await batchGet(id, [`'${ABA_VENC}'!A2:N`]);
    mantidos = ant.filter((r) => r[4] && (!ok.has(String(r[1])) || String(r[5] || "").slice(0, 7) < d.inicio));
    await clearRange(id, `'${ABA_VENC}'!A:N`);
    await updateRange(id, `'${ABA_VENC}'!A1`, [CAB, ...fix(mantidos), ...fix(d.linhas)]);
  } else if (d.linhas.length) {
    await appendRows(id, `'${ABA_VENC}'!A:N`, fix(d.linhas));
  }
  if (parte === partes - 1) {
    const coleta: ColetaVenc = { em: d.coletadoEm, inicio: d.inicio, fim: d.fim, pracas: d.pracas.map(({ codigo, nome, ok, ind, pim, erro }) => ({ codigo, nome, ok, ind, pim, erro })) };
    await updateRange(id, `'${ABA_META}'!G1:H2`, [["Vencimentos (JSON)", "Atualizado em"], [JSON.stringify(coleta), new Date(d.coletadoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })]]);
  }
  cache = null;
  return { parte: parte + 1, partes, linhas: d.linhas.length, mantidos: mantidos.length };
}
