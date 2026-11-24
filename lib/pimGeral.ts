import "server-only";
import { config, isDemo } from "./config";
import { batchGet } from "./sheets";
import { norm, parseNum, parseData } from "./data";

// PIM (fora de SP): planilha "COBRANÇAS PIM", aba "PIM 2024" (vendas a partir de dez/25).
// Cada linha é uma empresa: Segunda/Terceira/Quarta = 2ª, 3ª e 4ª parcela do cliente (PG / NP / CANCELADO).
// Leitura separada das outras planilhas: se falhar, só a origem PIM Fortaleza some da inadimplência.

const MESES: Record<string, string> = {
  JANEIRO: "01", FEVEREIRO: "02", MARCO: "03", ABRIL: "04", MAIO: "05", JUNHO: "06",
  JULHO: "07", AGOSTO: "08", SETEMBRO: "09", OUTUBRO: "10", NOVEMBRO: "11", DEZEMBRO: "12",
};

/** Uma empresa da COBRANÇAS PIM (PIM fora de SP), já compactada. */
export type ContratoPim = {
  proposta: string;
  empresa: string;
  vendedor: string;
  codVendedor: string;
  supervisor: string;
  entrada: string; // yyyy-mm da 1ª parcela (colunas Ano / Mês)
  valor: number; // mensalidade
  e2: boolean; e3: boolean; e4: boolean; // 2ª, 3ª e 4ª parcela do cliente pagas (PG)
  m2: string; m3: string; m4: string; // yyyy-mm em que foram pagas
  cancelado: boolean;
  login: string; // código da empresa na Hapvida (5 caracteres)
};

type Cache = { lista: ContratoPim[]; em: number; erro: string };
let cache: Cache | null = null;
let lendo: Promise<Cache> | null = null;

function montar(rows: string[][]): ContratoPim[] {
  if (rows.length < 2) return [];
  const h = rows[0].map(norm);
  const ix = (nome: string) => h.indexOf(nome);
  const iSeg = ix("SEGUNDA"), iTer = ix("TERCEIRA"), iQua = ix("QUARTA");
  const c = {
    prop: ix("PROPOSTA"), razao: ix("RAZAO SOCIAL"), cod: ix("COD VENDEDOR"), vend: ix("VENDEDOR"),
    data: ix("DATA"), valor: ix("VALOR"), sup: ix("SUPERVISOR"), ano: ix("ANO"), mes: ix("MES"), login: ix("LOGIN"),
  };
  if (iSeg < 0 || iTer < 0 || iQua < 0 || c.razao < 0 || c.sup < 0) throw new Error("Cabeçalho da aba PIM 2024 mudou.");
  const g = (r: string[], i: number) => (i >= 0 ? String(r[i] ?? "").trim() : "");
  const parc = (r: string[], i: number) => {
    const st = norm(g(r, i));
    return { pg: st.startsWith("PG") || st.startsWith("PAGO"), cancelado: st.startsWith("CANCEL"), mes: parseData(g(r, i + 1)).slice(0, 7) };
  };
  const out: ContratoPim[] = [];
  for (const r of rows.slice(1)) {
    const empresa = g(r, c.razao);
    if (!empresa) continue;
    const mm = MESES[norm(g(r, c.mes))];
    const ano = g(r, c.ano).match(/^\d{4}$/)?.[0];
    const entrada = ano && mm ? `${ano}-${mm}` : parseData(g(r, c.data)).slice(0, 7);
    if (!entrada) continue;
    const p2 = parc(r, iSeg), p3 = parc(r, iTer), p4 = parc(r, iQua);
    out.push({
      proposta: g(r, c.prop),
      empresa,
      vendedor: g(r, c.vend),
      codVendedor: g(r, c.cod),
      supervisor: norm(g(r, c.sup)), // o apelido é aplicado na tela
      entrada,
      valor: parseNum(g(r, c.valor)),
      e2: p2.pg, e3: p3.pg, e4: p4.pg,
      m2: p2.mes, m3: p3.mes, m4: p4.mes,
      cancelado: p2.cancelado || p3.cancelado || p4.cancelado,
      login: g(r, c.login).toUpperCase(),
    });
  }
  return out;
}

async function carregar(): Promise<Cache> {
  try {
    const [rows] = await batchGet(config.pimGeralSheetId, [`'${config.abaPimGeral}'!A1:AS`]);
    return { lista: montar(rows), em: Date.now(), erro: "" };
  } catch (e) {
    console.error("Falha lendo COBRANÇAS PIM:", e);
    const erro = /403|PERMISSION/i.test(String(e))
      ? "PIM Fortaleza: a planilha COBRANÇAS PIM ainda não está compartilhada com o painel (painel-vendas@painel-amels.iam.gserviceaccount.com, como leitor)."
      : "Não foi possível ler a planilha COBRANÇAS PIM.";
    // mantém o que já tinha e tenta de novo em ~1 min
    return { lista: cache?.lista || [], em: Date.now() - config.cacheMinutos * 60_000 + 60_000, erro: cache?.lista.length ? "" : erro };
  }
}

/** Empresas do PIM (fora de SP), com cache próprio. */
export async function getPimGeral(): Promise<Cache> {
  if (isDemo || !config.pimGeralSheetId) return { lista: [], em: 0, erro: "" };
  const velho = !cache || Date.now() - cache.em > config.cacheMinutos * 60_000;
  if (velho && !lendo) lendo = carregar().then((c) => (cache = c)).finally(() => (lendo = null));
  if (cache) return cache; // enquanto relê, usa o que já tem
  return lendo!;
}
