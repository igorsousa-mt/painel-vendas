"use client";
// Campo de filtro com várias opções marcáveis (vai no formulário como name=valor repetido).
import { useEffect, useRef, useState } from "react";

export default function MultiSelect({
  name,
  opcoes,
  marcados,
  todos = "Todos",
  vazio,
  nenhum,
}: {
  name: string;
  opcoes: { valor: string; rotulo: string }[];
  marcados: string[];
  todos?: string;
  vazio?: string; // texto quando não há opções para listar
  nenhum?: string; // texto quando nada está marcado (padrão: o mesmo de "todos")
}) {
  const [sel, setSel] = useState<string[]>(marcados);
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => setSel(marcados), [marcados.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const fora = (e: MouseEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    document.addEventListener("click", fora);
    return () => document.removeEventListener("click", fora);
  }, []);
  const troca = (v: string) => setSel((s) => (s.includes(v) ? s.filter((x) => x !== v) : [...s, v]));
  const resumo =
    sel.length === 0
      ? nenhum ?? todos
      : sel.length === opcoes.length
        ? todos
      : sel.length === 1
        ? opcoes.find((o) => o.valor === sel[0])?.rotulo || sel[0]
        : `${sel.length} selecionados`;
  return (
    <details className="multi" ref={ref}>
      <summary title={sel.map((v) => opcoes.find((o) => o.valor === v)?.rotulo || v).join(", ")}>{resumo}</summary>
      <div className="multi-painel">
        <div className="multi-acoes">
          {opcoes.length > 0 && <button type="button" onClick={() => setSel(opcoes.map((o) => o.valor))}>Marcar todos</button>}
          <button type="button" onClick={() => setSel([])}>Limpar</button>
        </div>
        {!opcoes.length && <div className="muted small" style={{ padding: "6px 8px", whiteSpace: "normal" }}>{vazio || "Nada para escolher"}</div>}
        {opcoes.map((o) => (
          <label key={o.valor}>
            <input type="checkbox" name={name} value={o.valor} checked={sel.includes(o.valor)} onChange={() => troca(o.valor)} />
            {o.rotulo}
          </label>
        ))}
      </div>
    </details>
  );
}
