// Robô das planilhas COBRANÇAS PIM SÃO PAULO (aba PIM; praças 0241 e 194A) e COBRANÇAS PIM (Fortaleza, aba PIM 2024;
// praças 156, 735, 9050 e 9876): roda logo depois do robô de cobranças. Em cada praça baixa o "Relatório de Vencimento Empresa" (canal PIM, todos os tipos, plano de saúde)
// do mês de VENCIMENTO anterior (em dezembro, os vencimentos de novembro) e manda para o painel, por empresa:
//   parcela = meses entre o cadastro e o vencimento + 1 (vencimento de novembro: cadastro de outubro = 2ª, setembro = 3ª … junho = 6ª)
//   a empresa pode ter 2 boletos no mês (mensalidade e coparticipação): vale o de MAIOR valor (a mensalidade).
// O painel cruza com a aba PIM pela razão social (e a data da venda mais próxima) e marca PG onde a mensalidade
// está LIQUIDADA. As que estão #N/A (vendas de outras filiais, que não saem no relatório) o painel cruza com a
// planilha da NDI. Só LÊ o portal.
//   PROBE=1   -> só mostra contagens (não envia nada)     SIMULAR=1 -> o painel mostra o que faria, sem gravar
//   VENC_MES=aaaa-mm -> outro mês de vencimento
const BASE = "https://www.hapvida.com.br/pls/webhap/";
const PKG = "WebNewControleRelatorio";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(url, params, timeout = 600_000) {
  const res = await fetch(url, {
    method: "POST",
    body: new URLSearchParams(params),
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA },
    redirect: "follow",
    signal: AbortSignal.timeout(timeout),
  });
  const html = new TextDecoder("latin1").decode(await res.arrayBuffer());
  return { url: res.url, html, tipo: res.headers.get("content-type") || "" };
}

