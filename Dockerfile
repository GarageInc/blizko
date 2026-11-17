FROM node:24-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build:node

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 BLIZKO_DATA_DIR=/var/lib/blizko
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/drizzle ./drizzle
COPY --from=builder --chown=node:node /app/deploy ./deploy
COPY --from=builder --chown=node:node /app/lib/runtime ./lib/runtime
COPY --from=builder --chown=node:node /app/lib/server ./lib/server
# Standalone tracing cannot see the optional operational CLI entry point.
COPY --from=builder --chown=node:node /app/node_modules/nodemailer ./node_modules/nodemailer
RUN mkdir -p /var/lib/blizko /app/.next/cache && chown -R node:node /var/lib/blizko /app/.next/cache
USER node
EXPOSE 3000
CMD ["node", "deploy/start.mjs"]
