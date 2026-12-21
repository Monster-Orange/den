import type { ChildProcess } from "child_process";

export async function endKids(
  kids: ChildProcess[],
  signal: NodeJS.Signals = "SIGKILL",
): Promise<void> {
  await Promise.all(
    kids.splice(0).map(async (k) => {
      const gone = new Promise((r) => k.once("exit", r));
      if (k.exitCode === null && k.signalCode === null && k.kill(signal))
        await gone;
    }),
  );
}
