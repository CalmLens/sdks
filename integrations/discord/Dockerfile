# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f integrations/discord/Dockerfile -t calmlens-discord .
FROM oven/bun:1-alpine
WORKDIR /app
COPY integrations/chat-kit /app/integrations/chat-kit
COPY integrations/discord/package.json integrations/discord/bun.lock /app/integrations/discord/
WORKDIR /app/integrations/discord
RUN bun install --frozen-lockfile --production
COPY integrations/discord/src /app/integrations/discord/src
ENV NODE_ENV=production
USER bun
CMD ["bun", "src/server.ts"]
