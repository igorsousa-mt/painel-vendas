"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useTransition } from "react";
import MultiSelect from "./MultiSelect";

type Opcao = { valor: string; rotulo: string };

export default function FiltrosForm(props: {
  periodos: Opcao[];
  supervisores: Opcao[] | null; // null = não mostra (supervisor com 1 só)
  vendedores: Opcao[];
  status: Opcao[];
  periodoPadrao?: string; // o que vale quando nenhum período está marcado
  valores: { periodo: string | string[]; supervisor: string[]; vendedor: string[]; status: string[]; q: string; origem?: string[]; praca?: string[] };
  origens?: Opcao[]; // filtro de origem (ex. tela de Inadimplência)
  pracas?: Opcao[]; // filtro de praça (ex. tela de Adesões)
  rota?: string; // página que recebe os filtros (padrão: Pagamentos)
  rotuloStatus?: string;
  manter?: string[]; // parâmetros da URL que não estão no formulário e devem continuar (ex. "base")
  semStatus?: boolean; // esconde o filtro de status (ex. tela de Estornos)
}) {
  const router = useRouter();
  const sp = useSearchParams();
  const form = useRef<HTMLFormElement>(null);
  const [pendente, start] = useTransition();

  function enviar(mudou?: string) {
    const fd = new FormData(form.current!);
    const p = new URLSearchParams();
    for (const k of props.manter || ["fonte"]) {
      const x = sp.get(k);
      if (x) p.set(k, x);
    }
    // trocar os supervisores limpa os vendedores (a lista de vendedores depende deles)
    const antes = [...sp.getAll("supervisor")].sort().join("|");
    const agora = fd.getAll("supervisor").map(String).sort().join("|");
    const trocouSup = mudou === "supervisor" || antes !== agora;
    for (const [k, v] of fd.entries()) {
      if (trocouSup && k === "vendedor") continue;
      if (v) p.append(k, String(v));
    }
    start(() => router.push(`${props.rota || "/"}?${p.toString()}`));
  }

  const v = props.valores;
  const extra = !!props.origens || !!props.pracas;
  // a busca ocupa o que sobrar da linha
  const outros = (props.semStatus ? 2 : 3) + (props.origens ? 1 : 0) + (props.pracas ? 1 : 0) + (props.supervisores ? 1 : 0);
  const sobra = (extra ? 6 : 5) - outros;
  return (
    <form
      ref={form}
      className={extra ? "filtros filtros-prod" : "filtros"}
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
      style={{ opacity: pendente ? 0.6 : 1 }}
    >
      <div>
        <label>Período</label>
        <MultiSelect name="periodo" opcoes={props.periodos} marcados={([] as string[]).concat(v.periodo)} todos="Todos os períodos" nenhum={props.periodoPadrao} />
      </div>
      {props.pracas && (
        <div>
          <label>Praça</label>
          <MultiSelect name="praca" opcoes={props.pracas} marcados={v.praca || []} todos="Todas" />
        </div>
      )}
      {props.origens && (
        <div>
          <label>Origem</label>
          <MultiSelect name="origem" opcoes={props.origens} marcados={v.origem || []} todos="Todas" />
        </div>
      )}
      {props.supervisores && (
        <div>
          <label>Supervisor</label>
          <MultiSelect name="supervisor" opcoes={props.supervisores} marcados={v.supervisor} />
        </div>
      )}
      <div>
        <label>Vendedor</label>
        <MultiSelect name="vendedor" opcoes={props.vendedores} marcados={v.vendedor} vazio="Escolha um supervisor para listar os vendedores" />
      </div>
      {!props.semStatus && (
        <div>
          <label>{props.rotuloStatus || "Status"}</label>
          <MultiSelect name="status" opcoes={props.status} marcados={v.status} />
        </div>
      )}
      <div style={sobra > 1 ? { gridColumn: `span ${sobra}` } : undefined}>
        <label>Buscar</label>
        <input name="q" defaultValue={v.q} placeholder="Cliente, contrato, vendedor, empresa…" inputMode="search" />
      </div>
      <div className="acao">
        <button className="btn" type="submit" disabled={pendente}>{pendente ? "Filtrando…" : "Filtrar"}</button>
      </div>
    </form>
  );
}
