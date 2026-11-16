import { NextResponse } from "next/server";
import { getSessao } from "@/lib/auth";
import { diagnosticoNibo } from "@/lib/nibo";
import { semCpfNaAba } from "@/lib/vendedores";

export const dynamic = "force-dynamic";

// Diagnóstico da ligação com o Nibo (só master). Não mostra CPFs.
export async function GET() {
  const s = await getSessao();
  if (!s || s.perfil !== "master") return NextResponse.json({ erro: "não autorizado" }, { status: 401 });
  const [formato, faltam] = await Promise.all([diagnosticoNibo(), semCpfNaAba()]);
  const resumo = {
    vendedoresSemCpfNaAba: faltam.faltam.length,
    achadosNoNibo: faltam.faltam.filter((f) => f.nibo === "achou").length,
    nomeRepetidoNoNibo: faltam.faltam.filter((f) => f.nibo === "repetido").length,
    naoAchados: faltam.faltam.filter((f) => f.nibo === "nao_achou").map((f) => f.nome).sort(),
    funcionariosNibo: faltam.funcionariosNibo,
    comCpfNibo: faltam.comCpfNibo,
    erros: faltam.erros,
  };
  return NextResponse.json({ formato, resumo });
}
