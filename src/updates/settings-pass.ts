export interface SettingsPassDeps {
  teamMode?(): "notify" | "ask" | "auto" | "off";
  idle(): Promise<boolean>;
  settingsChange?(): Promise<{ id: string; by: string | null } | null>;
  askRestart?(reason: string): Promise<void>;
  restartForSettings?(reason: string): Promise<{ ok: boolean; error?: string }>;
  notice(
    version: string,
    text: string,
    msg: { key: string; vars: Record<string, string> },
  ): void;
  log?(line: string): void;
}

const told = new WeakMap<SettingsPassDeps, string>();

export async function settingsPass(d: SettingsPassDeps): Promise<void> {
  const mode = d.teamMode?.();
  if (!d.settingsChange || mode === "off") return;
  const change = await d.settingsChange().catch(() => null);
  if (!change || told.get(d) === change.id) return;
  const who = change.by ?? "The maintainer";
  const reason = `${who} changed this Den's settings`;
  if (mode === "auto") {
    if (!(await d.idle().catch(() => false))) return;
    told.set(d, change.id);
    const r = await d.restartForSettings?.(reason);
    if (r && !r.ok)
      d.log?.(`update check: settings restart: ${r.error ?? "didn't run"}`);
    return;
  }
  told.set(d, change.id);
  if (mode !== "notify") await d.askRestart?.(reason);
  d.notice(
    "settings",
    `${who} changed this Den's settings; Den needs a restart`,
    {
      key: "bell.m.settingsChanged",
      vars: { who },
    },
  );
}
