#!/usr/bin/env bash
# Empacota o visualizador num arquivo só (dist/server.mjs). O sharp (nativo) fica de fora e é instalado na imagem.
set -euo pipefail
cd "$(dirname "$0")/../.."
npx esbuild services/hub-library-viewer/server.ts --bundle --platform=node --target=node22 --format=esm \
  --external:sharp \
  --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" \
  --outfile=services/hub-library-viewer/dist/server.mjs
