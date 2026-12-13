# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f integrations/stream-chat/Dockerfile -t calmlens-stream-chat .
FROM oven/bun:1-alpine
WORKDIR /app
COPY integrations/chat-kit /app/integrations/chat-kit
COPY integrations/stream-chat/package.json integrations/stream-chat/bun.lock /app/integrations/stream-chat/
WORKDIR /app/integrations/stream-chat
RUN bun install --frozen-lockfile --production
COPY integrations/stream-chat/src /app/integrations/stream-chat/src
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER bun
CMD ["bun", "src/server.ts"]
