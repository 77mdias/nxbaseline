-- migrate:up
-- destrutiva: aprovada
-- The mark is for the `drop constraint` below, which comes back in the same command: no data goes away.

-- ---------------------------------------------------------------------------
-- The term of an invite. A check runs again at every change of the row, and `now()` is when the transaction began. So
-- whoever waited in line could neither accept nor void an invite made meanwhile, which looked like one of the future.
-- The check keeps only what is always true, and the triggers keep the rest: born now, and never with another term.
-- ---------------------------------------------------------------------------
alter table convites
  drop constraint convites_ate_7_dias,
  add constraint convites_ate_7_dias check (expira_em > criado_em and expira_em <= criado_em + interval '168 hours');

create trigger convites_criado_no_futuro before insert on convites for each row
  when (new.criado_em > now())
  execute function recusar_alteracao('convite não pode ser criado com data futura');

create trigger convites_prazo_fixo before update on convites for each row
  when (new.criado_em is distinct from old.criado_em or new.expira_em is distinct from old.expira_em)
  execute function recusar_alteracao('o prazo de um convite não muda');

-- ---------------------------------------------------------------------------
-- The account of a role that comes back. A link that ended keeps the account of that time, and the person may have
-- come back, by an invite, with another one. The database puts the account of today: the app does not choose it, and
-- goes on without permission on the column.
-- ---------------------------------------------------------------------------
create or replace function conferir_vinculo_do_app() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
begin
  -- Taking access away needs no other link, so it has nobody to wait for.
  if tg_op = 'UPDATE' and new.situacao = 'inativo' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.situacao = 'inativo' then
    -- `aceitar_convite` leaves each person with one account in the arena, so whichever active link is good.
    select v.conta_id into new.conta_id from public.vinculos v
    where v.arena_id = new.arena_id and v.pessoa_id = new.pessoa_id and v.situacao = 'ativo'
    limit 1 for share;
  else
    perform from public.vinculos v
    where v.arena_id = new.arena_id and v.pessoa_id = new.pessoa_id and v.conta_id = new.conta_id and v.situacao = 'ativo'
    limit 1 for share;
  end if;
  if not found then
    raise exception 'sem convite, só quem já tem acesso na arena com esta conta'
      using errcode = 'check_violation', constraint = tg_name, table = tg_table_name, schema = tg_table_schema;
  end if;
  return new;
end $$;

-- `vinculos_conta` looks at the columns the command names, not at the ones another trigger changes: without this one,
-- an account without a confirmed e-mail would manage an arena by getting back a role that was of another account.
create trigger vinculos_conta_ao_reativar after update of situacao on vinculos for each row
  when (old.situacao = 'inativo' and new.situacao = 'ativo')
  execute function conferir_conta_do_vinculo();

-- migrate:down

drop trigger vinculos_conta_ao_reativar on vinculos;
create or replace function conferir_vinculo_do_app() returns trigger language plpgsql set search_path = pg_catalog, pg_temp as $$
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
drop trigger convites_prazo_fixo on convites;
drop trigger convites_criado_no_futuro on convites;
alter table convites
  drop constraint convites_ate_7_dias,
  add constraint convites_ate_7_dias
    check (criado_em <= now() and expira_em > criado_em and expira_em <= criado_em + interval '168 hours');
