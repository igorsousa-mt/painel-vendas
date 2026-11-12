// Orçamentos do Portal do Corretor da Hapvida, coletados pelo robô (scripts/hapvida/coletar.mjs)
// e gravados na planilha "Acessos Painel", aba "Hapvida Orcamentos".
import { config, isDemo } from "./config";
import { batchGet, clearRange, garantirAba, updateRange } from "./sheets";
import { parseData, parseNum, apelidar } from "./data";

export const ABA_ORC = "Hapvida Orcamentos";
export const ABA_COLETA = "Hapvida Coleta";
export const CAB_ORC = ["Praça", "Nome praça", "Orçamento", "Cod. vendedor", "Vendedor", "CPF", "Beneficiário", "Titular/Responsável", "Status", "Data status", "Data envio", "Plano", "Valor", "Origem", "Dependentes", "Vidas", "Supervisor", "Telefone"];

export type Etapa = "digitacao" | "cliente" | "pagamento" | "auditoria" | "processado" | "cancelado";
export const ETAPAS: Record<Etapa, { label: string; cor: string; dica: string }> = {
  digitacao: { label: "Em digitação", cor: "cinza", dica: "Digitado / em digitação pela concessionária / pendente" },
  cliente: { label: "Com o cliente", cor: "amarelo", dica: "Aguardando confirmação, assinado ou validado" },
  pagamento: { label: "Aguardando pagamento", cor: "laranja", dica: "Cliente ainda não pagou o boleto" },
  auditoria: { label: "Auditoria médica", cor: "roxo", dica: "Pendente auditoria médica" },
  processado: { label: "Processado", cor: "verde", dica: "Processado / pago pelo cliente / pago ao vendedor" },
  cancelado: { label: "Cancelado", cor: "vermelho", dica: "Cancelado, recusado ou vencido" },
};

export function etapaDe(status: string): Etapa {
  const s = status.toUpperCase();
  if (/CANCEL|RECUSAD/.test(s)) return "cancelado";
  if (/AUDITORIA/.test(s)) return "auditoria";
  if (/PROCESSADO|PAGO PELO|PAGO AO/.test(s)) return "processado";
  if (/AGUARDANDO PAGAMENTO/.test(s)) return "pagamento";
  if (/CLIENTE|ASSINADO|VALIDADO/.test(s)) return "cliente";
  return "digitacao";
}

export type Orcamento = {
  praca: string;
  nomePraca: string;
  orcamento: string;
  codVendedor: string;
  vendedor: string;
  supervisor: string;
  cpf: string;
  beneficiario: string;
  status: string;
  etapa: Etapa;
  dataStatus: string; // yyyy-mm-dd
  dataEnvio: string; // yyyy-mm-dd
  mes: string; // yyyy-mm (pela data de envio)
  valor: number;
  vidas: number;
  telefone: string; // do cliente, da exportação do Portal do Corretor
};
export type Coleta = { em: string; inicio: string; fim: string; pracas: { codigo: string; nome: string; ok: boolean; total?: number; erro?: string }[] };

type Cache = { linhas: Orcamento[]; coleta: Coleta | null; em: number; erro?: string };
let cache: Cache | null = null;

/** Lê da planilha (cache de 5 min). O supervisor já vem gravado na coleta (coluna Q); o telefone do cliente na R. */
export async function getOrcamentos(forcar = false): Promise<Cache> {
  if (isDemo || !config.acessosSheetId) return { linhas: [], coleta: null, em: Date.now() };
  if (cache && !forcar && Date.now() - cache.em < config.cacheMinutos * 60_000) return cache;
  try {
    const [rows, meta] = await batchGet(config.acessosSheetId, [`'${ABA_ORC}'!A2:R`, `'${ABA_COLETA}'!A1:B2`]);
    const linhas: Orcamento[] = rows
      .filter((r) => r[2])
      .map((r) => {
        const env = parseData(String(r[10] || ""));
        return {
          praca: String(r[0] || ""),
          nomePraca: String(r[1] || ""),
          orcamento: String(r[2] || ""),
          codVendedor: String(r[3] || "").trim(),
          vendedor: String(r[4] || "").trim(),
          supervisor: apelidar(String(r[16] || "") || "SEM SUPERVISOR"),
          cpf: String(r[5] || ""),
          beneficiario: String(r[6] || ""),
          status: String(r[8] || ""),
          etapa: etapaDe(String(r[8] || "")),
          dataStatus: parseData(String(r[9] || "")),
          dataEnvio: env,
          mes: env.slice(0, 7),
          valor: parseNum(String(r[12] || "")),
          vidas: parseNum(String(r[15] || "")) || 1,
          telefone: String(r[17] || "").trim(),
        };
      });
    let coleta: Coleta | null = null;
    try {
      coleta = meta[1]?.[0] ? JSON.parse(meta[1][0]) : null;
    } catch {}
    return (cache = { linhas, coleta, em: Date.now() });
  } catch (e) {
    console.error("Falha lendo orçamentos Hapvida:", e);
    if (cache) return (cache = { ...cache, em: Date.now() - (config.cacheMinutos - 0.5) * 60_000 });
    return { linhas: [], coleta: null, em: Date.now(), erro: "Ainda não há dados da Hapvida (a aba é criada na primeira coleta)." };
  }
}

/** Grava o resultado do robô. Praças que falharam mantêm as linhas da coleta anterior. */
export async function gravarColeta(dados: { coletadoEm: string; inicio: string; fim: string; pracas: Coleta["pracas"]; linhas: string[][] }, supDe: (cod: string) => string) {
  const id = config.acessosSheetId;
  await garantirAba(id, ABA_ORC);
  await garantirAba(id, ABA_COLETA);
  // praças que falharam, ou que vieram vazias (o portal às vezes responde 0 por engano): mantém a coleta anterior delas
  const falharam = new Set(dados.pracas.filter((p) => !p.ok || !p.total).map((p) => p.codigo));
  let manter: string[][] = [];
  if (falharam.size) {
    const [antigas] = await batchGet(id, [`'${ABA_ORC}'!A2:R`]);
    manter = antigas.filter((r) => falharam.has(String(r[0])));
  }
  const novas = dados.linhas.map((r) => {
    const l = CAB_ORC.map((_, i) => String(r[i] ?? ""));
    l[16] = supDe(String(r[3] ?? "").trim());
    return l;
  });
  const todas = [CAB_ORC, ...novas, ...manter];
  await clearRange(id, `'${ABA_ORC}'!A:R`);
  await updateRange(id, `'${ABA_ORC}'!A1`, todas);
  const coleta: Coleta = { em: dados.coletadoEm, inicio: dados.inicio, fim: dados.fim, pracas: dados.pracas };
  await updateRange(id, `'${ABA_COLETA}'!A1:B2`, [["Coleta (JSON)", "Atualizado em"], [JSON.stringify(coleta), new Date(dados.coletadoEm).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })]]);
  cache = null;
  return { gravadas: novas.length, mantidas: manter.length };
}

export { apelidar };
