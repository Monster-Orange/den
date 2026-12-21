import { repoToolSchema } from "../shared/repo-tool.js";

export interface SetupTool {
  id: string;
  brew?: string;
  cask?: boolean;
  url: string;
}

export interface ToolSources {
  platform: NodeJS.Platform;
  needsDocker: boolean;
  secretsCli?: { bin: string; formula: string };
  declared: readonly unknown[];
  also: readonly string[];
}

const BASE: readonly SetupTool[] = [
  { id: "git", brew: "git", url: "https://git-scm.com/downloads" },
  { id: "gh", brew: "gh", url: "https://cli.github.com" },
];

const SECRETS_LINKS: Record<string, string> = {
  op: "https://developer.1password.com/docs/cli/get-started/",
  doppler: "https://docs.doppler.com/docs/install-cli",
};

const EXTRA: Record<string, SetupTool> = {
  k6: {
    id: "k6",
    brew: "k6",
    url: "https://grafana.com/docs/k6/latest/set-up/install-k6/",
  },
};

function docker(platform: NodeJS.Platform): SetupTool {
  return platform === "darwin"
    ? {
        id: "docker",
        brew: "orbstack",
        cask: true,
        url: "https://orbstack.dev/download",
      }
    : {
        id: "docker",
        url: "https://docs.docker.com/get-started/get-docker/",
      };
}

function declaredTool(raw: unknown): SetupTool[] {
  const t = repoToolSchema.safeParse(raw);
  if (!t.success) return [];
  return [{ id: t.data.bin, brew: t.data.brew, url: t.data.url }];
}

export function setupTools(s: ToolSources): SetupTool[] {
  const cli = s.secretsCli;
  const all = [
    ...BASE,
    ...(s.needsDocker ? [docker(s.platform)] : []),
    ...(cli
      ? [
          {
            id: cli.bin,
            brew: cli.formula,
            url:
              SECRETS_LINKS[cli.bin] ??
              `https://formulae.brew.sh/formula/${cli.formula}`,
          },
        ]
      : []),
    ...s.also.flatMap((n) => (Object.hasOwn(EXTRA, n) ? [EXTRA[n]] : [])),
    ...s.declared.flatMap(declaredTool),
  ];
  return all.filter((t, i) => all.findIndex((o) => o.id === t.id) === i);
}
