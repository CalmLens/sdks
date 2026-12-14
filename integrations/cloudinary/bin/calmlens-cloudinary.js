#!/usr/bin/env node
// calmlens-cloudinary   serves the integration on $PORT (default 8787); see the README for settings
import { configFromEnv, handlerFor, serve } from "../dist/index.js";

const port = Number(process.env.PORT || 8787);
serve(handlerFor(configFromEnv()), port);
process.stdout.write(`calmlens-cloudinary listening on port ${port}\n`);
