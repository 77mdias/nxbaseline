-- migrate:up

-- ---------------------------------------------------------------------------
-- Which account of Nexa did what (A-77). The trail of each arena goes on saying only that it was Nexa. No name, address or
-- value, and no foreign key: the line stays when the account goes away. Nobody but the owner reads it, and only the
-- functions below write in it.
-- ---------------------------------------------------------------------------
create table registros_nexa (
  id uuid primary key default gen_random_uuid(),
  conta_id uuid not null,
  acao text not null check (acao in ('arena_cadastrada', 'arena_corrigida', 'primeiro_gestor_convidado', 'email_trocado')),
  -- The arena, the invite or the account that changed, as `acao` says.
  alvo_id uuid not null,
  quando timestamptz not null default now()
);

-- Who is asking, in the functions of the panel. Without an account of Nexa in the context they do nothing at all.
create function conta_da_nexa() returns uuid language plpgsql stable set search_path = pg_catalog, pg_temp as $$
declare
  conta uuid;
begin
  select u.id into conta from public."user" u where u.id = public.conta_atual() and u.admin_nexa;
  if not found then
    raise exception 'só uma conta da Nexa faz isto' using errcode = 'insufficient_privilege';
  end if;
  return conta;
end $$;

-- ---------------------------------------------------------------------------
-- When the arena got its first manager (A-52). The link of that manager may go away with the person; this date may not, or
-- Nexa could put someone inside an arena that already has data.
-- ---------------------------------------------------------------------------
alter table arenas add column primeiro_gestor_em timestamptz;
update arenas a set primeiro_gestor_em = (select min(v.criado_em) from vinculos v where v.arena_id = a.id and v.papel = 'gestor');

create trigger arenas_primeiro_gestor_unico before update on arenas for each row
  when (old.primeiro_gestor_em is not null and new.primeiro_gestor_em is distinct from old.primeiro_gestor_em)
  execute function recusar_alteracao('a data do primeiro gestor não muda');

-- As the owner: whoever saves the link writes nothing in `arenas`.
create function marcar_primeiro_gestor() returns trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  update public.arenas a set primeiro_gestor_em = now() where a.id = new.arena_id and a.primeiro_gestor_em is null;
  return null;
end $$;

create trigger vinculos_primeiro_gestor after insert or update of papel on vinculos for each row
  when (new.papel = 'gestor')
  execute function marcar_primeiro_gestor();

-- Only the lock at the beginning is new.
create or replace function aceitar_convite(p_token_hash text, p_versao text, p_termos boolean, p_maior_de_18 boolean, p_ip inet)
returns text language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  convite public.convites;
  conta public."user";
  canal_do_aceite text;
begin
  -- Whoever comes in as the first manager leaves the date in the arena, so the arena goes before the invite, as in
  -- `convidar_primeiro_gestor`: the other way round, each would wait for the other (A-74).
  perform from public.arenas a
  where a.id = public.arena_atual() and a.primeiro_gestor_em is null and exists (
    select from public.convites c where c.arena_id = a.id and c.token_hash = p_token_hash and c.papel = 'gestor'
  )
  for no key update;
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

-- The arena says whether it has had a manager, and no longer the link. The rest is the record of who invited.
create or replace function convidar_primeiro_gestor(p_arena_id uuid, p_nome text, p_email text, p_token_hash text)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  nexa uuid := public.conta_da_nexa();
  teve_gestor boolean;
  pessoa uuid;
  convite uuid;
begin
  -- Against another call of this function, and against the first manager accepting right now, who also starts here.
  -- `no key`: the new rows of whoever accepts any other invite need the arena, by the foreign key.
  select a.primeiro_gestor_em is not null into teve_gestor from public.arenas a where a.id = p_arena_id for no key update;
  if not found or teve_gestor then
    return false;
  end if;
  select c.pessoa_id into pessoa from public.convites c
  where c.arena_id = p_arena_id and c.papel = 'gestor' and c.aceito_em is null and c.anulado_em is null;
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
  insert into public.registros_nexa (conta_id, acao, alvo_id) values (nexa, 'primeiro_gestor_convidado', convite);
  return true;
end $$;

create or replace function listar_arenas() returns table (
  id uuid, organizacao_id uuid, organizacao text, plano text, teste_ate timestamptz, nome text, slug text,
  cnpj text, endereco text, contato_privacidade text, situacao text, criado_em timestamptz, teve_gestor boolean
) language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select a.id, o.id, o.nome, o.plano, o.teste_ate, a.nome, a.slug,
    a.cnpj, a.endereco, a.contato_privacidade, a.situacao, a.criado_em,
    a.primeiro_gestor_em is not null
  from public.arenas a join public.organizacoes o on o.id = a.organizacao_id
  order by a.nome, a.id
$$;

-- In the next three, only the record is new.
create or replace function cadastrar_arena(
  p_organizacao_id uuid, p_organizacao_nome text, p_plano text,
  p_nome text, p_slug text, p_cnpj text, p_endereco text, p_contato_privacidade text
) returns uuid language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  nexa uuid := public.conta_da_nexa();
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
  insert into public.registros_nexa (conta_id, acao, alvo_id) values (nexa, 'arena_cadastrada', arena);
  return arena;
