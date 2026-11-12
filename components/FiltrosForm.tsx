"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useTransition } from "react";

type Opcao = { valor: string; rotulo: string };

export default function FiltrosForm(props: {
  periodos: Opcao[];
  supervisores: Opcao[] | null; // null = não mostra (supervisor com 1 só)
  vendedores: Opcao[];
  status: Opcao[];
  valores: { periodo: string; supervisor: string; vendedor: string; status: string; q: string; origem?: string };
  origens?: Opcao[]; // filtro de origem (ex. tela de Inadimplência)
  rota?: string; // página que recebe os filtros (padrão: Pagamentos)
  rotuloStatus?: string;
  manter?: string[]; // parâmetros da URL que não estão no formulário e devem continuar (ex. "base")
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
    for (const [k, v] of fd.entries()) {
      // trocar supervisor limpa vendedor
      if (mudou === "supervisor" && k === "vendedor") continue;
      if (v) p.set(k, String(v));
    }
    start(() => router.push(`${props.rota || "/"}?${p.toString()}`));
  }

  const v = props.valores;
  return (
    <form
      ref={form}
      className={props.origens ? "filtros filtros-prod" : "filtros"}
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
      style={{ opacity: pendente ? 0.6 : 1 }}
    >
      <div>
        <label>Período</label>
        <select name="periodo" defaultValue={v.periodo} onChange={() => enviar()}>
          {props.periodos.map((o) => (
            <option key={o.valor} value={o.valor}>{o.rotulo}</option>
          ))}
        </select>
      </div>
      {props.origens && (
        <div>
          <label>Origem</label>
          <select name="origem" defaultValue={v.origem || ""} onChange={() => enviar()}>
            <option value="">Todas</option>
            {props.origens.map((o) => (
              <option key={o.valor} value={o.valor}>{o.rotulo}</option>
            ))}
          </select>
        </div>
      )}
      {props.supervisores && (
        <div>
          <label>Supervisor</label>
          <select name="supervisor" defaultValue={v.supervisor} onChange={() => enviar("supervisor")}>
            <option value="">Todos</option>
            {props.supervisores.map((o) => (
              <option key={o.valor} value={o.valor}>{o.rotulo}</option>
            ))}
          </select>
        </div>
      )}
      <div>
        <label>Vendedor</label>
        <select name="vendedor" defaultValue={v.vendedor} onChange={() => enviar()}>
          <option value="">{props.vendedores.length ? "Todos" : "Todos (escolha um supervisor para listar)"}</option>
          {props.vendedores.map((o) => (
            <option key={o.valor} value={o.valor}>{o.rotulo}</option>
          ))}
        </select>
      </div>
      <div>
        <label>{props.rotuloStatus || "Status"}</label>
        <select name="status" defaultValue={v.status} onChange={() => enviar()}>
          <option value="">Todos</option>
          {props.status.map((o) => (
            <option key={o.valor} value={o.valor}>{o.rotulo}</option>
          ))}
        </select>
      </div>
      <div style={props.supervisores ? undefined : { gridColumn: "span 2" }}>
        <label>Buscar</label>
        <input name="q" defaultValue={v.q} placeholder="Cliente, contrato, vendedor, empresa…" inputMode="search" />
      </div>
      <div className="acao">
        <button className="btn" type="submit" disabled={pendente}>{pendente ? "Filtrando…" : "Filtrar"}</button>
      </div>
    </form>
  );
}
