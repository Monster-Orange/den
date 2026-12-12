import * as path from "path";

interface Input {
  otherStateDirs?: string[];
  stateDir?: string;
  worktree: string;
  filesDir: string;
  env?: NodeJS.ProcessEnv;
  repoDirs?: string[];
  edgeKeyDirs?: string[];
  skillPacks?: { dir: string }[];
}

export function otherStateRules(
  input: Input,
  spellings: (p: string, home?: string) => string[],
  exact: (d: string, home?: string) => string[],
): string[] {
  const home = input.env?.HOME;
  const keep = [
    input.stateDir,
    input.worktree,
    home,
    input.filesDir,
    ...(input.repoDirs ?? []),
    ...(input.edgeKeyDirs ?? []),
    ...(input.skillPacks ?? []).map((p) => p.dir),
  ]
    .filter((k): k is string => !!k)
    .map((k) => path.resolve(k));
  return [...new Set(input.otherStateDirs ?? [])].flatMap((d) => {
    const abs = path.resolve(d);
    if (keep.some((k) => k === abs || k.startsWith(abs + path.sep)))
      return exact(d, home);
    return [
      `Read(/${abs}/**)`,
      `Edit(/${abs}/**)`,
      ...spellings(abs, home).map((s) => `Bash(*${s}/*)`),
    ];
  });
}
