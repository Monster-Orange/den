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
  repoPath: string;
  build: { context: string; dockerfile: string; target?: string } | null;
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

function healthCommand(test: string[] | undefined): string | null {
  if (!test?.length || test[0] === "NONE") return null;
  if (test[0] === "CMD-SHELL") return test[1] ?? null;
  return (test[0] === "CMD" ? test.slice(1) : test).map(quote).join(" ");
}

export async function runningService(
  docker: Docker,
  composeProject: string,
  service: string,
): Promise<Running | null> {
  const found = await docker([
    "ps",
    "-q",
    "--filter",
    `label=com.docker.compose.project=${composeProject}`,
    "--filter",
    `label=com.docker.compose.service=${service}`,
  ]);
  const id = found.out.split("\n")[0]?.trim();
  if (found.code !== 0 || !id) return null;
  const seen = await docker(["inspect", id]);
  if (seen.code !== 0) return null;
  const c = JSON.parse(seen.out)[0];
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
