#!/usr/bin/env node
"use strict";
const fs = require("fs");
const path = require("path");

function median(xs) {
  if (!xs.length) return 1;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function pack(files, timeOf, n, workers) {
  const shards = Array.from({ length: n }, () => ({
    files: [],
    sum: 0,
    max: 0,
  }));
  for (const f of files) {
    let best = 0;
    for (let i = 1; i < n; i++) if (shards[i].sum < shards[best].sum) best = i;
    const t = timeOf(f);
    shards[best].files.push(f);
    shards[best].sum += t;
    shards[best].max = Math.max(shards[best].max, t);
  }
  return shards.map((s) => ({
    files: s.files,
    load: Math.max(s.sum / workers, s.max),
  }));
}

function fit(files, timeOf, workers, limit, lo, hi) {
  let packed = pack(files, timeOf, lo, workers);
  for (let n = lo; n <= hi; n++) {
    packed = pack(files, timeOf, n, workers);
    if (packed.every((s) => s.load <= limit)) break;
  }
  return packed;
}

function plan({
  files,
  times,
  workers = 2,
  limitMin = 9,
  minShards = 6,
  maxShards = 24,
  browser = null,
}) {
  const limit = limitMin * 60;
  const known = Object.values(times).filter((t) => typeof t === "number");
  const med = median(known);
  const timeOf = (f) => (typeof times[f] === "number" ? times[f] : med);
  const uniq = [...new Set(files)];
  const sorted = uniq.sort(
    (a, b) => timeOf(b) - timeOf(a) || (a < b ? -1 : a > b ? 1 : 0),
  );
  const needs = (f) => !browser || browser.has(f);
  const oversized = sorted.filter((f) => timeOf(f) > limit);
  const rest = sorted.filter((f) => timeOf(f) <= limit);
  const room = Math.max(1, maxShards - oversized.length);
  let groups;
  if (!browser) {
    const lo = Math.max(1, minShards - oversized.length);
    groups = [
      {
        browser: true,
        shards: fit(rest, timeOf, workers, limit, lo, Math.max(lo, room)),
      },
    ];
  } else {
    const parts = [rest.filter(needs), rest.filter((f) => !needs(f))];
    const lo = Math.max(1, minShards - oversized.length);
    groups = parts.map((part, i) => ({
      browser: i === 0,
      shards: part.length ? fit(part, timeOf, workers, limit, 1, room) : [],
    }));
    const count = () => groups.reduce((n, g) => n + g.shards.length, 0);
    const parts_ = (g) => parts[g.browser ? 0 : 1];
    while (count() < lo) {
      const g = groups
        .filter((x) => x.shards.length && x.shards.length < parts_(x).length)
        .sort(
          (x, y) =>
            Math.max(...y.shards.map((s) => s.load)) -
            Math.max(...x.shards.map((s) => s.load)),
        )[0];
      if (!g) break;
      g.shards = pack(parts_(g), timeOf, g.shards.length + 1, workers);
    }
    while (count() > room) {
      const g = groups
        .filter((x) => x.shards.length > 1)
        .sort((x, y) => y.shards.length - x.shards.length)[0];
      if (!g) break;
      g.shards = pack(parts_(g), timeOf, g.shards.length - 1, workers);
    }
    if (!count()) groups[1].shards = pack([], timeOf, 1, workers);
  }
  const all = [
    ...oversized.map((f) => ({
      files: [f],
      load: timeOf(f),
      browser: needs(f),
    })),
    ...groups.flatMap((g) =>
      g.shards.map((s) => ({ ...s, browser: g.browser })),
    ),
  ];
  return {
    count: all.length,
    shards: all.map((s) => s.files),
    loads: all.map((s) => s.load),
    browser: all.map((s) => s.browser),
    oversized,
    timeOf,
  };
}

function mergeTimes(results, root) {
  const out = {};
  for (const r of results)
    for (const t of r.testResults ?? []) {
      const rel = path.relative(root, t.name).split(path.sep).join("/");
      const secs =
        Math.round(((t.endTime ?? 0) - (t.startTime ?? 0)) / 100) / 10;
      if (secs > 0) out[rel] = Math.max(out[rel] ?? 0, secs);
    }
  return out;
}

function arg(argv, name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : dflt;
}

function main(argv) {
  const root = process.cwd();
  if (argv[0] === "--merge") {
    const [out, ...ins] = argv.slice(1);
    const prev = fs.existsSync(out)
      ? (JSON.parse(fs.readFileSync(out, "utf-8")).files ?? {})
      : {};
    const files = {
      ...prev,
      ...mergeTimes(
        ins.map((f) => JSON.parse(fs.readFileSync(f, "utf-8"))),
        root,
      ),
    };
    const sorted = Object.fromEntries(
      Object.keys(files)
        .sort()
        .map((k) => [k, files[k]]),
    );
    fs.writeFileSync(out, JSON.stringify({ files: sorted }, null, 2) + "\n");
    return;
  }
  const fastList = path.join(root, "scripts", "fast-checks.json");
  const ranFirst = new Set(
    fs.existsSync(fastList)
      ? (JSON.parse(fs.readFileSync(fastList, "utf-8")).jest ?? [])
      : [],
  );
  const list = fs
    .readFileSync(arg(argv, "--files"), "utf-8")
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s && !ranFirst.has(s));
  const timesFile = arg(
    argv,
    "--times",
    path.join(root, "tests", "shard-times.json"),
  );
  const times = fs.existsSync(timesFile)
    ? (JSON.parse(fs.readFileSync(timesFile, "utf-8")).files ?? {})
    : {};
  const affected = argv.includes("--affected");
  const browserFile = arg(argv, "--browser-files");
  const browser =
    browserFile && fs.existsSync(browserFile)
      ? new Set(
          fs
            .readFileSync(browserFile, "utf-8")
            .split("\n")
            .map((x) => x.trim())
            .filter(Boolean),
        )
      : null;
  const p = plan({
    files: list,
    times,
    workers: Number(arg(argv, "--workers", process.env.DEN_TEST_WORKERS || 2)),
    limitMin: Number(
      arg(
        argv,
        "--limit-min",
        (affected
          ? process.env.DEN_AFFECTED_SHARD_LIMIT_MIN
          : process.env.DEN_SHARD_LIMIT_MIN) || (affected ? 4 : 9),
      ),
    ),
    minShards: Number(arg(argv, "--min", affected ? 1 : 6)),
    maxShards: Number(
      arg(
        argv,
        "--max",
        affected ? process.env.DEN_AFFECTED_SHARD_MAX || 12 : 24,
      ),
    ),
    browser,
  });
  if (arg(argv, "--browser")) {
    const i = Number(arg(argv, "--browser")) - 1;
    process.stdout.write(`${p.browser[i] ?? true}\n`);
  } else if (argv.includes("--count")) {
    process.stdout.write(`${p.count}\n`);
  } else if (arg(argv, "--shard")) {
    const i = Number(arg(argv, "--shard")) - 1;
    const files = p.shards[i] ?? [];
    process.stdout.write(files.length ? files.join("\n") + "\n" : "");
  } else {
    const lines = p.shards.map(
      (s, i) =>
        `shard ${i + 1}: ${s.length} files, ~${(p.loads[i] / 60).toFixed(1)} min${p.browser[i] ? ", browser" : ""}`,
    );
    for (const f of p.oversized)
      lines.push(
        `too slow for any shard, runs alone: ${f} (~${(p.timeOf(f) / 60).toFixed(1)} min)`,
      );
    process.stdout.write(lines.join("\n") + "\n");
  }
}

module.exports = { plan, mergeTimes };
if (require.main === module) main(process.argv.slice(2));
