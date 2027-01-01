export interface PrMergeClaim {
  ref: string;
  repo?: string;
}

function words(part: string): string[] {
  const out: string[] = [];
  for (const m of part.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g))
    out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export function ghPrMergeRef(cmd: string): PrMergeClaim | null {
  for (const part of cmd.split(/&&|\|\||;|\||\n/)) {
    const w = words(part.trim());
    let i = 0;
    while (
      i < w.length &&
      (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[i]) ||
        w[i] === "env" ||
        w[i] === "command")
    )
      i++;
    if (w[i] !== "gh" || w[i + 1] !== "pr" || w[i + 2] !== "merge") continue;
    const rest = w.slice(i + 3);
    if (rest.includes("--help") || rest.includes("-h")) return null;
    const claim: PrMergeClaim = { ref: "" };
    for (let j = 0; j < rest.length; j++) {
      const a = rest[j];
      if (a === "-R" || a === "--repo") {
        if (rest[j + 1]) claim.repo = rest[++j];
      } else if (a.startsWith("--repo=")) claim.repo = a.slice(7);
      else if (
        !claim.ref &&
        /^(\d+|https:\/\/github\.com\/[^\s/]+\/[^\s/]+\/pull\/\d+)$/.test(a)
      )
        claim.ref = a;
    }
    return claim;
  }
  return null;
}

export const POLL = /\bsleep\s+\d|for i in \$\(seq|until |while .*sleep|watch /;
const TEST_RUN =
  /\b(jest|vitest|pytest|playwright test|go test|cargo test|(npm|pnpm|yarn)( run)? test\w*|make (test|check|gate)\w*)\b/;
export const PR_URL = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/;

export function commandFacts(cmd: string) {
  return {
    poll: POLL.test(cmd),
    sleepSeconds: [...cmd.matchAll(/\bsleep\s+(\d+)/g)].reduce(
      (n, s) => n + Number(s[1]),
      0,
    ),
    test: TEST_RUN.test(cmd),
    merge: ghPrMergeRef(cmd),
    creates: /\bgh pr create\b/.test(cmd),
  };
}
