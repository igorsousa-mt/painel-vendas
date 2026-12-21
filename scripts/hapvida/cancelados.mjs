// Robô dos CANCELADOS e da CARTEIRINHA nas planilhas de cobrança individual (roda depois do robô de cobranças, 8h50 e 16h50).
// Para cada praça lê no Controle de Relatórios o "Relatório Analítico de Vendas Por Escritório Individual", mês a mês
// de venda (do mês atual até 6 meses atrás), e manda para o painel cada contrato: praça, contrato (carteirinha),
// data de cadastro, nome do usuário, situação (ATIVO / RESPONSAVEL / CANCELADO) e vidas.
// O painel acha a linha na planilha pelo nome do cliente + data da venda e:
//   - preenche a coluna CARTEIRINHA (se existir e estiver vazia) com o contrato;
//   - se o contrato está CANCELADO, põe CANCELADO nas colunas de parcela (SEGUNDA…SEXTA) que estão NP ou vazias.
//   0241 e 194A → COBRANÇAS IND SÃO PAULO (aba BASE SP) · 156, 735, 9050 e 9876 → COBRANÇAS (aba CONFIRMAÇÃO).
// Só LÊ o portal. PROBE=1 → só contagens · SIMULAR=1 → o painel mostra o que faria · INICIO=aaaa-mm → desde esse mês.
const PRACAS_COBRANCA = ["156", "735", "9050", "9876", "0241", "194A"];
const BASE = "https://www.hapvida.com.br/pls/webhap/";
const PKG = "webNewControleRelatorio";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";

// ---------- HTTP (as páginas vêm em ISO-8859-1) ----------
async function post(url, params, timeout = 600_000) {
  const res = await fetch(url, {
    method: "POST",
    body: new URLSearchParams(params),
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
    redirect: "follow",
    signal: AbortSignal.timeout(timeout),
  });
  const html = new TextDecoder("latin1").decode(await res.arrayBuffer());
  return { url: res.url, html };
}

