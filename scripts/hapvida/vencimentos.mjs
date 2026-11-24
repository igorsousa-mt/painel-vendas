// Robô dos Relatórios de Vencimento da Hapvida (Controle de Relatórios / webhap), em todas as praças:
//   - Relatório de Vencimento Individual: uma linha por contrato e vencimento do mês, com vendedor, situação,
//     valor, status (LIQUIDADO, ENVIADO COBRANCA...) e data de pagamento.
//   - Relatório de Vencimento Empresa (canal PIM): uma linha por empresa e vencimento do mês.
// O mês pedido é o mês do VENCIMENTO. No empresarial a 1ª parcela não aparece (é paga na adesão): as vendas
// de novembro só aparecem a partir do relatório de dezembro (2ª parcela). Parcela = meses entre o cadastro e o vencimento + 1.
// Junta tudo por contrato (uma linha por contrato, com as parcelas) e manda para o painel, que grava na aba
// "Hapvida Vencimentos" da planilha Acessos Painel. Só LÊ o portal, não altera nada lá.
// Segredo HAPVIDA_PRACAS (codigo;senha_portal[;senha_relatorios]), o mesmo do robô de relatórios.
//   VENC_COMPLETO=1  -> desde VENC_DESDE (padrão 2025-01); senão, os últimos VENC_MESES meses (padrão 8) até o mês que vem.
//   SONDAR=1         -> só mostra no log o tamanho de cada relatório (2 meses), não grava.

const NOMES = {
  "194A": "RIBEIRAO PRETO", "1A58": "MINAS GERAIS", "1A5A": "NDI MINAS GERAIS", "47AA": "MANAUS", "49A8": "GOIANIA",
  "276": "AMELS NATAL", "2762": "AMELS BELEM", "2764": "AMELS PARAUAPEBAS", "2765": "AMELS SÃO LUIS", "2766": "AMELS TERESINA",
  "2767": "AMELS JOAO PESSOA", "2769": "AMELS MOSSORO", "2771": "AMELS CAMPINA GRANDE", "156": "AMELS MATRIZ", "9876": "VH AMELS",
  "735": "CONCEITO", "9050": "VH CONCEITO", "1061": "JUAZEIRO", "7452": "AMELS RECIFE", "9172": "PLENITUDE", "0241": "SP CAPITAL",
};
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

