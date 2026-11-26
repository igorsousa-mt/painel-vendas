// Robô do Controle de Relatórios da Hapvida (webhap): para cada praça, lê
//   - Relatório Analítico de Vendas por Escritório Individual (contratos processados e a situação de cada um)
//   - Relatório de Confirmação de Parcelas por Vendedor (2ª e 3ª parcela)
// do mês passado até hoje, e manda para o painel.
// Também lê o índice de confirmação por vendedor (Usu. Novos / Usu. Conf.) de cada competência, individual e empresarial (PIM):
//   2ª parcela = vendas de 2 meses antes; 3ª = de 3 meses antes; 4ª = de 4 meses antes. Só LÊ, não altera nada lá.
// Usa o mesmo segredo HAPVIDA_PRACAS (codigo;senha_portal[;senha_relatorios]).

const NOMES = {
  "194A": "RIBEIRAO PRETO", "1A58": "MINAS GERAIS", "1A5A": "NDI MINAS GERAIS", "47AA": "MANAUS", "49A8": "GOIANIA",
  "276": "AMELS NATAL", "2762": "AMELS BELEM", "2764": "AMELS PARAUAPEBAS", "2765": "AMELS SÃO LUIS", "2766": "AMELS TERESINA",
  "2767": "AMELS JOAO PESSOA", "2769": "AMELS MOSSORO", "2771": "AMELS CAMPINA GRANDE", "156": "AMELS MATRIZ", "9876": "VH AMELS",
  "735": "CONCEITO", "9050": "VH CONCEITO", "1061": "JUAZEIRO", "7452": "AMELS RECIFE", "9172": "PLENITUDE", "0241": "SP CAPITAL",
};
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

// paralelo (só com RELAT_PARALELO=1; no teste derrubou sessões): abre uma 2ª sessão da praça e tira o Analítico e as parcelas 2ª/3ª nela, enquanto a 1ª sessão tira os índices.
// Se der qualquer erro, a próxima tentativa da praça volta ao modo antigo (uma sessão, tudo em sequência).
async function coletarPraca(codigo, senha, inicio, fim, paralelo = false) {
  const sess = await login(codigo, senha);
  const sessP = paralelo ? await login(codigo, senha) : sess;
  const nome = NOMES[codigo] || codigo;
  const contratos = [];
  const parcelas = [];

  const principais = async () => {

  // Analítico: Vendedor | Contrato | Dt Cad. | Usuário | Situação | Valor | Vencimento | %50 | Vidas
  const htmlA = await relatorio(sessP, codigo, "AdmResultAnalitVendasPorEsc", { vdatInicio: inicio, vdatfim: fim });
  for (const c of linhasTabela(htmlA)) {
    const i = c.findIndex(ehContrato);
    if (i < 1 || c.length < i + 7) continue;
    contratos.push([codigo, nome, c[i - 1], c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5], c[i + 6], c[i + 7] || ""]);
  }

  // Confirmação de parcelas (2ª e 3ª), com usuários:
  //   linha do vendedor: Cod | Vendedor | Usu. Novos | Usu. Conf. | Cont. Conf. | Ct(%) | Us(%)
  //   linhas dos usuários confirmados: (vazio) | Nome | Cod. Usuario | Dt. Cadastro | Des. Usua. | Matricula
  for (const parc of ["2", "3"]) {
    const htmlP = await relatorio(sessP, codigo, "AdmResultConfParcPorVend", { vtpTipo: "0", wnumParc: parc, wTipoRel: "1", wdataInicio: inicio, wdataFim: fim });
    let vend = { cod: "", nome: "" };
    for (const c of linhasTabela(htmlP)) {
      const iu = c.findIndex(ehUsuario);
      if (iu >= 0) {
        parcelas.push([codigo, nome, parc, vend.cod, vend.nome, c[iu - 1] || "", c[iu], c[iu + 1] || "", c[iu + 2] || "", c[iu + 3] || ""]);
      } else if (/^\d{4,8}$/.test(c[0] || "") && c.length >= 5 && /[A-Z]/i.test(c[1] || "")) {
        vend = { cod: c[0], nome: c[1] };
      }
    }
  }
  };
  // Índice de confirmação por vendedor, das últimas COMPETENCIAS competências (a atual e as anteriores), parcelas 2, 3 e 4,
  // de dois relatórios: o individual (Confirmação Parcelas Vendedor, "sem usuários") e o empresarial PIM (o mesmo, por Canal).
  const tarefas = [];
  for (let k = 0; k < COMPETENCIAS; k++) {
    const comp = mesMais(hojeSP, -k);
    for (const parc of ["2", "3", "4"]) for (const canal of ["IND", "PIM"]) tarefas.push({ comp, parc, canal });
  }
  const umaTarefa = async ({ comp, parc, canal }) => {
    const venda = mesMais(comp, -Number(parc));
    const ini = dd(venda);
    const fimMes = dd(new Date(venda.getFullYear(), venda.getMonth() + 1, 0));
    let html = "";
    try {
      html =
        canal === "IND"
          ? await relatorio(sess, codigo, "AdmResultConfParcPorVend", { vtpTipo: "0", wnumParc: parc, wTipoRel: "0", wdataInicio: ini, wdataFim: fimMes })
          : await relatorio(sess, codigo, "AdmResultConfParcPorVendCanal", { vtpTipo: "0", wnumParc: parc, p_canal_venda: "1", wdataInicio: ini, wdataFim: fimMes }, false);
    } catch (e) {
      if (canal === "IND") throw e;
      SEM_PIM.set(codigo, (SEM_PIM.get(codigo) || 0) + 1);
      return []; // praça sem venda PIM (ou relatório indisponível): segue
    }
    // vários relatórios saem ao mesmo tempo na mesma sessão: confere se veio o período pedido
    const periodo = (texto(html).match(/PER.ODO:\s*(\d{2}\/\d{2}\/\d{4})/i) || [])[1];
    if (periodo && periodo !== ini) throw new Error(`confirmação ${canal} ${parc}ª: veio o período ${periodo} no lugar de ${ini}`);
    if (AMOSTRA && !amostrou.has(canal)) {
      amostrou.add(canal);
      console.log(`[amostra ${canal} ${codigo} parc ${parc}] ` + linhasTabela(html).slice(0, 14).map((c) => c.join(" ¦ ")).join(" // "));
    }
    const out = [];
    for (const c of linhasTabela(html)) {
      if (c.some(ehUsuario)) continue;
      // linha do vendedor: Cod | Vendedor | Usu. Novos | Usu. Conf. | Cont. Conf. | Valor | Ct(%) | Us(%)
      if (/^\d{4,8}$/.test(c[0] || "") && c.length >= 7 && /[A-Z]/i.test(c[1] || "") && /^\d+$/.test(c[2] || "") && /^\d+$/.test(c[3] || "")) {
        out.push([codigo, nome, parc, ym(venda), ym(comp), c[0], c[1], c[2], c[3], c[4], c[c.length - 2], c[c.length - 1], canal]);
      }
    }
    return out;
  };
  // 3 relatórios por vez (as praças grandes, como Matriz e SP, levam vários minutos em cada um)
  const resumo = [];
  const filaT = [...tarefas];
  let falha = null;
  const indices = () => Promise.all(
    Array.from({ length: 3 }, async () => {
      while (filaT.length && !falha) {
        try {
          resumo.push(...(await umaTarefa(filaT.shift())));
        } catch (e) {
          falha = e; // para a praça; o laço principal tenta a praça de novo
        }
      }
    }),
  );
  if (paralelo) {
    const r = await Promise.allSettled([principais(), indices()]);
    const ruim = r.find((x) => x.status === "rejected");
    if (ruim) throw ruim.reason;
  } else {
    await principais();
    await indices();
  }
  if (falha) throw falha;
  return { contratos, parcelas, resumo };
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
  .filter((p) => p.codigo && p.senha);
