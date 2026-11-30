// Robô de adiantamentos: entra no Portal do Corretor de cada praça (Relatório > Adiantamentos),
// pesquisa o período, abre o "Visualizar" de cada documento e manda tudo para o painel,
// que preenche a aba "Rascunho" da planilha "1 Parcela do Vendedor - copia". Só LÊ o portal.
//
// Período: ADIANT_INICIO / ADIANT_FIM (dd/mm/aaaa). Vazio = de ontem até hoje
// (o painel não repete documento que já está na aba, então rodar de novo não duplica).
// Variáveis: HAPVIDA_PRACAS, PAINEL_TOKEN (segredos), SONDAR_PRACA (opcional: só uma praça)

const NOMES = {
  "194A": "RIBEIRAO PRETO", "1A58": "MINAS GERAIS", "1A5A": "NDI MINAS GERAIS", "47AA": "MANAUS", "49A8": "GOIANIA",
  "276": "AMELS NATAL", "2762": "AMELS BELEM", "2764": "AMELS PARAUAPEBAS", "2765": "AMELS SÃO LUIS", "2766": "AMELS TERESINA",
  "2767": "AMELS JOAO PESSOA", "2769": "AMELS MOSSORO", "2771": "AMELS CAMPINA GRANDE", "156": "AMELS MATRIZ", "9876": "VH AMELS",
  "735": "CONCEITO", "9050": "VH CONCEITO", "1061": "JUAZEIRO", "7452": "AMELS RECIFE", "9172": "PLENITUDE",
};
// ordem da lista do controle (Object.keys põe os códigos só com números na frente, então a ordem vai escrita aqui)
const ORDEM = ["194A", "1A58", "1A5A", "47AA", "49A8", "276", "2762", "2764", "2765", "2766", "2767", "2769", "2771", "156", "9876", "735", "9050", "1061", "7452", "9172"];
const posPraca = (nome) => ORDEM.findIndex((k) => NOMES[k] === nome);
const BASE = "https://www.hapvida.com.br";
const U = "/corretor/pages/cadastro/adiantamento.faces";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const FORM = { "Content-Type": "application/x-www-form-urlencoded" };

