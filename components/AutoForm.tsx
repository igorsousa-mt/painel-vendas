"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";

// Formulário de filtros: navega sem recarregar a página inteira e se envia sozinho quando um filtro muda.
export default function AutoForm({ children, className }: { children: React.ReactNode; className?: string }) {
  const router = useRouter();
  const [pendente, start] = useTransition();
  const enviar = (form: HTMLFormElement) => {
    const p = new URLSearchParams();
    for (const [k, v] of new FormData(form).entries()) if (v) p.append(k, String(v));
    start(() => router.push(`${window.location.pathname}?${p}`));
  };
  return (
    <form
      className={className}
      style={{ opacity: pendente ? 0.6 : 1 }}
      onSubmit={(e) => {
        e.preventDefault();
        enviar(e.currentTarget);
      }}
      onChange={(e) => {
        if ((e.target as HTMLElement).tagName === "SELECT") enviar(e.currentTarget);
      }}
    >
      {children}
    </form>
  );
}
