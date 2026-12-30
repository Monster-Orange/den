#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HOLD = `
const { chromium, webkit } = await import("playwright-core");
const ws = process.argv[1];
const open = async (t) => { const b = await t.connect(ws); const p = await b.newPage(); await p.setContent("<p>3540</p>"); return b; };
await open(chromium); await open(webkit);
process.stdout.write("open\\n");
setInterval(() => {}, 1e9);
`;

function count(cmd) {
  return Number(execFileSync(cmd[0], cmd.slice(1), { encoding: "utf8" }).trim());
}

async function settle(cmd, want, ms) {
  const end = Date.now() + ms;
  let n = count(cmd);
  while (n > want && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 2_000));
    n = count(cmd);
  }
  return n;
}

function holder(ws) {
  const c = spawn(process.execPath, ["--input-type=module", "-e", HOLD, ws], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("pages didn't open in 90 s")), 90_000);
    c.stdout.on("data", (d) => {
      if (String(d).includes("open")) {
        clearTimeout(t);
        resolve(c);
      }
    });
    c.on("exit", (code) => reject(new Error(`holder exited ${code}`)));
  });
}

async function main(argv) {
  const ws = argv[0];
  const cmd = argv.slice(argv.indexOf("--") + 1);
  if (!ws || argv.indexOf("--") < 0 || !cmd.length) throw new Error("usage: <ws> -- <count command>");
  const { chromium, webkit } = await import("playwright-core");
  const before = count(cmd);
  const keepers = [];
  for (const type of [chromium, webkit]) {
    const b = await type.connect(ws);
    const page = await b.newPage();
    await page.setContent(`<p>keeper ${type.name()}</p>`);
    keepers.push({ b, page, name: type.name() });
  }
  const base = count(cmd);
  console.log(`browser processes: ${before} before, ${base} with the keeper`);
  let ok = true;

  const normal = await holder(ws);
  console.log(`run 1 (ends normally): ${count(cmd)} with its pages open`);
  normal.kill("SIGTERM");
  const after1 = await settle(cmd, base, 60_000);
  console.log(`run 1: ${after1} a minute after it ended (want ${base})`);
  ok &&= after1 <= base;

  const killed = await holder(ws);
  console.log(`run 2 (client killed): ${count(cmd)} with its pages open`);
  killed.kill("SIGKILL");
  const after2 = await settle(cmd, base, 60_000);
  console.log(`run 2: ${after2} a minute after its client was killed (want ${base})`);
  ok &&= after2 <= base;

  const lost = await holder(ws);
  console.log(`run 3 (client stops answering, connection left open): ${count(cmd)} with its pages open`);
  lost.kill("SIGSTOP");
  const after3 = await settle(cmd, base, 150_000);
  console.log(`run 3: ${after3} within 150 s of its client stopping (want ${base})`);
  lost.kill("SIGKILL");
  ok &&= after3 <= base;

  for (const k of keepers) {
    const alive = (await k.page.textContent("p")) === `keeper ${k.name}`;
    console.log(`keeper ${k.name} page still answers: ${alive}`);
    ok &&= alive;
    await k.b.close();
  }
  console.log(ok ? "PASS" : "FAIL");
  return ok;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (ok) => process.exit(ok ? 0 : 1),
    (e) => {
      console.error(`pw-front-check: ${e.message}`);
      process.exit(2);
    },
  );
}
