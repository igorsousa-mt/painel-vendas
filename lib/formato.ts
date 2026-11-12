export const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

export const brlCurto = (n: number) =>
  n >= 1_000_000
    ? `R$ ${(n / 1_000_000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mi`
    : n >= 10_000
      ? `R$ ${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`
      : brl(n);

export const int = (n: number) => n.toLocaleString("pt-BR");

export const dataBR = (iso: string) => (iso ? iso.split("-").reverse().join("/") : "—");

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
export const mesBR = (ym: string) => {
  const [y, m] = ym.split("-");
  return `${MESES[Number(m) - 1]}/${y}`;
};

export const titulo = (s: string) =>
  s.toLowerCase().replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Dos|Das|E)\b/g, (x) => x.toLowerCase());

export const mascararCpf = (cpf: string) => {
  // a planilha às vezes perde os zeros do começo (CPF com 9 ou 10 dígitos): completa antes de mascarar
  const d = cpf.replace(/\D/g, "");
  const c = d.length >= 8 && d.length <= 11 ? d.padStart(11, "0") : "";
  return c ? `***.${c.slice(3, 6)}.${c.slice(6, 9)}-**` : d ? "***" : "";
};
