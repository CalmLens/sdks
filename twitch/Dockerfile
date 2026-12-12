# Build from the sdks repository root, which holds the shared chat-kit and live-chat packages:
#   docker build -f twitch/Dockerfile -t calmlens-twitch .
# or, from this folder, `docker compose up -d`.
FROM oven/bun:1-alpine
WORKDIR /app
COPY chat-kit /app/chat-kit
COPY live-chat /app/live-chat
COPY twitch/package.json twitch/bun.lock /app/twitch/
WORKDIR /app/twitch
RUN bun install --frozen-lockfile --production
COPY twitch/src /app/twitch/src
RUN mkdir -p /data && chown bun:bun /data
ENV NODE_ENV=production TWITCH_TOKEN_FILE=/data/twitch-tokens.json
VOLUME /data
USER bun
CMD ["bun", "src/main.ts"]
