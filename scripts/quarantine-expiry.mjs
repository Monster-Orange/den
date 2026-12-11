import { createRequire } from "node:module";

const q = createRequire(import.meta.url)("../tests/quarantine.cjs");

export const WARN_DAYS = 3;
const DAY = 86_400_000;

const utcDay = (date) => date.toISOString().slice(0, 10);
const addDays = (date, n) => new Date(date.getTime() + n * DAY);

export function expiring(doc, until, env = process.env) {
  const max = q.maxAgeDays(doc, env);
  const last = utcDay(until);
  return doc.entries
    .map((e) => ({
      file: e.file,
      test: e.test,
      issue: e.issue,
      expires: utcDay(addDays(new Date(`${e.added}T00:00:00Z`), max + 1)),
    }))
    .filter((e) => e.expires <= last);
}

export const marker = (e) =>
  `<!-- quarantine-expiry ${JSON.stringify([e.file, e.test, e.expires]).replaceAll(">", "\\u003e")} -->`;

export async function warnExpiring(doc, { now, issue, warn, env }) {
  for (const e of expiring(doc, addDays(now, WARN_DAYS), env)) {
    const mark = marker(e);
    if ((await issue.comments(e.issue)).some((b) => b.includes(mark))) continue;
    await issue.comment(
      e.issue,
      `${mark}\nThe quarantine entry for \`${e.file}\` › ${e.test} expires on ${e.expires} (UTC). From that day every pull request fails until the test is fixed or deleted.`,
    );
    await warn(e);
  }
}

export const holdingCut = (doc, now, env) =>
  expiring(doc, addDays(now, 1), env);
