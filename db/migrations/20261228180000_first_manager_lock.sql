-- migrate:up

-- ---------------------------------------------------------------------------
-- Nexa invites the first manager again at the moment the person accepts the invite from before (A-74): each waited for the
-- other, and the database ended one of them. Only the lock of the arena changes.
-- ---------------------------------------------------------------------------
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

-- migrate:down

create or replace function convidar_primeiro_gestor(p_arena_id uuid, p_nome text, p_email text, p_token_hash text)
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
