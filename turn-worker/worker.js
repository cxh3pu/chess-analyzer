// Hands out short-lived relay (TURN) credentials for online games.
//
// Runs as a free Cloudflare Worker. Your Cloudflare TURN key's API token stays
// here as a secret; browsers only ever get credentials that expire in a few
// hours. Set up: see README.md in this folder.
//
// Secrets / variables (Workers → Settings → Variables):
//   TURN_KEY_ID         the TURN key's id            (plain variable)
//   TURN_KEY_API_TOKEN  the TURN key's API token     (secret — encrypt it)
//   ALLOWED_ORIGINS     comma-separated sites allowed to ask, e.g.
//                       "https://cxh3pu.github.io,http://localhost:5180"

const TTL_SECONDS = 4 * 3600;

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") ?? "";
    const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const ok = allowed.includes(origin);
    const cors = {
      "Access-Control-Allow-Origin": ok ? origin : allowed[0] ?? "",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Cache-Control": "no-store",
      Vary: "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: cors });
    // Only the app's own pages get credentials (stops other sites from using your free allowance)
    if (!ok) return new Response("Forbidden", { status: 403, headers: cors });

    const base = `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials`;
    const init = {
      method: "POST",
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: TTL_SECONDS }),
    };
    // newer endpoint returns a ready-made iceServers list; fall back to the older one
    let res = await fetch(`${base}/generate-ice-servers`, init);
    if (res.status === 404) res = await fetch(`${base}/generate`, init);
    if (!res.ok) return new Response(`Relay provider error ${res.status}`, { status: 502, headers: cors });
    const data = await res.json();
    return Response.json({ iceServers: data.iceServers }, { headers: cors });
  },
};
