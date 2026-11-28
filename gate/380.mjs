export const issue = 380;
export const clauses = [
  "a reader never gets a partial config file while Den rewrites it",
  "the write leaves no temp file beside the config file",
];
export const timeoutMs = 120000;
const SAVES = 150;
const DIR = "config/local";
const FILE = `${DIR}/user.yml`;

export async function setup(ctx) {
  const now = await ctx.api("/api/settings");
  return { language: typeof now?.language === "string" ? now.language : "en" };
}

export async function run(ctx, s) {
  const save = () =>
    ctx.fetch("/api/settings", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ language: s.language }),
    });
  const before = ctx.listBed(DIR);
  await save();
  const whole = ctx.readBed(FILE);
  if (whole === null) return { ...s, read: false };
  let reads = 0;
  const torn = [];
  let done = false;
  const reader = (async () => {
    while (!done) {
      const t = ctx.readBed(FILE) ?? "<gone>";
      reads++;
      if (t !== whole)
        torn.push(
          torn.length < 5 ? { len: t.length, head: t.slice(0, 24) } : null,
        );
      await new Promise((r) => setImmediate(r));
    }
  })();
  let saved = 0;
  let refused = null;
  for (let i = 0; i < SAVES; i++) {
    const r = await save();
    if (r.status === 200) saved++;
    else
      refused ??= {
        status: r.status,
        body: String(r.body ?? "").slice(0, 200),
      };
  }
  done = true;
  await reader;
  await ctx.sleep(500);
  const after = ctx.listBed(DIR);
  const left =
    before && after ? after.filter((f) => !before.includes(f)) : null;
  return {
    ...s,
    read: true,
    size: whole.length,
    saves: saved,
    reads,
    torn: torn.length,
    tornSample: torn.filter(Boolean),
    refused,
    left,
  };
}

export function expect(r) {
  if (r.read && r.saves === 0) {
    const detail = `no save of user.yml was taken (${JSON.stringify(r.refused)}), so nothing was measured`;
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: "needs-settings-save",
      detail,
    }));
  }
  return [
    r.read
      ? {
          clause: clauses[0],
          ok: r.saves === SAVES && r.reads > 0 && r.torn === 0,
          detail: `${r.saves}/${SAVES} saves of user.yml (${r.size} bytes), ${r.reads} reads, ${r.torn} not whole ${JSON.stringify(r.tornSample)}${r.refused ? `; first refusal ${JSON.stringify(r.refused)}` : ""}`,
        }
      : {
          clause: clauses[0],
          ok: null,
          skip: "needs-bed-file",
          detail: `ctx.readBed("${FILE}") gave nothing`,
        },
    r.left
      ? {
          clause: clauses[1],
          ok: r.left.length === 0,
          detail: r.left.length
            ? `new beside it: ${r.left.join(", ")}`
            : `no new name in ${DIR} after ${r.saves} saves`,
        }
      : {
          clause: clauses[1],
          ok: null,
          skip: "needs-bed-dir-listing",
          detail: `ctx.listBed("${DIR}") gave nothing`,
        },
  ];
}
