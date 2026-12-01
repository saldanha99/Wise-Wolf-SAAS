# Visualizador da Biblioteca do Hub (só leitura): poppler converte o PDF, sharp carimba cada página.
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends poppler-utils fonts-dejavu-core fontconfig \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN npm init -y >/dev/null && npm install --omit=dev sharp@0.34.4 && npm cache clean --force
COPY --chmod=644 dist/server.mjs ./server.mjs
RUN mkdir -p /data && chown node:node /data
USER node
ENV NODE_ENV=production PORT=8790 DATA_DIR=/data
EXPOSE 8790
CMD ["node", "server.mjs"]
