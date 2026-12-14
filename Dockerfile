# Imagem única: compila a app web e arranca o servidor (API + tempo real + site).
FROM node:22-bookworm-slim AS web
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production TZ=Africa/Maputo DB_PATH=/data/salao.db PORT=3000
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci --omit=dev
COPY server/ ./
COPY --from=web /app/web/dist /app/web/dist
VOLUME /data
EXPOSE 3000
CMD ["sh", "-c", "node src/seed.js && node src/index.js"]
