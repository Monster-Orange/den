import { HostError, type HostClient } from "./client.js";

export type StopResult = "stopped" | "killed" | "gone";

export async function stopSession(
  c: Pick<HostClient, "kill" | "list">,
  id: string,
  graceMs: number,
  sleep: (ms: number) => Promise<void> = (ms) =>
    new Promise((r) => setTimeout(r, ms)),
  onSent?: (signal: "HUP" | "TERM") => void,
): Promise<StopResult> {
  const running = async () =>
    (await c.list()).some((s) => s.ref.id === id && !s.exited);
  if (!(await running())) return "gone";
  try {
    await c.kill(id, "HUP");
    onSent?.("HUP");
  } catch (e) {
    if (!(e instanceof HostError && e.code === "bad-request")) throw e;
    await c.kill(id, "TERM");
    onSent?.("TERM");
  }
  const end = Date.now() + graceMs;
  while (Date.now() < end) {
    await sleep(Math.min(100, Math.max(1, end - Date.now())));
    if (!(await running())) return "stopped";
  }
  if (!(await running())) return "stopped";
  try {
    await c.kill(id, "KILL");
  } catch {
    return "stopped";
  }
  return "killed";
}
