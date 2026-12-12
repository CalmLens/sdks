# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f discord/Dockerfile -t calmlens-discord .
FROM oven/bun:1-alpine
WORKDIR /app
COPY chat-kit /app/chat-kit
COPY discord/package.json discord/bun.lock /app/discord/
WORKDIR /app/discord
RUN bun install --frozen-lockfile --production
COPY discord/src /app/discord/src
ENV NODE_ENV=production
USER bun
CMD ["bun", "src/server.ts"]
