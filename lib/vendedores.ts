import "server-only";
import bcrypt from "bcryptjs";
import { config, isDemo } from "./config";
import { batchGet, updateRange, garantirAba } from "./sheets";
import { norm } from "./data";
import { funcionariosNibo, nomeChave } from "./nibo";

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
type Recentes = { codigos: Set<string>; nomes: Set<string>; porNome: Map<string, Set<string>> };
let ativos: (Recentes & { em: number }) | null = null;

async function vendeuRecente(): Promise<Recentes> {
  if (ativos && Date.now() - ativos.em < 10 * 60_000) return ativos;
  const { getDados } = await import("./data");
  const { getOrcamentos } = await import("./hapvida");
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 2); // mês atual + 2 anteriores
  const desde = d.toISOString().slice(0, 7);
  const codigos = new Set<string>();
  const nomes = new Set<string>();
  const porNome = new Map<string, Set<string>>(); // nome do vendedor -> códigos (para achar pelo Nibo)
  const ligar = (nome: string, cod: string) => {
    const k = nomeChave(nome);
    if (k && cod) (porNome.get(k) || porNome.set(k, new Set()).get(k)!).add(cod);
  };
  const [dados, orc] = await Promise.all([getDados().catch(() => null), getOrcamentos().catch(() => null)]);
  for (const l of dados?.lancamentos || []) {
    if ((l.mes || "") < desde) continue;
    if (l.codVendedor) {
      codigos.add(String(l.codVendedor).trim());
      ligar(l.vendedor, String(l.codVendedor).trim());
    } else if (l.vendedor) nomes.add(norm(l.vendedor));
  }
  for (const o of orc?.linhas || [])
    if ((o.mes || "") >= desde && o.codVendedor) {
      codigos.add(String(o.codVendedor).trim());
      ligar(o.vendedor, String(o.codVendedor).trim());
    }
  // só guarda se veio algo (planilha fora do ar não pode bloquear todo mundo)
  if (codigos.size) ativos = { codigos, nomes, porNome, em: Date.now() };
  return { codigos, nomes, porNome };
}

export type AcessoVendedor = Vendedor & { senhaHash: string; trocarSenha: boolean; ativo: boolean };

// ---------- CPFs bloqueados (aba "Bloqueio CPF" do Acessos Painel) ----------
// Supervisores entram só pelo login de supervisor: o CPF deles não abre a tela de vendedor.
// A = CPF, B = nome completo (sem CPF, bloqueia pelo nome).
const ABA_BLOQUEIO = "Bloqueio CPF";
type CacheBloq = { cpfs: Set<string>; nomes: Set<string>; em: number };
let bloq: CacheBloq | null = null;

async function lerBloqueio(forcar = false): Promise<CacheBloq> {
  if (!forcar && bloq && Date.now() - bloq.em < 5 * 60_000) return bloq;
  try {
    const [rows] = await batchGet(config.acessosSheetId, [`'${ABA_BLOQUEIO}'!A2:B`]);
    const cpfs = new Set<string>();
    const nomes = new Set<string>();
    for (const r of rows) {
      const c = soCpf(r[0]);
      if (c) cpfs.add(c);
      const n = norm(String(r[1] || ""));
      if (n) nomes.add(n);
    }
    bloq = { cpfs, nomes, em: Date.now() };
  } catch (e) {
    console.error("Falha lendo aba Bloqueio CPF:", e);
    if (!bloq) return { cpfs: new Set(), nomes: new Set(), em: 0 };
  }
  return bloq!;
}

// ---------- CPFs liberados à mão (aba "Liberar CPF" do Acessos Painel) ----------
// Vendedor fora da aba Vendedores ou sem venda recente que deve entrar mesmo assim.
// A = CPF, B = nome completo (como aparece nas vendas), C = códigos de vendedor (separados por vírgula), D = motivo.
const ABA_LIBERAR = "Liberar CPF";
type CacheLib = { porCpf: Map<string, { nome: string; codigos: string[] }>; em: number };
let lib: CacheLib | null = null;

async function lerLiberados(forcar = false): Promise<CacheLib> {
  if (!forcar && lib && Date.now() - lib.em < 5 * 60_000) return lib;
  try {
    const [rows] = await batchGet(config.acessosSheetId, [`'${ABA_LIBERAR}'!A2:C`]);
    const porCpf = new Map<string, { nome: string; codigos: string[] }>();
    for (const r of rows) {
      const c = soCpf(r[0]);
      const nome = String(r[1] || "").trim();
      if (!c || !nome) continue;
      porCpf.set(c, { nome, codigos: String(r[2] || "").split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean) });
    }
    lib = { porCpf, em: Date.now() };
  } catch {
    // aba ainda não existe
    lib = { porCpf: new Map(), em: Date.now() };
  }
  return lib;
}

