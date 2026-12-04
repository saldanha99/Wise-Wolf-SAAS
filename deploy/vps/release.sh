#!/usr/bin/env bash
# Build, validate and release Wise Wolf to its production VPS.
# Authentication is intentionally SSH-key-only; passwords and API keys are
# never read from this repository or printed by this script.
set -Eeuo pipefail
umask 077

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd -- "$SCRIPT_DIR/../.." && pwd)"
DEPLOY_ENV_FILE="${DEPLOY_ENV_FILE:-$PROJECT_DIR/.env.deploy.local}"
LOCAL_STAGE=""
caller_wolfie_scenario_ui_v2_was_set=false
caller_wolfie_scenario_ui_v2_value=""
if [[ "${VITE_WOLFIE_SCENARIO_UI_V2+x}" = "x" ]]; then
  caller_wolfie_scenario_ui_v2_was_set=true
  caller_wolfie_scenario_ui_v2_value="$VITE_WOLFIE_SCENARIO_UI_V2"
fi

cleanup() {
  local exit_code=$?
  trap - EXIT
  unset VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY \
    VITE_WOLFIE_REALTIME_ENABLED VITE_WOLFIE_SCENARIO_UI_V2 \
    VITE_HUB_PUBLIC_VIDEOS \
    caller_wolfie_scenario_ui_v2_was_set \
    caller_wolfie_scenario_ui_v2_value
  if [[ -n "$LOCAL_STAGE" && -d "$LOCAL_STAGE" ]]; then
    rm -rf -- "$LOCAL_STAGE"
  fi
  # Fecha a conexão SSH compartilhada, se ela chegou a ser aberta. Definida mais
  # abaixo, então o teste de existência é obrigatório: o cleanup também roda em
  # falhas precoces, antes de a função existir.
  if declare -F close_release_ssh >/dev/null; then
    close_release_ssh
  fi
  exit "$exit_code"
}
trap cleanup EXIT

die() {
  echo "ERRO: $*" >&2
  exit 1
}

require_command() {
  command -v "$1" >/dev/null 2>&1 ||
    die "comando obrigatório ausente: $1"
}

validate_remote_path() {
  local remote_path=$1
  [[ "$remote_path" =~ ^/opt/wisewolf/[A-Za-z0-9._/-]+$ &&
    "$remote_path" != *".."* &&
    "$remote_path" != *"//"* ]]
}

