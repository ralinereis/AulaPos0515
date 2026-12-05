-- =====================================================================
--  Sistema da Clínica de Psicologia – banco de dados no Supabase
--  Cole TODO este arquivo no Supabase: SQL Editor > New query > Run.
--  Pode rodar de novo sem perder dados (usa "if not exists").
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Equipe (quem pode entrar no sistema)
--    Cada usuário criado em Authentication > Users ganha uma linha aqui.
--    O PRIMEIRO usuário criado vira administrador automaticamente.
--    Os seguintes entram BLOQUEADOS até o administrador liberar na tela
--    Configurações > Equipe (proteção extra caso o cadastro público fique ligado).
-- ---------------------------------------------------------------------
create table if not exists public.membros (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  nome       text not null,
  email      text not null,
  papel      text not null default 'equipe' check (papel in ('admin', 'equipe')),
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);

create or replace function public.novo_membro()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.membros (user_id, nome, email, papel, ativo)
  select
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'nome', ''), split_part(new.email, '@', 1)),
    coalesce(new.email, ''),
    case when primeiro then 'admin' else 'equipe' end,
    primeiro
  from (select not exists (select 1 from public.membros) as primeiro) x
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario
  after insert on auth.users
  for each row execute function public.novo_membro();

-- Funções de apoio usadas nas regras de segurança
create or replace function public.eh_membro()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membros where user_id = auth.uid() and ativo);
$$;

create or replace function public.eh_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membros where user_id = auth.uid() and ativo and papel = 'admin');
$$;

-- Atualiza a coluna atualizado_em automaticamente
create or replace function public.marcar_atualizacao()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.atualizado_em := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- 2) Pacientes
-- ---------------------------------------------------------------------
create table if not exists public.pacientes (
  id               uuid primary key default gen_random_uuid(),
  nome             text not null check (length(trim(nome)) >= 3),
  cpf              text unique check (cpf is null or cpf ~ '^\d{11}$'),
  data_nascimento  date,
  telefone         text,
  email            text,
  endereco         text,
  responsavel      text,
  observacoes      text,
  valor_sessao     numeric(10,2) check (valor_sessao is null or valor_sessao >= 0),
  ativo            boolean not null default true,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);

drop trigger if exists pacientes_atualizacao on public.pacientes;
create trigger pacientes_atualizacao before update on public.pacientes
  for each row execute function public.marcar_atualizacao();

-- ---------------------------------------------------------------------
-- 3) Agenda + financeiro (cada sessão guarda se foi atendida e se foi paga)
-- ---------------------------------------------------------------------
create table if not exists public.agendamentos (
  id               uuid primary key default gen_random_uuid(),
  paciente_id      uuid not null references public.pacientes (id) on delete restrict,
  profissional_id  uuid references public.membros (user_id) on delete set null,
  inicio           timestamptz not null,
  duracao_min      integer not null default 50 check (duracao_min between 10 and 480),
  modalidade       text not null default 'Presencial' check (modalidade in ('Presencial', 'Online')),
  status           text not null default 'Agendado'
                   check (status in ('Agendado', 'Atendido', 'Faltou', 'Cancelado')),
  valor            numeric(10,2) not null default 0 check (valor >= 0),
  pago             boolean not null default false,
  data_pagamento   date,
  forma_pagamento  text check (forma_pagamento is null or forma_pagamento in
                   ('Dinheiro', 'PIX', 'Cartão de crédito', 'Cartão de débito', 'Transferência')),
  observacoes      text,
  criado_por       uuid default auth.uid(),
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);

create index if not exists agendamentos_inicio_idx on public.agendamentos (inicio);
create index if not exists agendamentos_paciente_idx on public.agendamentos (paciente_id);

-- Regras: pagamento coerente e sem dois horários iguais para o mesmo profissional
create or replace function public.validar_agendamento()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.pago then
    new.data_pagamento := coalesce(new.data_pagamento, (now() at time zone 'America/Sao_Paulo')::date);
  else
    new.data_pagamento := null;
    new.forma_pagamento := null;
  end if;

  if new.status <> 'Cancelado' and new.profissional_id is not null and exists (
    select 1 from public.agendamentos a
    where a.id <> new.id
      and a.profissional_id = new.profissional_id
      and a.status <> 'Cancelado'
      and tstzrange(a.inicio, a.inicio + make_interval(mins => a.duracao_min))
          && tstzrange(new.inicio, new.inicio + make_interval(mins => new.duracao_min))
  ) then
    raise exception 'Este profissional já tem um atendimento nesse horário.'
      using errcode = 'P0001', hint = 'conflito_horario';
  end if;
  return new;
end;
$$;

drop trigger if exists agendamentos_validar on public.agendamentos;
create trigger agendamentos_validar before insert or update on public.agendamentos
  for each row execute function public.validar_agendamento();

drop trigger if exists agendamentos_atualizacao on public.agendamentos;
create trigger agendamentos_atualizacao before update on public.agendamentos
  for each row execute function public.marcar_atualizacao();

