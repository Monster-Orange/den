export interface WatchPumpDeps {
  tick: () => Promise<void>;
  deliver: () => Promise<void>;
  followUps: () => Promise<void>;
  everyMs: number;
  log?: (line: string) => void;
}

export function startWatchPump(d: WatchPumpDeps): () => void {
  const note = (e: unknown) =>
    d.log?.(
      `github watch: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
    );
  const alone = (run: () => Promise<void>) => {
    let busy = false;
    return () => {
      if (busy) return;
      busy = true;
      run()
        .catch(note)
        .finally(() => (busy = false));
    };
  };
  const timers = [
    setInterval(alone(d.tick), d.everyMs),
    setInterval(() => void d.deliver().catch(note), d.everyMs),
    setInterval(alone(d.followUps), d.everyMs),
  ];
  for (const t of timers) t.unref();
  return () => timers.forEach(clearInterval);
}
