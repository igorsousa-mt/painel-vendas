// Acesso de demonstração (perfil "VENDEDOR DEMO" na aba Usuarios): mostra as vendas reais do vendedor configurado,
// mas com vendedor, supervisor, clientes, CPFs, contratos e valores trocados por dados fictícios.
// Serve para apresentar o painel (ex.: para os salões) sem expor ninguém. Os números mudam por item,
// mas são sempre os mesmos a cada acesso (o sorteio sai do próprio item).

export const VEND_DEMO = { nome: "CARLOS EDUARDO MENDES", cod: "1234567", sup: "EQUIPE DEMONSTRACAO" };

const NOMES = ["ANA", "BRUNO", "CARLA", "DIEGO", "ELISA", "FABIO", "GABRIELA", "HUGO", "IARA", "JOAO", "KAREN", "LUCAS", "MARIANA", "NATAN", "OLGA", "PAULO", "RAQUEL", "SERGIO", "TAIS", "VITOR", "BEATRIZ", "RAFAEL", "JULIANA", "MARCOS"];
const SOBRENOMES = ["SILVA", "SOUZA", "OLIVEIRA", "LIMA", "PEREIRA", "COSTA", "ALVES", "RODRIGUES", "FERREIRA", "GOMES", "MARTINS", "ARAUJO", "BARBOSA", "CARDOSO", "ROCHA"];
const EMPRESAS = ["PADARIA BOM GOSTO LTDA", "TRANSPORTES RIO AZUL", "CLINICA VIDA PLENA", "MERCADINHO SAO JOSE", "OFICINA DO ZE ME", "STUDIO BELEZA PURA", "ACADEMIA CORPO EM FORMA", "PAPELARIA ESTRELA"];

function hash(s: string) {
  let x = 5381;
  for (let i = 0; i < s.length; i++) x = (Math.imul(x, 33) ^ s.charCodeAt(i)) >>> 0;
  return x;
}
const sorteio = (s: string) => {
  let x = hash(s) || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
};

const nomeFake = (orig: string) => {
  if (!orig.trim()) return orig;
  const r = sorteio("n" + orig);
  const p = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  return `${p(NOMES)} ${p(SOBRENOMES)} ${p(SOBRENOMES)}`;
};
const empresaFake = (orig: string) => (orig.trim() ? EMPRESAS[hash("e" + orig) % EMPRESAS.length] : orig);
/** troca cada dígito mantendo o formato (letras, pontos, traços e tamanho continuam iguais) */
const codFake = (orig: string) => {
  if (!orig) return orig;
  const r = sorteio("c" + orig);
  return orig.replace(/\d/g, () => String(Math.floor(r() * 10)));
};
const valorFake = (v: number, chave: string) => Math.round(v * (0.6 + sorteio("v" + chave)() * 0.8) * 100) / 100;

const NOME = new Set(["cliente", "nome", "usuario", "beneficiario"]);
const CODIGO = new Set(["contrato", "codigo", "proposta", "repiqueDe", "anterior", "codUsuario", "cpf"]);
const VALOR = new Set(["valor", "valorBase", "valorPago", "vlPagoPlan", "valorParcela", "recebido", "emAberto", "comissaoTravada", "perdaVend", "base"]);

/** Uma linha qualquer das telas do vendedor (pagamentos, produção, confirmação, inadimplência, auditoria). */
export function mascarar<T>(item: T, chave = ""): T {
  if (Array.isArray(item)) return item.map((x, i) => mascarar(x, chave + i)) as T;
  if (!item || typeof item !== "object") return item;
  const o = item as Record<string, unknown>;
  // todos os valores do mesmo item mudam na mesma proporção (o % de comissão continua batendo)
  const k = chave || String(o.id ?? o.contrato ?? o.codigo ?? o.proposta ?? JSON.stringify(o).slice(0, 80));
  const out: Record<string, unknown> = {};
  for (const [c, v] of Object.entries(o)) {
    if (c === "vendedor" && typeof v === "string") out[c] = v ? VEND_DEMO.nome : v;
    else if ((c === "codVendedor" || c === "cod") && typeof v === "string") out[c] = v ? VEND_DEMO.cod : v;
    else if (c === "supervisor" && typeof v === "string") out[c] = v ? VEND_DEMO.sup : v;
    else if (c === "empresa" && typeof v === "string") out[c] = empresaFake(v);
    else if (NOME.has(c) && typeof v === "string") out[c] = nomeFake(v);
    else if (CODIGO.has(c) && typeof v === "string") out[c] = codFake(v);
    else if (c === "obs" && typeof v === "string") out[c] = "";
    else if (VALOR.has(c) && typeof v === "number") out[c] = valorFake(v, k);
    else if (v && typeof v === "object") out[c] = mascarar(v, k + c);
    else out[c] = v;
  }
  // as contas da tela que procuram o contrato original (ex.: % do vendedor na inadimplência) usam _orig
  if (typeof o.codigo === "string") out._orig = o.codigo;
  return out as T;
}
