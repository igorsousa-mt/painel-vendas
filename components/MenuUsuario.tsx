"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

// Menu do usuário no topo: nome + perfil; abre com Trocar senha e Sair.
// Fecha ao clicar fora, ao apertar Esc ou ao escolher uma opção.
export default function MenuUsuario({ nome, perfil, sair }: { nome: string; perfil: string; sair: () => Promise<void> }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const fora = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current) ref.current.open = false;
    };
    document.addEventListener("click", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("click", fora);
      document.removeEventListener("keydown", esc);
    };
  }, []);
  const inicial = (nome.trim()[0] || "?").toUpperCase();
  return (
    <details className="menu-usuario" ref={ref}>
      <summary title={`${nome} · ${perfil}`}>
        <span className="avatar">{inicial}</span>
        <span className="mu-nome">
          <b>{nome}</b>
          <small>{perfil}</small>
        </span>
        <span className="mu-seta" aria-hidden>▾</span>
      </summary>
      <div className="mu-painel">
        <div className="mu-quem">
          <b>{nome}</b>
          <small>{perfil}</small>
        </div>
        <Link href="/senha" onClick={() => ref.current && (ref.current.open = false)}>Trocar senha</Link>
        <form action={sair}>
          <button type="submit" className="mu-sair">Sair</button>
        </form>
      </div>
    </details>
  );
}
