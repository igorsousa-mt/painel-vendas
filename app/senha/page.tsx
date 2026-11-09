import Link from "next/link";
import { redirect } from "next/navigation";
import { LOGO } from "@/components/logos";
import { getSessao, trocarMinhaSenha } from "@/lib/auth";

export const dynamic = "force-dynamic";

async function trocar(formData: FormData) {
  "use server";
  const s = await getSessao();
  if (!s) redirect("/login");
  const atual = String(formData.get("atual") || "");
  const nova = String(formData.get("nova") || "");
  const conf = String(formData.get("conf") || "");
  if (nova !== conf) redirect(`/senha?erro=${encodeURIComponent("A confirmação não confere com a nova senha.")}`);
  const erro = await trocarMinhaSenha(s.login, atual, nova);
  if (erro) redirect(`/senha?erro=${encodeURIComponent(erro)}`);
  redirect("/?senha=ok");
}

export default async function SenhaPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  const s = await getSessao();
  if (!s) redirect("/login");
  const { erro } = await searchParams;
  const primeiro = s.trocarSenha;
  return (
    <div className="login-pg">
      <div className="card login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOGO} alt="Amel's Conceito" className="login-logo" width={187} height={72} />
        <h1>{primeiro ? "Crie sua senha" : "Trocar senha"}</h1>
        <p className="muted small" style={{ marginTop: 0, marginBottom: 20 }}>
          {primeiro
            ? `Olá, ${s.nome || s.login}! Como é seu primeiro acesso, troque a senha provisória por uma só sua.`
            : "Digite a senha atual e escolha a nova."}
        </p>
        {erro && <div className="aviso erro">{erro}</div>}
        <form action={trocar} className="form">
          <div className="campo">
            <label htmlFor="atual">{primeiro ? "Senha provisória" : "Senha atual"}</label>
            <input id="atual" name="atual" type="password" autoComplete="current-password" required />
          </div>
          <div className="campo">
            <label htmlFor="nova">Nova senha (mínimo 6 caracteres)</label>
            <input id="nova" name="nova" type="password" autoComplete="new-password" minLength={6} required />
          </div>
          <div className="campo">
            <label htmlFor="conf">Repita a nova senha</label>
            <input id="conf" name="conf" type="password" autoComplete="new-password" minLength={6} required />
          </div>
          <button className="btn" type="submit">Salvar senha</button>
        </form>
        {!primeiro && (
          <p className="small" style={{ marginTop: 16, textAlign: "center" }}>
            <Link href="/">Voltar ao painel</Link>
          </p>
        )}
      </div>
    </div>
  );
}
