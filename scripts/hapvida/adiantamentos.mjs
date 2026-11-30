// Robô de adiantamentos (Portal do Corretor > Relatório > Adiantamentos).
// Etapa 1: SONDAGEM — entra numa praça, acha a tela de adiantamentos e mostra no log como ela é
// (campos do formulário, botões, cabeçalho da tabela e o "Visualizar"). Só LÊ o portal, não grava nada.
//
// Variáveis: HAPVIDA_PRACAS (segredo), SONDAR_PRACA (opcional, padrão 194A),
//            ADIANT_INICIO / ADIANT_FIM (dd/mm/aaaa, opcional)

const BASE = "https://www.hapvida.com.br";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";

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
const texto = (h) => h.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const semSessao = (s) => s.replace(/(jsessionid|ViewState)[=:][^&"'\s;]*/gi, "$1=X");

function campos(html, formId) {
  const ini = html.search(new RegExp(`<form[^>]*id="${formId.replace(/:/g, "\\:")}"`, "i"));
  if (ini < 0) throw new Error(`formulário ${formId} não encontrado`);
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

function descreverForms(html, rotulo) {
  for (const f of html.match(/<form[\s\S]*?<\/form>/gi) || []) {
    const id = attr(f.match(/<form[^>]*>/i)[0], "id");
    const acao = attr(f.match(/<form[^>]*>/i)[0], "action");
    const inputs = (f.match(/<input[^>]*>/gi) || []).map((t) => `${attr(t, "type") || "text"}:${attr(t, "name")}${attr(t, "type") === "submit" ? `="${attr(t, "value")}"` : ""}`).filter((x) => !/ViewState/i.test(x));
    const selects = [...f.matchAll(/<select[^>]*name="([^"]+)"[^>]*>([\s\S]*?)<\/select>/gi)].map((m) => `${m[1]}[${[...m[2].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)/gi)].map((o) => o[1] + ":" + o[2].trim()).slice(0, 15).join(" | ")}]`);
    const links = [...f.matchAll(/<a[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => `${m[1]}=${texto(m[2]).slice(0, 30)}`).slice(0, 12);
    console.log(`SONDA ${rotulo} form id=${id} action=${semSessao(acao || "")}\n   inputs: ${inputs.join(", ")}\n   selects: ${selects.join(" ; ")}\n   links: ${links.join(" ; ")}`);
  }
}
function descreverTabelas(html, rotulo) {
  for (const t of (html.match(/<table[\s\S]*?<\/table>/gi) || []).slice(0, 8)) {
    const linhas = (t.match(/<tr[\s\S]*?<\/tr>/gi) || []).map((tr) => (tr.match(/<t[dh][^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map((c) => texto(c).slice(0, 40)).join(" ¦ "));
    if (linhas.length > 1) console.log(`SONDA ${rotulo} tabela (${linhas.length} linhas):\n   ` + linhas.slice(0, 6).join("\n   "));
  }
  // onclick / links de visualizar
  const vis = [...html.matchAll(/<(a|input|button)[^>]*(Visualizar|visualizar|lupa|detalhe)[^>]*>/g)].map((m) => semSessao(m[0]).slice(0, 300)).slice(0, 3);
  if (vis.length) console.log(`SONDA ${rotulo} visualizar:\n   ` + vis.join("\n   "));
}

const pracas = String(process.env.HAPVIDA_PRACAS || "")
  .split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"))
  .map((l) => { const [codigo = "", senha = ""] = l.split(";").map((x) => x.trim()); return { codigo: codigo.toUpperCase(), senha }; })
  .filter((p) => p.codigo && p.senha);
const p = pracas.find((x) => x.codigo === (process.env.SONDAR_PRACA || "194A")) || pracas[0];
const req = sessao();

let html = await (await req("/corretor/login.faces")).text();
const login = campos(html, "login_form");
login.params.set("login_form:username", p.codigo);
login.params.set("login_form:password", p.senha);
if (login.botoes[0]) login.params.set(login.botoes[0].nome, login.botoes[0].valor);
let res = await req("/corretor/login.faces", { method: "POST", body: login.params, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
html = await res.text();
if (/login_form:password/.test(html)) throw new Error("login recusado");
console.log(`SONDA logado em ${p.codigo}; página: ${semSessao(res.urlFinal)}`);

// menu: todos os links .faces e os que falam de relatório/adiantamento
const links = new Map();
for (const m of html.matchAll(/<a[^>]*href="([^"#]+)"[^>]*>([\s\S]*?)<\/a>/gi)) links.set(m[1], texto(m[2]).slice(0, 50));
for (const m of html.matchAll(/["'](\/corretor\/[^"'\s]+\.faces[^"'\s]*)["']/g)) if (!links.has(m[1])) links.set(m[1], "");
console.log("SONDA links do menu:\n   " + [...links].map(([h, t]) => `${semSessao(h)} => ${t}`).join("\n   "));

const alvos = [...links.keys()].filter((h) => /adiant/i.test(h + links.get(h)));
const extras = ["/corretor/pages/relatorio/adiantamento.faces", "/corretor/pages/relatorio/adiantamentos.faces", "/corretor/pages/relatorios/adiantamento.faces"];
for (const u of [...alvos, ...extras]) {
  try {
    const r = await req(u.startsWith("/") || u.startsWith("http") ? u : "/corretor/" + u);
    const h = await r.text();
    console.log(`SONDA GET ${semSessao(u)} -> ${r.status} ${semSessao(r.urlFinal)} | ${texto(h).slice(0, 200)}`);
    if (r.status === 200 && /adiant/i.test(h)) {
      descreverForms(h, "adiant");
      descreverTabelas(h, "adiant");
      // tenta pesquisar com o período pedido
      const ini = process.env.ADIANT_INICIO || "26/11/2026";
      const fim = process.env.ADIANT_FIM || "29/11/2026";
      const fid = (h.match(/<form[^>]*id="([^"]+)"/i) || [])[1];
      if (fid && fid !== "login_form") {
        const f = campos(h, fid);
        for (const k of f.params.keys()) {
          if (/inicio|inicial|de$|dataIni/i.test(k)) f.params.set(k, ini);
          if (/fim|final|ate$|dataFim/i.test(k)) f.params.set(k, fim);
        }
        const b = f.botoes.find((x) => /pesquis|buscar|consult|filtrar/i.test(x.valor)) || f.botoes[0];
        if (b) f.params.set(b.nome, b.valor);
        console.log(`SONDA pesquisa com: ${[...f.params.keys()].filter((k) => !/ViewState/i.test(k)).map((k) => k + "=" + f.params.get(k)).join("&")}`.replace(/[&=?]/g, " "));
        const r2 = await req(r.urlFinal, { method: "POST", body: f.params, headers: { "Content-Type": "application/x-www-form-urlencoded" } });
        const h2 = await r2.text();
        console.log(`SONDA resultado: ${texto(h2).slice(0, 400)}`);
        descreverForms(h2, "resultado");
        descreverTabelas(h2, "resultado");
      }
      break;
    }
  } catch (e) {
    console.log(`SONDA GET ${u}: erro ${e?.message || e}`);
  }
}
