export interface NoteActs {
  link?: string;
  undo?: { approval: string };
  resume?: { workspace: string; agent: string };
  pair?: { from: number; to: number };
}

export function noteActs(n: NoteActs): NoteActs {
  return {
    ...(n.link ? { link: n.link } : {}),
    ...(n.undo ? { undo: { approval: String(n.undo.approval) } } : {}),
    ...(n.resume ? { resume: { ...n.resume } } : {}),
    ...(n.pair
      ? { pair: { from: Number(n.pair.from), to: Number(n.pair.to) } }
      : {}),
  };
}
