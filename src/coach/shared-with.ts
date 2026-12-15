export interface SharedRecord {
  id: string;
  persona?: string;
  workspace?: string;
}

export function sharedWith(
  finding: { agent?: string; persona?: string; workspace?: string },
  records: readonly SharedRecord[],
  originIn: (workspace: string) => string | null,
): string[] {
  const own = finding.workspace ? originIn(finding.workspace) : null;
  const follows = (r: SharedRecord) =>
    r.workspace === finding.workspace ||
    (own !== "project" && !!r.workspace && originIn(r.workspace) !== "project");
  return records
    .filter(
      (r) =>
        r.persona === finding.persona && r.id !== finding.agent && follows(r),
    )
    .map((r) =>
      r.workspace && r.workspace !== finding.workspace
        ? `${r.id} (${r.workspace})`
        : r.id,
    )
    .sort();
}
