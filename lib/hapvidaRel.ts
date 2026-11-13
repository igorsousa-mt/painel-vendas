// Relatórios do Controle de Relatórios da Hapvida (robô scripts/hapvida/relatorios.mjs),
// gravados na planilha "Acessos Painel": abas "Hapvida Contratos" e "Hapvida Parcelas".
import { config, isDemo } from "./config";
import { batchGet, clearRange, garantirAba, updateRange } from "./sheets";
import { parseNum } from "./data";

export const ABA_CONTR = "Hapvida Contratos";
export const ABA_PARC = "Hapvida Parcelas";
export const ABA_CONF = "Hapvida Confirmacao";
export const ABA_METAS = "Metas Confirmacao";
const ABA_META = "Hapvida Coleta";
const CAB_CONTR = ["Praça", "Nome praça", "Cod. vendedor", "Contrato", "Dt. cadastro", "Usuário", "Situação", "Valor", "Vencimento", "Valor 50%", "Vidas"];
const CAB_PARC = ["Praça", "Nome praça", "Parcela", "Cod. vendedor", "Vendedor", "Usuário", "Cod. usuário", "Dt. cadastro", "Tipo", "Matrícula"];
const CAB_CONF = ["Praça", "Nome praça", "Parcela", "Venda", "Competência", "Cod. vendedor", "Vendedor", "Usu. novos", "Usu. conf.", "Cont. conf.", "Ct(%)", "Us(%)", "Tipo"];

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
/** Índice de confirmação por vendedor (Relatório de Confirmação de Parcelas por Vendedor). */
export type ConfVend = {
  praca: string;
  nomePraca: string;
  parcela: "2" | "3" | "4";
  venda: string; // yyyy-mm das vendas
  competencia: string; // yyyy-mm em que a parcela é confirmada (venda + 2, + 3 ou + 4)
  codVendedor: string;
  vendedor: string;
  novos: number; // Usu. Novos (vidas vendidas)
  conf: number; // Usu. Conf. (vidas confirmadas)
  contratos: number; // Cont. Conf.
  ctPct: number;
  usPct: number;
  canal: "IND" | "PIM"; // individual ou empresarial (PIM)
};
export type MetaConf = { supervisor: string; meta2: number; meta3: number; meta4: number };
export type ColetaRel = { em: string; inicio: string; fim: string; pracas: { codigo: string; nome: string; ok: boolean; contratos?: number; parcelas?: number; erro?: string }[] };

