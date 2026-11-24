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

  // Regra de comissão do vendedor em SP (planilha NDI SP, coluna STATUS DE PGTO da 2ª e 3ª parcela):
  //   "PAGO 50%" = recebe 50% nas 3 primeiras; "EMPRESA" = recebe só a 1ª (100%), a 2ª e a 3ª ficam com a empresa.
  //   Vale a do próprio cliente; se ele ainda não tem 2ª/3ª lançada, a mais recente do vendedor.
  type Regra = { p1: number; p23: number };
  const regraDe = (st: string): Regra | null => {
    const t = st.trim().toUpperCase();
    const m = t.match(/^PAGO\s*(\d+(?:[.,]\d+)?)\s*%/);
    if (m) { const p = Number(m[1].replace(",", ".")) / 100; return { p1: p, p23: p }; }
    if (t.startsWith("EMPRESA")) return { p1: 1, p23: 0 };
    return null;
  };
  const nomeV = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
  const regras = (ls: Lancamento[], tam: number) => {
    const cli = new Map<string, Regra>();
    const ven = new Map<string, { r: Regra; quando: string }>();
    for (const l of ls) {
      const n = parseInt(l.parcela, 10);
      if (n !== 2 && n !== 3) continue;
      const r = regraDe(l.statusTexto || "");
      if (!r) continue;
      const k = String(l.contrato || "").trim().toUpperCase().slice(0, tam);
      if (k && !cli.has(k)) cli.set(k, r);
      const v = nomeV(l.vendedor || "");
      const quando = l.dataVenda || "";
      if (v && (!ven.has(v) || quando > ven.get(v)!.quando)) ven.set(v, { r, quando });
    }
    return { cli, ven };
  };
  const rPim = regras(f.pimInfo, 5);
  const rPer = regras(f.periciaInfo, 11);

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
    // cancelado na Hapvida: situação do contrato CANCELADO, ou a última parcela que aparece está cancelada
    const ultimaLinha = [...r.parcelas.entries()].sort((a, b) => b[0] - a[0])[0]?.[1];
    const cancelado = r.situacao.startsWith("CANCEL") || ultimaLinha?.st === "C";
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
    const situacao: Situacao = todas ? "completo" : cancelado ? "cancelado" : inad.length ? "inadimplente" : faltam.length ? "atencao" : "em_dia";
    const pagas = [...r.parcelas.keys(), ...(r.tipo === "PIM" ? [1] : [])].filter((n) => n <= Math.max(...daRegra) && estado(n) === "paga");
    const ultima = pagas.length ? Math.max(...pagas) : 0;
    const pu = r.parcelas.get(ultima);
    const ultimoMes = (pu?.pg || "").slice(0, 7) || (ultima ? vence(ultima) : "");
    const d = dono(r);
    if (r.tipo === "PIM" && !d.codVendedor && !d.vendedor) continue; // empresa sem vendedor nas planilhas (não dá para atribuir)
    const c = base === "ne" ? p150.get(r.codigo) : undefined;
    const emAberto = faltam.reduce((a, n) => a + r.valor * (regraTab[n] ?? 1), 0);
    // comissão perdida: 1ª, 2ª e 3ª parcelas já vencidas que o cliente não pagou, pela regra do vendedor
    const perdidas = [1, 2, 3].filter((n) => vence(n) <= ref && estado(n) === "aberta");
    let perdaVend = 0;
    if (perdidas.length) {
      if (base === "ne") {
        // Pgtos 150%: "50%" = 50% nas 3 primeiras (valores da 1ª, 2ª e 3ª da planilha); "100%" = só a 1ª
        const cem = !!c && /^100/.test(c.pct.trim());
        for (const n of perdidas) {
          if (cem) perdaVend += n === 1 ? c!.v1 || r.valor : 0;
          else perdaVend += (n === 1 ? c?.v1 : n === 2 ? c?.v2 : c?.v3) || r.valor * 0.5;
        }
      } else {
        const sp = base === "pim" ? rPim : base === "pericia" ? rPer : null;
        const k = base === "pim" ? r.codigo.slice(0, 5) : r.codigo.slice(0, 11);
        const padrao: Regra = base === "pericia" ? { p1: 1, p23: 0 } : { p1: 0.5, p23: 0.5 };
        const rg = (sp && (sp.cli.get(k) || sp.ven.get(nomeV(d.vendedor))?.r)) || padrao;
        for (const n of perdidas) perdaVend += r.valor * (n === 1 ? rg.p1 : rg.p23);
      }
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
      emAberto: situacao === "cancelado" ? 0 : emAberto, // cliente cancelado: não há mensalidade a cobrar
      comissaoTravada: situacao === "cancelado" ? 0 : travada,
      regra: base === "pericia" ? (antiga ? "Até mar/26" : "A partir de abr/26") : c?.pct,
      mes: mv,
      perdaVend,
    });
  }
  return out;
}
