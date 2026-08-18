/**
 * ResellerClub / Dijaminmurah proxy — Deno Deploy edition.
 *
 * Base44 backend functions egress over IPv6, which Dijaminmurah's IP whitelist
 * cannot accept. This proxy runs on Deno Deploy (IPv4 egress) and forwards
 * registrar API calls to Dijaminmurah's own host (no Cloudflare), so only the
 * proxy's stable IPv4 needs whitelisting at Dijaminmurah.
 *
 * Deploy on Deno Deploy:
 *   1. Create a Deno Deploy project linked to your GitHub repo with this file
 *      as the entry point (e.g. main.ts).
 *   2. Set env var:  PROXY_TOKEN = <a long random string>
 *   3. (Optional) PROXY_TARGET = https://cpdomain.dijaminmurah.com  (default)
 *   4. In Base44 → Settings → Secrets, set:
 *        RESELLERCLUB_PROXY_URL   = https://<your-deno-project>.deno.dev
 *        RESELLERCLUB_PROXY_TOKEN = <same PROXY_TOKEN>
 *   5. In Dijaminmurah control panel → Settings → API, whitelist the IPv4
 *      returned by GET https://<project>.deno.dev/__ip
 *
 * Per-request target override: send header
 *   X-Override-Target: https://cpdomain.dijaminmurah.com   (or https://httpapi.com)
 * to forward to a different upstream origin without changing PROXY_TARGET.
 */

const TOKEN = Deno.env.get("PROXY_TOKEN") ?? "";
const TARGET = Deno.env.get("PROXY_TARGET") ?? "https://cpdomain.dijaminmurah.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

// Origins the proxy is allowed to forward to (prevents open-redirect abuse).
const ALLOWED_TARGETS = new Set([
  "https://cpdomain.dijaminmurah.com",
  "https://httpapi.com",
]);

const drop = new Set([
  "host",
  "x-proxy-token",
  "x-override-target",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
]);

function resolveTarget(req: Request): URL | null {
  const override = req.headers.get("x-override-target");
  let origin = override || TARGET;
  if (override) {
    try {
      const o = new URL(override).origin;
      origin = ALLOWED_TARGETS.has(o) ? o : null;
    } catch {
      return null;
    }
  }
  if (!origin || !ALLOWED_TARGETS.has(new URL(origin).origin)) return null;
  return new URL(origin);
}

Deno.serve(async (req: Request): Promise<Response> => {
  const url = new URL(req.url);

  // Health check
  if (url.pathname === "/" && !url.search) {
    return new Response("ok", { headers: { "content-type": "text/plain" } });
  }

  // Report the proxy's own egress IP (for whitelisting at the registrar).
  if (url.pathname === "/__ip") {
    try {
      const r = await fetch("https://api.ipify.org?format=json");
      const ip = (await r.json())?.ip ?? null;
      return new Response(JSON.stringify({ ip }), {
        headers: { "content-type": "application/json" },
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
        status: 502,
        headers: { "content-type": "application/json" },
      });
    }
  }

  // Token guard
  if (TOKEN && req.headers.get("x-proxy-token") !== TOKEN) {
    return new Response(JSON.stringify({ error: "forbidden" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
  }

  const target = resolveTarget(req);
  if (!target) {
    return new Response(JSON.stringify({ error: "disallowed target" }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }

  try {
    const upstream = new URL(target.origin + url.pathname + url.search);

    const headers = new Headers();
    for (const [k, v] of req.headers.entries()) {
      if (drop.has(k.toLowerCase())) continue;
      headers.set(k, v);
    }
    headers.set("host", target.host);
    headers.set("user-agent", UA);
    if (!headers.has("accept")) {
      headers.set("accept", "application/json, text/plain, */*");
    }

    const init: RequestInit = { method: req.method, headers };
    if (req.method !== "GET" && req.method !== "HEAD") {
      init.body = await req.arrayBuffer();
    }

    const upstreamRes = await fetch(upstream.toString(), init);

    const buf = await upstreamRes.arrayBuffer();
    const respHeaders = new Headers();
    for (const [k, v] of upstreamRes.headers.entries()) {
      if (drop.has(k.toLowerCase())) continue;
      respHeaders.set(k, v);
    }
    return new Response(buf, { status: upstreamRes.status, headers: respHeaders });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "upstream error", details: String(e?.message ?? e) }),
      { status: 502, headers: { "content-type": "application/json" } },
    );
  }
});