if (!pracas.length) {
  console.error("HAPVIDA_PRACAS vazio.");
  process.exit(1);
}

// Modo sondagem (SONDAR=1): lista os relatórios do menu e os campos dos formulários de confirmação, sem gravar nada.
if (process.env.SONDAR) {
  const p = pracas.find((x) => x.codigo === "156") || pracas[0];
  const mascara = (s) => s.replace(/(pPessoa|pNoCache|pIdSessao)=\d+/gi, "$1=X");
  const { url, html } = await post(BASE + "WebNewControleRelatorio.loginValidacao", { pArea: p.codigo, pLogin: "", pSenha: p.senha }, 60_000);
  const sess = await login(p.codigo, p.senha);
  const procs = new Set();
  const juntar = (h) => { for (const m of h.matchAll(/webnewcontrolerelatorio\.(\w+)/gi)) procs.add(m[1]); };
  juntar(url + " " + html);
  for (const pr of [...procs]) {
    if (/menu|princ|inicio|home|frame/i.test(pr)) { try { juntar((await post(BASE + `${PKG}.${pr}`, { ...sess })).html); } catch {} }
  }
  console.log("SONDA procs: " + [...procs].join(", "));
  // textos dos links do menu que falam de confirmação
  for (const m of (html.match(/<a[^>]*>[\s\S]*?<\/a>/gi) || [])) if (/confirma/i.test(m)) console.log("SONDA link: " + mascara(texto(m)) + " -> " + (mascara(m).match(/relatorio\.(\w+)/i) || [])[1]);
  for (const pr of [...procs].filter((x) => /conf/i.test(x))) {
    try {
      const { html: h } = await post(BASE + `${PKG}.${pr}`, { ...sess });
      const acao = (h.match(/<form[^>]*action=["']?([^"' >]+)/i) || [])[1] || "";
      const inputs = [...h.matchAll(/<input[^>]*name=["']?([^"' >]+)[^>]*>/gi)].map((m) => m[1] + "=" + ((m[0].match(/value=["']?([^"'>]*)/i) || [])[1] || "")).filter((x) => !/pPessoa|pNoCache|pIdSessao/i.test(x));
      const sels = [...h.matchAll(/<select[^>]*name=["']?([^"' >]+)[^>]*>([\s\S]*?)<\/select>/gi)].map((m) => m[1] + "[" + [...m[2].matchAll(/<option[^>]*value=["']?([^"' >]*)["']?[^>]*>([^<]*)/gi)].map((o) => o[1] + ":" + o[2].trim()).join(" | ") + "]");
      console.log(`SONDA form ${pr}: titulo=${texto(h).slice(0, 80)} | action=${mascara(acao)} | inputs=${inputs.join(", ")} | selects=${sels.join(" ; ")}`);
    } catch (e) {
      console.log(`SONDA form ${pr}: erro ${e?.message || e}`);
    }
  }
  process.exit(0);
}

const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const inicio = dd(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1));
const fim = dd(hoje);
console.log(`Relatórios de ${inicio} a ${fim} em ${pracas.length} praças`);
const T0 = Date.now();

const compsColetadas = Array.from({ length: COMPETENCIAS }, (_, k) => ym(mesMais(hojeSP, -k)));
const resultado = { coletadoEm: new Date().toISOString(), inicio, fim, pracas: [], contratos: [], parcelas: [], confirmacao: [], compsColetadas };
// As praças mais pesadas saem primeiro (pelo tempo das últimas coletas), para nenhuma grande ficar sozinha no fim.
const PESO = { "156": 330, "0241": 300, "276": 181, "735": 139, "7452": 134, "9050": 126, "1061": 117, "9876": 110, "2766": 74 };
const fila = [...pracas].sort((a, b) => (PESO[b.codigo] || 30) - (PESO[a.codigo] || 30));
const JUNTAS = Number(process.env.RELAT_PRACAS_JUNTAS || 5);
// JUNTAS praças ao mesmo tempo (a sessão do webhap vai na URL; cada resposta é conferida pelo código da praça)
await Promise.all(
  Array.from({ length: JUNTAS }, async () => {
    while (fila.length) {
      const p = fila.shift();
      const t0 = Date.now();
      let erro = "";
      for (let tentativa = 1; tentativa <= 3; tentativa++) {
        try {
          const r = await coletarPraca(p.codigo, p.senha, inicio, fim, tentativa === 1 && !!process.env.RELAT_PARALELO);
          resultado.contratos.push(...r.contratos);
          resultado.parcelas.push(...r.parcelas);
          resultado.confirmacao.push(...r.resumo);
          resultado.pracas.push({ codigo: p.codigo, nome: NOMES[p.codigo] || p.codigo, ok: true, contratos: r.contratos.length, parcelas: r.parcelas.length });
          console.log(`✔ ${p.codigo} ${NOMES[p.codigo] || ""}: ${r.contratos.length} contratos, ${r.parcelas.length} parcelas confirmadas, ${r.resumo.length} linhas de índice (${Math.round((Date.now() - t0) / 1000)}s${tentativa > 1 ? `, na ${tentativa}ª tentativa` : ""}; mais lento: ${LENTOS.get(p.codigo)?.rel} ${LENTOS.get(p.codigo)?.seg}s${RELOGINS.get(p.codigo) ? `; reentrou ${RELOGINS.get(p.codigo)}x` : ""}${SEM_PIM.get(p.codigo) ? `; PIM sem resposta: ${SEM_PIM.get(p.codigo)}` : ""})`);
          erro = "";
          break;
        } catch (e) {
          erro = String(e?.message || e);
          console.log(`… ${p.codigo} tentativa ${tentativa}: ${erro}`);
          // falha de rede ou login recusado (o webhap às vezes recusa quando está instável): espera e tenta de novo
          if (tentativa < 3) await new Promise((r) => setTimeout(r, 30_000 * tentativa));
        }
      }
      if (erro) {
        resultado.pracas.push({ codigo: p.codigo, nome: NOMES[p.codigo] || p.codigo, ok: false, erro });
        console.log(`✘ ${p.codigo} ${NOMES[p.codigo] || ""}: ${erro}`);
      }
    }
  }),
);

const url = (process.env.PAINEL_URL || "https://amels.app") + "/api/hapvida/relatorios";
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.PAINEL_TOKEN || ""}` },
  body: JSON.stringify(resultado),
});
console.log(`Coleta das praças: ${Math.round((Date.now() - T0) / 1000)}s`);
console.log(`Envio ao painel: ${res.status} ${await res.text()}`);
if (!res.ok || resultado.pracas.every((p) => !p.ok)) process.exit(1);
