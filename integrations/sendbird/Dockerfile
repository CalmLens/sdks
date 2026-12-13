# Build from the sdks repository root, which holds the shared chat-kit package:
#   docker build -f integrations/sendbird/Dockerfile -t calmlens-sendbird .
FROM oven/bun:1-alpine
WORKDIR /app
COPY integrations/chat-kit /app/integrations/chat-kit
COPY integrations/sendbird/package.json integrations/sendbird/bun.lock /app/integrations/sendbird/
WORKDIR /app/integrations/sendbird
RUN bun install --frozen-lockfile --production
COPY integrations/sendbird/src /app/integrations/sendbird/src
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER bun
CMD ["bun", "src/server.ts"]
