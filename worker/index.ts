import event from "../config/event.json";
import app from "./app";
import { type PlatformEnv, withEvent } from "./env";

/** Cloudflare entry point. The Docker one is server/index.ts. */
export default {
  fetch: (req, env, ctx) => app.fetch(req, withEvent(env, event), ctx),
} satisfies ExportedHandler<PlatformEnv>;
