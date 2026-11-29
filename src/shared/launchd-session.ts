import { spawnSync } from "child_process";

export const ALWAYS_CAVEAT =
  "agents sign in there with a long-lived token from your secrets store (agents token set)";

export const ALWAYS_WHERE_WARNING =
  "agents keep running after logout; they sign in with the long-lived token, not the login keychain (see agent sign-in)";

export type LaunchctlRunner = () => { status: number | null; stdout: string };

const defaultRunner: LaunchctlRunner = () => {
  const r = spawnSync("launchctl", ["managername"], {
    encoding: "utf-8",
    timeout: 2000,
  });
  return { status: r.status, stdout: r.stdout ?? "" };
};

export function readLaunchdSession(
  run: LaunchctlRunner = defaultRunner,
  platform: NodeJS.Platform = process.platform,
): string | null {
  if (platform !== "darwin") return null;
  try {
    const r = run();
    const name = r.status === 0 ? r.stdout.trim() : "";
    return /^[A-Za-z]{1,32}$/.test(name) ? name : "unknown";
  } catch {
    return "unknown";
  }
}

let cached: string | null | undefined;

export function launchdSession(): string | null {
  if (cached === undefined) cached = readLaunchdSession();
  return cached;
}

export function webUpWarning(
  session: string | null | undefined,
  cli: string,
): string | null {
  if (session !== "Background" && session !== "System") return null;
  return `this shell runs outside the desktop login (${session}, e.g. ssh): a Den started here keeps running after logout but has no login keychain and no GUI, and its agents run here too. To run it as a service: ${cli} service install --mode always (${ALWAYS_CAVEAT}) or --mode login`;
}

export function endsAtLogout(session: string | null | undefined): boolean {
  return session === "Aqua" || session === "LoginWindow";
}

export function sessionWarning(
  session: string | null | undefined,
  cli: string,
  what: string,
): string | null {
  if (endsAtLogout(session))
    return `the ${what} runs in the desktop login (${session}): it stops when you log out. To keep it running: ${cli} service install --mode always (${ALWAYS_CAVEAT})`;
  if (session === "Background" || session === "System")
    return `the ${what} keeps running after logout (${session}); it has no login keychain and no GUI, so agents sign in with the long-lived token, and it uses secrets.onepassword.token for 1Password, headless browsers and Full Disk Access instead`;
  return null;
}
