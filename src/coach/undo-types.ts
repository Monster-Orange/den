export interface UndoStart {
  persona: string;
  workspace: string;
  before: string | null;
  seed?: string;
}

export interface ApplyUndo extends UndoStart {
  after: string | null;
  record?: { agent: string; added: string[] };
  agent?: string;
  rules?: string[];
  relies?: string[];
  held?: { blocks: string[]; rules: string[] };
}

export interface Asks {
  rules: string[];
  texts: string[];
}

export interface Left {
  remove: string[];
  change: string[];
}

export interface UndoDeps {
  sourceOf?: (persona: string, workspace: string) => string | null;
  asksOf?: (finding: string) => Asks | null;
}
