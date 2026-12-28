-- migrate:up

-- ---------------------------------------------------------------------------
-- Roles. They belong to the whole server, so another database on it may already have them.
-- No password here: whoever runs the server sets it (`alter role … password …`).
-- ---------------------------------------------------------------------------
do $$
declare
  novo text;
begin
  foreach novo in array array['nx_app login', 'nx_auth login', 'nx_nexa nologin'] loop
    begin
      execute 'create role ' || novo;
    exception when duplicate_object or unique_violation then null;
    end;
  end loop;
  -- A role made in the panel of a cloud provider may come with BYPASSRLS, and isolation would end in silence.
  if exists (select from pg_roles where rolname in ('nx_app', 'nx_auth', 'nx_nexa') and (rolsuper or rolbypassrls)) then
    raise exception 'nx_app, nx_auth e nx_nexa não podem ignorar a RLS';
  end if;
  -- The functions below read across arenas as the owner, and the forced RLS applies to the owner too.
  if not exists (select from pg_roles where rolname = current_user and (rolsuper or rolbypassrls)) then
    raise exception 'o dono do banco precisa de BYPASSRLS: sem ele, as funções não enxergam as arenas';
  end if;
end $$;

-- The Nexa panel connects as nx_auth and takes the other role on purpose, with `set local role nx_nexa`.
grant nx_nexa to nx_auth with inherit false, set true;

-- Nobody but the owner creates anything here, not even for one session: a temporary type or table with the name of a
-- real one would come first in every query that does not say the schema, in the functions below and in the app.
do $$
begin
  execute format('revoke temporary on database %I from public', current_database());
  -- Whoever does not own the database only gets a warning from the line above.
  if exists (
    select from unnest(array['nx_app', 'nx_auth', 'nx_nexa']) papel
    where has_database_privilege(papel, current_database(), 'temporary, create') or has_schema_privilege(papel, 'public', 'create')
  ) then
    raise exception 'nx_app, nx_auth e nx_nexa não podem criar nada no banco, nem temporário';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Context of the request, set by `withContext`. Without it both are null, and no row comes back.
-- ---------------------------------------------------------------------------
create function arena_atual() returns uuid language sql stable
  return nullif(current_setting('app.arena_id', true), '')::uuid;

create function conta_atual() returns uuid language sql stable
  return nullif(current_setting('app.conta_id', true), '')::uuid;

-- ---------------------------------------------------------------------------
-- Global tables: only what signing in needs. Name, phone and role live in each arena.
-- The first five are those of Better Auth 1.7, with its column names.
-- ---------------------------------------------------------------------------
create table "user" (
  id uuid primary key default gen_random_uuid(),
  -- Better Auth requires the column; the name of the person is in `pessoas`, one for each arena.
  name text not null default '' check (name = ''),
  -- Whoever has no e-mail gets `<something>@sem-email.invalid`, never written to nor accepted as a login.
  email text not null unique check (email = lower(email)),
  "emailVerified" boolean not null default false,
  image text check (image is null),
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now(),
  "twoFactorEnabled" boolean not null default false,
  trocar_senha boolean not null default false,
  provisoria_expira_em timestamptz,
  provisoria_usada_em timestamptz,
  admin_nexa boolean not null default false,
  constraint user_sem_email_nunca_confirmado check (not "emailVerified" or email not like '%@sem-email.invalid'),
  constraint user_admin_nexa_confirmado check (not admin_nexa or "emailVerified"),
  -- Confirming an e-mail has to end a pending temporary password in the same command.
  constraint user_provisoria_so_sem_email check (not trocar_senha or not "emailVerified")
);

