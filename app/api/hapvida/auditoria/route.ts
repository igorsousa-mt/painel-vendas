import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { batchGet, batchUpdateDigitado, copiarFormatoLinha, garantirLinhas, lerFormulas, semFiltro } from "@/lib/sheets";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Recebe os orçamentos exportados do portal (robô hapvida-auditoria) e grava na aba BASE AUDITORIA:
// - orçamento novo (e que não esteja CANCELADO / EM DIGITAÇÃO) → nova linha no fim, com as fórmulas de X, Y e Z;
// - orçamento que já está na planilha → só atualiza as colunas do portal (A–Q) que mudaram (normalmente o STATUS).
// As colunas de R em diante (preenchidas pela auditoria) nunca são alteradas.
// { linhas: string[17][], inserir?: boolean (padrão true), simular?: boolean }
const COLS = "ABCDEFGHIJKLMNOPQ";
const IGNORAR = /^(CANCELADO|EM DIGITA)/i;
// compara sem se importar com formatação (R$, pontos, zeros à esquerda, acentos)
const norm = (v: unknown) => {
  let s = String(v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/R\$|\s+/g, "");
  if (/^[\d.]*,\d{1,2}$/.test(s)) return String(Number(s.replace(/\./g, "").replace(",", "."))); // valor: 453,6 = R$ 453,60
  if (/^[\d.,]+$/.test(s)) s = s.replace(/\./g, "").replace(/^0+(?=\d)/, "");
  return s;
};

export async function POST(req: Request) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!config.hapvidaToken || token !== config.hapvidaToken) return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const body = await req.json();
  const linhas: string[][] = Array.isArray(body?.linhas) ? body.linhas : [];
  if (!linhas.length) return NextResponse.json({ ok: true, novos: 0, atualizados: 0 });
  const inserir = body.inserir !== false;
  const id = config.auditoriaSheetId;
  const aba = config.abaAuditoria;
  try {
    const [atuais] = await batchGet(id, [`'${aba}'!A2:Q`]);
    const linhaDe = new Map<string, number>(); // nº do orçamento → linha da planilha (1-based)
    atuais.forEach((r, i) => { const n = String(r[0] || "").replace(/\D/g, ""); if (n && !linhaDe.has(n)) linhaDe.set(n, i + 2); });
    let ultima = atuais.length + 1; // última linha com dados

    const atualizacoes: { range: string; values: string[][] }[] = [];
    const mudancas: string[] = [];
    const outras: string[] = [];
    const novas: string[][] = [];
    const vistos = new Set<string>();
    for (const l of linhas) {
      const v = Array.from({ length: 17 }, (_, i) => String(l[i] ?? "").trim());
      const n = v[0].replace(/\D/g, "");
      if (!n || vistos.has(n)) continue;
      vistos.add(n);
      const lin = linhaDe.get(n);
      if (lin) {
        const atual = atuais[lin - 2] || [];
        for (let c = 1; c < 17; c++) {
          if (!v[c] || norm(v[c]) === norm(atual[c])) continue; // vazio no portal não apaga o que está na planilha
          atualizacoes.push({ range: `'${aba}'!${COLS[c]}${lin}`, values: [[v[c]]] });
          if (c === 9) mudancas.push(`${n}: ${atual[c] || "(vazio)"} → ${v[c]}`);
          // sem dados pessoais (o log do robô é público): só o orçamento e a coluna
          else outras.push(`${n}:${COLS[c]}`);
        }
      } else if (inserir && !IGNORAR.test(v[9])) {
        // valor no mesmo formato das linhas antigas ("R$ 1.509,24")
        if (/^[\d.]*,\d{1,2}$/.test(v[12])) v[12] = `R$ ${Number(v[12].replace(/\./g, "").replace(",", ".")).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        novas.push(v);
      }
    }

    let primeiraNova = 0;
    if (!body.simular) {
      await batchUpdateDigitado(id, atualizacoes);
      if (novas.length) {
        // fórmulas de X, Y e Z: as mesmas da última linha, trocando o número da linha
        const [modelo = []] = await lerFormulas(id, `'${aba}'!X${ultima}:Z${ultima}`);
        primeiraNova = ultima + 1;
        await garantirLinhas(id, aba, ultima + novas.length);
        // com filtro ativo o Google recusa copiar a formatação: tira o filtro, copia e devolve o filtro como estava
        // (se ainda assim falhar, segue: a formatação é só estética e não pode travar a inclusão)
        await semFiltro(id, aba, ultima + novas.length, () => copiarFormatoLinha(id, aba, ultima, primeiraNova, ultima + novas.length))
          .catch((e) => console.warn("formato não copiado:", String(e).slice(0, 200)));
        const dados = novas.map((v, i) => {
          const r = primeiraNova + i;
          const padrao = [`=VLOOKUP(C${r};VENDEDORES!A:C;3;0)`, `=VLOOKUP(C${r};VENDEDORES!A:D;4;0)`, `="ABAIXO DE 85%"`];
          const xyz = [0, 1, 2].map((k) => (String(modelo[k] ?? "").startsWith("=") ? String(modelo[k]).replace(new RegExp(`([A-Z]+)${ultima}(?!\\d)`, "g"), `$1${r}`) : padrao[k]));
          return { range: `'${aba}'!A${r}:Z${r}`, values: [[...v, "", "", "", "", "", "", ...xyz]] };
        });
        // R–W ficam vazias (a auditoria preenche); grava A–Q e X–Z separado para não mexer em R–W
        await batchUpdateDigitado(id, dados.flatMap((d, i) => {
          const r = primeiraNova + i;
          return [{ range: `'${aba}'!A${r}:Q${r}`, values: [d.values[0].slice(0, 17)] }, { range: `'${aba}'!X${r}:Z${r}`, values: [d.values[0].slice(23)] }];
        }));
        ultima += novas.length;
      }
    }
    return NextResponse.json({ ok: true, simulado: !!body.simular, novos: novas.length, celulasAtualizadas: atualizacoes.length, statusMudou: mudancas, outrasMudancas: outras, novosLista: novas.map((v) => `${v[0]} · envio ${v[10]} · ${v[9]}`), primeiraNova });
  } catch (e) {
    console.error("Falha gravando auditoria:", e);
    return NextResponse.json({ erro: String(e) }, { status: 500 });
  }
}
