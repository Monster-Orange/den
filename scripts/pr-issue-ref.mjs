#!/usr/bin/env node
import { fileURLToPath } from "node:url";

const REF = String.raw`(?:[\w.-]+\/[\w.-]+)?#\d+`;
const NAMES = new RegExp(
  String.raw`\b(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?|refs?):?[ \t]+${REF}`,
  "i",
);
const NO_ISSUE = /^[ \t]*no-issue:[ \t]*\S/im;
const EXEMPT = /^(?:train\/|b\/main-into-queue|rel\/\d+\.\d+\.\d+$)/;

export const namesAnIssue = (body) =>
  NAMES.test(String(body ?? "")) || NO_ISSUE.test(String(body ?? ""));

export const exempt = (headRef) => EXEMPT.test(String(headRef ?? "").trim());

function main() {
  if (exempt(process.env.PR_HEAD_REF) || namesAnIssue(process.env.PR_BODY)) {
    console.log("the pull request names its issue");
    return;
  }
  console.error(
    "::error::The body needs a line `Fixes #N` (closes it on merge), `Refs #N`, or `no-issue: <reason>`.",
  );
  process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
