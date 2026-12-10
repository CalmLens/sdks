// Runs the news server's `/api/*` handler inside Vite's dev and preview servers, so one command
// serves the site. The API key is read here, on the server, and never reaches the page's bundle.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect, Plugin } from "vite";
import { createNewsApi } from "./api";

export const PORT = 6415;

const toRequest = async (request: IncomingMessage): Promise<Request> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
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
  to.end(Buffer.from(await response.arrayBuffer()));
};

export const newsServer = (): Plugin => {
  const handle = createNewsApi({
    apiKey: process.env.CALMLENS_API_KEY || undefined,
    projectId: process.env.CALMLENS_PROJECT_ID || undefined,
    siteId: process.env.CALMLENS_SITE_ID || undefined,
    apiUrl: process.env.CALMLENS_API_URL || undefined,
    siteOrigin: process.env.CALMNEWS_ORIGIN || `http://localhost:${PORT}`,
    testInputKey: process.env.CALMLENS_TEST_INPUT_KEY || undefined,
  });
  const middleware: Connect.NextHandleFunction = (request, response, next) => {
    if (!request.url?.startsWith("/api/")) return next();
    toRequest(request)
      .then(handle)
      .then((result) => (result ? send(result, response) : next()))
      .catch((error: unknown) => {
        console.error(error);
        response.statusCode = 500;
        response.setHeader("content-type", "application/json");
        response.end(JSON.stringify({ code: "server/error" }));
      });
  };
  return {
    name: "calmnews-server",
    configureServer: (server) => {
      server.middlewares.use(middleware);
    },
    configurePreviewServer: (server) => {
      server.middlewares.use(middleware);
    },
  };
};
