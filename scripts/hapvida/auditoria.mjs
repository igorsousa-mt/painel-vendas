// Robô da PLANILHA AUDITORIA: todo dia às 8h exporta os orçamentos de ontem e hoje
// (Menu > Cadastro > Orçamento, status "Selecione") das praças da auditoria e manda para o painel,
// que acrescenta os novos na aba BASE AUDITORIA e atualiza os que mudaram (só as colunas do portal).
// Só LÊ o portal. Ignora orçamentos CANCELADO e EM DIGITAÇÃO.
// PROBE=1 → só mostra as colunas da exportação e a contagem por status (não envia nada).
import * as XLSX from "xlsx";

const NOMES = {
  "194A": "RIBEIRAO PRETO", "1A58": "MINAS GERAIS", "1A5A": "NDI MINAS GERAIS", "47AA": "MANAUS", "49A8": "GOIANIA",
  "276": "AMELS NATAL", "2762": "AMELS BELEM", "2764": "AMELS PARAUAPEBAS", "2765": "AMELS SÃO LUIS", "2766": "AMELS TERESINA",
  "2767": "AMELS JOAO PESSOA", "2769": "AMELS MOSSORO", "2771": "AMELS CAMPINA GRANDE", "156": "AMELS MATRIZ", "9876": "VH AMELS",
  "735": "CONCEITO", "9050": "VH CONCEITO", "1061": "JUAZEIRO", "7452": "AMELS RECIFE", "9172": "PLENITUDE", "0241": "SP CAPITAL",
};

const BASE = "https://www.hapvida.com.br";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";

// ---------- sessão HTTP simples com cookies ----------
function sessao() {
  const jar = new Map();
  async function req(url, opts = {}, saltos = 0) {
    const res = await fetch(url.startsWith("http") ? url : BASE + url, {
      ...opts,
      redirect: "manual",
      headers: { "User-Agent": UA, Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(opts.headers || {}) },
      signal: AbortSignal.timeout(120_000),
    });
    for (const c of res.headers.getSetCookie?.() || []) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      jar.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
    }
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc && saltos < 8) {
      const prox = new URL(loc, url.startsWith("http") ? url : BASE + url).toString();
      return req(prox, { method: "GET" }, saltos + 1);
    }
    return res;
  }
  return req;
}

