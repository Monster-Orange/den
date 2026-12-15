export interface SettingsPassDeps {
  teamMode?(): "notify" | "ask" | "auto" | "off";
  idle(): Promise<boolean>;
  settingsChange?(): Promise<{ id: string; by: string | null } | null>;
  askRestart?(reason: string, id: string): Promise<boolean>;
  restartForSettings?(
    reason: string,
    id: string,
  ): Promise<{ ok: boolean; error?: string }>;
  takeSettings?(id: string): Promise<string | null>;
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
  const version = `settings-${change.id.slice(0, 8)}`;
  const say = () =>
    d.notice(
      version,
      `${who} changed this Den's settings; Den needs a restart`,
      {
        key: "bell.m.settingsChanged",
        vars: { who },
      },
    );
  const takeNow = async () => {
    const why = await d.takeSettings?.(change.id);
    if (!why) return say();
    d.log?.(`update check: settings: ${why}`);
    d.notice(version, `${who} changed this Den's settings: ${why}`, {
      key: "bell.m.settingsBlocked",
      vars: { who, why },
    });
  };
  if (mode === "auto") {
    if (!(await d.idle().catch(() => false))) return;
    told.set(d, change.id);
    const r = await d.restartForSettings?.(reason, change.id);
    if (r && !r.ok) await takeNow();
    return;
  }
  told.set(d, change.id);
  if (await d.askRestart?.(reason, change.id)) say();
  else await takeNow();
}
