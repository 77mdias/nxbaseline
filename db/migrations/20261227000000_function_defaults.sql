-- migrate:up

-- Postgres lets everyone execute a new function. From here on, each one is granted by name.
alter default privileges revoke execute on functions from public;

-- migrate:down

alter default privileges grant execute on functions to public;
