// Análises automáticas da planilha NDI SP (PIM 2025/26 + Vitalício PIM):
//  - Repique: a empresa só aparece no Vitalício PIM (a partir da 5ª parcela) e nunca no PIM —
//    as parcelas 1ª a 4ª não entraram porque o contrato é repique.
//  - Sem adesão: o usuário aparece no PIM a partir da 2ª/3ª/4ª parcela (a 1ª, adesão, nunca entrou).
import type { Lancamento } from "./data";

export type GrupoNdi = {
  codEmpresa: string;
  empresa: string;
  vendedor: string;
  supervisor: string;
  primeira: number;
  ultima: number;
  ultimoVenc: string; // yyyy-mm-dd
  lancamentos: number;
  usuarios: number; // usuários na última parcela
};

const num = (s: string) => {
  const n = parseInt(String(s || "").replace(/\D/g, ""), 10);
  return Number.isFinite(n) ? n : 0;
};
const codEmp = (l: Lancamento) => String(l.contrato || "").trim().toUpperCase().slice(0, 5);

function agrupar(ls: Lancamento[], chave: (l: Lancamento) => string): Map<string, Lancamento[]> {
  const m = new Map<string, Lancamento[]>();
  for (const l of ls) {
    const k = chave(l);
    if (!k) continue;
    (m.get(k) || m.set(k, []).get(k)!).push(l);
  }
  return m;
}

function resumo(cod: string, ls: Lancamento[]): GrupoNdi {
  const parcs = ls.map((l) => num(l.parcela)).filter(Boolean);
  const ultima = Math.max(...parcs);
  const ult = ls.filter((l) => num(l.parcela) === ultima);
  const recente = [...ls].sort((a, b) => (b.dataVenda || "").localeCompare(a.dataVenda || ""))[0];
  return {
    codEmpresa: cod,
    empresa: recente.empresa || recente.cliente,
    vendedor: recente.vendedor,
    supervisor: recente.supervisor,
    primeira: Math.min(...parcs),
    ultima,
    ultimoVenc: recente.dataVenda,
    lancamentos: ls.length,
    usuarios: new Set(ult.map((l) => l.contrato)).size,
  };
}

let memo: { ref: Lancamento[]; repique: GrupoNdi[]; semAdesao: GrupoNdi[] } | null = null;

export function analisarNdi(lancamentos: Lancamento[]) {
  if (memo && memo.ref === lancamentos) return memo;
  const pim = lancamentos.filter((l) => l.fonte === "pim_sp" && num(l.parcela));
  const vit = lancamentos.filter((l) => l.fonte === "vit_pim" && num(l.parcela));
  const empPim = new Set(pim.map(codEmp));

  const repique: GrupoNdi[] = [];
  for (const [cod, ls] of agrupar(vit, codEmp)) {
    if (empPim.has(cod)) continue;
    const g = resumo(cod, ls);
    if (g.primeira >= 5) repique.push(g);
  }

  // usuário sem a 1ª parcela no PIM (começa na 2ª, 3ª ou 4ª), agrupado por empresa
  const porUsuario = agrupar(pim, (l) => String(l.contrato || "").trim().toUpperCase());
  const semUsu: Lancamento[] = [];
  for (const ls of porUsuario.values()) {
    const min = Math.min(...ls.map((l) => num(l.parcela)));
    if (min >= 2 && min <= 4) semUsu.push(...ls);
  }
  const semAdesao = [...agrupar(semUsu, codEmp)].map(([cod, ls]) => resumo(cod, ls));

  const ord = (a: GrupoNdi, b: GrupoNdi) => b.ultimoVenc.localeCompare(a.ultimoVenc);
  return (memo = { ref: lancamentos, repique: repique.sort(ord), semAdesao: semAdesao.sort(ord) });
}
