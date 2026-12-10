// Robô das planilhas de COBRANÇAS (confirmação de parcelas): 9h e 17h.
// Para cada praça, lê no Controle de Relatórios o "Relatório de Confirmação Parcelas Vendedor" com usuários,
// da 2ª à 6ª parcela, e manda as matrículas (= nº da proposta) confirmadas para o painel, que marca "PG"
// na coluna da parcela (SEGUNDA, TERCEIRA…) da planilha certa:
//   0241 e 194A → COBRANÇAS IND SÃO PAULO (aba BASE SP) · 156, 735, 9050 e 9876 → COBRANÇAS (aba CONFIRMAÇÃO).
// Para cada parcela olha só os dois meses de venda que a cobrança trabalha (antecipada e confirmada) e só troca NP por PG.
// Só LÊ o portal. PROBE=1 → só mostra contagens (não envia nada).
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


/** Matrículas confirmadas da parcela `parc`, das vendas (Dt. Cadastro) entre inicio e fim. */
async function confirmadas(sess, codigo, parc, inicio, fim) {
  const html = await relatorio(sess, codigo, "AdmResultConfParcPorVend", { vtpTipo: "0", wnumParc: String(parc), wTipoRel: "1", wdataInicio: inicio, wdataFim: fim });
  const out = new Set();
  for (const c of linhasTabela(html)) {
    const iu = c.findIndex(ehUsuario);
    if (iu < 0) continue;
    const mat = String(c[iu + 3] || "").replace(/\D/g, "");
    if (mat) out.add(mat);
  }
  return out;
}

const pracas = String(process.env.HAPVIDA_PRACAS || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
  .map((l) => { const [codigo = "", senha = "", senhaRel = ""] = l.split(";").map((x) => x.trim()); return { codigo: codigo.toUpperCase(), senha: senhaRel || senha }; })
  .filter((p) => PRACAS_COBRANCA.includes(p.codigo) && p.senha);
const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
// Como a cobrança trabalha: a parcela N é vista em dois meses de venda —
//   antecipada = vendas de N-1 meses atrás · confirmada = vendas de N meses atrás
// (ex.: em dezembro, a 2ª antecipada é de novembro e a 2ª confirmada é de outubro).
const mesAtras = (n) => new Date(hoje.getFullYear(), hoje.getMonth() - n, 1);
const consultas = []; // { parc, tipo, mes, inicio, fim }
for (const parc of [2, 3, 4, 5, 6]) {
  for (const [tipo, n] of [["antecipada", parc - 1], ["confirmada", parc]]) {
    const ini = mesAtras(n);
    const fimMes = new Date(ini.getFullYear(), ini.getMonth() + 1, 0);
    consultas.push({ parc, tipo, mes: ym(ini), inicio: dd(ini), fim: dd(fimMes) });
  }
}
console.log(`Cobranças · praças ${pracas.map((p) => p.codigo).join(", ")}`);
for (const c of consultas) console.log(`  ${c.parc}ª ${c.tipo}: vendas de ${c.mes}`);

const confirmados = []; // [praça, parcela, matrícula]
const falhas = [];
for (const p of pracas) {
  const t0 = Date.now();
  let erro = "";
  for (let t = 1; t <= 3; t++) {
    try {
      const sess = await login(p.codigo, p.senha);
      const cont = {};
      const lista = [];
      for (const c of consultas) {
        const m = await confirmadas(sess, p.codigo, c.parc, c.inicio, c.fim);
        cont[`${c.parc}ª ${c.tipo.slice(0, 4)}`] = m.size;
        for (const mat of m) lista.push([p.codigo, c.parc, mat, c.mes]);
      }
      confirmados.push(...lista);
      console.log(`✔ ${p.codigo}: ${JSON.stringify(cont)} (${Math.round((Date.now() - t0) / 1000)}s${t > 1 ? `, na ${t}ª tentativa` : ""})`);
      erro = "";
      break;
    } catch (e) {
      erro = String(e?.message || e);
      console.log(`… ${p.codigo} tentativa ${t}: ${erro}`);
      if (t < 3) await new Promise((r) => setTimeout(r, 30_000 * t));
    }
  }
  if (erro) { falhas.push(p.codigo); console.log(`✘ ${p.codigo}: ${erro}`); }
}
if (process.env.PROBE) {
  const ex = confirmados.slice(0, 5).map((c) => c[2].replace(/\d/g, "9"));
  console.log(`formato das matrículas: ${ex.join(", ")}`);
  process.exit(0);
}
if (!confirmados.length && falhas.length === pracas.length) { console.log("Nenhuma praça respondeu — nada enviado."); process.exit(1); }

const url = (process.env.PAINEL_URL || "https://amels.app") + "/api/hapvida/cobrancas";
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
  body: JSON.stringify({ confirmados, meses: consultas.map((c) => [c.parc, c.mes]), pracasOk: pracas.map((p) => p.codigo).filter((c) => !falhas.includes(c)), simular: !!process.env.SIMULAR }),
});
const txt = await res.text();
let j = {};
try { j = JSON.parse(txt); } catch {}
if (!res.ok) console.log(`Planilhas: ${res.status} ${txt.slice(0, 500)}`);
for (const r of j.planilhas || []) console.log(`Planilha ${r.nome}${j.simulado ? " (SIMULAÇÃO — nada gravado)" : ""}: ${r.marcados} marcados como PG · ${JSON.stringify(r.porParcela)} · estavam: ${JSON.stringify(r.valoresAntes)} · linhas nos meses: ${JSON.stringify(r.linhasNoMes)}${r.erro ? ` · erro: ${r.erro}` : ""}`);
if (!res.ok || falhas.length) process.exit(1);
