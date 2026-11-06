import Link from "next/link";
import type { Sessao } from "@/lib/auth";
import { encerrarSessao } from "@/lib/auth";
import { redirect } from "next/navigation";

async function sair() {
  "use server";
  await encerrarSessao();
  redirect("/login");
}

export default function Topo({ sessao, ativo }: { sessao: Sessao; ativo: "painel" | "producao" | "andamento" | "conferencia" | "usuarios" }) {
  return (
    <header className="topo">
      <div className="topo-in">
        <Link href="/" className="marca">
          AMELS <span>· Vendas</span>
        </Link>
        <nav>
          <Link href="/" className={ativo === "painel" ? "ativo" : ""}>Pagamentos</Link>
          <Link href="/producao" className={ativo === "producao" ? "ativo" : ""}>Produção</Link>
          <Link href="/andamento" className={ativo === "andamento" ? "ativo" : ""}>Em andamento</Link>
          <Link href="/conferencia" className={ativo === "conferencia" ? "ativo" : ""}>Conferência</Link>
          {sessao.perfil === "master" && (
            <Link href="/admin/usuarios" className={ativo === "usuarios" ? "ativo" : ""}>Acessos</Link>
          )}
        </nav>
        <div className="usuario">
          <span className="quem">
            <b>{sessao.nome || sessao.login}</b> · {sessao.perfil === "master" ? "Master" : "Supervisor"}
          </span>
          <form action={sair}>
            <button className="btn-sair" type="submit">Sair</button>
          </form>
        </div>
      </div>
    </header>
  );
}
