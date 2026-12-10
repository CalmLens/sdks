// Forwards http://127.0.0.1:<port> to a CalmLens API on this computer, for WordPress in Docker,
// which reaches this computer as host.docker.internal. A local development API may listen only on
// IPv6 (::1) and accept only `localhost` as its host, which a container can't reach directly:
//   bun api-relay.ts [port, 6119] [target, http://localhost:6110]
const port = Number(process.argv[2] ?? 6119);
const target = new URL(process.argv[3] ?? "http://localhost:6110");

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const url = new URL(request.url);
    const headers = new Headers(request.headers);
    headers.delete("host");
    const response = await fetch(new URL(url.pathname + url.search, target), {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
    });
    // fetch has decoded the body, so its encoding and length no longer apply.
    const responseHeaders = new Headers(response.headers);
    responseHeaders.delete("content-encoding");
    responseHeaders.delete("content-length");
    return new Response(response.body, { status: response.status, headers: responseHeaders });
  },
});
// biome-ignore lint/suspicious/noConsole: CLI output.
console.log(`Forwarding http://127.0.0.1:${port} to ${target.origin}`);
