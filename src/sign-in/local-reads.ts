import * as fs from "fs";
import * as path from "path";
import * as yaml from "yaml";
import { statSettled } from "../shared/stat-settled.js";

function configFiles(root: string, configFile: string): string[] {
  return [configFile, path.join("config", "local", "user.yml")].map((f) =>
    path.join(root, f),
  );
}

function setting(file: string): unknown {
  if (!fs.existsSync(file)) return undefined;
  const doc = yaml.parse(fs.readFileSync(file, "utf-8")) as {
    web?: { local_reads_need_proof?: unknown } | null;
  } | null;
  return doc?.web?.local_reads_need_proof;
}

export function readLocalReadsNeedProof(
  root: string,
  configFile: string,
): boolean {
  const [team, user] = configFiles(root, configFile);
  const value = setting(user!) ?? setting(team!);
  return value !== undefined && value !== null && value !== false;
}

function filesKey(files: string[]): { key: string; newest: number } {
  let newest = 0;
  const key = files.map((file) => {
    const st = fs.statSync(file, { throwIfNoEntry: false });
    newest = Math.max(newest, st?.mtimeMs ?? 0);
    return st ? `${st.mtimeMs}:${st.size}` : "";
  });
  return { key: key.join("|"), newest };
}

export function localReadsGate(
  root: string,
  configFile: string,
): () => boolean {
  const files = configFiles(root, configFile);
  let seen: { key: string; readAt: number; on: boolean } | null = null;
  return () => {
    const { key, newest } = filesKey(files);
    if (seen?.key !== key || !statSettled({ mtimeMs: newest }, seen.readAt)) {
      const readAt = Date.now();
      let on = seen?.on ?? false;
      try {
        on = readLocalReadsNeedProof(root, configFile);
      } catch {
        on = seen?.on ?? false;
      }
      seen = { key, readAt, on };
    }
    return seen.on;
  };
}
