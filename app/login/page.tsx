import { redirect } from "next/navigation";
import { after } from "next/server";
import { LOGO } from "@/components/logos";
import { getDados } from "@/lib/data";
import { getProducao } from "@/lib/producao";
import { getOrcamentos } from "@/lib/hapvida";
import { verificarLogin, criarSessao, getSessao } from "@/lib/auth";
import { isDemo } from "@/lib/config";

async function entrar(formData: FormData) {
  "use server";
  const login = String(formData.get("login") || "");
  const senha = String(formData.get("senha") || "");
  const u = await verificarLogin(login, senha);
  if (!u) redirect("/login?erro=1");
  await criarSessao(u);
  redirect("/");
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erro?: string }> }) {
  if (await getSessao()) redirect("/");
  // já começa a carregar as planilhas enquanto a pessoa digita a senha
  after(async () => {
    await getDados().catch(() => {});
    await getProducao().catch(() => {});
    await getOrcamentos().catch(() => {});
  });
  const { erro } = await searchParams;
  return (
    <div className="login-pg">
      <div className="card login-card">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={LOGO} alt="Amel's Conceito" className="login-logo" width={187} height={72} />
        <h1>Painel de Vendas</h1>
        <p className="muted small" style={{ marginTop: 0, marginBottom: 20 }}>
          Vendedor: entre com o seu CPF. Supervisores e equipe: com o login fornecido pelo controle.
        </p>
        {erro && <div className="aviso erro">Login ou senha incorretos. Vendedor: o acesso é liberado para quem teve venda nos últimos 3 meses.</div>}
        {isDemo && (
          <div className="aviso demo">
            Modo demonstração: <b>master</b> / <b>demo123</b> ou <b>estrelas</b> / <b>demo123</b>
          </div>
        )}
        <form action={entrar} className="form">
          <div className="campo">
            <label htmlFor="login">CPF ou login</label>
            <input id="login" name="login" autoComplete="username" autoCapitalize="none" required />
          </div>
          <div className="campo">
            <label htmlFor="senha">Senha</label>
            <input id="senha" name="senha" type="password" autoComplete="current-password" required />
          </div>
          <button className="btn" type="submit">Entrar</button>
        </form>
      </div>
    </div>
  );
}
