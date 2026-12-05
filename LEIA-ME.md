# Sistema da Clínica de Psicologia (versão simples, sem Node.js)

Site estático (só HTML, CSS e JavaScript) que guarda os dados no **Supabase** (login + banco de dados na nuvem).
Não precisa instalar nada no computador: dá para publicar de graça no **GitHub Pages** ou na **Vercel**.

**Telas**
- **Login** com e-mail e senha (sai sozinho após 60 minutos sem uso).
- **Pacientes**: cadastro, busca, ficha com histórico, valor da sessão e pendências.
- **Agenda**: semana com horários; clique num horário vazio para agendar; repetir toda semana; marcar como atendido, faltou ou cancelado. No celular vira uma lista por dia.
- **Financeiro**: sessões do período, se o paciente **foi atendido** e se **já pagou**; registrar/desfazer pagamento; totais (recebido, a receber, previsto); exportar planilha CSV.
- **Configurações** (só administrador): **e-mail diário** (destinatários, horários, o que incluir, envio de teste, histórico) e **equipe** (liberar/bloquear acesso, perfil).

**Perfis**
| | Equipe | Administrador |
|---|:-:|:-:|
| Agenda, pacientes, financeiro | ✔ | ✔ |
| Excluir paciente / agendamento | – | ✔ |
| Configurações (e-mail e equipe) | – | ✔ |

Quem não fez login não vê nada. Quem fez login mas não foi liberado pelo administrador também não vê nada.
Essas regras ficam **no banco** (Row Level Security), não só escondendo botões.

---

## Arquivos

```
novo-sistema/
├─ index.html                  página única do sistema
├─ css/style.css
├─ js/config.js                ← endereço e chave PÚBLICA do seu Supabase (você preenche)
├─ js/app.js                   login, menu, utilitários
├─ js/pacientes.js · agenda.js · financeiro.js · configuracoes.js
├─ js/vendor/supabase.js       biblioteca oficial do Supabase (v2.120.0, já incluída)
└─ supabase/
   ├─ 01-banco.sql             tabelas + regras de segurança (rodar 1º)
   ├─ 02-email-diario.sql      agendamento do e-mail (rodar por último)
   └─ functions/enviar-resumo/index.ts   função que monta e envia o e-mail
```

---

## Passo a passo

### 1. Criar o projeto no Supabase (grátis)
1. Acesse https://supabase.com → **Start your project** → entre com sua conta do GitHub.
2. **New project**: dê um nome (ex.: `clinica`), crie uma senha do banco (guarde-a) e escolha a região **South America (São Paulo)**.
3. Aguarde uns 2 minutos até o projeto ficar pronto.

### 2. Criar o banco
1. No menu da esquerda: **SQL Editor** → **New query**.
2. Abra o arquivo `supabase/01-banco.sql`, copie **tudo**, cole e clique em **Run**. Deve aparecer “Success”.

### 3. Configurar o login
1. **Authentication → Sign In / Providers**: **desligue** “Allow new users to sign up” (só você cria usuários).
2. **Authentication → Users → Add user → Create new user**: informe **o seu e-mail** e uma senha, marque **Auto Confirm User** e crie.
   O **primeiro** usuário criado vira **administrador** automaticamente.
3. Para cada pessoa da equipe, repita o “Add user”. Ela entra **bloqueada**; depois você libera no sistema em **Configurações → Equipe → Editar → Acesso liberado**.

### 4. Ligar o site ao Supabase
1. No Supabase: **Project Settings → API Keys**. Copie a chave **publishable** (começa com `sb_publishable_…`) — ou, na aba *Legacy*, a chave **anon public**.
2. Em **Project Settings → Data API** (ou na página inicial do projeto), copie o **Project URL** (`https://xxxx.supabase.co`).
3. Abra `js/config.js` e substitua `https://SEU-PROJETO.supabase.co` e `COLE-AQUI-A-CHAVE-PUBLICA`. Troque também o nome da clínica, se quiser.

> ⚠️ Use **somente** a chave pública (publishable/anon). **Nunca** coloque no código a chave **secret** ou **service_role** — o repositório é público.
> A chave pública pode aparecer no GitHub sem problema: sem login liberado ela não lê nenhum dado.

**Testar no computador:** como o site é só HTML, basta abrir a pasta no VS Code com a extensão *Live Server* (botão “Go Live”). Abrir o `index.html` com dois cliques também costuma funcionar.

### 5. E-mail diário
O envio usa o **Resend** (grátis até 3.000 e-mails/mês, 100 por dia).

