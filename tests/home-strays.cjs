"use strict";
const fs = require("fs");
const path = require("path");

const SHARE = ".den-test-docker";
const TAGGED = /^r(\d+)-/;

function shareTmp({ home, prefix, run }) {
  const base = path.join(home, SHARE);
  for (let i = 0; ; i++) {
    fs.mkdirSync(base, { recursive: true });
    try {
      return fs.mkdtempSync(path.join(base, `r${run}-${prefix}`));
    } catch (e) {
      if (e?.code !== "ENOENT" || i >= 2) throw e;
    }
  }
}

function alive(pid) {
  try {
    process.kill(Number(pid), 0);
    return true;
  } catch (e) {
    return e?.code === "EPERM";
  }
}

function list(dir) {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

function homeStrays({ home, run, keep = false }) {
  const base = path.join(home, SHARE);
  const mine = [];
  const ended = [];
  for (const n of list(base)) {
    const m = TAGGED.exec(n);
    if (m && m[1] === String(run)) mine.push(`${SHARE}/${n}`);
    else if (!m || !alive(m[1])) ended.push(`${SHARE}/${n}`);
  }
  for (const n of list(home))
    if (n.startsWith(".den-test-") && n !== SHARE) ended.push(n);
  if (!keep)
    for (const p of mine)
      fs.rmSync(path.join(home, p), { recursive: true, force: true });
  try {
    fs.rmdirSync(base);
  } catch {
    /* empty */
  }
  return { mine, ended };
}

module.exports = { SHARE, shareTmp, homeStrays };
