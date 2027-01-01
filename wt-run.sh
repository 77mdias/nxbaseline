#!/usr/bin/env bash
# Runs a command isolated per git worktree (ports, names, temporary files) and injects the secrets with criptenv.
#
#   ./wt-run.sh --print                  shows the values of this worktree (no secrets)
#   ./wt-run.sh --no-secrets -- <cmd...> runs without criptenv: enough for local development
#   ./wt-run.sh -- <cmd...>              runs with secrets (criptenv run)
#   ./wt-run.sh --heavy -- <cmd...>      waits for the machine-wide lock (heavy tests)
#   ./wt-run.sh --init-env               creates the child environment and its API key (in the keyring)
#   ./wt-run.sh --drop-env               erases the child environment, which revokes the key
#   WT_SLOT=<1-400> forces the port slot, if two worktrees collide
# Secrets need the criptenv CLI 0.2.5 or newer.
set -euo pipefail

# ---- Project settings ------------------------------------------------------
WT_PROJECT=nxbaseline
CRIPTENV_PROJECT="${CRIPTENV_PROJECT:-}"            # criptenv project id (not a secret); empty until the project exists
CRIPTENV_PARENT="${CRIPTENV_PARENT:-development}"   # environment the children inherit from
CRIPTENV_TTL_DAYS="${CRIPTENV_TTL_DAYS:-7}"         # child and key erase themselves after this
WT_SERVICES=(APP DB MAIL)                           # each one becomes <NAME>_PORT, up to 20
# Extra variables, one KEY=value per line. The database is the disposable one in compose.yaml.
wt_extra_vars() { echo "DATABASE_URL_OWNER=postgres://postgres:postgres@127.0.0.1:$DB_PORT/nxbaseline?sslmode=disable"; }
# Values that are not secret and change per worktree: --init-env stores them in the child environment.
wt_child_overrides() { :; }
# ----------------------------------------------------------------------------

secrets=1 heavy=0 print=0 init_env=0 drop_env=0
while [ $# -gt 0 ]; do
  case "$1" in
    --print) print=1 ;;
    --init-env) init_env=1 ;;
    --drop-env) drop_env=1 ;;
    --no-secrets) secrets=0 ;;
    --heavy) heavy=1 ;;
    --) shift; break ;;
    *) break ;;
  esac
  shift
done

top=$(git rev-parse --show-toplevel)
name=$(basename "$top" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9' '-' | sed 's/^-*//; s/-*$//')
[ -n "$name" ] || { echo "wt-run: nome de worktree vazio" >&2; exit 1; }

# Fixed slot per worktree. Ports 20000-28019, below the ephemeral range of Linux (32768+).
# shortcut: the hash of two worktrees may collide; keep a slot registry if it happens often.
slot="${WT_SLOT:-$(( $(printf '%s/%s' "$WT_PROJECT" "$name" | cksum | cut -d' ' -f1) % 400 + 1 ))}"
[[ "$slot" =~ ^[1-9][0-9]{0,2}$ ]] && [ "$slot" -le 400 ] || { echo "wt-run: WT_SLOT vai de 1 a 400" >&2; exit 1; }

# One child environment per worktree: inherits everything and keeps only what changes.
CRIPTENV_ENV="${CRIPTENV_ENV:-${CRIPTENV_PARENT}/wt-${name}}"
proj=(-p "$CRIPTENV_PROJECT")

db="${WT_PROJECT}_${name}"
vars=(
  "WT_NAME=$name"
  "WT_SLOT=$slot"
  "CRIPTENV_ENV=$CRIPTENV_ENV"
  "COMPOSE_PROJECT_NAME=${WT_PROJECT}-${name}"
  "DB_NAME=$(printf '%s' "${db//-/_}" | cut -c1-63)"
  "WT_PREFIX=${WT_PROJECT}:${name}:"
  "TMPDIR=$top/.wt-tmp"
)
i=0
for svc in "${WT_SERVICES[@]}"; do
  vars+=("${svc}_PORT=$(( 20000 + slot * 20 + i ))")
  i=$(( i + 1 ))
done
for v in "${vars[@]}"; do declare "$v"; done   # the ports become variables for the project functions
mapfile -t extra < <(wt_extra_vars)
vars+=(${extra[@]+"${extra[@]}"})

# Keyring item with the read-only API key of the child.
keyring=(service criptenv project "$WT_PROJECT" item api-key env "$CRIPTENV_ENV")

if [ "$init_env" = 1 ] || [ "$drop_env" = 1 ]; then
  # These commands only touch the child environment of a worktree, never the parent.
  case "$CRIPTENV_ENV" in */wt-*) ;; *) echo "wt-run: '$CRIPTENV_ENV' não é ambiente de worktree" >&2; exit 1 ;; esac
