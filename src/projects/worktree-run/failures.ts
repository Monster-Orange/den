export interface RunFailure {
  id: string;
  kind: "start" | "restore";
  address: string;
  agent: string;
  error: string;
  mainBack: boolean | null;
}

const TOLD_MS = 60_000;

export function runFailures(
  now: () => number,
  isRunning: (address: string) => boolean,
) {
  const failed = new Map<string, RunFailure & { at: number }>();
  return {
    note(f: Omit<RunFailure, "id">) {
      const at = now();
      failed.set(f.address, { id: `${f.address}@${at}`, ...f, at });
    },
    forget(address: string) {
      failed.delete(address);
    },
    list(): RunFailure[] {
      for (const [address, f] of failed)
        if (
          (f.mainBack !== false && now() - f.at > TOLD_MS) ||
          (f.mainBack === false && isRunning(address))
        )
          failed.delete(address);
      return [...failed.values()].map(({ at: _, ...f }) => f);
    },
  };
}
