# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f integrations/telegram/Dockerfile -t calmlens-telegram .
FROM oven/bun:1-alpine
WORKDIR /app
COPY integrations/chat-kit /app/integrations/chat-kit
COPY integrations/telegram/package.json integrations/telegram/bun.lock /app/integrations/telegram/
WORKDIR /app/integrations/telegram
RUN bun install --frozen-lockfile --production
COPY integrations/telegram/src /app/integrations/telegram/src
ENV NODE_ENV=production
USER bun
CMD ["bun", "src/server.ts"]
