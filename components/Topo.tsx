import Link from "next/link";
import type { Sessao } from "@/lib/auth";
import { encerrarSessao, podeVer, nomePerfil } from "@/lib/auth";
import { redirect } from "next/navigation";
import { LOGO, ICONE } from "./logos";
import TemaBotao from "./TemaBotao";

async function sair() {
  "use server";
  await encerrarSessao();
  redirect("/login");
}

export default function Topo({ sessao, ativo }: { sessao: Sessao; ativo: "painel" | "confirmacao" | "inadimplencia" | "producao" | "andamento" | "auditoria" | "conferencia" | "usuarios" }) {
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
          {podeVer(sessao, "pagamentos") && <Link href="/" className={ativo === "painel" ? "ativo" : ""}>Pagamentos</Link>}
          {podeVer(sessao, "producao") && <Link href="/producao" className={ativo === "producao" ? "ativo" : ""}>Produção</Link>}
          {podeVer(sessao, "confirmacao") && <Link href="/confirmacao/indice" className={ativo === "confirmacao" ? "ativo" : ""}>Confirmação</Link>}
          {podeVer(sessao, "inadimplencia") && <Link href="/inadimplencia" className={ativo === "inadimplencia" ? "ativo" : ""}>Inadimplência</Link>}
          {podeVer(sessao, "andamento") && <Link href="/andamento" className={ativo === "andamento" ? "ativo" : ""}>Em andamento</Link>}
          {podeVer(sessao, "auditoria") && <Link href="/auditoria" className={ativo === "auditoria" ? "ativo" : ""}>Auditoria</Link>}
          {podeVer(sessao, "conferencia") && <Link href="/conferencia" className={ativo === "conferencia" ? "ativo" : ""}>Controle de Relatórios</Link>}
          {podeVer(sessao, "acessos") && <Link href="/admin/usuarios" className={ativo === "usuarios" ? "ativo" : ""}>Acessos</Link>}
        </nav>
        <div className="usuario">
          <span className="quem">
            <b>{sessao.nome || sessao.login}</b> · {nomePerfil(sessao.perfil)}
          </span>
          <TemaBotao />
          <Link href="/senha" className="small" title="Trocar minha senha">Trocar senha</Link>
          <form action={sair}>
            <button className="btn-sair" type="submit" title="Sair">Sair</button>
          </form>
        </div>
      </div>
    </header>
  );
}
