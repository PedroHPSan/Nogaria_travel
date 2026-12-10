#!/usr/bin/env bash
# Typecheck das Edge Functions (Deno) — o `tsc -b` do build não enxerga
# supabase/functions/, então um erro de tipo ali só aparecia no deploy.
#
# --node-modules-dir=none: sem ela o Deno tenta resolver `npm:` (ex.:
# @supabase/realtime-js) contra o node_modules do Vite e falha.
# --no-lock: não gera deno.lock na raiz (artefato que ninguém versiona).

set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v deno >/dev/null 2>&1; then
  echo 'deno não encontrado — instale (brew install deno) para checar as Edge Functions.' >&2
  exit 1
fi

shopt -s nullglob
ENTRYPOINTS=(supabase/functions/*/index.ts)
if ((${#ENTRYPOINTS[@]} == 0)); then
  echo 'Nenhuma Edge Function encontrada em supabase/functions/*/index.ts.' >&2
  exit 1
fi

deno check --node-modules-dir=none --no-lock "${ENTRYPOINTS[@]}"