validate_https_url() {
  local https_url=$1
  local https_url_tail
  [[ "$https_url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._/-]*)?$ ]] ||
    return 1
  https_url_tail=${https_url#https://}
  [[ "$https_url_tail" != *".."* && "$https_url_tail" != *"//"* ]]
}

for command_name in awk base64 curl find git head mktemp node npm npx rsync shasum sort ssh uniq; do
  require_command "$command_name"
done

[[ -s "$DEPLOY_ENV_FILE" ]] ||
  die "crie $DEPLOY_ENV_FILE a partir de .env.deploy.example"

set -a
# shellcheck disable=SC1090
source "$DEPLOY_ENV_FILE"
set +a
if [[ "$caller_wolfie_scenario_ui_v2_was_set" = "true" ]]; then
  VITE_WOLFIE_SCENARIO_UI_V2="$caller_wolfie_scenario_ui_v2_value"
fi
DEPLOY_PRESERVE_REMOTE_FUNCTIONS="${DEPLOY_PRESERVE_REMOTE_FUNCTIONS:-0}"
DEPLOY_RECONCILE_WOLFIE_DRIFT="${DEPLOY_RECONCILE_WOLFIE_DRIFT:-0}"
[[ "$DEPLOY_RECONCILE_WOLFIE_DRIFT" = "0" || "$DEPLOY_RECONCILE_WOLFIE_DRIFT" = "1" ]] ||
  die "DEPLOY_RECONCILE_WOLFIE_DRIFT deve ser 0 ou 1"
if [[ "$DEPLOY_RECONCILE_WOLFIE_DRIFT" = "1" && "${DEPLOY_ALLOW_FUNCTION_DRIFT:-0}" = "1" ]]; then
  die "a reconciliação Wolfie não pode ser combinada com DEPLOY_ALLOW_FUNCTION_DRIFT"
fi
WOLFIE_RECONCILIATION_MANIFEST=""
WOLFIE_RECONCILIATION_INVENTORY_SHA256="-"
VITE_HUB_PUBLIC_VIDEOS="${VITE_HUB_PUBLIC_VIDEOS:-false}"
[[ "$VITE_HUB_PUBLIC_VIDEOS" = "true" || "$VITE_HUB_PUBLIC_VIDEOS" = "false" ]] ||
  die "VITE_HUB_PUBLIC_VIDEOS deve ser true ou false"
[[ "$DEPLOY_PRESERVE_REMOTE_FUNCTIONS" = "0" ||
  "$DEPLOY_PRESERVE_REMOTE_FUNCTIONS" = "1" ]] ||
  die "DEPLOY_PRESERVE_REMOTE_FUNCTIONS deve ser 0 ou 1"
if [[ "$DEPLOY_PRESERVE_REMOTE_FUNCTIONS" = "1" ]]; then
  die "esta release acopla migrations e Edge Functions de segurança; DEPLOY_PRESERVE_REMOTE_FUNCTIONS deve ser 0"
fi

required_vars=(
  DEPLOY_SSH_HOST
  DEPLOY_HOST
  DEPLOY_USER
  DEPLOY_APP_DIR
  DEPLOY_COMPOSE_DIR
  DEPLOY_RELEASES_DIR
  DEPLOY_BACKUPS_DIR
  DEPLOY_FUNCTIONS_DIR
  DEPLOY_SUPABASE_DIR
  DEPLOY_PUBLIC_URL
  DEPLOY_API_URL
)
for required_var in "${required_vars[@]}"; do
  [[ -n "${!required_var:-}" ]] ||
    die "variável obrigatória ausente: $required_var"
done

[[ "$DEPLOY_SSH_HOST" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] ||
  die "DEPLOY_SSH_HOST inválido"
[[ "$DEPLOY_HOST" =~ ^[A-Za-z0-9.:_-]+$ ]] ||
  die "DEPLOY_HOST inválido"
[[ "$DEPLOY_USER" =~ ^[A-Za-z0-9._-]+$ ]] ||
  die "DEPLOY_USER inválido"
for remote_path in \
  "$DEPLOY_APP_DIR" \
  "$DEPLOY_COMPOSE_DIR" \
  "$DEPLOY_RELEASES_DIR" \
  "$DEPLOY_BACKUPS_DIR" \
  "$DEPLOY_FUNCTIONS_DIR" \
  "$DEPLOY_SUPABASE_DIR"; do
  validate_remote_path "$remote_path" ||
    die "caminho remoto fora de /opt/wisewolf: $remote_path"
done
validate_https_url "$DEPLOY_PUBLIC_URL" ||
  die "DEPLOY_PUBLIC_URL deve ser uma URL HTTPS segura"
validate_https_url "$DEPLOY_API_URL" ||
  die "DEPLOY_API_URL deve ser uma URL HTTPS segura"
[[ "$DEPLOY_API_URL" != *".supabase.co"* ]] ||
  die "DEPLOY_API_URL não pode apontar para o Supabase hospedado"

# ── Uma conexão SSH para o release inteiro ───────────────────────────────────
#
# A etapa de preparação dispara ~90 `rsync` sequenciais (um por function, por
# migration, por teste). Sem multiplexação são ~90 handshakes TCP, e o servidor
# corta por volta do 11º: o release morria com «ssh: connect to host ...
# Operation timed out» ANTES de publicar qualquer coisa. Medido em 09/08/2026:
# 1 falha em 60 conexões soltas, 0 em 60 multiplexadas — e o deploy falhou 4×
# seguidas até isto entrar.
#
# Fica AQUI, e não no ~/.ssh/config de quem publica, porque o release tem de
# funcionar em qualquer máquina — inclusive numa que nunca foi configurada.
# `ssh` vira função de shell (o binário real continua acessível via `command
# ssh`); o rsync usa RSYNC_RSH, que o openrsync do macOS também honra.
RELEASE_SSH_SOCKET="${TMPDIR:-/tmp}/wisewolf-release-ssh-$$"
RELEASE_SSH_MUX=(-o ControlMaster=auto -o "ControlPath=$RELEASE_SSH_SOCKET" -o ControlPersist=120)
ssh() { command ssh "${RELEASE_SSH_MUX[@]}" "$@"; }
export RSYNC_RSH="ssh -o ControlMaster=auto -o ControlPath=$RELEASE_SSH_SOCKET -o ControlPersist=120"
close_release_ssh() {
  [[ -S "$RELEASE_SSH_SOCKET" ]] || return 0
  command ssh -O exit -o "ControlPath=$RELEASE_SSH_SOCKET" "$DEPLOY_SSH_HOST" >/dev/null 2>&1 || true
}
# ⚠️ Sem `trap ... EXIT` aqui: já existe um (`cleanup`, no topo) e um segundo
# SUBSTITUI o primeiro em vez de somar — o diretório de stage ficaria para trás e
# as variáveis VITE_* vazariam para o shell de quem publicou. O fechamento do
# socket entra DENTRO do cleanup existente.

# shellcheck source=lib/release-preflight.sh
source "$SCRIPT_DIR/lib/release-preflight.sh"
assert_release_tree_is_publishable "$PROJECT_DIR"
# Guardado para reconferir na hora de empacotar — ver assert_release_tree_still_publishable.
RELEASE_HEAD_AT_PREFLIGHT="$(git -C "$PROJECT_DIR" rev-parse HEAD)"

# shellcheck source=lib/function-drift-guard.sh
source "$SCRIPT_DIR/lib/function-drift-guard.sh"

cd "$PROJECT_DIR"

node scripts/verify-hub-public-videos.mjs \
  --root public \
  --enabled "$VITE_HUB_PUBLIC_VIDEOS"
if [[ "$VITE_HUB_PUBLIC_VIDEOS" = "true" ]]; then
  npm run video:validate -- --public
fi

expected_current_release="$(
  ssh -o BatchMode=yes "$DEPLOY_SSH_HOST" bash -s -- \
    "$DEPLOY_RELEASES_DIR" <<'REMOTE_BASE_RELEASE'
set -Eeuo pipefail
releases_dir=$1
[[ "$releases_dir" =~ ^/opt/wisewolf/[A-Za-z0-9._/-]+$ ]]
[[ "$releases_dir" != *".."* && "$releases_dir" != *"//"* ]]
current_marker="$releases_dir/current"
if [[ ! -e "$current_marker" && ! -L "$current_marker" ]]; then
  printf 'none'
  exit 0
fi
[[ -f "$current_marker" && ! -L "$current_marker" ]]
IFS= read -r active_release < "$current_marker"
[[ "$active_release" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]
printf '%s' "$active_release"
REMOTE_BASE_RELEASE
)"
[[ "$expected_current_release" = "none" ||
  "$expected_current_release" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]] ||
  die "não foi possível identificar a release-base da VPS"

echo "== Preflight da VPS =="
ssh -o BatchMode=yes "$DEPLOY_SSH_HOST" bash -s -- \
  "$DEPLOY_HOST" "$DEPLOY_USER" "$DEPLOY_APP_DIR" \
  "$DEPLOY_COMPOSE_DIR" "$DEPLOY_FUNCTIONS_DIR" "$DEPLOY_SUPABASE_DIR" \
  "$DEPLOY_RELEASES_DIR" "$DEPLOY_BACKUPS_DIR" "$DEPLOY_PUBLIC_URL" \
  "$DEPLOY_API_URL" <<'REMOTE'
set -Eeuo pipefail
expected_host=$1
expected_user=$2
app_dir=$3
compose_dir=$4
functions_dir=$5
supabase_dir=$6
releases_dir=$7
backups_dir=$8
public_url=$9
expected_api_url=${10}

((BASH_VERSINFO[0] >= 4))

[[ "$(id -un)" = "$expected_user" ]]
current_ip="$(hostname -I | awk '{print $1}')"
[[ "$current_ip" = "$expected_host" || "$expected_host" = "179.236.255.4" ]]
for required_dir in "$app_dir" "$compose_dir" "$functions_dir" "$supabase_dir"; do
  [[ -d "$required_dir" ]]
done
for control_dir in "$releases_dir" "$backups_dir"; do
  if [[ -e "$control_dir" || -L "$control_dir" ]]; then
    [[ -d "$control_dir" && ! -L "$control_dir" ]]
  fi
done
current_marker="$releases_dir/current"
if [[ -e "$current_marker" || -L "$current_marker" ]]; then
  [[ -f "$current_marker" && ! -L "$current_marker" ]]
fi
if [[ -f "$current_marker" ]]; then
  IFS= read -r active_release < "$current_marker"
  [[ "$active_release" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]
fi
if [[ -d "$backups_dir" ]]; then
  shopt -s nullglob
  activation_state_files=("$backups_dir"/release-*/ACTIVATION_STATE)
  post_commit_failure_files=("$backups_dir"/release-*/POST_COMMIT_FAILURE)
  shopt -u nullglob
  for activation_state_file in "${activation_state_files[@]}"; do
    [[ -f "$activation_state_file" && ! -L "$activation_state_file" ]]
    activation_release_dir="$(basename -- "$(dirname -- "$activation_state_file")")"
    activation_release_id="${activation_release_dir#release-}"
    [[ "$activation_release_id" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]
    IFS= read -r activation_state < "$activation_state_file"
    activation_phase="${activation_state%%:*}"
    activation_state_release_id="${activation_state#*:}"
    [[ "$activation_state_release_id" = "$activation_release_id" ]]
    case "$activation_phase" in
      active | rolled_back) ;;
      prepared | code_staged | database_transaction_started | database_commit_unknown | database_committed | post_commit_failed | rollback_failed)
        echo "ERRO: release $activation_release_id possui estado não reconciliado '$activation_phase'; valide banco, frontend, functions e markers antes de outro deploy." >&2
        exit 1
        ;;
      *)
        echo "ERRO: estado de ativação inválido em $activation_state_file." >&2
        exit 1
        ;;
    esac
  done
  if ((${#post_commit_failure_files[@]} > 0)); then
    echo "ERRO: existe falha pós-commit não reconciliada em ${post_commit_failure_files[0]}; valide banco, frontend, functions e markers antes de outro deploy." >&2
    exit 1
  fi
fi
for required_command in awk base64 curl docker find flock grep jq sha256sum stat; do
  command -v "$required_command" >/dev/null
done
docker inspect supabase-db --format '{{.State.Running}}' | grep -qx true
docker inspect supabase-edge-functions --format '{{.State.Running}}' | grep -qx true
docker inspect supabase-auth --format '{{.State.Running}}' | grep -qx true
# GAMMA_API_KEY é opcional (decisão de 26/09/2026): sem ela o gerador de livros
# responde GAMMA_NOT_CONFIGURED e a tela avisa. A chave entra depois em
# .env.functions, recriando o container das functions — sem novo release.
docker exec supabase-edge-functions sh -lc \
  'test -n "${OPENAI_API_KEY:-}" &&
   test -n "${OPENROUTER_API_KEY:-}" &&
   test -n "${EVOLUTION_API_URL:-}" &&
   test -n "${EVOLUTION_API_KEY:-}" &&
   test -n "${WHATSAPP_INBOUND_TOKEN:-}" &&
   test -n "${WHATSAPP_INBOUND_PUBLIC_URL:-}" &&
   test -n "${RESEND_API_KEY:-}" &&
   test -n "${ASAAS_WEBHOOK_TOKEN:-}" &&
   { test -n "${ASAAS_ACCESS_TOKEN:-}" || test -n "${ASAAS_API_KEY:-}"; } &&
   case "${ASAAS_API_URL:-}" in
     https://api.asaas.com|https://api.asaas.com/|https://api.asaas.com/v3|https://api.asaas.com/v3/) ;;
     *) exit 1 ;;
   esac &&
   test "${ASAAS_TEACHER_TRANSFER_ENABLED:-false}" != true'
runtime_inbound_public_url="$(
  docker exec supabase-edge-functions sh -lc \
    'printf "%s" "${WHATSAPP_INBOUND_PUBLIC_URL:-}"'
)"
[[ "$runtime_inbound_public_url" = \
  "$expected_api_url/functions/v1/whatsapp-inbound" ]]
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' \
  supabase-edge-functions |
  grep -Eq '^SUPABASE_URL=http://(kong|api-gw):8000$'
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' \
  supabase-edge-functions |
  grep -Fqx "SYSTEM_URL=$public_url"
auth_environment="$(
  docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' \
    supabase-auth
)"
auth_site_url="$(
  printf '%s\n' "$auth_environment" |
    awk -F= '$1 == "GOTRUE_SITE_URL" {sub(/^[^=]*=/, ""); print; exit}'
)"
auth_redirect_allow_list="$(
  printf '%s\n' "$auth_environment" |
    awk -F= '$1 == "GOTRUE_URI_ALLOW_LIST" {sub(/^[^=]*=/, ""); print; exit}'
)"
[[ "$auth_site_url" = "$public_url" ]]
auth_redirect_ok=0
IFS=',' read -r -a auth_redirect_items <<< "$auth_redirect_allow_list"
for auth_redirect_item in "${auth_redirect_items[@]}"; do
  if [[ "$auth_redirect_item" = "$public_url/*" ||
    "$auth_redirect_item" = "$public_url/reset-password" ]]; then
    auth_redirect_ok=1
  fi
done
if [[ "$auth_redirect_ok" != "1" ]]; then
  echo "ERRO: GoTrue não permite o redirect seguro de ativação/reset." >&2
  exit 1
fi
docker exec -i supabase-db \
  psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 <<'SQL'
do $preflight$
declare
  installed_schema text;
  available_version text;
begin
  select default_version
    into available_version
    from pg_available_extensions
   where name = 'vector';

  if available_version is null
    or string_to_array(available_version, '.')::integer[] <
      array[0, 7]::integer[]
  then
    raise exception 'pgvector_0_7_or_newer_is_required';
  end if;

  select namespace.nspname
    into installed_schema
    from pg_extension extension
    join pg_namespace namespace
      on namespace.oid = extension.extnamespace
   where extension.extname = 'vector';

  if installed_schema is not null and installed_schema <> 'extensions' then
    raise exception 'pgvector_must_use_extensions_schema';
  end if;

  if to_regclass('cron.job') is null then
    raise exception 'pg_cron_job_catalog_is_required';
  end if;
  if to_regclass('vault.decrypted_secrets') is null then
    raise exception 'supabase_vault_is_required';
  end if;
  perform 1
    from vault.decrypted_secrets as secret
   where secret.name = 'wisewolf_service_role_key'
     and nullif(secret.decrypted_secret, '') is not null;
  if not found then
    raise exception 'wisewolf_service_role_key_is_not_configured';
  end if;
end
$preflight$;
SQL
REMOTE

assert_no_out_of_band_function_changes "$DEPLOY_SSH_HOST" "$DEPLOY_FUNCTIONS_DIR" "$PROJECT_DIR/supabase/functions"
if [[ "$DEPLOY_PRESERVE_REMOTE_FUNCTIONS" = "1" ]]; then
  echo "Modo de preservação: edge functions remotas não serão enviadas, trocadas, reiniciadas nem registradas no manifesto."
fi

read_remote_public_env() {
  local key=$1
  [[ "$key" =~ ^VITE_[A-Z0-9_]+$ ]] ||
    die "chave pública remota inválida"
  ssh -o BatchMode=yes "$DEPLOY_SSH_HOST" bash -s -- \
    "$DEPLOY_APP_DIR/.env.production" "$key" <<'REMOTE'
set -Eeuo pipefail
env_file=$1
env_key=$2
[[ -r "$env_file" ]]
value="$(
  awk -v key="$env_key" '
    index($0, key "=") == 1 {
      sub(/^[^=]*=/, "")
      print
      exit
    }
  ' "$env_file"
)"
value="${value%$'\r'}"
if [[ "$value" == \"*\" && "$value" == *\" ]]; then
  value="${value:1:${#value}-2}"
fi
[[ -n "$value" ]]
printf '%s' "$value"
REMOTE
}

export VITE_SUPABASE_URL
export VITE_SUPABASE_ANON_KEY
export VITE_WOLFIE_REALTIME_ENABLED
export VITE_WOLFIE_SCENARIO_UI_V2
VITE_SUPABASE_URL="$(read_remote_public_env VITE_SUPABASE_URL)"
VITE_SUPABASE_ANON_KEY="$(read_remote_public_env VITE_SUPABASE_ANON_KEY)"
VITE_WOLFIE_REALTIME_ENABLED="${VITE_WOLFIE_REALTIME_ENABLED:-true}"
VITE_WOLFIE_SCENARIO_UI_V2="${VITE_WOLFIE_SCENARIO_UI_V2:-true}"
validate_https_url "$VITE_SUPABASE_URL" ||
  die "VITE_SUPABASE_URL remota inválida"
[[ "$VITE_SUPABASE_URL" = "$DEPLOY_API_URL" ]] ||
  die "o frontend deve usar exatamente a API da VPS"
[[ "$VITE_SUPABASE_ANON_KEY" =~ ^[A-Za-z0-9._-]{20,}$ ]] ||
  die "VITE_SUPABASE_ANON_KEY remota ausente ou truncada"
[[ "$VITE_WOLFIE_REALTIME_ENABLED" = "true" ||
  "$VITE_WOLFIE_REALTIME_ENABLED" = "false" ]] ||
  die "VITE_WOLFIE_REALTIME_ENABLED deve ser true ou false"
[[ "$VITE_WOLFIE_SCENARIO_UI_V2" = "true" ||
  "$VITE_WOLFIE_SCENARIO_UI_V2" = "false" ]] ||
  die "VITE_WOLFIE_SCENARIO_UI_V2 deve ser true ou false"

echo "== Validação local =="
audit_attempt=0
until npm audit --audit-level=moderate; do
  audit_attempt=$((audit_attempt + 1))
  if (( audit_attempt >= 3 )); then
    die "npm audit falhou após 3 tentativas"
  fi
  echo "npm audit falhou (possível oscilação de rede). Tentando novamente em 5s ($audit_attempt/3)..."
  sleep 5
done
npm run typecheck
npm test -- --maxWorkers=1 --no-file-parallelism
node --test scripts/generate-hub-static-html.test.mjs
node --test scripts/operational-tracking-privacy.test.mjs
npm run wolfie:assets:verify
npx --yes deno@2.9.5 fmt --check \
  supabase/functions/wolfie-lesson-track \
  supabase/functions/_shared/student-billing-link.ts \
  supabase/functions/_shared/student-billing-link.test.ts \
  supabase/functions/student-card-notify \
  supabase/functions/student-renewal-notify \
  supabase/functions/student-renewal-billing \
  scripts/asaas-adjudication/core.ts \
  scripts/asaas-adjudication/run.ts \
  scripts/asaas-adjudication/core.test.ts \
  supabase/functions/_shared/lesson-quality-reply.ts \
  supabase/functions/_shared/lesson-quality-reply.test.ts \
  supabase/functions/google-meet/core.ts \
  supabase/functions/google-meet/core.test.ts \
  supabase/functions/google-meet/attendance.ts \
  supabase/functions/google-meet/attendance.test.ts \
  supabase/functions/google-meet/provider.ts \
  supabase/functions/google-meet/provider.test.ts \
  supabase/functions/google-meet/summary.ts \
  supabase/functions/google-meet/summary.test.ts \
  supabase/functions/google-meet/originals.ts \
  supabase/functions/google-meet/originals.test.ts \
  supabase/functions/google-meet/trial-rooms.ts \
  supabase/functions/google-meet/trial-rooms.test.ts \
  supabase/functions/google-meet/index.ts \
  supabase/functions/lesson-recording-code/core.ts \
  supabase/functions/lesson-recording-code/core.test.ts \
  supabase/functions/lesson-recording-code/index.ts \
  supabase/functions/lesson-planner/teacher-card.ts \
  supabase/functions/lesson-planner/teacher-card.test.ts \
  supabase/functions/lesson-planner/source.test.ts \
  supabase/functions/accept-coverage/form-action.test.ts \
  supabase/functions/lesson-planner/approved-lessons.ts \
  supabase/functions/lesson-planner/approved-lessons.test.ts \
  supabase/functions/lesson-planner/access.ts \
  supabase/functions/lesson-planner/access.test.ts \
  supabase/functions/lesson-planner/planner-input.ts \
  supabase/functions/lesson-planner/planner-input.test.ts \
  supabase/functions/student-card-suggestions \
  supabase/functions/coverage-admin/briefing.ts \
  supabase/functions/coverage-admin/offered-rate.ts \
  supabase/functions/coverage-admin/briefing.test.ts \
  supabase/functions/coverage-admin/offered-rate.test.ts \
  supabase/functions/_shared/automation-auth.ts \
  supabase/functions/_shared/automation-auth.test.ts \
  supabase/functions/_shared/invite-registration.ts \
  supabase/functions/_shared/invite-registration.test.ts \
  supabase/functions/_shared/opportunity-dispatch.ts \
  supabase/functions/_shared/opportunity-dispatch.test.ts \
  supabase/functions/_shared/payment-auth.ts \
  supabase/functions/_shared/payment-auth.test.ts \
  supabase/functions/_shared/enrollment-progress.ts \
  supabase/functions/_shared/enrollment-progress.test.ts \
  supabase/functions/_shared/asaas-creation-guard.ts \
  supabase/functions/_shared/asaas-creation-guard.test.ts \
  supabase/functions/_shared/asaas-capability-fence.ts \
  supabase/functions/_shared/asaas-capability-fence.test.ts \
  supabase/functions/_shared/asaas-mutation-guard.ts \
  supabase/functions/_shared/asaas-mutation-guard.test.ts \
  supabase/functions/_shared/asaas-subscription-mutation.ts \
  supabase/functions/_shared/asaas-subscription-mutation.test.ts \
  supabase/functions/_shared/student-billing-period-guard.ts \
  supabase/functions/_shared/student-billing-period-guard.test.ts \
  supabase/functions/_shared/evolution-send.ts \
  supabase/functions/_shared/evolution-send.test.ts \
  supabase/functions/_shared/financial-report-message-fence.ts \
  supabase/functions/_shared/financial-report-message-fence.test.ts \
  supabase/functions/_shared/tenant-integration-broker.ts \
  supabase/functions/_shared/tenant-integration-broker.test.ts \
  supabase/functions/_shared/management-action-policy.ts \
  supabase/functions/_shared/whatsapp-inbox.ts \
  supabase/functions/_shared/whatsapp-inbox.test.ts \
  supabase/functions/_shared/hub-billing-safety.ts \
  supabase/functions/_shared/hub-billing-safety.test.ts \
  supabase/functions/_shared/hub-provider-operations.ts \
  supabase/functions/_shared/hub-provider-operations.test.ts \
  supabase/functions/_shared/student-provider-lifecycle.ts \
  supabase/functions/_shared/student-provider-lifecycle.test.ts \
  supabase/functions/_shared/student-lifecycle-static.test.ts \
  supabase/functions/_shared/saas-owner-activation.ts \
  supabase/functions/_shared/saas-owner-activation.test.ts \
  supabase/functions/_shared/account-invite.ts \
  supabase/functions/_shared/request-auth.ts \
  supabase/functions/_shared/request-auth.test.ts \
  supabase/functions/_shared/tenant-communication.ts \
  supabase/functions/_shared/tenant-communication.test.ts \
  supabase/functions/_shared/tenant-legal-assets.ts \
  supabase/functions/_shared/tenant-legal-assets.test.ts \
  supabase/functions/_shared/interview-notifications.ts \
  supabase/functions/_shared/interview-notifications.test.ts \
  supabase/functions/_shared/wolfie-product-access.ts \
  supabase/functions/_shared/wolfie-product-access.test.ts \
  supabase/functions/accept-opportunity/core.ts \
  supabase/functions/accept-opportunity/core.test.ts \
  supabase/functions/accept-opportunity/index.ts \
  supabase/functions/broadcast-opportunity/index.ts \
  supabase/functions/confirm-vendor-trial/core.ts \
  supabase/functions/confirm-vendor-trial/core.test.ts \
  supabase/functions/confirm-vendor-trial/index.ts \
  supabase/functions/funnel-sweeper/index.ts \
  supabase/functions/care-sweeper/index.ts \
  supabase/functions/whatsapp-inbound/care-messages.ts \
  supabase/functions/whatsapp-inbound/care-messages.test.ts \
  supabase/functions/whatsapp-inbound/care-conversation.ts \
  supabase/functions/whatsapp-inbound/care-conversation.test.ts \
  supabase/functions/whatsapp-inbound/care-turn.ts \
  supabase/functions/whatsapp-inbound/care-turn.test.ts \
  supabase/functions/whatsapp-inbound/teacher-schedule-change.ts \
  supabase/functions/whatsapp-inbound/teacher-schedule-change.test.ts \
  supabase/functions/whatsapp-inbound/teacher-reschedule-move.ts \
  supabase/functions/whatsapp-inbound/teacher-reschedule-move.test.ts \
  supabase/functions/_shared/reschedule-messages.ts \
  supabase/functions/_shared/reschedule-messages.test.ts \
  supabase/functions/post-trial-pipeline/core.ts \
  supabase/functions/post-trial-pipeline/core.test.ts \
  supabase/functions/post-trial-pipeline/index.ts \
  supabase/functions/whatsapp-crm-lead-notif/first-touch.ts \
  supabase/functions/whatsapp-crm-lead-notif/first-touch.test.ts \
  supabase/functions/whatsapp-crm-lead-notif/index.ts \
  supabase/functions/whatsapp-inbound/trial-closing.ts \
  supabase/functions/whatsapp-inbound/trial-closing.test.ts \
  supabase/functions/whatsapp-inbound/typing-delay.ts \
  supabase/functions/whatsapp-inbound/typing-delay.test.ts \
  supabase/functions/whatsapp-inbound/whatsapp-labels.ts \
  supabase/functions/whatsapp-inbound/whatsapp-labels.test.ts \
  supabase/functions/whatsapp-inbound/commercial-response-policy.ts \
  supabase/functions/whatsapp-inbound/commercial-response-policy.test.ts \
  supabase/functions/whatsapp-inbound/lead-pricing.ts \
  supabase/functions/whatsapp-inbound/lead-pricing.test.ts \
  supabase/functions/kiwify-webhook/index.ts \
  supabase/functions/notify-claim/index.ts \
  supabase/functions/public-tenant-branding/index.ts \
  supabase/functions/public-tenant-branding/index.test.ts \
  supabase/functions/school-admin/core.ts \
  supabase/functions/school-admin/core.test.ts \
  supabase/functions/school-admin/tenant-asaas-isolation.test.ts \
  supabase/functions/school-admin/asaas-safety-regressions.test.ts \
  supabase/functions/tenant-settings-admin/index.ts \
  supabase/functions/tenant-settings-admin/index.test.ts \
  supabase/functions/tenant-legal-assets/index.ts \
  supabase/functions/tenant-legal-assets/index.test.ts \
  supabase/functions/register-vendor/index.ts \
  supabase/functions/register-vendor/index.test.ts \
  supabase/functions/register-teacher/contract-terms.ts \
  supabase/functions/register-teacher/contract-terms.test.ts \
  supabase/functions/school-ai-team/briefing-destination.ts \
  supabase/functions/school-ai-team/briefing-destination.test.ts \
  supabase/functions/register-teacher/provider-identity.ts \
  supabase/functions/register-teacher/provider-identity.test.ts \
  supabase/functions/register-teacher/input-errors.ts \
  supabase/functions/register-teacher/input-errors.test.ts \
  supabase/functions/register-teacher/normalize.ts \
  supabase/functions/register-teacher/normalize.test.ts \
  supabase/functions/student-context/index.ts \
  supabase/functions/student-context/core.ts \
  supabase/functions/student-context/core.test.ts \
  supabase/functions/student-context/profile-access.test.ts \
  supabase/functions/create-student-account/index.ts \
  supabase/functions/create-student-account/safety.test.ts \
  supabase/functions/create-hub-checkout/customer-idempotency.ts \
  supabase/functions/create-hub-checkout/customer-idempotency.test.ts \
  supabase/functions/create-hub-checkout/due-date.ts \
  supabase/functions/create-hub-checkout/due-date.test.ts \
  supabase/functions/create-hub-checkout/legal.ts \
  supabase/functions/create-hub-checkout/legal.test.ts \
  supabase/functions/create-hub-checkout/legal-acceptance.test.ts \
  supabase/functions/create-hub-checkout/index.ts \
  supabase/functions/create-hub-checkout/account-scope.test.ts \
  supabase/functions/create-wolfie-topup/provider-safety.ts \
  supabase/functions/create-wolfie-topup/provider-safety.test.ts \
  supabase/functions/create-wolfie-topup/index.ts \
  supabase/functions/create-saas-checkout/provider-safety.ts \
  supabase/functions/create-saas-checkout/provider-safety.test.ts \
  supabase/functions/create-saas-checkout/plan-sale.test.ts \
  supabase/functions/create-saas-checkout/index.ts \
  supabase/functions/cancel-hub-subscription/core.ts \
  supabase/functions/cancel-hub-subscription/core.test.ts \
  supabase/functions/cancel-hub-subscription/index.ts \
  supabase/functions/cancel-hub-subscription/index.test.ts \
  supabase/functions/expire-hub-abandoned-checkouts/core.ts \
  supabase/functions/expire-hub-abandoned-checkouts/core.test.ts \
  supabase/functions/expire-hub-abandoned-checkouts/index.ts \
  supabase/functions/asaas-webhook/billing-safety.ts \
  supabase/functions/asaas-webhook/event-contract.ts \
  supabase/functions/asaas-webhook/event-contract.test.ts \
  supabase/functions/asaas-webhook/bound-payment-observation.ts \
  supabase/functions/asaas-webhook/bound-payment-observation.test.ts \
  supabase/functions/asaas-webhook/enrollment-payment-completion.test.ts \
  supabase/functions/asaas-webhook/payment-classification.test.ts \
  supabase/functions/asaas-webhook/saas-event-ordering.test.ts \
  supabase/functions/asaas-webhook/saas-owner-activation.test.ts \
  supabase/functions/asaas-webhook/index.ts \
  supabase/functions/asaas-webhook/payment-view-alert.ts \
  supabase/functions/asaas-webhook/payment-view-alert.test.ts \
  supabase/functions/resend-webhook/index.ts \
  supabase/functions/resend-webhook/signature.ts \
  supabase/functions/resend-webhook/signature.test.ts \
  supabase/functions/resend-webhook/engagement.ts \
  supabase/functions/resend-webhook/engagement.test.ts \
  supabase/functions/asaas-webhook/hub-billing-routing.test.ts \
  supabase/functions/asaas-reconcile/diff.ts \
  supabase/functions/asaas-reconcile/diff.test.ts \
  supabase/functions/asaas-reconcile/provider-http.ts \
  supabase/functions/asaas-reconcile/provider-http.test.ts \
  supabase/functions/asaas-reconcile/unlinked-repair.ts \
  supabase/functions/asaas-reconcile/unlinked-repair.test.ts \
  supabase/functions/asaas-reconcile/index.ts \
  supabase/functions/transfer-teacher-pay/transfer-safety.ts \
  supabase/functions/transfer-teacher-pay/transfer-safety.test.ts \
  supabase/functions/transfer-teacher-pay/index.ts \
  supabase/functions/reconcile-ledger/index.ts \
  supabase/functions/sync-payments/index.ts \
  supabase/functions/sync-payments/safety.test.ts \
  supabase/functions/resolve-offer/index.ts \
  supabase/functions/sync-student-asaas/index.ts \
  supabase/functions/sync-student-asaas/reusable-customer.ts \
  supabase/functions/sync-student-asaas/reusable-customer.test.ts \
  supabase/functions/create-asaas-subscription/provider-identity.ts \
  supabase/functions/create-asaas-subscription/provider-identity.test.ts \
  supabase/functions/create-asaas-subscription/index.ts \
  supabase/functions/create-asaas-subaccount/index.ts \
  supabase/functions/create-enrollment-pix/index.ts \
  supabase/functions/generate-student-manual-pix/core.ts \
  supabase/functions/generate-student-manual-pix/core.test.ts \
  supabase/functions/generate-student-manual-pix/index.ts \
  supabase/functions/notify-payment-due/core.ts \
  supabase/functions/notify-payment-due/daily.ts \
  supabase/functions/notify-payment-due/core.test.ts \
  supabase/functions/notify-payment-due/daily.test.ts \
  supabase/functions/notify-payment-due/safety.test.ts \
  supabase/functions/notify-payment-due/index.ts \
  supabase/functions/_shared/payment-notice-core.ts \
  supabase/functions/_shared/payment-notice-core.test.ts \
  supabase/functions/_shared/payment-notice.ts \
  supabase/functions/_shared/payment-notice-static.test.ts \
  supabase/functions/_shared/payment-email.ts \
  supabase/functions/_shared/payment-email.test.ts \
  supabase/functions/process-notification-queue/payment-notice.ts \
  supabase/functions/process-notification-queue/payment-notice.test.ts \
  supabase/functions/payment-split-notify/outbound-fence.ts \
  supabase/functions/payment-split-notify/outbound-fence.test.ts \
  supabase/functions/payment-split-notify/safety.test.ts \
  supabase/functions/payment-split-notify/index.ts \
  supabase/functions/monthly-reserve-notify/index.ts \
  supabase/functions/school-operations-notify/index.ts \
  supabase/functions/school-operations-notify/core.ts \
  supabase/functions/school-operations-notify/origin-description.ts \
  supabase/functions/monthly-reserve-notify/worker.test.ts \
  supabase/functions/school-operations-notify/core.test.ts \
  supabase/functions/cancel-prepaid-invoice/index.ts \
  supabase/functions/cancel-prepaid-invoice/core.test.ts \
  supabase/functions/dre-report/index.ts \
  supabase/functions/dre-report/safety.test.ts \
  supabase/functions/weekly-director-digest/index.ts \
  supabase/functions/weekly-director-digest/safety.test.ts \
  supabase/functions/monthly-teacher-closing/index.ts \
  supabase/functions/monthly-teacher-closing/safety.test.ts \
  supabase/functions/update-student-billing-method/index.ts \
  supabase/functions/sync-plan-change-billing/index.ts \
  supabase/functions/sync-plan-change-billing/claim-fencing.test.ts \
  supabase/functions/sync-subscription-status/subscription-read.ts \
  supabase/functions/sync-subscription-status/subscription-read.test.ts \
  supabase/functions/sync-subscription-status/index.ts \
  supabase/functions/admin-update-subscription/index.ts \
  supabase/functions/delete-student-account/index.ts \
  supabase/functions/school-admin/index.ts \
  supabase/functions/hub-library-access/index.ts \
  supabase/functions/sync-hub-material/index.ts \
  supabase/functions/process-hub-fulfillment/core.ts \
  supabase/functions/process-hub-fulfillment/core.test.ts \
  supabase/functions/process-hub-fulfillment/index.ts \
  supabase/functions/process-hub-fulfillment/integration.test.ts \
  supabase/functions/process-hub-fulfillment/throttle.test.ts \
  supabase/functions/pedagogical-content/index.ts \
  supabase/functions/pedagogical-content/safety.test.ts \
  supabase/functions/pedagogical-content/hub-material.ts \
  supabase/functions/pedagogical-content/hub-material.test.ts \
  supabase/functions/pedagogical-content/content-bot.ts \
  supabase/functions/pedagogical-content/content-bot.test.ts \
  supabase/functions/hub-material-share/core.ts \
  supabase/functions/hub-material-share/core.test.ts \
  supabase/functions/hub-material-share/grade.ts \
  supabase/functions/hub-material-share/grade.test.ts \
  supabase/functions/hub-material-share/index.ts \
  supabase/functions/gamma-book-generator/book-spec.ts \
  supabase/functions/gamma-book-generator/book-spec.test.ts \
  supabase/functions/gamma-book-generator/index.ts \
  supabase/functions/tenant-domain-allowed/index.ts \
  supabase/functions/tenant-domain-allowed/host.ts \
  supabase/functions/tenant-domain-allowed/host.test.ts \
  supabase/functions/_shared/tutor-persona.ts \
  supabase/functions/_shared/tutor-persona.test.ts \
  supabase/functions/_shared/tutor-voice.ts \
  supabase/functions/_shared/exercise-validator.ts \
  supabase/functions/_shared/hub-payment-processor.ts \
  supabase/functions/_shared/exercise-validator.test.ts \
  supabase/functions/gamma-book-generator/book-content.ts \
  supabase/functions/gamma-book-generator/book-content.test.ts \
  supabase/functions/gamma-book-generator/content-runner.ts \
  supabase/functions/_shared/tutor-voice.test.ts \
  supabase/functions/_shared/hub-tools.ts \
  supabase/functions/_shared/safe-fetch.ts \
  supabase/functions/_shared/safe-fetch.test.ts \
  supabase/functions/pedagogical-content/hub-cefr.ts \
  supabase/functions/pedagogical-content/hub-cefr.test.ts \
  supabase/functions/pedagogical-content/hub-quality.ts \
  supabase/functions/pedagogical-content/hub-quality.test.ts \
  supabase/functions/pedagogical-content/hub-material-fase2.test.ts \
  supabase/functions/wolfie-activity/index.ts \
  supabase/functions/wolfie-brain/index.ts \
  supabase/functions/wolfie-realtime-session/index.ts \
  supabase/functions/wolfie-realtime-session/tutor-brand.ts \
  supabase/functions/wolfie-realtime-session/tutor-brand.test.ts \
  supabase/functions/wolfie-live-proxy/index.ts \
  supabase/functions/wolf-tutor-api/index.ts \
  supabase/functions/whatsapp-inbound/index.ts \
  supabase/functions/whatsapp-inbound/sdr-work.ts \
  supabase/functions/whatsapp-inbound/sdr-work.test.ts \
  supabase/functions/whatsapp-inbound/billing-method-intent.test.ts \
  supabase/functions/whatsapp-inbound/holidays.test.ts \
  supabase/functions/whatsapp-inbound/wise-wolf-lead-training.test.ts \
  supabase/functions/whatsapp-inbound/billing-method-intent.ts \
  supabase/functions/whatsapp-inbound/holidays.ts \
  supabase/functions/whatsapp-inbound/wise-wolf-lead-training.ts \
  supabase/functions/asaas-webhook/legacy-subscription-origin.ts \
  supabase/functions/teacher-training-invite/index.ts \
  supabase/functions/teacher-training-invite/page.ts \
  supabase/functions/whatsapp-inbound/sdr-conversation.ts \
  supabase/functions/whatsapp-inbound/sdr-conversation.test.ts \
  supabase/functions/_shared/trial-timeout.ts \
  supabase/functions/_shared/sdr-scheduling.ts \
  supabase/functions/_shared/sdr-lifecycle.ts \
  supabase/functions/_shared/sdr-teacher-reminders.ts \
  supabase/functions/_shared/trial-timeout.test.ts \
  supabase/functions/_shared/sdr-scheduling.test.ts \
  supabase/functions/_shared/sdr-lifecycle.test.ts \
  supabase/functions/whatsapp-inbound/trial-reschedule.ts \
  supabase/functions/whatsapp-inbound/trial-access.ts \
  supabase/functions/whatsapp-inbound/lead-entry.ts \
  supabase/functions/whatsapp-inbound/lead-entry.test.ts \
  supabase/functions/whatsapp-inbound/ai-outage.ts \
  supabase/functions/whatsapp-inbound/ai-outage.test.ts \
  supabase/functions/whatsapp-inbound/lead-age.ts \
  supabase/functions/whatsapp-inbound/lead-age.test.ts \
  supabase/functions/whatsapp-inbound/internal-numbers.ts \
  supabase/functions/whatsapp-inbound/internal-numbers.test.ts \
  supabase/functions/whatsapp-inbound/lead-frequency.ts \
  supabase/functions/whatsapp-inbound/lead-frequency.test.ts \
  supabase/functions/whatsapp-inbound/trial-access.test.ts \
  supabase/functions/whatsapp-inbound/trial-no-show.ts \
  supabase/functions/whatsapp-inbound/trial-no-show.test.ts \
  supabase/functions/whatsapp-inbound/trial-reschedule.test.ts \
  supabase/functions/whatsapp-inbound/trial-no-show.test.ts \
  supabase/functions/whatsapp-inbound/renewal-negotiation.ts \
  supabase/functions/whatsapp-inbound/renewal-negotiation.test.ts \
  supabase/functions/whatsapp-inbound/renewal-bot.ts \
  supabase/functions/whatsapp-inbound/renewal-bot.test.ts \
  supabase/functions/whatsapp-evolution-proxy/index.ts \
  supabase/functions/whatsapp-evolution-proxy/index.test.ts \
  supabase/functions/desk-assistant/core.ts \
  supabase/functions/desk-assistant/core.test.ts \
  supabase/functions/desk-assistant/index.ts \
  supabase/functions/create-commercial-account/index.ts \
  supabase/functions/reconcile-whatsapp-webhooks/core.ts \
  supabase/functions/reconcile-whatsapp-webhooks/core.test.ts \
  supabase/functions/reconcile-whatsapp-webhooks/index.ts \
  supabase/functions/confirm-attendance/index.ts \
  supabase/functions/process-notification-queue/core.ts \
  supabase/functions/process-notification-queue/core.test.ts \
  supabase/functions/process-notification-queue/safety.test.ts \
  supabase/functions/process-notification-queue/index.ts \
  supabase/functions/daily-automations/core.ts \
  supabase/functions/daily-automations/core.test.ts \
  supabase/functions/daily-automations/index.ts \
  supabase/functions/book-interview/index.ts \
  supabase/functions/sdr-followups/index.ts \
  supabase/functions/send-attendance-confirmations/core.ts \
  supabase/functions/send-attendance-confirmations/core.test.ts \
  supabase/functions/send-attendance-confirmations/index.ts \
  supabase/functions/send-class-notification/core.ts \
  supabase/functions/send-class-notification/core.test.ts \
  supabase/functions/send-class-notification/index.ts
npx --yes deno@2.9.5 test --allow-env=RESEND_API_KEY \
  --allow-read=supabase/functions/student-renewal-notify/index.ts,supabase/functions/student-renewal-billing/index.ts --frozen \
  supabase/functions/_shared/student-billing-link.test.ts \
  supabase/functions/student-card-notify/core.test.ts \
  supabase/functions/student-card-notify/worker.test.ts \
  supabase/functions/student-renewal-notify/source.test.ts \
  supabase/functions/student-renewal-billing/source.test.ts \
  supabase/functions/student-renewal-notify/message.test.ts \
  supabase/functions/student-renewal-billing/upfront.test.ts \
  supabase/functions/_shared/lesson-quality-reply.test.ts \
  supabase/functions/google-meet/core.test.ts \
  supabase/functions/google-meet/attendance.test.ts \
  supabase/functions/google-meet/provider.test.ts \
  supabase/functions/google-meet/summary.test.ts \
  supabase/functions/google-meet/originals.test.ts \
  supabase/functions/google-meet/trial-rooms.test.ts \
  supabase/functions/lesson-recording-code/core.test.ts \
  supabase/functions/lesson-planner/teacher-card.test.ts \
  supabase/functions/lesson-planner/approved-lessons.test.ts \
  supabase/functions/lesson-planner/access.test.ts \
  supabase/functions/lesson-planner/planner-input.test.ts \
  supabase/functions/student-card-suggestions/core.test.ts \
  supabase/functions/student-card-suggestions/runner.test.ts \
  supabase/functions/coverage-admin/briefing.test.ts \
  supabase/functions/coverage-admin/offered-rate.test.ts \
  supabase/functions/_shared/asaas-creation-guard.test.ts \
  supabase/functions/_shared/asaas-mutation-guard.test.ts \
  supabase/functions/sync-subscription-status/subscription-read.test.ts \
  supabase/functions/_shared/asaas-subscription-mutation.test.ts \
  supabase/functions/_shared/enrollment-progress.test.ts \
  supabase/functions/_shared/automation-auth.test.ts \
  supabase/functions/_shared/invite-registration.test.ts \
  supabase/functions/_shared/opportunity-dispatch.test.ts \
  supabase/functions/_shared/payment-auth.test.ts \
  supabase/functions/_shared/tenant-communication.test.ts \
  supabase/functions/_shared/tenant-legal-assets.test.ts \
  supabase/functions/_shared/interview-notifications.test.ts \
  supabase/functions/_shared/hub-billing-safety.test.ts \
  supabase/functions/_shared/hub-provider-operations.test.ts \
  supabase/functions/_shared/student-provider-lifecycle.test.ts \
  supabase/functions/_shared/saas-owner-activation.test.ts \
  supabase/functions/_shared/request-auth.test.ts \
  supabase/functions/create-hub-checkout/legal.test.ts \
  supabase/functions/cancel-hub-subscription/core.test.ts \
  supabase/functions/expire-hub-abandoned-checkouts/core.test.ts \
  supabase/functions/process-hub-fulfillment/core.test.ts \
  supabase/functions/update-student-billing-method/core.test.ts \
  supabase/functions/generate-student-manual-pix/core.test.ts \
  supabase/functions/generate-student-insights/tenant-scope.test.ts \
  supabase/functions/whatsapp-inbound/triagem.test.ts \
  supabase/functions/whatsapp-inbound/sdr-work.test.ts \
  supabase/functions/whatsapp-inbound/billing-method-intent.test.ts \
  supabase/functions/whatsapp-inbound/holidays.test.ts \
  supabase/functions/whatsapp-inbound/wise-wolf-lead-training.test.ts \
  supabase/functions/whatsapp-inbound/sdr-conversation.test.ts \
  supabase/functions/_shared/trial-timeout.test.ts \
  supabase/functions/_shared/sdr-scheduling.test.ts \
  supabase/functions/_shared/sdr-lifecycle.test.ts \
  supabase/functions/whatsapp-inbound/trial-reschedule.test.ts \
  supabase/functions/whatsapp-inbound/trial-access.test.ts \
  supabase/functions/whatsapp-inbound/lead-entry.test.ts \
  supabase/functions/whatsapp-inbound/ai-outage.test.ts \
  supabase/functions/whatsapp-inbound/lead-frequency.test.ts \
  supabase/functions/whatsapp-inbound/lead-age.test.ts \
  supabase/functions/whatsapp-inbound/internal-numbers.test.ts \
  supabase/functions/whatsapp-inbound/trial-no-show.test.ts \
  supabase/functions/whatsapp-inbound/renewal-negotiation.test.ts \
  supabase/functions/whatsapp-inbound/renewal-bot.test.ts \
  supabase/functions/whatsapp-inbound/conversation-log.test.ts \
  supabase/functions/_shared/lead-contact.test.ts \
  supabase/functions/_shared/payroll-message.test.ts \
  supabase/functions/_shared/reschedule-messages.test.ts \
  supabase/functions/whatsapp-inbound/teacher-reschedule-move.test.ts \
  supabase/functions/whatsapp-inbound/teacher-absence.test.ts \
  supabase/functions/whatsapp-crm-lead-notif/first-touch.test.ts \
  supabase/functions/whatsapp-inbound/trial-closing.test.ts \
  supabase/functions/whatsapp-inbound/typing-delay.test.ts \
  supabase/functions/whatsapp-inbound/whatsapp-labels.test.ts \
  supabase/functions/whatsapp-inbound/commercial-response-policy.test.ts \
  supabase/functions/whatsapp-inbound/lead-pricing.test.ts \
  supabase/functions/whatsapp-inbound/care-messages.test.ts \
  supabase/functions/whatsapp-inbound/care-conversation.test.ts \
  supabase/functions/whatsapp-inbound/care-turn.test.ts \
  supabase/functions/whatsapp-inbound/teacher-schedule-change.test.ts \
  supabase/functions/_shared/commercial-contact-policy.test.ts \
  supabase/functions/_shared/evolution-send.test.ts \
  supabase/functions/_shared/financial-report-message-fence.test.ts \
  supabase/functions/_shared/tenant-integration-broker.test.ts \
  supabase/functions/_shared/whatsapp-inbox.test.ts \
  supabase/functions/asaas-reconcile/diff.test.ts \
  supabase/functions/asaas-reconcile/provider-http.test.ts \
  supabase/functions/asaas-reconcile/unlinked-repair.test.ts \
  supabase/functions/transfer-teacher-pay/transfer-safety.test.ts \
  supabase/functions/student-context/core.test.ts \
  supabase/functions/notify-payment-due/core.test.ts \
  supabase/functions/notify-payment-due/daily.test.ts \
  supabase/functions/asaas-webhook/payment-view-alert.test.ts \
  supabase/functions/resend-webhook/signature.test.ts \
  supabase/functions/resend-webhook/engagement.test.ts \
  supabase/functions/_shared/payment-notice-core.test.ts \
  supabase/functions/_shared/payment-email.test.ts \
  supabase/functions/process-notification-queue/payment-notice.test.ts \
  supabase/functions/payment-split-notify/outbound-fence.test.ts \
  supabase/functions/payment-split-notify/message.test.ts \
  supabase/functions/monthly-reserve-notify/worker.test.ts \
  supabase/functions/school-operations-notify/core.test.ts \
  supabase/functions/cancel-prepaid-invoice/core.test.ts \
  supabase/functions/payment-split-notify/management-outbound-fence.test.ts \
  supabase/functions/payment-split-notify/management-summary.test.ts \
  supabase/functions/monthly-teacher-closing/tenant-closing.test.ts \
  supabase/functions/school-admin/core.test.ts \
  supabase/functions/tenant-settings-admin/index.test.ts \
  supabase/functions/tenant-legal-assets/index.test.ts \
  supabase/functions/register-vendor/index.test.ts \
  supabase/functions/whatsapp-evolution-proxy/index.test.ts \
  supabase/functions/desk-assistant/core.test.ts \
  supabase/functions/reconcile-whatsapp-webhooks/core.test.ts \
  supabase/functions/process-notification-queue/core.test.ts \
  supabase/functions/daily-automations/core.test.ts \
  supabase/functions/send-attendance-confirmations/core.test.ts \
  supabase/functions/send-class-notification/core.test.ts \
  supabase/functions/accept-opportunity/core.test.ts \
  supabase/functions/confirm-vendor-trial/core.test.ts \
  supabase/functions/post-trial-pipeline/core.test.ts \
  supabase/functions/public-tenant-branding/index.test.ts \
  supabase/functions/lesson-planner/core.test.ts \
  supabase/functions/wolfie-activity/answer-key-audit.test.ts \
  supabase/functions/wolfie-activity/meeting-assessment.test.ts \
  supabase/functions/wolfie-activity/personalization.test.ts \
  supabase/functions/wolfie-brain/classic-global-meeting.test.ts \
  supabase/functions/wolfie-brain/realtime-post-turn.test.ts \
  supabase/functions/wolfie-brain/factual-integrity.test.ts \
  supabase/functions/wolfie-realtime-session/protocol.test.ts \
  supabase/functions/wolfie-realtime-session/memory-selection.test.ts \
  supabase/functions/wolfie-realtime-session/session-context.test.ts \
  supabase/functions/wolfie-lesson-track/core.test.ts \
  supabase/functions/wolfie-lesson-track/opener.test.ts \
  supabase/functions/hub-card-payment/core.test.ts \
  supabase/functions/hub-material-share/core.test.ts \
  supabase/functions/hub-material-share/grade.test.ts \
  supabase/functions/asaas-webhook/hub-purchase-capi.test.ts \
  scripts/tests/wolfie-voice-safety.test.ts \
  scripts/tests/wolfie-audio.test.ts \
  scripts/tests/contract-dates.test.ts \
  scripts/tests/ai-usage.test.ts \
  scripts/tests/wolfie-quick-start.test.ts \
  scripts/tests/meeting-link.test.ts \
  scripts/tests/wolfie-experience-catalog.test.ts \
  scripts/tests/wolfie-global-meeting-policy.test.ts
npx --yes deno@2.9.5 test --allow-read --frozen \
  supabase/functions/wolfie-realtime-session/tutor-brand.test.ts \
  scripts/asaas-adjudication/core.test.ts \
  supabase/functions/lesson-planner/source.test.ts \
  supabase/functions/accept-coverage/form-action.test.ts \
  supabase/functions/student-card-suggestions/source.test.ts \
  supabase/functions/register-teacher/contract-terms.test.ts \
  supabase/functions/school-ai-team/briefing-destination.test.ts \
  supabase/functions/register-teacher/provider-identity.test.ts \
  supabase/functions/register-teacher/input-errors.test.ts \
  supabase/functions/register-teacher/normalize.test.ts \
  supabase/functions/_shared/wolfie-product-access.test.ts \
  supabase/functions/submit-quiz/safety.test.ts \
  supabase/functions/pedagogical-content/safety.test.ts \
  supabase/functions/pedagogical-content/hub-material.test.ts \
  supabase/functions/pedagogical-content/content-bot.test.ts \
  supabase/functions/gamma-book-generator/book-spec.test.ts \
  supabase/functions/tenant-domain-allowed/host.test.ts \
  supabase/functions/_shared/tutor-persona.test.ts \
  supabase/functions/_shared/exercise-validator.test.ts \
  supabase/functions/gamma-book-generator/book-content.test.ts \
  supabase/functions/_shared/tutor-voice.test.ts \
  supabase/functions/_shared/safe-fetch.test.ts \
  supabase/functions/pedagogical-content/hub-cefr.test.ts \
  supabase/functions/pedagogical-content/hub-quality.test.ts \
  supabase/functions/pedagogical-content/hub-material-fase2.test.ts \
  scripts/tests/wolfie-voice-profile.test.ts \
  supabase/functions/_shared/asaas-capability-fence.test.ts \
  supabase/functions/asaas-webhook/event-contract.test.ts \
  supabase/functions/asaas-webhook/bound-payment-observation.test.ts \
  supabase/functions/asaas-webhook/enrollment-payment-completion.test.ts \
  supabase/functions/asaas-webhook/saas-event-ordering.test.ts \
  supabase/functions/asaas-webhook/saas-owner-activation.test.ts \
  supabase/functions/_shared/student-billing-period-guard.test.ts \
  supabase/functions/_shared/student-lifecycle-static.test.ts \
  supabase/functions/sync-payments/safety.test.ts \
  supabase/functions/process-notification-queue/safety.test.ts \
  supabase/functions/create-student-account/safety.test.ts \
  supabase/functions/notify-payment-due/safety.test.ts \
  supabase/functions/_shared/payment-notice-static.test.ts \
  supabase/functions/payment-split-notify/safety.test.ts \
  supabase/functions/dre-report/safety.test.ts \
  supabase/functions/weekly-director-digest/safety.test.ts \
  supabase/functions/monthly-teacher-closing/safety.test.ts \
  supabase/functions/create-wolfie-topup/provider-safety.test.ts \
  supabase/functions/create-saas-checkout/provider-safety.test.ts \
  supabase/functions/create-saas-checkout/plan-sale.test.ts \
  supabase/functions/create-asaas-subscription/provider-identity.test.ts \
  supabase/functions/sync-student-asaas/reusable-customer.test.ts \
  supabase/functions/asaas-webhook/payment-classification.test.ts \
  supabase/functions/sync-plan-change-billing/claim-fencing.test.ts \
  supabase/functions/wolf-tutor-api/conversation-scope.test.ts \
  supabase/functions/create-hub-checkout/account-scope.test.ts \
  supabase/functions/create-hub-checkout/customer-idempotency.test.ts \
  supabase/functions/create-hub-checkout/due-date.test.ts \
  supabase/functions/create-hub-checkout/legal-acceptance.test.ts \
  supabase/functions/cancel-hub-subscription/index.test.ts \
  supabase/functions/asaas-webhook/hub-billing-routing.test.ts \
  supabase/functions/process-hub-fulfillment/integration.test.ts \
  supabase/functions/process-hub-fulfillment/throttle.test.ts \
  supabase/functions/manage-hub-account-status/index.test.ts \
  supabase/functions/student-context/profile-access.test.ts \
  supabase/functions/school-admin/tenant-asaas-isolation.test.ts \
  supabase/functions/school-admin/asaas-safety-regressions.test.ts \
  supabase/functions/school-admin/offboarding-provider-proof.test.ts
node scripts/provision-wolfie-rag.mjs --validate-only
npx --yes deno@2.9.5 check --frozen \
  supabase/functions/student-card-notify/index.ts \
  supabase/functions/student-renewal-notify/index.ts \
  supabase/functions/student-renewal-billing/index.ts \
  scripts/asaas-adjudication/run.ts \
  supabase/functions/google-meet/index.ts \
  supabase/functions/google-meet/summary.ts \
  supabase/functions/google-meet/originals.ts \
  supabase/functions/lesson-recording-code/index.ts \
  supabase/functions/student-card-suggestions/index.ts \
  supabase/functions/_shared/asaas-creation-guard.ts \
  supabase/functions/_shared/asaas-capability-fence.ts \
  supabase/functions/_shared/asaas-capability-fence.test.ts \
  supabase/functions/_shared/asaas-mutation-guard.ts \
  supabase/functions/_shared/asaas-subscription-mutation.ts \
  supabase/functions/_shared/student-billing-period-guard.ts \
  supabase/functions/_shared/financial-report-message-fence.ts \
  supabase/functions/_shared/student-provider-lifecycle.ts \
  supabase/functions/_shared/saas-owner-activation.ts \
  supabase/functions/_shared/saas-owner-activation.test.ts \
  supabase/functions/_shared/account-invite.ts \
  supabase/functions/_shared/request-auth.ts \
  supabase/functions/_shared/request-auth.test.ts \
  supabase/functions/_shared/enrollment-progress.ts \
  supabase/functions/_shared/opportunity-dispatch.ts \
  supabase/functions/_shared/tenant-integration-broker.ts \
  supabase/functions/_shared/management-action-policy.ts \
  supabase/functions/_shared/whatsapp-inbox.ts \
  supabase/functions/_shared/hub-provider-operations.ts \
  supabase/functions/_shared/tenant-legal-assets.ts \
  supabase/functions/_shared/interview-notifications.ts \
  supabase/functions/_shared/wolfie-product-access.ts \
  supabase/functions/_shared/wolfie-product-access.test.ts \
  supabase/functions/wolfie-activity/index.ts \
  supabase/functions/wolfie-brain/index.ts \
  supabase/functions/tenant-domain-allowed/index.ts \
  supabase/functions/wolfie-realtime-session/index.ts \
  supabase/functions/wolfie-tts/index.ts \
  supabase/functions/create-wolfie-topup/provider-safety.ts \
  supabase/functions/create-wolfie-topup/index.ts \
  supabase/functions/lesson-planner/index.ts \
  supabase/functions/lesson-planner/approved-lessons.ts \
  supabase/functions/lesson-planner/approved-lessons.test.ts \
  supabase/functions/lesson-planner/access.ts \
  supabase/functions/lesson-planner/access.test.ts \
  supabase/functions/lesson-planner/planner-input.ts \
  supabase/functions/lesson-planner/planner-input.test.ts \
  supabase/functions/student-context/core.ts \
  supabase/functions/student-context/core.test.ts \
  supabase/functions/student-context/index.ts \
  supabase/functions/submit-quiz/index.ts \
  supabase/functions/submit-quiz/safety.test.ts \
  supabase/functions/hub-library-access/index.ts \
  supabase/functions/hub-material-share/index.ts \
  supabase/functions/sync-hub-material/index.ts \
  supabase/functions/create-hub-checkout/customer-idempotency.ts \
  supabase/functions/create-hub-checkout/due-date.ts \
  supabase/functions/create-hub-checkout/legal.ts \
  supabase/functions/create-hub-checkout/index.ts \
  supabase/functions/cancel-hub-subscription/core.ts \
  supabase/functions/cancel-hub-subscription/index.ts \
  supabase/functions/expire-hub-abandoned-checkouts/core.ts \
  supabase/functions/expire-hub-abandoned-checkouts/index.ts \
  supabase/functions/process-hub-fulfillment/index.ts \
  supabase/functions/manage-hub-account-status/index.ts \
  supabase/functions/create-saas-checkout/index.ts \
  supabase/functions/create-saas-checkout/provider-safety.ts \
  supabase/functions/sync-student-asaas/index.ts \
  supabase/functions/sync-student-asaas/reusable-customer.ts \
  supabase/functions/create-asaas-subscription/provider-identity.ts \
  supabase/functions/create-asaas-subscription/index.ts \
  supabase/functions/update-student-billing-method/index.ts \
  supabase/functions/generate-student-manual-pix/index.ts \
  supabase/functions/notify-payment-due/core.ts \
  supabase/functions/notify-payment-due/daily.ts \
  supabase/functions/payment-split-notify/outbound-fence.ts \
  supabase/functions/create-enrollment-pix/index.ts \
  supabase/functions/pedagogical-content/index.ts \
  supabase/functions/wolf-tutor-api/index.ts \
  supabase/functions/asaas-webhook/saas-event-ordering.test.ts \
  supabase/functions/asaas-webhook/saas-owner-activation.test.ts \
  supabase/functions/asaas-webhook/index.ts \
  supabase/functions/asaas-webhook/legacy-subscription-origin.ts \
  supabase/functions/teacher-training-invite/index.ts \
  supabase/functions/asaas-reconcile/index.ts \
  supabase/functions/create-student-account/index.ts \
  supabase/functions/create-student-account/safety.test.ts \
  supabase/functions/create-teacher-account/index.ts \
  supabase/functions/create-commercial-account/index.ts \
  supabase/functions/desk-assistant/index.ts \
  supabase/functions/activate-teacher-tenant/index.ts \
  supabase/functions/admin-update-subscription/index.ts \
  supabase/functions/create-asaas-subaccount/index.ts \
  supabase/functions/transfer-teacher-pay/index.ts \
  supabase/functions/delete-student-account/index.ts \
  supabase/functions/send-whatsapp/index.ts \
  supabase/functions/whatsapp-wise-wolf/index.ts \
  supabase/functions/send-contract-confirmation/index.ts \
  supabase/functions/process-outbox/index.ts \
  supabase/functions/notify-claim/index.ts \
  supabase/functions/whatsapp-lead-notification/index.ts \
  supabase/functions/referral-welcome/index.ts \
  supabase/functions/sdr-followups/index.ts \
  supabase/functions/funnel-sweeper/index.ts \
  supabase/functions/care-sweeper/index.ts \
  supabase/functions/post-trial-pipeline/core.ts \
  supabase/functions/post-trial-pipeline/core.test.ts \
  supabase/functions/post-trial-pipeline/index.ts \
  supabase/functions/whatsapp-inbound/index.ts \
  supabase/functions/whatsapp-crm-lead-notif/index.ts \
  supabase/functions/school-ai-team/index.ts \
  supabase/functions/school-ai-digest/index.ts \
  supabase/functions/hr-ai-screening/index.ts \
  supabase/functions/wolfie-eval/index.ts \
  supabase/functions/wolfie-live-proxy/index.ts \
  supabase/functions/sync-subscription-status/subscription-read.ts \
  supabase/functions/sync-subscription-status/subscription-read.test.ts \
  supabase/functions/sync-subscription-status/index.ts \
  supabase/functions/notify-payment-due/index.ts \
  supabase/functions/dre-categorize/index.ts \
  supabase/functions/dre-report/index.ts \
  supabase/functions/payment-split-notify/index.ts \
  supabase/functions/monthly-reserve-notify/index.ts \
  supabase/functions/school-operations-notify/index.ts \
  supabase/functions/cancel-prepaid-invoice/index.ts \
  supabase/functions/public-tenant-branding/index.ts \
  supabase/functions/sync-plan-change-billing/index.ts \
  supabase/functions/search-slots/index.ts \
  supabase/functions/sync-payments/index.ts \
  supabase/functions/sync-payments/safety.test.ts \
  supabase/functions/whatsapp-hr-welcome/index.ts \
  supabase/functions/wolfie-lesson-track/index.ts \
  supabase/functions/generate-student-insights/index.ts \
  supabase/functions/send-rejection-email/index.ts \
  supabase/functions/send-welcome-contract/index.ts \
  supabase/functions/register-user/index.ts \
  supabase/functions/reconcile-ledger/index.ts \
  supabase/functions/whatsapp-notificacao-wise/index.ts \
  supabase/functions/process-notification-queue/core.ts \
  supabase/functions/process-notification-queue/index.ts \
  supabase/functions/daily-automations/core.ts \
  supabase/functions/daily-automations/index.ts \
  supabase/functions/monthly-teacher-closing/index.ts \
  supabase/functions/register-teacher/index.ts \
  supabase/functions/register-vendor/index.ts \
  supabase/functions/school-admin/index.ts \
  supabase/functions/tenant-settings-admin/index.ts \
  supabase/functions/tenant-legal-assets/index.ts \
  supabase/functions/weekly-director-digest/index.ts \
  supabase/functions/whatsapp-evolution-proxy/index.ts \
  supabase/functions/reconcile-whatsapp-webhooks/core.ts \
  supabase/functions/reconcile-whatsapp-webhooks/index.ts \
  supabase/functions/book-interview/index.ts \
  supabase/functions/accept-coverage/index.ts \
  supabase/functions/claim-coverage/index.ts \
  supabase/functions/management-payroll-report/index.ts \
  supabase/functions/accept-opportunity/index.ts \
  supabase/functions/broadcast-opportunity/index.ts \
  supabase/functions/confirm-attendance/index.ts \
  supabase/functions/confirm-vendor-trial/index.ts \
  supabase/functions/coverage-admin/index.ts \
  supabase/functions/coverage-admin/briefing.ts \
  supabase/functions/coverage-admin/briefing.test.ts \
  supabase/functions/create-public-resume-upload/index.ts \
  supabase/functions/model-probe/index.ts \
  supabase/functions/oral-test-scan/index.ts \
  supabase/functions/prepare-daily-reminders/index.ts \
  supabase/functions/resolve-offer/index.ts \
  supabase/functions/send-attendance-confirmations/core.ts \
  supabase/functions/send-attendance-confirmations/index.ts \
  supabase/functions/send-class-notification/core.ts \
  supabase/functions/send-class-notification/index.ts \
  supabase/functions/teacher-daily-agenda/index.ts \
  supabase/functions/sign-offer/index.ts \
  supabase/functions/kiwify-webhook/index.ts \
  supabase/functions/resend-webhook/index.ts \
  supabase/functions/whatsapp-notificacao-matricula/index.ts \
  supabase/functions/wolfie-healthcheck/index.ts
if [[ "$VITE_HUB_PUBLIC_VIDEOS" = "true" ]]; then
  npm run video:validate -- --public
fi
npm run build
node scripts/verify-hub-public-videos.mjs \
  --root dist \
  --enabled "$VITE_HUB_PUBLIC_VIDEOS"
find dist -type d -exec chmod 0755 {} +
find dist -type f -exec chmod 0644 {} +
npm run wolfie:assets:verify:dist
for hub_static_html in \
  dist/hub/index.html \
  dist/hub/professores/index.html \
  dist/hub/escolas/index.html \
  dist/hub/biblioteca/index.html \
  dist/hub/educador-ia/index.html \
  dist/hub/wolfie/index.html \
  dist/hub/saas-escolar/index.html \
  dist/hub/termos/index.html \
  dist/hub/privacidade/index.html \
  dist/hub/404.html \
  dist/__hub_host/index.html \
  dist/__hub_host/professores/index.html \
  dist/__hub_host/escolas/index.html \
  dist/__hub_host/biblioteca/index.html \
  dist/__hub_host/educador-ia/index.html \
  dist/__hub_host/wolfie/index.html \
  dist/__hub_host/saas-escolar/index.html \
  dist/__hub_host/termos/index.html \
  dist/__hub_host/privacidade/index.html \
  dist/__hub_host/404.html \
  dist/seja-professor/index.html \
  dist/new-saas/index.html; do
  [[ -s "$hub_static_html" ]] || die "shell HTML do Hub ausente: $hub_static_html"
done
for hub_seo_file in \
  dist/sitemap.xml \
  dist/robots.txt \
  dist/__hub_host/sitemap.xml \
  dist/__hub_host/robots.txt; do
  [[ -s "$hub_seo_file" ]] || die "arquivo de indexação ausente: $hub_seo_file"
done
grep -Fq 'https://system.wisewolflanguage.com.br/new-saas' dist/sitemap.xml \
  || die "sitemap do sistema sem a landing de diagnóstico"
# Desde 22/11/2026 (f53b7446) o Hub é área logada: o sitemap dele só tem Termos e Privacidade.
grep -Fq 'https://hub.wisewolflanguage.com.br/termos' dist/__hub_host/sitemap.xml \
  || die "sitemap do Hub sem os Termos de Uso"
grep -Fq 'https://hub.wisewolflanguage.com.br/privacidade' dist/__hub_host/sitemap.xml \
  || die "sitemap do Hub sem a Política de Privacidade"
if grep -R -E -i -q '(^|[^A-Za-z])fbq([^A-Za-z]|$)|Meta Pixel|facebook\.com/tr' \
  dist/__hub_host --include='*.html'; then
  die "host dedicado do Hub contém Meta Pixel antes do consentimento"
fi
grep -Fq "fbq('init'" dist/hub/index.html \
  || die "espelho do sistema perdeu o Pixel existente"
grep -Fq 'Sitemap: https://system.wisewolflanguage.com.br/sitemap.xml' dist/robots.txt \
  || die "robots.txt do sistema sem a declaração do sitemap"
grep -Fq 'Sitemap: https://hub.wisewolflanguage.com.br/sitemap.xml' dist/__hub_host/robots.txt \
  || die "robots.txt do Hub sem a declaração do sitemap"
wolfie_asset_count="$(
  node -e \
    'const m=require("./src/components/wolfie/visuals/visualAssetManifest.json"); console.log((m.scenes.length * 2) + m.characters.length + m.legacyAliases.length)'
)"
wolfie_asset_lock_tsv="$(
  node scripts/verify-wolfie-visual-assets.mjs --root dist --format tsv
)"
wolfie_asset_lock_count="$(
  printf '%s\n' "$wolfie_asset_lock_tsv" | wc -l | tr -d ' '
)"
[[ "$wolfie_asset_count" =~ ^[1-9][0-9]*$ &&
  "$wolfie_asset_lock_count" = "$wolfie_asset_count" ]] ||
  die "lock HTTP dos assets Wolfie incompleto"
