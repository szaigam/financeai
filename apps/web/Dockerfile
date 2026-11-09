# Build from the repository root. API_URL is fixed at build time because rewrites compile into the build.
FROM node:24-slim
WORKDIR /srv
ARG API_URL=http://api:4000
ENV API_URL=$API_URL
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci -w apps/web
COPY apps/web apps/web
RUN npm run build -w apps/web
WORKDIR /srv/apps/web
ENV NODE_ENV=production
USER node
CMD ["npm", "run", "start"]
