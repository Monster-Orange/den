import * as fs from "node:fs";
import * as path from "node:path";

export const issue = 3458;
export const clauses = [
  "a message to an idle agent with unsent words in its input box arrives once, over its socket, and nothing is typed or sent from the box",
  "a message to an idle agent arrives after a draft was typed and cleared, with grey suggested text on the line",
  "a message to an idle agent arrives after a slash command that has ended",
];
export const items = [3458, 2976];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const timeoutMs = 600000;

const ID = "gate-3458-idle";
const ARRIVE_MS = 75000;
const SETTLE_MS = 5000;
const DRAW_MS = 15000;
const SHOWN_MS = 1000;
const WATCH_MS = 30000;
const WORDS = "run the tests";
const SUGGESTED = "commit this change";
const DRAFT = "zq";

const RULE = "─".repeat(40);
export const boxed = (line) =>
  `\x1b[2J\x1b[H${RULE}\r\n  ${line}\r\n${RULE}\r\n  ? for shortcuts\x1b[1;1H`;
export const faint = (text) => `\x1b[2m${text}\x1b[22m`;
export const SCREENS = {
  words: boxed(WORDS),
  suggested: boxed(faint(SUGGESTED)),
  empty: boxed(""),
};

const parse = (t) => {
  try {
    return t ? JSON.parse(t) : null;
  } catch {
    return null;
  }
};

function records(ctx) {
  const file = ctx.transcriptPath(ID);
  if (!file) return [];
  return fs.readFileSync(file, "utf8").split("\n").map(parse).filter(Boolean);
}

const textOf = (r) => {
  const c = r.message?.content ?? r.content;
  if (typeof c === "string") return c;
  return Array.isArray(c) ? c.map((b) => b?.text ?? "").join("\n") : "";
};

const rowFor = (ctx, name) =>
  (parse(ctx.readBed("state:outbox.json"))?.[ID] ?? []).find((m) =>
    String(m.text).includes(name),
  ) ?? null;

const reads = (ctx, row) =>
  row
    ? records(ctx).filter(
        (r) => r.type === "user" && textOf(r).includes(`[den:${row.id}`),
      )
    : [];

const since = (ctx) => new Date(ctx.now()).toISOString();

const logged = (ctx, k, from) => ctx.stubLog(ID, { since: from, k }) ?? [];

async function draw(ctx, a, screen) {
  const from = since(ctx);
  a.line(`/print ${JSON.stringify(screen).slice(1, -1)}`);
  const shown = () => logged(ctx, "print", from).length > 0;
  if ((await ctx.until(shown, DRAW_MS)) == null)
    throw new Error("screen not drawn: the stub logged no print");
  await ctx.sleep(SHOWN_MS);
}

async function watch(ctx, a, dir, name) {
  const file = path.join(dir, name);
  const from = since(ctx);
  const answer = () =>
    logged(ctx, "sh", from).find((x) =>
      String(x.v?.cmd).includes("--call github_watch"),
    )?.v;
  a.mcp("github_watch", { file });
  await ctx.until(() => !!answer(), WATCH_MS);
  const got = answer();
  if (got?.status === 0 && /\bfw-[0-9a-f]{8}\b/.test(got.out)) return file;
  const why = got
    ? `exit ${got.status} ${got.err || got.out}`
    : "no answer from github_watch";
  throw Object.assign(new Error(`watch not made: ${why}`), {
    code: "watch_not_made",
  });
}

const fire = (file) => fs.writeFileSync(file, "x");

async function seen(ctx, a, name, since) {
  await ctx.until(() => reads(ctx, rowFor(ctx, name)).length > 0, ARRIVE_MS);
  await ctx.sleep(SETTLE_MS);
  const row = rowFor(ctx, name);
  const last = records(ctx).at(-1);
  return {
    reads: reads(ctx, row).length,
    row: row
      ? {
          state: row.state ?? null,
          route: row.route ?? null,
          why: row.detail ?? null,
        }
      : null,
    typed: a
      .typed({ since })
      .map((k) => k.text)
      .join(""),
    last: last
      ? {
          type: last.type,
          subtype: last.subtype ?? null,
          text: textOf(last).slice(0, 60),
        }
      : null,
  };
}

async function words(ctx, a, dir, stamp) {
  const name = `g3458-words-${stamp}`;
  await draw(ctx, a, SCREENS.words);
  const file = await watch(ctx, a, dir, name);
  const from = since(ctx);
  fire(file);
  const r = await seen(ctx, a, name, from);
  const sent = (ctx.stubLog(ID, { since: from, k: "input" }) ?? [])
    .map((x) => String(x.v))
    .filter((t) => t.includes(WORDS) && !t.startsWith("/print"));
  return { ...r, screen: `> ${WORDS}`, submitted: sent.length };
}

