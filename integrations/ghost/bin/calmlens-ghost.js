#!/usr/bin/env node
// calmlens-ghost           serves the integration on $PORT (default 8787)
// calmlens-ghost setup URL  creates the Ghost webhooks that send to URL, where it is served
import { configFromEnv, handlerFor, serve, setupWebhooks } from "../dist/index.js";

const [command, url] = process.argv.slice(2);
const config = configFromEnv();
if (command === "setup") {
  if (!url)
    throw new Error(
      "Pass the URL the integration is served at, such as https://calmlens-ghost.example.com",
    );
  const target = await setupWebhooks(config, url);
  process.stdout.write(`Ghost now sends published posts and pages to ${target}\n`);
} else if (command === undefined || command === "serve") {
  const port = Number(process.env.PORT || 8787);
  serve(handlerFor(config), port);
  process.stdout.write(`calmlens-ghost listening on port ${port}\n`);
} else {
  throw new Error(`Unknown command ${command}: use serve or setup`);
}
