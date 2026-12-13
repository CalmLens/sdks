# Build from the sdks repository root, which holds the shared chat-kit and live-chat packages:
#   docker build -f integrations/youtube-live/Dockerfile -t calmlens-youtube-live .
# or, from this folder, `docker compose up -d`.
FROM oven/bun:1-alpine
WORKDIR /app
COPY integrations/chat-kit /app/integrations/chat-kit
COPY integrations/live-chat /app/integrations/live-chat
COPY integrations/youtube-live/package.json integrations/youtube-live/bun.lock /app/integrations/youtube-live/
WORKDIR /app/integrations/youtube-live
RUN bun install --frozen-lockfile --production
COPY integrations/youtube-live/src /app/integrations/youtube-live/src
RUN mkdir -p /data && chown bun:bun /data
ENV NODE_ENV=production YOUTUBE_TOKEN_FILE=/data/youtube-tokens.json
VOLUME /data
USER bun
CMD ["bun", "src/main.ts"]
