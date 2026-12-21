export const endedChip = (r) =>
  r?.ended?.why === "pr_done" ? "ag.chip.ended" : null;

export const lossList = (rows) =>
  (rows ?? [])
    .filter((r) => r.loses?.length)
    .map((r) => ({ agent: r.agent, loses: r.loses }));