create table session (
  id uuid primary key default gen_random_uuid(),
  "userId" uuid not null references "user" on delete cascade,
  token text not null unique,
  "expiresAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
-- Ends every session of an account.
create index on session ("userId");

create table account (
  id uuid primary key default gen_random_uuid(),
  "userId" uuid not null references "user" on delete cascade,
  "accountId" text not null,
  "providerId" text not null,
  password text,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope text,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
-- Reads the password of an account.
create index on account ("userId");

create table verification (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  value text not null,
  "expiresAt" timestamptz not null,
  -- Ours, not of Better Auth: changing the password or the e-mail has to void every pending code of the account.
  conta_id uuid references "user" on delete cascade,
  "createdAt" timestamptz not null default now(),
  "updatedAt" timestamptz not null default now()
);
-- Finds the code someone typed.
create index on verification (identifier);
-- Voids every pending code of an account.
create index on verification (conta_id);

create table "twoFactor" (
  id uuid primary key default gen_random_uuid(),
  "userId" uuid not null references "user" on delete cascade,
  secret text not null,
  "backupCodes" text not null,
  verified boolean not null default true,
  "failedVerificationCount" integer not null default 0,
  "lockedUntil" timestamptz
);
-- Reads the second factor of an account.
create index on "twoFactor" ("userId");

-- `chave_hash` is a keyed hash (HMAC-SHA-256) of what was typed, arena and phone or e-mail, or of the address
-- of who typed it. An account that does not exist counts the same.
create table tentativas_login (
  chave_hash text primary key check (chave_hash ~ '^[0-9a-f]{64}$'),
  contagem integer not null default 1 check (contagem > 0),
  janela_inicio timestamptz not null default now()
);

-- Access log the law asks to keep for 6 months, even when the account goes away: so no foreign key.
create table registros_acesso (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  evento text not null check (evento in ('entrada', 'saida', 'senha_trocada', 'email_trocado')),
  ip inet,
  quando timestamptz not null default now()
);

create table organizacoes (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (nome <> ''),
  plano text not null check (plano in ('pro', 'premium')),
  limite_unidades integer not null check (limite_unidades between 1 and 3),
  situacao text not null default 'ativa' check (situacao in ('ativa', 'encerrada')),
  teste_iniciado_em timestamptz,
  teste_ate timestamptz not null default now() + interval '60 days',
  criado_em timestamptz not null default now()
);

create table arenas (
  id uuid primary key default gen_random_uuid(),
  organizacao_id uuid not null references organizacoes,
  nome text not null check (nome <> ''),
  -- The names an arena cannot take are in `src/contracts/reserved-names.ts`. `unique` serves `arena_por_slug`.
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 40),
  -- Letters too: since July 2026 a CNPJ may have them in the first 12 places.
  cnpj text check (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  endereco text check (endereco <> ''),
  contato_privacidade text check (contato_privacidade <> ''),
  situacao text not null default 'ativa' check (situacao in ('ativa', 'restrita', 'encerrada')),
  dia_vencimento integer check (dia_vencimento between 1 and 28),
  day_use_centavos integer check (day_use_centavos >= 0),
  criado_em timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Tables of each arena: key (arena_id, id), and every reference between them carries the arena.
-- ---------------------------------------------------------------------------
create table pessoas (
  arena_id uuid not null references arenas,
  id uuid not null default gen_random_uuid(),
  nome text not null check (nome <> ''),
  email_contato text,
  telefone_contato text check (telefone_contato ~ '^\+[1-9][0-9]{7,14}$'),
  maior_de_idade boolean not null,
  nascimento date,
  situacao text not null default 'ativa' check (situacao in ('ativa', 'excluida')),
  criado_em timestamptz not null default now(),
  primary key (arena_id, id),
  -- The birth date is only for minors: for an adult, knowing they are one is enough.
  constraint pessoas_nascimento_so_do_menor
    check ((nascimento is not null) = (not maior_de_idade and situacao <> 'excluida')),
  constraint pessoas_excluida_sem_dados
    check (situacao <> 'excluida' or (nome = 'Pessoa removida' and email_contato is null and telefone_contato is null))
);

create table vinculos (
  arena_id uuid not null references arenas,
  id uuid not null default gen_random_uuid(),
  pessoa_id uuid not null,
  conta_id uuid not null references "user",
  papel text not null check (papel in ('gestor', 'professor', 'aluno', 'socio', 'responsavel')),
  situacao text not null default 'ativo' check (situacao in ('ativo', 'inativo')),
  criado_em timestamptz not null default now(),
  primary key (arena_id, id),
  unique (arena_id, pessoa_id, papel),
  foreign key (arena_id, pessoa_id) references pessoas (arena_id, id)
);
-- An account has each role once in an arena. Every request looks up its active link here.
create unique index vinculos_conta_ativa on vinculos (conta_id, arena_id, papel) where situacao = 'ativo';
-- `conferir_conta_do_vinculo` looks for the account in any arena, inactive links included.
create index on vinculos (conta_id);

create table logins_telefone (
  arena_id uuid not null references arenas,
  id uuid not null default gen_random_uuid(),
  telefone text not null check (telefone ~ '^\+[1-9][0-9]{7,14}$'),
  pessoa_id uuid not null,
  conta_id uuid not null references "user",
  primary key (arena_id, id),
  -- Serves `conta_por_telefone`.
  constraint logins_telefone_telefone unique (arena_id, telefone),
  constraint logins_telefone_pessoa unique (arena_id, pessoa_id),
  foreign key (arena_id, pessoa_id) references pessoas (arena_id, id)
);

create table convites (
  arena_id uuid not null references arenas,
  id uuid not null default gen_random_uuid(),
  pessoa_id uuid not null,
  papel text not null check (papel in ('gestor', 'professor', 'aluno', 'socio', 'responsavel')),
  -- SHA-256 of the token: the link itself is never kept. `unique` serves `ver_convite` and `aceitar_convite`.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  canal text not null check (canal in ('enviado_pelo_sistema', 'entregue_pelo_gestor')),
  criado_em timestamptz not null default now(),
  -- Seven days, in hours because a day depends on the time zone of whoever saves.
  expira_em timestamptz not null default now() + interval '168 hours',
  aceito_em timestamptz,
  anulado_em timestamptz,
  primary key (arena_id, id),
  foreign key (arena_id, pessoa_id) references pessoas (arena_id, id),
  constraint convites_um_fim_so check (aceito_em is null or anulado_em is null),
  -- With a date in the future, seven days could be years from now.
  constraint convites_ate_7_dias
    check (criado_em <= now() and expira_em > criado_em and expira_em <= criado_em + interval '168 hours')
);
-- One open invite for each person and role: making another one asks to void the one before.
create unique index convites_aberto on convites (arena_id, pessoa_id, papel) where aceito_em is null and anulado_em is null;

create table responsaveis (
  arena_id uuid not null references arenas,
  id uuid not null default gen_random_uuid(),
  menor_id uuid not null,
  responsavel_id uuid not null check (responsavel_id <> menor_id),
  parentesco text not null check (parentesco in ('pai', 'mae', 'tutor', 'guardiao')),
  login_do_menor boolean not null default false,
  inicio timestamptz not null default now(),
  fim timestamptz check (fim >= inicio),
  primary key (arena_id, id),
  foreign key (arena_id, menor_id) references pessoas (arena_id, id),
  foreign key (arena_id, responsavel_id) references pessoas (arena_id, id)
);
-- The same pair is only once in force.
create unique index responsaveis_em_vigor on responsaveis (arena_id, menor_id, responsavel_id) where fim is null;

create table aceites (
  arena_id uuid not null references arenas,
  id uuid not null default gen_random_uuid(),
  quem_id uuid not null,
  por_pessoa_id uuid,
  documento text not null check (documento in ('termos_de_uso', 'maior_de_18')),
  versao text not null check (versao <> ''),
  canal text not null check (canal in ('enviado_pelo_sistema', 'entregue_pelo_gestor')),
  ip inet,
  conferido_por uuid,
  quando timestamptz not null default now(),
  primary key (arena_id, id),
  foreign key (arena_id, quem_id) references pessoas (arena_id, id),
  foreign key (arena_id, por_pessoa_id) references pessoas (arena_id, id),
  foreign key (arena_id, conferido_por) references pessoas (arena_id, id)
);

-- Who did what. The formats leave no room for a value: only for names of actions, tables and columns.
create table auditoria (
  arena_id uuid not null references arenas,
  id uuid not null default gen_random_uuid(),
  -- Null when it was Nexa or the system: the action says which.
  quem_id uuid,
  acao text not null check (acao ~ '^[a-z_]{3,60}$'),
  entidade text not null check (entidade ~ '^[a-z_]{3,60}$'),
  entidade_id uuid,
  campos_alterados text[] not null default '{}' check (array_to_string(campos_alterados, ',', '?') ~ '^[a-z_,]*$'),
  motivo text check (motivo in ('perdeu_acesso', 'troca_nao_reconhecida')),
  quando timestamptz not null default now(),
  primary key (arena_id, id),
  foreign key (arena_id, quem_id) references pessoas (arena_id, id)
);

-- ---------------------------------------------------------------------------
-- Rules a check cannot express.
--
-- From here on, every function fixes `search_path = pg_catalog, pg_temp`. An empty path is not enough: Postgres then
-- looks up types in the temporary schema of the session first, and whoever calls the function chooses what is there.
-- ---------------------------------------------------------------------------

-- `when` of each trigger says what is refused; the name of the trigger reaches the app as the constraint.
create function recusar_alteracao() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  raise exception '%', tg_argv[0]
    using errcode = 'check_violation', constraint = tg_name, table = tg_table_name, schema = tg_table_schema;
end $$;

create trigger user_email_confirmado before update on "user" for each row
  when (old."emailVerified" and not new."emailVerified")
  execute function recusar_alteracao('e-mail confirmado não volta atrás');

-- Nobody becomes Nexa through the app: only the owner of the database marks an account. The rest of the row of a
-- marked one can change, or it could not even turn on its second factor. Triggers, not permission by column,
-- because Drizzle names every column when it inserts.
create trigger user_admin_nexa_ao_criar before insert on "user" for each row
  when (new.admin_nexa and current_user in ('nx_auth', 'nx_app'))
  execute function recusar_alteracao('só o dono do banco marca conta da Nexa');
create trigger user_admin_nexa_ao_alterar before update on "user" for each row
  when (new.admin_nexa <> old.admin_nexa and current_user in ('nx_auth', 'nx_app'))
  execute function recusar_alteracao('só o dono do banco marca conta da Nexa');

create trigger convites_marca_unica before update on convites for each row
  when ((old.aceito_em is not null and new.aceito_em is distinct from old.aceito_em)
     or (old.anulado_em is not null and new.anulado_em is distinct from old.anulado_em))
  execute function recusar_alteracao('convite aceito ou anulado não muda mais');

-- An authorization that ended does not open again: it takes another one, with its own date.
create trigger responsaveis_fim_unico before update on responsaveis for each row
  when (old.fim is not null and new.fim is distinct from old.fim)
  execute function recusar_alteracao('autorização encerrada não muda mais');

-- An account without a confirmed e-mail lives in one arena only, even if the link there has ended, and never
-- manages one. Otherwise the manager of an arena, who can make a temporary password for it, would enter others.
create function conferir_conta_do_vinculo() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  confirmado boolean;
begin
  -- The lock puts simultaneous links of the same account in line: the second one sees what the first one saved.
  -- `no key`, because the foreign key of each one already holds a weaker lock on the row: with a plain
  -- `for update` they would wait for each other. It needs read committed, the default isolation.
  select "emailVerified" into confirmado from public."user" where id = new.conta_id for no key update;
  if confirmado then
    return null;
  end if;
  if new.papel = 'gestor' then
    raise exception 'gestor precisa de e-mail confirmado'
      using errcode = 'check_violation', constraint = 'vinculos_gestor_confirmado';
  end if;
  if exists (select from public.vinculos where conta_id = new.conta_id and arena_id <> new.arena_id) then
    raise exception 'conta sem e-mail confirmado vale em uma arena só'
      using errcode = 'check_violation', constraint = 'vinculos_sem_email_uma_arena';
  end if;
  return null;
end $$;

-- `after`, so that the RLS refuses first and the answer says nothing about another arena.
create trigger vinculos_conta after insert or update of arena_id, conta_id, papel on vinculos
  for each row execute function conferir_conta_do_vinculo();

-- Someone new only comes in through `aceitar_convite`, which runs as the owner. What the app saves by itself, a
-- promotion or a second role, is for whoever has an active link there with that same account. An ended link is not
-- enough, and the app cannot bring it back. No `security definer`: the query goes through the RLS of who saves.
-- The lock makes whoever takes that access away at the same moment wait, or makes this one wait and be refused.
create function conferir_vinculo_do_app() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  -- Taking access away needs no other link, so it has nobody to wait for.
  if tg_op = 'UPDATE' and new.situacao = 'inativo' then
    return new;
  end if;
  perform from public.vinculos v
  where v.arena_id = new.arena_id and v.pessoa_id = new.pessoa_id and v.conta_id = new.conta_id and v.situacao = 'ativo'
  limit 1 for share;
  if not found then
    raise exception 'sem convite, só quem já tem acesso na arena com esta conta'
      using errcode = 'check_violation', constraint = tg_name, table = tg_table_name, schema = tg_table_schema;
  end if;
  return new;
end $$;

create trigger vinculos_sem_convite before insert or update on vinculos
  for each row when (current_user = 'nx_app') execute function conferir_vinculo_do_app();

-- ---------------------------------------------------------------------------
-- What crosses arenas or reaches the accounts: a closed list, checked with its roles by tests/db/catalog.ts.
-- They run as the owner, so each one filters by itself.
-- ---------------------------------------------------------------------------

create function arena_por_slug(p_slug text) returns table (id uuid, nome text, situacao text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select a.id, a.nome, a.situacao from public.arenas a where a.slug = p_slug
$$;

-- The active links of the account in the context, with the phone it signs in with there, already masked.
create function meus_vinculos() returns table (arena_id uuid, slug text, arena text, papel text, telefone text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select a.id, a.slug, a.nome, v.papel, '(••) •••••-' || right(l.telefone, 4)
  from public.vinculos v
  join public.arenas a on a.id = v.arena_id
  left join public.logins_telefone l on l.arena_id = v.arena_id and l.pessoa_id = v.pessoa_id and l.conta_id = v.conta_id
  where v.conta_id = public.conta_atual() and v.situacao = 'ativo'
  order by a.nome, a.id, v.papel
$$;

-- Only in the arena of the context, and only while that person still has an active link with that account.
create function conta_por_telefone(p_telefone text) returns uuid
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select l.conta_id
  from public.logins_telefone l
  where l.arena_id = public.arena_atual() and l.telefone = p_telefone and exists (
    select from public.vinculos v
    where v.arena_id = l.arena_id and v.pessoa_id = l.pessoa_id and v.conta_id = l.conta_id and v.situacao = 'ativo'
  )
$$;

-- What the invite page shows before the person accepts. Works only in the arena of the invite.
create function ver_convite(p_token_hash text) returns table (arena text, papel text, telefone text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  -- A manager needs an e-mail, so the phone is not even offered.
  select a.nome, c.papel, case when c.papel <> 'gestor' then '(••) •••••-' || right(p.telefone_contato, 4) end
  from public.convites c
  join public.arenas a on a.id = c.arena_id
  join public.pessoas p on p.arena_id = c.arena_id and p.id = c.pessoa_id
  where c.token_hash = p_token_hash and c.arena_id = public.arena_atual()
    and c.aceito_em is null and c.anulado_em is null and c.expira_em > now() and p.situacao = 'ativa'
$$;

-- Links the account of the context to the person of the invite. Returns the role, or null for every refusal,
-- with nothing saved. Arena, person, role, phone and channel come from the invite, never from the caller.
-- The database cannot know whether the code sent by e-mail was checked: whoever calls it must do that, and
-- change the password and the sessions, in this same transaction.
create function aceitar_convite(p_token_hash text, p_versao text, p_termos boolean, p_maior_de_18 boolean, p_ip inet)
returns text language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  convite public.convites;
  conta public."user";
  canal_do_aceite text;
begin
  select * into convite from public.convites c
  where c.token_hash = p_token_hash and c.arena_id = public.arena_atual()
    and c.aceito_em is null and c.anulado_em is null and c.expira_em > now()
  for update;
  if not found or (convite.papel = 'gestor' and p_maior_de_18 is not true) then
    return null;
  end if;
  -- Not an e-mail that nobody confirmed, which may be of someone else, nor a Nexa account, which stays out of arenas.
  select * into conta from public."user" u
  where u.id = public.conta_atual() and not u.admin_nexa and (u."emailVerified" or u.email like '%@sem-email.invalid')
  for no key update;
  if not found then
    return null;
  end if;
  -- A person has one account in the arena: a second one would split their roles. The lock queues whoever is
  -- accepting another invite of the same person.
  perform from public.pessoas p
  where p.arena_id = convite.arena_id and p.id = convite.pessoa_id and p.situacao = 'ativa' for no key update;
  if not found or exists (
    select from public.vinculos v
    where v.arena_id = convite.arena_id and v.pessoa_id = convite.pessoa_id and v.conta_id <> conta.id and v.situacao = 'ativo'
  ) then
    return null;
  end if;
  -- Whoever has no e-mail got the link, and may get a password, from the manager: the record says so.
  canal_do_aceite := case when conta."emailVerified" then convite.canal else 'entregue_pelo_gestor' end;

  -- Everything in this block is saved together, or undone by the `exception`.
  begin
    -- The phone sign-in goes to the account that accepts. Another person of the arena may already use the
    -- number: who has an e-mail signs in with it, and who has not cannot go on.
    delete from public.logins_telefone l where l.arena_id = convite.arena_id and l.pessoa_id = convite.pessoa_id;
    insert into public.logins_telefone (arena_id, telefone, pessoa_id, conta_id)
      select p.arena_id, p.telefone_contato, p.id, conta.id from public.pessoas p
      where p.arena_id = convite.arena_id and p.id = convite.pessoa_id and p.telefone_contato is not null
      on conflict do nothing;
    if not found and not conta."emailVerified" then
      raise unique_violation;
    end if;

    insert into public.vinculos (arena_id, pessoa_id, conta_id, papel)
      values (convite.arena_id, convite.pessoa_id, conta.id, convite.papel)
      on conflict (arena_id, pessoa_id, papel) do update set conta_id = excluded.conta_id, situacao = 'ativo';

    insert into public.aceites (arena_id, quem_id, documento, versao, canal, ip)
      select convite.arena_id, convite.pessoa_id, d.documento, p_versao, canal_do_aceite, p_ip
      from (values ('termos_de_uso', p_termos), ('maior_de_18', p_maior_de_18)) d (documento, declarado)
      where d.declarado;

    insert into public.auditoria (arena_id, quem_id, acao, entidade, entidade_id)
      values (convite.arena_id, convite.pessoa_id, 'convite_aceito', 'convites', convite.id);

    update public.convites c set aceito_em = now() where c.arena_id = convite.arena_id and c.id = convite.id;
  exception
    -- The rules of `vinculos` and a phone or role already taken. The reason stays here.
    when check_violation or unique_violation then return null;
  end;
  return convite.papel;
end $$;

-- Saves a temporary password made by a manager: 24 hours, one use, and only for whoever has no e-mail.
-- False for every refusal, whatever the reason. A manager and a Nexa account always have a confirmed e-mail,
-- so that one condition leaves them out too.
create function preparar_provisoria(p_pessoa_id uuid, p_senha_hash text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  arena uuid := public.arena_atual();
  gestor uuid;
  conta uuid;
begin
  select v.pessoa_id into gestor from public.vinculos v
  where v.arena_id = arena and v.conta_id = public.conta_atual() and v.papel = 'gestor' and v.situacao = 'ativo';
  if not found or coalesce(p_senha_hash, '') = '' then
    return false;
  end if;
  select u.id into conta from public."user" u
  where not u."emailVerified" and exists (
    select from public.vinculos v
    where v.arena_id = arena and v.pessoa_id = p_pessoa_id and v.conta_id = u.id and v.situacao = 'ativo'
  )
  for no key update of u;
  if not found then
    return false;
  end if;
  update public.account set password = p_senha_hash, "updatedAt" = now()
  where "userId" = conta and "providerId" = 'credential';
  if not found then
    return false;
  end if;
  update public."user" set trocar_senha = true, provisoria_expira_em = now() + interval '24 hours',
    provisoria_usada_em = null, "updatedAt" = now()
  where id = conta;
  delete from public.session where "userId" = conta;
  delete from public.verification where conta_id = conta;
  insert into public.auditoria (arena_id, quem_id, acao, entidade, entidade_id)
  values (arena, gestor, 'senha_provisoria_gerada', 'pessoas', p_pessoa_id);
  return true;
end $$;

-- For the list of managers and the notices to them. The id of the account stays out.
create function gestores_da_arena() returns table (pessoa_id uuid, nome text, email text)
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select p.id, p.nome, u.email
  from public.vinculos v
  join public.pessoas p on p.arena_id = v.arena_id and p.id = v.pessoa_id
  join public."user" u on u.id = v.conta_id
  where v.arena_id = public.arena_atual() and v.papel = 'gestor' and v.situacao = 'ativo' and u."emailVerified"
  order by p.nome, p.id
$$;

-- Nexa changed the e-mail of someone who lost it: each arena of the person gets a line, which names neither
-- address nor any other arena. Run it in the transaction of the change.
create function registrar_troca_email(p_conta_id uuid, p_motivo text) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  insert into public.auditoria (arena_id, acao, entidade, entidade_id, campos_alterados, motivo)
  -- An empty reason breaks the closed list of `motivo`; a null one would pass.
  select distinct v.arena_id, 'email_trocado_pela_nexa', 'pessoas', v.pessoa_id, array['email'], coalesce(p_motivo, '')
  from public.vinculos v where v.conta_id = p_conta_id and v.situacao = 'ativo'
$$;

-- The three data of the privacy terms may come later: while one is missing, no authorization goes out.
create function cadastrar_arena(
  p_organizacao_id uuid, p_organizacao_nome text, p_plano text,
  p_nome text, p_slug text, p_cnpj text, p_endereco text, p_contato_privacidade text
) returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  organizacao uuid := p_organizacao_id;
  limite integer;
  arena uuid;
begin
  if organizacao is null then
    insert into public.organizacoes (nome, plano, limite_unidades)
    values (p_organizacao_nome, p_plano, case p_plano when 'premium' then 3 else 1 end)
    returning id into organizacao;
  end if;
  select o.limite_unidades into limite from public.organizacoes o where o.id = organizacao for update;
  if (select count(*) from public.arenas a where a.organizacao_id = organizacao) >= limite then
    raise exception 'a organização já tem todas as unidades do plano'
      using errcode = 'check_violation', constraint = 'organizacoes_limite_unidades';
  end if;
  insert into public.arenas (organizacao_id, nome, slug, cnpj, endereco, contato_privacidade)
  values (organizacao, p_nome, p_slug, p_cnpj, p_endereco, p_contato_privacidade)
  returning id into arena;
  return arena;
end $$;

-- Null keeps what is there.
create function corrigir_arena(p_id uuid, p_cnpj text, p_endereco text, p_contato_privacidade text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  update public.arenas a set cnpj = coalesce(p_cnpj, a.cnpj), endereco = coalesce(p_endereco, a.endereco),
    contato_privacidade = coalesce(p_contato_privacidade, a.contato_privacidade)
  where a.id = p_id;
  return found;
end $$;

-- Invites the first manager, or invites again when the e-mail was wrong or the link expired. It stops working for
-- good when someone accepts, even if the arena is left without a manager later: from then on it has data of people,
-- and Nexa cannot put anyone inside. Each invite leaves a line that the manager will see.
create function convidar_primeiro_gestor(p_arena_id uuid, p_nome text, p_email text, p_token_hash text)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  pessoa uuid;
  convite uuid;
begin
  -- Two locks: one against another call of this function, one against someone accepting right now.
  perform from public.arenas a where a.id = p_arena_id for update;
  if not found then
    return false;
  end if;
  select c.pessoa_id into pessoa from public.convites c
  where c.arena_id = p_arena_id and c.papel = 'gestor' and c.aceito_em is null and c.anulado_em is null
  for update;
  if exists (select from public.vinculos v where v.arena_id = p_arena_id and v.papel = 'gestor') then
    return false;
  end if;
  if pessoa is null then
    insert into public.pessoas (arena_id, nome, email_contato, maior_de_idade)
    values (p_arena_id, p_nome, p_email, true) returning id into pessoa;
  else
    update public.convites c set anulado_em = now()
    where c.arena_id = p_arena_id and c.pessoa_id = pessoa and c.papel = 'gestor' and c.aceito_em is null and c.anulado_em is null;
    update public.pessoas p set nome = p_nome, email_contato = p_email where p.arena_id = p_arena_id and p.id = pessoa;
  end if;
  insert into public.convites (arena_id, pessoa_id, papel, token_hash, canal)
  values (p_arena_id, pessoa, 'gestor', p_token_hash, 'enviado_pelo_sistema') returning id into convite;
  insert into public.auditoria (arena_id, acao, entidade, entidade_id)
  values (p_arena_id, 'gestor_convidado_pela_nexa', 'convites', convite);
  return true;
end $$;

-- Nothing about people: only whether someone ever managed the arena, which is when Nexa can no longer invite.
create function listar_arenas() returns table (
  id uuid, organizacao_id uuid, organizacao text, plano text, teste_ate timestamptz, nome text, slug text,
  cnpj text, endereco text, contato_privacidade text, situacao text, criado_em timestamptz, teve_gestor boolean
) language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select a.id, o.id, o.nome, o.plano, o.teste_ate, a.nome, a.slug,
    a.cnpj, a.endereco, a.contato_privacidade, a.situacao, a.criado_em,
    exists (select from public.vinculos v where v.arena_id = a.id and v.papel = 'gestor')
  from public.arenas a join public.organizacoes o on o.id = a.organizacao_id
  order by a.nome, a.id
$$;

-- ---------------------------------------------------------------------------
-- Isolation: forced on every table of an arena, for reading and for writing.
-- ---------------------------------------------------------------------------
alter table arenas enable row level security, force row level security;
create policy arena on arenas for select to nx_app using (id = (select arena_atual()));

alter table pessoas enable row level security, force row level security;
create policy arena on pessoas to nx_app
  using (arena_id = (select arena_atual())) with check (arena_id = (select arena_atual()));

alter table vinculos enable row level security, force row level security;
create policy arena on vinculos to nx_app
  using (arena_id = (select arena_atual())) with check (arena_id = (select arena_atual()));

alter table logins_telefone enable row level security, force row level security;
create policy arena on logins_telefone to nx_app
  using (arena_id = (select arena_atual())) with check (arena_id = (select arena_atual()));

alter table convites enable row level security, force row level security;
create policy arena on convites to nx_app
  using (arena_id = (select arena_atual())) with check (arena_id = (select arena_atual()));

alter table responsaveis enable row level security, force row level security;
create policy arena on responsaveis to nx_app
  using (arena_id = (select arena_atual())) with check (arena_id = (select arena_atual()));

alter table aceites enable row level security, force row level security;
create policy arena on aceites to nx_app
  using (arena_id = (select arena_atual())) with check (arena_id = (select arena_atual()));

alter table auditoria enable row level security, force row level security;
create policy arena on auditoria to nx_app
  using (arena_id = (select arena_atual())) with check (arena_id = (select arena_atual()));

-- ---------------------------------------------------------------------------
-- Permissions. nx_auth reaches no table of an arena: the RLS would not hold it, because it chooses the arena.
-- ---------------------------------------------------------------------------
grant select, insert, update, delete on "user", session, account, verification, "twoFactor", tentativas_login to nx_auth;
grant insert on registros_acesso to nx_auth;

grant select on arenas, logins_telefone to nx_app;
grant select, insert, update on pessoas to nx_app;
grant select, insert, update (situacao) on vinculos to nx_app;
grant select, insert, update (anulado_em) on convites to nx_app;
grant select, insert, update (login_do_menor, fim) on responsaveis to nx_app;
grant select, insert on aceites, auditoria to nx_app;

grant execute on function arena_atual(), conta_atual() to nx_app;
grant execute on function arena_por_slug(text) to nx_app, nx_auth;
grant execute on function preparar_provisoria(uuid, text), gestores_da_arena() to nx_app;
grant execute on function meus_vinculos(), conta_por_telefone(text), ver_convite(text),
  aceitar_convite(text, text, boolean, boolean, inet) to nx_auth;
grant execute on function registrar_troca_email(uuid, text), listar_arenas(),
  cadastrar_arena(uuid, text, text, text, text, text, text, text), corrigir_arena(uuid, text, text, text),
  convidar_primeiro_gestor(uuid, text, text, text) to nx_nexa;

-- migrate:down

drop table auditoria, aceites, responsaveis, convites, logins_telefone, vinculos, pessoas, arenas, organizacoes,
  registros_acesso, tentativas_login, "twoFactor", verification, account, session, "user";
do $$ begin execute format('grant temporary on database %I to public', current_database()); end $$;
drop function arena_atual(), conta_atual(), recusar_alteracao(), conferir_conta_do_vinculo(), conferir_vinculo_do_app(),
  arena_por_slug(text),
  meus_vinculos(), conta_por_telefone(text), ver_convite(text),
  aceitar_convite(text, text, boolean, boolean, inet), preparar_provisoria(uuid, text), gestores_da_arena(),
  registrar_troca_email(uuid, text), listar_arenas(), cadastrar_arena(uuid, text, text, text, text, text, text, text),
  corrigir_arena(uuid, text, text, text), convidar_primeiro_gestor(uuid, text, text, text);
-- The roles stay: they belong to the whole server, and another database may use them. Here they reach nothing.
