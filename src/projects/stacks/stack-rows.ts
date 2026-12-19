export interface ComposeRow {
  project: string;
  service: string;
  state: string;
  status: string;
  name?: string;
}

export function judgeStackRows(
  rows: ComposeRow[],
  project: string,
  service?: string,
  expected: readonly string[] = [],
): { ok: boolean; detail: string } {
  const mine = rows.filter(
    (r) => r.project === project && (!service || r.service === service),
  );
  if (!mine.length)
    return {
      ok: false,
      detail: `${project}${service ? `/${service}` : ""}: not running`,
    };
  const bad = mine.filter(
    (r) =>
      r.state !== "running" ||
      /\((unhealthy|health: starting)\)/.test(r.status),
  );
  const have = new Set(mine.map((r) => r.service));
  const wrong = [
    ...bad.map((r) => `${r.service}\t${r.state}\t${r.status}`),
    ...expected.filter((n) => !have.has(n)).map((n) => `${n}\tno container`),
  ];
  return wrong.length
    ? { ok: false, detail: wrong.join("; ") }
    : { ok: true, detail: `${mine.length} container(s) running` };
}
