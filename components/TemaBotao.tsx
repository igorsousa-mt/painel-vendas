"use client";

import { useEffect, useState } from "react";

// Tema da tela: "sistema" (segue o celular/computador), "claro" ou "escuro".
// A escolha fica salva só neste navegador. O script em app/layout.tsx aplica antes de desenhar a página.
type Tema = "sistema" | "claro" | "escuro";
const ORDEM: Tema[] = ["sistema", "claro", "escuro"];
const ICONE: Record<Tema, string> = { sistema: "◐", claro: "☀", escuro: "☾" };
const NOME: Record<Tema, string> = { sistema: "igual ao sistema", claro: "claro", escuro: "escuro" };

function aplicar(t: Tema) {
  const el = document.documentElement;
  if (t === "sistema") el.removeAttribute("data-tema");
  else el.setAttribute("data-tema", t);
  try {
    if (t === "sistema") localStorage.removeItem("tema");
    else localStorage.setItem("tema", t);
  } catch {}
}

export default function TemaBotao() {
  const [tema, setTema] = useState<Tema>("sistema");
  useEffect(() => {
    const t = document.documentElement.getAttribute("data-tema");
    if (t === "claro" || t === "escuro") setTema(t);
  }, []);
  const proximo = ORDEM[(ORDEM.indexOf(tema) + 1) % ORDEM.length];
  return (
    <button
      type="button"
      className="btn-tema"
      title={`Tema: ${NOME[tema]} — clique para ${NOME[proximo]}`}
      aria-label={`Tema ${NOME[tema]}. Mudar para ${NOME[proximo]}`}
      onClick={() => {
        aplicar(proximo);
        setTema(proximo);
      }}
    >
      {ICONE[tema]}
    </button>
  );
}
