// Inadimplência pelos Relatórios de Vencimento da Hapvida (aba "Hapvida Vencimentos", robô de vencimentos).
// Cada contrato (Individual) ou empresa (PIM) traz as parcelas que venceram e se foram pagas, direto da Hapvida.
// Vendedor, supervisor e praça: pelo código do vendedor na TABELA VENDEDORES (base de produção); no PIM, que não traz
// vendedor, pela empresa na aba PIM da NDI SP (SP) ou na COBRANÇAS PIM (coluna Login, fora de SP).
import type { Lancamento } from "./data";
import type { ContratoPim } from "./pimGeral";
import type { InfoVendedor } from "./producao";
import { pagou, type RegVenc } from "./hapvidaVenc";
import { somaMes, type BaseInad, type Contrato150, type ItemInad, type Situacao } from "./cobranca";

/** Primeiro mês de cadastro que vem dos relatórios de vencimento (antes disso, a tela usa as planilhas de antes). */
export const VENC_DESDE = "2025-01";

/** Praças do Individual em que o vendedor recebe 50% nas 3 primeiras parcelas (nas outras, 100% só da 1ª). */
const PRACAS_50 = new Set(["156", "9876", "735", "9050", "194A", "1A58"]);
export const praca50 = (codigo: string) => PRACAS_50.has(String(codigo || "").replace(/^0+/, "").toUpperCase());

const ord = (n: number) => n + "ª";

export type FontesVend = {
  vend: Map<string, InfoVendedor>; // código do vendedor -> nome, supervisor (já com apelido), praça
  contratos150: Contrato150[];
  pimInfo: Lancamento[]; // aba PIM da NDI SP
  periciaInfo: Lancamento[]; // aba PERICIA da NDI SP
  pimNe: ContratoPim[]; // COBRANÇAS PIM
  apelidar: (s: string) => string;
};

type Dono = { vendedor: string; codVendedor: string; supervisor: string };

/** Base da tela para cada registro: Individual / Individual SP / PIM fora de SP / PIM SP. */
export function baseDoReg(r: RegVenc): BaseInad {
  const sp = r.praca.replace(/^0+/, "") === "241";
  return r.tipo === "IND" ? (sp ? "pericia" : "ne") : sp ? "pim" : "pim_ne";
}

