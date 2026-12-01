
export type EdgeKind = "infra" | "http" | "jwks" | "event";

export type EdgeBlocking = "hard" | "soft";

export type Confidence = "high" | "medium" | "low";

export interface DerivedEdge {
  from: string;
  to: string;
  kind: EdgeKind;
  blocking: EdgeBlocking;
  signal: string;
  evidence: string;
  confidence: Confidence;
  ordering?: boolean;
}

export interface DerivedGraph {
  nodes: string[];
  edges: DerivedEdge[];
}

export interface ScannedFile {
  rel: string;
  abs: string;
  content: string;
}

export interface ScannedRepo {
  repoName: string;
  repoPath: string;
  files: ScannedFile[];
}
