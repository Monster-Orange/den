import { EDGE_ROOT_LABEL } from "./render.js";
import { sh } from "./exec.js";

export interface PortOwner {
  owner: string;
  kind: "container" | "process";
  name: string;
  denEdge: boolean;
}

export type Run = (
  cmd: string,
  args: string[],
) => { code: number; out: string };

const runSafe: Run = (cmd, args) => {
  try {
    const r = sh(cmd, args);
    return { code: r.code, out: r.out };
  } catch {
    return { code: 127, out: "" };
  }
};

export function imageShortName(image: string): string {
  const noDigest = image.split("@")[0] ?? image;
  const last = noDigest.split("/").pop() ?? noDigest;
  return last.split(":")[0] || image;
}

export function containerOnPort(
  port: number,
  run: Run = runSafe,
): PortOwner | null {
  const r = run("docker", [
    "ps",
    "--filter",
    `publish=${port}`,
    "--format",
    `{{.Names}}\t{{.Image}}\t{{.Label "${EDGE_ROOT_LABEL}"}}`,
  ]);
  if (r.code !== 0) return null;
  const line = r.out.split("\n").find((l) => l.trim());
  if (!line) return null;
  const [name, image, label] = line.split("\t");
  if (!name) return null;
  return {
    owner: imageShortName(image ?? name),
    kind: "container",
    name: name.trim(),
    denEdge: !!label && label.trim() !== "" && label.trim() !== "<no value>",
  };
}

export function processOnPort(
  port: number,
  run: Run = runSafe,
): PortOwner | null {
  const r = run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"]);
  if (r.code !== 0) return null;
  let pid = "";
  let cmd = "";
  for (const l of r.out.split("\n")) {
    if (l.startsWith("p") && !pid) pid = l.slice(1).trim();
    else if (l.startsWith("c") && !cmd) cmd = l.slice(1).trim();
  }
  if (!pid || !cmd) return null;
  return { owner: cmd, kind: "process", name: pid, denEdge: false };
}

export function portOwner(port: number, run: Run = runSafe): PortOwner | null {
  return containerOnPort(port, run) ?? processOnPort(port, run);
}
