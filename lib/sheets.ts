import { JWT } from "google-auth-library";
import { config } from "./config";

let client: JWT | null = null;

function getClient() {
  if (!client) {
    const creds = JSON.parse(config.googleCredentials);
    client = new JWT({
      email: creds.client_email,
      key: String(creds.private_key).replace(/\\n/g, "\n"),
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
  }
  return client;
}

async function authHeader() {
  const { token } = await getClient().getAccessToken();
  return { Authorization: `Bearer ${token}` };
}

const BASE = "https://sheets.googleapis.com/v4/spreadsheets";

/** Lê vários intervalos de uma vez. Retorna uma matriz de linhas por intervalo. */
export async function batchGet(sheetId: string, ranges: string[], majorDimension: "ROWS" | "COLUMNS" = "ROWS"): Promise<string[][][]> {
  const qs = new URLSearchParams({ valueRenderOption: "FORMATTED_VALUE", majorDimension });
  ranges.forEach((r) => qs.append("ranges", r));
  // tenta de novo se o Google pedir para esperar (limite por minuto), der erro 5xx
  // ou a conexão cair no meio ("fetch failed" / "other side closed")
  let json: { valueRanges?: { values?: string[][] }[] } | null = null;
  let ultimoErro: unknown = null;
  for (const espera of [0, 1500, 4000, 8000]) {
    if (espera) await new Promise((r) => setTimeout(r, espera));
    try {
      const res = await fetch(`${BASE}/${sheetId}/values:batchGet?${qs}`, { headers: await authHeader(), cache: "no-store" });
      if (res.status === 429 || res.status >= 500) {
        ultimoErro = new Error(`Google Sheets ${res.status}: ${await res.text().catch(() => "")}`);
        continue;
      }
      if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
      json = await res.json();
      break;
    } catch (e) {
      if (String(e).includes("Google Sheets 4")) throw e; // erro de permissão/aba: não adianta repetir
      ultimoErro = e;
    }
  }
  if (!json) throw ultimoErro instanceof Error ? ultimoErro : new Error(String(ultimoErro));
  return (json.valueRanges || []).map((v) => v.values || []);
}

export async function updateRange(sheetId: string, range: string, values: string[][]) {
  const res = await fetch(
    `${BASE}/${sheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: "PUT",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ range, values }),
    },
  );
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
}

export async function appendRows(sheetId: string, range: string, values: string[][]) {
  const res = await fetch(
    `${BASE}/${sheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    {
      method: "POST",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ values }),
    },
  );
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
}

export async function clearRange(sheetId: string, range: string) {
  const res = await fetch(`${BASE}/${sheetId}/values/${encodeURIComponent(range)}:clear`, {
    method: "POST",
    headers: await authHeader(),
  });
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
}

/** Cria a aba se ainda não existir. */
export async function garantirAba(sheetId: string, titulo: string) {
  const res = await fetch(`${BASE}/${sheetId}?fields=sheets.properties.title`, { headers: await authHeader(), cache: "no-store" });
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const existe = (json.sheets || []).some((s: { properties: { title: string } }) => s.properties.title === titulo);
  if (existe) return;
  const r2 = await fetch(`${BASE}/${sheetId}:batchUpdate`, {
    method: "POST",
    headers: { ...(await authHeader()), "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title: titulo } } }] }),
  });
  if (!r2.ok) throw new Error(`Google Sheets ${r2.status}: ${await r2.text()}`);
}

/** Grava como se fosse digitado (a planilha converte "302,08" em número e "26/11/2026" em data). */
export async function updateRangeDigitado(sheetId: string, range: string, values: (string | number)[][]) {
  const res = await fetch(`${BASE}/${sheetId}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`, {
    method: "PUT",
    headers: { ...(await authHeader()), "Content-Type": "application/json" },
    body: JSON.stringify({ range, values }),
  });
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
}

/** Garante que a aba tenha pelo menos `linhas` linhas (acrescenta no fim se faltar). */
export async function garantirLinhas(sheetId: string, titulo: string, linhas: number) {
  const res = await fetch(`${BASE}/${sheetId}?fields=sheets.properties(sheetId,title,gridProperties.rowCount)`, { headers: await authHeader(), cache: "no-store" });
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const aba = (json.sheets || []).find((s: { properties: { title: string } }) => s.properties.title === titulo)?.properties;
  if (!aba) throw new Error(`aba "${titulo}" não encontrada`);
  const falta = linhas - (aba.gridProperties?.rowCount || 0);
  if (falta <= 0) return;
  const r2 = await fetch(`${BASE}/${sheetId}:batchUpdate`, {
    method: "POST",
    headers: { ...(await authHeader()), "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ appendDimension: { sheetId: aba.sheetId, dimension: "ROWS", length: falta + 50 } }] }),
  });
  if (!r2.ok) throw new Error(`Google Sheets ${r2.status}: ${await r2.text()}`);
}

/** Várias faixas de uma vez, como se fosse digitado. */
export async function batchUpdateDigitado(sheetId: string, data: { range: string; values: (string | number)[][] }[]) {
  if (!data.length) return;
  const res = await fetch(`${BASE}/${sheetId}/values:batchUpdate`, {
    method: "POST",
    headers: { ...(await authHeader()), "Content-Type": "application/json" },
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
  });
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
}

/** Lê fórmulas (como estão escritas) de uma faixa. */
export async function lerFormulas(sheetId: string, range: string): Promise<string[][]> {
  const qs = new URLSearchParams({ valueRenderOption: "FORMULA" });
  const res = await fetch(`${BASE}/${sheetId}/values/${encodeURIComponent(range)}?${qs}`, { headers: await authHeader(), cache: "no-store" });
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
  return ((await res.json()).values || []) as string[][];
}

/** Copia a formatação de uma linha (1-based) para um bloco de linhas abaixo. */
export async function copiarFormatoLinha(sheetId: string, titulo: string, origem: number, de: number, ate: number) {
  const res = await fetch(`${BASE}/${sheetId}?fields=sheets.properties(sheetId,title)`, { headers: await authHeader(), cache: "no-store" });
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
  const aba = ((await res.json()).sheets || []).find((s: { properties: { title: string } }) => s.properties.title === titulo)?.properties;
  if (!aba) throw new Error(`aba "${titulo}" não encontrada`);
  const r2 = await fetch(`${BASE}/${sheetId}:batchUpdate`, {
    method: "POST",
    headers: { ...(await authHeader()), "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ copyPaste: {
      source: { sheetId: aba.sheetId, startRowIndex: origem - 1, endRowIndex: origem },
      destination: { sheetId: aba.sheetId, startRowIndex: de - 1, endRowIndex: ate },
      pasteType: "PASTE_FORMAT",
    } }] }),
  });
  if (!r2.ok) throw new Error(`Google Sheets ${r2.status}: ${await r2.text()}`);
}

