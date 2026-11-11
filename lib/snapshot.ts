import "server-only";
// "Fotografia" dos dados já montados, guardada no Vercel Blob (privado).
// Um servidor que acabou de ligar lê a fotografia (1–2 s) em vez de ler todas as planilhas do Google,
// e atualiza em segundo plano. Quem grava a fotografia é a atualização a cada 5 min (Vercel Cron).
// Sem Blob configurado (ex.: ambiente local), tudo aqui simplesmente não faz nada.
import { gzipSync, gunzipSync } from "node:zlib";

const ativo = () => !!(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
const caminho = (nome: string) => `painel/${nome}.json.gz`;

export async function salvarSnapshot(nome: string, dados: unknown) {
  if (!ativo()) return;
  try {
    const { put } = await import("@vercel/blob");
    const corpo = gzipSync(Buffer.from(JSON.stringify(dados)));
    await put(caminho(nome), corpo, { access: "private", allowOverwrite: true, addRandomSuffix: false, contentType: "application/gzip" });
  } catch (e) {
    console.error(`Falha gravando snapshot ${nome}:`, e);
  }
}

export async function lerSnapshot<T>(nome: string): Promise<T | null> {
  if (!ativo()) return null;
  try {
    const { get } = await import("@vercel/blob");
    const r = await get(caminho(nome), { access: "private", useCache: false });
    if (!r || r.statusCode !== 200) return null;
    const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
    return JSON.parse(gunzipSync(buf).toString("utf8")) as T;
  } catch (e) {
    console.error(`Falha lendo snapshot ${nome}:`, e);
    return null;
  }
}

/** Mantém a gravação viva depois da resposta (Vercel waitUntil); fora da Vercel só dispara. */
export function emSegundoPlano(p: Promise<unknown>) {
  import("@vercel/functions")
    .then(({ waitUntil }) => waitUntil(p))
    .catch(() => {});
}
