import Link from "next/link";
import { redirect } from "next/navigation";
import { exigirMaster, listarUsuarios, salvarUsuario, nomePerfil, type Perfil } from "@/lib/auth";
import { getDados, norm, apelidar } from "@/lib/data";
import { getProducao } from "@/lib/producao";
import { config, isDemo } from "@/lib/config";
import { titulo } from "@/lib/formato";
import { resumoVendedores, SENHA_PADRAO } from "@/lib/vendedores";
import Topo from "@/components/Topo";

export const dynamic = "force-dynamic";

async function salvar(formData: FormData) {
  "use server";
  await exigirMaster();
  const login = String(formData.get("login") || "").trim().toLowerCase();
  const nome = String(formData.get("nome") || "").trim();
  const p = formData.get("perfil");
  const perfil = (p === "master" ? "master" : p === "gerente" ? "gerente" : p === "cobranca" ? "cobranca" : "supervisor") as Perfil;
  const supervisores = formData.getAll("supervisores").map((s) => norm(String(s))).filter(Boolean);
  const extras = String(formData.get("extras") || "").split(/[;,]/).map(norm).filter(Boolean);
  const senha = String(formData.get("senha") || "");
  const ativo = formData.get("ativo") === "on";
  if (!/^[a-z0-9._@-]{3,}$/.test(login)) redirect("/admin/usuarios?msg=login");
  if (senha && senha.length < 6) redirect(`/admin/usuarios?editar=${encodeURIComponent(login)}&msg=senha`);
  try {
    await salvarUsuario({ login, nome, perfil, supervisores: [...new Set([...supervisores, ...extras])], senha: senha || undefined, ativo });
  } catch (e) {
    console.error(e);
    redirect(`/admin/usuarios?editar=${encodeURIComponent(login)}&msg=erro`);
  }
  redirect("/admin/usuarios?msg=ok");
}

const MSG: Record<string, [string, string]> = {
  ok: ["ok", "Acesso salvo."],
  login: ["erro", "Login inválido: use pelo menos 3 letras/números, sem espaços."],
  senha: ["erro", "A senha precisa ter pelo menos 6 caracteres."],
  erro: ["erro", "Não foi possível salvar. Tente de novo em alguns instantes; se continuar, avise o suporte."],
};