fi

need_criptenv() {
  [ -n "$CRIPTENV_PROJECT" ] || { echo "wt-run: o projeto ainda não existe no criptenv. Use --no-secrets, ou defina CRIPTENV_PROJECT." >&2; exit 1; }
}

if [ "$drop_env" = 1 ]; then
  need_criptenv
  criptenv env delete "$CRIPTENV_ENV" --force "${proj[@]}"   # erasing the child revokes its keys
  secret-tool clear "${keyring[@]}" 2>/dev/null || true
  exit 0
fi

if [ "$init_env" = 1 ]; then
  need_criptenv
  if criptenv env show "$CRIPTENV_ENV" "${proj[@]}" >/dev/null 2>&1; then
    echo "wt-run: $CRIPTENV_ENV já existe"
  else
    criptenv env create "$CRIPTENV_ENV" --parent "$CRIPTENV_PARENT" --ttl "${CRIPTENV_TTL_DAYS}d" "${proj[@]}"
  fi
  # `set` encrypts here, so it asks for the vault password. The list is read before the loop to keep stdin free.
  mapfile -t overrides < <(wt_child_overrides)
  for kv in ${overrides[@]+"${overrides[@]}"}; do
    [ -n "$kv" ] || continue
    criptenv set "$kv" -e "$CRIPTENV_ENV" --config "${proj[@]}" >/dev/null \
      || { echo "wt-run: falhou ao gravar ${kv%%=*} em $CRIPTENV_ENV (rode no terminal para digitar a senha do cofre)" >&2; exit 1; }
    echo "wt-run: ${kv%%=*} gravado em $CRIPTENV_ENV"
  done
  # The key dies with the child, but the copy stays in the keyring: only one the server still lists is valid.
  # shortcut: the list cuts names at 24 letters; if two worktrees start alike, run --drop-env first.
  listed=$(printf 'wt-%s' "$name" | cut -c1-24)
  if command -v secret-tool >/dev/null && ! { secret-tool lookup "${keyring[@]}" >/dev/null 2>&1 \
    && criptenv api-keys list "${proj[@]}" | grep "^$listed " >/dev/null; }; then
    # The key shows up only once: it goes straight from criptenv to the keyring, never to the screen.
    key=$(criptenv api-keys create -n "wt-$name" --env "$CRIPTENV_ENV" --expires-days "$CRIPTENV_TTL_DAYS" "${proj[@]}" \
      | grep -oE 'cek_[A-Za-z0-9_-]+' | head -1 || true)
    [ -n "$key" ] || { echo "wt-run: não consegui criar a API key do filho" >&2; exit 1; }
    printf '%s' "$key" | secret-tool store --label "criptenv $WT_PROJECT $CRIPTENV_ENV" "${keyring[@]}"
    unset key
    echo "wt-run: API key só leitura de $CRIPTENV_ENV guardada no chaveiro"
  fi
  exit 0
fi

if [ "$print" = 1 ]; then printf '%s\n' "${vars[@]}"; exit 0; fi
[ $# -gt 0 ] || { echo "uso: wt-run.sh [--no-secrets] [--heavy] -- <comando...>" >&2; exit 2; }

mkdir -p "$top/.wt-tmp"
export "${vars[@]}"   # so compose can read ${APP_PORT} and the others

if [ "$heavy" = 1 ] && command -v pesado >/dev/null; then
  # Queue of this machine, with a memory ceiling for each job (~/.local/bin/pesado). Same lock as the flock below.
  set -- pesado -- "$@"
elif [ "$heavy" = 1 ]; then
  # Machine-wide lock: the command inherits it and it is released when the command ends.
  exec 9>"${XDG_RUNTIME_DIR:-/tmp}/wt-run-heavy.lock"
  flock -n 9 || { echo "wt-run: outro worktree está rodando testes pesados, aguardando..." >&2; flock 9; }
fi

if [ "$secrets" = 1 ]; then
  need_criptenv
  # `env` after criptenv: the values of the worktree win over secrets with the same name.
  exec criptenv run -e "$CRIPTENV_ENV" "${proj[@]}" -- env "${vars[@]}" "$@"
fi
exec "$@"
