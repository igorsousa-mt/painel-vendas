import type { Lancamento, StatusKey, Parcela, FonteKey } from "./data";

// Dados FICTÍCIOS só para testar o app sem ligar nas planilhas.
const SUPERVISORES = ["ESTRELAS", "JADILA", "SANDRA", "ROBERTA", "CAMILA", "EMANUEL", "BARBARA", "ELIZABETH"];
const NOMES = ["ANA", "BRUNO", "CARLA", "DIEGO", "ELISA", "FABIO", "GABRIELA", "HUGO", "IARA", "JOAO", "KAREN", "LUCAS", "MARIA", "NATAN", "OLGA", "PAULO", "RAQUEL", "SERGIO", "TAIS", "VITOR"];
const SOBRENOMES = ["SILVA", "SOUZA", "OLIVEIRA", "LIMA", "PEREIRA", "COSTA", "ALVES", "RODRIGUES", "FERREIRA", "GOMES"];
const EMPRESAS = ["PADARIA BOM GOSTO LTDA", "TRANSPORTES RIO AZUL", "CLINICA VIDA PLENA", "MERCADINHO SAO JOSE", "OFICINA DO ZE ME"];

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

let memo: Lancamento[] | null = null;

export function gerarDemo(): Lancamento[] {
  if (memo) return memo;
  const r = rng(42);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const vendedores: { nome: string; cod: string; sup: string }[] = [];
  SUPERVISORES.forEach((sup) => {
    const n = 4 + Math.floor(r() * 5);
    for (let i = 0; i < n; i++)
      vendedores.push({ nome: `${pick(NOMES)} ${pick(SOBRENOMES)} ${pick(SOBRENOMES)}`, cod: String(1000000 + Math.floor(r() * 2000000)), sup });
  });
  const hoje = Date.now();
  const out: Lancamento[] = [];
  const fontes: [FonteKey, number][] = [["ind_ne", 0.45], ["pim_sp", 0.25], ["ind_sp", 0.18], ["vit_pim", 0.05], ["vit_ind", 0.03], ["adt_pim", 0.02], ["adt_ind", 0.02]];
  const sortearFonte = () => {
    let x = r();
    for (const [f, p] of fontes) if ((x -= p) <= 0) return f;
    return "ind_ne" as FonteKey;
  };
  for (let i = 0; i < 2200; i++) {
    const v = pick(vendedores);
    const fonte = sortearFonte();
    const ne = fonte === "ind_ne";
    const diasAtras = Math.floor(r() * 180);
    const iso = new Date(hoje - diasAtras * 86400000).toISOString().slice(0, 10);
    const x = r();
    let status: StatusKey;
    if (diasAtras < 12) status = x < 0.08 && ne ? "auditoria" : "programado";
    else if (ne) status = x < 0.86 ? "pago" : x < 0.91 ? "retido" : x < 0.96 ? "cancelado" : "estorno";
    else status = x < 0.6 ? "pago" : x < 0.9 ? "empresa" : x < 0.97 ? "repique" : "cancelado";
    const base = Math.round((90 + r() * 900) * 100) / 100;
    const pct = r() < 0.6 ? "100%" : "50%";
    const valor = pct === "50%" ? Math.round(base * 50) / 100 : base;
    const parc = (m: number): Parcela =>
      !ne || diasAtras < m * 30 ? "nao_prevista" : status === "pago" && r() < 0.88 ? "paga" : "pendente";
    out.push({
      id: `demo${i}`,
      fonte,
      contrato: ne ? `3010X${String(400000 + i).padStart(6, "0")}` : `3010V${String(70000 + i).padStart(6, "0")}001`,
      cliente: `${pick(NOMES)} ${pick(SOBRENOMES)}`,
      empresa: fonte === "pim_sp" || fonte === "vit_pim" ? pick(EMPRESAS) : "",
      cpf: ne ? `${Math.floor(100 + r() * 899)}.${Math.floor(100 + r() * 899)}.${Math.floor(100 + r() * 899)}-${Math.floor(10 + r() * 89)}` : "",
      vendedor: v.nome,
      codVendedor: v.cod,
      supervisor: v.sup,
      filial: ne ? pick(["AMELS MATRIZ", "CONCEITO", "VH CONCEITO"]) : pick(["SAO PAULO - NDI SP", "CAMPINAS - NDI SP", "SOROCABA - NDI SP"]),
      parcela: ne ? "1" : String(1 + Math.floor(r() * 4)),
      percentual: pct,
      valorBase: base,
      valor,
      valorPago: status === "pago" ? valor : 0,
      dataVenda: iso,
      mes: iso.slice(0, 7),
      dataPgto: status === "pago" ? iso : "",
      dataPrevista: status === "programado" ? new Date(hoje + 3 * 86400000).toISOString().slice(0, 10) : "",
      status,
      statusTexto: status.toUpperCase(),
      repique: status === "repique",
      parcela2: parc(1),
      parcela3: parc(2),
    });
  }
  memo = out.sort((a, b) => b.dataVenda.localeCompare(a.dataVenda));
  return memo;
}