export default async function Usuarios({ searchParams }: { searchParams: Promise<{ editar?: string; msg?: string }> }) {
  const sessao = await exigirMaster();
  const { editar, msg } = await searchParams;
  const [usuarios, dados] = await Promise.all([listarUsuarios(true), getDados()]);
  const prod = await getProducao();
  const vend = await resumoVendedores().catch(() => null);
  const editando = usuarios.find((u) => u.login === editar);

  // supervisores encontrados nas planilhas, com nº de vendedores
  const contagem = new Map<string, Set<string>>();
  for (const l of [...dados.lancamentos, ...prod.linhas]) {
    if (!l.supervisor || l.supervisor === "SEM SUPERVISOR") continue;
    if (!contagem.has(l.supervisor)) contagem.set(l.supervisor, new Set());
    contagem.get(l.supervisor)!.add(l.vendedor);
  }
  const supsPlanilha = [...contagem.entries()].sort((a, b) => b[1].size - a[1].size);
  const marcados = new Set((editando?.supervisores || []).map(apelidar));
  const semAcesso = supsPlanilha.filter(([s]) => !usuarios.some((u) => u.ativo && u.supervisores.map(apelidar).includes(s)));
  const m = msg ? MSG[msg] : null;

  return (
    <>
      <Topo sessao={sessao} ativo="usuarios" />
      <main>
        {isDemo && <div className="aviso demo">Modo demonstração: alterações aqui ficam só na memória e somem ao reiniciar.</div>}
        {!isDemo && !config.acessosSheetId && (
          <div className="aviso erro">Falta configurar ACESSOS_SHEET_ID na Vercel — sem ela só o login master funciona.</div>
        )}
        {m && <div className={`aviso ${m[0]}`}>{m[1]}</div>}
        {vend && (
          <div className="card card-pad" style={{ marginBottom: 14 }}>
            <b>Vendedores</b>
            <span className="muted small"> · entram com o CPF e a senha {SENHA_PADRAO} no 1º acesso (o painel obriga a criar a própria senha) e veem só as próprias vendas em Adesões, Produção, Confirmação, Inadimplência e Auditoria.</span>
            <div className="small" style={{ marginTop: 6 }}>
              <b>{vend.liberados}</b> com acesso liberado (venderam nos últimos 3 meses) · <b>{vend.comCpf}</b> com CPF na aba Vendedores · <b>{vend.criaramSenha}</b> já criaram a senha
            </div>
          </div>
        )}

        <div className="admin-grid">
          <div>
            <div className="secao-titulo" style={{ marginTop: 0 }}>
              <h2>Acessos</h2>
              <span className="muted small">{usuarios.length} logins</span>
            </div>
            <div className="card tabela-wrap">
              <table className="cartoes">
                <thead>
                  <tr><th>Login</th><th>Nome</th><th>Perfil</th><th>Vê os supervisores</th><th>Situação</th><th></th></tr>
                </thead>
                <tbody>
                  {usuarios.length === 0 && (
                    <tr><td colSpan={6} className="vazio">Nenhum login criado ainda. Use o formulário ao lado.</td></tr>
                  )}
                  {usuarios.map((u) => (
                    <tr key={u.login}>
                      <td className="lead nome">{u.login}</td>
                      <td data-r="Nome">{u.nome}</td>
                      <td data-r="Perfil">{nomePerfil(u.perfil)}</td>
                      <td data-r="Supervisores" className="small">{u.perfil === "master" || u.perfil === "cobranca" ? "Todos" : [...new Set(u.supervisores.map(apelidar))].map(titulo).join(", ") || "—"}</td>
                      <td>{u.ativo ? <span className="selo c-verde">Ativo</span> : <span className="selo c-cinza">Inativo</span>}</td>
                      <td><Link href={`/admin/usuarios?editar=${encodeURIComponent(u.login)}`}>Editar</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {semAcesso.length > 0 && (
              <>
                <div className="secao-titulo">
                  <h2>Supervisores sem login</h2>
                  <span className="muted small">aparecem nas vendas mas ninguém vê</span>
                </div>
                <div className="card card-pad small">
                  {semAcesso.map(([s, v]) => `${titulo(s)} (${v.size})`).join(" · ")}
                </div>
              </>
            )}
          </div>

          <div className="card card-pad">
            <h2 style={{ fontSize: 16, marginTop: 0 }}>{editando ? `Editar ${editando.login}` : "Novo acesso"}</h2>
            <form action={salvar} className="form" key={editando?.login || "novo"}>
              <div className="campo">
                <label>Login</label>
                <input name="login" defaultValue={editando?.login} readOnly={!!editando} placeholder="ex.: jadila" autoCapitalize="none" required />
              </div>
              <div className="campo">
                <label>Nome</label>
                <input name="nome" defaultValue={editando?.nome} placeholder="ex.: Jadila – Supervisora" />
              </div>
              <div className="campo">
                <label>Perfil</label>
                <select name="perfil" defaultValue={editando?.perfil || "supervisor"}>
                  <option value="supervisor">Supervisor (vê só a equipe)</option>
                  <option value="gerente">Gerente (vê as equipes dos seus supervisores)</option>
                  <option value="cobranca">Gerente de cobrança (todas as equipes; só Confirmação, Inadimplência, Em andamento, Auditoria e Controle de Relatórios)</option>
                  <option value="master">Master (vê tudo)</option>
                </select>
              </div>
              <div className="campo">
                <label>Supervisores que este login vê</label>
                <div className="chips-sup">
                  {supsPlanilha.map(([s, v]) => (
                    <label key={s}>
                      <input type="checkbox" name="supervisores" value={s} defaultChecked={marcados.has(s)} />
                      {titulo(s)} <span className="muted">({v.size})</span>
                    </label>
                  ))}
                </div>
                <p className="muted small" style={{ margin: "6px 0 0" }}>
                  Marque todos os nomes com que esse supervisor aparece nas vendas (ex.: “Barbara” e “Barbara Maia”).
                </p>
              </div>
              <div className="campo">
                <label>Outros nomes (opcional, separados por vírgula)</label>
                <input name="extras" defaultValue={editando ? editando.supervisores.filter((s) => !contagem.has(s)).join(", ") : ""} />
              </div>
              <div className="campo">
                <label>{editando ? "Nova senha (deixe vazio para manter)" : "Senha"}</label>
                <input name="senha" type="text" autoComplete="new-password" minLength={6} required={!editando} />
              </div>
              <div className="campo">
                <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="checkbox" name="ativo" defaultChecked={editando ? editando.ativo : true} style={{ width: "auto", height: "auto" }} /> Ativo
                </label>
              </div>
              <button className="btn" type="submit">Salvar acesso</button>
              {editando && <p style={{ textAlign: "center" }}><Link href="/admin/usuarios" className="small">Cancelar edição</Link></p>}
            </form>
          </div>
        </div>
      </main>
    </>
  );
}
