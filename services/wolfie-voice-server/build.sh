#!/usr/bin/env bash
# Empacota o servidor de voz num arquivo só (dist/server.mjs), com o ws dentro.
set -euo pipefail
cd "$(dirname "$0")/../.."
npx esbuild services/wolfie-voice-server/server.ts --bundle --platform=node --target=node22 --format=esm \
  --external:bufferutil --external:utf-8-validate \
  --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" \
  --outfile=services/wolfie-voice-server/dist/server.mjs
