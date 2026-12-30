import * as fs from "fs";
import * as path from "path";
import { addTester } from "./lib/test-persona.mjs";

export const issue = 2978;
export const items = [2978];
export const clauses = [
  "an agent in one Den asks the lead of a project in another Den on the same machine with den_ask, and the lead has the ask typed in with its id and the asker named",
  "the lead answers with den_ask_reply, and the answer is typed into the asking agent with the same id",
  "a project no Den has is refused with no_such_project, and nothing is typed to the lead",
  "with agents.accept_den_asks false in the target Den, the ask is refused with refused_by_setting and a docs link, and nothing is typed to the lead",
];
export const timeoutMs = 600000;

const WS = "proj-gate";
const ASKER = "g2978-asker";
const LEAD = "g2978-lead";
const ASK = "gate 2978: stop the old run and start the newer tag";
const REPLY = "gate 2978: done, the newer tag runs";
const NO_PROJECT = "gate-2978-no-such-project";
const FIND_MS = 120000;
const TYPED_MS = 60000;
const QUIET_MS = 8000;
const CALL_MS = 30000;

const LEAD_PERSONA = `---
name: gate-lead
description: waits for an ask from another Den
role: lead
---
Wait for what you are asked to do.
`;

const msg = (e) => String(e?.message ?? e).slice(0, 200);

const textOf = (r) => (typeof r === "string" ? r : JSON.stringify(r ?? null));

async function poll(ctx, f, ms, every = 1500) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await f().catch(() => null);
    if (v || Date.now() >= end) return v;
    await ctx.sleep(every);
  }
}

async function typedText(a, since) {
  try {
    const rows = await a.typed({ since });
    return Array.isArray(rows) ? rows.map((x) => x?.text ?? "").join("\n") : "";
  } catch {
    return "";
  }
}

const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;

export async function callAs(den, id, tool, args) {
  const r = await den
    .agent(id, { workspace: WS })
    .sh(
      [
        q(path.join(den.o.bed, "bin", "den-gate")),
        `mcp --workspace ${q(WS)} --actor ${q(`agent:${id}`)}`,
        `--call ${tool} ${q(JSON.stringify(args))}`,
      ].join(" "),
      CALL_MS,
    );
  return `${r?.out ?? ""}\n${r?.err ?? ""}`.trim();
}

async function ask(den, project) {
  try {
    const text = await callAs(den, ASKER, "den_ask", {
      project,
      text: ASK,
      why: "a live check",
    });
    return { text, id: /"ask_id"\s*:\s*"([^"]+)"/.exec(text)?.[1] ?? null };
  } catch (e) {
    return { text: msg(e), id: null };
  }
}

export async function setup(ctx) {
  if (!ctx.den2)
    return { skip: "needs-den2", why: "the bed gives no ctx.den2" };
  let d2;
  try {
    d2 = await ctx.den2();
  } catch (e) {
    return {
      skip: "person",
      why: `the second Den could not start: ${msg(e)}`,
    };
  }
  return { d2 };
}

