// Robô do Controle de Relatórios da Hapvida (webhap): para cada praça, lê
//   - Relatório Analítico de Vendas por Escritório Individual (contratos processados e a situação de cada um)
//   - Relatório de Confirmação de Parcelas por Vendedor (2ª e 3ª parcela)
// do mês passado até hoje, e manda para o painel.
// Também lê o índice de confirmação por vendedor (Usu. Novos / Usu. Conf.) de cada competência:
//   2ª parcela = vendas de 2 meses antes; 3ª parcela = vendas de 3 meses antes (mesmo critério das planilhas CONFIRMAÇÃO 2ª e 3º). Só LÊ, não altera nada lá.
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
const COMPETENCIAS = 4; // competência atual + 3 anteriores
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
  return sess;
}

async function relatorio(sess, codigo, proc, params) {
  const { html } = await post(BASE + `${PKG}.${proc}`, { ...sess, ...params });
  const cod = (html.match(/C.DIGO:\s*<\/?\w*>?\s*([0-9A-Z]+)/i) || texto(html).match(/C.DIGO:\s*([0-9A-Z]+)/i) || [])[1];
  if (!cod) throw new Error(`${proc}: resposta sem identificação da praça (sessão expirou?)`);
  if (semZero(cod) !== semZero(codigo)) throw new Error(`${proc}: veio a praça ${cod} no lugar de ${codigo}`);
  return html;
}

const ehContrato = (s) => /^\d{4}[A-Z]\d{6}$/.test(s);
const ehUsuario = (s) => /^\d{4}[A-Z]\d{9}$/.test(s);

