# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f stream-chat/Dockerfile -t calmlens-stream-chat .
FROM oven/bun:1-alpine
WORKDIR /app
COPY chat-kit /app/chat-kit
COPY stream-chat/package.json stream-chat/bun.lock /app/stream-chat/
WORKDIR /app/stream-chat
RUN bun install --frozen-lockfile --production
COPY stream-chat/src /app/stream-chat/src
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER bun
CMD ["bun", "src/server.ts"]
