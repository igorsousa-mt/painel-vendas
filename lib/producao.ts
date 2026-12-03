// Produção (mesma base do Power BI "MODULO COMERCIAL"): planilha "BASES IND, PIM E CONFIRMAÇÃO",
// abas INDIVIDUAL, EMPRESA (PIM) e PME + TABELA VENDEDORES (supervisor, praça, classificação).
import { config, isDemo } from "./config";
import { lerSnapshot, salvarSnapshot, emSegundoPlano } from "./snapshot";
import { batchGet } from "./sheets";
import { norm, parseNum, parseData, apelidar } from "./data";

export type Tipo = "ind" | "pim" | "pme";
export type LinhaProd = {
  tipo: Tipo;
  cod: string;
  vendedor: string;
  nomeBase?: string; // grafia original, quando o nome foi unificado
  supervisor: string;
  praca: string;
  classificacao: string;
  mes: string; // yyyy-mm
  vidas: number;
  contratos: number;
  valor: number;
};

export type InfoVendedor = { sup: string; praca: string; classe: string; nome: string };
type Cache = { linhas: LinhaProd[]; vend: Map<string, InfoVendedor>; em: Date; erros: string[]; tentarDepois?: number };
let cache: Cache | null = null;
let carregando: Promise<Cache> | null = null;

function demo(): LinhaProd[] {
  const sups = ["ESTRELAS", "JADILA", "SANDRA", "ROBERTA", "CAMILA", "EMANUEL"];
  const out: LinhaProd[] = [];
  let s = 7;
  const r = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let m = 0; m < 12; m++) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - m);
    const mes = d.toISOString().slice(0, 7);
    for (let v = 0; v < 30; v++)
      (["ind", "pim"] as Tipo[]).forEach((tipo) => {
        const vidas = 1 + Math.floor(r() * (tipo === "pim" ? 12 : 6));
        out.push({ tipo, cod: String(1000 + v), vendedor: `VENDEDOR DEMO ${v + 1}`, supervisor: sups[v % sups.length], praca: v % 3 ? "CONCEITO" : "SÃO PAULO CAPITAL", classificacao: "FUNCIONARIO", mes, vidas, contratos: vidas, valor: vidas * (250 + r() * 150) });
      });
  }
  return out;
}

async function carregar(): Promise<Cache> {
  if (isDemo) return { linhas: demo(), vend: new Map(), em: new Date(), erros: [] };
  const id = config.producaoSheetId;
  const erros: string[] = [];
  // as 4 abas num pedido só (economiza a cota de leituras por minuto do Google)
  let ind: string[][] = [], emp: string[][] = [], pme: string[][] = [], tab: string[][] = [];
  try {
    [ind, emp, pme, tab] = await batchGet(id, ["'INDIVIDUAL'!A1:H", "'EMPRESA'!A1:H", "'PME'!A1:H", "'TABELA VENDEDORES'!A1:E"]);
  } catch (e) {
    console.error("Falha lendo planilha de produção:", e);
    erros.push("Não foi possível ler a planilha de produção (BASES IND, PIM E CONFIRMAÇÃO).");
  }

  const vend = new Map<string, InfoVendedor>();
  for (const r of tab.slice(1)) {
    const cod = String(r[1] || "").trim();
    if (cod) vend.set(cod, { nome: String(r[0] || "").trim(), sup: apelidar(r[2] || ""), praca: String(r[3] || "").trim(), classe: String(r[4] || "").trim() });
  }
  const linhas: LinhaProd[] = [];
  const add = (rows: string[][], tipo: Tipo) => {
    for (const r of rows.slice(1)) {
      const cod = String(r[2] || "").trim();
      const data = parseData(String(r[4] || ""));
      if (!cod || !data) continue;
      const v = vend.get(cod);
      linhas.push({
        tipo,
        cod,
        vendedor: String(r[3] || v?.nome || "").trim(),
        supervisor: v?.sup || "SEM SUPERVISOR",
        praca: v?.praca || "",
        classificacao: v?.classe || "",
        mes: data.slice(0, 7),
        vidas: parseNum(String(r[5] || "")),
        contratos: parseNum(String(r[6] || "")),
        valor: parseNum(String(r[7] || "")),
      });
    }
  };
  add(ind, "ind");
  add(emp, "pim");
  add(pme, "pme");
  unificarNomes(linhas, vend);
  return { linhas, vend, em: new Date(), erros };
}

