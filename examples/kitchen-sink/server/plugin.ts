// Runs the kitchen sink's `/api/*` handler inside Vite's dev and preview servers, so one command
// serves the app. The API key is read here, on the server, and never reaches the page's bundle.

import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream/promises";
import type { Connect, Plugin } from "vite";
import { createKitchenSinkApi } from "./api";

export const PORT = 6416;

class BodyTooLarge extends Error {}

const toRequest = async (request: IncomingMessage): Promise<Request> => {
  const chunks: Buffer[] = [];
  // Only small API messages belong on this route.
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 1024 * 1024) {
      request.resume();
      throw new BodyTooLarge();
    }
    chunks.push(chunk);
  }
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const headers = new Headers();
  for (const [name, value] of Object.entries(request.headers)) {
    if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
  }
  return new Request(`http://${request.headers.host ?? "localhost"}${request.url ?? "/"}`, {
    method: request.method,
    headers,
    body,
  });
};

const send = async (response: Response, to: ServerResponse) => {
  to.statusCode = response.status;
  response.headers.forEach((value, name) => {
    if (name !== "set-cookie") to.setHeader(name, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) to.setHeader("set-cookie", cookies);
  if (response.body) await pipeline(response.body, to);
  else to.end();
};

export const kitchenSinkServer = (): Plugin => {
  const handle = createKitchenSinkApi({
    apiKey: process.env.CALMLENS_API_KEY || undefined,
    projectId: process.env.CALMLENS_PROJECT_ID || undefined,
    apiUrl: process.env.CALMLENS_API_URL || undefined,
    cdnUrl: process.env.CALMLENS_CDN_URL || undefined,
    origin: process.env.KITCHEN_SINK_ORIGIN || `http://localhost:${PORT}`,
    testInputKey: process.env.CALMLENS_TEST_INPUT_KEY || undefined,
    webhookSecret: process.env.CALMLENS_WEBHOOK_SECRET || undefined,
  });
  const middleware: Connect.NextHandleFunction = (request, response, next) => {
    if (!request.url?.startsWith("/api/")) return next();
    toRequest(request)
      .then(handle)
      .then((result) => (result ? send(result, response) : next()))
      .catch((error: unknown) => {
        if (response.headersSent || response.destroyed) return response.destroy();
        if (error instanceof BodyTooLarge) {
          response.writeHead(413).end();
          return;
        }
        console.error(error);
        response.statusCode = 500;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ code: "server/error" }));
      });
  };
  return {
    name: "calmlens-kitchen-sink-server",
    configureServer: (server) => {
      server.middlewares.use(middleware);
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(middleware);
    },
  };
};
