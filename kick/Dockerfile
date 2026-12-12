# Build from the sdks repository root, which holds the shared chat-kit and live-chat packages:
#   docker build -f kick/Dockerfile -t calmlens-kick .
# or, from this folder, `docker compose up -d`.
FROM oven/bun:1-alpine
WORKDIR /app
COPY chat-kit /app/chat-kit
COPY live-chat /app/live-chat
COPY kick/package.json kick/bun.lock /app/kick/
WORKDIR /app/kick
RUN bun install --frozen-lockfile --production
COPY kick/src /app/kick/src
RUN mkdir -p /data && chown bun:bun /data
ENV NODE_ENV=production KICK_TOKEN_FILE=/data/kick-tokens.json PORT=3000
EXPOSE 3000
VOLUME /data
USER bun
CMD ["bun", "src/main.ts"]
