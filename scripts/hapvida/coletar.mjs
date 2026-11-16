// Robô que entra no Portal do Corretor da Hapvida (uma vez por praça), exporta os orçamentos
// do mês passado até hoje e manda tudo para o painel (que grava na planilha "Acessos Painel").
// Roda no GitHub Actions (.github/workflows/hapvida.yml). Só LÊ o portal, não altera nada lá.
//
// Variáveis (segredos do GitHub):
//   HAPVIDA_PRACAS  -> uma praça por linha:  codigo;senha_portal[;senha_relatorios]   (ex.: 0241;minhasenha)
//   PAINEL_TOKEN    -> mesmo valor da variável HAPVIDA_TOKEN na Vercel
//   PAINEL_URL      -> opcional (padrão https://amels.app)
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

// ---------- uma praça ----------
const dd = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;

async function coletarPraca(codigo, senha, inicio, fim) {
  const req = sessao();
  // login
  let html = await (await req("/corretor/login.faces")).text();
  const login = campos(html, "login_form");
  login.params.set("login_form:username", codigo);
  login.params.set("login_form:password", senha);
  const bt = login.botoes[0];
  if (bt) login.params.set(bt.nome, bt.valor);
  let res = await req("/corretor/login.faces", {
    method: "POST",
    body: login.params,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  html = await res.text();
  if (/login_form:password/.test(html)) throw new Error("login recusado (confira a senha da praça)");

  // pesquisa de orçamentos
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
  res = await req(U, { method: "POST", body: preencher(campos(html, "formulario_busca"), /Pesquisar/), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  html = await res.text();
  const total = Number((html.match(/de (\d+) registro/) || [])[1] || 0);
  if (!total) return { total: 0, linhas: [] };

  // exportar (vem um .xls com todos os registros)
  res = await req(U, { method: "POST", body: preencher(campos(html, "formulario_busca"), /Exportar/), headers: { "Content-Type": "application/x-www-form-urlencoded" } });
  if (!/excel|spreadsheet|octet/i.test(res.headers.get("content-type") || "")) throw new Error("exportação não veio em Excel");
  const wb = XLSX.read(new Uint8Array(await res.arrayBuffer()), { type: "array" });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: "" });
  const iCab = rows.findIndex((r) => String(r[0]).trim().toUpperCase().startsWith("ORÇAMENTOS") && String(r[2]).includes("COD"));
  const cab = rows[iCab].map((c) => String(c).trim().toUpperCase());
  const col = (nome) => cab.findIndex((c) => c.startsWith(nome));
  const ix = {
    orc: col("ORÇAMENTOS"), sms: col("SENHA"), cod: col("COD VEND"), vend: col("VENDEDOR"), cpf: col("CPF"), benef: col("BENEFICI"),
    tit: col("TITULAR"), st: col("STATUS"), envio: col("DATA ENVIO"), plano: col("PLANO"), valor: col("VALOR"),
    origem: col("ORIGEM"), dep: col("DEPENDENTES"), vidas: col("QUANT"),
    fone: cab.findIndex((c) => /TELEFONE|CELULAR|FONE|CONTATO/.test(c)),
  };
  if (ix.fone < 0) console.log(`  (${codigo}: coluna de telefone não encontrada; colunas: ${cab.filter(Boolean).join(" | ")})`);
  const linhas = [];
  for (const r of rows.slice(iCab + 1)) {
    // orçamento ainda em digitação não tem número: usa a senha SMS para identificar
    const sms = ix.sms >= 0 ? String(r[ix.sms] || "").trim() : "";
    const orc = String(r[ix.orc] || "").replace(/\D/g, "") || (sms ? `SMS ${sms}` : "");
    if (!orc) continue;
    const stData = String(r[ix.st] || "").trim();
    const m = stData.match(/^(.*?)\s*(\d{2}\/\d{2}\/\d{4})?$/);
    const g = (k) => (ix[k] >= 0 ? String(r[ix[k]] ?? "").trim() : "");
    linhas.push([
      codigo, NOMES[codigo] || codigo, orc, g("cod"), g("vend"), g("cpf"), g("benef"), g("tit"),
      (m?.[1] || stData).trim(), m?.[2] || "", g("envio"), g("plano"), g("valor"), g("origem"), g("dep"), g("vidas"),
      "", // supervisor (o painel preenche)
      g("fone"),
    ]);
  }
  if (linhas.length < total) console.log(`  (${codigo}: ${total - linhas.length} linha(s) sem número de orçamento nem senha SMS)`);
  return { total, linhas };
}

// ---------- principal ----------
const pracas = String(process.env.HAPVIDA_PRACAS || "")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => {
    // codigo;senha do Portal do Corretor[;senha do Controle de Relatórios, se for diferente]
    const [codigo = "", senha = "", senhaRel = ""] = l.split(";").map((x) => x.trim());
    return { codigo: codigo.toUpperCase(), senha, senhaRel: senhaRel || senha };
  })
  .filter((p) => p.codigo && p.senha);
if (!pracas.length) {
  console.error("HAPVIDA_PRACAS vazio: cadastre as praças nos segredos do GitHub.");
  process.exit(1);
}

const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const inicio = dd(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1));
const fim = dd(hoje);
console.log(`Coletando orçamentos de ${inicio} a ${fim} em ${pracas.length} praças`);

