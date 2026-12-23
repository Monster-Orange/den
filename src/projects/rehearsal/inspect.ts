import type { Docker } from "./docker.js";

export interface Running {
  image: string;
  imageName: string;
  env: Record<string, string>;
  cmd: string[];
  entrypoint: string[];
  user: string;
  workdir: string;
  volumes: string[];
  health: string | null;
  aliases: string[];
}

export interface RehearsalTarget {
  stack: string;
  service: string;
  database: string;
  composeProject: string;
  owner: string;
  composeFile: string;
  repoPath: string;
  build: { context: string; dockerfile: string; target?: string } | null;
}

interface Inspected {
  Config?: { Labels?: Record<string, string> | null };
}

function isThisStack(c: Inspected, target: RehearsalTarget): boolean {
  const labels = c.Config?.Labels ?? {};
  const files = (labels["com.docker.compose.project.config_files"] ?? "")
    .split(",")
    .map((f) => f.trim());
  return (
    labels["den.stack.owner"] === target.owner &&
    files.includes(target.composeFile)
  );
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

function healthCommand(test: string[] | undefined): string | null {
  if (!test?.length || test[0] === "NONE") return null;
  if (test[0] === "CMD-SHELL") return test[1] ?? null;
  return (test[0] === "CMD" ? test.slice(1) : test).map(quote).join(" ");
}

export async function runningService(
  docker: Docker,
  target: RehearsalTarget,
  service: string,
): Promise<Running | "not_running" | "not_this_stack"> {
  const found = await docker([
    "ps",
    "-q",
    "--filter",
    `label=com.docker.compose.project=${target.composeProject}`,
    "--filter",
    `label=com.docker.compose.service=${service}`,
  ]);
  const ids = found.out.split("\n").filter((l) => l.trim());
  if (found.code !== 0 || !ids.length) return "not_running";
  const seen = await docker(["inspect", ...ids]);
  if (seen.code !== 0) return "not_running";
  const all = JSON.parse(seen.out);
  if (!all.every((x: Inspected) => isThisStack(x, target)))
    return "not_this_stack";
  const [c] = all;
  const id = ids[0]!.trim();
  const config = c.Config ?? {};
  return {
    image: c.Image,
    imageName: config.Image ?? "",
    env: Object.fromEntries(
      ((config.Env ?? []) as string[]).map((line) => {
        const at = line.indexOf("=");
        return [line.slice(0, at), line.slice(at + 1)];
      }),
    ),
    cmd: config.Cmd ?? [],
    entrypoint: config.Entrypoint ?? [],
    user: config.User ?? "",
    workdir: config.WorkingDir ?? "",
    volumes: Object.keys(config.Volumes ?? {}),
    health: healthCommand(config.Healthcheck?.Test),
    aliases: [
      ...new Set([
        service,
        ...Object.values(
          (c.NetworkSettings?.Networks ?? {}) as Record<
            string,
            { Aliases?: string[] | null }
          >,
        ).flatMap((n) => n.Aliases ?? []),
      ]),
    ].filter((a) => a && !id.startsWith(a)),
  };
}