const ent = (s) =>
  s.replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const texto = (h) => ent(h.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Todas as linhas de todas as tabelas, como listas de células (texto). */
function linhasTabela(html) {
  const out = [];
  for (const tr of html.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const cels = (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(texto);
    if (cels.length) out.push(cels);
  }
  return out;
}

// ---------- uma praça ----------
const COMPETENCIAS = 3; // competência atual + 2 anteriores (as mais antigas ficam guardadas no painel)
const AMOSTRA = !!process.env.AMOSTRA; // mostra no log as primeiras linhas de cada relatório de confirmação
const amostrou = new Set();
const mesMais = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const hojeSP = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const dd = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
const semZero = (s) => String(s).toUpperCase().replace(/^0+/, "");

async function login(codigo, senha) {
  const { url, html } = await post(BASE + "WebNewControleRelatorio.loginValidacao", { pArea: codigo, pLogin: "", pSenha: senha }, 60_000);
  const fonte = url + " " + html;
  const p = (k) => (fonte.match(new RegExp(`${k}=(\\d+)`)) || [])[1];
  const sess = { pPessoa: p("pPessoa"), pNoCache: p("pNoCache"), pIdSessao: p("pIdSessao") };
  if (!sess.pPessoa || !sess.pIdSessao) throw new Error("login recusado (confira a senha do Controle de Relatórios)");
  CRED.set(sess, { codigo, senha, relog: null });
  return sess;
}

// Se a sessão cair no meio da praça, entra de novo e repete só aquele relatório (antes refazia a praça inteira).
const CRED = new WeakMap();
async function relogar(sess) {
  const c = CRED.get(sess);
  if (!c.relog) {
    c.relog = (async () => {
      await new Promise((r) => setTimeout(r, 5_000));
      const n = await login(c.codigo, c.senha);
      Object.assign(sess, { pPessoa: n.pPessoa, pNoCache: n.pNoCache, pIdSessao: n.pIdSessao });
      RELOGINS.set(c.codigo, (RELOGINS.get(c.codigo) || 0) + 1);
    })().finally(() => { c.relog = null; });
  }
  await c.relog;
}
const RELOGINS = new Map();

const LENTOS = new Map(); // praça -> relatório mais lento (para o log)
const SEM_PIM = new Map(); // praça -> relatórios PIM que não vieram
async function relatorio(sess, codigo, proc, params, relogarSeCair = true) {
  for (let t = 1; ; t++) {
  const t0 = Date.now();
  const { html } = await post(BASE + `${PKG}.${proc}`, { ...sess, ...params });
  const seg = Math.round((Date.now() - t0) / 1000);
  const nomeRel = `${proc}${params.wnumParc ? " " + params.wnumParc + "ª" : ""}`;
  if (!LENTOS.has(codigo) || LENTOS.get(codigo).seg < seg) LENTOS.set(codigo, { seg, rel: nomeRel });
  const cod = (html.match(/C.DIGO:\s*<\/?\w*>?\s*([0-9A-Z]+)/i) || texto(html).match(/C.DIGO:\s*([0-9A-Z]+)/i) || [])[1];
  if (!cod && relogarSeCair && t < 3 && CRED.has(sess)) {
    await relogar(sess);
    continue;
  }
  if (!cod) throw new Error(`${proc}: resposta sem identificação da praça (sessão expirou?)`);
  if (semZero(cod) !== semZero(codigo)) throw new Error(`${proc}: veio a praça ${cod} no lugar de ${codigo}`);
  return html;
  }
}

const ehContrato = (s) => /^\d{4}[A-Z]\d{6}$/.test(s);
const ehUsuario = (s) => /^\d{4}[A-Z]\d{9}$/.test(s);

const pracas = String(process.env.HAPVIDA_PRACAS || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
  .map((l) => { const [codigo = "", senha = "", senhaRel = ""] = l.split(";").map((x) => x.trim()); return { codigo: codigo.toUpperCase(), senha: senhaRel || senha }; })
  .filter((p) => PRACAS_COBRANCA.includes(p.codigo) && p.senha);
if (!pracas.length) { console.error("HAPVIDA_PRACAS sem as praças da cobrança."); process.exit(1); }
const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const desde = /^\d{4}-\d{2}$/.test(process.env.INICIO || "") ? new Date(Number(process.env.INICIO.slice(0, 4)), Number(process.env.INICIO.slice(5, 7)) - 1, 1) : mesMais(hoje, -6);
const meses = [];
for (let d = new Date(desde.getFullYear(), desde.getMonth(), 1); d <= hoje; d = mesMais(d, 1)) meses.push(d);
console.log(`Cancelados/carteirinha · vendas de ${ym(meses[0])} a ${ym(meses.at(-1))} · praças ${pracas.map((p) => p.codigo).join(", ")}`);

const contratos = []; // [praça, contrato, cadastro, usuário, situação, vidas]
let falhou = false;
const T0 = Date.now();
// todas as praças ao mesmo tempo (cada uma na sua sessão), para o passo não passar das 9h
await Promise.all(pracas.map(async (p) => {
  let ok = false;
  for (let tentativa = 1; tentativa <= 3 && !ok; tentativa++) {
    try {
      const sess = await login(p.codigo, p.senha);
      const daPraca = [];
      for (const ini of meses) {
        const fim = new Date(ini.getFullYear(), ini.getMonth() + 1, 0);
        const html = await relatorio(sess, p.codigo, "AdmResultAnalitVendasPorEsc", { vdatInicio: dd(ini), vdatfim: dd(fim > hoje ? hoje : fim) });
        // Vendedor | Contrato | Dt Cad. | Usuário | Situação | Valor | Vencimento | %50 | Vidas
        for (const c of linhasTabela(html)) {
          const i = c.findIndex(ehContrato);
          if (i < 1 || c.length < i + 7) continue;
          daPraca.push([p.codigo, c[i], c[i + 1].replace(/\s/g, ""), c[i + 2], String(c[i + 3]).toUpperCase(), c[i + 7] || ""]);
        }
      }
      contratos.push(...daPraca);
      const st = {};
      for (const c of daPraca) st[c[4]] = (st[c[4]] || 0) + 1;
      console.log(`✔ ${p.codigo}: ${daPraca.length} contratos ${JSON.stringify(st)} (${Math.round((Date.now() - T0) / 1000)}s)`);
      ok = true;
    } catch (e) {
      console.log(`  ${p.codigo} tentativa ${tentativa}: ${String(e?.message || e)}`);
      if (tentativa < 3) await new Promise((r) => setTimeout(r, 20_000 * tentativa));
    }
  }
  if (!ok) falhou = true;
}));
if (process.env.PROBE) process.exit(falhou ? 1 : 0);

const res = await fetch((process.env.PAINEL_URL || "https://amels.app").replace(/\/$/, "") + "/api/hapvida/cancelados", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
  body: JSON.stringify({ contratos, simular: !!process.env.SIMULAR }),
  signal: AbortSignal.timeout(120_000),
});
const resp = await res.json().catch(() => ({}));
if (!res.ok) { console.error(`Painel respondeu ${res.status}: ${resp?.erro || JSON.stringify(resp)}`); process.exit(1); }
for (const pl of resp.planilhas || []) console.log(`${resp.simulado ? "SIMULAÇÃO — " : ""}${pl.nome}: ${JSON.stringify({ ...pl, nome: undefined })}`);
if (falhou) process.exit(1);
