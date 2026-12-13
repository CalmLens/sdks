import { CalmLensServerClient } from "calmlens/server";
import { type CalmLensPluginConfig, defaultConfig, validateConfig } from "./config";
import { Moderator, type RejectError, type StrapiLike } from "./moderation";
import { handleWebhook } from "./webhook";

export type { CalmLensPluginConfig } from "./config";

type Strapi = StrapiLike & {
  config: { get(path: string): unknown };
};

const PLUGIN = "plugin::calmlens";

/** Strapi's `ValidationError`, which the admin and Content API show with its message. */
const reject: RejectError = (message, details) => {
  try {
    const { errors } = require("@strapi/utils") as {
      errors: { ValidationError: new (message: string, details: unknown) => Error };
    };
    return new errors.ValidationError(message, details);
  } catch {
    return Object.assign(new Error(message), { details });
  }
};

let moderator: Moderator | undefined;

/** The plugin's moderator, built from its configuration on first use. */
const moderatorFor = (strapi: Strapi): Moderator => {
  if (!moderator) {
    const config = strapi.config.get(PLUGIN) as CalmLensPluginConfig;
    const client = new CalmLensServerClient({
      apiKey: config.apiKey,
      projectId: config.projectId,
      ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}),
      ...(config.cdnBaseUrl ? { cdnBaseUrl: config.cdnBaseUrl } : {}),
    });
    moderator = new Moderator(strapi, client, config, reject);
  }
  return moderator;
};

interface KoaContext {
  request: { headers: Record<string, string | string[] | undefined>; body: unknown };
  status: number;
  body: unknown;
}

export default {
  config: { default: defaultConfig, validator: validateConfig },

  register({ strapi }: { strapi: Strapi }) {
    strapi.documents.use((context, next) => moderatorFor(strapi).middleware()(context, next));
  },

  bootstrap({ strapi }: { strapi: Strapi }) {
    const instance = moderatorFor(strapi);
    for (const uid of Object.keys(instance.config.contentTypes))
      if (!strapi.contentType(uid))
        strapi.log.warn(`calmlens: contentTypes names ${uid}, which this app doesn't have`);
  },

  destroy() {
    moderator = undefined;
  },

  routes: {
    "content-api": {
      type: "content-api",
      routes: [
        {
          method: "POST",
          path: "/webhook",
          handler: "webhook.receive",
          // CalmLens signs each delivery; the controller verifies the signature.
          config: { auth: false, policies: [], middlewares: [] },
        },
      ],
    },
  },

  controllers: {
    webhook: ({ strapi }: { strapi: Strapi }) => ({
      async receive(ctx: KoaContext) {
        const response = await handleWebhook(moderatorFor(strapi), ctx.request);
        ctx.status = response.status;
        ctx.body = response.body;
      },
    }),
  },
};
