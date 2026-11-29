FROM node:22-bookworm-slim
WORKDIR /app
COPY dist/server.mjs ./server.mjs
USER node
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
CMD ["node", "server.mjs"]
