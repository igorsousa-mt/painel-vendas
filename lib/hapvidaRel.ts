// Relatórios do Controle de Relatórios da Hapvida (robô scripts/hapvida/relatorios.mjs),
// gravados na planilha "Acessos Painel": abas "Hapvida Contratos" e "Hapvida Parcelas".
import { config, isDemo } from "./config";
import { batchGet, clearRange, garantirAba, updateRange } from "./sheets";
import { parseNum } from "./data";

export const ABA_CONTR = "Hapvida Contratos";
export const ABA_PARC = "Hapvida Parcelas";
const ABA_META = "Hapvida Coleta";
const CAB_CONTR = ["Praça", "Nome praça", "Cod. vendedor", "Contrato", "Dt. cadastro", "Usuário", "Situação", "Valor", "Vencimento", "Valor 50%", "Vidas"];
const CAB_PARC = ["Praça", "Nome praça", "Parcela", "Cod. vendedor", "Vendedor", "Usuário", "Cod. usuário", "Dt. cadastro", "Tipo", "Matrícula"];

export type ContratoHap = {
  praca: string;
  nomePraca: string;
  codVendedor: string;
  contrato: string;
  dataCadastro: string; // yyyy-mm-dd
  usuario: string;
  situacao: string;
  valor: number;
  vencimento: string;
  vidas: number;
};
export type ParcelaHap = { praca: string; parcela: "2" | "3"; codVendedor: string; vendedor: string; usuario: string; codUsuario: string; contrato: string; dataCadastro: string };
export type ColetaRel = { em: string; inicio: string; fim: string; pracas: { codigo: string; nome: string; ok: boolean; contratos?: number; parcelas?: number; erro?: string }[] };

// datas do webhap vêm como dd/mm/aa
export function dataCurta(s: string) {
  const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{2,4})/);
  if (!m) return "";
  const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${ano}-${m[2]}-${m[1]}`;
}

type Cache = { contratos: ContratoHap[]; parcelas: ParcelaHap[]; coleta: ColetaRel | null; em: number; erro?: string };
let cache: Cache | null = null;

export async function getRelatorios(forcar = false): Promise<Cache> {
  if (isDemo || !config.acessosSheetId) return { contratos: [], parcelas: [], coleta: null, em: Date.now() };
  if (cache && !forcar && Date.now() - cache.em < config.cacheMinutos * 60_000) return cache;
  try {
    const [c, p, meta] = await batchGet(config.acessosSheetId, [`'${ABA_CONTR}'!A2:K`, `'${ABA_PARC}'!A2:J`, `'${ABA_META}'!C1:D2`]);
    const contratos: ContratoHap[] = c
      .filter((r) => r[3])
      .map((r) => ({
        praca: String(r[0] || ""),
        nomePraca: String(r[1] || ""),
        codVendedor: String(r[2] || "").trim(),
        contrato: String(r[3] || "").trim().toUpperCase(),
        dataCadastro: dataCurta(String(r[4] || "")),
        usuario: String(r[5] || ""),
        situacao: String(r[6] || "").trim().toUpperCase(),
        valor: parseNum(String(r[7] || "")),
        vencimento: dataCurta(String(r[8] || "")),
        vidas: parseNum(String(r[10] || "")) || 1,
      }));
    const parcelas: ParcelaHap[] = p
      .filter((r) => r[6])
      .map((r) => ({
        praca: String(r[0] || ""),
        parcela: (String(r[2]) === "3" ? "3" : "2") as "2" | "3",
        codVendedor: String(r[3] || "").trim(),
        vendedor: String(r[4] || ""),
        usuario: String(r[5] || ""),
        codUsuario: String(r[6] || "").trim().toUpperCase(),
        contrato: String(r[6] || "").trim().toUpperCase().slice(0, 11),
        dataCadastro: dataCurta(String(r[7] || "")),
      }));
    let coleta: ColetaRel | null = null;
    try {
      coleta = meta[1]?.[0] ? JSON.parse(meta[1][0]) : null;
    } catch {}
    return (cache = { contratos, parcelas, coleta, em: Date.now() });
  } catch (e) {
    console.error("Falha lendo relatórios Hapvida:", e);
    if (cache) return (cache = { ...cache, em: Date.now() - (config.cacheMinutos - 0.5) * 60_000 });
    return { contratos: [], parcelas: [], coleta: null, em: Date.now(), erro: "Ainda não há relatórios da Hapvida (as abas são criadas na primeira coleta)." };
  }
}

/** Grava o resultado do robô. Praças que falharam mantêm as linhas da coleta anterior. */
export async function gravarRelatorios(d: { coletadoEm: string; inicio: string; fim: string; pracas: ColetaRel["pracas"]; contratos: string[][]; parcelas: string[][] }) {
  const id = config.acessosSheetId;
  await garantirAba(id, ABA_CONTR);
  await garantirAba(id, ABA_PARC);
  await garantirAba(id, ABA_META);
  const falharam = new Set(d.pracas.filter((p) => !p.ok).map((p) => p.codigo));
  let mC: string[][] = [], mP: string[][] = [];
  if (falharam.size) {
    const [c, p] = await batchGet(id, [`'${ABA_CONTR}'!A2:K`, `'${ABA_PARC}'!A2:J`]);
    mC = c.filter((r) => falharam.has(String(r[0])));
    mP = p.filter((r) => falharam.has(String(r[0])));
  }
  const fix = (cab: string[], rows: string[][]) => rows.map((r) => cab.map((_, i) => String(r[i] ?? "")));
  await clearRange(id, `'${ABA_CONTR}'!A:K`);
  await updateRange(id, `'${ABA_CONTR}'!A1`, [CAB_CONTR, ...fix(CAB_CONTR, d.contratos), ...mC]);
  await clearRange(id, `'${ABA_PARC}'!A:J`);
  await updateRange(id, `'${ABA_PARC}'!A1`, [CAB_PARC, ...fix(CAB_PARC, d.parcelas), ...mP]);
  const coleta: ColetaRel = { em: d.coletadoEm, inicio: d.inicio, fim: d.fim, pracas: d.pracas };
  await updateRange(id, `'${ABA_META}'!C1:D2`, [["Relatórios (JSON)", "Atualizado em"], [JSON.stringify(coleta), new Date(d.coletadoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })]]);
  cache = null;
  return { contratos: d.contratos.length, parcelas: d.parcelas.length, mantidos: mC.length + mP.length };
}
