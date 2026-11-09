// Robô de ESTORNOS do Portal de Comissão da Hapvida (webhap.hapvida.com.br, pk_controle_comissao).
// Para cada código: entra, lista os lotes de cada mês de referência (de ESTORNOS_DESDE até o mês atual)
// e baixa o "Relatorio Analítico de Lançamento Estorno" de cada lote que tiver. Só LÊ, não altera nada.
// Segredo HAPVIDA_COMISSAO: uma linha por código, "CODIGO;SENHA" ou "CODIGO<TAB>EMPRESA<TAB>SENHA" (creds.tsv).

const BASE = "https://webhap.hapvida.com.br/pls/webhap/";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- HTTP com cookies (o portal usa cookie + pIdSessao) ----------
class Sessao {
  constructor() {
    this.cookies = new Map();
    this.id = "";
  }
  async req(url, body) {
    let atual = url.startsWith("http") ? url : BASE + url;
    let metodo = body ? "POST" : "GET";
    for (let salto = 0; salto < 6; salto++) {
      const res = await fetch(atual, {
        method: metodo,
        body: metodo === "POST" ? new URLSearchParams(body) : undefined,
        headers: {
          "User-Agent": UA,
          ...(metodo === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
          ...(this.cookies.size ? { Cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
        },
        redirect: "manual",
        signal: AbortSignal.timeout(180_000),
      });
      for (const c of res.headers.getSetCookie?.() || []) {
        const [kv] = c.split(";");
        const i = kv.indexOf("=");
        if (i > 0) this.cookies.set(kv.slice(0, i).trim(), kv.slice(i + 1).trim());
      }
      const loc = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && loc) {
        atual = new URL(loc, atual).toString();
        metodo = "GET";
        continue;
      }
      const buf = await res.arrayBuffer();
      return { url: atual, texto: new TextDecoder("latin1").decode(buf) };
    }
    throw new Error("redirecionamentos demais");
  }
  async login(codigo, senha) {
    const { url, texto } = await this.req("pk_controle_comissao.loginValidacao", { pCnpj: codigo, pSenha: senha, pTokenCaptcha: "" });
    const m = url.match(/pIdSessao=(\d+)/) || texto.match(/name="pidsessao" value="(\d+)"/i) || texto.match(/pIdSessao=(\d+)/);
    if (!m) throw new Error("login recusado (confira a senha do Portal de Comissão)");
    this.id = m[1];
  }
  async lotes(ref) {
    const { texto } = await this.req(`pk_portal_menu_relatorio.listarRelatorio_dyn?pIdSessao=${this.id}&pOpcao=R&pDtRef=${encodeURIComponent(ref)}`);
    const out = [];
    for (const p of texto.split("<b>Lote:").slice(1)) {
      const lote = (p.match(/&nbsp\s*(\d+)<\/b>/) || [])[1] || "";
      const tipo = ((p.match(/Tipo Comissao:&nbsp;([^<]+)<\/b>/) || [])[1] || "").trim();
      let estorno = "";
      for (const m of p.matchAll(/<td>\s*([^<]+?)\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/g)) {
        if (!/Estorno/i.test(m[1])) continue;
        const ex = m[2].match(/value="Excel"[^>]*onClick="report\(([^)]*)\)/i);
        if (ex) estorno = ex[1];
      }
      out.push({ lote, tipo, estorno });
    }
    return out;
  }
  async baixarEstorno(args) {
    const [, , nurel, , dtr, comiss, cdnota] = args.split(",").map((a) => a.trim().replace(/'/g, ""));
    const q = new URLSearchParams({ pNoCache: String(Date.now() % 1e6), pIdSessao: this.id, pNuReport: nurel, pCdAreaVenda: comiss, pDtRef: dtr, pCdNota: cdnota });
    const { texto } = await this.req(`pk_portal_r6169al2e.downloadCSVR6169al2e_dyn?${q}`);
    return texto;
  }
}

// CSV do portal: separado por ";" (sem aspas), 1ª linha = cabeçalho
function lerCsv(texto) {
  const linhas = texto.split(/\r?\n/).filter((l) => l.trim());
  if (!linhas.length) return [];
  const cab = linhas[0].split(";").map((c) => c.trim().toUpperCase());
  if (!cab.includes("CODIGO BENEFICIARIO")) return [];
  return linhas.slice(1).map((l) => {
    const v = l.split(";");
    return Object.fromEntries(cab.map((c, i) => [c, (v[i] || "").trim()]));
  });
}

// ---------- principal ----------
const codigos = String(process.env.HAPVIDA_COMISSAO || "")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => {
    const p = l.includes("\t") ? l.split("\t") : l.split(";");
    const [codigo = "", a = "", b = ""] = p.map((x) => x.trim());
    return { codigo: codigo.toUpperCase(), empresa: b ? a : "", senha: b || a };
  })
  .filter((c) => c.codigo && c.senha);
if (!codigos.length) {
  console.error("HAPVIDA_COMISSAO vazio.");
  process.exit(1);
}

// meses de referência: de ESTORNOS_DESDE (mm/aaaa) até o mês atual
const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const [dm, da] = String(process.env.ESTORNOS_DESDE || "10/2026").split("/").map(Number);
const refs = [];
for (let d = new Date(da, dm - 1, 1); d <= hoje; d.setMonth(d.getMonth() + 1)) refs.push(`${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`);
console.log(`Estornos das referências ${refs.join(", ")} em ${codigos.length} códigos`);

const resultado = { coletadoEm: new Date().toISOString(), refs, pracas: [], estornos: [] };
for (const c of codigos) {
  const t0 = Date.now();
  let erro = "";
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const s = new Sessao();
      await s.login(c.codigo, c.senha);
      const linhas = [];
      let lotesComEstorno = 0;
      for (const ref of refs) {
        for (const l of await s.lotes(ref)) {
          if (!l.estorno) continue;
          lotesComEstorno++;
          for (const e of lerCsv(await s.baixarEstorno(l.estorno))) {
            linhas.push([
              c.codigo, ref, l.lote || e["LOTE"], e["TIPO COMISSAO"] || l.tipo, e["CODIGO BENEFICIARIO"], e["BENEFICIARIO"],
              e["DT CADASTRAMENTO"], e["DT CANCELAMENTO"], e["VL MENSALIDADE"], e["VALOR DE COMISSAO"], e["% MULTA"], e["VALOR DO DESCONTO"],
              e["COMISSIONADO"] || c.empresa,
            ]);
          }
        }
      }
      resultado.estornos.push(...linhas);
      resultado.pracas.push({ codigo: c.codigo, ok: true, lotes: lotesComEstorno, estornos: linhas.length });
      console.log(`✔ ${c.codigo} ${c.empresa}: ${linhas.length} estornos em ${lotesComEstorno} lotes (${Math.round((Date.now() - t0) / 1000)}s)`);
      erro = "";
      break;
    } catch (e) {
      erro = String(e?.message || e);
      if (tentativa < 3) await espera(30_000 * tentativa);
    }
  }
  if (erro) {
    resultado.pracas.push({ codigo: c.codigo, ok: false, erro });
    console.log(`✘ ${c.codigo} ${c.empresa}: ${erro}`);
  }
}

const url = (process.env.PAINEL_URL || "https://painel-vendas-silk.vercel.app") + "/api/hapvida/estornos";
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
  body: JSON.stringify(resultado),
});
console.log(`Envio ao painel: ${res.status} ${await res.text()}`);
if (!res.ok || resultado.pracas.every((p) => !p.ok)) process.exit(1);