const semZero = (s) => String(s || "").toUpperCase().replace(/^0+/, "");
const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
const mesMais = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const dd = (d) => `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
/** dd/mm/aa(aa) -> yyyy-mm-dd */
const iso = (s) => {
  const m = String(s || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
  return m ? `${m[3].length === 2 ? "20" + m[3] : m[3]}-${m[2]}-${m[1]}` : "";
};
const difMes = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

async function login(codigo, senha) {
  const { url, html } = await post(BASE + `${PKG}.loginValidacao`, { pArea: codigo, pLogin: "", pSenha: senha }, 60_000);
  const fonte = url + " " + html;
  const p = (k) => (fonte.match(new RegExp(`${k}=(\\d+)`)) || [])[1];
  const sess = { pPessoa: p("pPessoa"), pNoCache: p("pNoCache"), pIdSessao: p("pIdSessao") };
  if (!sess.pPessoa || !sess.pIdSessao) throw new Error("login recusado (confira a senha do Controle de Relatórios)");
  return sess;
}

/** Campos escondidos do formulário (pArea, pCdFilial...) e para onde ele manda. */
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
  if (process.env.SONDAR) {
    const ocultos = Object.entries(campos).filter(([k]) => !/pPessoa|pNoCache|pIdSessao/i.test(k)).map(([k, v]) => `${k}=${v}`).join(", ");
    const selects = [...html.matchAll(/<select[^>]*name=["']?([^"' >]+)[^>]*>([\s\S]*?)<\/select>/gi)]
      .map((m) => m[1] + "[" + [...m[2].matchAll(/<option[^>]*value=["']?([^"' >]*)["']?[^>]*>([^<]*)/gi)].map((o) => o[1] + ":" + o[2].trim()).join(" | ") + "]");
    console.log(`[form ${sess.__codigo || ""} ${proc}] ${ocultos} ; ${selects.join(" ; ")}`);
  }
  return { acao: acao.split("?")[0].replace(/^.*\//, ""), campos: { ...campos, ...sess } };
}

/** Baixa o CSV do mês (vencimentos de 01 ao último dia) e devolve as linhas como objetos pelo cabeçalho. */
async function csvDoMes(form, extra, mes) {
  const ini = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, 1);
  const fim = new Date(ini.getFullYear(), ini.getMonth() + 1, 0);
  const { html, tipo } = await post(BASE + form.acao, { ...form.campos, ...extra, pdataInicio: dd(ini), pdatafim: dd(fim) });
  if (/<html/i.test(html.slice(0, 500)) && !/csv/i.test(tipo)) throw new Error(`relatório ${mes} não veio em CSV (sessão expirou?)`);
  const linhas = html.split(/\r?\n/).filter((l) => l.trim());
  if (!linhas.length) return [];
  const cab = linhas[0].split(";").map((c) => c.replace(/"/g, "").trim().toUpperCase());
  return linhas.slice(1).map((l) => {
    const c = l.split(";").map((x) => x.replace(/"/g, "").trim());
    return Object.fromEntries(cab.map((h, i) => [h, c[i] ?? ""]));
  });
}

const COD_ST = { LIQUIDADO: "L", "LIQUIDADO N/COB": "N", "ENVIADO COBRANCA": "E", "EM ABERTO/COBRANCA": "A", "EM ABERTO": "A", CANCELADO: "C", "LIQUIDADO PARCIAL": "P" };
const stCod = (s) => COD_ST[String(s || "").trim().toUpperCase()] || (s ? "X" : "");
const estranhos = new Map();
const PAGO = new Set(["L", "N", "P"]);
const POR_PRACA = Math.max(1, Number(process.env.VENC_POR_PRACA) || 1);
const PRACAS_JUNTAS = Math.max(1, Number(process.env.VENC_PRACAS_JUNTAS) || 5);

// ---------- uma praça ----------
async function coletarPraca(codigo, senha, meses, sondar) {
  // a sessão do portal expira no meio das praças grandes: quando um relatório falha, entra de novo e repete
  const entrar = async () => {
    const sess = await login(codigo, senha);
    Object.defineProperty(sess, "__codigo", { value: codigo, enumerable: false });
    return { fInd: await formulario(sess, "AdmRelVencIndividual"), fEmp: await formulario(sess, "AdmRelVencEmpresa") };
  };
  let atual = await entrar();
  const tarefas = [];
  for (const mes of meses) tarefas.push({ tipo: "IND", mes }, { tipo: "PIM", mes });
  const linhas = { IND: [], PIM: [] };
  const conta = [];
  const porTarefa = new Map();
  const uma = async ({ tipo, mes }, forms = atual) => {
    const t0 = Date.now();
    const rows =
      tipo === "IND"
        ? await csvDoMes(forms.fInd, { pTipoVend: "%" }, mes)
        : await csvDoMes(forms.fEmp, { pcanal: "1", pTipoEmp: "%", pTipoVend: "P" }, mes);
    // confere se veio o mês e a praça pedidos (vários relatórios saem ao mesmo tempo na mesma sessão)
    for (const r of rows) {
      const venc = iso(tipo === "IND" ? r["VENCIMENTO"] : r["DT_VENCIMENTO"]);
      if (venc && venc.slice(0, 7) !== mes) throw new Error(`${tipo} ${mes}: veio vencimento ${venc}`);
      if (tipo === "IND" && r["COD. CONSS"] && semZero(r["COD. CONSS"]) !== semZero(codigo)) throw new Error(`${tipo} ${mes}: veio a praça ${r["COD. CONSS"]}`);
    }
    porTarefa.set(tipo + mes, rows.map((r) => ({ ...r, __mes: mes })));
    conta.push(`${tipo} ${mes}: ${rows.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
    if (sondar && rows[0]) console.log(`[amostra ${codigo} ${tipo} ${mes}] ` + Object.keys(rows[0]).join(" | "));
  };
  // um relatório por vez na mesma sessão (pedidos simultâneos na mesma praça podem voltar vazios)
  const fila = [...tarefas];
  let falha = null;
  await Promise.all(
    Array.from({ length: POR_PRACA }, async () => {
      while (fila.length && !falha) {
        const t = fila.shift();
        await espera(1_000);
        for (let k = 1; ; k++) {
          try {
            await uma(t);
            break;
          } catch (e) {
            if (k >= 3) { falha = e; break; }
            await espera(15_000 * k);
            atual = await entrar().catch(() => atual);
          }
        }
      }
    }),
  );
  if (falha) throw falha;
  // mês que voltou vazio quando os outros meses têm linhas: pede de novo numa sessão nova (às vezes o portal devolve vazio)
  //   (até 3 rodadas, cada uma numa sessão nova e com uma pausa entre os pedidos)
  const vazio = (t) => !porTarefa.get(t.tipo + t.mes)?.length;
  let recuperados = 0;
  for (let rodada = 1; rodada <= 3; rodada++) {
    const vazios = tarefas.filter((t) => vazio(t) && tarefas.some((o) => o.tipo === t.tipo && !vazio(o)));
    if (!vazios.length) break;
    await espera(5_000 * rodada);
    const forms2 = await entrar();
    for (const t of vazios) {
      const antes = conta.length;
      await espera(2_000);
      await uma(t, forms2).catch(() => {});
      conta.splice(antes, 1);
      if (!vazio(t)) recuperados++;
    }
  }
  if (recuperados) console.log(`   ${codigo}: ${recuperados} meses vieram vazios na 1ª vez e vieram com linhas pedindo de novo`);
  for (const t of tarefas) linhas[t.tipo].push(...(porTarefa.get(t.tipo + t.mes) || []));
  if (sondar) console.log(`   ${codigo}: ${conta.sort().join(" · ")}`);
  return linhas;
}

