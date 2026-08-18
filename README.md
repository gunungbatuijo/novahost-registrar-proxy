# NovaHost Registrar Proxy (Deno Deploy)

A lightweight Deno Deploy proxy that forwards registrar API calls to
**Dijaminmurah** (`https://cpdomain.dijaminmurah.com`) over a stable IPv4
egress. Base44 backend functions egress over IPv6, which Dijaminmurah's IP
whitelist cannot accept — this proxy bridges that gap.

## Deploy

1. Create a new project on [Deno Deploy](https://deno.com/deploy) and link it
   to **this GitHub repo** (select `main.ts` as the entry point).
2. In the Deno Deploy project settings, add an environment variable:
   - `PROXY_TOKEN` = a long random string (e.g. `openssl rand -hex 32`)
3. (Optional) `PROXY_TARGET` defaults to `https://cpdomain.dijaminmurah.com`.
4. In **Base44 → Settings → Secrets**, set:
   - `RESELLERCLUB_PROXY_URL` = `https://<your-deno-project>.deno.dev`
   - `RESELLERCLUB_PROXY_TOKEN` = the same `PROXY_TOKEN` value
5. In the **Dijaminmurah** control panel → Settings → API, whitelist the IPv4
   returned by visiting:
   ```
   https://<your-deno-project>.deno.dev/__ip
   ```

## Endpoints

- `GET /` — health check (returns `ok`)
- `GET /__ip` — returns `{"ip":"<proxy-ipv4>"}` (for whitelisting)
- All other paths — forwarded to Dijaminmurah with your `X-Proxy-Token` header.

## Per-request target override

Send header `X-Override-Target: https://cpdomain.dijaminmurah.com` (or
`https://httpapi.com`) to forward to a different upstream origin without
changing `PROXY_TARGET`.
