# Build from the repository root.
FROM node:24-slim
WORKDIR /srv
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w apps/api
COPY apps/api apps/api
RUN npm run build -w apps/api && npm prune --omit=dev -w apps/api
WORKDIR /srv/apps/api
ENV NODE_ENV=production
USER node
CMD ["sh", "-c", "node dist/src/db/migrate.js && node dist/src/main.js"]