/** Junta as linhas do mês num registro por contrato/empresa: dados do contrato + parcelas "n:status:pagamento". */
function juntar(codigo, linhas, inicio) {
  const out = [];
  const porChave = new Map();
  for (const tipo of ["IND", "PIM"]) {
    for (const r of linhas[tipo]) {
      const ind = tipo === "IND";
      const chave = String(ind ? r["CONTRATO"] : r["CODIGO"]).trim().toUpperCase();
      const cad = iso(ind ? r["DT CADASTRO"] : r["DT.CADASTRO"]);
      if (!chave || !cad) continue;
      if (cad.slice(0, 7) < inicio) continue; // contratos mais antigos que a janela: ficam como estavam no painel
      const venc = iso(ind ? r["VENCIMENTO"] : r["DT_VENCIMENTO"]);
      const n = difMes(cad, venc || r.__mes + "-01") + 1;
      if (n < 1) continue;
      const dsSt = r["DS_STATUS"];
      const st = stCod(dsSt);
      if (st === "X") estranhos.set(dsSt, (estranhos.get(dsSt) || 0) + 1);
      const pg = iso(ind ? r["DT_PAGAMENTO"] : st === "L" || st === "N" ? r["DT_STATUS"] : "");
      const k = tipo + "|" + chave;
      let reg = porChave.get(k);
      if (!reg) {
        reg = { tipo, chave, cad, parcelas: new Map(), ultMes: "", r };
        porChave.set(k, reg);
      }
      if (r.__mes >= reg.ultMes) { reg.ultMes = r.__mes; reg.r = r; }
      const ant = reg.parcelas.get(n);
      // mesmo mês com mais de uma linha (ex.: uma CANCELADO e outra LIQUIDADO): vale a paga
      if (!ant || (PAGO.has(st) && !PAGO.has(ant.st))) reg.parcelas.set(n, { st, pg, venc });
    }
  }
  for (const reg of porChave.values()) {
    const r = reg.r;
    const ind = reg.tipo === "IND";
    const parcelas = [...reg.parcelas.entries()].sort((a, b) => a[0] - b[0]).map(([n, p]) => `${n}:${p.st}:${p.pg}`).join(" ");
    const dia = ([...reg.parcelas.values()].find((p) => p.venc)?.venc || "").slice(8, 10);
    out.push([
      reg.tipo,
      codigo,
      ind ? r["COD. FILIAL"] : "",
      ind ? r["VENDEDOR"] : "",
      reg.chave,
      reg.cad,
      ind ? r["NOME USUARIO"] : r["NOME"],
      ind ? "" : r["NM FANTASIA"],
      ind ? r["SITUACAO"] : r["CLASSIF."],
      ind ? r["VIDAS"] : r["QT.USU"],
      ind ? r["VALOR OBG."] : r["VL_OBRIGACAO"],
      dia,
      parcelas,
      reg.ultMes,
    ]);
  }
  return out;
}