function sessao() {
  const jar = new Map();
  async function req(url, opts = {}, saltos = 0) {
    const full = url.startsWith("http") ? url : BASE + url;
    const res = await fetch(full, {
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
    if (res.status >= 300 && res.status < 400 && loc && saltos < 8) return req(new URL(loc, full).toString(), { method: "GET" }, saltos + 1);
    res.urlFinal = full;
    return res;
  }
  return req;
}

const attr = (tag, nome) => {
  const m = tag.match(new RegExp(`\\s${nome}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
  return m ? (m[2] ?? m[3]).replace(/&amp;/g, "&").replace(/&quot;/g, '"') : null;
};
const texto = (h) =>
  h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, " ").trim();

function campos(html, formId) {
  const ini = html.search(new RegExp(`<form[^>]*id="${formId}"`, "i"));
  if (ini < 0) throw new Error(`formulário ${formId} não encontrado (sessão caiu?)`);
  const trecho = html.slice(ini, html.indexOf("</form>", ini));
  const params = new URLSearchParams();
  const botoes = [];
  for (const tag of trecho.match(/<input[^>]*>/gi) || []) {
    const tipo = (attr(tag, "type") || "text").toLowerCase();
    const nome = attr(tag, "name");
    if (!nome) continue;
    if (tipo === "submit") botoes.push({ nome, valor: attr(tag, "value") || "" });
    else if (tipo === "hidden" || tipo === "text" || tipo === "password") params.set(nome, attr(tag, "value") || "");
  }
  for (const tag of trecho.match(/<select[^>]*>/gi) || []) if (attr(tag, "name")) params.set(attr(tag, "name"), "");
  return { params, botoes };
}

/** Linhas (células em texto) da tabela cujo cabeçalho contém `cab`, + o id do botão de cada linha. */
function tabela(html, cab) {
  for (const t of html.match(/<table[\s\S]*?<\/table>/gi) || []) {
    if (!new RegExp(cab, "i").test(texto((t.match(/<thead[\s\S]*?<\/thead>/i) || [t])[0]))) continue;
    const corpo = (t.match(/<tbody[\s\S]*?<\/tbody>/i) || [t])[0];
    return (corpo.match(/<tr[\s\S]*?<\/tr>/gi) || [])
      .map((tr) => ({
        cel: (tr.match(/<td[^>]*>[\s\S]*?<\/td>/gi) || []).map(texto),
        botao: attr((tr.match(/<button[^>]*>/i) || [""])[0], "id"),
      }))
      .filter((l) => l.cel.length > 2 && !/nenhum registro/i.test(l.cel.join(" ")));
  }
  return [];
}

const num = (s) => String(s || "").replace(/R\$\s*/i, "").trim(); // "R$ 1688,63" -> "1688,63"
const dd = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
const chaveData = (s) => String(s).split("/").reverse().join("");

async function entrar(codigo, senha) {
  const req = sessao();
  let html = await (await req("/corretor/login.faces")).text();
  const login = campos(html, "login_form");
  login.params.set("login_form:username", codigo);
  login.params.set("login_form:password", senha);
  if (login.botoes[0]) login.params.set(login.botoes[0].nome, login.botoes[0].valor);
  html = await (await req("/corretor/login.faces", { method: "POST", body: login.params, headers: FORM })).text();
  if (/login_form:password/.test(html)) throw new Error("login recusado (confira a senha da praça)");
  return req;
}

async function pesquisar(req, ini, fim) {
  const g = await (await req(U)).text();
  const f = campos(g, "formulario");
  f.params.set("formulario:dataInicio", ini);
  f.params.set("formulario:dataFim", fim);
  f.params.set("formulario:status", "");
  const b = f.botoes.find((x) => /Pesquisar/i.test(x.valor));
  f.params.set(b.nome, b.valor);
  const h = await (await req(U, { method: "POST", body: f.params, headers: FORM })).text();
  if (!/formulario:dataInicio/.test(h)) throw new Error("portal deu erro na pesquisa");
  return h;
}

async function detalhe(req, hp, botao) {
  const f = campos(hp, "formulario");
  f.params.set("formulario:status", "");
  f.params.set(botao, "");
  const r = await req(U, { method: "POST", body: f.params, headers: FORM });
  const h = await r.text();
  if (!/detalhe_adiantamento/.test(r.urlFinal) && !/Detalhe do adiantamento/i.test(h)) return null;
  const total = Number((texto(h).match(/Total de adiantamentos:\s*(\d+)/i) || [])[1] || 0);
  return { linhas: tabela(h, "Cod\\.? Vendedor"), total };
}

async function coletarPraca(codigo, senha, ini, fim) {
  const req = await entrar(codigo, senha);
  let hp = await pesquisar(req, ini, fim);
  const docs = tabela(hp, "N.mero documento");
  if (/ui-paginator/i.test(hp)) console.log(`  (${codigo}: a tabela tem paginação — conferir se veio tudo)`);
  const praca = NOMES[codigo] || codigo;
  const esquerda = [];
  const direita = [];
  for (const d of docs) {
    const [doc, , recebido, avulso, adiantado, data] = d.cel;
    esquerda.push([doc, "CLIENTE", num(recebido), num(avulso), num(adiantado), data, praca]);
    let det = d.botao ? await detalhe(req, hp, d.botao) : null;
    if (!det) {
      // a página da pesquisa "venceu": pesquisa de novo e tenta outra vez
      hp = await pesquisar(req, ini, fim);
      const de = tabela(hp, "N.mero documento").find((x) => x.cel[0] === doc);
      det = de?.botao ? await detalhe(req, hp, de.botao) : null;
    }
    if (!det) throw new Error(`não abriu o detalhe do documento ${doc}`);
    if (det.total && det.total !== det.linhas.length) console.log(`  (${codigo} doc ${doc}: detalhe diz ${det.total}, vieram ${det.linhas.length})`);
    for (const l of det.linhas) {
      const [cod, vend, , valor, dataSol, contrato, titular, repique] = l.cel;
      direita.push([doc, praca, cod, vend, "PROGRAMADO", num(valor), dataSol, contrato, titular, repique]);
    }
  }
  return { esquerda, direita };
}

// ---------- principal ----------
const pracas = String(process.env.HAPVIDA_PRACAS || "")
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
  .map((l) => { const [codigo = "", senha = ""] = l.split(";").map((x) => x.trim()); return { codigo: codigo.toUpperCase(), senha }; })
  .filter((p) => p.codigo && p.senha && NOMES[p.codigo])
  .filter((p) => !process.env.SONDAR_PRACA || p.codigo === process.env.SONDAR_PRACA.toUpperCase())
  .sort((a, b) => ORDEM.indexOf(a.codigo) - ORDEM.indexOf(b.codigo));
if (!pracas.length) {
  console.error("Nenhuma praça para coletar.");
  process.exit(1);
}

const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const ini = (process.env.ADIANT_INICIO || "").trim() || dd(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 1));
const fim = (process.env.ADIANT_FIM || "").trim() || dd(hoje);
console.log(`Adiantamentos de ${ini} a ${fim} em ${pracas.length} praças`);

const resultado = { inicio: ini, fim, pracas: [], esquerda: [], direita: [] };
for (const p of pracas) {
  const t0 = Date.now();
  let erro = "";
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const r = await coletarPraca(p.codigo, p.senha, ini, fim);
      resultado.esquerda.push(...r.esquerda);
      resultado.direita.push(...r.direita);
      resultado.pracas.push({ codigo: p.codigo, ok: true, documentos: r.esquerda.length, linhas: r.direita.length });
      console.log(`✔ ${p.codigo} ${NOMES[p.codigo]}: ${r.esquerda.length} documentos, ${r.direita.length} linhas de detalhe (${Math.round((Date.now() - t0) / 1000)}s)`);
      erro = "";
      break;
    } catch (e) {
      erro = String(e?.message || e);
      console.log(`… ${p.codigo} tentativa ${tentativa}: ${erro}`);
      if (/login recusado/.test(erro)) break;
      if (tentativa < 3) await new Promise((ok) => setTimeout(ok, 10_000 * tentativa));
    }
  }
  if (erro) {
    resultado.pracas.push({ codigo: p.codigo, ok: false, erro });
    console.log(`✘ ${p.codigo} ${NOMES[p.codigo]}: ${erro}`);
  }
}

// em ordem de data e, no mesmo dia, na ordem da lista de praças
resultado.esquerda.sort((a, b) => chaveData(a[5]).localeCompare(chaveData(b[5])) || posPraca(a[6]) - posPraca(b[6]));
resultado.direita.sort((a, b) => chaveData(a[6]).localeCompare(chaveData(b[6])) || posPraca(a[1]) - posPraca(b[1]));

if (resultado.pracas.every((p) => !p.ok)) {
  console.log("Nenhuma praça respondeu — nada enviado.");
  process.exit(1);
}
const url = (process.env.PAINEL_URL || "https://amels.app") + "/api/hapvida/adiantamentos";
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
  body: JSON.stringify(resultado),
});
console.log(`Envio ao painel: ${res.status} ${await res.text()}`);
if (!res.ok) process.exit(1);
