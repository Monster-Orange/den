
import type { RawManifest, MigrationResult } from "../../shared/types/index.js";
import { CURRENT_SCHEMA_VERSION } from "./schema.js";


type MigrationFn = (manifest: RawManifest) => {
  manifest: RawManifest;
  change: string;
};

const MIGRATION_STEPS: Record<number, MigrationFn> = {
};


export function migrateManifest(
  input: Record<string, unknown> | RawManifest,
  toVersion: number = CURRENT_SCHEMA_VERSION,
): MigrationResult {
  if (toVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(
      `Cannot migrate to unsupported schema version ${toVersion}. ` +
        `Latest known version is ${CURRENT_SCHEMA_VERSION}.`,
    );
  }

  const fromVersion =
    typeof (input as Record<string, unknown>).version === "number"
      ? ((input as Record<string, unknown>).version as number)
      : 1;

  if (fromVersion > toVersion) {
    throw new Error(
      `Cannot downgrade manifest from v${fromVersion} to v${toVersion}.`,
    );
  }

  const changes: string[] = [];
  let current: RawManifest = { ...(input as RawManifest) };

  for (let v = fromVersion; v < toVersion; v++) {
    const step = MIGRATION_STEPS[v];
    if (!step) {
      throw new Error(
        `No migration step found from v${v} to v${v + 1}. ` +
          `This is a bug — please file an issue.`,
      );
    }
    const { manifest: next, change } = step(current);
    current = next;
    changes.push(change);
  }

  current = { ...current, version: toVersion } as RawManifest;

  return {
    manifest: current,
    fromVersion,
    toVersion,
    changes,
  };
}

export { CURRENT_SCHEMA_VERSION };
