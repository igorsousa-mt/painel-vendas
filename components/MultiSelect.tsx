"use client";
// Campo de filtro com várias opções marcáveis (vai no formulário como name=valor repetido).
// Listas longas (supervisor, vendedor…) ganham uma busca por nome dentro do painel.
import { useEffect, useRef, useState } from "react";

const BUSCA_A_PARTIR = 10; // mostra a busca quando há mais opções que isso
const MAX_SEM_BUSCA = 300; // acima disso, sem texto na busca, lista só os marcados
const sem = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();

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
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDetailsElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const comBusca = /sup|vend/i.test(name) && opcoes.length > BUSCA_A_PARTIR; // só nos filtros de supervisor e vendedor
  const termo = sem(q.trim());
  const achados = termo ? opcoes.filter((o) => sem(o.rotulo).includes(termo) || sem(o.valor).includes(termo)) : opcoes;
  const muitas = !termo && opcoes.length > MAX_SEM_BUSCA;
  const visiveis = muitas ? opcoes.filter((o) => sel.includes(o.valor)) : achados;
  const naTela = new Set(visiveis.map((o) => o.valor));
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
    <details
      className="multi"
      ref={ref}
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open && comBusca) setTimeout(() => campo.current?.focus(), 0);
        else setQ("");
      }}
    >
      <summary title={sel.map((v) => opcoes.find((o) => o.valor === v)?.rotulo || v).join(", ")}>{resumo}</summary>
      <div className="multi-painel">
        {comBusca && (
          <input
            ref={campo}
            type="search"
            className="multi-busca"
            placeholder="Buscar pelo nome…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault(); // Enter na busca não envia o filtro; marca o único achado
                if (termo && achados.length === 1) troca(achados[0].valor);
              }
            }}
          />
        )}
        <div className="multi-acoes">
          {opcoes.length > 0 && !muitas && (
            <button type="button" onClick={() => setSel((s) => [...new Set([...s, ...achados.map((o) => o.valor)])])}>
              {termo ? "Marcar achados" : "Marcar todos"}
            </button>
          )}
          <button type="button" onClick={() => setSel([])}>Limpar</button>
        </div>
        {!opcoes.length && <div className="muted small" style={{ padding: "6px 8px", whiteSpace: "normal" }}>{vazio || "Nada para escolher"}</div>}
        {muitas && <div className="muted small" style={{ padding: "6px 8px", whiteSpace: "normal" }}>Digite para buscar entre {opcoes.length.toLocaleString("pt-BR")} nomes</div>}
        {termo && !achados.length && <div className="muted small" style={{ padding: "6px 8px", whiteSpace: "normal" }}>Nenhum nome com “{q.trim()}”</div>}
        {/* marcados que a busca escondeu continuam indo no formulário */}
        {sel.filter((v) => !naTela.has(v)).map((v) => <input key={"h" + v} type="hidden" name={name} value={v} />)}
        {visiveis.map((o) => (
          <label key={o.valor}>
            <input type="checkbox" name={name} value={o.valor} checked={sel.includes(o.valor)} onChange={() => troca(o.valor)} />
            {o.rotulo}
          </label>
        ))}
      </div>
    </details>
  );
}
