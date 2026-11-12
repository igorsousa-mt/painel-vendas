import Link from "next/link";
import type { Sessao } from "@/lib/auth";
import { encerrarSessao } from "@/lib/auth";
import { redirect } from "next/navigation";
import { LOGO, ICONE } from "./logos";

async function sair() {
  "use server";
  await encerrarSessao();
  redirect("/login");
}

export default function Topo({ sessao, ativo }: { sessao: Sessao; ativo: "painel" | "confirmacao" | "inadimplencia" | "producao" | "andamento" | "conferencia" | "usuarios" }) {
  return (
    <header className="topo">
      <div className="topo-in">
        <Link href="/" className="marca" aria-label="Amel's Conceito — início">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={LOGO} alt="Amel's Conceito" className="marca-logo" width={104} height={40} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ICONE} alt="" className="marca-icone" width={34} height={34} />
        </Link>
        <nav>
          <Link href="/" className={ativo === "painel" ? "ativo" : ""}>Pagamentos</Link>
          <Link href="/confirmacao" className={ativo === "confirmacao" ? "ativo" : ""}>Confirmação</Link>
          <Link href="/inadimplencia" className={ativo === "inadimplencia" ? "ativo" : ""}>Inadimplência</Link>
          <Link href="/producao" className={ativo === "producao" ? "ativo" : ""}>Produção</Link>
          <Link href="/andamento" className={ativo === "andamento" ? "ativo" : ""}>Em andamento</Link>
          {sessao.perfil === "master" && (
            <>
              <Link href="/conferencia" className={ativo === "conferencia" ? "ativo" : ""}>Controle de Relatórios</Link>
              <Link href="/admin/usuarios" className={ativo === "usuarios" ? "ativo" : ""}>Acessos</Link>
            </>
          )}
        </nav>
        <div className="usuario">
          <span className="quem">
            <b>{sessao.nome || sessao.login}</b> · {sessao.perfil === "master" ? "Master" : sessao.perfil === "gerente" ? "Gerente" : "Supervisor"}
          </span>
          <Link href="/senha" className="small" title="Trocar minha senha">Trocar senha</Link>
          <form action={sair}>
            <button className="btn-sair" type="submit" title="Sair">Sair</button>
          </form>
        </div>
      </div>
    </header>
  );
}
