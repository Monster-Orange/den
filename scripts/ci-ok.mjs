#!/usr/bin/env node
const REQUIRED = [
  "fast",
  "pr",
  "den-ui-nav",
  "pr-shards",
  "pr-node22",
  "os-user-linux",
];

let needs;
try {
  needs = JSON.parse(process.env.NEEDS || "");
} catch {
  console.error("ci-ok: NEEDS is missing or isn't JSON (run it from CI).");
  process.exit(1);
}

const pr = needs.pr?.outputs ?? {};
const maySkip = {
  "den-ui-nav": pr.nav !== "true",
  "pr-shards": pr.shards === "[]",
  "os-user-linux": pr.osuser !== "true",
};

let ok = true;
for (const job of REQUIRED) {
  const result = needs[job]?.result ?? "missing";
  const fine =
    result === "success" || (result === "skipped" && maySkip[job] === true);
  console.log(
    `${job}: ${result}${fine ? "" : result === "skipped" ? " (it had work to do)" : ""}`,
  );
  if (!fine) ok = false;
}
for (const job of Object.keys(needs))
  if (!REQUIRED.includes(job)) {
    console.log(`${job}: not checked by ci-ok (add it to REQUIRED)`);
    ok = false;
  }
process.exit(ok ? 0 : 1);