/**
 * Executa `fn` com o filtro básico da aba desligado e depois devolve o filtro exatamente como estava
 * (mesmos critérios e ordenação; a faixa é estendida até `ateLinha` para incluir linhas novas).
 * Necessário porque o Google recusa copiar formatação com linhas escondidas pelo filtro.
 */
export async function semFiltro<T>(sheetId: string, titulo: string, ateLinha: number, fn: () => Promise<T>): Promise<T> {
  const res = await fetch(`${BASE}/${sheetId}?fields=sheets(properties(sheetId,title),basicFilter)`, { headers: await authHeader(), cache: "no-store" });
  if (!res.ok) throw new Error(`Google Sheets ${res.status}: ${await res.text()}`);
  const aba = ((await res.json()).sheets || []).find((s: { properties: { title: string } }) => s.properties.title === titulo);
  if (!aba) throw new Error(`aba "${titulo}" não encontrada`);
  const filtro = aba.basicFilter;
  const pedir = async (requests: unknown[]) => {
    const r = await fetch(`${BASE}/${sheetId}:batchUpdate`, {
      method: "POST",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ requests }),
    });
    if (!r.ok) throw new Error(`Google Sheets ${r.status}: ${await r.text()}`);
  };
  if (!filtro) return fn();
  await pedir([{ clearBasicFilter: { sheetId: aba.properties.sheetId } }]);
  try {
    return await fn();
  } finally {
    const range = { ...filtro.range, sheetId: aba.properties.sheetId };
    if (range.endRowIndex != null && range.endRowIndex < ateLinha) range.endRowIndex = ateLinha;
    await pedir([{ setBasicFilter: { filter: { ...filtro, range } } }]);
  }
}
