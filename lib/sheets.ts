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
  // se o Google pedir para esperar (limite por minuto), tenta de novo algumas vezes
  let res: Response | null = null;
  for (const espera of [0, 2000, 6000]) {
    if (espera) await new Promise((r) => setTimeout(r, espera));
    res = await fetch(`${BASE}/${sheetId}/values:batchGet?${qs}`, { headers: await authHeader(), cache: "no-store" });
    if (res.status !== 429 && res.status < 500) break;
  }
  if (!res!.ok) throw new Error(`Google Sheets ${res!.status}: ${await res!.text()}`);
  const json = await res!.json();
  return (json.valueRanges || []).map((v: { values?: string[][] }) => v.values || []);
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
