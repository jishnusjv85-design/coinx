# One container: builds the React app, then runs the Node API which also serves it.
FROM node:22-alpine AS web
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM node:22-alpine
RUN apk add --no-cache python3 make g++   # for better-sqlite3 if no prebuilt binary
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/*.js ./
COPY --from=web /app/dist /app/dist
ENV NODE_ENV=production PORT=4000 WEB_DIST=/app/dist DB_FILE=/data/ryvexcoins.db UPLOAD_DIR=/data/uploads UV_THREADPOOL_SIZE=16
VOLUME /data
EXPOSE 4000
HEALTHCHECK CMD wget -qO- http://localhost:4000/api/health || exit 1
CMD ["node", "index.js"]