export function inadVencimentos(regs: RegVenc[], f: FontesVend, ref: string, ate: number): ItemInad[] {
  // donos alternativos (quando o código do vendedor não está na TABELA VENDEDORES, ou no PIM que não traz vendedor)
  const p150 = new Map(f.contratos150.map((c) => [c.contrato.toUpperCase(), c]));
  const porFamilia = new Map<string, Lancamento>();
  for (const l of f.periciaInfo) {
    const k = String(l.contrato || "").trim().toUpperCase().slice(0, 11);
    if (k && !porFamilia.has(k)) porFamilia.set(k, l);
  }
  const porEmpresaSp = new Map<string, Lancamento>();
  for (const l of f.pimInfo) {
    const k = String(l.contrato || "").trim().toUpperCase().slice(0, 5);
    if (k && (!porEmpresaSp.has(k) || (l.dataVenda || "") > (porEmpresaSp.get(k)!.dataVenda || ""))) porEmpresaSp.set(k, l);
  }
  const porLogin = new Map<string, ContratoPim>();
  for (const c of f.pimNe) if (c.login) porLogin.set(c.login.toUpperCase(), c);

  // Regra de comissão do vendedor em SP (planilha NDI SP, coluna STATUS DE PGTO):
  //   1ª parcela "PAGO 50%" = recebe 50% nas 3 primeiras; 1ª "PAGO" (sem %) = recebe 100% da 1ª,
  //   e na 2ª/3ª só se aparecer "PAGO x%" nelas. "EMPRESA" na 2ª/3ª não muda a regra (pode ser só porque o cliente atrasou).
  //   Vale a do próprio cliente; se ele não estiver na planilha, a do cliente mais recente do mesmo vendedor.
  type Regra = { p1: number; p23: number };
  const pctDe = (st: string) => {
    const m = st.trim().toUpperCase().match(/^PAGO\s*(\d+(?:[.,]\d+)?)\s*%/);
    return m ? Number(m[1].replace(",", ".")) / 100 : null;
  };
  const nomeV = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
  const regras = (ls: Lancamento[], tam: number) => {
    const info = new Map<string, { p1: number | null; plano1: boolean; p23: number | null; vend: string; quando: string }>();
    for (const l of ls) {
      const n = parseInt(l.parcela, 10);
      if (n < 1 || n > 3) continue;
      const k = String(l.contrato || "").trim().toUpperCase().slice(0, tam);
      if (!k) continue;
      const x = info.get(k) || info.set(k, { p1: null, plano1: false, p23: null, vend: nomeV(l.vendedor || ""), quando: "" }).get(k)!;
      const st = (l.statusTexto || "").trim().toUpperCase();
      const p = pctDe(st);
      if (n === 1) {
        if (p !== null) x.p1 = p;
        else if (st === "PAGO") x.plano1 = true;
        if ((l.dataVenda || "") > x.quando) x.quando = l.dataVenda || "";
      } else if (p !== null) x.p23 = p;
    }
    const cli = new Map<string, Regra>();
    const ven = new Map<string, { r: Regra; quando: string }>();
    for (const [k, x] of info) {
      let r: Regra | null = null;
      if (x.p1 !== null) r = { p1: x.p1, p23: x.p23 ?? x.p1 };
      else if (x.plano1) r = { p1: 1, p23: x.p23 ?? 0 };
      else if (x.p23 !== null) r = { p1: x.p23, p23: x.p23 };
      if (!r) continue;
      cli.set(k, r);
      if (x.vend && (!ven.has(x.vend) || x.quando > ven.get(x.vend)!.quando)) ven.set(x.vend, { r, quando: x.quando });
    }
    return { cli, ven };
  };
  const rPim = regras(f.pimInfo, 5);
  // Individual SP: famílias em que a 1ª já foi paga ao vendedor (STATUS DE PGTO "PAGO...")
  const pagou1Sp = new Set(
    f.periciaInfo.filter((l) => parseInt(l.parcela, 10) === 1 && /^PAGO/i.test((l.statusTexto || "").trim())).map((l) => String(l.contrato || "").trim().toUpperCase().slice(0, 11)),
  );

  const dono = (r: RegVenc): Dono => {
    let cod = r.codVendedor;
    let nome = "";
    let sup = "";
    if (r.tipo === "IND") {
      const c = p150.get(r.codigo) || null;
      const l = porFamilia.get(r.codigo);
      nome = c?.vendedor || l?.vendedor || "";
      sup = c?.supervisor || l?.supervisor || "";
    } else {
      const l = porEmpresaSp.get(r.codigo);
      const c = porLogin.get(r.codigo);
      cod = l?.codVendedor || c?.codVendedor || "";
      nome = l?.vendedor || c?.vendedor || "";
      sup = l?.supervisor || c?.supervisor || "";
    }
    const v = cod ? f.vend.get(cod) : undefined;
    return { codVendedor: cod, vendedor: (v?.nome || nome || (cod ? `Vendedor ${cod}` : "")).toUpperCase(), supervisor: f.apelidar(v?.sup || sup || "") };
  };

  const out: ItemInad[] = [];
  for (const r of regs) {
    const mv = r.cadastro.slice(0, 7);
    if (mv < VENC_DESDE || mv > ref) continue;
    const base = baseDoReg(r);
    const antiga = mv <= "2026-03";
    const regraTab: Record<number, number> =
      base === "pim" ? { 1: 1, 2: 1, 3: 1, 4: 0.5 } : base === "pericia" ? (antiga ? { 1: 1, 2: 1, 6: 0.5, 13: 0.5 } : { 1: 1, 2: 1, 3: 1 }) : { 1: 1, 2: 1, 3: 1, 4: 1 };
    const limite = base === "pericia" && ate >= 4 ? 99 : ate; // Individual SP: na visão completa, todas as parcelas da regra
    const daRegra = Object.keys(regraTab).map(Number).filter((n) => n <= limite);
    const cancelado = r.situacao.startsWith("CANCEL");
    // situação de cada parcela: paga / não paga / sem informação
    const estado = (n: number): "paga" | "aberta" | "?" => {
      const p = r.parcelas.get(n);
      if (pagou(p)) return "paga";
      if (p) return "aberta";
      if (n === 1 && r.tipo === "PIM") return "paga"; // a 1ª do PIM é paga na adesão e não aparece no relatório
      // sem a linha do mês (o portal às vezes não devolve um mês): se uma parcela depois dela foi paga, ela também foi
      if ([...r.parcelas].some(([k, q]) => k > n && pagou(q))) return "paga";
      return cancelado ? "aberta" : "?";
    };
    const vence = (n: number) => somaMes(mv, n - 1);
    const devidas = daRegra.filter((n) => n > 1 && vence(n) <= ref);
    const faltam = devidas.filter((n) => estado(n) === "aberta");
    const inad = faltam.filter((n) => vence(n) <= somaMes(ref, -1));
    const todas = daRegra.filter((n) => n > 1).every((n) => estado(n) === "paga");
    const situacao: Situacao = inad.length ? "inadimplente" : faltam.length ? "atencao" : todas ? "completo" : "em_dia";
    const pagas = [...r.parcelas.keys(), ...(r.tipo === "PIM" ? [1] : [])].filter((n) => n <= Math.max(...daRegra) && estado(n) === "paga");
    const ultima = pagas.length ? Math.max(...pagas) : 0;
    const pu = r.parcelas.get(ultima);
    const ultimoMes = (pu?.pg || "").slice(0, 7) || (ultima ? vence(ultima) : "");
    const d = dono(r);
    if (r.tipo === "PIM" && !d.codVendedor && !d.vendedor) continue; // empresa sem vendedor nas planilhas (não dá para atribuir)
    const c = base === "ne" ? p150.get(r.codigo) : undefined;
    const emAberto = faltam.reduce((a, n) => a + r.valor * (regraTab[n] ?? 1), 0);
    // comissão perdida: 1ª, 2ª e 3ª parcelas já vencidas que o cliente não pagou, pela regra do vendedor
    // (no PIM SP o vendedor de 50% também recebe 50% da 8ª)
    const perdidas = (base === "pim" ? [1, 2, 3, 8] : [1, 2, 3]).filter((n) => vence(n) <= ref && estado(n) === "aberta");
    let perdaVend = 0;
    if (perdidas.length) {
      if (base === "ne") {
        // Individual: vale o % do contrato na Pgtos 150% ("50%" = 50% nas 3 primeiras; "100%" = só a 1ª);
        // sem o contrato na planilha, pela praça: Fortaleza (156, 9876, 735, 9050), Ribeirão Preto e Minas Gerais = 50%; as outras = só a 1ª
        // Só conta a parcela que o vendedor de fato não recebeu: a 1ª só se não foi paga a ele (sem data ou "PGTO RETIDO");
        // a 2ª/3ª só se a Pgtos 150% também não mostra a parcela como paga. Valores da própria planilha (comissão da 1ª, 2ª e 3ª).
        const bv = c?.valorContrato || r.valor;
        const cinquenta = c?.pct ? !/^100/.test(c.pct.trim()) : praca50(r.praca);
        const recebeu1 = !!c && !!c.dt1 && !/RETID/i.test(c.obs1 || "");
        for (const n of perdidas) {
          if ((n === 1 && recebeu1) || (n === 2 && c?.e2) || (n === 3 && c?.e3)) continue;
          if (cinquenta) perdaVend += (n === 1 ? c?.v1 : n === 2 ? c?.v2 : c?.v3) || bv * 0.5;
          else if (n === 1) perdaVend += c?.v1 || bv;
        }
      } else if (base === "pericia") {
        // Individual SP: 100% só da 1ª (adesão), se ela não foi paga ao vendedor na NDI SP
        if (perdidas.includes(1) && !pagou1Sp.has(r.codigo.slice(0, 11))) perdaVend += r.valor;
      } else if (base === "pim") {
        // PIM SP: 50% nas 3 primeiras e na 8ª (a 1ª é paga na adesão); vendedor que é 100% ("PAGO" sem % na NDI SP) recebe só a 1ª
        const rg = rPim.cli.get(r.codigo.slice(0, 5)) || rPim.ven.get(nomeV(d.vendedor))?.r;
        const p23 = rg && rg.p1 >= 1 ? rg.p23 : 0.5;
        for (const n of perdidas) if (n > 1) perdaVend += r.valor * p23;
      }
      // PIM fora de SP: 100% só da 1ª, que é paga na adesão — não há perda
    }
    const travada = base === "ne" ? faltam.filter((n) => n === 2 || n === 3).reduce((a, n) => a + (c ? (n === 2 ? c.v2 : c.v3) : r.valor * 0.5), 0) : 0;
    out.push({
      id: `${base}|${r.codigo}|${r.praca}`,
      base,
      codigo: r.codigo,
      cliente: r.nome || r.fantasia,
      vendedor: d.vendedor,
      codVendedor: d.codVendedor,
      supervisor: d.supervisor,
      entrada: mv,
      ultima,
      ultimoMes,
      faltando: faltam.map(ord).join(", "),
      situacao,
      avaliado: mv <= somaMes(ref, -2),
      valorParcela: r.valor,
      recebido: pagas.filter((n) => daRegra.includes(n) || base === "ne" || base === "pim_ne").reduce((a, n) => a + r.valor * (regraTab[n] ?? 1), 0),
      emAberto,
      comissaoTravada: travada,
      regra: base === "pericia" ? (antiga ? "Até mar/26" : "A partir de abr/26") : c?.pct,
      mes: mv,
      perdaVend,
    });
  }
  return out;
}