-- ---------------------------------------------------------------------
-- 4) Configuração do e-mail diário (uma única linha) e histórico de envios
-- ---------------------------------------------------------------------
create table if not exists public.email_config (
  id                     integer primary key default 1 check (id = 1),
  ativo                  boolean not null default false,
  destinatarios          text[] not null default '{}',
  horarios               integer[] not null default '{7}',   -- horas do dia (0 a 23), horário de Brasília
  incluir_agenda_hoje    boolean not null default true,
  incluir_agenda_amanha  boolean not null default true,
  incluir_pendencias     boolean not null default true,
  assunto                text not null default 'Resumo diário da clínica',
  atualizado_em          timestamptz not null default now(),
  constraint horarios_validos check (horarios <@ array[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23]
                                     and cardinality(horarios) >= 1)
);
insert into public.email_config (id) values (1) on conflict (id) do nothing;

drop trigger if exists email_config_atualizacao on public.email_config;
create trigger email_config_atualizacao before update on public.email_config
  for each row execute function public.marcar_atualizacao();

create table if not exists public.email_envios (
  id             bigint generated always as identity primary key,
  enviado_em     timestamptz not null default now(),
  origem         text not null,            -- 'agendado' ou 'teste'
  referencia     text,                     -- data+hora do envio agendado (evita duplicar)
  destinatarios  text[] not null default '{}',
  sucesso        boolean not null,
  erro           text
);
create index if not exists email_envios_ref_idx on public.email_envios (referencia);

-- ---------------------------------------------------------------------
-- 5) Segurança (Row Level Security)
--    Sem login, ninguém lê nada. Com login, só quem está na equipe e ativo.
--    Excluir paciente/agendamento e mexer na equipe/e-mail: só administrador.
-- ---------------------------------------------------------------------
alter table public.membros       enable row level security;
alter table public.pacientes     enable row level security;
alter table public.agendamentos  enable row level security;
alter table public.email_config  enable row level security;
alter table public.email_envios  enable row level security;

-- membros
drop policy if exists membros_ler on public.membros;
create policy membros_ler on public.membros for select to authenticated
  using (public.eh_membro());
drop policy if exists membros_admin_altera on public.membros;
create policy membros_admin_altera on public.membros for update to authenticated
  using (public.eh_admin()) with check (public.eh_admin());

-- pacientes
drop policy if exists pacientes_ler on public.pacientes;
create policy pacientes_ler on public.pacientes for select to authenticated using (public.eh_membro());
drop policy if exists pacientes_incluir on public.pacientes;
create policy pacientes_incluir on public.pacientes for insert to authenticated with check (public.eh_membro());
drop policy if exists pacientes_alterar on public.pacientes;
create policy pacientes_alterar on public.pacientes for update to authenticated
  using (public.eh_membro()) with check (public.eh_membro());
drop policy if exists pacientes_excluir on public.pacientes;
create policy pacientes_excluir on public.pacientes for delete to authenticated using (public.eh_admin());

-- agendamentos
drop policy if exists agendamentos_ler on public.agendamentos;
create policy agendamentos_ler on public.agendamentos for select to authenticated using (public.eh_membro());
drop policy if exists agendamentos_incluir on public.agendamentos;
create policy agendamentos_incluir on public.agendamentos for insert to authenticated with check (public.eh_membro());
drop policy if exists agendamentos_alterar on public.agendamentos;
create policy agendamentos_alterar on public.agendamentos for update to authenticated
  using (public.eh_membro()) with check (public.eh_membro());
drop policy if exists agendamentos_excluir on public.agendamentos;
create policy agendamentos_excluir on public.agendamentos for delete to authenticated using (public.eh_admin());

-- e-mail
drop policy if exists email_config_ler on public.email_config;
create policy email_config_ler on public.email_config for select to authenticated using (public.eh_membro());
drop policy if exists email_config_alterar on public.email_config;
create policy email_config_alterar on public.email_config for update to authenticated
  using (public.eh_admin()) with check (public.eh_admin());
drop policy if exists email_envios_ler on public.email_envios;
create policy email_envios_ler on public.email_envios for select to authenticated using (public.eh_admin());

-- Impede que um administrador tire o próprio acesso de administrador por engano
create or replace function public.proteger_ultimo_admin()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.papel = 'admin' and (new.papel <> 'admin' or not new.ativo) and not exists (
    select 1 from public.membros where papel = 'admin' and ativo and user_id <> old.user_id
  ) then
    raise exception 'Mantenha pelo menos um administrador ativo.' using errcode = 'P0001';
  end if;
  new.user_id := old.user_id;   -- não permite trocar o vínculo com o login
  new.email := old.email;
  return new;
end;
$$;
drop trigger if exists membros_proteger on public.membros;
create trigger membros_proteger before update on public.membros
  for each row execute function public.proteger_ultimo_admin();

-- Permissões básicas (o Supabase normalmente já concede; repetido por garantia)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.pacientes, public.agendamentos to authenticated;
grant select, update on public.membros, public.email_config to authenticated;
grant select on public.email_envios to authenticated;
revoke all on public.membros, public.pacientes, public.agendamentos, public.email_config, public.email_envios from anon;
