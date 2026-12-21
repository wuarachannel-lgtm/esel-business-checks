// Minimal Cloudflare Worker entry. On eselweb.com the same module runs inside the site's worker.
import { atender } from "./inteligencia.js";

export default {
  async fetch(request, env, ctx) {
    return (await atender(request, env, ctx)) || new Response("Not found. See /api/v1", { status: 404 });
  },
};
