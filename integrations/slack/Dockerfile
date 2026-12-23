# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f integrations/slack/Dockerfile -t calmlens-slack .
FROM oven/bun:1-alpine
WORKDIR /app
COPY integrations/chat-kit /app/integrations/chat-kit
COPY integrations/slack/package.json integrations/slack/bun.lock /app/integrations/slack/
WORKDIR /app/integrations/slack
RUN bun install --frozen-lockfile --production
COPY integrations/slack/src /app/integrations/slack/src
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER bun
CMD ["bun", "src/server.ts"]