async function typeAsPerson(ctx, a) {
  const from = since(ctx);
  const page = ctx.page;
  await ctx.goto(
    page,
    `/agents?project=${encodeURIComponent(a.workspace)}&agent=${encodeURIComponent(ID)}`,
  );
  const terminal = page.getByRole("textbox", { name: "Terminal input" });
  await terminal.waitFor({ state: "attached", timeout: 30000 });
  await terminal.focus();
  await ctx.sleep(1000);
  await page.keyboard.type(DRAFT, { delay: 100 });
  await page.keyboard.press("Escape");
  await ctx.sleep(200);
  await page.keyboard.press("Escape");
  const typed = () => {
    const keys = a
      .typed({ since: from })
      .map((k) => k.text)
      .join("");
    return keys.includes("z") && keys.includes("q");
  };
  const got = await ctx.until(typed, DRAW_MS);
  await ctx.goto(page, "/");
  return got != null;
}

async function draft(ctx, a, dir, stamp) {
  const name = `g3458-draft-${stamp}`;
  await draw(ctx, a, SCREENS.empty);
  if (!(await typeAsPerson(ctx, a))) return { notTyped: true };
  await draw(ctx, a, SCREENS.suggested);
  const file = await watch(ctx, a, dir, name);
  const from = since(ctx);
  fire(file);
  const r = await seen(ctx, a, name, from);
  return { ...r, screen: `> (grey) ${SUGGESTED}` };
}

export const slashRecords = (at) => [
  {
    type: "user",
    timestamp: at,
    isMeta: true,
    message: {
      role: "user",
      content: "<local-command-caveat>run locally</local-command-caveat>",
    },
  },
  {
    type: "user",
    timestamp: at,
    message: {
      role: "user",
      content: "<command-name>/reload-plugins</command-name>",
    },
  },
  {
    type: "system",
    subtype: "local_command",
    timestamp: at,
    content: "<local-command-stdout>Reloaded</local-command-stdout>",
  },
];

async function slash(ctx, a, dir, stamp) {
  const name = `g3458-slash-${stamp}`;
  await draw(ctx, a, SCREENS.empty);
  const file = await watch(ctx, a, dir, name);
  const lines = slashRecords(since(ctx))
    .map((r) => `'${JSON.stringify(r)}'`)
    .join(" ");
  const from = since(ctx);
  a.shq(
    `printf '%s\\n' ${lines} >> '${ctx.transcriptPath(ID)}' && printf x > '${file}'`,
  );
  const r = await seen(ctx, a, name, from);
  return { ...r, wrote: fs.existsSync(file) };
}

export async function setup(ctx) {
  const state = { supported: typeof ctx.stub?.socket === "function" };
  if (state.supported) ctx.stub.socket(true);
  return state;
}

export async function run(ctx, state) {
  if (!state.supported) return { unsupported: true };
  ctx.now ??= () => Date.now();
  const a = ctx.agent(ID);
  a.start("tester");
  if ((await a.running(60000)) == null) return { notStarted: true };
  const started = () =>
    (ctx.stubLog(ID, { k: "start" }) ?? []).findLast((x) => x?.v?.filesDir);
  await ctx.until(() => !!started(), DRAW_MS);
  const dir = started()?.v.filesDir;
  if (!dir) return { notStarted: true };
  const stamp = ctx.now().toString(36);
  const out = {};
  for (const [key, step] of Object.entries({ words, draft, slash }))
    out[key] = await step(ctx, a, dir, stamp).catch((e) => ({
      ...(e?.code ? { code: e.code } : {}),
      error: String(e?.message ?? e).slice(0, 200),
    }));
  return out;
}

export async function teardown(ctx, state) {
  if (!state?.supported) return;
  ctx.stub.socket(false);
  const a = ctx.agent(ID);
  if (a.state()) a.remove();
}

const row = (clause, ok, facts) => ({
  clause,
  ok,
  detail: JSON.stringify(facts ?? null).slice(0, 600),
});

export function expect(cells) {
  const r = cells?.[0]?.result;
  if (r?.unsupported)
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: "needs-stub-socket",
      detail: "the bed's stub publishes no messaging socket",
    }));
  if (r?.notStarted)
    return clauses.map((clause) =>
      row(clause, false, "the stub agent didn't start"),
    );
  const w = r?.words ?? {};
  const d = r?.draft ?? {};
  const s = r?.slash ?? {};
  return [
    row(
      clauses[0],
      w.reads === 1 &&
        w.row?.route === "socket" &&
        w.typed === "" &&
        w.submitted === 0,
      w,
    ),
    row(clauses[1], d.reads === 1, d),
    row(clauses[2], s.reads === 1, s),
  ];
}
