#!/usr/bin/env bash
# DevPlanner task runner (Linux, macOS, WSL, Git Bash). Windows PowerShell: scripts/run.ps1.
# Usage: [ENV=local|staging|production] scripts/run.sh <command> [args]   (scripts/run.sh help)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
ENV="${ENV:-local}"
case "$ENV" in local|staging|production) ;; *) echo "ENV must be local, staging or production" >&2; exit 2;; esac
ENV_FILE=".env.$ENV"
export APP_ENV="$ENV"

compose() { docker compose -f docker-compose.yml -f "docker-compose.$ENV.yml" --env-file "$ENV_FILE" "$@"; }
need_env() {
  [[ -f "$ENV_FILE" ]] || { echo "Missing $ENV_FILE - run: ENV=$ENV scripts/run.sh setup" >&2; exit 1; }
  if [[ "$ENV" != local ]] && grep -q "^[^#]*change-me" "$ENV_FILE"; then
    echo "$ENV_FILE still contains 'change-me' placeholders - edit it first." >&2; exit 1
  fi
}
py() { if command -v python3 >/dev/null; then python3 "$@"; else python "$@"; fi; }
venv_bin() { [[ -d backend/.venv/Scripts ]] && echo "backend/.venv/Scripts" || echo "backend/.venv/bin"; }
load_env() { set -a; # shellcheck disable=SC1090
  source "$ENV_FILE"; set +a; }

usage() {
  cat <<'USAGE'
Docker (ENV=local|staging|production, default local):
  setup              create .env.<ENV> from its example (never overwrites)
  up                 build and start the whole stack in the background
  down               stop the stack (data volumes are kept)
  restart [svc]      restart all or one service
  build              (re)build images
  logs [svc]         follow logs
  ps                 list containers and health
  migrate            apply database migrations
  seed               create the platform admin (idempotent)
  seed-demo          create the four demo companies (idempotent)
  shell              shell inside the API container
  psql               PostgreSQL console
  backup             dump the database to backups/<env>-<timestamp>.sql.gz
  restore <file>     restore a dump (asks for confirmation)
  test               backend tests inside Docker (local only)
  clean              stop and DELETE volumes (asks for confirmation)
Without Docker (needs local PostgreSQL + Redis, Python 3.12+, Node 20+):
  install            create backend/.venv and install backend + frontend deps
  dev-api            run the API with reload on :8000 (optimisations run in-process)
  dev-web            run the Next.js dev server on :3000
  test-local         backend tests (pytest) + frontend lint/build
  lint               ruff + eslint
USAGE
}

confirm() { read -r -p "$1 [y/N] " ans; [[ "$ans" == y || "$ans" == Y ]]; }

cmd="${1:-help}"; shift || true
case "$cmd" in
  setup)
    if [[ -f "$ENV_FILE" ]]; then echo "$ENV_FILE already exists (left untouched)"
    else cp ".env.$ENV.example" "$ENV_FILE"; echo "Created $ENV_FILE"
         [[ "$ENV" != local ]] && echo "Edit $ENV_FILE and replace every 'change-me' value."; fi ;;
  up)       need_env; compose up -d --build "$@"; compose ps ;;
  down)     need_env; compose down "$@" ;;
  restart)  need_env; compose restart "$@" ;;
  build)    need_env; compose build "$@" ;;
  logs)     need_env; compose logs -f --tail=200 "$@" ;;
  ps)       need_env; compose ps ;;
  migrate)  need_env; compose run --rm migrate alembic upgrade head ;;
  seed)     need_env; compose run --rm migrate python -m app.cli.seed ;;
  seed-demo) need_env; compose run --rm migrate python -m app.cli.seed --demo ;;
  shell)    need_env; compose exec api sh ;;
  psql)     need_env; compose exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' ;;
  backup)
    need_env; mkdir -p backups
    out="backups/$ENV-$(date +%Y%m%d-%H%M%S).sql.gz"
    compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner' | gzip > "$out"
    echo "Backup written to $out" ;;
  restore)
    need_env; file="${1:?usage: restore <backups/file.sql.gz>}"
    confirm "Restore $file into the $ENV database? Current data will be replaced." || exit 1
    gunzip -c "$file" | compose exec -T db sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
    echo "Restored $file" ;;
  test)
    [[ "$ENV" == local ]] || { echo "Tests run against the local stack only" >&2; exit 1; }
    need_env
    compose run --rm -e TEST_REDIS_URL=redis://redis:6379/15 api pytest -q "$@" ;;
  clean)
    need_env; confirm "Stop $ENV and DELETE its database and redis volumes?" && compose down -v ;;
  install)
    [[ -d backend/.venv ]] || py -m venv backend/.venv
    "$(venv_bin)/pip" install -r backend/requirements/dev.txt
    (cd frontend && npm install) ;;
  dev-api)
    need_env; load_env
    export CELERY_TASK_ALWAYS_EAGER=true POSTGRES_HOST="${POSTGRES_HOST:-localhost}" REDIS_URL="redis://localhost:${REDIS_PORT:-6379}/0"
    cd backend && "../$(venv_bin)/alembic" upgrade head && "../$(venv_bin)/python" -m app.cli.seed ${SEED_ARGS:-} \
      && exec "../$(venv_bin)/uvicorn" app.main:app --reload --port "${API_PORT:-8000}" ;;
  dev-web)
    need_env; load_env; cd frontend && exec npm run dev -- -p "${WEB_PORT:-3000}" ;;
  test-local)
    (cd backend && "../$(venv_bin)/pytest" -q "$@")
    (cd frontend && npm run lint && npm run build) ;;
  lint)
    "$(venv_bin)/ruff" check backend
    (cd frontend && npm run lint) ;;
  help|-h|--help) usage ;;
  *) echo "Unknown command: $cmd" >&2; usage; exit 2 ;;
esac