// ---------- leitura mínima de formulários HTML ----------
const attr = (tag, nome) => {
  const m = tag.match(new RegExp(`\\s${nome}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
  return m ? (m[2] ?? m[3]).replace(/&amp;/g, "&").replace(/&quot;/g, '"') : null;
};
function campos(html, formId) {
  const ini = html.search(new RegExp(`<form[^>]*id="${formId.replace(/:/g, "\\:")}"`, "i"));
  if (ini < 0) throw new Error(`formulário ${formId} não encontrado`);
  const fim = html.indexOf("</form>", ini);
  const trecho = html.slice(ini, fim);
  const hidden = new URLSearchParams();
  const botoes = [];
  for (const tag of trecho.match(/<input[^>]*>/gi) || []) {
    const tipo = (attr(tag, "type") || "text").toLowerCase();
    const nome = attr(tag, "name");
    if (!nome) continue;
    if (tipo === "submit") botoes.push({ nome, valor: attr(tag, "value") || "" });
    else if (tipo === "hidden" || tipo === "text" || tipo === "password") hidden.set(nome, attr(tag, "value") || "");
  }
  for (const tag of trecho.match(/<select[^>]*>/gi) || []) {
    const nome = attr(tag, "name");
    if (nome) hidden.set(nome, "");
  }
  return { params: hidden, botoes };
}


const PRACAS_AUDITORIA = ["9050", "9876", "156", "735", "194A", "0241"];
const dd = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

async function exportar(codigo, senha, inicio, fim) {
  const req = sessao();
  let html = await (await req("/corretor/login.faces")).text();
  const login = campos(html, "login_form");
  login.params.set("login_form:username", codigo);
  login.params.set("login_form:password", senha);
  const bt = login.botoes[0];
  if (bt) login.params.set(bt.nome, bt.valor);
  html = await (await req("/corretor/login.faces", { method: "POST", body: login.params, headers: { "Content-Type": "application/x-www-form-urlencoded" } })).text();
  if (/login_form:password/.test(html)) throw new Error("login recusado (confira a senha da praça)");
  const U = "/corretor/pages/cadastro/busca_orcamento.faces";
  html = await (await req(U)).text();
  const preencher = (f, botao) => {
    f.params.set("formulario_busca:dataInicio", inicio);
    f.params.set("formulario_busca:dataFim", fim);
    f.params.set("formulario_busca:status", "");
    const b = f.botoes.find((x) => botao.test(x.valor));
    if (!b) throw new Error(`botão ${botao} não encontrado`);
    f.params.set(b.nome, b.valor);
    return f.params;
  };
  html = await (await req(U, { method: "POST", body: preencher(campos(html, "formulario_busca"), /Pesquisar/), headers: { "Content-Type": "application/x-www-form-urlencoded" } })).text();
  const total = Number((html.match(/de (\d+) registro/) || [])[1] || 0);
  if (!total) return { total: 0, cab: [], rows: [] };
  const res = await req(U, { method: "POST", body: preencher(campos(html, "formulario_busca"), /Exportar/), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  if (!/excel|spreadsheet|octet/i.test(res.headers.get("content-type") || "")) throw new Error("exportação não veio em Excel");
  const wb = XLSX.read(new Uint8Array(await res.arrayBuffer()), { type: "array" });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
  const iCab = rows.findIndex((r) => String(r[0]).trim().toUpperCase().startsWith("ORÇAMENTOS") && String(r[2]).includes("COD"));
  return { total, cab: rows[iCab].map((c) => String(c).trim()), rows: rows.slice(iCab + 1).filter((r) => r.some((c) => String(c).trim())) };
}

const pracas = String(process.env.HAPVIDA_PRACAS || "").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
  .map((l) => { const [codigo = "", senha = ""] = l.split(";").map((x) => x.trim()); return { codigo: codigo.toUpperCase(), senha }; })
  .filter((p) => PRACAS_AUDITORIA.includes(p.codigo) && p.senha);
const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
// Pesquisa os últimos 15 dias (e não só ontem e hoje): um orçamento que estava EM DIGITAÇÃO no dia em que
// foi criado e só depois foi enviado/processado ficaria de fora para sempre (ex.: 4847040, de 07/12, processado em 10/12).
// Quem já está na planilha só tem as colunas do portal atualizadas; CANCELADO e EM DIGITAÇÃO continuam sem entrar.
const JANELA = Number(process.env.JANELA_DIAS || 15);
const inicio = process.env.INICIO || dd(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - JANELA));
const fim = process.env.FIM || dd(hoje);
console.log(`Auditoria: orçamentos de ${inicio} a ${fim} · praças ${pracas.map((p) => p.codigo).join(", ")}`);

// ATUALIZAR_DIAS=30 → pesquisa os últimos N dias só para atualizar status de quem já está na planilha (não inclui novos)
const ATUALIZAR = Number(process.env.ATUALIZAR_DIAS || 0);
const ini = ATUALIZAR ? dd(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - ATUALIZAR)) : inicio;
if (ATUALIZAR) console.log(`Modo atualização: ${ini} a ${fim} (sem incluir novos)`);
const mascara = (v) => String(v).replace(/[A-Za-zÀ-ú]/g, "a").replace(/\d/g, "9").slice(0, 30);
const linhas = [];
const falhas = [];
for (const p of pracas) {
  let erro = "";
  for (let t = 1; t <= 3; t++) {
    try {
      const r = await exportar(p.codigo, p.senha, ini, fim);
      if (process.env.PROBE) {
        console.log(`\n== ${p.codigo}: ${r.total} orçamentos`);
        if (r.rows.length) {
          console.log("colunas:", r.cab.map((c, i) => `${i}:${c}`).join(" | "));
          console.log("formato (1ª linha, mascarada):", r.rows[0].map((v, i) => `${i}:${mascara(v)}`).join(" | "));
        }
      }
      if (r.rows.length && !/^OR[ÇC]AMENTO/i.test(r.cab[0])) throw new Error(`colunas inesperadas: ${r.cab.join(" | ")}`);
      // BUSCA=nome → diagnóstico: mostra onde está o orçamento (sem nomes no log, que é público)
      if (process.env.BUSCA) {
        const alvo = process.env.BUSCA.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
        const n = (x) => String(x).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
        for (const row of r.rows) if (row.some((c) => n(c).includes(alvo)))
          console.log(`  achado em ${p.codigo}: orçamento ${row[0]} · cód. vendedor ${row[2]} · status ${row[9]} · data envio ${row[10]}`);
      }
      const st = {};
      for (const row of r.rows) { const s = String(row[9] || "").replace(/\s*\d{2}\/\d{2}\/\d{2,4}.*$/, "").trim(); st[s] = (st[s] || 0) + 1; }
      console.log(`✔ ${p.codigo}: ${r.rows.length} orçamentos · ${JSON.stringify(st)}`);
      linhas.push(...r.rows.map((row) => row.slice(0, 17).map((c) => String(c ?? "").trim())));
      erro = "";
      break;
    } catch (e) {
      erro = String(e?.message || e);
      if (/login recusado/.test(erro)) break;
      if (t < 3) await new Promise((ok) => setTimeout(ok, 10000));
    }
  }
  if (erro) { falhas.push(`${p.codigo}: ${erro}`); console.log(`✘ ${p.codigo}: ${erro}`); }
}
if (process.env.PROBE) process.exit(0);
if (!linhas.length && falhas.length === pracas.length) { console.log("Nenhuma praça respondeu — nada enviado."); process.exit(1); }

const url = (process.env.PAINEL_URL || "https://amels.app") + "/api/hapvida/auditoria";
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
  body: JSON.stringify({ linhas, inserir: !ATUALIZAR, simular: !!process.env.SIMULAR }),
});
const txt = await res.text();
let j = {};
try { j = JSON.parse(txt); } catch {}
console.log(`Planilha: ${res.status}${j.simulado ? " (SIMULAÇÃO — nada gravado)" : ""} · novos: ${j.novos ?? "?"} · células atualizadas: ${j.celulasAtualizadas ?? "?"}${j.erro ? ` · erro: ${j.erro}` : ""}`);
for (const m of j.novosLista || []) console.log(`  novo ${m}`);
for (const m of j.statusMudou || []) console.log(`  status ${m}`);
if (j.outrasMudancas?.length) console.log(`  outras colunas: ${j.outrasMudancas.join(", ")}`);
if (!res.ok || falhas.length) process.exit(1);