// ---------- principal ----------
const pracas = String(process.env.HAPVIDA_PRACAS || "")
  .split(/\r?\n/)
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => {
    const [codigo = "", senha = "", senhaRel = ""] = l.split(";").map((x) => x.trim());
    return { codigo: codigo.toUpperCase(), senha: senhaRel || senha };
  })
  .filter((p) => p.codigo && p.senha)
  .filter((p) => !process.env.VENC_PRACAS || process.env.VENC_PRACAS.toUpperCase().split(/[,; ]+/).includes(p.codigo));
if (!pracas.length) {
  console.error("HAPVIDA_PRACAS vazio.");
  process.exit(1);
}

const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const SONDAR = !!process.env.SONDAR;
const COMPLETO = !!process.env.VENC_COMPLETO;
const desde = /^\d{4}-\d{2}$/.test(process.env.VENC_DESDE || "") ? process.env.VENC_DESDE : "2025-01";
const nMeses = Math.max(2, Number(process.env.VENC_MESES) || 8);
const inicio = SONDAR ? ym(mesMais(hoje, -1)) : COMPLETO ? desde : ym(mesMais(hoje, -(nMeses - 1)));
const fimMes = ym(mesMais(hoje, SONDAR ? 0 : 1)); // empresarial: o mês que vem já traz a 2ª parcela das vendas deste mês
const meses = [];
for (let d = new Date(Number(inicio.slice(0, 4)), Number(inicio.slice(5, 7)) - 1, 1); ym(d) <= fimMes; d = mesMais(d, 1)) meses.push(ym(d));
console.log(`Vencimentos de ${meses[0]} a ${meses.at(-1)} (${meses.length} meses) em ${pracas.length} praças${SONDAR ? " — SONDAGEM, não grava" : ""}`);

const resultado = { coletadoEm: new Date().toISOString(), inicio, fim: fimMes, pracas: [], linhas: [] };
const fila = [...pracas];
await Promise.all(
  Array.from({ length: PRACAS_JUNTAS }, async () => {
    while (fila.length) {
      const p = fila.shift();
      const t0 = Date.now();
      let erro = "";
      for (let tentativa = 1; tentativa <= 3; tentativa++) {
        try {
          const l = await coletarPraca(p.codigo, p.senha, meses, SONDAR);
          const regs = juntar(p.codigo, l, inicio);
          resultado.linhas.push(...regs);
          const ind = regs.filter((r) => r[0] === "IND").length;
          resultado.pracas.push({ codigo: p.codigo, nome: NOMES[p.codigo] || p.codigo, ok: true, ind, pim: regs.length - ind, linhasInd: l.IND.length, linhasPim: l.PIM.length });
          console.log(`✔ ${p.codigo} ${NOMES[p.codigo] || ""}: ${l.IND.length} linhas individual (${ind} contratos), ${l.PIM.length} linhas PIM (${regs.length - ind} empresas) (${Math.round((Date.now() - t0) / 1000)}s)`);
          erro = "";
          break;
        } catch (e) {
          erro = String(e?.message || e);
          if (tentativa < 3) await espera(30_000 * tentativa);
        }
      }
      if (erro) {
        resultado.pracas.push({ codigo: p.codigo, nome: NOMES[p.codigo] || p.codigo, ok: false, erro });
        console.log(`✘ ${p.codigo} ${NOMES[p.codigo] || ""}: ${erro}`);
      }
    }
  }),
);
if (estranhos.size) console.log("Status desconhecidos: " + [...estranhos].map(([k, v]) => `${k}=${v}`).join(", "));
console.log(`Total: ${resultado.linhas.length} contratos/empresas`);
if (SONDAR) process.exit(0);

const url = (process.env.PAINEL_URL || "https://amels.app") + "/api/hapvida/vencimentos";
// manda em partes (o painel aceita no máximo ~4 MB por envio)
const TAM = 8000;
const partes = Math.max(1, Math.ceil(resultado.linhas.length / TAM));
let falhou = false;
for (let i = 0; i < partes; i++) {
  const corpo = { ...resultado, linhas: resultado.linhas.slice(i * TAM, (i + 1) * TAM), parte: i, partes };
  let res;
  for (let k = 1; k <= 3; k++) {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
      body: JSON.stringify(corpo),
    }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }));
    if (res.ok || k === 3) break;
    await espera(10_000);
  }
  console.log(`Envio ao painel (parte ${i + 1}/${partes}): ${res.status} ${await res.text()}`);
  if (!res.ok) {
    falhou = true;
    break;
  }
}
if (falhou || resultado.pracas.every((p) => !p.ok)) process.exit(1);
