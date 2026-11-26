FROM node:22-bookworm-slim AS build

WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --include=dev --no-audit

COPY . .
RUN DATABASE_URL="postgresql://build:build@127.0.0.1:5432/atlas" npx prisma generate \
  && npm run build

FROM build AS migrator
USER node
CMD ["./node_modules/.bin/prisma", "migrate", "deploy"]

FROM build AS runtime
RUN npm prune --omit=dev --no-audit \
  && rm -rf node_modules/prisma \
    node_modules/@prisma/config \
    node_modules/@prisma/engines \
    node_modules/@prisma/engines-version \
    node_modules/@prisma/fetch-engine \
    node_modules/@prisma/get-platform \
    prisma src test \
  && rm -f package.json package-lock.json prisma.config.ts \
  && printf '{"type":"module"}\n' > package.json \
  && mkdir -p /app/uploads/coa /app/uploads/purchase-invoices \
  && chown -R node:node /app/uploads

USER node
EXPOSE 3001

CMD ["node", "dist/src/main.js"]