const resultado = { coletadoEm: new Date().toISOString(), inicio, fim, pracas: [], linhas: [] };
// uma praça por vez (o portal mistura as sessões se forem em paralelo)
const fila = [...pracas];
await Promise.all(
  Array.from({ length: 1 }, async () => {
    while (fila.length) {
      const p = fila.shift();
      const t0 = Date.now();
      let ultimoErro = "";
      for (let tentativa = 1; tentativa <= 3; tentativa++) {
        try {
          const r = await coletarPraca(p.codigo, p.senha, inicio, fim);
          // o portal às vezes responde 0 por engano: confirma com nova sessão antes de aceitar
          if (!r.total && tentativa < 3) {
            await new Promise((ok) => setTimeout(ok, 4000));
            continue;
          }
          resultado.linhas.push(...r.linhas);
          resultado.pracas.push({ codigo: p.codigo, nome: NOMES[p.codigo] || p.codigo, ok: true, total: r.total, lidas: r.linhas.length });
          console.log(`✔ ${p.codigo} ${NOMES[p.codigo] || ""}: ${r.linhas.length} de ${r.total} orçamentos (${Math.round((Date.now() - t0) / 1000)}s)`);
          ultimoErro = "";
          break;
        } catch (e) {
          ultimoErro = String(e?.message || e);
          if (/login recusado/.test(ultimoErro)) break; // não insiste com senha errada
          if (tentativa < 3) await new Promise((ok) => setTimeout(ok, 10000)); // portal instável: espera e tenta de novo
        }
      }
      if (ultimoErro) {
        resultado.pracas.push({ codigo: p.codigo, nome: NOMES[p.codigo] || p.codigo, ok: false, erro: ultimoErro });
        console.log(`✘ ${p.codigo} ${NOMES[p.codigo] || ""}: ${ultimoErro}`);
      }
    }
  }),
);

// portal fora do ar (nenhuma praça respondeu): não manda nada, o painel continua com a última coleta boa
if (resultado.pracas.every((p) => !p.ok)) {
  console.log("Nenhuma praça respondeu — portal provavelmente fora do ar. Nada enviado ao painel.");
  process.exit(1);
}

const url = (process.env.PAINEL_URL || "https://amels.app") + "/api/hapvida/orcamentos";
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
  body: JSON.stringify(resultado),
});
console.log(`Envio ao painel: ${res.status} ${await res.text()}`);
if (!res.ok) process.exit(1);
if (resultado.pracas.every((p) => !p.ok)) process.exit(1);
