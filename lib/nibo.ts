import "server-only";
import { norm } from "./data";

// Funcionários cadastrados no Nibo (empresas GERAL e LINDA SRC), só leitura.
// Serve para achar o CPF de vendedores que não estão na aba Vendedores da planilha.
// Tokens nas variáveis NIBO_TOKEN_GERAL e NIBO_TOKEN_LINDA (Vercel).

export type FuncNibo = { nome: string; cpf: string; empresa: string };

const EMPRESAS = [
  { nome: "GERAL", env: "NIBO_TOKEN_GERAL" },
  { nome: "LINDA SRC", env: "NIBO_TOKEN_LINDA" },
];
const BASE = "https://api.nibo.com.br/empresas/v1/employees";

/** Acha um CPF (11 dígitos) em qualquer campo do registro. */
function acharCpf(o: unknown, prof = 0): string {
  if (prof > 3 || o == null) return "";
  if (typeof o === "string" || typeof o === "number") {
    const s = String(o);
    if (/^\d{3}\.?\d{3}\.?\d{3}-?\d{2}$/.test(s.trim())) return s.replace(/\D/g, "");
    return "";
  }
  if (typeof o === "object") {
    for (const v of Object.values(o as Record<string, unknown>)) {
      const c = acharCpf(v, prof + 1);
      if (c) return c;
    }
  }
  return "";
}
const acharNome = (e: Record<string, unknown>) => String(e.name ?? e.Name ?? e.nome ?? "").trim();

async function lerEmpresa(token: string): Promise<{ itens: Record<string, unknown>[]; erro?: string }> {
  const itens: Record<string, unknown>[] = [];
  const TAM = 100;
  for (let skip = 0; skip < 20000; skip += TAM) {
    const url = `${BASE}?$orderby=name&$top=${TAM}&$skip=${skip}`; // sem ordenação o Nibo dá erro ao pular páginas
    const res = await fetch(url, { headers: { ApiToken: token, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (!res.ok) return { itens, erro: `Nibo ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}` };
    const j = await res.json();
    const lote: Record<string, unknown>[] = Array.isArray(j) ? j : j.items || j.value || j.Items || [];
    itens.push(...lote);
    if (lote.length < TAM) break;
  }
  return { itens };
}

let cache: { lista: FuncNibo[]; em: number; erros: string[] } | null = null;

export async function funcionariosNibo(): Promise<{ lista: FuncNibo[]; erros: string[] }> {
  if (cache && Date.now() - cache.em < 6 * 60 * 60_000) return cache;
  const lista: FuncNibo[] = [];
  const erros: string[] = [];
  for (const e of EMPRESAS) {
    const token = process.env[e.env];
    if (!token) continue;
    try {
      const r = await lerEmpresa(token);
      if (r.erro) erros.push(`${e.nome}: ${r.erro}`);
      for (const it of r.itens) {
        const nome = acharNome(it);
        const cpf = acharCpf(it);
        if (nome) lista.push({ nome, cpf, empresa: e.nome });
      }
    } catch (x) {
      erros.push(`${e.nome}: ${String((x as Error)?.message || x)}`);
    }
  }
  if (lista.length) cache = { lista, em: Date.now(), erros };
  return { lista, erros };
}

/** Diagnóstico (só master): formato dos registros, sem mostrar dados pessoais. */
export async function diagnosticoNibo() {
  const out: Record<string, unknown> = {};
  for (const e of EMPRESAS) {
    const token = process.env[e.env];
    if (!token) {
      out[e.nome] = "sem token";
      continue;
    }
    try {
      const r = await lerEmpresa(token);
      const campos = r.itens[0] ? Object.fromEntries(Object.entries(r.itens[0]).map(([k, v]) => [k, v === null ? "null" : Array.isArray(v) ? "array" : typeof v === "object" ? Object.keys(v as object).join("|") : typeof v])) : {};
      out[e.nome] = { erro: r.erro, total: r.itens.length, comNome: r.itens.filter((i) => acharNome(i)).length, comCpf: r.itens.filter((i) => acharCpf(i)).length, campos };
    } catch (x) {
      out[e.nome] = String((x as Error)?.message || x);
    }
  }
  return out;
}

export const nomeChave = (s: string) => norm(s).replace(/\s+/g, " ").trim();
