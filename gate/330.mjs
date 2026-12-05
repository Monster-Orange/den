export const issue = 330;
export const clauses = [
  "edge up says the access log runs without request ids on traefik:v2.11",
  "the v2.11 edge starts with no --tracing flags and stays up",
  "the page answers through the v2.11 edge",
];
export const matrix = { browsers: ["chromium", "webkit"], widths: [1280] };
export const timeoutMs = 120000;

export async function setup(ctx) {
  const up = ctx.edge.swap({ image: "traefik:v2.11", accessLog: true });
  await ctx.sleep(30000);
  const i = ctx.edge.inspect();
  return {
    up: up.all,
    image: i.image,
    status: i.status,
    restarts: i.restarts,
    tracing: i.args.filter((a) => /tracing/.test(a)).length,
    access: i.args.filter((a) => /accesslog/.test(a)).length,
  };
}

export async function run(ctx, s) {
  const resp = await ctx.goto(ctx.page, "/agents");
  await ctx.shot(`v2-agents-${ctx.browser}`);
  return { ...s, http: resp?.status() ?? null };
}

const TAG = /^edge: (\S+) image=(\S+) version=(\S+)$/;

const tagsOf = (up) =>
  String(up ?? "")
    .split("\n")
    .map((l) => TAG.exec(l.trim()))
    .filter(Boolean)
    .map(([, code, image, version]) => ({ code, image, version }));

export function expect(cells) {
  const r = cells[0].result;
  const tags = tagsOf(r.up);
  return [
    {
      clause: clauses[0],
      ok: tags.some(
        (t) =>
          t.code === "access_log_no_request_ids" &&
          t.image === "traefik:v2.11" &&
          t.version === "old_major",
      ),
      detail: tags.length ? JSON.stringify(tags) : "no tagged notice",
    },
    {
      clause: clauses[1],
      ok:
        r.image === "traefik:v2.11" &&
        r.status === "running" &&
        r.restarts === 0 &&
        r.tracing === 0 &&
        r.access > 0,
      detail: `${r.image} ${r.status}, restarts ${r.restarts} after 30 s, tracing args ${r.tracing}, accesslog args ${r.access}`,
    },
    {
      clause: clauses[2],
      ok: cells.every((c) => c.result.http === 200),
      detail: cells.map((c) => `${c.cell.browser} ${c.result.http}`).join(", "),
      evidence: cells.map((c) => `v2-agents-${c.cell.browser}.png`),
    },
  ];
}

export async function teardown(ctx) {
  ctx.edge.restore();
}
