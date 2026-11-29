#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { NAV_BROWSER_IMAGE } from "../packages/den-ui/inventory/nav-inventory.js";

export const PW_VERSION = "1.61.1";

export const BROWSER_SERVER_IMAGE =
  "mcr.microsoft.com/playwright:v1.61.1-noble@sha256:5b8f294aff9041b7191c34a4bab3ac270157a28774d4b0660e9743297b697e48";

export function serverArgs({
  nav = false,
  port = nav ? 3921 : 3000,
  name,
} = {}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error(`not a port: ${port}`);
  const n = name ?? (nav ? "pw-nav" : "pw");
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(n))
    throw new Error(`not a container name: ${n}`);
  return [
    "run",
    "-d",
    "--rm",
    "--name",
    n,
    "--init",
    ...(nav ? ["--platform", "linux/amd64"] : []),
    "-p",
    `127.0.0.1:${port}:${port}`,
    nav ? NAV_BROWSER_IMAGE : BROWSER_SERVER_IMAGE,
    "npx",
    "-y",
    `playwright@${PW_VERSION}`,
    "run-server",
    "--port",
    String(port),
    "--host",
    "0.0.0.0",
  ];
}

function main(argv) {
  const nav = argv.includes("--nav");
  const val = (flag) => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const port = val("--port") === undefined ? undefined : Number(val("--port"));
  const args = serverArgs({ nav, port, name: val("--name") });
  execFileSync("docker", args, { stdio: ["ignore", "ignore", "inherit"] });
  const p = args[args.indexOf("--port") + 1];
  process.stdout.write(`DEN_PW_WS=ws://127.0.0.1:${p}/\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`pw-server: ${e.message}\n`);
    process.exit(1);
  }
}
