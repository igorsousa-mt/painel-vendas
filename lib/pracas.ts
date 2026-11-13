// Praças: um nome padrão para todas as telas, no formato "Natal (276)".
// Cada planilha/portal escreve a praça de um jeito ("AMELS NATAL", "SP CAPITAL", "SÃO PAULO CAPITAL"...):
// todos os jeitos conhecidos apontam para o código da praça.

/** código → nome mostrado, na ordem das listas */
export const PRACAS: [string, string][] = [
  ["156", "Matriz"], ["9876", "VH Amels"], ["276", "Natal"], ["2762", "Belém"], ["2764", "Parauapebas"], ["2765", "São Luís"],
  ["2766", "Teresina"], ["2767", "João Pessoa"], ["2769", "Mossoró"], ["2771", "Campina Grande"], ["7452", "Recife"],
  ["1A58", "Minas Gerais"], ["1A5A", "NDI Minas Gerais"], ["47AA", "Manaus"], ["49A8", "Goiânia"], ["194A", "Ribeirão Preto"],
  ["735", "Conceito"], ["1061", "Juazeiro"], ["9050", "VH Conceito"], ["0241", "SP Capital"], ["9172", "Plenitude"],
];

const semAcento = (s: string) =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
const semZero = (s: string) => semAcento(s).replace(/^0+/, "");

// outros nomes da mesma praça (sem acento, maiúsculas)
const APELIDOS: Record<string, string> = {
  "AMELS MATRIZ": "156", MATRIZ: "156",
  "AMELS MATRIZ 9876": "9876", "VH AMELS": "9876",
  "AMELS NATAL": "276", NATAL: "276",
  "AMELS BELEM": "2762", BELEM: "2762",
  "AMELS PARAUAPEBAS": "2764", PARAUAPEBAS: "2764",
  "AMELS SAO LUIS": "2765", "SAO LUIS": "2765",
  "AMELS TERESINA": "2766", TERESINA: "2766",
  "AMELS JOAO PESSOA": "2767", "JOAO PESSOA": "2767",
  "AMELS MOSSORO": "2769", MOSSORO: "2769",
  "AMELS CAMPINA GRANDE": "2771", "CAMPINA GRANDE": "2771",
  "AMELS RECIFE": "7452", RECIFE: "7452",
  "MINAS GERAIS": "1A58", "BELO HORIZONTE HAP": "1A58", "BELO HORIZONTE": "1A58",
  "NDI MINAS GERAIS": "1A5A", "BELO HORIZONTE NDI": "1A5A",
  MANAUS: "47AA", "AMELS MANAUS": "47AA",
  GOIANIA: "49A8", "AMELS GOIANIA": "49A8",
  "RIBEIRAO PRETO": "194A", "SAO PAULO INTERIOR": "194A", "SP INTERIOR": "194A",
  CONCEITO: "735",
  "CONCEITO 9050": "9050", "VH CONCEITO": "9050",
  JUAZEIRO: "1061",
  "SP CAPITAL": "0241", "SAO PAULO CAPITAL": "0241",
  PLENITUDE: "9172",
};
// praças sem código no portal (só na base de produção)
const SEM_CODIGO: Record<string, string> = {};

const porCodigo = new Map(PRACAS.map(([c, n]) => [semZero(c), [c, n] as [string, string]]));

/** Código da praça a partir do código ou de qualquer nome conhecido ("" se não reconhecer). */
export function codigoPraca(nomeOuCodigo: string): string {
  const t = semAcento(nomeOuCodigo);
  const p = porCodigo.get(semZero(t)) || porCodigo.get(semZero(APELIDOS[t] || ""));
  return p ? p[0] : "";
}

const titulo = (s: string) => s.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** Nome padrão: "Natal (276)"; o que não reconhecer sai como veio, só com as maiúsculas arrumadas. */
export function rotuloPraca(nomeOuCodigo: string): string {
  const c = codigoPraca(nomeOuCodigo);
  if (c) return `${porCodigo.get(semZero(c))![1]} (${c})`;
  return SEM_CODIGO[semAcento(nomeOuCodigo)] || titulo(String(nomeOuCodigo || "").trim());
}

/** Para ordenar listas de praças na mesma ordem em todas as telas (as sem código vão para o fim, em ordem alfabética). */
export function ordemPraca(a: string, b: string) {
  const ia = PRACAS.findIndex(([c]) => c === codigoPraca(a));
  const ib = PRACAS.findIndex(([c]) => c === codigoPraca(b));
  return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || rotuloPraca(a).localeCompare(rotuloPraca(b));
}