export async function run(ctx, s) {
  if (s.skip) return { skip: s.skip, ...(s.why ? { why: s.why } : {}) };
  const d2 = s.d2;
  const out = {};
  try {
    addTester(ctx);
    const dir = path.join(d2.o.denHome, "personas");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, "gate-lead.md"), LEAD_PERSONA, {
      mode: 0o600,
    });
  } catch (e) {
    return { error: `personas: ${msg(e)}` };
  }
  const lead = d2.agent(LEAD, { workspace: WS });
  const asker = ctx.agent(ASKER, { workspace: WS });
  lead.start("gate-lead");
  asker.start("tester");
  out.running = {
    lead: (await lead.running(30000)) != null,
    asker: (await asker.running(30000)) != null,
  };
  if (!out.running.lead || !out.running.asker) return out;

  const since = Date.now();
  let sent = null;
  const found = await poll(
    ctx,
    async () => {
      sent = await ask(ctx, WS);
      return sent.id ? sent : null;
    },
    FIND_MS,
    5000,
  );
  out.firstAsk = { found: !!found, last: (sent?.text ?? "").slice(0, 200) };
  if (!found) return out;
  const id = found.id;
  out.leadTyped = await poll(
    ctx,
    async () => {
      const t = await typedText(lead, since);
      return t.includes(`[den-ask ${id}]`) && t.includes(ASK) ? t : null;
    },
    TYPED_MS,
  ).then((t) =>
    t
      ? {
          id: true,
          asker: t.includes(ASKER),
          text: true,
          tool: t.includes("den_ask_reply"),
        }
      : null,
  );
  if (!out.leadTyped) return out;

  try {
    out.reply = (
      await callAs(d2, LEAD, "den_ask_reply", {
        ask_id: id,
        outcome: "done",
        text: REPLY,
      })
    ).slice(0, 200);
  } catch (e) {
    out.reply = `error: ${msg(e)}`;
  }
  out.askerTyped = await poll(
    ctx,
    async () => {
      const t = await typedText(asker, since);
      return t.includes(`[den-ask ${id}]`) && t.includes(REPLY) ? t : null;
    },
    TYPED_MS,
  ).then((t) => (t ? { id: true, outcome: t.includes("done") } : null));

  const quiet = Date.now();
  out.noProject = await ask(ctx, NO_PROJECT);
  await ctx.sleep(QUIET_MS);
  out.noProjectLeadTyped = (await typedText(lead, quiet)).includes(ASK);

  const off = d2.cli(["config", "agents.accept_den_asks=false"], {
    timeout: 60000,
  });
  out.off = textOf(off).slice(0, 200);
  const refusedSince = Date.now();
  const second = await ask(ctx, WS);
  out.second = { text: second.text.slice(0, 200), id: second.id };
  out.refused = second.id
    ? await poll(
        ctx,
        async () => {
          const t = await typedText(asker, refusedSince);
          return t.includes(`[den-ask ${second.id}]`) &&
            t.includes("refused_by_setting")
            ? t
            : null;
        },
        TYPED_MS,
      ).then((t) =>
        t ? { code: true, docs: /docs\/den-ask\.md/.test(t) } : null,
      )
    : null;
  out.refusedLeadTyped = (await typedText(lead, refusedSince)).includes(ASK);
  return out;
}

const row = (clause, ok, detail) => ({
  clause,
  ok,
  detail,
  evidence: ["2978-legs.json"],
});

export function expect(cells) {
  const r =
    (Array.isArray(cells) ? cells.find((c) => c?.result)?.result : cells) ?? {};
  if (r.skip)
    return clauses.map((clause) => ({
      clause,
      ok: null,
      skip: r.skip,
      ...(r.why ? { detail: r.why } : {}),
    }));
  if (r.error) return clauses.map((c) => row(c, false, r.error));
  const base = !!r.running?.lead && !!r.running?.asker && !!r.firstAsk?.found;
  return [
    row(
      clauses[0],
      base && !!r.leadTyped?.id && !!r.leadTyped?.asker && !!r.leadTyped?.text,
      `running: ${JSON.stringify(r.running)}; first ask: ${JSON.stringify(r.firstAsk)}; lead typed: ${JSON.stringify(r.leadTyped)}`,
    ),
    row(
      clauses[1],
      !!r.askerTyped?.id && !!r.askerTyped?.outcome,
      `reply: ${r.reply}; asker typed: ${JSON.stringify(r.askerTyped)}`,
    ),
    row(
      clauses[2],
      /no_such_project/.test(r.noProject?.text ?? "") &&
        r.noProject?.id === null &&
        r.noProjectLeadTyped === false,
      `no project: ${JSON.stringify(r.noProject)}; lead typed: ${r.noProjectLeadTyped}`,
    ),
    row(
      clauses[3],
      !!r.refused?.code && !!r.refused?.docs && r.refusedLeadTyped === false,
      `off: ${r.off}; second ask: ${JSON.stringify(r.second)}; refused: ${JSON.stringify(r.refused)}; lead typed: ${r.refusedLeadTyped}`,
    ),
  ];
}

const removeStub = (den, id) =>
  Promise.resolve()
    .then(() => {
      const a = den?.agent(id, { workspace: WS });
      if (a?.state()) a.remove();
    })
    .catch(() => null);

export async function teardown(ctx, s) {
  await removeStub(s?.d2, LEAD);
  await removeStub(ctx, ASKER);
  await s?.d2?.close?.().catch(() => null);
}
