# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f sendbird/Dockerfile -t calmlens-sendbird .
FROM oven/bun:1-alpine
WORKDIR /app
COPY chat-kit /app/chat-kit
COPY sendbird/package.json sendbird/bun.lock /app/sendbird/
WORKDIR /app/sendbird
RUN bun install --frozen-lockfile --production
COPY sendbird/src /app/sendbird/src
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER bun
CMD ["bun", "src/server.ts"]
