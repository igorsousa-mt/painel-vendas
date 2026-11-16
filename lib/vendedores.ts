import "server-only";
import bcrypt from "bcryptjs";
import { config, isDemo } from "./config";
import { batchGet, updateRange, garantirAba } from "./sheets";
import { norm } from "./data";

// Acesso dos vendedores: entram com o CPF (aba "Vendedores" da planilha 1 Parcela do Vendedor)
// e a senha padrão 123456 no 1º acesso — o painel obriga a criar a própria senha.
// Têm acesso os vendedores com venda nos últimos 3 meses (pagamentos ou orçamentos em andamento):
// quem vende passa a ter acesso sozinho, sem cadastro, desde que o CPF esteja na aba Vendedores.
// A senha criada pelo vendedor fica na planilha do painel (Acessos Painel), aba "Senhas Vendedores".

export const SENHA_PADRAO = "123456";
const HASH_PADRAO = bcrypt.hashSync(SENHA_PADRAO, 8);
const ABA_SENHAS = "Senhas Vendedores";
const ABA_VENDEDORES = "Vendedores";

export type Vendedor = { cpf: string; nome: string; codigos: string[]; nomes: string[] };

/** Só os dígitos do CPF, com os zeros da frente que a planilha às vezes perde. "" se não parecer CPF. */
export function soCpf(v: string) {
  const d = String(v || "").replace(/\D/g, "");
  if (d.length < 9 || d.length > 11) return "";
  return d.padStart(11, "0");
}

// ---------- cadastro (aba Vendedores) ----------
type CacheCad = { porCpf: Map<string, Vendedor>; em: number };
let cad: CacheCad | null = null;
let lendoCad: Promise<CacheCad> | null = null;

async function lerCadastro(): Promise<CacheCad> {
  // colunas: C = Cod. Vendedor, D = Vendedor, O = CPF
  const [rows] = await batchGet(config.vendasSheetId, [`'${ABA_VENDEDORES}'!A2:Q`]);
  const porCpf = new Map<string, Vendedor>();
  for (const r of rows) {
    const cpf = soCpf(r[14]);
    const cod = String(r[2] || "").trim();
    const nome = String(r[3] || "").trim();
    if (!cpf || (!cod && !nome)) continue;
    const v = porCpf.get(cpf) || { cpf, nome, codigos: [], nomes: [] };
    if (cod && !v.codigos.includes(cod)) v.codigos.push(cod);
    if (nome && !v.nomes.includes(norm(nome))) v.nomes.push(norm(nome));
    if (!v.nome) v.nome = nome;
    porCpf.set(cpf, v);
  }
  return { porCpf, em: Date.now() };
}

async function cadastro(): Promise<CacheCad> {
  const velho = !cad || Date.now() - cad.em > 10 * 60_000;
  if (velho && !lendoCad) {
    lendoCad = lerCadastro()
      .then((c) => (cad = c))
      .catch((e) => {
        console.error("Falha lendo aba Vendedores:", e);
        if (cad) cad.em = Date.now() - 9 * 60_000; // tenta de novo em ~1 min
        return cad || { porCpf: new Map(), em: 0 };
      })
      .finally(() => (lendoCad = null));
  }
  if (cad) return cad; // enquanto relê, usa o que já tem
  return lendoCad!;
}

// ---------- senhas criadas pelos vendedores ----------
type CacheSenhas = { porCpf: Map<string, { hash: string; linha: number }>; total: number; em: number };
let senhas: CacheSenhas | null = null;

async function lerSenhas(forcar = false): Promise<CacheSenhas> {
  if (!forcar && senhas && Date.now() - senhas.em < 5 * 60_000) return senhas;
  const porCpf = new Map<string, { hash: string; linha: number }>();
  let total = 0;
  try {
    const [rows] = await batchGet(config.acessosSheetId, [`'${ABA_SENHAS}'!A2:B`]);
    total = rows.length;
    rows.forEach((r, i) => {
      const cpf = soCpf(r[0]);
      if (cpf && r[1]) porCpf.set(cpf, { hash: String(r[1]).trim(), linha: i + 2 });
    });
  } catch {
    // aba ainda não existe: ninguém trocou a senha ainda
  }
  senhas = { porCpf, total, em: Date.now() };
  return senhas;
}

