import { doctorChecks } from "./lib/read-json.mjs";
export const issue = 331;
export const clauses = [
  "doctor is quiet about edge.image on Den's default Traefik v3",
  "doctor warns when edge.image is a Traefik major below 3, naming the missing request ids and the default image",
  "doctor warns when edge.image is a tag Den can't read a version from, naming the default image",
];
export const timeoutMs = 300000;

function imageView(d) {
  const c = doctorChecks(d).find((x) => x?.id === "strategy:tls");
  return {
    code: d.code,
    status: c?.status ?? null,
    check: c?.code ?? null,
    image: c?.edgeImage ?? null,
    requestIds:
      typeof c?.requestIdsInLog === "boolean" ? c.requestIdsInLog : null,
    defaultImage: c?.defaultImage ?? null,
  };
}

const DEFAULT_IMAGE = /^traefik:v3\.\d+\.\d+$/;
const namesDefault = (v) => DEFAULT_IMAGE.test(String(v.defaultImage ?? ""));
const said = (v) =>
  `${v.status} ${v.check}, edgeImage ${v.image}, requestIdsInLog ${v.requestIds}, default ${v.defaultImage}`;

export async function setup() {
  return {};
}

export async function run(ctx) {
  const r = {};
  r.base = imageView(ctx.cli(["doctor", "--json"]));
  ctx.edge.swap({ image: "traefik:v2.11" });
  r.v2 = imageView(ctx.cli(["doctor", "--json"]));
  ctx.edge.swap({ image: "traefik:latest" });
  r.latest = imageView(ctx.cli(["doctor", "--json"]));
  return r;
}

export function expect(r) {
  return [
    {
      clause: clauses[0],
      ok: r.base.image === "v3",
      detail: said(r.base),
    },
    {
      clause: clauses[1],
      ok:
        r.v2.image === "old_major" &&
        r.v2.status === "warn" &&
        r.v2.requestIds === false &&
        namesDefault(r.v2),
      detail: said(r.v2),
    },
    {
      clause: clauses[2],
      ok:
        r.latest.image === "unknown" &&
        r.latest.status === "warn" &&
        namesDefault(r.latest),
      detail: said(r.latest),
    },
  ];
}

export async function teardown(ctx) {
  ctx.edge.restore();
}