const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const mesMais = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const dd = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
const iso = (s) => {
  const m = String(s || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
  return m ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2]}-${m[1]}` : "";
};
const difMes = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
const valor = (s) => Number(String(s || "0").replace(/\./g, "").replace(",", ".")) || 0;

async function login(codigo, senha) {
  const { url, html } = await post(BASE + `${PKG}.loginValidacao`, { pArea: codigo, pLogin: "", pSenha: senha }, 60_000);
  const fonte = url + " " + html;
  const p = (k) => (fonte.match(new RegExp(`${k}=(\\d+)`)) || [])[1];
  const sess = { pPessoa: p("pPessoa"), pNoCache: p("pNoCache"), pIdSessao: p("pIdSessao") };
  if (!sess.pPessoa || !sess.pIdSessao) throw new Error("login recusado (confira a senha do Controle de Relatórios)");
  return sess;
}

/** Campos escondidos do formulário e para onde ele manda. */
async function formulario(sess, proc) {
  const { html } = await post(BASE + `${PKG}.${proc}`, { ...sess }, 120_000);
  const acao = (html.match(/<form[^>]*action=["']?([^"' >]+)/i) || [])[1] || "";
  const campos = {};
  for (const m of html.matchAll(/<input[^>]*>/gi)) {
    const nome = (m[0].match(/name=["']?([^"' >]+)/i) || [])[1];
    if (!nome || !/type=["']?hidden/i.test(m[0])) continue;
    campos[nome] = (m[0].match(/value=["']?([^"'>]*)/i) || [])[1] || "";
  }
  if (!acao || !("pArea" in campos)) throw new Error(`${proc}: formulário não abriu (sessão expirou?)`);
  return { acao: acao.split("?")[0].replace(/^.*\//, ""), campos: { ...campos, ...sess } };
}

/** CSV do Relatório de Vencimento Empresa (PIM) com vencimentos de 01 ao último dia do mês. */
async function csvDoMes(form, mes) {
  const ini = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, 1);
  const fim = new Date(ini.getFullYear(), ini.getMonth() + 1, 0);
  const { html, tipo } = await post(BASE + form.acao, { ...form.campos, pcanal: "1", pTipoEmp: "%", pTipoVend: "P", pdataInicio: dd(ini), pdatafim: dd(fim) });
  if (/<html/i.test(html.slice(0, 500)) && !/csv/i.test(tipo)) throw new Error(`relatório ${mes} não veio em CSV (sessão expirou?)`);
  const linhas = html.split(/\r?\n/).filter((l) => l.trim());
  if (!linhas.length) return [];
  const cab = linhas[0].split(";").map((c) => c.replace(/"/g, "").trim().toUpperCase());
  const rows = linhas.slice(1).map((l) => {
    const c = l.split(";").map((x) => x.replace(/"/g, "").trim());
    return Object.fromEntries(cab.map((h, i) => [h, c[i] ?? ""]));
  });
  for (const r of rows) {
    const v = iso(r["DT_VENCIMENTO"]);
    if (v && v.slice(0, 7) !== mes) throw new Error(`${mes}: veio vencimento de outro mês`);
  }
  return rows;
}

// ---------- principal ----------
// Duas planilhas: COBRANÇAS PIM SÃO PAULO (0241 e 194A; as #N/A também pela NDI) e COBRANÇAS PIM (Fortaleza: 156, 735,
// 9050 e 9876; aba PIM 2024). PLANILHA=sp ou PLANILHA=fortaleza roda só uma.
const PLANILHAS = [
  { destino: "sp", nome: "COBRANÇAS PIM SP", pracas: ["0241", "194A"] },
  { destino: "fortaleza", nome: "COBRANÇAS PIM", pracas: ["156", "735", "9050", "9876"] },
].filter((pl) => !process.env.PLANILHA || pl.destino === process.env.PLANILHA);
const todas = String(process.env.HAPVIDA_PRACAS || "")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => {
    const [codigo = "", senha = "", senhaRel = ""] = l.split(";").map((x) => x.trim());
    return { codigo: codigo.toUpperCase(), senha: senhaRel || senha };
  })
  .filter((p) => p.senha);
const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const meses = [/^\d{4}-\d{2}$/.test(process.env.VENC_MES || "") ? process.env.VENC_MES : ym(mesMais(hoje, -1))];
// CÓDIGO DA EMPRESA (coluna "Login"): com CODIGOS=1 puxa também os vencimentos dos últimos 8 meses só para achar o código
// de cada empresa (o relatório não traz proposta nem CNPJ). SO_CODIGOS=1 faz só isso (sem marcar PG): é o que roda
// 1x por dia de manhã cedo, no workflow hapvida-cancelados (horário livre da fila).
const soCodigos = !!process.env.SO_CODIGOS;
const comCodigos = soCodigos || !!process.env.CODIGOS;
if (soCodigos) meses.length = 0;
const mesesCod = comCodigos ? Array.from({ length: 8 }, (_, k) => ym(mesMais(hoje, k - 7))) : [];
const baixar = [...new Set([...meses, ...mesesCod])].sort();
let falhou = false;

for (const pl of PLANILHAS) {
  const pracas = todas.filter((p) => pl.pracas.includes(p.codigo));
  if (!pracas.length) { console.error(`${pl.nome}: HAPVIDA_PRACAS sem as praças ${pl.pracas.join("/")}.`); falhou = true; continue; }
  console.log(`${pl.nome}: ${soCodigos ? "só códigos" : `vencimentos de ${meses[0]}`}${comCodigos ? ` · códigos das empresas: ${baixar[0]} a ${baixar.at(-1)}` : ""} nas praças ${pracas.map((p) => p.codigo).join(", ")}`);
  const codigos = new Map(); // praça|código -> [praça, código, nome, cadastro]
  const boletos = new Map(); // empresa|mês de vencimento -> boleto de maior valor
  let falhouPl = false;
  for (const p of pracas) {
    let ok = false;
    for (let tentativa = 1; tentativa <= 3 && !ok; tentativa++) {
      try {
        const sess = await login(p.codigo, p.senha);
        const form = await formulario(sess, "AdmRelVencEmpresa");
        const conta = [];
        for (const mes of baixar) {
          await espera(1_000);
          let rows = await csvDoMes(form, mes);
          if (!rows.length) { await espera(5_000); rows = await csvDoMes(form, mes); } // às vezes volta vazio na 1ª
          for (const r of rows) {
            const cod = String(r["CODIGO"] || "").toUpperCase();
            const cad = iso(r["DT.CADASTRO"]);
            if (!cod || !cad) continue;
            codigos.set(`${p.codigo}|${cod}`, [p.codigo, cod, r["NOME"] || "", cad]);
            if (!meses.includes(mes)) continue;
            const k = `${p.codigo}|${cod}|${mes}`;
            const v = valor(r["VL_OBRIGACAO"]);
            const ant = boletos.get(k);
            if (!ant || v > ant.v) boletos.set(k, { praca: p.codigo, cod, nome: r["NOME"] || "", cad, mes, v, st: String(r["DS_STATUS"] || "").toUpperCase(), dtSt: iso(r["DT_STATUS"]) });
          }
          conta.push(`${mes}: ${rows.length}`);
        }
        console.log(`✔ ${p.codigo}: ${conta.join(" · ")} linhas`);
        ok = true;
      } catch (e) {
        console.log(`  ${p.codigo} tentativa ${tentativa}: ${String(e?.message || e)}`);
        if (tentativa < 3) await espera(20_000 * tentativa);
      }
    }
    if (!ok) falhouPl = true;
  }
  if (falhouPl) falhou = true;

  // [praça, código, nome, cadastro, mês venc, parcela, liquidado, data pagamento]
  const empresas = [];
  const porSt = {};
  for (const b of boletos.values()) {
    const parc = difMes(b.cad, b.mes) + 1;
    if (parc < 2 || parc > 6) continue;
    const pago = b.st.startsWith("LIQUIDADO") && b.st !== "LIQUIDADO PARCIAL";
    const k = `${parc}ª ${pago ? "liquidada" : "não paga"}`;
    porSt[k] = (porSt[k] || 0) + 1;
    empresas.push([b.praca, b.cod, b.nome, b.cad, b.mes, parc, pago, pago ? b.dtSt : ""]);
  }
  if (!soCodigos) console.log("Mensalidades por parcela: " + Object.entries(porSt).sort().map(([k, v]) => `${k} ${v}`).join(" · "));
  if (process.env.PROBE) continue;
  if (!empresas.length && !codigos.size) { console.log(`${pl.nome}: nada para enviar`); continue; }

  const URL_PAINEL = (process.env.PAINEL_URL || "https://amels.app").replace(/\/$/, "") + "/api/hapvida/cobrancas-pim";
  const res = await fetch(URL_PAINEL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
    body: JSON.stringify({ destino: pl.destino, empresas, meses, codigos: [...codigos.values()], simular: !!process.env.SIMULAR }),
    signal: AbortSignal.timeout(120_000),
  });
  const resp = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`${pl.nome}: painel respondeu ${res.status}: ${resp?.erro || ""}`);
    falhou = true;
    continue;
  }
  console.log(`${process.env.SIMULAR ? "SIMULAÇÃO — " : ""}${pl.nome}: ${JSON.stringify(resp)}`);
}
if (falhou) process.exit(1);
