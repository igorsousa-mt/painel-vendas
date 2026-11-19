// Auditoria das propostas (aba "BASE AUDITORIA" da PLANILHA AUDITORIA, mantida pela cobrança). Só LÊ a planilha.
import { config, isDemo } from "./config";
import { batchGet } from "./sheets";
import { apelidar } from "./data";

export type StatusAud = "analise" | "erro" | "liberado" | "outro";
export const STATUS_AUD: Record<StatusAud, { label: string; cor: string; dica: string }> = {
  analise: { label: "Em análise", cor: "amarelo", dica: "A auditoria ainda está tentando contato ou confirmando com o cliente" },
  erro: { label: "Orçamento com erro", cor: "vermelho", dica: "Cliente recusou, desistiu, cancelou ou o orçamento tem problema" },
  liberado: { label: "Pgto liberado", cor: "verde", dica: "Auditoria concluída: tudo ok com o cliente" },
  outro: { label: "Outros", cor: "cinza", dica: "Situação diferente das três acima" },
};

export type ItemAud = {
  proposta: string;
  vendedor: string;
  codVendedor: string; // COD VEND (para o acesso do vendedor)
  cliente: string;
  data: string; // yyyy-mm-dd — última atualização do caso
  statusTexto: string;
  status: StatusAud;
  obs: string;
  supervisor: string; // salão (já com o apelido do painel)
  filial: string;
};

const situacao = (s: string): StatusAud => {
  const t = s.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
  if (/LIBERAD/.test(t)) return "liberado";
  if (/ANALISE/.test(t)) return "analise";
  if (/ERRO/.test(t)) return "erro";
  return "outro";
};
const data = (s: string) => {
  const m = String(s || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (!m) return "";
  const ano = m[3].length === 2 ? "20" + m[3] : m[3];
  return `${ano}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
};
// filial com a grafia de sempre (a planilha mistura "Conceito" e "SÃO PAULO CAPITAL")
const filialBonita = (s: string) => {
  const t = String(s || "").trim();
  if (!t) return "";
  return t
    .toLowerCase()
    .replace(/(^|\s)\S/g, (c) => c.toUpperCase());
};

type Cache = { itens: ItemAud[]; em: number; erro?: string };
let cache: Cache | null = null;
let lendo: Promise<Cache> | null = null;

/** Responde na hora com a última leitura; se estiver velha, relê a planilha em segundo plano. */
export async function getAuditoria(): Promise<Cache> {
  if (isDemo) return { itens: [], em: Date.now() };
  const ler = () => (lendo ??= lerAuditoria().finally(() => (lendo = null)));
  if (cache) {
    if (Date.now() - cache.em >= config.cacheMinutos * 60_000) ler().catch(() => {});
    return cache;
  }
  return ler();
}

async function lerAuditoria(): Promise<Cache> {
  try {
    const [rows] = await batchGet(config.auditoriaSheetId, [`'${config.abaAuditoria}'!A2:Y`]);
    const itens: ItemAud[] = rows
      .filter((r) => String(r[0] || "").trim() && String(r[5] || "").trim())
      .map((r) => ({
        proposta: String(r[0] || "").trim(),
        vendedor: String(r[3] || "").trim(),
        codVendedor: String(r[2] || "").trim(),
        cliente: String(r[5] || "").trim(),
        data: data(String(r[19] || "")),
        statusTexto: String(r[21] || "").trim(),
        status: situacao(String(r[21] || "")),
        obs: String(r[22] || "").trim(),
        supervisor: apelidar(String(r[23] || "")) || "SEM SUPERVISOR",
        filial: filialBonita(String(r[24] || "")),
      }));
    return (cache = { itens, em: Date.now() });
  } catch (e) {
    console.error("Falha lendo a auditoria:", e);
    if (cache) return (cache = { ...cache, em: Date.now() - (config.cacheMinutos - 0.5) * 60_000 });
    return { itens: [], em: Date.now(), erro: "Não consegui ler a planilha da auditoria agora. Tente de novo em alguns instantes." };
  }
}