wolfie_asset_lock_b64="$(
  printf '%s\n' "$wolfie_asset_lock_tsv" | base64 | tr -d '\n'
)"
unset wolfie_asset_lock_tsv wolfie_asset_lock_count
[[ "$wolfie_asset_lock_b64" =~ ^[A-Za-z0-9+/=]+$ ]] ||
  die "lock HTTP dos assets Wolfie inválido"

MIGRATION_RELATIVES=(
  "supabase/migrations/20260725022831_learning_paths_baseline.sql"
  "supabase/migrations/20260725022832_wolfie_immersive_ecosystem.sql"
  "supabase/migrations/20260725030016_verified_legacy_xp_awards.sql"
  "supabase/migrations/20260725162301_wolfie_pedagogical_conversation_sessions.sql"
  "supabase/migrations/20260725220714_marketing_hub_foundation.sql"
  "supabase/migrations/20260725224021_sync_pedagogical_materials_to_hub.sql"
  "supabase/migrations/20260726000603_harden_multitenant_p0.sql"
  "supabase/migrations/20260726002844_tenant_memberships_foundation.sql"
  "supabase/migrations/20260726005136_saas_multitenant_context_limits_paid_provisioning.sql"
  "supabase/migrations/20260726012229_index_saas_checkout_intent_foreign_keys.sql"
  "supabase/migrations/20260726012800_align_school_plan_capacity.sql"
  "supabase/migrations/20260726015015_wise_wolf_planner_ai_foundation.sql"
  "supabase/migrations/20260726111719_hub_reliable_onboarding_personalization.sql"
  "supabase/migrations/20260726121622_reconcile_contracted_students_with_commercial_ai.sql"
  "supabase/migrations/20260730020238_fix_tenant_membership_upsert_cardinality.sql"
  "supabase/migrations/20260730022012_enforce_vps_only_runtime_endpoints.sql"
  "supabase/migrations/20260730193415_wolfie_factual_memory_and_rag.sql"
  "supabase/migrations/20260731023000_harden_tenant_membership_roles.sql"
  "supabase/migrations/20260731150000_wolfie_realtime_usage_tracking.sql"
  "supabase/migrations/20260731160000_wolfie_realtime_quota.sql"
  "supabase/migrations/20260731170000_ai_usage_observability.sql"
  "supabase/migrations/20260731180000_student_plan_entitlements.sql"
  "supabase/migrations/20260731190000_wolfie_minute_topups.sql"
  "supabase/migrations/20260731200000_wolfie_health_alerting.sql"
  "supabase/migrations/20260731210000_wolfie_assignments.sql"
  "supabase/migrations/20260731220000_meeting_link_verification.sql"
  "supabase/migrations/20260731230000_settle_unlogged_confirmed_classes.sql"
  "supabase/migrations/20260801190000_wolfie_realtime_analysis_atomicity.sql"
  "supabase/migrations/20260801200000_wolfie_tenant_quota_usage_hardening.sql"
  "supabase/migrations/20260801210000_wolfie_classic_exchange_atomicity.sql"
  "supabase/migrations/20260801220000_wolfie_meeting_memory_lifecycle.sql"
  "supabase/migrations/20260801230000_repair_wolfie_sql_special_forms.sql"
  "supabase/migrations/20260802000000_teacher_financial_simplified.sql"
  "supabase/migrations/20260802010000_payable_rule_and_director_margin.sql"
  "supabase/migrations/20260802020000_flat_rate_and_trainer_bonus.sql"
  "supabase/migrations/20260802030000_turbo_restored_and_carryover.sql"
  "supabase/migrations/20260802040000_turbo_por_mes_fechado.sql"
  "supabase/migrations/20260802050000_nome_das_experimentais.sql"
  "supabase/migrations/20260802060000_experimental_exige_comparecimento.sql"
  "supabase/migrations/20260802070000_cobertura_transfere_aula.sql"
  "supabase/migrations/20260802080000_teste_oral_paga_e_ajustes_fechamento.sql"
  "supabase/migrations/20260802090000_divergencia_agenda_lancamento.sql"
  "supabase/migrations/20260802100000_cobertura_funcional.sql"
  "supabase/migrations/20260802110000_remove_faixa_9_50.sql"
  "supabase/migrations/20260802120000_versiona_get_cashflow.sql"
  "supabase/migrations/20260802174535_harden_crm_leads_public_intake_authorization.sql"
  "supabase/migrations/20260802130000_dre_gerencial_plano_de_contas.sql"
  "supabase/migrations/20260802140000_despesas_recorrentes.sql"
  "supabase/migrations/20260802150000_dre_categorizador.sql"
  "supabase/migrations/20260802160000_dre_relatorio_grupo.sql"
  "supabase/migrations/20260802170000_balancete_professores.sql"
  "supabase/migrations/20260802180000_gasto_de_anuncio.sql"
  "supabase/migrations/20260802190000_vinculo_pagamento_aluno.sql"
  "supabase/migrations/20260802200000_pagamento_fora_da_receita.sql"
  "supabase/migrations/20260802210000_mei_radar_reentrante.sql"
  "supabase/migrations/20260802220000_gestao_snapshot.sql"
  "supabase/migrations/20260802230000_gestao_snapshot_totais.sql"
  "supabase/migrations/20260802240000_gestao_faltas_e_cobranca.sql"
  "supabase/migrations/20260802250000_gestao_faltas_com_mes.sql"
  "supabase/migrations/20260802260000_aluno_sem_assinatura.sql"
  "supabase/migrations/20260803010000_balancete_lucro_contratado.sql"
  "supabase/migrations/20260803020000_ressalva_lucro_atualizada.sql"
  "supabase/migrations/20260803030000_conta_beneficios.sql"
  "supabase/migrations/20260803040000_custo_ia_por_aluno.sql"
  "supabase/migrations/20260803050000_reposicao_falta_aluno_nao_paga.sql"
  "supabase/migrations/20260803163128_wolfie_standalone_subscriptions.sql"
  "supabase/migrations/20260803235500_wolfie_free_premium_tiers.sql"
  "supabase/migrations/20260804030000_ajuste_entra_na_folha.sql"
  "supabase/migrations/20260804034000_ai_pricing_voice_models.sql"
  "supabase/migrations/20260804040000_ajuste_sincroniza_e_reposicao_rastreavel.sql"
  "supabase/migrations/20260804050000_gestao_acao_pendente.sql"
  "supabase/migrations/20260804120000_teacher_class_logging_rpc.sql"
  "supabase/migrations/20260804180000_scope_agenda_rls_por_professor.sql"
  "supabase/migrations/20260804190000_student_plan_change.sql"
  "supabase/migrations/20260804191000_catalogo_precos_2026_08.sql"
  "supabase/migrations/20260804200000_plan_change_billing_sync.sql"
  "supabase/migrations/20260804210000_scope_bookings_coverages_rls.sql"
  "supabase/migrations/20260807120000_nf_issuance_tour.sql"
  "supabase/migrations/20260807130000_professor_nao_escreve_o_proprio_fechamento.sql"
  "supabase/migrations/20260807140000_motivo_da_rejeicao_da_nota.sql"
  "supabase/migrations/20260807150000_reconciliacao_financeira.sql"
  "supabase/migrations/20260807160000_reconciliacao_respeita_pagamento_anual.sql"
  "supabase/migrations/20260807170000_renovacao_de_contrato.sql"
  "supabase/migrations/20260807180000_ofertas_de_renovacao.sql"
  "supabase/migrations/20260807190000_fim_do_contrato_e_a_ultima_aula_paga.sql"
  "supabase/migrations/20260808120000_rateio_do_pagamento_no_grupo.sql"
  "supabase/migrations/20260813140000_rateio_por_origem_da_aula.sql"
  "supabase/migrations/20260813160000_rateio_centavo_do_arredondamento.sql"
  "supabase/migrations/20260809120000_reposicoes_no_painel_de_pendencias.sql"
  "supabase/migrations/20260809130000_handoff_da_ia_tem_validade.sql"
  "supabase/migrations/20260809140000_mensalidade_tem_uma_coluna_so.sql"
  "supabase/migrations/20260809150000_escopo_de_tenant_na_escrita_de_aluno.sql"
  "supabase/migrations/20260811021018_teacher_change_student_schedule.sql"
  "supabase/migrations/20260811031056_student_manual_pix_claims.sql"
  "supabase/migrations/20260811112940_student_overdue_card_charge_claims.sql"
  "supabase/migrations/20260813120000_uma_conta_so_de_aluno_e_dinheiro_do_professor.sql"
  "supabase/migrations/20260817153648_gestao_contas_pagar_whatsapp.sql"
  "supabase/migrations/20260820091229_teacher_turbo_streak.sql"
  "supabase/migrations/20260820091231_lesson_occurrence_and_schedule_hardening.sql"
  "supabase/migrations/20260821220943_trial_reschedule_requires_teacher_confirmation.sql"
  "supabase/migrations/20260821225112_tenant_admin_security_center.sql"
  "supabase/migrations/20260821225307_tenant_rls_p0.sql"
  "supabase/migrations/20260821225420_invite_registration_security.sql"
  "supabase/migrations/20260822090110_atomic_trial_broadcast_reopen.sql"
  "supabase/migrations/20260822091116_atomic_opportunity_claim.sql"
  "supabase/migrations/20260822093650_secure_trial_management_writes.sql"
  "supabase/migrations/20260822095301_private_tenant_legal_assets.sql"
  "supabase/migrations/20260822121843_harden_trial_reschedule_lifecycle.sql"
  "supabase/migrations/20260822185207_secure_hub_content_isolation.sql"
  "supabase/migrations/20260822185211_harden_hub_account_access.sql"
  "supabase/migrations/20260823011835_hub_fulfillment_outbox.sql"
  "supabase/migrations/20260823033343_clarify_hub_teacher_offers.sql"
  "supabase/migrations/20260823035136_harden_saas_lead_public_intake.sql"
  "supabase/migrations/20260823043537_enforce_active_hub_profile_lifecycle.sql"
  "supabase/migrations/20260823140000_hub_library_collections.sql"
  "supabase/migrations/20260823153000_harden_hub_wolfie_conversation_scope.sql"
  "supabase/migrations/20260823184000_hub_educator_native_planner.sql"
  "supabase/migrations/20260823185000_harden_hub_account_mutations.sql"
  "supabase/migrations/20260823191000_harden_hub_member_profiles_and_learner_crud.sql"
  "supabase/migrations/20260824041712_hub_catalog_collection_read_grants.sql"
  "supabase/migrations/20260824051022_harden_saas_subscription_lifecycle.sql"
  "supabase/migrations/20260824051348_restrict_teacher_profile_pii.sql"
  "supabase/migrations/20260824152421_harden_teacher_finance_tenant_scope.sql"
  "supabase/migrations/20260824165951_tenant_integration_broker_evolution_pilot.sql"
  "supabase/migrations/20260824183059_reconcile_legacy_material_storage_ownership.sql"
  "supabase/migrations/20260824193205_repair_wise_wolf_legacy_branding_reference.sql"
  "supabase/migrations/20260824205624_guard_empty_hub_catalog.sql"
  "supabase/migrations/20260824210239_hub_core_legal_acceptances.sql"
  "supabase/migrations/20260824211112_hub_core_self_service_cancellation.sql"
  "supabase/migrations/20260824230000_conciliacao_do_caixa_asaas.sql"
  "supabase/migrations/20260825040358_harden_teacher_activity_report_scope.sql"
  "supabase/migrations/20260825140000_estorno_reverte_o_caixa.sql"
  "supabase/migrations/20260825150727_harden_security_definer_authorization.sql"
  "supabase/migrations/20260825150734_enforce_financial_ledger_invariants.sql"
  "supabase/migrations/20260825150740_durable_asaas_automation_inbox.sql"
  "supabase/migrations/20260825151707_scope_asaas_integrations_by_tenant.sql"
  "supabase/migrations/20260825152800_claim_asaas_creation_operations.sql"
  "supabase/migrations/20260825153000_schedule_asaas_auxiliary_automations.sql"
  "supabase/migrations/20260825154500_enforce_settled_payment_automations.sql"
  "supabase/migrations/20260825155000_enforce_asaas_transfer_provider_identity.sql"
  "supabase/migrations/20260825155500_observe_asaas_http_automations.sql"
  "supabase/migrations/20260825160000_allow_historical_asaas_reversals.sql"
  "supabase/migrations/20260825161000_claim_plan_change_billing.sql"
  "supabase/migrations/20260825162000_harden_historical_asaas_reversal_binding.sql"
  "supabase/migrations/20260825163000_fence_student_billing_periods_and_manual_pix_messages.sql"
  "supabase/migrations/20260825164000_enforce_student_payment_provider_identity.sql"
  "supabase/migrations/20260825194716_fence_student_lifecycle_mutations.sql"
  "supabase/migrations/20260825195830_harden_hub_provider_operations.sql"
  "supabase/migrations/20260825201000_aggregate_student_financial_status.sql"
  "supabase/migrations/20260825201500_harden_wolfie_topup_webhook_identity.sql"
  "supabase/migrations/20260825202000_serialize_subscription_mutations.sql"
  "supabase/migrations/20260825202500_serialize_enrollment_payment_observations.sql"
  "supabase/migrations/20260825203000_fence_payment_split_notifications.sql"
  "supabase/migrations/20260825203500_ensure_hub_fulfillment_outbox_before_provider.sql"
  "supabase/migrations/20260825204000_fence_saas_owner_activation_delivery.sql"
  "supabase/migrations/20260825205000_fence_financial_report_notifications.sql"
  "supabase/migrations/20260825205500_serialize_saas_provider_events.sql"
  "supabase/migrations/20260826100000_turbo_status_client_permissions.sql"
  "supabase/migrations/20260827000000_reconcile_ledger_refund_reversal.sql"
  "supabase/migrations/20260827120000_compat_apply_saas_checkout_billing_event.sql"
  "supabase/migrations/20260827200000_fix_apply_saas_checkout_billing_event_compat.sql"
  "supabase/migrations/20260828000000_fix_apply_wolfie_topup_event_parsing.sql"
  "supabase/migrations/20260828010000_repair_hub_catalog_readiness_asset_integrity.sql"
  "supabase/migrations/20260828020000_grant_turbo_business_date_to_authenticated.sql"
  "supabase/migrations/20260828030000_grant_turbo_status_dependencies_to_authenticated.sql"
  "supabase/migrations/20260828080819_harden_management_agent_actions.sql"
  "supabase/migrations/20260828113818_whatsapp_inbox_sync.sql"
  "supabase/migrations/20260828222217_harden_attendance_audit_delivery.sql"
  "supabase/migrations/20260828233056_reschedule_notification_revision.sql"
  "supabase/migrations/20260829000000_fix_teacher_turbo_status_auth_permissions.sql"
  "supabase/migrations/20260829005935_harden_landing_page_configs.sql"
  "supabase/migrations/20260829020000_repair_teacher_turbo_permissions_and_trial_reopen_dispatch.sql"
  "supabase/migrations/20260829020718_repair_late_legacy_attendance_deliveries.sql"
  "supabase/migrations/20260829030000_fix_reopen_trial_opportunity_broadcast_slots_regex.sql"
  "supabase/migrations/20260829060000_authoritative_enrollment_schedule_reservations.sql"
  "supabase/migrations/20260829070000_activate_enrollment_on_settled_prorata.sql"
  "supabase/migrations/20260829134550_repair_student_billing_period_reconciliation.sql"
  "supabase/migrations/20260829165745_reconcile_legacy_payment_binding.sql"
  "supabase/migrations/20260829165748_monthly_payment_closure.sql"
  "supabase/migrations/20260829175620_include_operating_costs_in_monthly_close.sql"
  "supabase/migrations/20260830000000_grant_vendor_trial_requests_to_service_role.sql"
  "supabase/migrations/20260830010000_harden_asaas_billing_compat_wrapper_owner.sql"
  "supabase/migrations/20260830020000_compose_tenant_integration_broker_capabilities.sql"
  "supabase/migrations/20260830025133_respect_enrollment_prorata_opt_out.sql"
  "supabase/migrations/20260830030000_restore_immutable_gross_ledger_refunds.sql"
  "supabase/migrations/20260830040000_restore_ordered_saas_provider_event_boundary.sql"
  "supabase/migrations/20260830050000_restore_private_trial_table_boundary.sql"
  "supabase/migrations/20260830060000_cancel_directed_trial_request_on_reopen_retry.sql"
  "supabase/migrations/20260830070000_restore_director_pending_counts_facade.sql"
  "supabase/migrations/20260830080000_restore_settled_wolfie_topup_boundary.sql"
  "supabase/migrations/20260830120102_harden_teacher_offboarding_and_legacy_coverage.sql"
  "supabase/migrations/20260830132000_harden_payment_split_report_empty_claims.sql"
  "supabase/migrations/20260830152214_harden_whatsapp_delivery_pipeline.sql"
  "supabase/migrations/20260830170000_fence_whatsapp_occurrence_receipts.sql"
  "supabase/migrations/20260830185030_repair_requested_enrollment_offer_prorata_opt_out.sql"
  "supabase/migrations/20260830191843_add_student_offboarding_billing_policy.sql"
  "supabase/migrations/20260830192055_repair_legacy_recurring_payment_binding.sql"
  "supabase/migrations/20260830192223_durable_management_payment_notification_outbox.sql"
  "supabase/migrations/20260830192410_harden_conflict_alert_submission_recovery.sql"
  "supabase/migrations/20260830192430_surface_management_payment_notification_attention.sql"
  "supabase/migrations/20260830221000_allow_legacy_recurring_subscription_repricing.sql"
  "supabase/migrations/20260830223000_repair_authoritative_unlinked_student_payments.sql"
  "supabase/migrations/20260830223100_surface_asaas_reconciliation_attention.sql"
  "supabase/migrations/20260831002000_fence_authoritative_unlinked_payment_integration.sql"
  "supabase/migrations/20260831013000_exclude_offboarded_students_from_financial_forecasts.sql"
  "supabase/migrations/20260831054448_harden_trial_conversion_lifecycle.sql"
  "supabase/migrations/20260831063906_harden_daily_automations_and_cron_health.sql"
  "supabase/migrations/20260831070000_harden_trial_offer_authority_and_idempotency.sql"
  "supabase/migrations/20260831071000_harden_reschedule_financial_authority.sql"
  "supabase/migrations/20260831072000_harden_interview_notification_delivery.sql"
  "supabase/migrations/20260831073000_atomic_teacher_availability_replacement.sql"
  "supabase/migrations/20260831143000_student_learning_runtime_hardening.sql"
  "supabase/migrations/20260831150000_pedagogical_evaluation_catalog.sql"
  "supabase/migrations/20260831161017_fix_enrollment_offer_and_student_lifecycle_operations.sql"
  "supabase/migrations/20260831190000_close_learning_authority_and_legacy_slots.sql"
  "supabase/migrations/20260831194255_harden_crm_trial_conversion_and_pipeline.sql"
  "supabase/migrations/20260831203000_freeze_enrolled_learning_curricula.sql"
  "supabase/migrations/20260902213000_student_enrollment_pedagogical_level_placement.sql"
  "supabase/migrations/20260902223000_student_status_and_level_management.sql"
  "supabase/migrations/20260903180000_fix_student_contracts_and_tenant_slug.sql"
  "supabase/migrations/20260904180000_seed_a2_adult_learning_paths.sql"
  "supabase/migrations/20260905160347_sdr_confirmation_timeout_and_dedup.sql"
  "supabase/migrations/20260905162623_serialize_sdr_conversations.sql"
  "supabase/migrations/20260906165120_sdr_attention_quality_and_slots.sql"
  "supabase/migrations/20260908230000_fix_monthly_closing_execute_grants.sql"
  "supabase/migrations/20260908235000_teacher_payroll_reconciliation.sql"
  "supabase/migrations/20260909185734_turbo_seventh_student_effective_september9.sql"
  "supabase/migrations/20260912192839_lesson_advances.sql"
  "supabase/migrations/20260929151406_historical_lesson_advance_settlement.sql"
  "supabase/migrations/20261006194950_lesson_advance_valid_origins.sql"
  "supabase/migrations/20260912203132_schedule_contact_quality.sql"
  "supabase/migrations/20260912203137_lesson_advance_integrity_and_explicit_logging.sql"
  "supabase/migrations/20260912203213_lesson_quality_sessions_and_feedback.sql"
  "supabase/migrations/20260912203245_google_meet_pedagogical_documentation.sql"
  "supabase/migrations/20260914020000_cobranca_respeita_estado_do_asaas.sql"
  "supabase/migrations/20260914100000_competencia_e_pagamento_completo.sql"
  "supabase/migrations/20260914195230_monthly_reserve_notification_outbox.sql"
  "supabase/migrations/20260914195606_prepayment_coverage_and_management.sql"
  "supabase/migrations/20260914200843_cancel_prepaid_invoice_intents.sql"
  "supabase/migrations/20260914202244_corroborated_bound_payment_observation.sql"
  "supabase/migrations/20260914205041_private_asaas_payment_adjudication.sql"
  "supabase/migrations/20260914210351_unclassified_receipt_reporting.sql"
  "supabase/migrations/20260914235355_student_card_notification_outbox.sql"
  "supabase/migrations/20260914235645_guard_overdue_card_charge_obligations.sql"
  "supabase/migrations/20260915011556_student_course_renewal_proposals.sql"
  "supabase/migrations/20260915030407_student_course_renewal_signing_and_notifications.sql"
  "supabase/migrations/20260915042000_allow_suspended_course_renewal_recipients.sql"
  "supabase/migrations/20260915043000_skip_elapsed_course_renewal_milestones.sql"
  "supabase/migrations/20260915170000_lancamento_de_aula_sem_calcular_a_folha_inteira.sql"
  "supabase/migrations/20260915171000_lembrete_de_aula_volta_a_ler_a_agenda.sql"
  "supabase/migrations/20260915172000_renovacao_claim_sem_ambiguidade.sql"
  "supabase/migrations/20260915173000_professor_troca_horario_do_proprio_aluno.sql"
  "supabase/migrations/20260915174000_renovacao_com_novas_condicoes_e_horario.sql"
  "supabase/migrations/20260915175000_negociacao_de_renovacao.sql"
  "supabase/migrations/20260915176000_mesmo_destinatario_com_e_sem_nono_digito.sql"
  "supabase/migrations/20260915177000_renovacao_escolha_de_professor_e_prazo.sql"
  "supabase/migrations/20260915178000_renovacao_pagina_com_marca_da_escola.sql"
  "supabase/migrations/20260915179000_fechamento_automatico_da_experimental.sql"
  "supabase/migrations/20260916100000_bot_espera_o_lead_terminar_de_escrever.sql"
  "supabase/migrations/20260916110000_o_bot_aprende_o_jeito_da_direcao.sql"
  "supabase/migrations/20260916120000_captura_de_estilo_roda_por_cron.sql"
  "supabase/migrations/20260916130000_aluno_confirma_a_experimental.sql"
  "supabase/migrations/20260916140000_etiquetas_do_whatsapp_por_tipo_de_contato.sql"
  "supabase/migrations/20260916150000_etiqueta_do_whatsapp_nao_sai_por_este_provedor.sql"
  "supabase/migrations/20260916160000_lembrete_sem_marcador_cru_e_sem_link.sql"
  "supabase/migrations/20260916200000_tour_de_novidades_por_usuario.sql"
  "supabase/migrations/20260916210000_cobertura_de_aula_que_ja_aconteceu.sql"
  "supabase/migrations/20260916220000_troca_de_plano_pelo_grupo_da_gestao.sql"
  "supabase/migrations/20260916230000_cobertura_do_dia_oportunidade_para_varios.sql"
  "supabase/migrations/20260916240000_professor_avisa_ausencia_pela_instancia.sql"
  "supabase/migrations/20260916250000_folha_por_professor_no_grupo_da_gestao.sql"
  "supabase/migrations/20260916260000_cron_da_folha_no_grupo_da_gestao.sql"
  "supabase/migrations/20260917000000_acoes_do_grupo_com_participante_lid.sql"
  "supabase/migrations/20260917001000_alerta_pagamento_recebido_em_triagem.sql"
  "supabase/migrations/20260917105957_renewal_due_date_roll_forward.sql"
  "supabase/migrations/20260917120000_pos_experimental_conversa_e_briefing_do_professor.sql"
  "supabase/migrations/20260917130000_pos_experimental_uma_abertura_por_telefone.sql"
  "supabase/migrations/20260917140000_contatos_de_suporte_do_professor.sql"
  "supabase/migrations/20260917150000_prova_da_assinatura_de_renovacao_no_guard_da_asaas.sql"
  "supabase/migrations/20260917160000_cobranca_da_renovacao_e_referencia_canonica.sql"
  "supabase/migrations/20260917170000_reativacao_pelo_painel_com_renovacao_sincronizada.sql"
  "supabase/migrations/20260917180000_acompanhamento_de_aluno_e_professor.sql"
  "supabase/migrations/20260917190000_professor_troca_horario_pelo_whatsapp.sql"
  "supabase/migrations/20260917200000_cobertura_com_pacote_do_aluno.sql"
  "supabase/migrations/20260918000000_teto_e_aquecimento_do_whatsapp.sql"
  "supabase/migrations/20260918010000_lead_de_professor_avisa_gestao_e_ativacao_do_tenant.sql"
  "supabase/migrations/20260918020000_gerador_de_material_do_hub.sql"
  "supabase/migrations/20260918030000_essencial_ganha_3_geracoes_por_mes.sql"
  "supabase/migrations/20260918040000_material_do_hub_com_objetivo_e_faixa_etaria.sql"
  "supabase/migrations/20260918050000_jornada_de_90_dias_no_gerador.sql"
  "supabase/migrations/20260918060000_assentos_de_aluno_no_hub.sql"
  "supabase/migrations/20260918070000_aceite_do_convite_completa_o_perfil.sql"
  "supabase/migrations/20260918080000_substituto_enxerga_o_aluno_que_cobre.sql"
  "supabase/migrations/20260918090000_cobertura_cancelada_nao_bloqueia_a_proxima.sql"
  "supabase/migrations/20260918100000_reposicao_com_trilha_e_canais_de_aviso.sql"
  "supabase/migrations/20260918110000_reposicao_pelo_whatsapp_e_comandos_por_canal.sql"
  "supabase/migrations/20260919100000_canal_financeiro_e_folha_previa_do_mes.sql"
  "supabase/migrations/20260921223501_defer_throttled_financial_messages.sql"
  "supabase/migrations/20260922021857_direct_teacher_transfer.sql"
  "supabase/migrations/20260922024045_teacher_change_group_notifications.sql"
  "supabase/migrations/20260922030528_allow_versioned_schedule_change_with_past_coverage.sql"
  "supabase/migrations/20260922032314_restrict_teacher_student_administration.sql"
  "supabase/migrations/20260922040028_canonical_teacher_access_and_profile_sync.sql"
  "supabase/migrations/20260922040818_exclude_inactive_students_from_teacher_access.sql"
  "supabase/migrations/20260922041626_restrict_legacy_education_tables.sql"
  "supabase/migrations/20260922042641_enforce_direction_only_student_teacher_assignment.sql"
  "supabase/migrations/20260922043021_direction_only_student_administration.sql"
  "supabase/migrations/20260922145342_harden_post_trial_answer_completeness.sql"
  "supabase/migrations/20260922162000_hold_post_trial_capacity_and_reconcile_duplicates.sql"
  "supabase/migrations/20260922201500_no_post_trial_sales_after_teacher_no_show.sql"
  "supabase/migrations/20260922213500_hold_trial_after_student_denial.sql"
  "supabase/migrations/20260923013220_fix_teacher_change_notice_null_role.sql"
  "supabase/migrations/20260923030000_storage_write_guards_use_my_role.sql"
  "supabase/migrations/20260923050000_open_reschedule_keeps_student_access.sql"
  "supabase/migrations/20260923060000_null_trial_status_keeps_post_trial_question.sql"
  "supabase/migrations/20260923130000_revert_open_reschedule_access.sql"
  "supabase/migrations/20260923150000_encerrar_reposicao_e_reatribuir_falta_do_professor.sql"
  "supabase/migrations/20260923170000_experimental_historico_status_e_link.sql"
  "supabase/migrations/20260923190000_professor_avisa_no_show_da_experimental.sql"
  "supabase/migrations/20260923194310_notify_enrollment_completion_and_persist_terms.sql"
  "supabase/migrations/20260923200000_allow_enrollment_before_trial_feedback.sql"
  "supabase/migrations/20260924194214_affiliate_coupon_commission_settlement.sql"
  "supabase/migrations/20260925022856_gamma_school_book_generator.sql"
  "supabase/migrations/20260926050000_travas_do_release_sobre_o_fechamento_da_experimental.sql"
  "supabase/migrations/20260926120000_termo_de_registro_das_aulas.sql"
  "supabase/migrations/20260926130000_isencao_da_taxa_gravada_na_oferta.sql"
  "supabase/migrations/20260926140000_presenca_pelo_relatorio_do_meet.sql"
  "supabase/migrations/20260926150000_termo_de_registro_v2.sql"
  "supabase/migrations/20260926160000_link_da_aula_nao_some_sem_sala.sql"
  "supabase/migrations/20260926170000_importacao_do_meet_nao_trava_e_termina.sql"
  "supabase/migrations/20260926180000_meet_identidade_do_professor_e_revogacao.sql"
  "supabase/migrations/20260926190000_lembrete_leva_a_sala_oficial.sql"
  "supabase/migrations/20260926190100_modelo_de_lembrete_antigo_volta_ao_padrao.sql"
  "supabase/migrations/20260926200000_termo_seguro_do_aluno.sql"
  "supabase/migrations/20260926210000_termo_de_registro_envio_em_lote.sql"
  "supabase/migrations/20260926220000_cartao_do_aluno_pelo_professor.sql"
  "supabase/migrations/20260927100000_termo_v3_versao_e_retencao.sql"
  "supabase/migrations/20260927110000_resumo_automatico_depois_da_aula.sql"
  "supabase/migrations/20260927120000_originais_do_drive_para_a_lixeira.sql"
  "supabase/migrations/20260927130000_planner_a_partir_das_aulas_aprovadas.sql"
  "supabase/migrations/20260927140000_aluno_ve_o_proprio_registro.sql"
  "supabase/migrations/20260927150000_versao_do_contrato_no_aceite.sql"
  "supabase/migrations/20260927230905_teacher_invite_google_identity.sql"
  "supabase/migrations/20260928100000_substituto_e_novo_titular_recebem_o_dossie.sql"
  "supabase/migrations/20260928110000_sala_acompanha_a_troca_de_professor.sql"
  "supabase/migrations/20260928120000_extrato_de_pontualidade_do_professor.sql"
  "supabase/migrations/20260928130000_sugestoes_do_cartao_pela_ia.sql"
  "supabase/migrations/20260929100000_registro_autorizado_pela_escola.sql"
  "supabase/migrations/20260928010243_meet_class_log_suggestions.sql"
  "supabase/migrations/20260928033600_renewal_month_end_legacy_issuer.sql"
  "supabase/migrations/20260928114127_official_meet_link_for_teachers.sql"
  "supabase/migrations/20260930140000_link_student_affiliate_identity.sql"
  "supabase/migrations/20260930143000_linked_affiliate_invites.sql"
  "supabase/migrations/20260930171439_overdue_thirty_day_email_outbox.sql"
  "supabase/migrations/20260930203752_fix_care_handoff_and_completed_trial_binding.sql"
  "supabase/migrations/20261001164903_rateio_liquido_afiliados_turbo_e_avisos_de_saque.sql"
  "supabase/migrations/20261001202946_payout_confirmation_notifications.sql"
  "supabase/migrations/20261002192214_daily_student_collections.sql"
  "supabase/migrations/20261002195356_retry_daily_student_collections.sql"
  "supabase/migrations/20261002195026_enrollment_completion_without_feedback.sql"
  "supabase/migrations/20261002195728_enrollment_portal_access_in_completion_queue.sql"
  "supabase/migrations/20261002193942_oral_test_scheduling_lifecycle.sql"
  "supabase/migrations/20261007175907_enrollment_booking_versioned_schedule_change.sql"
  "supabase/migrations/20261010232456_lesson_history_traceability.sql"
  "supabase/migrations/20261012145740_suspended_students_notification_guard.sql"
  "supabase/migrations/20261012152506_atomic_student_exit_and_teacher_transfer.sql"
  "supabase/migrations/20261016165219_coverage_effective_schedule_director_rate.sql"
  "supabase/migrations/20261020233000_reserva_de_agenda_inicio_futuro.sql"
  "supabase/migrations/20261026222538_contrato_professor_pj_e_transicao.sql"
  "supabase/migrations/20261027114059_student_lifecycle_requires_financial_confirmation.sql"
  "supabase/migrations/20261027135908_school_operations_evidence_and_lead_origins.sql"
  "supabase/migrations/20261027152745_teacher_student_individual_terms.sql"
  "supabase/migrations/20261027175500_termo_individual_nao_trava_falta_e_reposicao.sql"
  "supabase/migrations/20261027190000_professor_autonomo_e_cobertura_pontual.sql"
  "supabase/migrations/20261027200000_origem_dos_leads_clara.sql"
  "supabase/migrations/20261027201000_reposicao_por_substituto_sem_termo.sql"
  "supabase/migrations/20261026230135_confirmed_enrollment_access_without_cash.sql"
  "supabase/migrations/20261028150000_feriados_nacionais_sem_aula.sql"
  "supabase/migrations/20261028210000_visao_do_professor_sem_financeiro.sql"
  "supabase/migrations/20261029190000_cancelar_experimental_e_leilao_da_ia.sql"
  "supabase/migrations/20261029200000_matricula_ate_o_fim_antes_dos_termos.sql"
  "supabase/migrations/20261101010000_termo_individual_por_link.sql"
  "supabase/migrations/20261101020000_turbo_visivel_e_experimental_pelo_meet.sql"
  "supabase/migrations/20261101030000_termo_por_link_espera_as_8h.sql"
  "supabase/migrations/20261101040000_termo_so_executa_com_a_escola.sql"
  "supabase/migrations/20261102140000_links_das_aulas_e_experimental_no_aceite.sql"
  "supabase/migrations/20261103100000_hub_checkout_abandonado.sql"
  "supabase/migrations/20261103100500_hub_carencia_de_5_dias.sql"
  "supabase/migrations/20261103140000_dispensa_de_contrato_geral_no_termo.sql"
  "supabase/migrations/20261104120000_aluno_pago_nao_fica_bloqueado_pelo_termo.sql"
  "supabase/migrations/20261105120000_assinatura_da_escola_no_whatsapp_pessoal.sql"
  "supabase/migrations/20261105160000_alertas_da_direcao_nos_grupos.sql"
  "supabase/migrations/20261106140000_atribuicao_temporaria_de_aulas.sql"
  "supabase/migrations/20261106210000_renovacao_pela_ficha_e_pagamento_integral.sql"
  "supabase/migrations/20261110140000_baixa_manual_de_aulas.sql"
  "supabase/migrations/20261111120000_atendente_espera_a_ia_voltar.sql"
  "supabase/migrations/20261111160000_guarda_de_agenda.sql"
  "supabase/migrations/20261111200000_idade_do_lead_e_responsavel.sql"
  "supabase/migrations/20261112160000_falta_de_mes_anterior_nao_gera_reposicao.sql"
  "supabase/migrations/20261112170000_reativar_aluno_sem_asaas.sql"
  "supabase/migrations/20261112180000_sugestao_de_plano_antes_da_aula.sql"
  "supabase/migrations/20261112190000_notificacao_de_reposicao_pela_data_real.sql"
  "supabase/migrations/20261112200000_frequencia_pretendida_do_lead.sql"
  "supabase/migrations/20261116200000_troca_de_horario_sem_termo_para_aluno_antigo.sql"
  "supabase/migrations/20261116210000_prorata_ate_o_fim_do_mes_anterior.sql"
  "supabase/migrations/20261117200000_troca_de_horario_com_termo_vigente.sql"
  "supabase/migrations/20261119120000_avisos_da_escola_no_lugar_do_asaas.sql"
  "supabase/migrations/20261121120000_cobranca_visualizada_e_email_aberto.sql"
  "supabase/migrations/20261122120000_aviso_do_numero_financeiro.sql"
  "supabase/migrations/20261122140000_wolfie_trilha_da_aula.sql"
  "supabase/migrations/20261122160000_wolfie_checkin_para_o_professor.sql"
  "supabase/migrations/20261122180000_resumos_que_falharam_por_credito.sql"
  "supabase/migrations/20261122181000_resumo_retry_no_claim.sql"
  "supabase/migrations/20261122182000_retry_sources_so_falha_de_credito.sql"
  "supabase/migrations/20261122190000_lancar_aula_aprova_resumo.sql"
  "supabase/migrations/20261122191000_rag_sem_openrouter.sql"
  "supabase/migrations/20261122200000_financeiro_margem_por_aluno_plano_professor.sql"
  "supabase/migrations/20261122201000_financeiro_precificacao_e_equilibrio.sql"
  "supabase/migrations/20261122202000_financeiro_fluxo_projetado_e_dre_completo.sql"
  "supabase/migrations/20261122203000_conteudo_bot_gamma_marca_e_views.sql"
  "supabase/migrations/20261122204000_financeiro_melhorias_fuso_e_bordas.sql"
  "supabase/migrations/20261122210000_hub_cartao_no_checkout.sql"
  "supabase/migrations/20261122220000_hub_camadas_do_professor.sql"
  "supabase/migrations/20261122230000_wolfie_abertura_personalizada.sql"
  "supabase/migrations/20261122240000_white_label_dominio_e_tutor.sql"
  "supabase/migrations/20261122250000_hub_aprovacao_comercial_em_lote.sql"
  "supabase/migrations/20261122260000_ia_teto_mensal_anthropic.sql"
  "supabase/migrations/20261123100000_hub_fase2_ferramentas.sql"
  "supabase/migrations/20261123110000_hub_fase2_filtros_biblioteca.sql"
  "supabase/migrations/20261123130000_conteudo_bot_fichas_no_hub.sql"
  "supabase/migrations/20261123131000_conteudo_bot_plano_ativo.sql"
  "supabase/migrations/20261123140000_livros_conteudo_estruturado.sql"
  "supabase/migrations/20261123150000_hub_teste_pro_e_gratuito_permanente.sql"
  "supabase/migrations/20261123160000_hub_logo_do_professor.sql"
  "supabase/migrations/20261123170000_hub_atividade_por_link.sql"
  "supabase/migrations/20261123180000_hub_correcao_por_ia.sql"
  "supabase/migrations/20261123190000_hub_aluno_convidado_sem_escola.sql"
  "supabase/migrations/20261124040000_wolfie_health_collect_by_request_id.sql"
  "supabase/migrations/20261124120000_feriados_e_recesso_remunerados.sql"
  "supabase/migrations/20261125120000_saida_do_professor.sql"
  "supabase/migrations/20261125130000_saida_ignora_aluno_com_troca_marcada.sql"
  "supabase/migrations/20261125140000_contrato_obrigatorio_do_professor.sql"
  "supabase/migrations/20261125150000_familia_confirma_agenda_por_link.sql"
  "supabase/migrations/20261126010000_troca_com_mesma_agenda_so_avisa_a_familia.sql"
  "supabase/migrations/20261126030000_material_da_aula_e_resumo_na_hora.sql"
  "supabase/migrations/20261126050000_capa_dos_materiais.sql"
  "supabase/migrations/20261126060000_cobranca_recusada_permite_nova_tentativa.sql"
  "supabase/migrations/20261126070000_transcricoes_para_o_professor.sql"
  "supabase/migrations/20261127010000_contrato_v4_pausa_por_inadimplencia.sql"
  "supabase/migrations/20261127020000_termo_do_professor_sai_na_hora.sql"
  "supabase/migrations/20261127030000_escola_assina_sozinha_e_numero_de_outra_instancia.sql"
  "supabase/migrations/20261129010000_forgotten_realms_link_e_save.sql"
  "supabase/migrations/20261129020000_forgotten_realms_multiplayer.sql"
  "supabase/migrations/20261107120000_contrato_completo_para_aluno_antigo.sql"
  "supabase/migrations/20261130120000_troca_de_professor_aplica_apos_termo.sql"
  "supabase/migrations/20261130130000_baixa_manual_treinamento.sql"
  "supabase/migrations/20261130140000_troca_com_aluno_suspenso_por_decisao.sql"
  "supabase/migrations/20261130150000_financeiro_custos_avulsos_e_premissas.sql"
  "supabase/migrations/20261130250000_hub_precos_anual.sql"
  "supabase/migrations/20261201020000_hub_parceiro_afiliado.sql"
  "supabase/migrations/20261201030000_hub_teacher_ops.sql"
  "supabase/migrations/20261201200000_turbo_visivel_ao_proprio_professor.sql"
  "supabase/migrations/20261201210000_presenca_professor_email_mascarado.sql"
  "supabase/migrations/20261202230000_wolfie_openai_pricing.sql"
  "supabase/migrations/20261203140000_troca_aplica_antes_sem_aula_perdida.sql"
  "supabase/migrations/20261204200000_central_de_vendedores.sql"
)
DATABASE_TEST_RELATIVES=(
  "supabase/tests/saida_do_professor.sql"
  "supabase/tests/contrato_obrigatorio_do_professor.sql"
  "supabase/tests/familia_confirma_agenda_por_link.sql"
  "supabase/tests/troca_com_mesma_agenda_so_avisa_a_familia.sql"
  "supabase/tests/material_da_aula.sql"
  "supabase/tests/troca_de_horario_com_termo_vigente.sql"
  "supabase/tests/frequencia_pretendida_do_lead.sql"
  "supabase/tests/notificacao_de_reposicao_pela_data_real.sql"
  "supabase/tests/sugestao_de_plano_antes_da_aula.sql"
  "supabase/tests/reativar_aluno_sem_asaas.sql"
  "supabase/tests/falta_de_mes_anterior_nao_gera_reposicao.sql"
  "supabase/tests/links_das_aulas_e_experimental_no_aceite.sql"
  "supabase/tests/termo_individual_por_link.sql"
  "supabase/tests/forgotten_realms_link_e_save.sql"
  "supabase/tests/forgotten_realms_multiplayer.sql"
  "supabase/tests/escola_assina_sozinha_o_termo.sql"
  "supabase/tests/turbo_visivel_e_experimental_pelo_meet.sql"
  "supabase/tests/turbo_visivel_ao_proprio_professor.sql"
  "supabase/tests/matricula_ate_o_fim_antes_dos_termos.sql"
  "supabase/tests/cancelar_experimental.sql"
  "supabase/tests/oral_test_scheduling_lifecycle.sql"
  "supabase/tests/affiliate_net_payment_split.sql"
  "supabase/tests/payout_confirmation_notifications.sql"
  "supabase/tests/daily_student_collections.sql"
  "supabase/tests/retry_daily_student_collections.sql"
  "supabase/tests/care_handoff_completed_trial.sql"
  "supabase/tests/linked_affiliate_invites.sql"
  "supabase/tests/affiliate_coupon_commission_settlement.sql"
  "supabase/tests/termo_de_registro_das_aulas.sql"
  "supabase/tests/presenca_pelo_relatorio_do_meet.sql"
  "supabase/tests/importacao_do_meet_nao_trava_e_termina.sql"
  "supabase/tests/identidade_do_professor_e_revogacao_no_meet.sql"
  "supabase/tests/teacher_invite_google_identity.sql"
  "supabase/tests/meet_class_log_suggestions.sql"
  "supabase/tests/renewal_legacy_month_end.sql"
  "supabase/tests/official_meet_link_for_teachers.sql"
  "supabase/tests/lembrete_leva_a_sala_oficial.sql"
  "supabase/tests/termo_seguro_do_aluno.sql"
  "supabase/tests/termo_de_registro_envio_em_lote.sql"
  "supabase/tests/cartao_do_aluno_pelo_professor.sql"
  "supabase/tests/termo_v3_versao_e_retencao.sql"
  "supabase/tests/resumo_automatico_depois_da_aula.sql"
  "supabase/tests/originais_do_drive_para_a_lixeira.sql"
  "supabase/tests/planner_a_partir_das_aulas_aprovadas.sql"
  "supabase/tests/aluno_ve_o_proprio_registro.sql"
  "supabase/tests/substituto_e_novo_titular_recebem_o_dossie.sql"
  "supabase/tests/sala_acompanha_a_troca_de_professor.sql"
  "supabase/tests/extrato_de_pontualidade_do_professor.sql"
  "supabase/tests/sugestoes_do_cartao_pela_ia.sql"
  "supabase/tests/troca_de_professor_sala_e_ponto_integrados.sql"
  "supabase/tests/aula_de_uma_hora_e_cobertura_desfeita.sql"
  "supabase/tests/versao_do_contrato_no_aceite.sql"
  "supabase/tests/contrato_professor_pj_e_transicao.sql"
  "supabase/tests/registro_autorizado_pela_escola.sql"
  "supabase/tests/sdr_confirmation_timeout.sql"
  "supabase/tests/sdr_conversation_work.sql"
  "supabase/tests/sdr_attention_quality.sql"
  "supabase/tests/student_status_and_level_management.sql"
  "supabase/tests/school_operations_evidence_and_lead_origins.sql"
  "supabase/tests/teacher_student_individual_terms.sql"
  "supabase/tests/termo_individual_nao_trava_falta_e_reposicao.sql"
  "supabase/tests/professor_autonomo_e_cobertura_pontual.sql"
  "supabase/tests/origem_dos_leads_clara.sql"
  "supabase/tests/reposicao_por_substituto_sem_termo.sql"
  "supabase/tests/feriados_nacionais_sem_aula.sql"
  "supabase/tests/aviso_do_numero_financeiro.sql"
  "supabase/tests/visao_do_professor_sem_financeiro.sql"
  "supabase/tests/enrollment_pedagogical_level_placement.sql"
  "supabase/tests/student_lifecycle_operations_hardening.sql"
  "supabase/tests/student_learning_runtime_hardening.sql"
  "supabase/tests/pedagogical_evaluation_catalog.sql"
  "supabase/tests/learning_authority_and_legacy_slots.sql"
  "supabase/tests/freeze_enrolled_learning_curricula.sql"
  "supabase/tests/wolfie_tenant_quota_usage_hardening.sql"
  "supabase/tests/wolfie_classic_exchange_atomicity.sql"
  "supabase/tests/wolfie_meeting_memory_lifecycle.sql"
  "supabase/tests/wolfie_sql_special_forms_repair.sql"
  "supabase/tests/wolfie_standalone_subscriptions.sql"
  "supabase/tests/wolfie_free_premium_tiers.sql"
  "supabase/tests/teacher_closing_write_scope.sql"
  "supabase/tests/teacher_invoice_isolation.sql"
  "supabase/tests/teacher_schedule_change_scope.sql"
  "supabase/tests/conciliacao_caixa_asaas.sql"
  "supabase/tests/trial_reschedule_requires_teacher_confirmation.sql"
  "supabase/tests/student_manual_pix_claims.sql"
  "supabase/tests/student_overdue_card_charge_claims.sql"
  "supabase/tests/gestao_contas_pagar_whatsapp.sql"
  "supabase/tests/gestao_management_agent_hardening.sql"
  "supabase/tests/whatsapp_inbox_sync.sql"
  "supabase/tests/whatsapp_delivery_pipeline.sql"
  "supabase/tests/whatsapp_occurrence_receipts.sql"
  "supabase/tests/attendance_audit_delivery_hardening.sql"
  "supabase/tests/reschedule_notification_revision.sql"
  "supabase/tests/landing_page_configs_hardening.sql"
  "supabase/tests/authoritative_enrollment_schedule_reservations.sql"
  "supabase/tests/legacy_payment_binding_repair.sql"
  "supabase/tests/monthly_payment_closure.sql"
  "supabase/tests/management_payment_notification_outbox.sql"
  "supabase/tests/gestao_financial_context.sql"
  "supabase/tests/teacher_turbo_streak.sql"
  "supabase/tests/lesson_occurrence_and_schedule_hardening.sql"
  "supabase/tests/public_intake_rls.sql"
  "supabase/tests/tenant_admin_security_center.sql"
  "supabase/tests/tenant_rls_p0.sql"
  "supabase/tests/invite_registration_security.sql"
  "supabase/tests/trial_broadcast_reopen_security.sql"
  "supabase/tests/atomic_opportunity_claim.sql"
  "supabase/tests/secure_trial_management_writes.sql"
  "supabase/tests/crm_trial_conversion_hardening.sql"
  "supabase/tests/tenant_membership_role_hardening.sql"
  "supabase/tests/private_tenant_legal_assets.sql"
  "supabase/tests/hub_content_isolation.sql"
  "supabase/tests/hub_account_usage_hardening.sql"
  "supabase/tests/hub_fulfillment_outbox.sql"
  "supabase/tests/saas_leads_public_intake.sql"
  "supabase/tests/hub_wolfie_conversation_scope.sql"
  "supabase/tests/hub_educator_native_planner.sql"
  "supabase/tests/wolfie_factual_memory_and_rag.sql"
  "supabase/tests/wolfie_immersive_ecosystem.sql"
  "supabase/tests/hub_account_mutations.sql"
  "supabase/tests/hub_member_profiles_and_learner_crud.sql"
  "supabase/tests/saas_subscription_lifecycle.sql"
  "supabase/tests/profile_teacher_pii_isolation.sql"
  "supabase/tests/teacher_finance_tenant_scope.sql"
  "supabase/tests/tenant_integration_broker.sql"
  "supabase/tests/material_storage_reconciliation.sql"
  "supabase/tests/tenant_branding_asset_repair.sql"
  "supabase/tests/hub_catalog_readiness.sql"
  "supabase/tests/hub_core_legal_acceptances.sql"
  "supabase/tests/hub_core_self_service_cancellation.sql"
  "supabase/tests/security_definer_authorization_hardening.sql"
  "supabase/tests/financial_ledger_invariants.sql"
  "supabase/tests/asaas_automation_integrity.sql"
  "supabase/tests/asaas_tenant_integration_scope.sql"
  "supabase/tests/asaas_creation_claims.sql"
  "supabase/tests/asaas_auxiliary_automation_schedule.sql"
  "supabase/tests/settled_payment_automation_guards.sql"
  "supabase/tests/asaas_transfer_provider_identity.sql"
  "supabase/tests/asaas_http_automation_observability.sql"
  "supabase/tests/asaas_historical_reversal_scope.sql"
  "supabase/tests/plan_change_billing_claim_fencing.sql"
  "supabase/tests/student_billing_period_and_message_fencing.sql"
  "supabase/tests/student_billing_period_reconciliation.sql"
  "supabase/tests/student_payment_provider_identity.sql"
  "supabase/tests/student_lifecycle_mutation_fencing.sql"
  "supabase/tests/student_offboarding_billing_policy.sql"
  "supabase/tests/legacy_recurring_payment_binding_repair.sql"
  "supabase/tests/authoritative_legacy_payment_repairs.sql"
  "supabase/tests/hub_provider_operations.sql"
  "supabase/tests/student_financial_status_aggregation.sql"
  "supabase/tests/wolfie_topup_provider_identity.sql"
  "supabase/tests/subscription_mutation_serialization.sql"
  "supabase/tests/enrollment_payment_observation_fencing.sql"
  "supabase/tests/payment_split_message_fencing.sql"
  "supabase/tests/saas_owner_activation_fencing.sql"
  "supabase/tests/financial_report_message_fencing.sql"
  "supabase/tests/saas_provider_event_ordering.sql"
  "supabase/tests/teacher_offboarding_security.sql"
  "supabase/tests/automation_health_and_daily_delivery.sql"
  "supabase/tests/harden_trial_offer_authority_and_idempotency.sql"
  "supabase/tests/reschedule_financial_authority.sql"
  "supabase/tests/interview_notification_delivery.sql"
  "supabase/tests/atomic_teacher_availability_replacement.sql"
  "supabase/tests/lesson_advances.sql"
  "supabase/tests/historical_lesson_advance_settlement.sql"
  "supabase/tests/lesson_history_traceability.sql"
  "supabase/tests/suspended_students_notification_guard.sql"
  "supabase/tests/atomic_student_exit_and_teacher_transfer.sql"
  "supabase/tests/lesson_advance_valid_origins.sql"
  "supabase/tests/schedule_contact_quality.sql"
  "supabase/tests/lesson_advance_integrity_and_explicit_logging.sql"
  "supabase/tests/lesson_quality_sessions_and_feedback.sql"
  "supabase/tests/google_meet_pedagogical_documentation.sql"
  "supabase/tests/cobranca_respeita_estado_do_asaas.sql"
  "supabase/tests/cobranca_recusada_permite_nova_tentativa.sql"
  "supabase/tests/transcricoes_para_o_professor.sql"
  "supabase/tests/competencia_e_pagamento_completo.sql"
  "supabase/tests/lancamento_de_aula_sem_calcular_a_folha_inteira.sql"
  "supabase/tests/lembrete_de_aula_volta_a_ler_a_agenda.sql"
  "supabase/tests/professor_troca_horario_do_proprio_aluno.sql"
  "supabase/tests/renovacao_com_novas_condicoes_e_horario.sql"
  "supabase/tests/negociacao_de_renovacao.sql"
  "supabase/tests/mesmo_destinatario_nono_digito.sql"
  "supabase/tests/renovacao_escolha_de_professor.sql"
  "supabase/tests/fechamento_automatico_da_experimental.sql"
  "supabase/tests/pos_experimental_com_trial_status_nulo.sql"
  "supabase/tests/encerrar_reposicao.sql"
  "supabase/tests/experimental_historico_e_remarcacao.sql"
  "supabase/tests/enrollment_without_trial_feedback.sql"
  "supabase/tests/enrollment_portal_access_notifications.sql"
  # Global queue/clock and canonical-root observation tests run first in the
  # network-less finance QA runner; never claim real work or replace a real
  # integration with a test fixture in a production release savepoint.
  # student_card_notifications.sql also runs only in the network-less QA:
  # its global materializer/clock cases must never inspect real recipients.
  "supabase/tests/prepayment_coverage_and_management.sql"
  "supabase/tests/cancel_prepaid_invoice_intents.sql"
  "supabase/tests/tour_de_novidades_por_usuario.sql"
  "supabase/tests/cobertura_de_aula_que_ja_aconteceu.sql"
  "supabase/tests/cobertura_do_dia_oportunidade_para_varios.sql"
  "supabase/tests/lead_de_professor_avisa_gestao_e_ativacao_do_tenant.sql"
  "supabase/tests/gerador_de_material_do_hub.sql"
  "supabase/tests/hub_fase2_ferramentas.sql"
  "supabase/tests/gamma_school_book_generator.sql"
  "supabase/tests/assentos_de_aluno_no_hub.sql"
  "supabase/tests/substituto_enxerga_o_aluno_que_cobre.sql"
  "supabase/tests/cobertura_cancelada_nao_bloqueia_a_proxima.sql"
  "supabase/tests/coverage_effective_schedule_director_rate.sql"
  "supabase/tests/reposicao_com_trilha_e_canais_de_aviso.sql"
  "supabase/tests/reposicao_pelo_whatsapp_e_comandos_por_canal.sql"
  "supabase/tests/canal_financeiro_e_folha_previa_do_mes.sql"
  "supabase/tests/reserva_de_agenda_inicio_futuro.sql"
  "supabase/tests/hub_checkout_abandonado.sql"
  "supabase/tests/hub_carencia_de_5_dias.sql"
  "supabase/tests/dispensa_de_contrato_geral_no_termo.sql"
  "supabase/tests/aluno_pago_nao_fica_bloqueado_pelo_termo.sql"
  "supabase/tests/assinatura_da_escola_no_whatsapp_pessoal.sql"
  "supabase/tests/alertas_da_direcao_nos_grupos.sql"
  "supabase/tests/atribuicao_temporaria_de_aulas.sql"
  "supabase/tests/renovacao_pela_ficha_e_pagamento_integral.sql"
  "supabase/tests/baixa_manual_de_aulas.sql"
  "supabase/tests/atendente_espera_a_ia_voltar.sql"
  "supabase/tests/guarda_de_agenda.sql"
  "supabase/tests/financeiro_inteligencia.sql"
  "supabase/tests/conteudo_bot_gamma.sql"
  "supabase/tests/white_label_dominio.sql"
  "supabase/tests/hub_aprovacao_comercial_em_lote.sql"
  "supabase/tests/ia_teto_mensal_anthropic.sql"
  "supabase/tests/conteudo_bot_fichas_no_hub.sql"
  "supabase/tests/hub_teste_pro_e_gratuito.sql"
  "supabase/tests/hub_logo_do_professor.sql"
  "supabase/tests/hub_atividade_por_link.sql"
  "supabase/tests/hub_correcao_por_ia.sql"
  "supabase/tests/hub_aluno_convidado_sem_escola.sql"
  "supabase/tests/contrato_completo_para_aluno_antigo.sql"
  "supabase/tests/troca_de_professor_aplica_apos_termo.sql"
  "supabase/tests/baixa_manual_treinamento.sql"
  "supabase/tests/financeiro_custos_avulsos_e_premissas.sql"
  "supabase/tests/hub_precos_anual.sql"
  "supabase/tests/hub_parceiro_afiliado.sql"
  "supabase/tests/hub_teacher_ops.sql"
  "supabase/tests/wolfie_openai_pricing.sql"
  "supabase/tests/troca_futura_aplica_sem_aula_perdida.sql"
  "supabase/tests/presenca_professor_email_mascarado.sql"
  "supabase/tests/central_de_vendedores.sql"
)
FUNCTION_RELATIVE="supabase/functions/wolfie-activity"
CONVERSATION_FUNCTION_RELATIVE="supabase/functions/wolfie-brain"
REALTIME_FUNCTION_RELATIVE="supabase/functions/wolfie-realtime-session"
TTS_FUNCTION_RELATIVE="supabase/functions/wolfie-tts"
PEDAGOGICAL_FUNCTION_RELATIVE="supabase/functions/submit-quiz"
CONTEXT_FUNCTION_RELATIVE="supabase/functions/student-context"
HUB_LIBRARY_FUNCTION_RELATIVE="supabase/functions/hub-library-access"
HUB_MATERIAL_SYNC_FUNCTION_RELATIVE="supabase/functions/sync-hub-material"
HUB_CHECKOUT_FUNCTION_RELATIVE="supabase/functions/create-hub-checkout"
HUB_FULFILLMENT_FUNCTION_RELATIVE="supabase/functions/process-hub-fulfillment"
HUB_AI_FUNCTION_RELATIVE="supabase/functions/pedagogical-content"
HUB_TUTOR_FUNCTION_RELATIVE="supabase/functions/wolf-tutor-api"
ASAAS_WEBHOOK_FUNCTION_RELATIVE="supabase/functions/asaas-webhook"
NGINX_CONFIG_RELATIVE="deploy/vps/proxy/nginx-spa.conf"
# O config.toml atende ao Supabase CLI local. Na VPS, o Edge Runtime monta os
# fontes diretamente e usa VERIFY_JWT=false; funções protegidas autenticam no handler.
# Por isso ele não integra o artefato, e os smokes 401 abaixo validam essa barreira.
SHARED_AUTH_RELATIVE="supabase/functions/_shared/request-auth.ts"
SHARED_AUTOMATION_AUTH_RELATIVE="supabase/functions/_shared/automation-auth.ts"
SHARED_STUDENT_BILLING_LINK_RELATIVE="supabase/functions/_shared/student-billing-link.ts"
SHARED_INVITE_REGISTRATION_RELATIVE="supabase/functions/_shared/invite-registration.ts"
SHARED_OPPORTUNITY_DISPATCH_RELATIVE="supabase/functions/_shared/opportunity-dispatch.ts"
SHARED_PAYMENT_AUTH_RELATIVE="supabase/functions/_shared/payment-auth.ts"
SHARED_ENROLLMENT_PROGRESS_RELATIVE="supabase/functions/_shared/enrollment-progress.ts"
SHARED_ASAAS_CREATION_GUARD_RELATIVE="supabase/functions/_shared/asaas-creation-guard.ts"
SHARED_ASAAS_CAPABILITY_FENCE_RELATIVE="supabase/functions/_shared/asaas-capability-fence.ts"
SHARED_ASAAS_CAPABILITY_FENCE_TEST_RELATIVE="supabase/functions/_shared/asaas-capability-fence.test.ts"
SHARED_ASAAS_MUTATION_GUARD_RELATIVE="supabase/functions/_shared/asaas-mutation-guard.ts"
SHARED_ASAAS_SUBSCRIPTION_MUTATION_RELATIVE="supabase/functions/_shared/asaas-subscription-mutation.ts"
SHARED_ASAAS_SUBSCRIPTION_MUTATION_TEST_RELATIVE="supabase/functions/_shared/asaas-subscription-mutation.test.ts"
SHARED_STUDENT_BILLING_PERIOD_GUARD_RELATIVE="supabase/functions/_shared/student-billing-period-guard.ts"
SHARED_STUDENT_PROVIDER_LIFECYCLE_RELATIVE="supabase/functions/_shared/student-provider-lifecycle.ts"
SHARED_SAAS_OWNER_ACTIVATION_RELATIVE="supabase/functions/_shared/saas-owner-activation.ts"
SHARED_TENANT_COMMUNICATION_RELATIVE="supabase/functions/_shared/tenant-communication.ts"
SHARED_TENANT_LEGAL_ASSETS_RELATIVE="supabase/functions/_shared/tenant-legal-assets.ts"
SHARED_ACCOUNT_INVITE_RELATIVE="supabase/functions/_shared/account-invite.ts"
SHARED_COMMERCIAL_POLICY_RELATIVE="supabase/functions/_shared/commercial-contact-policy.ts"
SHARED_AI_USAGE_RELATIVE="supabase/functions/_shared/ai-usage.ts"
SHARED_GLOBAL_MEETING_POLICY_RELATIVE="supabase/functions/_shared/wolfie-global-meeting-policy.ts"
SHARED_HUB_BILLING_SAFETY_RELATIVE="supabase/functions/_shared/hub-billing-safety.ts"
SHARED_HUB_PROVIDER_OPERATIONS_RELATIVE="supabase/functions/_shared/hub-provider-operations.ts"
SHARED_WOLFIE_PRODUCT_ACCESS_RELATIVE="supabase/functions/_shared/wolfie-product-access.ts"
SHARED_PAYMENT_EMAIL_RELATIVE="supabase/functions/_shared/payment-email.ts"
SHARED_AI_GATEWAY_RELATIVE="supabase/functions/_shared/ai-gateway.ts"
SHARED_WOLFIE_TEXT_AI_RELATIVE="supabase/functions/_shared/wolfie-text-ai.ts"
SHARED_TUTOR_PERSONA_RELATIVE="supabase/functions/_shared/tutor-persona.ts"
SHARED_TUTOR_VOICE_RELATIVE="supabase/functions/_shared/tutor-voice.ts"
SHARED_EXERCISE_VALIDATOR_RELATIVE="supabase/functions/_shared/exercise-validator.ts"
SHARED_HUB_PAYMENT_PROCESSOR_RELATIVE="supabase/functions/_shared/hub-payment-processor.ts"
SHARED_HUB_TOOLS_RELATIVE="supabase/functions/_shared/hub-tools.ts"
SHARED_SAFE_FETCH_RELATIVE="supabase/functions/_shared/safe-fetch.ts"
SHARED_PAYMENT_NOTICE_CORE_RELATIVE="supabase/functions/_shared/payment-notice-core.ts"
SHARED_PAYMENT_NOTICE_RELATIVE="supabase/functions/_shared/payment-notice.ts"
SHARED_LEAD_CONTACT_RELATIVE="supabase/functions/_shared/lead-contact.ts"
SHARED_PAYROLL_MESSAGE_RELATIVE="supabase/functions/_shared/payroll-message.ts"
SHARED_RESCHEDULE_MESSAGES_RELATIVE="supabase/functions/_shared/reschedule-messages.ts"
SHARED_EVOLUTION_SEND_RELATIVE="supabase/functions/_shared/evolution-send.ts"
SHARED_FINANCIAL_REPORT_MESSAGE_FENCE_RELATIVE="supabase/functions/_shared/financial-report-message-fence.ts"
SHARED_TENANT_INTEGRATION_BROKER_RELATIVE="supabase/functions/_shared/tenant-integration-broker.ts"
SHARED_MANAGEMENT_ACTION_POLICY_RELATIVE="supabase/functions/_shared/management-action-policy.ts"
SHARED_WHATSAPP_INBOX_RELATIVE="supabase/functions/_shared/whatsapp-inbox.ts"
SHARED_LESSON_QUALITY_REPLY_RELATIVE="supabase/functions/_shared/lesson-quality-reply.ts"
SHARED_AUTHORIZED_RESUME_PATH_RELATIVE="supabase/functions/_shared/authorized-resume-path.ts"
SHARED_INTERVIEW_NOTIFICATIONS_RELATIVE="supabase/functions/_shared/interview-notifications.ts"
SHARED_TRIAL_TIMEOUT_RELATIVE="supabase/functions/_shared/trial-timeout.ts"
SHARED_SDR_SCHEDULING_RELATIVE="supabase/functions/_shared/sdr-scheduling.ts"
SHARED_SDR_LIFECYCLE_RELATIVE="supabase/functions/_shared/sdr-lifecycle.ts"
SHARED_SDR_REMINDERS_RELATIVE="supabase/functions/_shared/sdr-teacher-reminders.ts"
HARDENED_FUNCTIONS=(
  asaas-reconcile
  sync-subscription-status
  notify-payment-due
  create-wolfie-topup
  lesson-planner
  sync-student-asaas
  create-asaas-subscription
  update-student-billing-method
  generate-student-manual-pix
  create-enrollment-pix
  create-saas-checkout
  create-student-account
  create-teacher-account
  create-commercial-account
  desk-assistant
  activate-teacher-tenant
  admin-update-subscription
  create-asaas-subaccount
  send-whatsapp
  whatsapp-wise-wolf
  send-contract-confirmation
  process-notification-queue
  reconcile-whatsapp-webhooks
  process-outbox
  notify-claim
  whatsapp-lead-notification
  referral-welcome
  sdr-followups
  funnel-sweeper
  care-sweeper
  post-trial-pipeline
  whatsapp-inbound
  whatsapp-crm-lead-notif
  school-ai-team
  school-ai-digest
  hr-ai-screening
  wolfie-eval
  wolfie-live-proxy
  dre-categorize
  dre-report
  payment-split-notify
  monthly-reserve-notify
  school-operations-notify
  student-card-notify
  student-renewal-notify
  student-renewal-billing
  cancel-prepaid-invoice
  sync-plan-change-billing
  search-slots
  sync-payments
  accept-coverage
  claim-coverage
  management-payroll-report
  accept-opportunity
  book-interview
  broadcast-opportunity
  confirm-attendance
  confirm-vendor-trial
  coverage-admin
  create-public-resume-upload
  daily-automations
  delete-student-account
  generate-student-insights
  kiwify-webhook
  resend-webhook
  tenant-domain-allowed
  manage-hub-account-status
  cancel-hub-subscription
  expire-hub-abandoned-checkouts
  model-probe
  monthly-teacher-closing
  oral-test-scan
  prepare-daily-reminders
  public-tenant-branding
  reconcile-ledger
  register-teacher
  register-user
  register-vendor
  resolve-offer
  school-admin
  teacher-training-invite
  send-attendance-confirmations
  google-meet
  lesson-recording-code
  student-card-suggestions
  send-class-notification
  send-rejection-email
  send-welcome-contract
  sign-offer
  teacher-daily-agenda
  tenant-settings-admin
  tenant-legal-assets
  transfer-teacher-pay
  weekly-director-digest
  whatsapp-evolution-proxy
  whatsapp-hr-welcome
  wolfie-lesson-track
  whatsapp-notificacao-matricula
  whatsapp-notificacao-wise
  wolfie-healthcheck
  gamma-book-generator
  hub-material-share
)
for migration_relative in "${MIGRATION_RELATIVES[@]}"; do
  [[ -s "$migration_relative" ]] ||
    die "migration ausente: $migration_relative"
