import Link from "next/link";
import type { Sessao } from "@/lib/auth";
import { encerrarSessao, podeVer, nomePerfil } from "@/lib/auth";
import { redirect } from "next/navigation";
import { ICONE } from "./logos";
import TemaBotao from "./TemaBotao";
import MenuUsuario from "./MenuUsuario";

async function sair() {
  "use server";
  await encerrarSessao();
  redirect("/login");
}

export default function Topo({ sessao, ativo }: { sessao: Sessao; ativo: "painel" | "confirmacao" | "inadimplencia" | "producao" | "andamento" | "auditoria" | "estornos" | "conferencia" | "usuarios" }) {
  return (
    <header className="topo">
      <div className="topo-in">
        <Link href="/" className="marca" aria-label="Amel's Conceito — início">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={ICONE} alt="Amel's Conceito" className="marca-icone" width={40} height={40} />
        </Link>
        <nav>
          {podeVer(sessao, "pagamentos") && <Link href="/" className={ativo === "painel" ? "ativo" : ""}>Adesões</Link>}
          {podeVer(sessao, "producao") && <Link href="/producao" className={ativo === "producao" ? "ativo" : ""}>Produção</Link>}
          {podeVer(sessao, "confirmacao") && <Link href="/confirmacao/indice" className={ativo === "confirmacao" ? "ativo" : ""}>Confirmação</Link>}
          {podeVer(sessao, "inadimplencia") && <Link href="/inadimplencia" className={ativo === "inadimplencia" ? "ativo" : ""}>Inadimplência</Link>}
          {podeVer(sessao, "andamento") && <Link href="/andamento" className={ativo === "andamento" ? "ativo" : ""}>Em andamento</Link>}
          {podeVer(sessao, "auditoria") && <Link href="/auditoria" className={ativo === "auditoria" ? "ativo" : ""}>Auditoria</Link>}
          {podeVer(sessao, "estornos") && <Link href="/estornos" className={ativo === "estornos" ? "ativo" : ""}>Estornos</Link>}
          {podeVer(sessao, "conferencia") && <Link href="/conferencia" className={ativo === "conferencia" ? "ativo" : ""}>Controle de Relatórios</Link>}
          {podeVer(sessao, "acessos") && <Link href="/admin/usuarios" className={ativo === "usuarios" ? "ativo" : ""}>Acessos</Link>}
        </nav>
        <div className="usuario">
          <TemaBotao />
          <MenuUsuario nome={sessao.nome || sessao.login} perfil={nomePerfil(sessao.perfil)} sair={sair} />
        </div>
      </div>
    </header>
  );
}
