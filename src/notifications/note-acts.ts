export interface NoteActs {
  link?: string;
  undo?: { approval: string };
  resume?: { workspace: string; agent: string };
}

export function noteActs(n: NoteActs): NoteActs {
  return {
    ...(n.link ? { link: n.link } : {}),
    ...(n.undo ? { undo: { approval: String(n.undo.approval) } } : {}),
    ...(n.resume ? { resume: { ...n.resume } } : {}),
  };
}