done
for database_test_relative in "${DATABASE_TEST_RELATIVES[@]}"; do
  [[ -s "$database_test_relative" ]] ||
    die "teste SQL ausente: $database_test_relative"
done
[[ -s "$FUNCTION_RELATIVE/index.ts" ]] || die "função Wolfie ausente"
[[ -s "$CONVERSATION_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de conversa do Wolfie ausente"
[[ -s "$REALTIME_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função Realtime do Wolfie ausente"
[[ -s "$TTS_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de voz do Wolfie ausente"
[[ -s "$PEDAGOGICAL_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de avaliação pedagógica ausente"
[[ -s "$CONTEXT_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de contexto do aluno ausente"
[[ -s "$HUB_LIBRARY_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de biblioteca do Hub ausente"
[[ -s "$HUB_MATERIAL_SYNC_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de sincronização de materiais do Hub ausente"
[[ -s "$HUB_CHECKOUT_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de checkout do Hub ausente"
[[ -s "$HUB_FULFILLMENT_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de fulfillment do Hub ausente"
[[ -s "$HUB_AI_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função de IA do Hub ausente"
[[ -s "$HUB_TUTOR_FUNCTION_RELATIVE/index.ts" ]] ||
  die "função Wolfie do Hub ausente"
[[ -s "$ASAAS_WEBHOOK_FUNCTION_RELATIVE/index.ts" ]] ||
  die "webhook Asaas ausente"
[[ -s "$NGINX_CONFIG_RELATIVE" && ! -L "$NGINX_CONFIG_RELATIVE" ]] ||
  die "configuração Nginx auditada ausente"
[[ -s "$SHARED_AUTH_RELATIVE" ]] || die "guard de autenticação ausente"
[[ -s "$SHARED_AUTOMATION_AUTH_RELATIVE" ]] || die "guard de automações ausente"
[[ -s "$SHARED_STUDENT_BILLING_LINK_RELATIVE" ]] || die "link seguro de atualização de cartão ausente"
[[ -s "$SHARED_INVITE_REGISTRATION_RELATIVE" ]] || die "guard de convites ausente"
[[ -s "$SHARED_OPPORTUNITY_DISPATCH_RELATIVE" ]] || die "guard de disparo de oportunidades ausente"
[[ -s "$SHARED_PAYMENT_AUTH_RELATIVE" ]] || die "guard de pagamentos ausente"
[[ -s "$SHARED_ENROLLMENT_PROGRESS_RELATIVE" ]] || die "estado de matrícula ausente"
[[ -s "$SHARED_ASAAS_CREATION_GUARD_RELATIVE" ]] || die "claim de criação Asaas ausente"
[[ -s "$SHARED_ASAAS_CAPABILITY_FENCE_RELATIVE" ]] || die "fence final de capability Asaas ausente"
[[ -s "$SHARED_ASAAS_CAPABILITY_FENCE_TEST_RELATIVE" ]] || die "teste do fence final de capability Asaas ausente"
[[ -s "$SHARED_ASAAS_MUTATION_GUARD_RELATIVE" ]] || die "guard de mutação Asaas ausente"
[[ -s "$SHARED_ASAAS_SUBSCRIPTION_MUTATION_RELATIVE" ]] || die "serializador de assinatura Asaas ausente"
[[ -s "$SHARED_ASAAS_SUBSCRIPTION_MUTATION_TEST_RELATIVE" ]] || die "teste do serializador de assinatura Asaas ausente"
[[ -s "$SHARED_STUDENT_BILLING_PERIOD_GUARD_RELATIVE" ]] || die "fence de competência financeira ausente"
[[ -s "$SHARED_STUDENT_PROVIDER_LIFECYCLE_RELATIVE" ]] || die "regras de ciclo de vida financeiro do aluno ausentes"
[[ -s "$SHARED_SAAS_OWNER_ACTIVATION_RELATIVE" ]] || die "fence de ativação do proprietário SaaS ausente"
[[ -s "$SHARED_HUB_PROVIDER_OPERATIONS_RELATIVE" ]] || die "operações financeiras duráveis do Hub ausentes"
[[ -s "$SHARED_TENANT_COMMUNICATION_RELATIVE" ]] || die "identidade de comunicação tenant-safe ausente"
[[ -s "$SHARED_TENANT_LEGAL_ASSETS_RELATIVE" ]] || die "resolver privado de documentos legais ausente"
[[ -s "$SHARED_ACCOUNT_INVITE_RELATIVE" ]] || die "helper de convite seguro ausente"
[[ -s "$SHARED_COMMERCIAL_POLICY_RELATIVE" ]] || die "política de contato comercial ausente"
[[ -s "$SHARED_AI_USAGE_RELATIVE" ]] || die "telemetria compartilhada de IA ausente"
[[ -s "$SHARED_GLOBAL_MEETING_POLICY_RELATIVE" ]] || die "política de reunião global ausente"
[[ -s "$SHARED_WOLFIE_PRODUCT_ACCESS_RELATIVE" ]] || die "gate comercial do Wolfie ausente"
[[ -s "$SHARED_PAYMENT_EMAIL_RELATIVE" ]] || die "envio de e-mail dos avisos de cobrança ausente"
[[ -s "$SHARED_AI_GATEWAY_RELATIVE" ]] || die "ponte de IA compartilhada ausente"
[[ -s "$SHARED_WOLFIE_TEXT_AI_RELATIVE" ]] || die "IA de texto do Wolfie (OpenAI) ausente"
[[ -s "$SHARED_TUTOR_PERSONA_RELATIVE" ]] || die "persona do tutor compartilhada ausente"
[[ -s "$SHARED_TUTOR_VOICE_RELATIVE" ]] || die "voz do tutor compartilhada ausente"
[[ -s "$SHARED_EXERCISE_VALIDATOR_RELATIVE" ]] || die "validador de exercícios compartilhado ausente"
[[ -s "$SHARED_HUB_PAYMENT_PROCESSOR_RELATIVE" ]] || die "aviso do recebedor compartilhado ausente"
[[ -s "$SHARED_HUB_TOOLS_RELATIVE" ]] || die "catálogo de ferramentas do Hub compartilhado ausente"
[[ -s "$SHARED_SAFE_FETCH_RELATIVE" ]] || die "busca segura de links compartilhada ausente"
[[ -s "$SHARED_PAYMENT_NOTICE_CORE_RELATIVE" ]] || die "núcleo dos avisos de cobrança ausente"
[[ -s "$SHARED_PAYMENT_NOTICE_RELATIVE" ]] || die "avisos de cobrança da escola ausentes"
[[ -s "$SHARED_LEAD_CONTACT_RELATIVE" ]] || die "regras de contato com lead ausentes"
[[ -s "$SHARED_PAYROLL_MESSAGE_RELATIVE" ]] || die "compositor da folha ausente"
[[ -s "$SHARED_RESCHEDULE_MESSAGES_RELATIVE" ]] || die "compositor das reposições ausente"
[[ -s "$SHARED_EVOLUTION_SEND_RELATIVE" ]] || die "envio compartilhado da Evolution ausente"
[[ -s "$SHARED_FINANCIAL_REPORT_MESSAGE_FENCE_RELATIVE" ]] || die "fence de relatórios financeiros ausente"
[[ -s "$SHARED_TENANT_INTEGRATION_BROKER_RELATIVE" ]] || die "broker tenant-aware de integrações ausente"
[[ -s "$SHARED_MANAGEMENT_ACTION_POLICY_RELATIVE" ]] || die "política de ações de gestão ausente"
[[ -s "$SHARED_WHATSAPP_INBOX_RELATIVE" ]] || die "contrato canônico da inbox WhatsApp ausente"
[[ -s "$SHARED_LESSON_QUALITY_REPLY_RELATIVE" ]] || die "classificador de retorno de qualidade ausente"
[[ -s "$SHARED_AUTHORIZED_RESUME_PATH_RELATIVE" ]] || die "validação de caminho de currículo ausente"
[[ -s "$SHARED_SDR_SCHEDULING_RELATIVE" && -s "$SHARED_SDR_LIFECYCLE_RELATIVE" && -s "$SHARED_SDR_REMINDERS_RELATIVE" ]] || die "módulos de qualidade SDR ausentes"
[[ -s "$SHARED_TRIAL_TIMEOUT_RELATIVE" ]] || die "política de retorno comercial ausente"
[[ -s "$SHARED_INTERVIEW_NOTIFICATIONS_RELATIVE" ]] || die "contrato durável de notificações de entrevista ausente"
for function_name in "${HARDENED_FUNCTIONS[@]}"; do
  [[ -s "supabase/functions/$function_name/index.ts" ]] ||
    die "função endurecida ausente: $function_name"
done

source_git_sha="$(git rev-parse HEAD)"
[[ "$source_git_sha" =~ ^[a-f0-9]{40}$ ]] ||
  die "não foi possível identificar o commit de origem completo"
for migration_relative in "${MIGRATION_RELATIVES[@]}"; do
  migration_file="$(basename -- "$migration_relative")"
  migration_version="${migration_file%%_*}"
  migration_checksum="$(shasum -a 256 "$migration_relative" | awk '{print $1}')"
  [[ "$migration_version" =~ ^[0-9]{14}$ ]] ||
    die "versão de migration inválida: $migration_file"
  [[ "$migration_checksum" =~ ^[a-f0-9]{64}$ ]] ||
    die "checksum de migration inválido: $migration_file"
done

LOCAL_STAGE="$(mktemp -d "${TMPDIR:-/tmp}/wisewolf-release.XXXXXX")"
hardened_functions_manifest="$LOCAL_STAGE/hardened-functions.txt"
printf '%s\n' "${HARDENED_FUNCTIONS[@]}" > "$hardened_functions_manifest"
[[ -s "$hardened_functions_manifest" ]]
release_provenance_manifest="$LOCAL_STAGE/release-provenance.txt"
printf '%s\n' \
  "source_git_sha=$source_git_sha" \
  "release_script_sha256=$(shasum -a 256 deploy/vps/release.sh | awk '{print $1}')" \
  "deno_config_sha256=$(shasum -a 256 deno.json | awk '{print $1}')" \
  "deno_lock_sha256=$(shasum -a 256 deno.lock | awk '{print $1}')" \
  "package_lock_sha256=$(shasum -a 256 package-lock.json | awk '{print $1}')" \
  > "$release_provenance_manifest"
[[ -s "$release_provenance_manifest" ]]
release_inputs_manifest="$LOCAL_STAGE/release-inputs.sha256"

append_release_input_checksum() {
  local source_path=$1 remote_relative=$2
  [[ -f "$source_path" && ! -L "$source_path" ]]
  [[ "$remote_relative" =~ ^[A-Za-z0-9._/-]+$ &&
    "$remote_relative" != *".."* &&
    "$remote_relative" != *"//"* ]]
  printf '%s  %s\n' \
    "$(shasum -a 256 "$source_path" | awk '{print $1}')" \
    "$remote_relative"
}

{
  append_release_input_checksum \
    "$hardened_functions_manifest" \
    "hardened-functions.txt"
  append_release_input_checksum \
    "$release_provenance_manifest" \
    "release-provenance.txt"
  append_release_input_checksum \
    "$NGINX_CONFIG_RELATIVE" \
    "nginx.conf"
  while IFS= read -r release_input; do
    append_release_input_checksum \
      "$release_input" \
      "frontend-dist/${release_input#dist/}"
  done < <(find dist -type f -print | LC_ALL=C sort)
  for release_input_dir in \
    "$FUNCTION_RELATIVE" \
    "$CONVERSATION_FUNCTION_RELATIVE" \
    "$REALTIME_FUNCTION_RELATIVE" \
    "$TTS_FUNCTION_RELATIVE" \
    "$PEDAGOGICAL_FUNCTION_RELATIVE" \
    "$CONTEXT_FUNCTION_RELATIVE" \
    "$HUB_LIBRARY_FUNCTION_RELATIVE" \
    "$HUB_MATERIAL_SYNC_FUNCTION_RELATIVE" \
    "$HUB_CHECKOUT_FUNCTION_RELATIVE" \
    "$HUB_FULFILLMENT_FUNCTION_RELATIVE" \
    "$HUB_AI_FUNCTION_RELATIVE" \
    "$HUB_TUTOR_FUNCTION_RELATIVE" \
    "$ASAAS_WEBHOOK_FUNCTION_RELATIVE"; do
    while IFS= read -r release_input; do
      append_release_input_checksum \
        "$release_input" \
        "functions/${release_input#supabase/functions/}"
    done < <(find "$release_input_dir" -type f -print | LC_ALL=C sort)
  done
  for function_name in "${HARDENED_FUNCTIONS[@]}"; do
    while IFS= read -r release_input; do
      append_release_input_checksum \
        "$release_input" \
        "functions/${release_input#supabase/functions/}"
    done < <(find "supabase/functions/$function_name" -type f -print | LC_ALL=C sort)
  done
  for shared_relative in \
    "$SHARED_AUTH_RELATIVE" \
    "$SHARED_AUTOMATION_AUTH_RELATIVE" \
    "$SHARED_STUDENT_BILLING_LINK_RELATIVE" \
    "$SHARED_INVITE_REGISTRATION_RELATIVE" \
    "$SHARED_OPPORTUNITY_DISPATCH_RELATIVE" \
    "$SHARED_PAYMENT_AUTH_RELATIVE" \
    "$SHARED_ENROLLMENT_PROGRESS_RELATIVE" \
    "$SHARED_ASAAS_CREATION_GUARD_RELATIVE" \
    "$SHARED_ASAAS_CAPABILITY_FENCE_RELATIVE" \
    "$SHARED_ASAAS_CAPABILITY_FENCE_TEST_RELATIVE" \
    "$SHARED_ASAAS_MUTATION_GUARD_RELATIVE" \
    "$SHARED_ASAAS_SUBSCRIPTION_MUTATION_RELATIVE" \
    "$SHARED_ASAAS_SUBSCRIPTION_MUTATION_TEST_RELATIVE" \
    "$SHARED_STUDENT_BILLING_PERIOD_GUARD_RELATIVE" \
    "$SHARED_STUDENT_PROVIDER_LIFECYCLE_RELATIVE" \
    "$SHARED_SAAS_OWNER_ACTIVATION_RELATIVE" \
    "$SHARED_TENANT_COMMUNICATION_RELATIVE" \
    "$SHARED_TENANT_LEGAL_ASSETS_RELATIVE" \
    "$SHARED_ACCOUNT_INVITE_RELATIVE" \
    "$SHARED_COMMERCIAL_POLICY_RELATIVE" \
    "$SHARED_AI_USAGE_RELATIVE" \
    "$SHARED_GLOBAL_MEETING_POLICY_RELATIVE" \
    "$SHARED_HUB_BILLING_SAFETY_RELATIVE" \
    "$SHARED_HUB_PROVIDER_OPERATIONS_RELATIVE" \
    "$SHARED_WOLFIE_PRODUCT_ACCESS_RELATIVE" \
    "$SHARED_PAYMENT_EMAIL_RELATIVE" \
    "$SHARED_AI_GATEWAY_RELATIVE" \
    "$SHARED_WOLFIE_TEXT_AI_RELATIVE" \
    "$SHARED_TUTOR_PERSONA_RELATIVE" \
    "$SHARED_TUTOR_VOICE_RELATIVE" \
    "$SHARED_EXERCISE_VALIDATOR_RELATIVE" \
    "$SHARED_HUB_PAYMENT_PROCESSOR_RELATIVE" \
    "$SHARED_HUB_TOOLS_RELATIVE" \
    "$SHARED_SAFE_FETCH_RELATIVE" \
    "$SHARED_PAYMENT_NOTICE_CORE_RELATIVE" \
    "$SHARED_PAYMENT_NOTICE_RELATIVE" \
    "$SHARED_LEAD_CONTACT_RELATIVE" \
    "$SHARED_PAYROLL_MESSAGE_RELATIVE" \
    "$SHARED_RESCHEDULE_MESSAGES_RELATIVE" \
    "$SHARED_EVOLUTION_SEND_RELATIVE" \
    "$SHARED_FINANCIAL_REPORT_MESSAGE_FENCE_RELATIVE" \
    "$SHARED_TENANT_INTEGRATION_BROKER_RELATIVE" \
    "$SHARED_MANAGEMENT_ACTION_POLICY_RELATIVE" \
    "$SHARED_WHATSAPP_INBOX_RELATIVE" \
    "$SHARED_LESSON_QUALITY_REPLY_RELATIVE" \
    "$SHARED_AUTHORIZED_RESUME_PATH_RELATIVE" \
    "$SHARED_TRIAL_TIMEOUT_RELATIVE" \
    "$SHARED_SDR_SCHEDULING_RELATIVE" \
    "$SHARED_SDR_LIFECYCLE_RELATIVE" \
    "$SHARED_SDR_REMINDERS_RELATIVE" \
    "$SHARED_INTERVIEW_NOTIFICATIONS_RELATIVE"; do
    append_release_input_checksum \
      "$shared_relative" \
      "functions/${shared_relative#supabase/functions/}"
  done
  for migration_relative in "${MIGRATION_RELATIVES[@]}"; do
    append_release_input_checksum \
      "$migration_relative" \
      "migrations/$(basename -- "$migration_relative")"
  done
  for database_test_relative in "${DATABASE_TEST_RELATIVES[@]}"; do
    append_release_input_checksum \
      "$database_test_relative" \
      "tests/$(basename -- "$database_test_relative")"
  done
} > "$release_inputs_manifest"
[[ -s "$release_inputs_manifest" ]]
duplicate_release_input="$(
  awk '{print $2}' "$release_inputs_manifest" |
    LC_ALL=C sort |
    uniq -d |
    head -n 1
)"
[[ -z "$duplicate_release_input" ]] ||
  die "entrada duplicada no manifesto da release: $duplicate_release_input"
assert_release_tree_still_publishable "$PROJECT_DIR" "$RELEASE_HEAD_AT_PREFLIGHT"
artifact_hash="$(
  shasum -a 256 "$release_inputs_manifest" |
    awk '{print substr($1, 1, 12)}'
)"
[[ "$artifact_hash" =~ ^[a-f0-9]{12}$ ]] ||
  die "não foi possível calcular a identidade da release"
release_id="$(date -u +%Y%m%dT%H%M%SZ)-${artifact_hash}"
[[ "$release_id" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{12}$ ]] ||
  die "identificador de release inválido"
echo "Commit de origem: $source_git_sha"
remote_release="$DEPLOY_RELEASES_DIR/$release_id"
validate_remote_path "$remote_release" ||
  die "caminho da release remota inválido"

echo "== Preparação da release $release_id =="
ssh -o BatchMode=yes "$DEPLOY_SSH_HOST" bash -s -- "$remote_release" <<'REMOTE'
set -Eeuo pipefail
release_dir=$1
[[ "$release_dir" == /opt/wisewolf/releases/* ]]
[[ ! -e "$release_dir" && ! -L "$release_dir" ]]
mkdir -p -- \
  "$release_dir/frontend-dist" \
  "$release_dir/functions/wolfie-activity" \
  "$release_dir/functions/wolfie-brain" \
  "$release_dir/functions/wolfie-realtime-session" \
  "$release_dir/functions/wolfie-tts" \
  "$release_dir/functions/lesson-planner" \
  "$release_dir/functions/submit-quiz" \
  "$release_dir/functions/student-context" \
  "$release_dir/functions/hub-library-access" \
  "$release_dir/functions/sync-hub-material" \
  "$release_dir/functions/create-hub-checkout" \
  "$release_dir/functions/process-hub-fulfillment" \
  "$release_dir/functions/pedagogical-content" \
  "$release_dir/functions/wolf-tutor-api" \
  "$release_dir/functions/asaas-webhook" \
  "$release_dir/functions/create-student-account" \
  "$release_dir/functions/create-teacher-account" \
  "$release_dir/functions/create-commercial-account" \
  "$release_dir/functions/desk-assistant" \
  "$release_dir/functions/admin-update-subscription" \
  "$release_dir/functions/create-asaas-subaccount" \
  "$release_dir/functions/send-whatsapp" \
  "$release_dir/functions/whatsapp-wise-wolf" \
  "$release_dir/functions/send-contract-confirmation" \
  "$release_dir/functions/process-outbox" \
  "$release_dir/functions/notify-claim" \
  "$release_dir/functions/whatsapp-lead-notification" \
  "$release_dir/functions/referral-welcome" \
  "$release_dir/functions/_shared" \
  "$release_dir/migrations" \
  "$release_dir/tests"
REMOTE

rsync -a --delete -- dist/ \
  "$DEPLOY_SSH_HOST:$remote_release/frontend-dist/"
rsync -a -- "$NGINX_CONFIG_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/nginx.conf"
rsync -a -- "$hardened_functions_manifest" \
  "$DEPLOY_SSH_HOST:$remote_release/hardened-functions.txt"
rsync -a -- "$release_provenance_manifest" \
  "$DEPLOY_SSH_HOST:$remote_release/release-provenance.txt"
rsync -a -- "$release_inputs_manifest" \
  "$DEPLOY_SSH_HOST:$remote_release/release-inputs.sha256"
if [[ "$DEPLOY_PRESERVE_REMOTE_FUNCTIONS" != "1" ]]; then
rsync -a --delete -- "$FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/wolfie-activity/"
rsync -a --delete -- "$CONVERSATION_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/wolfie-brain/"
rsync -a --delete -- "$REALTIME_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/wolfie-realtime-session/"
rsync -a --delete -- "$TTS_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/wolfie-tts/"
rsync -a --delete -- "$PEDAGOGICAL_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/submit-quiz/"
rsync -a --delete -- "$CONTEXT_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/student-context/"
rsync -a --delete -- "$HUB_LIBRARY_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/hub-library-access/"
rsync -a --delete -- "$HUB_MATERIAL_SYNC_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/sync-hub-material/"
rsync -a --delete -- "$HUB_CHECKOUT_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/create-hub-checkout/"
rsync -a --delete -- "$HUB_FULFILLMENT_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/process-hub-fulfillment/"
rsync -a --delete -- "$HUB_AI_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/pedagogical-content/"
rsync -a --delete -- "$HUB_TUTOR_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/wolf-tutor-api/"
rsync -a --delete -- "$ASAAS_WEBHOOK_FUNCTION_RELATIVE/" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/asaas-webhook/"
rsync -a -- "$SHARED_AUTH_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/request-auth.ts"
rsync -a -- "$SHARED_AUTOMATION_AUTH_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/automation-auth.ts"
rsync -a -- "$SHARED_STUDENT_BILLING_LINK_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/student-billing-link.ts"
rsync -a -- "$SHARED_INVITE_REGISTRATION_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/invite-registration.ts"
rsync -a -- "$SHARED_OPPORTUNITY_DISPATCH_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/opportunity-dispatch.ts"
rsync -a -- "$SHARED_PAYMENT_AUTH_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/payment-auth.ts"
rsync -a -- "$SHARED_ENROLLMENT_PROGRESS_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/enrollment-progress.ts"
rsync -a -- "$SHARED_ASAAS_CREATION_GUARD_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/asaas-creation-guard.ts"
rsync -a -- "$SHARED_ASAAS_CAPABILITY_FENCE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/asaas-capability-fence.ts"
rsync -a -- "$SHARED_ASAAS_CAPABILITY_FENCE_TEST_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/asaas-capability-fence.test.ts"
rsync -a -- "$SHARED_ASAAS_MUTATION_GUARD_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/asaas-mutation-guard.ts"
rsync -a -- "$SHARED_ASAAS_SUBSCRIPTION_MUTATION_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/asaas-subscription-mutation.ts"
rsync -a -- "$SHARED_ASAAS_SUBSCRIPTION_MUTATION_TEST_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/asaas-subscription-mutation.test.ts"
rsync -a -- "$SHARED_STUDENT_BILLING_PERIOD_GUARD_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/student-billing-period-guard.ts"
rsync -a -- "$SHARED_STUDENT_PROVIDER_LIFECYCLE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/student-provider-lifecycle.ts"
rsync -a -- "$SHARED_SAAS_OWNER_ACTIVATION_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/saas-owner-activation.ts"
rsync -a -- "$SHARED_TENANT_COMMUNICATION_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/tenant-communication.ts"
rsync -a -- "$SHARED_TENANT_LEGAL_ASSETS_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/tenant-legal-assets.ts"
rsync -a -- "$SHARED_ACCOUNT_INVITE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/account-invite.ts"
rsync -a -- "$SHARED_COMMERCIAL_POLICY_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/commercial-contact-policy.ts"
rsync -a -- "$SHARED_AI_USAGE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/ai-usage.ts"
rsync -a -- "$SHARED_GLOBAL_MEETING_POLICY_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/wolfie-global-meeting-policy.ts"
rsync -a -- "$SHARED_HUB_BILLING_SAFETY_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/hub-billing-safety.ts"
rsync -a -- "$SHARED_HUB_PROVIDER_OPERATIONS_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/hub-provider-operations.ts"
rsync -a -- "$SHARED_WOLFIE_PRODUCT_ACCESS_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/wolfie-product-access.ts"
rsync -a -- "$SHARED_PAYMENT_EMAIL_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/payment-email.ts"
rsync -a -- "$SHARED_AI_GATEWAY_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/ai-gateway.ts"
rsync -a -- "$SHARED_WOLFIE_TEXT_AI_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/wolfie-text-ai.ts"
rsync -a -- "$SHARED_TUTOR_PERSONA_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/tutor-persona.ts"
rsync -a -- "$SHARED_TUTOR_VOICE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/tutor-voice.ts"
rsync -a -- "$SHARED_EXERCISE_VALIDATOR_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/exercise-validator.ts"
rsync -a -- "$SHARED_HUB_PAYMENT_PROCESSOR_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/hub-payment-processor.ts"
rsync -a -- "$SHARED_HUB_TOOLS_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/hub-tools.ts"
rsync -a -- "$SHARED_SAFE_FETCH_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/safe-fetch.ts"
rsync -a -- "$SHARED_PAYMENT_NOTICE_CORE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/payment-notice-core.ts"
rsync -a -- "$SHARED_PAYMENT_NOTICE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/payment-notice.ts"
rsync -a -- "$SHARED_LEAD_CONTACT_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/lead-contact.ts"
rsync -a -- "$SHARED_PAYROLL_MESSAGE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/payroll-message.ts"
rsync -a -- "$SHARED_RESCHEDULE_MESSAGES_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/reschedule-messages.ts"
rsync -a -- "$SHARED_EVOLUTION_SEND_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/evolution-send.ts"
rsync -a -- "$SHARED_FINANCIAL_REPORT_MESSAGE_FENCE_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/financial-report-message-fence.ts"
rsync -a -- "$SHARED_TENANT_INTEGRATION_BROKER_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/tenant-integration-broker.ts"
rsync -a -- "$SHARED_MANAGEMENT_ACTION_POLICY_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/management-action-policy.ts"
rsync -a -- "$SHARED_WHATSAPP_INBOX_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/whatsapp-inbox.ts"
rsync -a -- "$SHARED_LESSON_QUALITY_REPLY_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/lesson-quality-reply.ts"
rsync -a -- "$SHARED_AUTHORIZED_RESUME_PATH_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/authorized-resume-path.ts"
rsync -a -- "$SHARED_SDR_SCHEDULING_RELATIVE" "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/sdr-scheduling.ts"
rsync -a -- "$SHARED_SDR_LIFECYCLE_RELATIVE" "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/sdr-lifecycle.ts"
rsync -a -- "$SHARED_SDR_REMINDERS_RELATIVE" "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/sdr-teacher-reminders.ts"
rsync -a -- "$SHARED_TRIAL_TIMEOUT_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/trial-timeout.ts"
rsync -a -- "$SHARED_INTERVIEW_NOTIFICATIONS_RELATIVE" \
  "$DEPLOY_SSH_HOST:$remote_release/functions/_shared/interview-notifications.ts"
for function_name in "${HARDENED_FUNCTIONS[@]}"; do
  rsync -a --delete -- "supabase/functions/$function_name/" \
    "$DEPLOY_SSH_HOST:$remote_release/functions/$function_name/"
done
fi
for migration_relative in "${MIGRATION_RELATIVES[@]}"; do
  migration_file="$(basename -- "$migration_relative")"
  rsync -a -- "$migration_relative" \
    "$DEPLOY_SSH_HOST:$remote_release/migrations/$migration_file"
done
for database_test_relative in "${DATABASE_TEST_RELATIVES[@]}"; do
  database_test_file="$(basename -- "$database_test_relative")"
  rsync -a -- "$database_test_relative" \
    "$DEPLOY_SSH_HOST:$remote_release/tests/$database_test_file"
done
assert_release_tree_still_publishable "$PROJECT_DIR" "$RELEASE_HEAD_AT_PREFLIGHT"

wolfie_reconciliation_b64="-"
if [[ "$DEPLOY_RECONCILE_WOLFIE_DRIFT" = "1" ]]; then
  [[ -n "$WOLFIE_RECONCILIATION_MANIFEST" ]] || die "manifesto de reconciliação Wolfie ausente"
  reconciliation_at_preflight="$WOLFIE_RECONCILIATION_MANIFEST"
  inventory_at_preflight="$WOLFIE_RECONCILIATION_INVENTORY_SHA256"
  assert_no_out_of_band_function_changes "$DEPLOY_SSH_HOST" "$DEPLOY_FUNCTIONS_DIR" "$PROJECT_DIR/supabase/functions"
  [[ "$reconciliation_at_preflight" = "$WOLFIE_RECONCILIATION_MANIFEST" &&
    "$inventory_at_preflight" = "$WOLFIE_RECONCILIATION_INVENTORY_SHA256" ]] ||
    die "o manifesto de reconciliação Wolfie mudou após o preflight"
  wolfie_reconciliation_b64="$(printf '%s\n' "$WOLFIE_RECONCILIATION_MANIFEST" | base64 | tr -d '\r\n')"
fi

echo "== Ativação transacional e smoke tests =="
activation_status=0
ssh -o BatchMode=yes "$DEPLOY_SSH_HOST" bash -s -- \
  "$release_id" \
  "$remote_release" \
  "$DEPLOY_APP_DIR" \
  "$DEPLOY_COMPOSE_DIR" \
  "$DEPLOY_RELEASES_DIR" \
  "$DEPLOY_BACKUPS_DIR" \
  "$DEPLOY_FUNCTIONS_DIR" \
  "$DEPLOY_SUPABASE_DIR" \
  "$DEPLOY_PUBLIC_URL" \
  "$DEPLOY_API_URL" \
  "$wolfie_asset_lock_b64" \
  "$wolfie_asset_count" \
  "$DEPLOY_PRESERVE_REMOTE_FUNCTIONS" \
  "$expected_current_release" \
  "$wolfie_reconciliation_b64" \
  "$WOLFIE_RECONCILIATION_INVENTORY_SHA256" <<'REMOTE' || activation_status=$?
set -Eeuo pipefail
umask 077

((BASH_VERSINFO[0] >= 4))

release_id=$1
release_dir=$2
app_dir=$3
compose_dir=$4
releases_dir=$5
backups_dir=$6
functions_dir=$7
supabase_dir=$8
public_url=$9
api_url=${10}
wolfie_asset_lock_b64=${11}
wolfie_asset_count=${12}
preserve_remote_functions=${13}
expected_current_release=${14}
wolfie_reconciliation_b64=${15}
wolfie_reconciliation_inventory_sha256=${16}

validate_remote_path() {
  local remote_path=$1
  [[ "$remote_path" =~ ^/opt/wisewolf/[A-Za-z0-9._/-]+$ &&
    "$remote_path" != *".."* &&
    "$remote_path" != *"//"* ]]
}

validate_https_url() {
  local https_url=$1
  local https_url_tail
  [[ "$https_url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._/-]*)?$ ]] ||
    return 1
  https_url_tail=${https_url#https://}
  [[ "$https_url_tail" != *".."* && "$https_url_tail" != *"//"* ]]
}

for remote_path in \
  "$release_dir" "$app_dir" "$compose_dir" "$releases_dir" \
  "$backups_dir" "$functions_dir" "$supabase_dir"; do
  validate_remote_path "$remote_path"
done
validate_https_url "$public_url"
validate_https_url "$api_url"
[[ "$release_id" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]
[[ "$wolfie_asset_lock_b64" =~ ^[A-Za-z0-9+/=]+$ ]]
[[ "$wolfie_asset_count" =~ ^[1-9][0-9]*$ ]]
[[ "$preserve_remote_functions" = "0" || "$preserve_remote_functions" = "1" ]]
[[ "$expected_current_release" = "none" ||
  "$expected_current_release" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]

exec 9>"$releases_dir/.deploy.lock"
flock -n 9 || {
  echo "ERRO: já existe outro deploy em andamento." >&2
  exit 1
}
exec 8>"$compose_dir/.hub-activation.lock"
flock -n 8 || {
  echo "ERRO: a configuração pública do Hub está sendo ativada; rode o deploy novamente depois da conclusão." >&2
  exit 1
}

current_marker="$releases_dir/current"
if [[ "$expected_current_release" = "none" ]]; then
  if [[ -e "$current_marker" || -L "$current_marker" ]]; then
    echo "ERRO: a release-base mudou durante a preparação; rode o deploy novamente sobre o estado atual." >&2
    exit 1
  fi
else
  [[ -f "$current_marker" && ! -L "$current_marker" ]]
  IFS= read -r current_release_under_lock < "$current_marker"
  if [[ "$current_release_under_lock" != "$expected_current_release" ]]; then
    echo "ERRO: a release-base mudou durante a preparação ($expected_current_release -> $current_release_under_lock); rode o deploy novamente." >&2
    exit 1
  fi
fi

if [[ -d "$backups_dir" ]]; then
  shopt -s nullglob
  unresolved_activation_states=("$backups_dir"/release-*/ACTIVATION_STATE)
  unresolved_post_commit_failures=("$backups_dir"/release-*/POST_COMMIT_FAILURE)
  shopt -u nullglob
  for unresolved_activation_state in "${unresolved_activation_states[@]}"; do
    [[ -f "$unresolved_activation_state" && ! -L "$unresolved_activation_state" ]]
    unresolved_release_dir="$(basename -- "$(dirname -- "$unresolved_activation_state")")"
    unresolved_release_id="${unresolved_release_dir#release-}"
    [[ "$unresolved_release_id" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]
    IFS= read -r activation_state < "$unresolved_activation_state"
    activation_phase="${activation_state%%:*}"
    activation_state_release_id="${activation_state#*:}"
    [[ "$activation_state_release_id" = "$unresolved_release_id" ]]
    case "$activation_phase" in
      active | rolled_back) ;;
      *)
        echo "ERRO: existe ativação anterior não reconciliada em $unresolved_activation_state." >&2
        exit 1
        ;;
    esac
  done
  if ((${#unresolved_post_commit_failures[@]} > 0)); then
    echo "ERRO: existe falha pós-commit anterior não reconciliada em ${unresolved_post_commit_failures[0]}." >&2
    exit 1
  fi
fi

backup_dir="$backups_dir/release-$release_id"
marker_dir="$releases_dir/.migration-checksums"
current_marker="$releases_dir/current"
current_marker_backup="$backup_dir/current.previous"
current_marker_tmp="$releases_dir/.current-$release_id.tmp"
current_marker_rollback_tmp="$releases_dir/.current-$release_id.rollback.tmp"
activation_state_file="$backup_dir/ACTIVATION_STATE"
activation_state_tmp="$backup_dir/.ACTIVATION_STATE.tmp"
nginx_path="$compose_dir/nginx.conf"
nginx_next="$compose_dir/.nginx-$release_id.tmp"
current_marker_existed=0
current_marker_swapped=0
frontend_swapped=0
nginx_swapped=0
function_swapped=0
conversation_function_swapped=0
realtime_function_swapped=0
tts_function_swapped=0
pedagogical_function_swapped=0
context_function_swapped=0
hub_library_function_swapped=0
hub_material_sync_function_swapped=0
hub_checkout_function_swapped=0
hub_fulfillment_function_swapped=0
hub_ai_function_swapped=0
hub_tutor_function_swapped=0
asaas_webhook_function_swapped=0
shared_swapped=0
security_shared_swapped=()
account_invite_shared_swapped=0
commercial_policy_shared_swapped=0
ai_usage_shared_swapped=0
global_meeting_policy_shared_swapped=0
hub_billing_safety_shared_swapped=0
wolfie_product_access_shared_swapped=0
payment_email_shared_swapped=0
ai_gateway_shared_swapped=0
wolfie_text_ai_shared_swapped=0
tutor_persona_shared_swapped=0
tutor_voice_shared_swapped=0
exercise_validator_shared_swapped=0
hub_payment_processor_shared_swapped=0
hub_tools_shared_swapped=0
safe_fetch_shared_swapped=0
payment_notice_core_shared_swapped=0
payment_notice_shared_swapped=0
lead_contact_shared_swapped=0
payroll_message_shared_swapped=0
reschedule_messages_shared_swapped=0
evolution_send_shared_swapped=0
hardened_functions_swapped=()
rollback_owner_subshell=$BASH_SUBSHELL
rollback_started=0
database_committed=0
database_commit_unknown=0
database_release_manifest_checksum=""
HARDENED_FUNCTIONS=()
declare -A hardened_function_names=()
[[ -f "$release_dir/hardened-functions.txt" &&
  ! -L "$release_dir/hardened-functions.txt" ]]
[[ -f "$release_dir/release-provenance.txt" &&
  ! -L "$release_dir/release-provenance.txt" ]]
grep -Eq '^source_git_sha=[a-f0-9]{40}$' \
  "$release_dir/release-provenance.txt"
while IFS= read -r function_name; do
  [[ "$function_name" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]]
  [[ -z "${hardened_function_names[$function_name]+x}" ]]
  hardened_function_names[$function_name]=1
  HARDENED_FUNCTIONS+=("$function_name")
done < "$release_dir/hardened-functions.txt"
[[ ${#HARDENED_FUNCTIONS[@]} -ge 1 ]]

[[ -d "$release_dir" && ! -L "$release_dir" ]]
release_symlink="$(find "$release_dir" -type l -print -quit)"
[[ -z "$release_symlink" ]]
[[ -d "$release_dir/frontend-dist" && ! -L "$release_dir/frontend-dist" ]]
[[ -f "$release_dir/nginx.conf" && ! -L "$release_dir/nginx.conf" ]]
[[ -f "$nginx_path" && ! -L "$nginx_path" ]]
[[ -f "$release_dir/release-inputs.sha256" &&
  ! -L "$release_dir/release-inputs.sha256" ]]
(
  cd "$release_dir" &&
    sha256sum --check --strict --quiet release-inputs.sha256
)
if [[ "$wolfie_reconciliation_b64" != "-" ]]; then
  [[ "$wolfie_reconciliation_b64" =~ ^[A-Za-z0-9+/=]+$ ]]
  [[ "$wolfie_reconciliation_inventory_sha256" =~ ^[0-9a-f]{64}$ ]]
  active_inventory="$(
    for function_dir in "$functions_dir"/*/; do
      function_name="$(basename "$function_dir")"
      [[ "$function_name" = _* ]] && continue
      [[ -f "$function_dir/index.ts" ]] || continue
      printf '%s %s\n' \
        "$(find "$function_dir" -type f -print0 | sort -z | xargs -0 md5sum | md5sum | awk '{print $1}')" \
        "$function_name"
    done | sha256sum
  )"
  if [[ "${active_inventory%% *}" != "$wolfie_reconciliation_inventory_sha256" ]]; then
    echo "ERRO: o inventário das funções ativas mudou depois do preflight." >&2
    exit 1
  fi
  expected_functions_manifest="$(printf '%s' "$wolfie_reconciliation_b64" | base64 -d)"
  for reviewed_root in "$functions_dir" "$release_dir/functions"; do
    (
      cd "$reviewed_root" || exit 1
      [[ -d _shared && ! -L _shared ]] || exit 1
      for reviewed_dir in wolfie-activity wolfie-brain wolfie-lesson-track; do
        [[ -d "$reviewed_dir" && ! -L "$reviewed_dir" ]] || exit 1
        [[ -z "$(find "$reviewed_dir" ! -type f ! -type d -print -quit)" ]] || exit 1
        expected_count="$(awk -v prefix="$reviewed_dir/" 'index($2, prefix) == 1 { total++ } END { print total+0 }' <<<"$expected_functions_manifest")" || exit 1
        actual_count="$(find "$reviewed_dir" -type f -printf 'x' | wc -c)" || exit 1
        [[ "$expected_count" -gt 0 && "$actual_count" -eq "$expected_count" ]] || exit 1
      done
      while read -r _ reviewed_file; do
        [[ -f "$reviewed_file" && ! -L "$reviewed_file" ]] || exit 1
      done <<<"$expected_functions_manifest"
      sha256sum --check --strict --quiet <<<"$expected_functions_manifest"
    ) || {
      echo "ERRO: o pacote ou as funções ativas não correspondem à reconciliação Wolfie." >&2
      exit 1
    }
  done
fi

frontend_id="$(cd "$compose_dir" && docker compose ps -q frontend)"
[[ -n "$frontend_id" ]]
frontend_image="$(docker inspect "$frontend_id" --format '{{.Image}}')"
[[ "$frontend_image" =~ ^sha256:[a-f0-9]{64}$ ]]
docker run --rm --entrypoint nginx \
  -v "$release_dir/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  "$frontend_image" -t >/dev/null
(
  set -Eeuo pipefail
  nginx_qa_dir="$(mktemp -d /tmp/wisewolf-nginx-release-qa.XXXXXX)"
  [[ "$nginx_qa_dir" =~ ^/tmp/wisewolf-nginx-release-qa\.[A-Za-z0-9]+$ ]]
  nginx_qa_container=""
  cleanup_nginx_qa() {
    if [[ "$nginx_qa_container" =~ ^[a-f0-9]{64}$ ]]; then
      docker rm -f "$nginx_qa_container" >/dev/null 2>&1 || true
    fi
    rm -rf -- "$nginx_qa_dir"
  }
  trap cleanup_nginx_qa EXIT

  nginx_qa_container="$(docker run -d --rm \
    -v "$release_dir/frontend-dist:/usr/share/nginx/html:ro" \
    -v "$release_dir/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
    "$frontend_image")"
  [[ "$nginx_qa_container" =~ ^[a-f0-9]{64}$ ]]
  nginx_qa_ip="$(docker inspect "$nginx_qa_container" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}')"
  [[ "$nginx_qa_ip" =~ ^[0-9]+(\.[0-9]+){3}$ ]]

  nginx_qa_ready=0
  for attempt in {1..20}; do
    if curl -fsS --connect-timeout 2 --max-time 5 \
      -H 'Host: system.wisewolflanguage.com.br' \
      "http://$nginx_qa_ip/hub" >/dev/null 2>&1; then
      nginx_qa_ready=1
      break
    fi
    sleep 1
  done
  [[ "$nginx_qa_ready" = "1" ]]

  nginx_qa_request() {
    local host=$1 request_path=$2 output_file=$3
    curl -sS --connect-timeout 2 --max-time 10 \
      -o "$output_file" -w '%{http_code}' \
      -H "Host: $host" "http://$nginx_qa_ip$request_path"
  }

  pwa_refresh_asset="$(find "$release_dir/frontend-dist" -maxdepth 1 -type f -name 'pwa-critical-refresh-*.js' -printf '%f\n')"
  workbox_asset="$(find "$release_dir/frontend-dist" -maxdepth 1 -type f -name 'workbox-*.js' -printf '%f\n')"
  [[ "$pwa_refresh_asset" =~ ^pwa-critical-refresh-[A-Za-z0-9._-]+\.js$ ]]
  [[ "$workbox_asset" =~ ^workbox-[A-Za-z0-9._-]+\.js$ ]]
  [[ "$(nginx_qa_request hub.wisewolflanguage.com.br "/$pwa_refresh_asset" "$nginx_qa_dir/pwa-refresh.js")" = "200" ]]
  [[ "$(nginx_qa_request hub.wisewolflanguage.com.br "/$workbox_asset" "$nginx_qa_dir/workbox.js")" = "200" ]]

  [[ "$(nginx_qa_request system.wisewolflanguage.com.br /hub/professores "$nginx_qa_dir/system-professores.html")" = "200" ]]
  grep -Fq '<link rel="canonical" href="https://wisewolflanguage.com.br/para-professores">' \
    "$nginx_qa_dir/system-professores.html"
  [[ "$(nginx_qa_request hub.wisewolflanguage.com.br /professores "$nginx_qa_dir/hub-professores.html")" = "200" ]]
  grep -Fq '<link rel="canonical" href="https://wisewolflanguage.com.br/para-professores">' \
    "$nginx_qa_dir/hub-professores.html"
  [[ "$(nginx_qa_request system.wisewolflanguage.com.br /hub/termos "$nginx_qa_dir/system-termos.html")" = "200" ]]
  grep -Fq '<link rel="canonical" href="https://hub.wisewolflanguage.com.br/termos">' \
    "$nginx_qa_dir/system-termos.html"
  grep -Fq "fbq('init'" "$nginx_qa_dir/system-termos.html"
  [[ "$(nginx_qa_request hub.wisewolflanguage.com.br /termos "$nginx_qa_dir/hub-termos.html")" = "200" ]]
  grep -Fq '<link rel="canonical" href="https://hub.wisewolflanguage.com.br/termos">' \
    "$nginx_qa_dir/hub-termos.html"
  ! grep -E -i -q '(^|[^A-Za-z])fbq([^A-Za-z]|$)|Meta Pixel|facebook\.com/tr' \
    "$nginx_qa_dir/hub-termos.html"
  [[ "$(nginx_qa_request system.wisewolflanguage.com.br /seja-professor "$nginx_qa_dir/seja-professor.html")" = "200" ]]
  grep -Fq '<title>Professor Negócio | Gestão para Professores de Inglês</title>' \
    "$nginx_qa_dir/seja-professor.html"
  [[ "$(nginx_qa_request system.wisewolflanguage.com.br /new-saas "$nginx_qa_dir/new-saas.html")" = "200" ]]
  grep -Fq '<title>Diagnóstico para Escolas de Inglês | Wise Wolf School OS</title>' \
    "$nginx_qa_dir/new-saas.html"
  [[ "$(nginx_qa_request system.wisewolflanguage.com.br /hub/rota-inexistente-seo "$nginx_qa_dir/system-404.html")" = "404" ]]
  grep -Fq '<meta name="robots" content="noindex, nofollow">' "$nginx_qa_dir/system-404.html"
  [[ "$(nginx_qa_request hub.wisewolflanguage.com.br /rota-inexistente-seo "$nginx_qa_dir/hub-404.html")" = "404" ]]
  grep -Fq '<meta name="robots" content="noindex, nofollow">' "$nginx_qa_dir/hub-404.html"
  [[ "$(nginx_qa_request system.wisewolflanguage.com.br /__hub_host/professores/index.html "$nginx_qa_dir/internal.html")" = "404" ]]
  # Os dois hosts precisam entregar sitemap e robots: no host dedicado o
  # catch-all devolve 404, então a rota própria é a única coisa que os serve.
  [[ "$(nginx_qa_request system.wisewolflanguage.com.br /sitemap.xml "$nginx_qa_dir/system-sitemap.xml")" = "200" ]]
  grep -Fq '<loc>https://system.wisewolflanguage.com.br/new-saas</loc>' \
    "$nginx_qa_dir/system-sitemap.xml"
  [[ "$(nginx_qa_request system.wisewolflanguage.com.br /robots.txt "$nginx_qa_dir/system-robots.txt")" = "200" ]]
  grep -Fq 'Sitemap: https://system.wisewolflanguage.com.br/sitemap.xml' \
    "$nginx_qa_dir/system-robots.txt"
  [[ "$(nginx_qa_request hub.wisewolflanguage.com.br /sitemap.xml "$nginx_qa_dir/hub-sitemap.xml")" = "200" ]]
  grep -Fq '<loc>https://hub.wisewolflanguage.com.br/termos</loc>' \
    "$nginx_qa_dir/hub-sitemap.xml"
  grep -Fq '<loc>https://hub.wisewolflanguage.com.br/privacidade</loc>' \
    "$nginx_qa_dir/hub-sitemap.xml"
  [[ "$(nginx_qa_request hub.wisewolflanguage.com.br /robots.txt "$nginx_qa_dir/hub-robots.txt")" = "200" ]]
  grep -Fq 'Sitemap: https://hub.wisewolflanguage.com.br/sitemap.xml' \
    "$nginx_qa_dir/hub-robots.txt"
)
if [[ "$preserve_remote_functions" != "1" ]]; then
[[ -s "$release_dir/functions/wolfie-activity/index.ts" ]]
[[ -s "$release_dir/functions/wolfie-brain/index.ts" ]]
[[ -s "$release_dir/functions/wolfie-realtime-session/index.ts" ]]
[[ -s "$release_dir/functions/wolfie-tts/index.ts" ]]
[[ -s "$release_dir/functions/submit-quiz/index.ts" ]]
[[ -s "$release_dir/functions/student-context/index.ts" ]]
[[ -s "$release_dir/functions/hub-library-access/index.ts" ]]
[[ -s "$release_dir/functions/sync-hub-material/index.ts" ]]
[[ -s "$release_dir/functions/create-hub-checkout/index.ts" ]]
[[ -s "$release_dir/functions/process-hub-fulfillment/index.ts" ]]
[[ -s "$release_dir/functions/pedagogical-content/index.ts" ]]
[[ -s "$release_dir/functions/wolf-tutor-api/index.ts" ]]
[[ -s "$release_dir/functions/asaas-webhook/index.ts" ]]
[[ -s "$release_dir/functions/_shared/request-auth.ts" ]]
[[ -s "$release_dir/functions/_shared/automation-auth.ts" ]]
[[ -s "$release_dir/functions/_shared/invite-registration.ts" ]]
[[ -s "$release_dir/functions/_shared/opportunity-dispatch.ts" ]]
[[ -s "$release_dir/functions/_shared/payment-auth.ts" ]]
[[ -s "$release_dir/functions/_shared/enrollment-progress.ts" ]]
[[ -s "$release_dir/functions/_shared/asaas-creation-guard.ts" ]]
[[ -s "$release_dir/functions/_shared/asaas-capability-fence.ts" ]]
[[ -s "$release_dir/functions/_shared/asaas-capability-fence.test.ts" ]]
[[ -s "$release_dir/functions/_shared/asaas-mutation-guard.ts" ]]
[[ -s "$release_dir/functions/_shared/asaas-subscription-mutation.ts" ]]
[[ -s "$release_dir/functions/_shared/asaas-subscription-mutation.test.ts" ]]
[[ -s "$release_dir/functions/_shared/student-billing-period-guard.ts" ]]
[[ -s "$release_dir/functions/_shared/student-provider-lifecycle.ts" ]]
[[ -s "$release_dir/functions/_shared/saas-owner-activation.ts" ]]
[[ -s "$release_dir/functions/_shared/tenant-communication.ts" ]]
[[ -s "$release_dir/functions/_shared/tenant-legal-assets.ts" ]]
[[ -s "$release_dir/functions/_shared/account-invite.ts" ]]
[[ -s "$release_dir/functions/_shared/commercial-contact-policy.ts" ]]
[[ -s "$release_dir/functions/_shared/ai-usage.ts" ]]
[[ -s "$release_dir/functions/_shared/wolfie-global-meeting-policy.ts" ]]
[[ -s "$release_dir/functions/_shared/hub-billing-safety.ts" ]]
[[ -s "$release_dir/functions/_shared/hub-provider-operations.ts" ]]
[[ -s "$release_dir/functions/_shared/wolfie-product-access.ts" ]]
[[ -s "$release_dir/functions/_shared/payment-email.ts" ]]
[[ -s "$release_dir/functions/_shared/ai-gateway.ts" ]]
[[ -s "$release_dir/functions/_shared/wolfie-text-ai.ts" ]]
[[ -s "$release_dir/functions/_shared/tutor-persona.ts" ]]
[[ -s "$release_dir/functions/_shared/tutor-voice.ts" ]]
[[ -s "$release_dir/functions/_shared/exercise-validator.ts" ]]
[[ -s "$release_dir/functions/_shared/hub-payment-processor.ts" ]]
[[ -s "$release_dir/functions/_shared/hub-tools.ts" ]]
[[ -s "$release_dir/functions/_shared/safe-fetch.ts" ]]
[[ -s "$release_dir/functions/_shared/payment-notice-core.ts" ]]
[[ -s "$release_dir/functions/_shared/payment-notice.ts" ]]
[[ -s "$release_dir/functions/_shared/lead-contact.ts" ]]
[[ -s "$release_dir/functions/_shared/payroll-message.ts" ]]
[[ -s "$release_dir/functions/_shared/reschedule-messages.ts" ]]
[[ -s "$release_dir/functions/_shared/evolution-send.ts" ]]
[[ -s "$release_dir/functions/_shared/financial-report-message-fence.ts" ]]
[[ -s "$release_dir/functions/_shared/tenant-integration-broker.ts" ]]
[[ -s "$release_dir/functions/_shared/management-action-policy.ts" ]]
[[ -s "$release_dir/functions/_shared/whatsapp-inbox.ts" ]]
[[ -s "$release_dir/functions/_shared/lesson-quality-reply.ts" ]]
[[ -s "$release_dir/functions/_shared/authorized-resume-path.ts" ]]
[[ -s "$release_dir/functions/_shared/trial-timeout.ts" ]]
[[ -s "$release_dir/functions/_shared/sdr-scheduling.ts" && -s "$release_dir/functions/_shared/sdr-lifecycle.ts" && -s "$release_dir/functions/_shared/sdr-teacher-reminders.ts" ]]
[[ -s "$release_dir/functions/_shared/interview-notifications.ts" ]]
[[ -s "$release_dir/functions/_shared/student-billing-link.ts" ]]
for function_name in "${HARDENED_FUNCTIONS[@]}"; do
  [[ -s "$release_dir/functions/$function_name/index.ts" ]]
done
fi

write_activation_state() {
  local activation_phase=$1
  case "$activation_phase" in
    prepared | code_staged | database_transaction_started | database_commit_unknown | database_committed | post_commit_failed | rollback_failed | active | rolled_back) ;;
    *) return 1 ;;
  esac
  [[ -d "$backup_dir" && ! -L "$backup_dir" ]]
  rm -f -- "$activation_state_tmp"
  printf '%s:%s\n' "$activation_phase" "$release_id" > "$activation_state_tmp"
  mv -f -- "$activation_state_tmp" "$activation_state_file"
}

restore_previous_release() {
  local exit_code=$?
  if [[ "$BASH_SUBSHELL" != "$rollback_owner_subshell" ]]; then
    trap - ERR
    exit "$exit_code"
  fi
  if [[ "$rollback_started" = "1" ]]; then
    trap - ERR
    exit "$exit_code"
  fi
  rollback_started=1
  trap - ERR
  set +Ee
  if [[ "$database_committed" = "1" || "$database_commit_unknown" = "1" ]]; then
    if [[ "$database_committed" = "1" ]]; then
      echo "ERRO: validação pós-commit falhou; mantendo banco, frontend e funções da mesma release." >&2
      write_activation_state post_commit_failed || true
      printf '%s\n' "post_commit_validation_failed:$release_id" \
        > "$backup_dir/POST_COMMIT_FAILURE"
    else
      echo "ERRO CRÍTICO: resultado do commit não pôde ser confirmado; mantendo o código novo para evitar incompatibilidade com um banco possivelmente atualizado." >&2
      write_activation_state database_commit_unknown || true
      printf '%s\n' "database_commit_unknown:$release_id:$database_release_manifest_checksum" \
        > "$backup_dir/DATABASE_COMMIT_UNKNOWN"
    fi
    rm -f -- "$current_marker_tmp" "$current_marker_rollback_tmp"
    printf '%s\n' "$release_id" > "$current_marker_tmp" &&
      mv -f -- "$current_marker_tmp" "$current_marker"
    if [[ "$preserve_remote_functions" != "1" ]]; then
      (
        cd "$supabase_dir" &&
          docker compose restart functions
      ) >/dev/null 2>&1 || true
    fi
    (
      cd "$compose_dir" &&
        docker compose up -d --force-recreate frontend
    ) >/dev/null 2>&1 || true
    exit "$exit_code"
  fi

  echo "ERRO: release falhou antes do commit; restaurando frontend e funções anteriores." >&2
  rollback_operation_failed=0
  trap 'rollback_operation_failed=1' ERR

  if [[ "$current_marker_swapped" = "1" ]]; then
    if [[ "$current_marker_existed" = "1" && -f "$current_marker_backup" ]]; then
      cp -a -- "$current_marker_backup" "$current_marker_rollback_tmp"
      mv -f -- "$current_marker_rollback_tmp" "$current_marker"
    else
      rm -f -- "$current_marker"
    fi
  fi
  rm -f -- "$current_marker_tmp" "$current_marker_rollback_tmp"

  rm -f -- "$nginx_next"
  if [[ "$nginx_swapped" = "1" && -f "$backup_dir/nginx.conf" ]]; then
    cp -a -- "$backup_dir/nginx.conf" "$nginx_next"
    mv -f -- "$nginx_next" "$nginx_path"
  fi

  if [[ "$frontend_swapped" = "1" ]]; then
    if [[ -d "$app_dir/dist" ]]; then
      mv -- "$app_dir/dist" "$backup_dir/failed-frontend-dist"
    fi
    if [[ -d "$backup_dir/frontend-dist" ]]; then
      mv -- "$backup_dir/frontend-dist" "$app_dir/dist"
    fi
  fi
  if [[ "$function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/wolfie-activity" ]]; then
      mv -- "$functions_dir/wolfie-activity" \
        "$backup_dir/failed-wolfie-activity"
    fi
    if [[ -d "$backup_dir/wolfie-activity" ]]; then
      mv -- "$backup_dir/wolfie-activity" "$functions_dir/wolfie-activity"
    fi
  fi
  if [[ "$conversation_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/wolfie-brain" ]]; then
      mv -- "$functions_dir/wolfie-brain" \
        "$backup_dir/failed-wolfie-brain"
    fi
    if [[ -d "$backup_dir/wolfie-brain" ]]; then
      mv -- "$backup_dir/wolfie-brain" "$functions_dir/wolfie-brain"
    fi
  fi
  if [[ "$realtime_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/wolfie-realtime-session" ]]; then
      mv -- "$functions_dir/wolfie-realtime-session" \
        "$backup_dir/failed-wolfie-realtime-session"
    fi
    if [[ -d "$backup_dir/wolfie-realtime-session" ]]; then
      mv -- "$backup_dir/wolfie-realtime-session" \
        "$functions_dir/wolfie-realtime-session"
    fi
  fi
  if [[ "$tts_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/wolfie-tts" ]]; then
      mv -- "$functions_dir/wolfie-tts" \
        "$backup_dir/failed-wolfie-tts"
    fi
    if [[ -d "$backup_dir/wolfie-tts" ]]; then
      mv -- "$backup_dir/wolfie-tts" "$functions_dir/wolfie-tts"
    fi
  fi
  if [[ "$pedagogical_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/submit-quiz" ]]; then
      mv -- "$functions_dir/submit-quiz" \
        "$backup_dir/failed-submit-quiz"
    fi
    if [[ -d "$backup_dir/submit-quiz" ]]; then
      mv -- "$backup_dir/submit-quiz" "$functions_dir/submit-quiz"
    fi
  fi
  if [[ "$context_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/student-context" ]]; then
      mv -- "$functions_dir/student-context" \
        "$backup_dir/failed-student-context"
    fi
    if [[ -d "$backup_dir/student-context" ]]; then
      mv -- "$backup_dir/student-context" "$functions_dir/student-context"
    fi
  fi
  if [[ "$hub_library_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/hub-library-access" ]]; then
      mv -- "$functions_dir/hub-library-access" "$backup_dir/failed-hub-library-access"
    fi
    if [[ -d "$backup_dir/hub-library-access" ]]; then
      mv -- "$backup_dir/hub-library-access" "$functions_dir/hub-library-access"
    fi
  fi
  if [[ "$hub_material_sync_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/sync-hub-material" ]]; then
      mv -- "$functions_dir/sync-hub-material" "$backup_dir/failed-sync-hub-material"
    fi
    if [[ -d "$backup_dir/sync-hub-material" ]]; then
      mv -- "$backup_dir/sync-hub-material" "$functions_dir/sync-hub-material"
    fi
  fi
  if [[ "$hub_checkout_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/create-hub-checkout" ]]; then
      mv -- "$functions_dir/create-hub-checkout" "$backup_dir/failed-create-hub-checkout"
    fi
    if [[ -d "$backup_dir/create-hub-checkout" ]]; then
      mv -- "$backup_dir/create-hub-checkout" "$functions_dir/create-hub-checkout"
    fi
  fi
  if [[ "$hub_fulfillment_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/process-hub-fulfillment" ]]; then
      mv -- "$functions_dir/process-hub-fulfillment" \
        "$backup_dir/failed-process-hub-fulfillment"
    fi
    if [[ -d "$backup_dir/process-hub-fulfillment" ]]; then
      mv -- "$backup_dir/process-hub-fulfillment" \
        "$functions_dir/process-hub-fulfillment"
    fi
  fi
  if [[ "$hub_ai_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/pedagogical-content" ]]; then
      mv -- "$functions_dir/pedagogical-content" "$backup_dir/failed-pedagogical-content"
    fi
    if [[ -d "$backup_dir/pedagogical-content" ]]; then
      mv -- "$backup_dir/pedagogical-content" "$functions_dir/pedagogical-content"
    fi
  fi
  if [[ "$hub_tutor_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/wolf-tutor-api" ]]; then
      mv -- "$functions_dir/wolf-tutor-api" "$backup_dir/failed-wolf-tutor-api"
    fi
    if [[ -d "$backup_dir/wolf-tutor-api" ]]; then
      mv -- "$backup_dir/wolf-tutor-api" "$functions_dir/wolf-tutor-api"
    fi
  fi
  if [[ "$asaas_webhook_function_swapped" = "1" ]]; then
    if [[ -d "$functions_dir/asaas-webhook" ]]; then
      mv -- "$functions_dir/asaas-webhook" "$backup_dir/failed-asaas-webhook"
    fi
    if [[ -d "$backup_dir/asaas-webhook" ]]; then
      mv -- "$backup_dir/asaas-webhook" "$functions_dir/asaas-webhook"
    fi
  fi
  if [[ "$shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/request-auth.ts" ]]; then
      cp -a -- "$backup_dir/request-auth.ts" \
        "$functions_dir/_shared/request-auth.ts"
    else
      rm -f -- "$functions_dir/_shared/request-auth.ts"
    fi
  fi
  if ((${#security_shared_swapped[@]} > 0)); then
    for shared_name in "${security_shared_swapped[@]}"; do
      if [[ -f "$backup_dir/$shared_name" ]]; then
        cp -a -- "$backup_dir/$shared_name" \
          "$functions_dir/_shared/$shared_name"
      else
        rm -f -- "$functions_dir/_shared/$shared_name"
      fi
    done
  fi
  if [[ "$account_invite_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/account-invite.ts" ]]; then
      cp -a -- "$backup_dir/account-invite.ts" \
        "$functions_dir/_shared/account-invite.ts"
    else
      rm -f -- "$functions_dir/_shared/account-invite.ts"
    fi
  fi
  if [[ "$commercial_policy_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/commercial-contact-policy.ts" ]]; then
      cp -a -- "$backup_dir/commercial-contact-policy.ts" \
        "$functions_dir/_shared/commercial-contact-policy.ts"
    else
      rm -f -- "$functions_dir/_shared/commercial-contact-policy.ts"
    fi
  fi
  if [[ "$ai_usage_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/ai-usage.ts" ]]; then
      cp -a -- "$backup_dir/ai-usage.ts" \
        "$functions_dir/_shared/ai-usage.ts"
    else
      rm -f -- "$functions_dir/_shared/ai-usage.ts"
    fi
  fi
  if [[ "$global_meeting_policy_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/wolfie-global-meeting-policy.ts" ]]; then
      cp -a -- "$backup_dir/wolfie-global-meeting-policy.ts" \
        "$functions_dir/_shared/wolfie-global-meeting-policy.ts"
    else
      rm -f -- "$functions_dir/_shared/wolfie-global-meeting-policy.ts"
    fi
  fi
  if [[ "$hub_billing_safety_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/hub-billing-safety.ts" ]]; then
      cp -a -- "$backup_dir/hub-billing-safety.ts" \
        "$functions_dir/_shared/hub-billing-safety.ts"
    else
      rm -f -- "$functions_dir/_shared/hub-billing-safety.ts"
    fi
  fi
  if [[ "$wolfie_product_access_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/wolfie-product-access.ts" ]]; then
      cp -a -- "$backup_dir/wolfie-product-access.ts" \
        "$functions_dir/_shared/wolfie-product-access.ts"
    else
      rm -f -- "$functions_dir/_shared/wolfie-product-access.ts"
    fi
  fi
  if [[ "$payment_email_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/payment-email.ts" ]]; then
      cp -a -- "$backup_dir/payment-email.ts" \
        "$functions_dir/_shared/payment-email.ts"
    else
      rm -f -- "$functions_dir/_shared/payment-email.ts"
    fi
  fi
  if [[ "$ai_gateway_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/ai-gateway.ts" ]]; then
      cp -a -- "$backup_dir/ai-gateway.ts" \
        "$functions_dir/_shared/ai-gateway.ts"
    else
      rm -f -- "$functions_dir/_shared/ai-gateway.ts"
    fi
  fi
  if [[ "$wolfie_text_ai_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/wolfie-text-ai.ts" ]]; then
      cp -a -- "$backup_dir/wolfie-text-ai.ts" \
        "$functions_dir/_shared/wolfie-text-ai.ts"
    else
      rm -f -- "$functions_dir/_shared/wolfie-text-ai.ts"
    fi
  fi
  if [[ "$tutor_persona_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/tutor-persona.ts" ]]; then
      cp -a -- "$backup_dir/tutor-persona.ts" \
        "$functions_dir/_shared/tutor-persona.ts"
    else
      rm -f -- "$functions_dir/_shared/tutor-persona.ts"
    fi
  fi
  if [[ "$tutor_voice_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/tutor-voice.ts" ]]; then
      cp -a -- "$backup_dir/tutor-voice.ts" \
        "$functions_dir/_shared/tutor-voice.ts"
    else
      rm -f -- "$functions_dir/_shared/tutor-voice.ts"
    fi
  fi
  if [[ "$exercise_validator_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/exercise-validator.ts" ]]; then
      cp -a -- "$backup_dir/exercise-validator.ts" \
        "$functions_dir/_shared/exercise-validator.ts"
    else
      rm -f -- "$functions_dir/_shared/exercise-validator.ts"
    fi
  fi
  if [[ "$hub_payment_processor_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/hub-payment-processor.ts" ]]; then
      cp -a -- "$backup_dir/hub-payment-processor.ts" \
        "$functions_dir/_shared/hub-payment-processor.ts"
    else
      rm -f -- "$functions_dir/_shared/hub-payment-processor.ts"
    fi
  fi
  if [[ "$hub_tools_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/hub-tools.ts" ]]; then
      cp -a -- "$backup_dir/hub-tools.ts" \
        "$functions_dir/_shared/hub-tools.ts"
    else
      rm -f -- "$functions_dir/_shared/hub-tools.ts"
    fi
  fi
  if [[ "$safe_fetch_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/safe-fetch.ts" ]]; then
      cp -a -- "$backup_dir/safe-fetch.ts" \
        "$functions_dir/_shared/safe-fetch.ts"
    else
      rm -f -- "$functions_dir/_shared/safe-fetch.ts"
    fi
  fi
  if [[ "$payment_notice_core_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/payment-notice-core.ts" ]]; then
      cp -a -- "$backup_dir/payment-notice-core.ts" \
        "$functions_dir/_shared/payment-notice-core.ts"
    else
      rm -f -- "$functions_dir/_shared/payment-notice-core.ts"
    fi
  fi
  if [[ "$payment_notice_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/payment-notice.ts" ]]; then
      cp -a -- "$backup_dir/payment-notice.ts" \
        "$functions_dir/_shared/payment-notice.ts"
    else
      rm -f -- "$functions_dir/_shared/payment-notice.ts"
    fi
  fi
  if [[ "$lead_contact_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/lead-contact.ts" ]]; then
      cp -a -- "$backup_dir/lead-contact.ts" \
        "$functions_dir/_shared/lead-contact.ts"
    else
      rm -f -- "$functions_dir/_shared/lead-contact.ts"
    fi
  fi
  if [[ "$payroll_message_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/payroll-message.ts" ]]; then
      cp -a -- "$backup_dir/payroll-message.ts" \
        "$functions_dir/_shared/payroll-message.ts"
    else
      rm -f -- "$functions_dir/_shared/payroll-message.ts"
    fi
  fi
  if [[ "$reschedule_messages_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/reschedule-messages.ts" ]]; then
      cp -a -- "$backup_dir/reschedule-messages.ts" \
        "$functions_dir/_shared/reschedule-messages.ts"
    else
      rm -f -- "$functions_dir/_shared/reschedule-messages.ts"
    fi
  fi
  if [[ "$evolution_send_shared_swapped" = "1" ]]; then
    if [[ -f "$backup_dir/evolution-send.ts" ]]; then
      cp -a -- "$backup_dir/evolution-send.ts" \
        "$functions_dir/_shared/evolution-send.ts"
    else
      rm -f -- "$functions_dir/_shared/evolution-send.ts"
    fi
  fi
  if ((${#hardened_functions_swapped[@]} > 0)); then
    for function_name in "${hardened_functions_swapped[@]}"; do
      if [[ -d "$functions_dir/$function_name" ]]; then
        mv -- "$functions_dir/$function_name" \
          "$backup_dir/failed-$function_name"
      fi
      if [[ -d "$backup_dir/$function_name" ]]; then
        mv -- "$backup_dir/$function_name" "$functions_dir/$function_name"
      fi
    done
  fi

  (
    cd "$compose_dir" &&
      docker compose up -d --force-recreate frontend
  ) >/dev/null 2>&1 || rollback_operation_failed=1
  if [[ "$preserve_remote_functions" != "1" ]]; then
    (
      cd "$supabase_dir" &&
        docker compose restart functions
    ) >/dev/null 2>&1 || rollback_operation_failed=1
  fi
  trap - ERR
  if [[ "$rollback_operation_failed" = "0" ]]; then
    write_activation_state rolled_back || true
  else
    write_activation_state rollback_failed || true
  fi
  exit "$exit_code"
}
[[ ! -e "$backup_dir" && ! -L "$backup_dir" ]]
mkdir -- "$backup_dir"
mkdir -p -- "$marker_dir"
[[ -d "$backup_dir" && ! -L "$backup_dir" ]]
[[ -d "$marker_dir" && ! -L "$marker_dir" ]]
write_activation_state prepared
trap restore_previous_release ERR
[[ ! -e "$current_marker_backup" && ! -L "$current_marker_backup" ]]
[[ ! -e "$current_marker_tmp" && ! -L "$current_marker_tmp" ]]
[[ ! -e "$current_marker_rollback_tmp" && ! -L "$current_marker_rollback_tmp" ]]
[[ ! -e "$nginx_next" && ! -L "$nginx_next" ]]
[[ ! -L "$current_marker" ]]
cp -a -- "$nginx_path" "$backup_dir/nginx.conf"
if [[ -f "$current_marker" ]]; then
  cp -a -- "$current_marker" "$current_marker_backup"
  current_marker_existed=1
elif [[ -e "$current_marker" ]]; then
  echo "ERRO: marcador de release atual não é um arquivo regular." >&2
  false
fi

sql_envelope_info() {
  local sql_path=$1
  local envelope_kind=$2
  awk -v envelope_kind="$envelope_kind" '
    function normalize_sql(value) {
      value = tolower(value)
      gsub(/[[:space:]]+/, " ", value)
      gsub(/^ +| +$/, "", value)
      return value
    }
    function append_statement(value) {
      if (statement_start_line == 0 && value !~ /^[[:space:]]*$/) {
        statement_start_line = NR
      }
      statement = statement value
    }
    function statement_label(normalized) {
      if (normalized == "begin") return "begin;"
      if (normalized == "commit") return "commit;"
      if (normalized == "rollback") return "rollback;"
      return "other"
    }
    function boundary_line_is(raw_line, expected, normalized) {
      normalized = tolower(raw_line)
      sub(/[[:space:]]*--.*$/, "", normalized)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", normalized)
      return normalized == expected
    }
    function record_statement(end_line, raw_line, normalized, label, allowed_savepoint, forbidden_transaction) {
      normalized = normalize_sql(statement)
      statement = ""
      if (normalized == "") {
        statement_start_line = 0
        return
      }

      statement_count++
      label = statement_label(normalized)
      if (statement_count == 1) {
        first_sql = label
        first_line = statement_start_line
        first_boundary_safe = statement_start_line == end_line && boundary_line_is(raw_line, label)
      }
      last_sql = label
      last_line = end_line
      last_boundary_safe = statement_start_line == end_line && boundary_line_is(raw_line, label)

      if (label == "begin;" || label == "commit;" || label == "rollback;") {
        transaction_control_count++
      } else {
        allowed_savepoint = envelope_kind == "test" && normalized ~ /^(savepoint|release savepoint|rollback to savepoint) [a-z][a-z0-9_]*$/
        forbidden_transaction = 0
        if (normalized ~ /^(begin|commit|rollback|abort)( .*)?$/) forbidden_transaction = 1
        if (normalized ~ /^(savepoint|release savepoint)( .*)?$/) forbidden_transaction = 1
        if (normalized ~ /^start transaction( .*)?$/) forbidden_transaction = 1
        if (normalized ~ /^end (work|transaction)( .*)?$/) forbidden_transaction = 1
        if (normalized ~ /^prepare transaction( .*)?$/) forbidden_transaction = 1
        if (!allowed_savepoint && forbidden_transaction) {
          forbidden_transaction_count++
        }
      }
      statement_start_line = 0
    }
    function record_meta(raw_meta, prefix, normalized, test_set_allowed, meta_allowed) {
      normalized = tolower(raw_meta)
      gsub(/[[:space:]]+/, " ", normalized)
      gsub(/^ +| +$/, "", normalized)
      recorded_meta = normalized
      meta_allowed = prefix ~ /^[[:space:]]*$/ || normalized == "\\gset"
      test_set_allowed = 0
      if (normalized ~ /^\\set [a-z][a-z0-9_]*_failed (true|false)$/) {
        test_set_allowed = 1
      }
      if (normalized ~ /^\\set [a-z][a-z0-9_]*_sqlstate ('\''\''|:sqlstate)$/) {
        test_set_allowed = 1
      }

      if (envelope_kind == "migration") {
        meta_allowed = meta_allowed && normalized == "\\set on_error_stop on"
      } else if (envelope_kind == "test") {
        test_meta_allowed = normalized ~ /^\\set on_error_stop (on|off)$/
        if (test_set_allowed || normalized == "\\if :error" ||
          normalized == "\\endif" || normalized == "\\gset") {
          test_meta_allowed = 1
        }
        meta_allowed = meta_allowed && test_meta_allowed
      } else {
        meta_allowed = 0
      }

      if (!meta_allowed) {
        forbidden_meta_count++
        return
      }
      if (normalized == "\\if :error") {
        conditional_depth++
      } else if (normalized == "\\endif") {
        if (conditional_depth == 0) {
          forbidden_meta_count++
        } else {
          conditional_depth--
        }
      }
    }
    {
      raw_line = $0
      line = $0 "\n"
      position = 1
      while (position <= length(line)) {
        character = substr(line, position, 1)
        next_character = substr(line, position + 1, 1)

        if (block_comment_depth > 0) {
          if (character == "/" && next_character == "*") {
            block_comment_depth++
            position += 2
          } else if (character == "*" && next_character == "/") {
            block_comment_depth--
            position += 2
          } else {
            position++
          }
          continue
        }
        if (dollar_tag != "") {
          if (substr(line, position, length(dollar_tag)) == dollar_tag) {
            position += length(dollar_tag)
            dollar_tag = ""
            append_statement(" ")
          } else {
            position++
          }
          continue
        }
        if (single_quote) {
          if (single_quote_escape && character == "\\") {
            position += 2
          } else if (character == "'\''" && next_character == "'\''") {
            position += 2
          } else if (character == "'\''") {
            single_quote = 0
            single_quote_escape = 0
            append_statement(" ")
            position++
          } else {
            position++
          }
          continue
        }
        if (double_quote) {
          if (character == "\"" && next_character == "\"") {
            position += 2
          } else if (character == "\"") {
            double_quote = 0
            append_statement(" ")
            position++
          } else {
            position++
          }
          continue
        }

        if (character == "-" && next_character == "-") {
          append_statement(" ")
          break
        }
        if (character == "/" && next_character == "*") {
          append_statement(" ")
          block_comment_depth = 1
          position += 2
          continue
        }
        if (character == "'\''") {
          previous_character = position > 1 ? substr(line, position - 1, 1) : ""
          before_previous_character = position > 2 ? substr(line, position - 2, 1) : ""
          single_quote_escape = tolower(previous_character) == "e" && (position <= 2 || before_previous_character !~ /[[:alnum:]_$]/)
          single_quote = 1
          append_statement(" ")
          position++
          continue
        }
        if (character == "\"") {
          double_quote = 1
          append_statement(" ")
          position++
          continue
        }
        if (character == "$") {
          dollar_candidate = substr(line, position)
          previous_character = position > 1 ? substr(line, position - 1, 1) : ""
          if (previous_character !~ /[[:alnum:]_$]/ && match(dollar_candidate, /^\$([[:alpha:]_][[:alnum:]_]*)?\$/)) {
            dollar_tag = substr(dollar_candidate, 1, RLENGTH)
            append_statement(" ")
            position += length(dollar_tag)
            continue
          }
        }
        if (character == "\\") {
          record_meta(substr(line, position), substr(raw_line, 1, position - 1))
          if (recorded_meta == "\\gset") {
            record_statement(NR, raw_line)
          }
          break
        }
        if (character == ";") {
          record_statement(NR, raw_line)
          position++
          continue
        }
        append_statement(tolower(character))
        position++
      }
    }
    END {
      if (normalize_sql(statement) != "") {
        record_statement(NR, raw_line)
      }
      if (block_comment_depth != 0 || dollar_tag != "" ||
        single_quote || double_quote) {
        lexical_error_count++
      }
      if (conditional_depth != 0) {
        forbidden_meta_count++
      }
      printf "%d\t%d\t%s\t%s\t%d\t%d\t%d\t%d\t%d\t%d\n",
        first_line + 0,
        last_line + 0,
        first_sql,
        last_sql,
        transaction_control_count + 0,
        forbidden_transaction_count + 0,
        forbidden_meta_count + 0,
        first_boundary_safe + 0,
        last_boundary_safe + 0,
        lexical_error_count + 0
    }
  ' "$sql_path"
}

emit_sql_payload() {
  local sql_path=$1
  local envelope_kind=$2
  local first_line last_line first_sql last_sql transaction_count forbidden_transaction_count meta_count
  local first_boundary_safe last_boundary_safe lexical_error_count
  IFS=$'\t' read -r \
    first_line last_line first_sql last_sql transaction_count forbidden_transaction_count meta_count \
    first_boundary_safe last_boundary_safe lexical_error_count \
    < <(sql_envelope_info "$sql_path" "$envelope_kind")

  local skip_first_line=0
  local skip_last_line=0
  if [[ "$envelope_kind" = "test" ||
    ("$first_sql" = "begin;" && "$last_sql" = "commit;") ]]; then
    skip_first_line=$first_line
    skip_last_line=$last_line
  fi

  awk -v skip_first_line="$skip_first_line" \
      -v skip_last_line="$skip_last_line" \
      -v envelope_kind="$envelope_kind" '
    NR == skip_first_line || NR == skip_last_line { next }
    {
      normalized = tolower($0)
      sub(/[[:space:]]*--.*$/, "", normalized)
      gsub(/^[[:space:]]+|[[:space:]]+$/, "", normalized)
      if (envelope_kind == "migration" &&
        normalized == "\\set on_error_stop on") {
        next
      }
      print
    }
  ' "$sql_path"
}

prepare_database_release_journal() {
  local expected_manifest_checksum=$1

  docker exec -i supabase-db \
    psql -X -q -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
    -v release_id="$release_id" \
    -v release_manifest_checksum="$expected_manifest_checksum" <<'SQL'
set statement_timeout = '60s';
create schema if not exists private;
revoke all on schema private from public, anon;
create table if not exists private.release_commit_journal (
  release_id text primary key,
  release_manifest_checksum text not null,
  release_state text not null default 'PREPARED',
  prepared_at timestamptz not null default clock_timestamp(),
  committed_at timestamptz,
  constraint release_commit_journal_release_id_format
    check (release_id ~ '^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$'),
  constraint release_commit_journal_manifest_checksum_format
    check (release_manifest_checksum ~ '^[a-f0-9]{64}$'),
  constraint release_commit_journal_state_check
    check (release_state in ('PREPARED', 'IN_TRANSACTION', 'COMMITTED'))
);
alter table private.release_commit_journal
  add column if not exists release_state text not null default 'COMMITTED';
alter table private.release_commit_journal
  add column if not exists prepared_at timestamptz not null
    default clock_timestamp();
update private.release_commit_journal
set release_state = 'COMMITTED'
where release_state is null;
alter table private.release_commit_journal
  alter column release_state set default 'PREPARED';
alter table private.release_commit_journal
  alter column release_state set not null;
alter table private.release_commit_journal
  alter column committed_at drop not null;
do $journal_constraint$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conrelid = 'private.release_commit_journal'::regclass
      and conname = 'release_commit_journal_state_check'
  ) then
    alter table private.release_commit_journal
      add constraint release_commit_journal_state_check
      check (release_state in ('PREPARED', 'IN_TRANSACTION', 'COMMITTED'));
  end if;
end;
$journal_constraint$;
alter table private.release_commit_journal enable row level security;
revoke all on table private.release_commit_journal
  from public, anon, authenticated, service_role;
insert into private.release_commit_journal (
  release_id,
  release_manifest_checksum,
  release_state,
  prepared_at,
  committed_at
) values (
  :'release_id',
  :'release_manifest_checksum',
  'PREPARED',
  clock_timestamp(),
  null
)
on conflict (release_id) do nothing;
select 1 / pg_catalog.count(*)
from private.release_commit_journal
where release_id = :'release_id'
  and release_manifest_checksum = :'release_manifest_checksum'
  and release_state = 'PREPARED';
SQL
}

reconcile_database_release_commit() {
  local expected_manifest_checksum=$1
  local commit_outcome

  if ! commit_outcome="$(
    docker exec -i supabase-db \
      psql -X -qAt -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
      -v release_id="$release_id" \
      -v release_manifest_checksum="$expected_manifest_checksum" <<'SQL'
set statement_timeout = '60s';
\o /dev/null
select pg_advisory_lock(982451653, 1431655765);
\o
select to_regclass('private.release_commit_journal') is not null as journal_exists \gset
\if :journal_exists
select case
  when exists (
    select 1
    from private.release_commit_journal
    where release_id = :'release_id'
      and release_manifest_checksum = :'release_manifest_checksum'
      and release_state = 'COMMITTED'
  ) then 'committed'
  when exists (
    select 1
    from private.release_commit_journal
    where release_id = :'release_id'
      and release_manifest_checksum = :'release_manifest_checksum'
      and release_state = 'PREPARED'
  ) then 'rolled_back'
  when exists (
    select 1
    from private.release_commit_journal
    where release_id = :'release_id'
  ) then 'mismatch'
  else 'unknown'
end;
\else
select 'unknown';
\endif
SQL
  )"; then
    printf 'unknown'
    return 0
  fi

  case "$commit_outcome" in
    committed | rolled_back) printf '%s' "$commit_outcome" ;;
    *) printf 'unknown' ;;
  esac
}

run_database_release() {
shopt -s nullglob
database_tests=("$release_dir"/tests/*.sql)
shopt -u nullglob
expected_database_test_count="$(
  awk '$2 ~ /^tests\/[A-Za-z0-9_]+\.sql$/ {count++} END {print count + 0}' \
    "$release_dir/release-inputs.sha256"
)"
[[ "$expected_database_test_count" =~ ^[1-9][0-9]*$ ]]
[[ ${#database_tests[@]} -eq "$expected_database_test_count" ]]
for database_test in "${database_tests[@]}"; do
  [[ -s "$database_test" ]]
  IFS=$'\t' read -r \
    first_line last_line first_sql last_sql transaction_count forbidden_transaction_count meta_count \
    first_boundary_safe last_boundary_safe lexical_error_count \
    < <(sql_envelope_info "$database_test" test)
  if [[ "$first_sql" != "begin;" || "$last_sql" != "rollback;" ||
    "$transaction_count" != "2" || "$forbidden_transaction_count" != "0" ||
    "$meta_count" != "0" || "$first_boundary_safe" != "1" ||
    "$last_boundary_safe" != "1" || "$lexical_error_count" != "0" ]]; then
    echo "ERRO: teste SQL possui envelope, sintaxe lexical ou diretiva psql incompatível: $database_test" >&2
    return 1
  fi
done

shopt -s nullglob
migration_files=("$release_dir"/migrations/*.sql)
shopt -u nullglob
expected_migration_count="$(
  awk '$2 ~ /^migrations\/[0-9]+_[A-Za-z0-9_]+\.sql$/ {count++} END {print count + 0}' \
    "$release_dir/release-inputs.sha256"
)"
[[ "$expected_migration_count" =~ ^[1-9][0-9]*$ ]]
[[ ${#migration_files[@]} -eq "$expected_migration_count" ]]
unapplied_migrations=()
unapplied_markers=()
unapplied_checksums=()
for migration_path in "${migration_files[@]}"; do
  migration_file="$(basename -- "$migration_path")"
  [[ "$migration_file" =~ ^([0-9]{14})_[A-Za-z0-9_]+\.sql$ ]]
  migration_version="${BASH_REMATCH[1]}"
  IFS=$'\t' read -r \
    first_line last_line first_sql last_sql transaction_count forbidden_transaction_count meta_count \
    first_boundary_safe last_boundary_safe lexical_error_count \
    < <(sql_envelope_info "$migration_path" migration)
  migration_is_wrapped=0
  if [[ "$first_sql" = "begin;" && "$last_sql" = "commit;" &&
    "$transaction_count" = "2" && "$first_boundary_safe" = "1" &&
    "$last_boundary_safe" = "1" ]]; then
    migration_is_wrapped=1
  fi
  if [[ "$meta_count" != "0" || "$forbidden_transaction_count" != "0" ||
    "$lexical_error_count" != "0" ||
    ("$migration_is_wrapped" = "0" && "$transaction_count" != "0") ]]; then
    echo "ERRO: migration possui envelope, sintaxe lexical ou diretiva psql incompatível: $migration_file" >&2
    return 1
  fi
  migration_checksum="$(sha256sum "$migration_path" | awk '{print $1}')"
  [[ "$migration_checksum" =~ ^[a-f0-9]{64}$ ]]
  existing_marker="$(
    find "$marker_dir" -maxdepth 1 -type f \
      -name "${migration_version}-*.sha256" -print -quit
  )"
  expected_marker="$marker_dir/${migration_version}-${migration_checksum}.sha256"
  if [[ -n "$existing_marker" && "$existing_marker" != "$expected_marker" ]]; then
    echo "ERRO: a migration $migration_version já foi aplicada com outro checksum; crie uma nova migration." >&2
    return 1
  fi
  if [[ ! -f "$expected_marker" ]]; then
    unapplied_migrations+=("$migration_path")
    unapplied_markers+=("$expected_marker")
    unapplied_checksums+=("$migration_checksum")
  fi
done

if [[ "${1:-}" = "validate-only" ]]; then
  return 0
fi

if ((${#unapplied_migrations[@]} > 0)); then
  database_release_manifest_checksum="$(
    sha256sum "$release_dir/release-inputs.sha256" | awk '{print $1}'
  )"
  [[ "$database_release_manifest_checksum" =~ ^[a-f0-9]{64}$ ]]

  # Exercise the exact pending migration sequence twice against the same
  # transactional state. The second pass proves reentrancy; the final rollback
  # prevents schema and business-data changes from being published. PostgreSQL
  # sequence allocation may still advance, so this is intentionally described
  # as a rollback preflight rather than as a zero-side-effect operation.
  database_migration_dry_run_sql="$backup_dir/database-migration-double-dry-run.sql.tmp"
  rm -f -- "$database_migration_dry_run_sql"
  {
    printf '\\set ON_ERROR_STOP on\n'
    printf 'begin;\n'
    printf "set local lock_timeout = '30s';\n"
    printf "set local statement_timeout = '15min';\n"
    printf "set local idle_in_transaction_session_timeout = '30min';\n"
    printf 'select pg_advisory_xact_lock(982451653, 1431655765);\n\n'
    for validation_round in 1 2; do
      printf '\\echo migration_double_dry_run_round_%s_begin\n' \
        "$validation_round"
      printf "set local lock_timeout = '30s';\n"
      printf "set local statement_timeout = '15min';\n"
      for migration_path in "${unapplied_migrations[@]}"; do
        emit_sql_payload "$migration_path" migration
        printf '\n'
      done
      printf '\\echo migration_double_dry_run_round_%s_end\n\n' \
        "$validation_round"
    done
    printf 'rollback;\n'
    printf '\\echo migration_double_dry_run_rollback_complete\n'
  } > "$database_migration_dry_run_sql"
  [[ -s "$database_migration_dry_run_sql" ]]

  echo "== Pré-validação das migrations: duas aplicações e rollback =="
  if ! docker exec -i supabase-db \
    psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
    < "$database_migration_dry_run_sql"; then
    rm -f -- "$database_migration_dry_run_sql"
    echo "ERRO: a pré-validação transacional das migrations falhou." >&2
    return 1
  fi
  rm -f -- "$database_migration_dry_run_sql"
  echo "== Pré-validação das migrations concluída com rollback =="

  if ! prepare_database_release_journal \
    "$database_release_manifest_checksum"; then
    prepare_database_release_journal "$database_release_manifest_checksum"
  fi
  database_backup_tmp="$backup_dir/postgres-before-migration.dump.tmp"
  database_backup="$backup_dir/postgres-before-migration.dump"
  echo "== Backup do banco antes das migrations =="
  docker exec supabase-db pg_dump \
    -U supabase_admin \
    -d postgres \
    --format=custom \
    --no-owner \
    --no-privileges \
    > "$database_backup_tmp"
  [[ -s "$database_backup_tmp" ]]
  docker exec -i supabase-db pg_restore --list \
    < "$database_backup_tmp" >/dev/null
  mv -- "$database_backup_tmp" "$database_backup"

  echo "== Migrations e testes SQL na mesma transação =="
  database_release_sql="$backup_dir/database-release.sql.tmp"
  rm -f -- "$database_release_sql"
  {
    printf 'begin;\n\n'
    printf 'select pg_advisory_xact_lock(982451653, 1431655765);\n\n'
    cat <<'SQL'
update private.release_commit_journal
set release_state = 'IN_TRANSACTION'
where release_id = :'release_id'
  and release_manifest_checksum = :'release_manifest_checksum'
  and release_state = 'PREPARED';
select 1 / pg_catalog.count(*)
from private.release_commit_journal
where release_id = :'release_id'
  and release_manifest_checksum = :'release_manifest_checksum'
  and release_state = 'IN_TRANSACTION';

SQL
    for migration_path in "${unapplied_migrations[@]}"; do
      emit_sql_payload "$migration_path" migration
      printf '\n'
    done

    database_test_index=0
    for database_test in "${database_tests[@]}"; do
      database_test_savepoint="release_database_test_$database_test_index"
      printf 'savepoint %s;\n' "$database_test_savepoint"
      emit_sql_payload "$database_test" test
      printf '\n\\set ON_ERROR_STOP on\n'
      printf 'rollback to savepoint %s;\n' "$database_test_savepoint"
      printf 'release savepoint %s;\n\n' "$database_test_savepoint"
      database_test_index=$((database_test_index + 1))
    done
    cat <<'SQL'
update private.release_commit_journal
set release_state = 'COMMITTED',
    committed_at = clock_timestamp()
where release_id = :'release_id'
  and release_manifest_checksum = :'release_manifest_checksum'
  and release_state = 'IN_TRANSACTION';
select 1 / pg_catalog.count(*)
from private.release_commit_journal
where release_id = :'release_id'
  and release_manifest_checksum = :'release_manifest_checksum'
  and release_state = 'COMMITTED';

SQL
    printf 'commit;\n'
  } > "$database_release_sql"
  [[ -s "$database_release_sql" ]]
  write_activation_state database_transaction_started
  docker exec -i supabase-db \
    psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
    -v release_id="$release_id" \
    -v release_manifest_checksum="$database_release_manifest_checksum" \
    < "$database_release_sql" || true
  database_commit_outcome="$(
    reconcile_database_release_commit "$database_release_manifest_checksum"
  )"
  case "$database_commit_outcome" in
    committed)
      database_committed=1
      ;;
    rolled_back)
      return 1
      ;;
    *)
      database_commit_unknown=1
      write_activation_state database_commit_unknown
      return 1
      ;;
  esac
  write_activation_state database_committed

  for marker_index in "${!unapplied_markers[@]}"; do
    marker_tmp="${unapplied_markers[$marker_index]}.tmp"
    rm -f -- "$marker_tmp"
    printf '%s\n' "${unapplied_checksums[$marker_index]}" \
      > "$marker_tmp"
    mv -- "$marker_tmp" "${unapplied_markers[$marker_index]}"
  done
  rm -f -- "$database_release_sql" || true
else
  echo "== Testes SQL transacionais do Wolfie =="
  for database_test in "${database_tests[@]}"; do
    docker exec -i supabase-db \
      psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
      < "$database_test"
  done
fi

docker exec -i supabase-db \
  psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 <<'SQL'
do $verify$
begin
  if not exists (
    select 1
    from pg_extension
    where extname = 'vector'
  ) then
    raise exception 'planner_verification_vector_missing';
  end if;

  if to_regclass('public.planner_ai_runs') is null
    or to_regclass('public.student_learning_memories') is null
    or to_regclass('public.ai_knowledge_bases') is null
    or to_regclass('public.ai_knowledge_documents') is null
    or to_regclass('public.ai_knowledge_chunks') is null
  then
    raise exception 'planner_verification_table_missing';
  end if;

  if to_regprocedure(
    'public.match_wise_wolf_knowledge(text,uuid,extensions.vector,integer,double precision)'
  ) is null
    or to_regprocedure('public.save_planner_ai_run(uuid,uuid)') is null
  then
    raise exception 'planner_verification_function_missing';
  end if;

  if not exists (
    select 1
    from pg_class
    where oid = 'public.ai_knowledge_chunks'::regclass
      and relrowsecurity
  ) then
    raise exception 'planner_verification_rls_missing';
  end if;

  if has_table_privilege(
    'authenticated',
    'public.ai_knowledge_chunks',
    'select'
  ) then
    raise exception 'planner_verification_browser_privilege_present';
  end if;

  if to_regprocedure('public.set_ai_team_config(jsonb)') is null
     or to_regprocedure('private.commercial_phones_match(text,text)') is null then
    raise exception 'commercial_ai_guard_function_missing';
  end if;
  if not exists (
    select 1 from pg_trigger
     where tgname = 'reconcile_student_commercial_state'
       and not tgisinternal
  ) then
    raise exception 'commercial_ai_guard_trigger_missing';
  end if;

  if position(
    'tenant_id IS DISTINCT FROM NEW.tenant_id'
    in pg_get_functiondef(
      'private.set_single_primary_tenant_membership()'::regprocedure
    )
  ) = 0 then
    raise exception 'tenant_membership_idempotency_guard_missing';
  end if;

  if exists (
    select 1
      from pg_proc procedure
      join pg_namespace namespace on namespace.oid = procedure.pronamespace
     where procedure.prokind = 'f'
       and namespace.nspname not in ('pg_catalog', 'information_schema')
       and (
         procedure.prosrc ilike '%.supabase.co%'
         or procedure.prosrc ilike '%dvalxbtngopxopzcbfdm%'
       )
  ) then
    raise exception 'hosted_supabase_function_reference_present';
  end if;
  if exists (
    select 1
      from cron.job
     where active
       and (
         command ilike '%.supabase.co%'
         or command ilike '%dvalxbtngopxopzcbfdm%'
       )
  ) then
    raise exception 'hosted_supabase_cron_reference_present';
  end if;
  if exists (
    select 1
      from net.http_request_queue
     where url ilike '%.supabase.co%'
        or url ilike '%dvalxbtngopxopzcbfdm%'
  ) then
    raise exception 'hosted_supabase_http_request_present';
  end if;
  if exists (select 1 from pg_foreign_server) then
    raise exception 'foreign_database_server_present';
  end if;

  if to_regprocedure(
    'public.trigger_wolfie_live_grant_cleanup()'
  ) is null then
    raise exception 'wolfie_cleanup_trigger_function_missing';
  end if;
  if not exists (
    select 1
      from vault.decrypted_secrets as secret
     where secret.name = 'wisewolf_service_role_key'
       and nullif(secret.decrypted_secret, '') is not null
  ) then
    raise exception 'wisewolf_service_role_key_is_not_configured';
  end if;
  if not exists (
    select 1
      from cron.job as job
     where job.jobname = 'wisewolf-live-grant-cleanup'
       and job.active
       and job.schedule = '10 seconds'
       and job.command =
         'select public.trigger_wolfie_live_grant_cleanup();'
  ) then
    raise exception 'wolfie_cleanup_job_is_not_active';
  end if;
  if to_regprocedure(
    'public.claim_wolfie_ai_request(uuid,uuid,text)'
  ) is null
     or to_regprocedure(
       'public.finish_wolfie_ai_request(uuid,uuid,uuid,text,jsonb,text)'
     ) is null
     or to_regprocedure(
       'public.create_wolfie_activity_session(uuid,text,text,text,text,text,uuid,uuid,jsonb,jsonb,text[],text[])'
  ) is null then
    raise exception 'wolfie_rollback_compatibility_wrapper_missing';
  end if;

  if to_regclass('public.asaas_webhook_inbox') is null
     or to_regclass('public.asaas_reconciliation_runs') is null
     or to_regclass('public.asaas_reconciliation_issues') is null
     or to_regclass('public.asaas_teacher_transfer_attempts') is null
     or to_regprocedure(
       'public.enqueue_asaas_webhook_event(text,text,text,timestamptz,jsonb,text)'
     ) is null
     or to_regprocedure(
       'public.reconcile_student_payment_ledger(integer,uuid)'
     ) is null
     or to_regprocedure(
       'public.resolve_tenant_integration_for_service(text,text,text,text)'
     ) is null
     or to_regprocedure(
       'public.record_tenant_integration_verified(text,text,bigint)'
     ) is null
  then
    raise exception 'asaas_integrity_foundation_missing';
  end if;

  if exists (
    select 1
      from public.student_payments as payment
     where payment.tenant_id is null
  ) then
    raise exception 'student_payment_without_tenant';
  end if;

  if exists (
    select 1
      from public.student_payments as payment
      join public.financial_transactions as ledger
        on ledger.student_payment_id = payment.id
     where payment.status <> 'REFUNDED'
       and (
         payment.status not in (
           'RECEIVED', 'RECEIVED_IN_CASH', 'NAO_RECEITA'
         )
         or payment.tenant_id is null
         or coalesce(payment.value, 0) <= 0
       )
  ) then
    raise exception 'non_cash_payment_has_ledger';
  end if;

  if exists (
    select 1
      from public.student_payments as payment
     where (
         payment.status in (
           'RECEIVED', 'RECEIVED_IN_CASH', 'NAO_RECEITA'
         )
         or (payment.status = 'REFUNDED' and payment.credited_at is not null)
       )
       and payment.tenant_id is not null
       and coalesce(payment.value, 0) > 0
       and (
         select count(*)
           from public.financial_transactions as ledger
          where ledger.student_payment_id = payment.id
       ) <> 1
  ) then
    raise exception 'cash_payment_ledger_cardinality_invalid';
  end if;

  if exists (
    select 1
      from public.student_payments as payment
      join public.financial_transactions as ledger
        on ledger.student_payment_id = payment.id
     where ledger.type <> 'ENTRADA'
        or ledger.amount is distinct from round(payment.value, 2)
        or ledger.amount_cents is distinct from
           round(payment.value * 100)::integer
        or ledger.category is distinct from case
          when payment.payment_type = 'UNASSIGNED_RECEIPT'
            and payment.student_id is null
            and payment.raw_payload->>'source' = 'OPERATOR_ADJUDICATION'
            then 'RECEBIMENTO_NAO_CLASSIFICADO'
          when payment.status = 'NAO_RECEITA'
            then 'aporte_ou_movimentacao'
          else 'MENSALIDADE'
        end
  ) then
    raise exception 'student_payment_ledger_value_or_category_invalid';
  end if;

  if exists (
    select 1
      from public.financial_transactions as refund
      join public.student_payments as payment
        on payment.id = refund.refund_student_payment_id
     where refund.student_payment_id is not null
        or refund.type <> 'SAIDA'
        or refund.amount <= 0
        or refund.provider_event_id is null
        or length(trim(refund.provider_event_id)) not between 1 and 240
        or refund.category is distinct from case
          when payment.payment_type = 'UNASSIGNED_RECEIPT'
            and payment.student_id is null
            and payment.raw_payload->>'source' = 'OPERATOR_ADJUDICATION'
            then 'ESTORNO_RECEBIMENTO_NAO_CLASSIFICADO'
          when payment.status = 'NAO_RECEITA'
            then 'estorno_aporte_ou_movimentacao'
          else 'ESTORNO_MENSALIDADE'
        end
        or not exists (
          select 1
            from public.financial_transactions as receipt
           where receipt.student_payment_id = payment.id
        )
  ) then
    raise exception 'refund_ledger_shape_or_cash_basis_invalid';
  end if;

  if exists (
    select 1
      from public.student_payments as payment
      join lateral (
        select coalesce(sum(refund.amount), 0) as total
          from public.financial_transactions as refund
         where refund.refund_student_payment_id = payment.id
      ) as refunds on true
     where refunds.total > coalesce(payment.refunded_amount, 0)
        or (
          refunds.total < coalesce(payment.refunded_amount, 0)
          and exists (
            select 1
              from public.financial_transactions as receipt
             where receipt.student_payment_id = payment.id
          )
          and not exists (
            select 1
              from public.reconciliation_issues as issue
             where issue.student_payment_id = payment.id
               and issue.kind in (
                 'REFUND_LEDGER_EVENT_CONTEXT_MISSING',
                 'HISTORICAL_REFUND_EVENT_CONTEXT_MISSING'
               )
               and not coalesce(issue.resolved, false)
          )
        )
  ) then
    raise exception 'refund_ledger_total_invalid_or_unexplained';
  end if;

  if exists (
    select 1
      from public.student_payments as payment
     where payment.status = 'CONFIRMED'
       and payment.paid_at is not null
  ) then
    raise exception 'confirmed_payment_marked_as_cash';
  end if;

  if exists (
    select 1
      from public.student_payments as payment
     where payment.amount_cents is distinct from
       case when payment.value is null then null
            else round(payment.value * 100)::integer end
  ) or exists (
    select 1
      from public.financial_transactions as ledger
     where ledger.amount_cents is distinct from
       round(ledger.amount * 100)::integer
  ) then
    raise exception 'financial_amount_equivalence_invalid';
  end if;

  if exists (
    select 1
      from public.student_payments as payment
     where payment.ledger_entry_created is distinct from exists (
       select 1
         from public.financial_transactions as ledger
        where ledger.student_payment_id = payment.id
     )
  ) then
    raise exception 'ledger_entry_created_flag_invalid';
  end if;

  if not exists (
    select 1
      from private.tenant_integration_connections as connection
     where connection.tenant_id = 'school-wise-wolf'
       and connection.provider = 'asaas'
       and connection.mode = 'PLATFORM_MANAGED_ROOT'
       and (
         (
           connection.mode = 'PLATFORM_MANAGED_ROOT'
           and connection.status = 'configured'
           and connection.last_verified_at is null
         )
         or
         (connection.status = 'healthy' and connection.last_verified_at is not null)
       )
  ) or exists (
    select 1
      from private.tenant_integration_connections as connection
     where connection.provider = 'asaas'
       and connection.tenant_id <> 'school-wise-wolf'
       and (
         connection.mode <> 'DISABLED'
         or connection.status <> 'disabled'
       )
  ) then
    raise exception 'asaas_tenant_connection_scope_invalid';
  end if;

  if exists (
    select 1
      from public.tenants as tenant
     where not exists (
       select 1
         from private.tenant_integration_connections as connection
        where connection.tenant_id = tenant.id
          and connection.provider = 'asaas'
     )
  ) then
    raise exception 'tenant_without_explicit_asaas_connection';
  end if;

  if has_function_privilege(
       'anon',
       'public.resolve_tenant_integration_for_service(text,text,text,text)',
       'EXECUTE'
     )
     or has_function_privilege(
       'authenticated',
       'public.resolve_tenant_integration_for_service(text,text,text,text)',
       'EXECUTE'
     )
     or not has_function_privilege(
       'service_role',
       'public.resolve_tenant_integration_for_service(text,text,text,text)',
       'EXECUTE'
     )
     or has_function_privilege(
       'anon',
       'public.record_tenant_integration_verified(text,text,bigint)',
       'EXECUTE'
     )
     or has_function_privilege(
       'authenticated',
       'public.record_tenant_integration_verified(text,text,bigint)',
       'EXECUTE'
     )
     or not has_function_privilege(
       'service_role',
       'public.record_tenant_integration_verified(text,text,bigint)',
       'EXECUTE'
     )
     or has_function_privilege(
       'anon',
       'public.enqueue_asaas_webhook_event(text,text,text,timestamptz,jsonb,text)',
       'EXECUTE'
     )
  then
    raise exception 'asaas_service_rpc_acl_invalid';
  end if;

  if exists (
    select 1
      from (
        values
          (
            'wisewolf-asaas-webhook-worker',
            '* * * * *',
            'select private.trigger_asaas_automation_worker();'
          ),
          (
            'wisewolf-asaas-reconciliation',
            '17 6 * * *',
            'select private.trigger_asaas_reconciliation();'
          ),
          (
            'wisewolf-asaas-health',
            '*/15 * * * *',
            'select private.notify_asaas_automation_health();'
          ),
          (
            'wisewolf-sync-plan-change-billing',
            '*/15 * * * *',
            'select public.trigger_sync_plan_change_billing();'
          ),
          (
            'wisewolf-reconcile-ledger',
            '7 * * * *',
            'select private.trigger_reconcile_ledger();'
          ),
          (
            'wisewolf-sync-subscriptions',
            '40 6 * * *',
            'select public.trigger_sync_subscription_status();'
          ),
          (
            'wisewolf-payment-split-sweep',
            '*/15 * * * *',
            'select public.trigger_payment_split_sweep();'
          )
      ) as expected(jobname, schedule, command)
      left join lateral (
        select
          count(*) as total_count,
          count(*) filter (
            where job.active
              and job.schedule = expected.schedule
              and job.command = expected.command
          ) as exact_count
          from cron.job as job
         where job.jobname = expected.jobname
      ) as actual on true
     where actual.total_count <> 1
        or actual.exact_count <> 1
  ) then
    raise exception 'asaas_automation_cron_invalid';
  end if;
end
$verify$;
SQL
}

echo "== Validação transacional do pacote SQL =="
run_database_release validate-only

if [[ "$preserve_remote_functions" != "1" ]]; then
  (
    cd "$supabase_dir" &&
      docker compose stop functions
  )
fi
(
  cd "$compose_dir" &&
    docker compose stop frontend
)

if [[ -d "$app_dir/dist" ]]; then
  mv -- "$app_dir/dist" "$backup_dir/frontend-dist"
fi
frontend_swapped=1
cp -a -- "$release_dir/frontend-dist" "$app_dir/dist"
cp -a -- "$release_dir/nginx.conf" "$nginx_next"
chmod 0644 "$nginx_next"
nginx_swapped=1
mv -f -- "$nginx_next" "$nginx_path"

if [[ "$preserve_remote_functions" != "1" ]]; then
if [[ -d "$functions_dir/wolfie-activity" ]]; then
  mv -- "$functions_dir/wolfie-activity" "$backup_dir/wolfie-activity"
fi
function_swapped=1
cp -a -- "$release_dir/functions/wolfie-activity" \
  "$functions_dir/wolfie-activity"

if [[ -d "$functions_dir/wolfie-brain" ]]; then
  mv -- "$functions_dir/wolfie-brain" "$backup_dir/wolfie-brain"
fi
conversation_function_swapped=1
cp -a -- "$release_dir/functions/wolfie-brain" \
  "$functions_dir/wolfie-brain"

if [[ -d "$functions_dir/wolfie-realtime-session" ]]; then
  mv -- "$functions_dir/wolfie-realtime-session" \
    "$backup_dir/wolfie-realtime-session"
fi
realtime_function_swapped=1
cp -a -- "$release_dir/functions/wolfie-realtime-session" \
  "$functions_dir/wolfie-realtime-session"

if [[ -d "$functions_dir/wolfie-tts" ]]; then
  mv -- "$functions_dir/wolfie-tts" "$backup_dir/wolfie-tts"
fi
tts_function_swapped=1
cp -a -- "$release_dir/functions/wolfie-tts" \
  "$functions_dir/wolfie-tts"

if [[ -d "$functions_dir/submit-quiz" ]]; then
  mv -- "$functions_dir/submit-quiz" "$backup_dir/submit-quiz"
fi
pedagogical_function_swapped=1
cp -a -- "$release_dir/functions/submit-quiz" \
  "$functions_dir/submit-quiz"

if [[ -d "$functions_dir/student-context" ]]; then
  mv -- "$functions_dir/student-context" "$backup_dir/student-context"
fi
context_function_swapped=1
cp -a -- "$release_dir/functions/student-context" \
  "$functions_dir/student-context"

if [[ -d "$functions_dir/hub-library-access" ]]; then
  mv -- "$functions_dir/hub-library-access" "$backup_dir/hub-library-access"
fi
hub_library_function_swapped=1
cp -a -- "$release_dir/functions/hub-library-access" \
  "$functions_dir/hub-library-access"

if [[ -d "$functions_dir/sync-hub-material" ]]; then
  mv -- "$functions_dir/sync-hub-material" "$backup_dir/sync-hub-material"
fi
hub_material_sync_function_swapped=1
cp -a -- "$release_dir/functions/sync-hub-material" \
  "$functions_dir/sync-hub-material"

if [[ -d "$functions_dir/create-hub-checkout" ]]; then
  mv -- "$functions_dir/create-hub-checkout" "$backup_dir/create-hub-checkout"
fi
hub_checkout_function_swapped=1
cp -a -- "$release_dir/functions/create-hub-checkout" \
  "$functions_dir/create-hub-checkout"

if [[ -d "$functions_dir/process-hub-fulfillment" ]]; then
  mv -- "$functions_dir/process-hub-fulfillment" \
    "$backup_dir/process-hub-fulfillment"
fi
hub_fulfillment_function_swapped=1
cp -a -- "$release_dir/functions/process-hub-fulfillment" \
  "$functions_dir/process-hub-fulfillment"

if [[ -d "$functions_dir/pedagogical-content" ]]; then
  mv -- "$functions_dir/pedagogical-content" "$backup_dir/pedagogical-content"
fi
hub_ai_function_swapped=1
cp -a -- "$release_dir/functions/pedagogical-content" \
  "$functions_dir/pedagogical-content"

if [[ -d "$functions_dir/wolf-tutor-api" ]]; then
  mv -- "$functions_dir/wolf-tutor-api" "$backup_dir/wolf-tutor-api"
fi
hub_tutor_function_swapped=1
cp -a -- "$release_dir/functions/wolf-tutor-api" \
  "$functions_dir/wolf-tutor-api"

if [[ -d "$functions_dir/asaas-webhook" ]]; then
  mv -- "$functions_dir/asaas-webhook" "$backup_dir/asaas-webhook"
fi
asaas_webhook_function_swapped=1
cp -a -- "$release_dir/functions/asaas-webhook" \
  "$functions_dir/asaas-webhook"

if [[ -f "$functions_dir/_shared/request-auth.ts" ]]; then
  cp -a -- "$functions_dir/_shared/request-auth.ts" \
    "$backup_dir/request-auth.ts"
fi
shared_swapped=1
cp -a -- "$release_dir/functions/_shared/request-auth.ts" \
  "$functions_dir/_shared/request-auth.ts"

for shared_name in automation-auth.ts invite-registration.ts opportunity-dispatch.ts payment-auth.ts enrollment-progress.ts asaas-creation-guard.ts asaas-capability-fence.ts asaas-mutation-guard.ts asaas-subscription-mutation.ts student-billing-period-guard.ts student-provider-lifecycle.ts student-billing-link.ts saas-owner-activation.ts tenant-communication.ts tenant-legal-assets.ts tenant-integration-broker.ts hub-provider-operations.ts financial-report-message-fence.ts management-action-policy.ts whatsapp-inbox.ts lesson-quality-reply.ts authorized-resume-path.ts interview-notifications.ts trial-timeout.ts sdr-scheduling.ts sdr-lifecycle.ts sdr-teacher-reminders.ts; do
  if [[ -f "$functions_dir/_shared/$shared_name" ]]; then
    cp -a -- "$functions_dir/_shared/$shared_name" \
      "$backup_dir/$shared_name"
  fi
  security_shared_swapped+=("$shared_name")
  cp -a -- "$release_dir/functions/_shared/$shared_name" \
    "$functions_dir/_shared/$shared_name"
done

if [[ -f "$functions_dir/_shared/account-invite.ts" ]]; then
  cp -a -- "$functions_dir/_shared/account-invite.ts" \
    "$backup_dir/account-invite.ts"
fi
account_invite_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/account-invite.ts" \
  "$functions_dir/_shared/account-invite.ts"

if [[ -f "$functions_dir/_shared/commercial-contact-policy.ts" ]]; then
  cp -a -- "$functions_dir/_shared/commercial-contact-policy.ts" \
    "$backup_dir/commercial-contact-policy.ts"
fi
commercial_policy_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/commercial-contact-policy.ts" \
  "$functions_dir/_shared/commercial-contact-policy.ts"

if [[ -f "$functions_dir/_shared/ai-usage.ts" ]]; then
  cp -a -- "$functions_dir/_shared/ai-usage.ts" \
    "$backup_dir/ai-usage.ts"
fi
ai_usage_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/ai-usage.ts" \
  "$functions_dir/_shared/ai-usage.ts"

if [[ -f "$functions_dir/_shared/wolfie-global-meeting-policy.ts" ]]; then
  cp -a -- "$functions_dir/_shared/wolfie-global-meeting-policy.ts" \
    "$backup_dir/wolfie-global-meeting-policy.ts"
fi
global_meeting_policy_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/wolfie-global-meeting-policy.ts" \
  "$functions_dir/_shared/wolfie-global-meeting-policy.ts"

if [[ -f "$functions_dir/_shared/hub-billing-safety.ts" ]]; then
  cp -a -- "$functions_dir/_shared/hub-billing-safety.ts" \
    "$backup_dir/hub-billing-safety.ts"
fi
hub_billing_safety_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/hub-billing-safety.ts" \
  "$functions_dir/_shared/hub-billing-safety.ts"

if [[ -f "$functions_dir/_shared/wolfie-product-access.ts" ]]; then
  cp -a -- "$functions_dir/_shared/wolfie-product-access.ts" \
    "$backup_dir/wolfie-product-access.ts"
fi
wolfie_product_access_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/wolfie-product-access.ts" \
  "$functions_dir/_shared/wolfie-product-access.ts"

if [[ -f "$functions_dir/_shared/payment-email.ts" ]]; then
  cp -a -- "$functions_dir/_shared/payment-email.ts" \
    "$backup_dir/payment-email.ts"
fi
payment_email_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/payment-email.ts" \
  "$functions_dir/_shared/payment-email.ts"

if [[ -f "$functions_dir/_shared/ai-gateway.ts" ]]; then
  cp -a -- "$functions_dir/_shared/ai-gateway.ts" \
    "$backup_dir/ai-gateway.ts"
fi
ai_gateway_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/ai-gateway.ts" \
  "$functions_dir/_shared/ai-gateway.ts"

if [[ -f "$functions_dir/_shared/wolfie-text-ai.ts" ]]; then
  cp -a -- "$functions_dir/_shared/wolfie-text-ai.ts" \
    "$backup_dir/wolfie-text-ai.ts"
fi
wolfie_text_ai_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/wolfie-text-ai.ts" \
  "$functions_dir/_shared/wolfie-text-ai.ts"

if [[ -f "$functions_dir/_shared/tutor-persona.ts" ]]; then
  cp -a -- "$functions_dir/_shared/tutor-persona.ts" \
    "$backup_dir/tutor-persona.ts"
fi
tutor_persona_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/tutor-persona.ts" \
  "$functions_dir/_shared/tutor-persona.ts"
if [[ -f "$functions_dir/_shared/tutor-voice.ts" ]]; then
  cp -a -- "$functions_dir/_shared/tutor-voice.ts" \
    "$backup_dir/tutor-voice.ts"
fi
tutor_voice_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/tutor-voice.ts" \
  "$functions_dir/_shared/tutor-voice.ts"
if [[ -f "$functions_dir/_shared/exercise-validator.ts" ]]; then
  cp -a -- "$functions_dir/_shared/exercise-validator.ts" \
    "$backup_dir/exercise-validator.ts"
fi
exercise_validator_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/exercise-validator.ts" \
  "$functions_dir/_shared/exercise-validator.ts"
if [[ -f "$functions_dir/_shared/hub-payment-processor.ts" ]]; then
  cp -a -- "$functions_dir/_shared/hub-payment-processor.ts" \
    "$backup_dir/hub-payment-processor.ts"
fi
hub_payment_processor_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/hub-payment-processor.ts" \
  "$functions_dir/_shared/hub-payment-processor.ts"
if [[ -f "$functions_dir/_shared/hub-tools.ts" ]]; then
  cp -a -- "$functions_dir/_shared/hub-tools.ts" \
    "$backup_dir/hub-tools.ts"
fi
hub_tools_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/hub-tools.ts" \
  "$functions_dir/_shared/hub-tools.ts"
if [[ -f "$functions_dir/_shared/safe-fetch.ts" ]]; then
  cp -a -- "$functions_dir/_shared/safe-fetch.ts" \
    "$backup_dir/safe-fetch.ts"
fi
safe_fetch_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/safe-fetch.ts" \
  "$functions_dir/_shared/safe-fetch.ts"

if [[ -f "$functions_dir/_shared/payment-notice-core.ts" ]]; then
  cp -a -- "$functions_dir/_shared/payment-notice-core.ts" \
    "$backup_dir/payment-notice-core.ts"
fi
payment_notice_core_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/payment-notice-core.ts" \
  "$functions_dir/_shared/payment-notice-core.ts"

if [[ -f "$functions_dir/_shared/payment-notice.ts" ]]; then
  cp -a -- "$functions_dir/_shared/payment-notice.ts" \
    "$backup_dir/payment-notice.ts"
fi
payment_notice_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/payment-notice.ts" \
  "$functions_dir/_shared/payment-notice.ts"

if [[ -f "$functions_dir/_shared/lead-contact.ts" ]]; then
  cp -a -- "$functions_dir/_shared/lead-contact.ts" \
    "$backup_dir/lead-contact.ts"
fi
lead_contact_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/lead-contact.ts" \
  "$functions_dir/_shared/lead-contact.ts"

if [[ -f "$functions_dir/_shared/payroll-message.ts" ]]; then
  cp -a -- "$functions_dir/_shared/payroll-message.ts" \
    "$backup_dir/payroll-message.ts"
fi
payroll_message_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/payroll-message.ts" \
  "$functions_dir/_shared/payroll-message.ts"

if [[ -f "$functions_dir/_shared/reschedule-messages.ts" ]]; then
  cp -a -- "$functions_dir/_shared/reschedule-messages.ts" \
    "$backup_dir/reschedule-messages.ts"
fi
reschedule_messages_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/reschedule-messages.ts" \
  "$functions_dir/_shared/reschedule-messages.ts"

if [[ -f "$functions_dir/_shared/evolution-send.ts" ]]; then
  cp -a -- "$functions_dir/_shared/evolution-send.ts" \
    "$backup_dir/evolution-send.ts"
fi
evolution_send_shared_swapped=1
cp -a -- "$release_dir/functions/_shared/evolution-send.ts" \
  "$functions_dir/_shared/evolution-send.ts"

for function_name in "${HARDENED_FUNCTIONS[@]}"; do
  if [[ -d "$functions_dir/$function_name" ]]; then
    mv -- "$functions_dir/$function_name" "$backup_dir/$function_name"
  fi
  hardened_functions_swapped+=("$function_name")
  cp -a -- "$release_dir/functions/$function_name" \
    "$functions_dir/$function_name"
done

# Every runtime helper staged in the release must also be byte-for-byte present
# in the active function tree before the database transaction can start. This
# catches a newly added shared import that was packaged but accidentally omitted
# from the activation/rollback list (which would otherwise surface only as a
# worker boot error after commit).
for release_shared_file in "$release_dir/functions/_shared/"*.ts; do
  shared_name="$(basename -- "$release_shared_file")"
  case "$shared_name" in
    *.test.ts) continue ;;
  esac
  [[ -f "$release_shared_file" && ! -L "$release_shared_file" ]]
  [[ -f "$functions_dir/_shared/$shared_name" &&
    ! -L "$functions_dir/_shared/$shared_name" ]]
  cmp -s -- "$release_shared_file" "$functions_dir/_shared/$shared_name"
done
fi

write_activation_state code_staged
run_database_release

if [[ "$preserve_remote_functions" != "1" ]]; then
  if ! (
    cd "$supabase_dir" &&
    docker compose restart functions
  ); then
    false
  fi
fi
if ! (
  cd "$compose_dir" &&
  docker compose up -d --force-recreate frontend
); then
  false
fi

wait_for_http_status() {
  local expected_status=$1
  local check_name=$2
  local actual_status=
  local attempt
  shift 2

  for attempt in {1..20}; do
    actual_status="$(
      curl -s -o /dev/null -w '%{http_code}' \
        --connect-timeout 5 --max-time 15 "$@" || true
    )"
    if [[ "$actual_status" = "$expected_status" ]]; then
      return 0
    fi
    sleep 2
  done

  echo "ERRO: $check_name retornou ${actual_status:-sem resposta}; esperado $expected_status." >&2
  return 1
}

wait_for_service_http_status() {
  local expected_status=$1
  local check_name=$2
  local actual_status=
  local attempt
  shift 2

  [[ "$service_role_key" =~ ^[A-Za-z0-9._-]{20,}$ ]]
  for attempt in {1..20}; do
    actual_status="$(
      curl -s -o /dev/null -w '%{http_code}' \
        --connect-timeout 5 --max-time 15 \
        --config <(
          printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' \
            "$service_role_key" "$service_role_key"
        ) \
        "$@" || true
    )"
    if [[ "$actual_status" = "$expected_status" ]]; then
      return 0
    fi
    sleep 2
  done

  echo "ERRO: $check_name retornou ${actual_status:-sem resposta}; esperado $expected_status." >&2
  return 1
}

service_http_status_once() {
  local expected_status=$1
  local check_name=$2
  local actual_status=
  shift 2

  [[ "$service_role_key" =~ ^[A-Za-z0-9._-]{20,}$ ]]
  actual_status="$(
    curl -s -o /dev/null -w '%{http_code}' \
      --connect-timeout 5 --max-time 15 \
      --config <(
        printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' \
          "$service_role_key" "$service_role_key"
      ) \
      "$@" || true
  )"
  if [[ "$actual_status" = "$expected_status" ]]; then
    return 0
  fi

  echo "ERRO: $check_name retornou ${actual_status:-sem resposta}; esperado $expected_status." >&2
  return 1
}

wait_for_http_status 200 "frontend público" "$public_url/"
wait_for_http_status 200 "landing Professor Negócio" "$public_url/seja-professor"
wait_for_http_status 200 "landing de diagnóstico escolar" "$public_url/new-saas"
wait_for_http_status 200 "frontend do Wise Wolf Hub" "$public_url/hub"
wait_for_http_status 200 "landing para professores do Hub" "$public_url/hub/professores"
wait_for_http_status 200 "landing para escolas do Hub" "$public_url/hub/escolas"
wait_for_http_status 200 "landing da biblioteca do Hub" "$public_url/hub/biblioteca"
wait_for_http_status 200 "landing do Educador IA" "$public_url/hub/educador-ia"
wait_for_http_status 200 "landing do Wolfie no Hub" "$public_url/hub/wolfie"
wait_for_http_status 200 "landing do SaaS Escolar no Hub" "$public_url/hub/saas-escolar"
wait_for_http_status 200 "Termos de Uso do Hub" "$public_url/hub/termos"
wait_for_http_status 200 "Política de Privacidade do Hub" "$public_url/hub/privacidade"
wait_for_http_status 404 "rota desconhecida do Hub" "$public_url/hub/rota-inexistente-seo"
wait_for_http_status 200 "sitemap do Hub" "$public_url/sitemap.xml"
wait_for_http_status 200 "robots do Hub" "$public_url/robots.txt"

hub_seo_smoke_dir="$backup_dir/hub-seo-smoke"
[[ ! -e "$hub_seo_smoke_dir" && ! -L "$hub_seo_smoke_dir" ]]
mkdir -- "$hub_seo_smoke_dir"
curl -fsS --retry 3 --retry-connrefused --retry-max-time 45 \
  --connect-timeout 5 --max-time 20 \
  "$public_url/hub/professores" > "$hub_seo_smoke_dir/professores.html"
grep -Fq '<title>Plataforma para Professores de Inglês | Wise Wolf</title>' \
  "$hub_seo_smoke_dir/professores.html"
grep -Fq '<link rel="canonical" href="https://wisewolflanguage.com.br/para-professores">' \
  "$hub_seo_smoke_dir/professores.html"
grep -Fq '<meta property="og:image" content="https://hub.wisewolflanguage.com.br/assets/hub/marketing/hub-overview-og.webp">' \
  "$hub_seo_smoke_dir/professores.html"
curl -fsS --retry 3 --retry-connrefused --retry-max-time 45 \
  --connect-timeout 5 --max-time 20 \
  "$public_url/seja-professor" > "$hub_seo_smoke_dir/seja-professor.html"
grep -Fq '<title>Professor Negócio | Gestão para Professores de Inglês</title>' \
  "$hub_seo_smoke_dir/seja-professor.html"
curl -fsS --retry 3 --retry-connrefused --retry-max-time 45 \
  --connect-timeout 5 --max-time 20 \
  "$public_url/new-saas" > "$hub_seo_smoke_dir/new-saas.html"
grep -Fq '<title>Diagnóstico para Escolas de Inglês | Wise Wolf School OS</title>' \
  "$hub_seo_smoke_dir/new-saas.html"
curl -sS --retry 3 --retry-connrefused --retry-max-time 45 \
  --connect-timeout 5 --max-time 20 \
  "$public_url/hub/rota-inexistente-seo" > "$hub_seo_smoke_dir/404.html"
grep -Fq '<meta name="robots" content="noindex, nofollow">' \
  "$hub_seo_smoke_dir/404.html"
grep -Fq 'Esta página saiu da trilha.' "$hub_seo_smoke_dir/404.html"

asset_smoke_dir="$backup_dir/wolfie-asset-smoke"
asset_lock_file="$asset_smoke_dir/asset-lock.tsv"
[[ ! -e "$asset_smoke_dir" && ! -L "$asset_smoke_dir" ]]
mkdir -- "$asset_smoke_dir"
[[ -d "$asset_smoke_dir" && ! -L "$asset_smoke_dir" ]]
base64 -d > "$asset_lock_file" <<< "$wolfie_asset_lock_b64"
[[ -s "$asset_lock_file" ]]
verified_wolfie_assets=0
while IFS=$'\t' read -r asset_url expected_bytes expected_sha; do
  [[ "$asset_url" =~ ^/assets/wolfie/[A-Za-z0-9._/-]+\.webp$ ]]
  [[ "$asset_url" != *".."* && "$asset_url" != *"//"* ]]
  [[ "$expected_bytes" =~ ^[1-9][0-9]*$ ]]
  [[ "$expected_sha" =~ ^[a-f0-9]{64}$ ]]
  [[ "$verified_wolfie_assets" -lt "$wolfie_asset_count" ]]
  asset_body_file="$asset_smoke_dir/asset-$verified_wolfie_assets.webp"
  asset_metadata_file="$asset_smoke_dir/asset-$verified_wolfie_assets.content-type"
  asset_size_file="$asset_smoke_dir/asset-$verified_wolfie_assets.size"
  asset_sha_file="$asset_smoke_dir/asset-$verified_wolfie_assets.sha256"
  curl -fsS \
    --retry 3 --retry-connrefused --retry-max-time 75 \
    --connect-timeout 5 --max-time 20 \
    -o "$asset_body_file" \
    -w '%{content_type}\n' \
    "$public_url$asset_url" > "$asset_metadata_file"
  IFS= read -r asset_content_type < "$asset_metadata_file"
  [[ "$asset_content_type" = "image/webp" ]]
  stat -c '%s' "$asset_body_file" > "$asset_size_file"
  IFS= read -r downloaded_bytes < "$asset_size_file"
  [[ "$downloaded_bytes" = "$expected_bytes" ]]
  sha256sum "$asset_body_file" > "$asset_sha_file"
  IFS=' ' read -r actual_sha _ < "$asset_sha_file"
  [[ "$actual_sha" = "$expected_sha" ]]
  verified_wolfie_assets=$((verified_wolfie_assets + 1))
done < "$asset_lock_file"
[[ "$verified_wolfie_assets" = "$wolfie_asset_count" ]]
unset wolfie_asset_lock_b64

wait_for_http_status 200 "preflight do Wolfie" \
  -X OPTIONS "$api_url/functions/v1/wolfie-activity"
wait_for_http_status 401 "autenticação do Wolfie" \
  -X POST "$api_url/functions/v1/wolfie-activity" \
  -H 'Content-Type: application/json' \
  --data '{"action":"overview"}'
wait_for_http_status 200 "preflight da conversa do Wolfie" \
  -X OPTIONS "$api_url/functions/v1/wolfie-brain"
wait_for_http_status 401 "autenticação da conversa do Wolfie" \
  -X POST "$api_url/functions/v1/wolfie-brain" \
  -H 'Content-Type: application/json' \
  --data '{"message":"Hello"}'
wait_for_http_status 200 "preflight do Wolfie ao vivo" \
  -X OPTIONS "$api_url/functions/v1/wolfie-realtime-session"
wait_for_http_status 401 "autenticação do Wolfie ao vivo" \
  -X POST "$api_url/functions/v1/wolfie-realtime-session" \
  -H 'Content-Type: application/sdp' \
  --data 'v=0'
wait_for_http_status 200 "preflight da voz do Wolfie" \
  -X OPTIONS "$api_url/functions/v1/wolfie-tts"
wait_for_http_status 401 "autenticação da voz do Wolfie" \
  -X POST "$api_url/functions/v1/wolfie-tts" \
  -H 'Content-Type: application/json' \
  --data '{"text":"Hello"}'
wait_for_http_status 200 "preflight do Planner AI" \
  -X OPTIONS "$api_url/functions/v1/lesson-planner"
wait_for_http_status 401 "autenticação do Planner AI" \
  -X POST "$api_url/functions/v1/lesson-planner" \
  -H 'Content-Type: application/json' \
  --data '{"action":"generate","student_id":"00000000-0000-4000-8000-000000000000"}'
wait_for_http_status 200 "preflight do quiz pedagógico" \
  -X OPTIONS "$api_url/functions/v1/submit-quiz"
wait_for_http_status 401 "autenticação do quiz pedagógico" \
  -X POST "$api_url/functions/v1/submit-quiz" \
  -H 'Content-Type: application/json' \
  --data '{"bookPart":"A1-1","answers":[]}'
wait_for_http_status 401 "autenticação do contexto do aluno" \
  -X POST "$api_url/functions/v1/student-context" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight da biblioteca do Hub" \
  -X OPTIONS "$api_url/functions/v1/hub-library-access"
wait_for_http_status 401 "autenticação da biblioteca do Hub" \
  -X POST "$api_url/functions/v1/hub-library-access" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight da atividade por link do Hub" \
  -X OPTIONS "$api_url/functions/v1/hub-material-share"
wait_for_http_status 404 "link inválido da atividade do Hub" \
  -X POST "$api_url/functions/v1/hub-material-share" \
  -H 'Content-Type: application/json' \
  --data '{"action":"view","token":"invalido"}'
wait_for_http_status 200 "preflight da sincronização de materiais do Hub" \
  -X OPTIONS "$api_url/functions/v1/sync-hub-material"
wait_for_http_status 401 "autenticação da sincronização de materiais do Hub" \
  -X POST "$api_url/functions/v1/sync-hub-material" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight do checkout do Hub" \
  -X OPTIONS "$api_url/functions/v1/create-hub-checkout"
wait_for_http_status 401 "autenticação do checkout do Hub" \
  -X POST "$api_url/functions/v1/create-hub-checkout" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight do fulfillment do Hub" \
  -X OPTIONS "$api_url/functions/v1/process-hub-fulfillment"
wait_for_http_status 401 "autenticação do fulfillment do Hub" \
  -X POST "$api_url/functions/v1/process-hub-fulfillment" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight da gestão de status do Hub" \
  -X OPTIONS "$api_url/functions/v1/manage-hub-account-status"
wait_for_http_status 401 "autenticação da gestão de status do Hub" \
  -X POST "$api_url/functions/v1/manage-hub-account-status" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight do cancelamento do Hub" \
  -X OPTIONS "$api_url/functions/v1/cancel-hub-subscription"
wait_for_http_status 401 "autenticação do cancelamento do Hub" \
  -X POST "$api_url/functions/v1/cancel-hub-subscription" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight do checkout abandonado do Hub" \
  -X OPTIONS "$api_url/functions/v1/expire-hub-abandoned-checkouts"
wait_for_http_status 401 "autenticação do checkout abandonado do Hub" \
  -X POST "$api_url/functions/v1/expire-hub-abandoned-checkouts" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight do checkout SaaS" \
  -X OPTIONS "$api_url/functions/v1/create-saas-checkout"
wait_for_http_status 400 "validação do checkout SaaS" \
  -X POST "$api_url/functions/v1/create-saas-checkout" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 200 "preflight da IA do Hub" \
  -X OPTIONS "$api_url/functions/v1/pedagogical-content"
wait_for_http_status 401 "autenticação da IA do Hub" \
  -X POST "$api_url/functions/v1/pedagogical-content" \
  -H 'Content-Type: application/json' \
  --data '{"hubMode":true,"prompt":"teste de autenticação sem credenciais"}'
wait_for_http_status 200 "preflight do gerador de livros" \
  -X OPTIONS "$api_url/functions/v1/gamma-book-generator"
wait_for_http_status 401 "autenticação do gerador de livros" \
  -X POST "$api_url/functions/v1/gamma-book-generator" \
  -H 'Content-Type: application/json' \
  --data '{"action":"create"}'
wait_for_http_status 200 "preflight do Wolfie do Hub" \
  -X OPTIONS "$api_url/functions/v1/wolf-tutor-api"
wait_for_http_status 401 "autenticação do Wolfie do Hub" \
  -X POST "$api_url/functions/v1/wolf-tutor-api" \
  -H 'Content-Type: application/json' \
  --data '{"hubMode":true,"text":"Hello"}'
wait_for_http_status 401 "token do webhook Asaas" \
  -X POST "$api_url/functions/v1/asaas-webhook" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 410 "desativação do webhook legado Kiwify" \
  -X POST "$api_url/functions/v1/kiwify-webhook" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_http_status 401 "assinatura do webhook Resend" \
  -X POST "$api_url/functions/v1/resend-webhook" \
  -H 'Content-Type: application/json' \
  --data '{}'
for protected_function in \
  accept-opportunity \
  cancel-prepaid-invoice \
  monthly-reserve-notify \
  school-operations-notify \
  student-card-notify \
  student-renewal-notify \
  student-renewal-billing \
  asaas-reconcile \
  broadcast-opportunity \
  coverage-admin \
  create-wolfie-topup \
  create-student-account \
  create-teacher-account \
  create-commercial-account \
  desk-assistant \
  admin-update-subscription \
  create-asaas-subaccount \
  create-asaas-subscription \
  create-enrollment-pix \
  delete-student-account \
  generate-student-manual-pix \
  reconcile-ledger \
  send-whatsapp \
  whatsapp-wise-wolf \
  send-contract-confirmation \
  send-welcome-contract \
  process-outbox \
  notify-claim \
  school-admin \
  sync-payments \
  sync-plan-change-billing \
  sync-student-asaas \
  sync-subscription-status \
  tenant-settings-admin \
  whatsapp-evolution-proxy \
  reconcile-whatsapp-webhooks \
  whatsapp-lead-notification \
  whatsapp-hr-welcome \
  wolfie-lesson-track \
  transfer-teacher-pay \
  update-student-billing-method; do
  wait_for_http_status 401 "autenticação de $protected_function" \
    -X POST "$api_url/functions/v1/$protected_function" \
    -H 'Content-Type: application/json' \
    --data '{}'
done
wait_for_http_status 401 "autenticação de documentos legais privados" \
  -X POST "$api_url/functions/v1/tenant-legal-assets" \
  -H 'Content-Type: application/json' \
  --data '{"action":"current"}'
wait_for_http_status 404 "consulta pública de branding sem tenant" \
  "$api_url/functions/v1/public-tenant-branding"
service_role_key="$(
  docker exec supabase-edge-functions sh -lc \
    'printf "%s" "${SUPABASE_SERVICE_ROLE_KEY:-}"'
)"
[[ "$service_role_key" =~ ^[A-Za-z0-9._-]{20,}$ ]]
for retired_service_function in \
  send-whatsapp \
  whatsapp-wise-wolf \
  send-contract-confirmation \
  process-outbox \
  sync-payments; do
  wait_for_service_http_status 410 "desativação de $retired_service_function" \
    -X POST "$api_url/functions/v1/$retired_service_function" \
    -H 'Content-Type: application/json' \
    --data '{}'
done
wait_for_service_http_status 200 "worker durável do webhook Asaas" \
  -X POST "$api_url/functions/v1/asaas-webhook" \
  -H 'Content-Type: application/json' \
  --data '{"operation":"drain","maxEvents":1}'
wait_for_service_http_status 200 "reconciliação idempotente do ledger" \
  -X POST "$api_url/functions/v1/reconcile-ledger" \
  -H 'Content-Type: application/json' \
  --data '{"batchSize":100}'
wait_for_service_http_status 200 "rotação segura dos webhooks WhatsApp" \
  -X POST "$api_url/functions/v1/reconcile-whatsapp-webhooks" \
  -H 'Content-Type: application/json' \
  --data '{"limit":100}'
whatsapp_webhook_auth_remaining='1'
for whatsapp_webhook_batch in {1..20}; do
  whatsapp_webhook_reconcile_body="$(
    curl -fsS --connect-timeout 5 --max-time 125 \
      --config <(
        printf 'header = "Authorization: Bearer %s"\nheader = "apikey: %s"\n' \
          "$service_role_key" "$service_role_key"
      ) \
      -X POST "$api_url/functions/v1/reconcile-whatsapp-webhooks" \
      -H 'Content-Type: application/json' \
      --data '{"limit":100}'
  )"
  printf '%s' "$whatsapp_webhook_reconcile_body" |
    jq -e '.ok == true and ((.failed | tonumber) == 0)' >/dev/null
  unset whatsapp_webhook_reconcile_body
  whatsapp_webhook_auth_remaining="$(
    docker exec -i supabase-db \
      psql -X -qAt -U supabase_admin -d postgres -v ON_ERROR_STOP=1 <<'SQL'
select pg_catalog.count(*)
  from public.whatsapp_instances as instance
 where instance.inbox_enabled is true
   and lower(pg_catalog.btrim(coalesce(instance.status, '')))
       in ('connected', 'open')
   and instance.webhook_auth_version < 3;
SQL
  )"
  [[ "$whatsapp_webhook_auth_remaining" =~ ^[0-9]+$ ]]
  if [[ "$whatsapp_webhook_auth_remaining" = '0' ]]; then
    break
  fi
done
[[ "$whatsapp_webhook_auth_remaining" = '0' ]]
unset whatsapp_webhook_auth_remaining whatsapp_webhook_batch
asaas_smoke_date="$(TZ=America/Sao_Paulo date +%F)"
[[ "$asaas_smoke_date" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]
service_http_status_once 200 "auditoria somente leitura do Asaas" \
  -X POST "$api_url/functions/v1/asaas-reconcile" \
  -H 'Content-Type: application/json' \
  --data "{\"windowStart\":\"$asaas_smoke_date\",\"windowEnd\":\"$asaas_smoke_date\"}"
asaas_connection_verified="$(
  docker exec -i supabase-db \
    psql -X -qAt -U supabase_admin -d postgres -v ON_ERROR_STOP=1 <<'SQL'
select pg_catalog.count(*)
  from private.tenant_integration_connections as connection
 where connection.tenant_id = 'school-wise-wolf'
   and connection.provider = 'asaas'
   and connection.mode = 'PLATFORM_MANAGED_ROOT'
   and connection.status = 'healthy'
   and connection.last_verified_at >= now() - interval '15 minutes';
SQL
)"
[[ "$asaas_connection_verified" = '1' ]]
unset asaas_connection_verified
wait_for_service_http_status 200 "fulfillment autenticado sem fixture existente" \
  -X POST "$api_url/functions/v1/process-hub-fulfillment" \
  -H 'Content-Type: application/json' \
  --data '{"checkoutId":"00000000-0000-4000-8000-000000000000","limit":1}'
wait_for_service_http_status 403 "bloqueio de service role em notify-claim" \
  -X POST "$api_url/functions/v1/notify-claim" \
  -H 'Content-Type: application/json' \
  --data '{}'
wait_for_service_http_status 403 "cancelamento de cobrança exige direção autenticada" \
  -X POST "$api_url/functions/v1/cancel-prepaid-invoice" \
  -H 'Content-Type: application/json' \
  --data '{}'
service_http_status_once 200 "fila de reserva em testMode sem consultas ou efeitos" \
  -X POST "$api_url/functions/v1/monthly-reserve-notify" \
  -H 'Content-Type: application/json' \
  --data '{"sweep":true,"testMode":true}'
service_http_status_once 200 "aviso de cartão em testMode sem consultas ou efeitos" \
  -X POST "$api_url/functions/v1/student-card-notify" \
  -H 'Content-Type: application/json' \
  --data '{"sweep":true,"testMode":true}'
unset service_role_key
wait_for_http_status 400 "validação pública de indicação" \
  -X POST "$api_url/functions/v1/referral-welcome" \
  -H 'Content-Type: application/json' \
  --data '{}'
for service_cron in sdr-followups funnel-sweeper care-sweeper post-trial-pipeline; do
  wait_for_http_status 403 "service role de $service_cron" \
    -X POST "$api_url/functions/v1/$service_cron" \
    -H 'Content-Type: application/json' \
    --data '{}'
done
for protected_emitter in dre-report payment-split-notify weekly-director-digest; do
  wait_for_http_status 401 "autenticação de $protected_emitter" \
    -X POST "$api_url/functions/v1/$protected_emitter" \
    -H 'Content-Type: application/json' \
    --data '{}'
done
wait_for_http_status 403 "token do WhatsApp inbound" \
  -X POST "$api_url/functions/v1/whatsapp-inbound" \
  -H 'Content-Type: application/json' \
  --data '{}'
for protected_ai in \
  whatsapp-crm-lead-notif school-ai-team school-ai-digest wolfie-eval \
  hr-ai-screening; do
  wait_for_http_status 401 "autenticação de $protected_ai" \
    -X POST "$api_url/functions/v1/$protected_ai" \
    -H 'Content-Type: application/json' \
    --data '{}'
done
wait_for_http_status 426 "upgrade WebSocket do Wolfie Live" \
  "$api_url/functions/v1/wolfie-live-proxy"

[[ ! -e "$current_marker_tmp" && ! -L "$current_marker_tmp" ]]
printf '%s\n' "$release_id" > "$current_marker_tmp"
mv -f -- "$current_marker_tmp" "$current_marker"
current_marker_swapped=1
write_activation_state active
trap - ERR
echo "Release ativa: $release_id"
echo "Backup reversível: $backup_dir"
REMOTE

if [[ "$activation_status" -ne 0 ]]; then
  activation_failure_state="unknown"
  read_activation_failure_state() {
    ssh -o BatchMode=yes "$DEPLOY_SSH_HOST" bash -s -- \
      "$DEPLOY_RELEASES_DIR" "$DEPLOY_BACKUPS_DIR" "$release_id" \
      "$expected_current_release" <<'REMOTE_STATUS'
set -Eeuo pipefail
releases_dir=$1
backups_dir=$2
release_id=$3
expected_current_release=$4
for remote_path in "$releases_dir" "$backups_dir"; do
  [[ "$remote_path" =~ ^/opt/wisewolf/[A-Za-z0-9._/-]+$ ]]
  [[ "$remote_path" != *".."* && "$remote_path" != *"//"* ]]
done
[[ "$release_id" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]
[[ "$expected_current_release" = "none" ||
  "$expected_current_release" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]
failure_marker="$backups_dir/release-$release_id/POST_COMMIT_FAILURE"
if [[ -f "$failure_marker" && ! -L "$failure_marker" ]] &&
  grep -Fxq -- "post_commit_validation_failed:$release_id" "$failure_marker"; then
  printf 'postcommit'
  exit 0
fi
activation_state_file="$backups_dir/release-$release_id/ACTIVATION_STATE"
if [[ -f "$activation_state_file" && ! -L "$activation_state_file" ]]; then
  IFS= read -r activation_state < "$activation_state_file"
  activation_phase="${activation_state%%:*}"
  activation_state_release_id="${activation_state#*:}"
  [[ "$activation_state_release_id" = "$release_id" ]]
  case "$activation_phase" in
    active | database_committed | post_commit_failed)
      printf 'postcommit'
      exit 0
      ;;
    rolled_back)
      printf 'rolledback'
      exit 0
      ;;
    prepared | code_staged | database_transaction_started | database_commit_unknown | rollback_failed)
      printf 'unresolved:%s' "$activation_phase"
      exit 0
      ;;
    *) exit 1 ;;
  esac
fi
current_marker="$releases_dir/current"
if [[ ! -e "$current_marker" && ! -L "$current_marker" &&
  "$expected_current_release" = "none" ]]; then
  printf 'unchanged'
  exit 0
fi
[[ -f "$current_marker" && ! -L "$current_marker" ]]
IFS= read -r active_release < "$current_marker"
[[ "$active_release" =~ ^[0-9]{8}T[0-9]{6}Z-[a-f0-9]{7,12}$ ]]
printf 'active:%s' "$active_release"
REMOTE_STATUS
  }
  if activation_failure_state="$(read_activation_failure_state)"; then
    :
  fi

  if [[ "$activation_failure_state" = "postcommit" ||
    "$activation_failure_state" = "active:$release_id" ]]; then
    echo "ERRO: falha após o commit; a nova release permaneceu ativa para manter compatibilidade com o banco." >&2
    if [[ "$DEPLOY_PRESERVE_REMOTE_FUNCTIONS" != "1" ]]; then
      update_published_function_manifest "$DEPLOY_SSH_HOST" "$DEPLOY_FUNCTIONS_DIR" ||
        echo "AVISO: não consegui atualizar o manifesto das functions mantidas ativas." >&2
    fi
  elif [[ "$activation_failure_state" = "rolledback" ||
    "$activation_failure_state" = "unchanged" ||
    "$activation_failure_state" = active:* ]]; then
    echo "ERRO: ativação falhou antes do commit; o estado anterior permaneceu ativo ou foi restaurado." >&2
  elif [[ "$activation_failure_state" = unresolved:* ]]; then
    echo "ERRO CRÍTICO: a ativação terminou no estado '${activation_failure_state#unresolved:}'; os serviços e o banco precisam de reconciliação manual antes de outro release." >&2
  else
    echo "ERRO CRÍTICO: não foi possível confirmar o estado remoto; não inicie outro release antes da verificação manual." >&2
  fi
  exit "$activation_status"
fi

echo "Deploy concluído: $release_id"

# Linha de base para o PRÓXIMO release. Vem do que de fato ficou no servidor, não
# do que julgamos ter enviado — é o que transforma hotfix por `scp` em erro
# visível na próxima publicação, em vez de perda silenciosa.
if [[ "$DEPLOY_PRESERVE_REMOTE_FUNCTIONS" != "1" ]]; then
  update_published_function_manifest "$DEPLOY_SSH_HOST" "$DEPLOY_FUNCTIONS_DIR" ||
    echo "AVISO: não consegui gravar o manifesto de functions; o próximo release avisará que não tem linha de base." >&2
fi
