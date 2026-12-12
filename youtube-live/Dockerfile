# Build from the sdks repository root, which holds the shared chat-kit and live-chat packages:
#   docker build -f youtube-live/Dockerfile -t calmlens-youtube-live .
# or, from this folder, `docker compose up -d`.
FROM oven/bun:1-alpine
WORKDIR /app
COPY chat-kit /app/chat-kit
COPY live-chat /app/live-chat
COPY youtube-live/package.json youtube-live/bun.lock /app/youtube-live/
WORKDIR /app/youtube-live
RUN bun install --frozen-lockfile --production
COPY youtube-live/src /app/youtube-live/src
RUN mkdir -p /data && chown bun:bun /data
ENV NODE_ENV=production YOUTUBE_TOKEN_FILE=/data/youtube-tokens.json
VOLUME /data
USER bun
CMD ["bun", "src/main.ts"]