// datas do webhap vêm como dd/mm/aa
export function dataCurta(s: string) {
  const m = String(s || "").match(/^(\d{2})\/(\d{2})\/(\d{2,4})/);
  if (!m) return "";
  const ano = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${ano}-${m[2]}-${m[1]}`;
}

type Cache = { contratos: ContratoHap[]; parcelas: ParcelaHap[]; confirmacao: ConfVend[]; metas: MetaConf[]; coleta: ColetaRel | null; em: number; erro?: string };
let cache: Cache | null = null;

let lendo: Promise<Cache> | null = null;

/** Devolve o que já está na memória na hora; se estiver velho, atualiza em segundo plano (uma leitura por vez). */
export async function getRelatorios(forcar = false): Promise<Cache> {
  if (isDemo || !config.acessosSheetId) return { contratos: [], parcelas: [], confirmacao: [], metas: [], coleta: null, em: Date.now() };
  const ler = () => (lendo ??= lerRelatorios().finally(() => (lendo = null)));
  if (cache && !forcar) {
    if (Date.now() - cache.em >= config.cacheMinutos * 60_000) ler().catch(() => {});
    return cache;
  }
  return ler();
}

async function lerRelatorios(): Promise<Cache> {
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
    // índice de confirmação e metas (abas opcionais: podem ainda não existir)
    let confirmacao: ConfVend[] = [];
    let metas: MetaConf[] = [];
    try {
      const [cf, mt] = await batchGet(config.acessosSheetId, [`'${ABA_CONF}'!A2:M`, `'${ABA_METAS}'!A2:D`]);
      confirmacao = cf
        .filter((r) => r[5] && r[4])
        .map((r) => ({
          praca: String(r[0] || ""),
          nomePraca: String(r[1] || ""),
          parcela: (String(r[2]) === "3" ? "3" : String(r[2]) === "4" ? "4" : "2") as "2" | "3" | "4",
          venda: String(r[3] || ""),
          competencia: String(r[4] || ""),
          codVendedor: String(r[5] || "").trim(),
          vendedor: String(r[6] || "").trim(),
          novos: parseNum(String(r[7] || "")),
          conf: parseNum(String(r[8] || "")),
          contratos: parseNum(String(r[9] || "")),
          ctPct: parseNum(String(r[10] || "")),
          usPct: parseNum(String(r[11] || "")),
          canal: (String(r[12] || "") === "PIM" ? "PIM" : "IND") as "IND" | "PIM",
          tipo: String(r[12] || "0"),
        }))
        .filter((c) => ["0", "IND", "PIM"].includes(c.tipo)) // linhas de testes antigos ficam de fora
        .map(({ tipo: _t, ...c }) => c);
      metas = mt
        .filter((r) => r[0])
        .map((r) => ({ supervisor: String(r[0]).trim().toUpperCase(), meta2: parseNum(String(r[1] || "")), meta3: parseNum(String(r[2] || "")), meta4: parseNum(String(r[3] || "")) }));
    } catch {}
    return (cache = { contratos, parcelas, confirmacao, metas, coleta, em: Date.now() });
  } catch (e) {
    console.error("Falha lendo relatórios Hapvida:", e);
    if (cache) return (cache = { ...cache, em: Date.now() - (config.cacheMinutos - 0.5) * 60_000 });
    return { contratos: [], parcelas: [], confirmacao: [], metas: [], coleta: null, em: Date.now(), erro: "Ainda não há relatórios da Hapvida (as abas são criadas na primeira coleta)." };
  }
}

const somaMesYm = (ym: string, n: number) => {
  const [y, m] = ym.split("-").map(Number);
  const t = y * 12 + (m - 1) + n;
  return Math.floor(t / 12) + "-" + String((t % 12) + 1).padStart(2, "0");
};

/** Grava o resultado do robô. Praças que falharam mantêm as linhas da coleta anterior. */
export async function gravarRelatorios(d: { coletadoEm: string; inicio: string; fim: string; pracas: ColetaRel["pracas"]; contratos: string[][]; parcelas: string[][]; confirmacao?: string[][]; compsColetadas?: string[] }) {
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
  let nConf = 0;
  if (Array.isArray(d.confirmacao)) {
    await garantirAba(id, ABA_CONF);
    // mantém: praças que falharam e as competências que o robô não releu (o histórico vai se acumulando, até 18 meses)
    const relidas = new Set(d.compsColetadas || []);
    const limite = [...relidas].sort()[0] ? somaMesYm([...relidas].sort()[0], -15) : "";
    const [f] = await batchGet(id, [`'${ABA_CONF}'!A2:M`]);
    const mF = f.filter((r) => {
      const tipo = String(r[12] || "0");
      if (!["0", "IND", "PIM"].includes(tipo)) return false; // linhas de testes antigos
      if (falharam.has(String(r[0]))) return true;
      const comp = String(r[4] || "");
      return relidas.size > 0 && !relidas.has(comp) && comp >= limite;
    });
    await clearRange(id, `'${ABA_CONF}'!A:M`);
    await updateRange(id, `'${ABA_CONF}'!A1`, [CAB_CONF, ...fix(CAB_CONF, d.confirmacao), ...mF]);
    nConf = d.confirmacao.length;
  }
  const coleta: ColetaRel = { em: d.coletadoEm, inicio: d.inicio, fim: d.fim, pracas: d.pracas };
  await updateRange(id, `'${ABA_META}'!C1:D2`, [["Relatórios (JSON)", "Atualizado em"], [JSON.stringify(coleta), new Date(d.coletadoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })]]);
  cache = null;
  return { contratos: d.contratos.length, parcelas: d.parcelas.length, confirmacao: nConf, mantidos: mC.length + mP.length };
}
