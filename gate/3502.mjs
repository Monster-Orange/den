import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const issue = 3502;
export const items = [3502];
export const clauses = [
  "two applies to one persona file are each undone alone, in both orders, and the other's lines and allow rules stay",
  "an allow rule two applies share stays until both are undone",
  "a person's edit to the added lines makes Undo refuse and change nothing",
  "the refusal's link opens that exact persona",
];
export const timeoutMs = 300000;

const PERSONA = "g3502-worker";
const A = "<!-- coach:polling -->\n- x-poll";
const B = "<!-- coach:ask_r12 -->\n- x-ask";
const D2S = [];

const msg = (e) => String(e?.message ?? e).slice(0, 200);

const text = (body, rules) =>
  `---\nname: ${PERSONA}\ndescription: what a live check undoes\n${
    rules.length
      ? `allowed_commands:\n${rules.map((r) => `  - ${r}\n`).join("")}`
      : ""
  }---\n\n${body}\n`;

async function built(bed, file) {
  const den = path.join(bed, "node_modules", "@monster-orange", "den");
  const api = createRequire(path.join(den, "package.json")).resolve(
    "tsx/esm/api",
  );
  const { tsImport } = await import(pathToFileURL(api).href);
  return tsImport(
    pathToFileURL(path.join(den, "src", file)).href,
    import.meta.url,
  );
}

function world(d2, mods) {
  const state = d2.o.denHome;
  const file = path.join(state, "personas", `${PERSONA}.md`);
  const undo = mods.undo.coachUndo(state, () => file);
  const ids = ["polling:g3502", "ask_r12:g3502"];
  const read = () => fs.readFileSync(file, "utf8");
  const reset = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, text("x-base", ["ls"]), { mode: 0o600 });
    for (const id of ids) mods.applies.unlinkApply(state, id);
  };
  const apply = (id, block, rule) => {
    const start = undo.start(PERSONA, "g3502");
    const [, front, body] = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)\n$/.exec(
      start.before,
    );
    const had = [...front.matchAll(/^ {2}- (.+)$/gm)].map((m) => m[1]);
    fs.writeFileSync(
      file,
      text(`${body}\n\n${block}`, [...new Set([...had, rule])]),
    );
    mods.applies.linkApply(
      state,
      id,
      `g3502-${id}`,
      new Date().toISOString(),
      1,
      undo.finish(start, "g3502-nobody", [rule]),
    );
  };
  const takeBack = (id) => {
    const link = mods.applies.applyLinkOf(state, id);
    const ok = undo.run(link.undo, id);
    if (ok) mods.applies.unlinkApply(state, id);
    return ok;
  };
  return { ids, file, read, reset, apply, takeBack };
}

function eachAlone(w) {
  const [a, b] = w.ids;
  return [
    [a, b, B, "npm view"],
    [b, a, A, "gh pr"],
  ].map(([first, other, keptBlock, keptRule]) => {
    w.reset();
    w.apply(a, A, "gh pr");
    w.apply(b, B, "npm view");
    const one = w.takeBack(first);
    const kept = w.read() === text(`x-base\n\n${keptBlock}`, ["ls", keptRule]);
    const two = w.takeBack(other);
    return { one, kept, two, back: w.read() === text("x-base", ["ls"]) };
  });
}

function shared(w) {
  const [a, b] = w.ids;
  w.reset();
  w.apply(a, A, "gh pr");
  w.apply(b, B, "gh pr");
  const one = w.takeBack(a);
  const kept = w.read() === text(`x-base\n\n${B}`, ["ls", "gh pr"]);
  const two = w.takeBack(b);
  return { one, kept, two, back: w.read() === text("x-base", ["ls"]) };
}

function edited(w) {
  const [a] = w.ids;
  w.reset();
  w.apply(a, A, "gh pr");
  fs.writeFileSync(w.file, w.read().replace("x-poll", "x-changed"));
  const before = w.read();
  const undone = w.takeBack(a);
  return { undone, unchanged: w.read() === before };
}

async function linked(d2) {
  const { page } = await d2.signedOut("chromium", 1280);
  await d2.goto(
    page,
    `/settings?persona=${PERSONA}&personaIn=g3502#agents.personas`,
  );
  const opened = () =>
    [...document.querySelectorAll("dialog[open] textarea")].filter((x) =>
      x.value.includes("x-base"),
    ).length;
  await page
    .waitForFunction(opened, undefined, { timeout: 20000 })
    .catch(() => {});
  await d2.shotOf(page, "persona-from-refusal");
  return {
    named: await page.evaluate(opened),
    asked: new URL(page.url()).searchParams.has("persona"),
  };
}

export async function setup(ctx) {
  if (!ctx.den2) return { skip: "needs-den2" };
  let d2;
  try {
    d2 = await ctx.den2({ product: { testInstall: true } });
  } catch (e) {
    return { skip: "needs-den2-person", why: msg(e) };
  }
  D2S.push(d2);
  return {};
}

export async function run(_ctx, s) {
  if (s.skip) return s;
  const d2 = D2S[0];
  const mods = {
    undo: await built(d2.o.bed, "coach/undo.ts"),
    applies: await built(d2.o.bed, "coach/applies.ts"),
  };
  const w = world(d2, mods);
  const out = { alone: eachAlone(w), shared: shared(w), edited: edited(w) };
  w.reset();
  try {
    out.link = await linked(d2);
  } catch (e) {
    out.link = { error: msg(e) };
  }
  return out;
}

export async function teardown() {
  for (const d of D2S.splice(0)) await d.close();
}

export function expect(r) {
  const res = r ?? {};
  if (res.skip)
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: res.skip,
      ...(res.why ? { detail: res.why } : {}),
    }));
  const all = (x) => !!x && x.one && x.kept && x.two && x.back;
  return [
    {
      clause: clauses[0],
      ok: res.alone?.length === 2 && res.alone.every(all),
      detail: JSON.stringify(res.alone ?? null),
    },
    {
      clause: clauses[1],
      ok: all(res.shared),
      detail: JSON.stringify(res.shared ?? null),
    },
    {
      clause: clauses[2],
      ok: res.edited?.undone === false && res.edited.unchanged === true,
      detail: JSON.stringify(res.edited ?? null),
    },
    {
      clause: clauses[3],
      ok: res.link?.named === 1 && res.link.asked === false,
      detail: JSON.stringify(res.link ?? null),
      evidence: ["persona-from-refusal"],
    },
  ];
}
