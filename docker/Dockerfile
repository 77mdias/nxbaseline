# Development only: production is a Worker, not an image.
FROM node:26-bookworm-slim
# workerd does not start without the system certificates.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable \
 && install -d -o node -g node /app
WORKDIR /app
USER node
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY --chown=node:node . .
EXPOSE 3000
CMD ["sh", "-c", "pnpm db:migrate && pnpm db:seed && exec pnpm dev"]