async function coletarPraca(codigo, senha, inicio, fim) {
  const sess = await login(codigo, senha);
  const nome = NOMES[codigo] || codigo;

  // Analítico: Vendedor | Contrato | Dt Cad. | Usuário | Situação | Valor | Vencimento | %50 | Vidas
  const htmlA = await relatorio(sess, codigo, "AdmResultAnalitVendasPorEsc", { vdatInicio: inicio, vdatfim: fim });
  const contratos = [];
  for (const c of linhasTabela(htmlA)) {
    const i = c.findIndex(ehContrato);
    if (i < 1 || c.length < i + 7) continue;
    contratos.push([codigo, nome, c[i - 1], c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5], c[i + 6], c[i + 7] || ""]);
  }

  // Confirmação de parcelas (2ª e 3ª), com usuários:
  //   linha do vendedor: Cod | Vendedor | Usu. Novos | Usu. Conf. | Cont. Conf. | Ct(%) | Us(%)
  //   linhas dos usuários confirmados: (vazio) | Nome | Cod. Usuario | Dt. Cadastro | Des. Usua. | Matricula
  const parcelas = [];
  for (const parc of ["2", "3"]) {
    const htmlP = await relatorio(sess, codigo, "AdmResultConfParcPorVend", { vtpTipo: "0", wnumParc: parc, wTipoRel: "1", wdataInicio: inicio, wdataFim: fim });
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
  // Índice de confirmação por vendedor, das últimas COMPETENCIAS competências (a atual e as anteriores)
  const resumo = [];
  for (let k = 0; k < COMPETENCIAS; k++) {
    const comp = mesMais(hojeSP, -k);
    for (const parc of ["2", "3"]) {
      const venda = mesMais(comp, -Number(parc));
      const ini = dd(venda);
      const fimMes = dd(new Date(venda.getFullYear(), venda.getMonth() + 1, 0));
      // vtpTipo: tipo de contrato do relatório (0 é o que bate com as planilhas de individual; 1 e 2 são as outras opções)
      for (const tipo of ["0", "1", "2"]) {
        let html = "";
        try {
          html = await relatorio(sess, codigo, "AdmResultConfParcPorVend", { vtpTipo: tipo, wnumParc: parc, wTipoRel: "1", wdataInicio: ini, wdataFim: fimMes });
        } catch (e) {
          if (tipo === "0") throw e;
          continue; // opção que a praça não tem
        }
        for (const c of linhasTabela(html)) {
          if (c.some(ehUsuario)) continue;
          // linha do vendedor: Cod | Vendedor | Usu. Novos | Usu. Conf. | Cont. Conf. | Ct(%) | Us(%)
          if (/^\d{4,8}$/.test(c[0] || "") && c.length >= 7 && /[A-Z]/i.test(c[1] || "") && /^\d+$/.test(c[2] || "")) {
            resumo.push([codigo, nome, parc, ym(venda), ym(comp), c[0], c[1], c[2], c[3], c[4], c[5], c[6], tipo]);
          }
        }
      }
    }
  }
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

// Modo sondagem (SONDAR=1): descobre o que cada valor do filtro "tipo" do relatório de confirmação traz
// (individual × empresa), sem gravar nada no painel.
if (process.env.SONDAR) {
  for (const p of pracas.filter((x) => ["156", "735"].includes(x.codigo))) {
    const sess = await login(p.codigo, p.senha);
    const venda = mesMais(hojeSP, -2);
    const ini = dd(venda);
    const fimMes = dd(new Date(venda.getFullYear(), venda.getMonth() + 1, 0));
    for (const tipo of ["0", "1", "2", "3", "I", "E"]) {
      try {
        const html = await relatorio(sess, p.codigo, "AdmResultConfParcPorVend", { vtpTipo: tipo, wnumParc: "2", wTipoRel: "1", wdataInicio: ini, wdataFim: fimMes });
        let novos = 0, conf = 0, vend = 0, usuarios = 0;
        const amostra = [];
        for (const c of linhasTabela(html)) {
          const iu = c.findIndex(ehUsuario);
          if (iu >= 0) {
            usuarios++;
            if (amostra.length < 3) amostra.push(c[iu]);
            continue;
          }
          if (/^\d{4,8}$/.test(c[0] || "") && c.length >= 7 && /[A-Z]/i.test(c[1] || "") && /^\d+$/.test(c[2] || "")) {
            vend++; novos += Number(c[2]) || 0; conf += Number(c[3]) || 0;
          }
        }
        const cab = texto(html).slice(0, 400);
        console.log(`[${p.codigo}] tipo=${tipo}: ${vend} vendedores, ${novos} novos, ${conf} conf, ${usuarios} usuários (ex.: ${amostra.join(", ")}) | ${cab}`);
      } catch (e) {
        console.log(`[${p.codigo}] tipo=${tipo}: erro ${e?.message || e}`);
      }
    }
    // a página do formulário, para ver as opções do campo de tipo
    for (const proc of ["AdmConfParcPorVend", "AdmConfParcPorVend_dyn", "ConfParcPorVend"]) {
      try {
        const { html } = await post(BASE + `${PKG}.${proc}`, { ...sess });
        const sel = (html.match(/<select[\s\S]*?<\/select>/gi) || []).map((x) => x.replace(/\s+/g, " ")).join(" || ");
        console.log(`[form ${proc}] ${sel.slice(0, 1500) || texto(html).slice(0, 300)}`);
      } catch (e) {
        console.log(`[form ${proc}] erro ${e?.message || e}`);
      }
    }
  }
  process.exit(0);
}

const hoje = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
const inicio = dd(new Date(hoje.getFullYear(), hoje.getMonth() - 1, 1));
const fim = dd(hoje);
console.log(`Relatórios de ${inicio} a ${fim} em ${pracas.length} praças`);

const resultado = { coletadoEm: new Date().toISOString(), inicio, fim, pracas: [], contratos: [], parcelas: [], confirmacao: [] };
const fila = [...pracas];
// 3 praças ao mesmo tempo (a sessão do webhap vai na URL; cada resposta é conferida pelo código da praça)
await Promise.all(
  Array.from({ length: 3 }, async () => {
    while (fila.length) {
      const p = fila.shift();
      const t0 = Date.now();
      let erro = "";
      for (let tentativa = 1; tentativa <= 3; tentativa++) {
        try {
          const r = await coletarPraca(p.codigo, p.senha, inicio, fim);
          resultado.contratos.push(...r.contratos);
          resultado.parcelas.push(...r.parcelas);
          resultado.confirmacao.push(...r.resumo);
          resultado.pracas.push({ codigo: p.codigo, nome: NOMES[p.codigo] || p.codigo, ok: true, contratos: r.contratos.length, parcelas: r.parcelas.length });
          console.log(`✔ ${p.codigo} ${NOMES[p.codigo] || ""}: ${r.contratos.length} contratos, ${r.parcelas.length} parcelas confirmadas, ${r.resumo.length} linhas de índice (${Math.round((Date.now() - t0) / 1000)}s)`);
          erro = "";
          break;
        } catch (e) {
          erro = String(e?.message || e);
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
console.log(`Envio ao painel: ${res.status} ${await res.text()}`);
if (!res.ok || resultado.pracas.every((p) => !p.ok)) process.exit(1);
