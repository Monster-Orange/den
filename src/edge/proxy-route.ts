
export const PROXIES = ["nginx", "caddy", "traefik"] as const;
export type ProxyKind = (typeof PROXIES)[number];

export function isProxyKind(v: unknown): v is ProxyKind {
  return typeof v === "string" && (PROXIES as readonly string[]).includes(v);
}

export interface RouteTarget {
  host: string;
  listen: number;
  upstreamHost: string;
  upstreamPort: number;
  name: string;
}

export function upstreamHostFor(kind: "container" | "process" | null): string {
  return kind === "process" ? "127.0.0.1" : "host.docker.internal";
}

function nginx(t: RouteTarget): string {
  return [
    "server {",
    `  listen ${t.listen};`,
    `  server_name ${t.host};`,
    "  location / {",
    `    proxy_pass http://${t.upstreamHost}:${t.upstreamPort};`,
    "    proxy_http_version 1.1;",
    "    proxy_set_header Host $host;",
    "    proxy_set_header Upgrade $http_upgrade;",
    '    proxy_set_header Connection "upgrade";',
    "  }",
    "}",
  ].join("\n");
}

function caddy(t: RouteTarget): string {
  const site =
    t.listen === 80 ? `http://${t.host}` : `http://${t.host}:${t.listen}`;
  return [
    `${site} {`,
    `  reverse_proxy ${t.upstreamHost}:${t.upstreamPort}`,
    "}",
  ].join("\n");
}

function traefik(t: RouteTarget): string {
  return [
    "http:",
    "  routers:",
    `    ${t.name}:`,
    `      rule: "Host(\`${t.host}\`)"`,
    `      service: ${t.name}`,
    "  services:",
    `    ${t.name}:`,
    "      loadBalancer:",
    "        servers:",
    `          - url: "http://${t.upstreamHost}:${t.upstreamPort}"`,
  ].join("\n");
}

export function proxyRoute(kind: ProxyKind, t: RouteTarget): string {
  return kind === "nginx" ? nginx(t) : kind === "caddy" ? caddy(t) : traefik(t);
}

export function proxyRoutes(t: RouteTarget): Record<ProxyKind, string> {
  return { nginx: nginx(t), caddy: caddy(t), traefik: traefik(t) };
}

export function proxyKindOf(owner: string | null | undefined): ProxyKind {
  const o = String(owner ?? "").toLowerCase();
  if (o.includes("caddy")) return "caddy";
  if (o.includes("traefik")) return "traefik";
  return "nginx";
}
