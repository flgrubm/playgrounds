# Hosts

A built playgrounds directory holds no base and no host's syntax. You say where it is served
and for which host, and the `playgrounds` command renders the response headers it needs
(docs/plan.md D68). Why headers at all: the sandbox frames must carry a policy of their own
(`frame/<policy>/`, one each), and the page's policy must not replace it.

```sh
playgrounds headers dist/playgrounds --base /playgrounds/ --for cloudflare
playgrounds verify dist --base /playgrounds/ --for cloudflare
```

`--for` is `cloudflare`, `netlify`, `nginx` or `caddy`. `verify` reads the site as the host
would serve it and fails on a frame with no policy or two, a page policy that lacks
`frame-src 'self'` or `connect-src 'self'`, a missing blob, and a rule the host would refuse
(too many, too long, or the reserved header name). The Astro integration and
`checks.playgrounds-site` run it for you.

Two options change what the frames' headers say:

- `--frame-ancestors '<sources>'` sets who may embed a frame (default `'self'`).
- `--x-frame-options keep|detach`: `keep` (default) leaves the site's own
  `X-Frame-Options` on the frames, which refuses a frame embedded from another origin;
  `detach` removes it there, so `frame-ancestors` decides.

## Cloudflare and Netlify

Both read a `_headers` file in the published directory: `headers/_headers`, or the file the
integration appends to the site's. The frames' rules come after the site's `/*` rule, remove
the site's policy with `!` and set their own. Cloudflare Workers static assets refuse a file
over 25 MiB; the build splits larger ones (protocol §1).

On Cloudflare, **one console error per page** appears under a strict policy: Cloudflare's bot
detection injects an inline script, which `script-src 'self'` refuses. Nothing breaks. To
remove it, turn off JavaScript detections: Security, Settings, then the edit icon for
"JS detections" (not possible with Bot Fight Mode). A nonce in a `<meta>` policy does not
help; Cloudflare reads only the header.

## nginx

`headers/nginx.conf` has one `location` per frame policy; include it in the `server` block that
serves the directory. With `precompress = true` it serves `<file>.br` (ngx_brotli).

## Caddy

`headers/Caddyfile` is a snippet for the site block. Caddy cannot defer a deletion, so with
`--x-frame-options detach` the frames' `-X-Frame-Options` runs before the site's own header:
set the site's `X-Frame-Options` outside the frame paths.

## A remote behind the proxy

A site that runs engines on a remote (`docs/remote.md`) proxies one path to it. The rules
for every host: upgrade the WebSocket, **drop `Cookie`**, set `X-Forwarded-For` to the client's
address as the proxy saw it (never what the client sent), do not buffer, and time out reads only
after more than the remote's 25 s ping. List the proxy in the remote's `--trusted-proxy`.

nginx:

```nginx
location /remote/ {
  proxy_pass http://127.0.0.1:8081/;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header Cookie "";
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_buffering off;
  proxy_read_timeout 120s;
  proxy_send_timeout 120s;
}
```

Caddy, which upgrades WebSockets by itself and sets `X-Forwarded-For` from the connection
(add `trusted_proxies` to the site's `servers` only when another proxy is in front of Caddy):

```caddyfile
handle_path /remote/* {
  reverse_proxy 127.0.0.1:8081 {
    header_up -Cookie
    flush_interval -1
    transport http {
      read_timeout 120s
    }
  }
}
```

Cloudflare and Netlify static hosting cannot run a remote: put it on a machine of your own
and give the page its `wss://` URL.

## Deploying

A visitor must never see an `index.json` that names a file the host does not have yet. Copy in
two steps:

1. Copy everything content-addressed: `blobs/`, `frame/`, `packages/` and `element/`. These
   names never change meaning, so a copy can run beside the live site.
2. Then copy `index.json`, `headers.json` and `headers/`, and the pages that use them.

The same order serves a rollback.
