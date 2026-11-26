#!/bin/bash
# Gera a capa (1ª página em webp) dos materiais aprovados que ainda não têm,
# sobe no bucket material-covers e grava pedagogical_materials.cover_path.
#
# Roda no Mac (precisa de pdftoppm e magick: brew install poppler imagemagick).
# A chave de serviço é lida NA VPS e nunca sai de lá: o PDF desce pelo ssh e a
# imagem sobe pelo ssh.
#
# Uso: scripts/ops/material-covers.sh [tenant] [host]
set -euo pipefail
TENANT=${1:-school-wise-wolf}
HOST=${2:-wisewolf-vps}
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

[[ "$TENANT" =~ ^[a-z0-9-]+$ ]] || { echo "tenant inválido" >&2; exit 2; }
command -v pdftoppm >/dev/null && command -v magick >/dev/null || { echo "instale poppler e imagemagick" >&2; exit 2; }

KEY_CMD="KEY=\$(grep '^SERVICE_ROLE_KEY=' /opt/wisewolf/supabase-docker/.env | cut -d= -f2-)"
STORAGE=http://127.0.0.1:8000/storage/v1

ssh -n "$HOST" "docker exec supabase-db psql -U postgres -At -F '|' -c \"select id, storage_object_path from public.pedagogical_materials where tenant_id = '$TENANT' and approval_status = 'APPROVED' and type = 'PDF' and storage_object_path is not null and cover_path is null\"" > "$WORK/todo"
echo "$(wc -l < "$WORK/todo" | tr -d ' ') materiais sem capa"

ok=0; fail=0
while IFS='|' read -r id path; do
  [[ -z "$id" ]] && continue
  if ssh -n "$HOST" "$KEY_CMD; curl -sf -H \"Authorization: Bearer \$KEY\" -H \"apikey: \$KEY\" '$STORAGE/object/materials/$path'" > "$WORK/m.pdf" \
     && pdftoppm -f 1 -l 1 -singlefile -scale-to 420 -jpeg "$WORK/m.pdf" "$WORK/m" 2>/dev/null \
     && magick "$WORK/m.jpg" -quality 72 "$WORK/m.webp" \
     && ssh "$HOST" "$KEY_CMD; curl -sf -X POST -H \"Authorization: Bearer \$KEY\" -H \"apikey: \$KEY\" -H 'x-upsert: true' -H 'Content-Type: image/webp' --data-binary @- '$STORAGE/object/material-covers/$TENANT/$id.webp' >/dev/null" < "$WORK/m.webp" \
     && ssh -n "$HOST" "docker exec supabase-db psql -U postgres -q -c \"update public.pedagogical_materials set cover_path = '$TENANT/$id.webp' where id = '$id'\""; then
    ok=$((ok + 1))
  else
    fail=$((fail + 1)); echo "falhou: $id" >&2
  fi
done < "$WORK/todo"
echo "capas geradas: $ok · falhas: $fail"