end $$;

create or replace function corrigir_arena(p_id uuid, p_cnpj text, p_endereco text, p_contato_privacidade text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  nexa uuid := public.conta_da_nexa();
begin
  update public.arenas a set cnpj = coalesce(p_cnpj, a.cnpj), endereco = coalesce(p_endereco, a.endereco),
    contato_privacidade = coalesce(p_contato_privacidade, a.contato_privacidade)
  where a.id = p_id;
  if not found then
    return false;
  end if;
  insert into public.registros_nexa (conta_id, acao, alvo_id) values (nexa, 'arena_corrigida', p_id);
  return true;
end $$;

create or replace function registrar_troca_email(p_conta_id uuid, p_motivo text) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  insert into public.auditoria (arena_id, acao, entidade, entidade_id, campos_alterados, motivo)
  -- An empty reason breaks the closed list of `motivo`; a null one would pass.
  select distinct v.arena_id, 'email_trocado_pela_nexa', 'pessoas', v.pessoa_id, array['email'], coalesce(p_motivo, '')
  from public.vinculos v where v.conta_id = p_conta_id and v.situacao = 'ativo';
  -- Also when the person is active in no arena.
  insert into public.registros_nexa (conta_id, acao, alvo_id) values (public.conta_da_nexa(), 'email_trocado', p_conta_id);
$$;

-- ---------------------------------------------------------------------------
-- Taking a manager away (A-73). Whoever makes a temporary password knows it, and may have put one of their own in its place.
-- ---------------------------------------------------------------------------

-- The lock is new: it makes whoever is taking this manager away wait, or makes this one wait and be refused.
create or replace function preparar_provisoria(p_pessoa_id uuid, p_senha_hash text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  arena uuid := public.arena_atual();
  gestor uuid;
  conta uuid;
begin
  select v.pessoa_id into gestor from public.vinculos v
  where v.arena_id = arena and v.conta_id = public.conta_atual() and v.papel = 'gestor' and v.situacao = 'ativo'
  for share;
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
  -- Not `now()`, when the transaction began: of two made at once, the one that waited for the account is the last.
  insert into public.auditoria (arena_id, quem_id, acao, entidade, entidade_id, quando)
  values (arena, gestor, 'senha_provisoria_gerada', 'pessoas', p_pessoa_id, clock_timestamp());
  return true;
end $$;

-- Ends what the manager who is leaving may still open: the accounts whose last temporary password in 7 days, the time of
-- an invite, was made by them. If another manager made one after it, the right person already got the account back.
--   Without a confirmed e-mail, the password stops, also one the person chose after it: the database does not know who
--   chose it. Whoever is right asks for another at the front desk ('provisoria').
--   With an e-mail confirmed since then, the account may be good in other arenas, where this one has no say: it loses only
--   what it has in this one, and comes back by an invite ('convite').
-- Never the one who asks, who has just proved to own the account, or the arena could be left without a manager.
-- Run it in the transaction that takes the manager away. Returns who lost access and what each one needs.
create function anular_provisorias_de(p_pessoa_id uuid) returns table (pessoa_id uuid, nome text, precisa text)
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  arena uuid := public.arena_atual();
  gestor uuid;
  contas uuid[];
  sem_email uuid[];
  com_email uuid[];
begin
  -- The managers first, as whoever changes one does. From here on nobody is in the middle of making a temporary password.
  perform from public.vinculos v
  where v.arena_id = arena and v.papel = 'gestor' and v.situacao = 'ativo' order by v.id for update;
  select v.pessoa_id into gestor from public.vinculos v
  where v.arena_id = arena and v.conta_id = public.conta_atual() and v.papel = 'gestor' and v.situacao = 'ativo';
  if not found then
    raise exception 'só um gestor ativo da arena anula provisórias' using errcode = 'insufficient_privilege';
  end if;

  contas := array(
    select v.conta_id
    from (
      -- What this function did counts too: it is not done again to someone who has come back since then.
      select distinct on (a.entidade_id) a.entidade_id, a.acao, a.quem_id
      from public.auditoria a
      where a.arena_id = arena and a.quando > now() - interval '168 hours'
        and a.acao in ('senha_provisoria_gerada', 'senha_provisoria_anulada', 'acesso_encerrado')
      order by a.entidade_id, a.quando desc
    ) ultima
    join public.vinculos v on v.arena_id = arena and v.pessoa_id = ultima.entidade_id and v.situacao = 'ativo'
    where ultima.acao = 'senha_provisoria_gerada' and ultima.quem_id = p_pessoa_id and v.conta_id <> public.conta_atual()
  );
  -- Always in this order, and only then whether the e-mail is confirmed: someone may be confirming it right now.
  perform from public."user" u where u.id = any (contas) order by u.id for no key update;
  select array_agg(u.id) filter (where not u."emailVerified"), array_agg(u.id) filter (where u."emailVerified")
  into sem_email, com_email from public."user" u where u.id = any (contas);

  return query
    select distinct p.id, p.nome, case when v.conta_id = any (com_email) then 'convite' else 'provisoria' end
    from public.vinculos v join public.pessoas p on p.arena_id = v.arena_id and p.id = v.pessoa_id
    where v.arena_id = arena and v.situacao = 'ativo' and v.conta_id = any (contas)
    order by 2, 1;
  insert into public.auditoria (arena_id, quem_id, acao, entidade, entidade_id, quando)
    select arena, gestor, case when v.conta_id = any (com_email) then 'acesso_encerrado' else 'senha_provisoria_anulada' end,
      'pessoas', v.pessoa_id, clock_timestamp()
    from public.vinculos v
    where v.arena_id = arena and v.situacao = 'ativo' and v.conta_id = any (contas)
    group by v.pessoa_id, v.conta_id;

  -- No password matches an empty hash.
  update public.account set password = '', "updatedAt" = now() where "userId" = any (sem_email) and "providerId" = 'credential';
  update public."user" set trocar_senha = false, provisoria_expira_em = null, provisoria_usada_em = null, "updatedAt" = now()
  where id = any (sem_email);
  delete from public.session where "userId" = any (sem_email);
  delete from public.verification where conta_id = any (sem_email);

  update public.vinculos v set situacao = 'inativo'
  where v.arena_id = arena and v.situacao = 'ativo' and v.conta_id = any (com_email);
end $$;

-- ---------------------------------------------------------------------------
-- The access log is kept for 6 months, and not longer (A-61).
-- ---------------------------------------------------------------------------

-- The time zone is fixed because the last day of a month depends on it, and nothing may go away before its time.
-- shortcut: no limit for each call and no index, because the routine runs every day and finds one day of lines; add both
-- if a day ever has hundreds of thousands.
create function descartar_registros_acesso() returns void
language sql security definer set search_path = pg_catalog, pg_temp set timezone = 'America/Sao_Paulo' as $$
  delete from public.registros_acesso r where r.quando < now() - interval '6 months'
$$;

grant execute on function anular_provisorias_de(uuid) to nx_app;
grant execute on function descartar_registros_acesso() to nx_auth;

-- migrate:down

drop function descartar_registros_acesso(), anular_provisorias_de(uuid);
create or replace function preparar_provisoria(p_pessoa_id uuid, p_senha_hash text) returns boolean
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

create or replace function registrar_troca_email(p_conta_id uuid, p_motivo text) returns void
language sql security definer set search_path = pg_catalog, pg_temp as $$
  insert into public.auditoria (arena_id, acao, entidade, entidade_id, campos_alterados, motivo)
  -- An empty reason breaks the closed list of `motivo`; a null one would pass.
  select distinct v.arena_id, 'email_trocado_pela_nexa', 'pessoas', v.pessoa_id, array['email'], coalesce(p_motivo, '')
  from public.vinculos v where v.conta_id = p_conta_id and v.situacao = 'ativo'
$$;

create or replace function corrigir_arena(p_id uuid, p_cnpj text, p_endereco text, p_contato_privacidade text) returns boolean
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
begin
  update public.arenas a set cnpj = coalesce(p_cnpj, a.cnpj), endereco = coalesce(p_endereco, a.endereco),
    contato_privacidade = coalesce(p_contato_privacidade, a.contato_privacidade)
  where a.id = p_id;
  return found;
end $$;

create or replace function cadastrar_arena(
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

create or replace function listar_arenas() returns table (
  id uuid, organizacao_id uuid, organizacao text, plano text, teste_ate timestamptz, nome text, slug text,
  cnpj text, endereco text, contato_privacidade text, situacao text, criado_em timestamptz, teve_gestor boolean
) language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select a.id, o.id, o.nome, o.plano, o.teste_ate, a.nome, a.slug,
    a.cnpj, a.endereco, a.contato_privacidade, a.situacao, a.criado_em,
    exists (select from public.vinculos v where v.arena_id = a.id and v.papel = 'gestor')
  from public.arenas a join public.organizacoes o on o.id = a.organizacao_id
  order by a.nome, a.id
$$;

create or replace function convidar_primeiro_gestor(p_arena_id uuid, p_nome text, p_email text, p_token_hash text)
returns boolean language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare
  pessoa uuid;
  convite uuid;
begin
  -- Two locks: one against another call of this function, one against someone accepting right now.
  -- `no key`: whoever is accepting holds the invite, and its new rows need the arena, by the foreign key.
  perform from public.arenas a where a.id = p_arena_id for no key update;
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

create or replace function aceitar_convite(p_token_hash text, p_versao text, p_termos boolean, p_maior_de_18 boolean, p_ip inet)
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

drop trigger vinculos_primeiro_gestor on vinculos;
drop trigger arenas_primeiro_gestor_unico on arenas;
drop function marcar_primeiro_gestor(), conta_da_nexa();
alter table arenas drop column primeiro_gestor_em;
drop table registros_nexa;
