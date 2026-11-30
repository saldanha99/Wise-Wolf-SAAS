FROM node:22-bookworm-slim
WORKDIR /app
COPY dist/server.mjs ./server.mjs
USER node
ENV NODE_ENV=production PORT=8788
EXPOSE 8788
CMD ["node", "server.mjs"]