export async function salvarSenhaVendedor(cpf: string, nome: string, nova: string) {
  const s = await lerSenhas(true);
  const hash = await bcrypt.hash(nova, 10);
  const linha = [cpf, hash, new Date().toISOString(), nome];
  await garantirAba(config.acessosSheetId, ABA_SENHAS);
  const existente = s.porCpf.get(cpf);
  const n = existente?.linha ?? s.total + 2;
  if (!existente && s.total === 0) await updateRange(config.acessosSheetId, `'${ABA_SENHAS}'!A1:D1`, [["CPF", "Senha (cifrada)", "Atualizada em", "Nome"]]);
  await updateRange(config.acessosSheetId, `'${ABA_SENHAS}'!A${n}:D${n}`, [linha]);
  senhas = null;
}

// ---------- quem vendeu nos últimos 3 meses ----------
let ativos: { codigos: Set<string>; nomes: Set<string>; em: number } | null = null;

async function vendeuRecente(): Promise<{ codigos: Set<string>; nomes: Set<string> }> {
  if (ativos && Date.now() - ativos.em < 10 * 60_000) return ativos;
  const { getDados } = await import("./data");
  const { getOrcamentos } = await import("./hapvida");
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 2); // mês atual + 2 anteriores
  const desde = d.toISOString().slice(0, 7);
  const codigos = new Set<string>();
  const nomes = new Set<string>();
  const [dados, orc] = await Promise.all([getDados().catch(() => null), getOrcamentos().catch(() => null)]);
  for (const l of dados?.lancamentos || []) {
    if ((l.mes || "") < desde) continue;
    if (l.codVendedor) codigos.add(String(l.codVendedor).trim());
    else if (l.vendedor) nomes.add(norm(l.vendedor));
  }
  for (const o of orc?.linhas || []) if ((o.mes || "") >= desde && o.codVendedor) codigos.add(String(o.codVendedor).trim());
  // só guarda se veio algo (planilha fora do ar não pode bloquear todo mundo)
  if (codigos.size) ativos = { codigos, nomes, em: Date.now() };
  return { codigos, nomes };
}

export type AcessoVendedor = Vendedor & { senhaHash: string; trocarSenha: boolean; ativo: boolean };

/** Procura o vendedor pelo CPF. null = CPF fora da aba Vendedores. */
export async function acharVendedor(login: string, forcar = false): Promise<AcessoVendedor | null> {
  if (isDemo || !config.acessosSheetId) return null;
  const cpf = soCpf(login);
  if (!cpf) return null;
  const v = (await cadastro()).porCpf.get(cpf);
  if (!v) return null;
  const rec = await vendeuRecente();
  const ativo = v.codigos.some((c) => rec.codigos.has(c)) || v.nomes.some((n) => rec.nomes.has(n));
  const s = (await lerSenhas(forcar)).porCpf.get(cpf);
  return { ...v, ativo, senhaHash: s?.hash || HASH_PADRAO, trocarSenha: !s };
}

/** Para a tela de Acessos: quantos vendedores podem entrar hoje. */
export async function resumoVendedores() {
  if (isDemo || !config.acessosSheetId) return { comCpf: 0, liberados: 0, criaramSenha: 0 };
  const [c, rec, s] = await Promise.all([cadastro(), vendeuRecente(), lerSenhas()]);
  let liberados = 0;
  for (const v of c.porCpf.values()) if (v.codigos.some((x) => rec.codigos.has(x)) || v.nomes.some((n) => rec.nomes.has(n))) liberados++;
  return { comCpf: c.porCpf.size, liberados, criaramSenha: s.porCpf.size };
}