1. Crie uma conta em https://resend.com e gere uma **API Key** (API Keys → Create).
   - Sem domínio próprio verificado, o Resend só entrega e-mails **para o endereço da sua própria conta Resend**, usando o remetente `onboarding@resend.dev`. Para mandar para outros endereços, verifique o domínio da clínica em **Domains** (instruções na tela do Resend).
2. No Supabase: **Edge Functions → Secrets → Add new secret**, crie:
   - `RESEND_API_KEY` = a chave do Resend
   - `EMAIL_REMETENTE` = `Clínica <onboarding@resend.dev>` (ou `Clínica <contato@seudominio.com.br>` depois de verificar o domínio)
   - `CRON_SECRET` = uma frase longa inventada por você (ex.: `minha-clinica-2026-resumo-xyz`)
3. **Edge Functions → Deploy a new function → Via Editor**. Nome: **`enviar-resumo`** (exatamente assim).
   Apague o código de exemplo, cole o conteúdo de `supabase/functions/enviar-resumo/index.ts` e clique em **Deploy**.
4. Na página da função, em **Details/Settings**, **desligue “Verify JWT with legacy secret”** (ou “Enforce JWT verification”) e salve. A própria função confere quem está chamando (administrador logado ou o agendamento com a frase secreta).
5. **SQL Editor → New query**: cole `supabase/02-email-diario.sql`, troque as duas linhas marcadas com `<<< TROQUE` (Project URL e a **mesma** frase do `CRON_SECRET`) e clique em **Run**.
6. No sistema: **Configurações → E-mail diário**: marque “Envio automático ligado”, informe os destinatários, escolha os horários (ex.: 07h e 18h) e salve. Clique em **Enviar teste agora** para conferir.

Como funciona: o banco chama a função **a cada hora cheia**; ela só envia nas horas marcadas na tela e nunca duas vezes na mesma hora. O resultado aparece em “Últimos envios”.

### 6. Publicar o site
**GitHub Pages** (repositório público):
1. Suba a pasta `novo-sistema` para o repositório (pode ser a raiz ou uma subpasta).
2. No GitHub: **Settings → Pages → Build and deployment → Deploy from a branch**, escolha a branch `main` e a pasta (`/root` ou `/docs`). Se o sistema estiver numa subpasta, o endereço fica `https://usuario.github.io/repositorio/novo-sistema/`.

**Vercel**:
1. https://vercel.com → **Add New → Project** → importe o repositório.
2. Em **Root Directory** escolha `novo-sistema`, Framework Preset **Other**, sem comando de build → **Deploy**.

Depois de publicar, no Supabase vá em **Authentication → URL Configuration** e coloque o endereço do site em **Site URL**.

---

## Backup
- O plano grátis do Supabase **não** oferece backup para baixar. Use o botão **Exportar planilha (CSV)** do Financeiro periodicamente, ou no Supabase **Table Editor → (tabela) → Export → CSV** para `pacientes` e `agendamentos`.
- Projetos grátis do Supabase **pausam após 7 dias sem uso**; basta entrar no painel e clicar em *Restore*.

## Segurança e LGPD
- Este sistema guarda **dados administrativos** (cadastro, agenda, pagamentos). **Não** registre evolução clínica, hipóteses ou diagnósticos nos campos de observação: eles são vistos por toda a equipe. O prontuário psicológico (Resolução CFP nº 01/2009 e nº 05/2025) deve ficar em local com acesso restrito ao(à) psicólogo(a).
- O e-mail diário contém nomes de pacientes: envie só para endereços da clínica.
- Use senhas fortes, bloqueie o acesso de quem sai da equipe (Configurações → Equipe) e mantenha o cadastro público desligado (passo 3.1).
- A clínica continua responsável por política de privacidade, base legal e atendimento aos titulares (LGPD – Lei 13.709/2018).

## Problemas comuns
| Mensagem | O que fazer |
|---|---|
| “Configure o arquivo js/config.js…” | Preencha o passo 4. |
| “E-mail ou senha incorretos.” | Confira o usuário em Authentication → Users. |
| “Seu usuário não tem acesso liberado.” | O administrador precisa liberar em Configurações → Equipe. |
| “A função enviar-resumo ainda não foi publicada” | Faça o passo 5.3. |
| Teste falha com “Resend respondeu 403” | Sem domínio verificado só dá para enviar ao e-mail da sua conta Resend. |
| E-mail automático não chega | No SQL Editor rode `select * from cron.job_run_details order by start_time desc limit 5;` e confira os segredos (passo 5). |
