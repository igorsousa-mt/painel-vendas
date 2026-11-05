# Painel de Vendas AMELS

Site (funciona no PC e no celular) que lê as planilhas do Google Drive e mostra, para cada supervisor, os lançamentos dos seus vendedores: status (pago, a pagar, auditoria, retido, cancelado, estorno, empresa, repique), parcelas e valores. O login **master** vê tudo e cadastra os acessos.

## De onde vêm os dados

| Origem no app | Planilha | Aba |
|---|---|---|
| Individual | 1 Parcela do Vendedor - copia | **Pagamentos** (+ Pgtos 150% para 2ª/3ª parcela, CPF e data da venda) |
| PIM SP | Parcela do Vendedor NDI SP | PIM 2025/26 |
| Individual SP | Parcela do Vendedor NDI SP | PERICIA 2025/26 |
| Vitalício PIM / IND | Parcela do Vendedor NDI SP | VITALICIO PIM / VITALICIO IND |
| Adiant. PIM / IND | Parcela do Vendedor NDI SP | ADIANT. PIM / ADIANT. IND |

Você continua alimentando as planilhas normalmente. O app relê tudo a cada 5 minutos (ou na hora, pelo botão "Atualizar agora").
As colunas são encontradas **pelo nome do cabeçalho**, então pode inserir/mover colunas, mas **não renomeie** os cabeçalhos usados (Contrato, Vendedor, Supervisor, Transferencia, Auditoria, Status, STATUS DE PGTO, VL COMISSAO etc.). Se uma aba mudar de nome (ex.: "PIM 2026/27"), troque a variável correspondente na Vercel (ABA_PIM…).

### Como o status é calculado
- **Pagamentos:** Transferência "Realizada" → Pago · "Cancelada" → Cancelado · "Descontada" → Estorno · "Valor retido" ou Auditoria "PGTO RETIDO" → Retido · "AG. LIB. AUDITORIA" → Em auditoria · vazio → A pagar.
- **NDI SP:** PAGO / PAGO 50% / PAGO 25% / RECEBIDO → Pago · EMPRESA → Empresa · REPIQUE → Repique · CANCELADO → Cancelado · vazio → A pagar.

---

## Publicar na Vercel (uma vez só, ~30 min)

### 1. Conta de serviço do Google (o "robô" que lê as planilhas)
1. Acesse https://console.cloud.google.com → crie um projeto (ex.: "painel-amels").
2. Menu **APIs e serviços → Biblioteca** → ative a **Google Sheets API**.
3. **APIs e serviços → Credenciais → Criar credenciais → Conta de serviço** (nome: "painel"). Não precisa de papel.
4. Abra a conta criada → aba **Chaves → Adicionar chave → JSON**. Baixa um arquivo `.json`. **Guarde com cuidado** (é a senha do robô).
5. Copie o e-mail dela (algo como `painel@painel-amels.iam.gserviceaccount.com`).

### 2. Compartilhar as planilhas com esse e-mail
- **1 Parcela do Vendedor - copia** → Compartilhar → e-mail da conta de serviço → **Leitor**.
- **Parcela do Vendedor NDI SP** → mesmo, **Leitor**.
- Crie uma planilha nova chamada **Acessos Painel**, com uma aba **Usuarios** e na linha 1 os cabeçalhos:
  `Login | Nome | Perfil | Supervisores | SenhaHash | Ativo`
  Compartilhe com a conta de serviço como **Editor** (é aqui que o app grava os logins). Não compartilhe essa planilha com os supervisores.

### 3. Subir o código
1. Crie um repositório no GitHub (privado) e envie esta pasta (ou use `npx vercel` direto da pasta).
2. Na Vercel: **Add New → Project → importe o repositório**. Framework: Next.js (detecta sozinho).
3. Em **Environment Variables**, preencha conforme o arquivo `.env.example`:
   - `GOOGLE_SERVICE_ACCOUNT_JSON` → cole o conteúdo inteiro do `.json`.
   - `ACESSOS_SHEET_ID` → ID da planilha Acessos Painel.
   - `MASTER_LOGIN` → ex.: `controle`.
   - `MASTER_PASSWORD_HASH` → rode `npm install` e `npm run hash-senha -- "SuaSenhaForte"` e cole o resultado. (Alternativa mais simples: `MASTER_PASSWORD` com a senha em texto — funciona, mas o hash é mais seguro.)
   - `SESSION_SECRET` → um texto aleatório com 40+ caracteres.
4. **Deploy**. A Vercel dá um endereço `https://...vercel.app` (dá para ligar um domínio próprio depois, ex.: `painel.amels.com.br`).

### 4. Criar os logins dos supervisores
Entre com o login master → **Acessos** → para cada supervisor: login, nome, senha e marque **todos os nomes com que ele aparece nas planilhas** (ex.: "Barbara" e "Barbara Maia"; "Izabela" e "Cicera Izabela"). O quadro "Supervisores sem login" mostra quem ainda não tem acesso.
Para bloquear alguém: Editar → desmarcar **Ativo** (vale na hora).

No celular, o supervisor abre o endereço no navegador e pode usar "Adicionar à tela inicial" para virar um ícone de app.

### Testar no próprio computador (opcional)
```
npm install
npm run dev
```
Sem `GOOGLE_SERVICE_ACCOUNT_JSON` ele abre em **modo demonstração** com dados fictícios (login `master` / `demo123` ou `estrelas` / `demo123`).

## Observações
- **Plano da Vercel:** o plano gratuito (Hobby) é só para uso não comercial; para a empresa, o certo é o **Pro** (~US$ 20/mês).
- **Segurança:** senhas ficam só como hash; CPF aparece mascarado; o supervisor só recebe do servidor os dados dos seus supervisores (não dá para ver outros mudando a URL). O CSV baixado respeita o mesmo filtro.
- Não coloque senhas de portais (Hapvida, Power BI) neste projeto.
