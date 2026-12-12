# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f telegram/Dockerfile -t calmlens-telegram .
FROM oven/bun:1-alpine
WORKDIR /app
COPY chat-kit /app/chat-kit
COPY telegram/package.json telegram/bun.lock /app/telegram/
WORKDIR /app/telegram
RUN bun install --frozen-lockfile --production
COPY telegram/src /app/telegram/src
ENV NODE_ENV=production
USER bun
CMD ["bun", "src/server.ts"]