// O mesmo vendedor às vezes vem escrito de jeitos diferentes nas bases (acento,
// "Caua"/"Cauã", "Sousa"/"Souza", sobrenome a mais) e aparecia duas vezes no ranking.
// Junta: (1) nomes iguais sem acento; (2) nomes parecidos com o MESMO código de vendedor
// (≥3 palavras e um é o outro com sobrenome a mais, ou ≥90% iguais). O nome exibido é o da
// TABELA VENDEDORES, se houver; senão a grafia mais usada.
function parecidos(a: string, b: string) {
  const wa = a.split(" "), wb = b.split(" ");
  if (Math.min(wa.length, wb.length) < 3) return false;
  const [c, l] = wa.length <= wb.length ? [wa, wb] : [wb, wa];
  if (c.every((w, i) => l[i] === w)) return true;
  // semelhança (2·iguais/total) pela maior subsequência comum de letras
  const m = a.length, n = b.length;
  let ant = new Array(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    const at = new Array(n + 1).fill(0);
    for (let j = 1; j <= n; j++) at[j] = a[i - 1] === b[j - 1] ? ant[j - 1] + 1 : Math.max(ant[j], at[j - 1]);
    ant = at;
  }
  return (2 * ant[n]) / (m + n) >= 0.9;
}
function unificarNomes(linhas: LinhaProd[], vend: Map<string, InfoVendedor>) {
  const pai = new Map<string, string>();
  const raiz = (k: string): string => { const p = pai.get(k) ?? k; if (p === k) return k; const r = raiz(p); pai.set(k, r); return r; };
  const unir = (a: string, b: string) => { const ra = raiz(a), rb = raiz(b); if (ra !== rb) pai.set(ra, rb); };
  const porCod = new Map<string, Set<string>>();
  const grafias = new Map<string, Map<string, number>>();
  for (const l of linhas) {
    if (!l.vendedor) continue;
    const k = norm(l.vendedor);
    if (!porCod.has(l.cod)) porCod.set(l.cod, new Set());
    porCod.get(l.cod)!.add(k);
    if (!grafias.has(k)) grafias.set(k, new Map());
    const g = grafias.get(k)!;
    g.set(l.vendedor, (g.get(l.vendedor) || 0) + 1);
  }
  for (const ks of porCod.values()) {
    const arr = [...ks];
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) if (parecidos(arr[i], arr[j])) unir(arr[i], arr[j]);
  }
  // nome oficial (TABELA VENDEDORES) por chave
  const oficial = new Map<string, string>();
  for (const v of vend.values()) if (v.nome) oficial.set(norm(v.nome), v.nome);
  const grupo = new Map<string, string[]>();
  for (const k of grafias.keys()) { const r = raiz(k); if (!grupo.has(r)) grupo.set(r, []); grupo.get(r)!.push(k); }
  const exibir = new Map<string, string>();
  for (const ks of grupo.values()) {
    if (ks.length === 1 && grafias.get(ks[0])!.size === 1) continue; // nada a juntar
    let nome = ks.map((k) => oficial.get(k)).find(Boolean) || "";
    if (!nome) {
      let melhor = 0;
      for (const k of ks) for (const [g, q] of grafias.get(k)!) if (q > melhor) { melhor = q; nome = g; }
    }
    for (const k of ks) exibir.set(k, nome);
  }
  if (exibir.size) for (const l of linhas) { const n = l.vendedor && exibir.get(norm(l.vendedor)); if (n && n !== l.vendedor) { l.nomeBase = l.vendedor; l.vendedor = n; } }
}

// ---- fotografia no Vercel Blob (servidor novo abre rápido) ----
type SnapProd = { linhas: LinhaProd[]; vend: [string, InfoVendedor][]; em: string };
let iniciando: Promise<void> | null = null;
async function iniciarDoSnapshot() {
  if (cache || isDemo) return;
  if (!iniciando)
    iniciando = (async () => {
      const s = await lerSnapshot<SnapProd>("producao");
      if (s?.linhas?.length && !cache) unificarNomes(s.linhas, new Map(s.vend));
      if (s?.linhas?.length && !cache) cache = { linhas: s.linhas, vend: new Map(s.vend), em: new Date(s.em), erros: [] };
    })().finally(() => (iniciando = null));
  await iniciando;
}
export async function salvarSnapshotProducao() {
  if (cache && !cache.erros.length && cache.linhas.length)
    await salvarSnapshot("producao", { linhas: cache.linhas, vend: [...cache.vend], em: cache.em.toISOString() } satisfies SnapProd);
}

export async function getProducao(forcar = false): Promise<Cache> {
  if (!cache && !forcar) await iniciarDoSnapshot();
  const valeAte = cache ? (cache.tentarDepois ?? cache.em.getTime() + config.cacheMinutos * 60_000) : 0;
  if (cache && Date.now() < valeAte && !forcar) return cache;
  if (!carregando)
    carregando = carregar()
      .then((c) => {
        if (c.erros.length) {
          // falhou: mantém os últimos dados bons (sem aviso) e tenta de novo em 30s
          if (cache && cache.linhas.length) return (cache = { ...cache, tentarDepois: Date.now() + 30_000 });
          c.tentarDepois = Date.now() + 30_000;
        }
        cache = c;
        if (!c.erros.length && !forcar) emSegundoPlano(salvarSnapshotProducao());
        return c;
      })
      .finally(() => (carregando = null));
  if (cache && !forcar) return cache;
  return carregando;
}

export type Soma = { ind: number; pim: number; pme: number; vidas: number; rInd: number; rPim: number; rPme: number; total: number };
export const somaVazia = (): Soma => ({ ind: 0, pim: 0, pme: 0, vidas: 0, rInd: 0, rPim: 0, rPme: 0, total: 0 });

export function somar(acc: Soma, l: LinhaProd) {
  if (l.tipo === "ind") { acc.ind += l.vidas; acc.rInd += l.valor; }
  if (l.tipo === "pim") { acc.pim += l.vidas; acc.rPim += l.valor; }
  if (l.tipo === "pme") { acc.pme += l.vidas; acc.rPme += l.valor; }
  acc.vidas += l.vidas;
  acc.total += l.valor;
  return acc;
}

export function agrupar(linhas: LinhaProd[], chave: (l: LinhaProd) => string) {
  const m = new Map<string, Soma & { nome: string; sup: string }>();
  for (const l of linhas) {
    const k = chave(l);
    if (!m.has(k)) m.set(k, { ...somaVazia(), nome: k, sup: l.supervisor });
    somar(m.get(k)!, l);
  }
  // mesma ordem do Power BI: total de vidas (empate: R$ total)
  return [...m.values()].sort((a, b) => b.vidas - a.vidas || b.total - a.total);
}

export { norm };
