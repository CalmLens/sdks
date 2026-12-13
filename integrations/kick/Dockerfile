# Build from the sdks repository root, which holds the shared chat-kit and live-chat packages:
#   docker build -f integrations/kick/Dockerfile -t calmlens-kick .
# or, from this folder, `docker compose up -d`.
FROM oven/bun:1-alpine
WORKDIR /app
COPY integrations/chat-kit /app/integrations/chat-kit
COPY integrations/live-chat /app/integrations/live-chat
COPY integrations/kick/package.json integrations/kick/bun.lock /app/integrations/kick/
WORKDIR /app/integrations/kick
RUN bun install --frozen-lockfile --production
COPY integrations/kick/src /app/integrations/kick/src
RUN mkdir -p /data && chown bun:bun /data
ENV NODE_ENV=production KICK_TOKEN_FILE=/data/kick-tokens.json PORT=3000
EXPOSE 3000
VOLUME /data
USER bun
CMD ["bun", "src/main.ts"]