async function bloqueado(cpf: string, v: Vendedor, forcar: boolean) {
  const b = await lerBloqueio(forcar);
  if (b.cpfs.has(cpf)) return true;
  return [norm(v.nome), ...v.nomes].some((n) => !!n && b.nomes.has(n));
}

/** Procura o vendedor pelo CPF. null = CPF fora da aba Vendedores. */
export async function acharVendedor(login: string, forcar = false): Promise<AcessoVendedor | null> {
  if (isDemo || !config.acessosSheetId) return null;
  const cpf = soCpf(login);
  if (!cpf) return null;
  const cad = await cadastro();
  const rec = await vendeuRecente();
  const l = (await lerLiberados(forcar)).porCpf.get(cpf);
  let v = cad.porCpf.get(cpf) || null;
  if (l) {
    // liberado à mão: junta os códigos e o nome da aba "Liberar CPF" e entra mesmo sem venda recente
    const base = v || { cpf, nome: l.nome, codigos: [], nomes: [] };
    v = { ...base, codigos: [...new Set([...base.codigos, ...l.codigos])], nomes: [...new Set([...base.nomes, norm(l.nome)])] };
  }
  if (!v) v = await pelaNibo(cpf, cad, rec);
  if (!v) return null;
  if (await bloqueado(cpf, v, forcar)) return null;
  const ativo = !!l || v.codigos.some((c) => rec.codigos.has(c)) || v.nomes.some((n) => rec.nomes.has(n) || rec.porNome.has(nomeChave(n)));
  const s = (await lerSenhas(forcar)).porCpf.get(cpf);
  return { ...v, ativo, senhaHash: s?.hash || HASH_PADRAO, trocarSenha: !s };
}

/** Vendedor fora da aba Vendedores: acha o nome pelo CPF no Nibo e liga aos códigos com venda recente com o mesmo nome. */
async function pelaNibo(cpf: string, cad: CacheCad, rec: Recentes): Promise<Vendedor | null> {
  const f = (await funcionariosNibo().catch(() => ({ lista: [] }))).lista.find((x) => soCpf(x.cpf) === cpf);
  if (!f) return null;
  const doNome = rec.porNome.get(nomeChave(f.nome));
  if (!doNome?.size) return null; // sem venda recente com esse nome completo
  const naAba = codigosDaAba(cad);
  // código que já é de alguém da aba (ex.: o do supervisor) não entra; aí as vendas dele aparecem só pelo nome completo
  const codigos = [...doNome].filter((c) => !naAba.has(c));
  return { cpf, nome: f.nome, codigos, nomes: [norm(f.nome)] };
}

let cacheCodAba: { cad: CacheCad; cods: Set<string> } | null = null;
function codigosDaAba(cad: CacheCad) {
  if (cacheCodAba?.cad === cad) return cacheCodAba.cods;
  const cods = new Set<string>();
  for (const v of cad.porCpf.values()) for (const c of v.codigos) cods.add(c);
  cacheCodAba = { cad, cods };
  return cods;
}

/** Vendedores com venda recente que não estão na aba Vendedores, e quantos o Nibo resolve. */
export async function semCpfNaAba() {
  const [cad, rec, nibo] = await Promise.all([cadastro(), vendeuRecente(), funcionariosNibo().catch(() => ({ lista: [], erros: ["falha"] }))]);
  const naAba = codigosDaAba(cad);
  const niboPorNome = new Map<string, string[]>();
  for (const f of nibo.lista) if (soCpf(f.cpf)) (niboPorNome.get(nomeChave(f.nome)) || niboPorNome.set(nomeChave(f.nome), []).get(nomeChave(f.nome))!).push(soCpf(f.cpf));
  const faltam: { nome: string; codigos: string[]; nibo: "achou" | "nao_achou" | "repetido" }[] = [];
  for (const [nome, cods] of rec.porNome) {
    const fora = [...cods].filter((c) => !naAba.has(c));
    if (!fora.length || fora.length < cods.size) continue; // já tem algum código na aba
    const cpfs = [...new Set(niboPorNome.get(nome) || [])];
    faltam.push({ nome, codigos: fora, nibo: cpfs.length === 1 ? "achou" : cpfs.length > 1 ? "repetido" : "nao_achou" });
  }
  return { faltam, funcionariosNibo: nibo.lista.length, comCpfNibo: nibo.lista.filter((f) => soCpf(f.cpf)).length, erros: nibo.erros };
}

/** Para a tela de Acessos: quantos vendedores podem entrar hoje. */
export async function resumoVendedores() {
  if (isDemo || !config.acessosSheetId) return { comCpf: 0, liberados: 0, criaramSenha: 0 };
  const [c, rec, s] = await Promise.all([cadastro(), vendeuRecente(), lerSenhas()]);
  let liberados = 0;
  for (const v of c.porCpf.values()) if (v.codigos.some((x) => rec.codigos.has(x)) || v.nomes.some((n) => rec.nomes.has(n))) liberados++;
  return { comCpf: c.porCpf.size, liberados, criaramSenha: s.porCpf.size };
}
