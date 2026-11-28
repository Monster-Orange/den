# Edge

The org's edge: one Traefik container that terminates TLS and routes `<name>.<domain>` to local services and
to Den's own web server. This folder reads its config, renders its Traefik files, runs the container, and checks
the address Den gives people.

## Words

- **`EdgeConfig`**: the resolved `edge:` block of the Den config, with per-engineer overrides from user.yml (`readEdgeConfig`).
- **dynamic file**: the Traefik route file Den writes, `000-den.yml` in the edge state folder's `dynamic/`, which Traefik reloads by itself.
- **included config**: a distribution's own dynamic-config files (`edge.include`), copied in and read only for their `http.routers`.
- **TLS strategy**: how the edge gets certs, registered with kind `tls`: `none`, `mkcert` (own or existing local CA) or `files`.
- **edge proof**: 32 random bytes the edge adds to every request it forwards to Den (`x-den-edge-proof`); without it Den does not trust the forwarded client.
- **edge trust hold**: a marker file that stops Den trusting the edge's forwarded client until it is released.
- **access log**: Traefik's raw JSON request lines, swept every second into `edge-access.log` with tokens and listed paths masked.
- **exposure**: whether the edge is reachable beyond this machine, worked out once at start; then other clients must sign in.
- **address check**: proof that the address Den gives people answers as this Den, before Den prints, links or opens it (`checkAddress`).
- **port owner**: who holds a host port, a Docker container or a listening process, found read-only.
- **edge spec**: the container's image, ports, flags, mounts and networks, compared before and after `edge up`.
- **bridge listen**: on Linux, Den also listens on the Docker bridge gateway so the edge can reach it.

## Owns

- The edge state folder: `dynamic/000-den.yml`, the proof and its generation file, the trust hold file, the watch state and bridge state files.
- The raw access file `access/access.json` and the masked, rotated `edge-access.log`.
- Rendering Traefik config as pure functions (`render.ts`); `runtime.ts` does the Docker and file side effects.
- Starting, recreating and stopping the edge container (`edgeUp`, `edgeDown`) and watching its Docker events.
- The list of folders that hold edge secrets, for agents' deny rules (`edgeKeyDirs`).
- The command-line words about Den's address in each shipped language (`ADDRESS_WORDS`).

## Never does

- Never imports from `src/ui`: the CLI's edge and web commands and the server call into it.
- Never stops, edits or signals what holds a port; it only names it.
- Never edits another proxy's files: for nginx, Caddy or Traefik it only shows the route block to paste (`proxyRoutes`).
- Never writes included config files: they are parsed only.
- Never starts stacks itself: after `edge up` it asks `src/shared/stacks` to rejoin the running stacks to its networks.
- Never prints the proof value: only its file path.

## Entry points

- `src/shared/edge/config.ts`: `readEdgeConfig`, `readWebPort`, the edge config and the web UI's port.
- `src/shared/edge/up.ts`: `runEdgeUp`, bring the edge up and rejoin running stacks, as the CLI and Settings run it.
- `src/shared/edge/runtime.ts`: `edgeUp`, `edgeDown`, the container's side effects.
- `src/shared/edge/status.ts`: `edgeStatus`, read-only status for `edge status` and `/api/edge`.
- `src/shared/edge/address-check.ts`: `checkAddress`, `givenAddress`, prove the address before giving it out.
- `src/shared/edge/render.ts`: `edgeNames`, `routeUrl`, route names and URLs for stacks and doctor.
- `src/shared/edge/key-dirs.ts`: `edgeKeyDirs`, the secret folders agents are denied.
- `src/shared/edge/access-sweep.ts`: `sweepAccessLog`, the server's once-a-second log sweep.
