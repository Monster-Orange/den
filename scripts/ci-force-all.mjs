#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import { pathToFileURL } from "node:url";

/** @param {{ event: string, baseVersion?: string, headVersion?: string }} o */
export function forceAll({ event, baseVersion, headVersion }) {
  if (event === "merge_group") return true;
  return (baseVersion ?? "") !== (headVersion ?? "");
}

function versionAt(sha) {
  try {
    const text = execFileSync("git", ["show", `${sha}:package.json`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return JSON.parse(text).version ?? "";
  } catch {
    return "";
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [event, base] = process.argv.slice(2);
  const headVersion = JSON.parse(
    fs.readFileSync("package.json", "utf8"),
  ).version;
  const yes = forceAll({
    event: event ?? "",
    baseVersion: base ? versionAt(base) : "",
    headVersion,
  });
  process.stdout.write(yes ? "yes\n" : "no\n");
}
