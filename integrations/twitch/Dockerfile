# Build from the sdks repository root, which holds the shared chat-kit and live-chat packages:
#   docker build -f integrations/twitch/Dockerfile -t calmlens-twitch .
# or, from this folder, `docker compose up -d`.
FROM oven/bun:1-alpine
WORKDIR /app
COPY integrations/chat-kit /app/integrations/chat-kit
COPY integrations/live-chat /app/integrations/live-chat
COPY integrations/twitch/package.json integrations/twitch/bun.lock /app/integrations/twitch/
WORKDIR /app/integrations/twitch
RUN bun install --frozen-lockfile --production
COPY integrations/twitch/src /app/integrations/twitch/src
RUN mkdir -p /data && chown bun:bun /data
ENV NODE_ENV=production TWITCH_TOKEN_FILE=/data/twitch-tokens.json
VOLUME /data
USER bun
CMD ["bun", "src/main.ts"]
