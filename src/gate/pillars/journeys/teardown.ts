
import type {
  CleanupRequest,
  LedgerEntry,
  RunLedger,
  UnmanagedMutationWarning,
} from "./tools/ledger.js";

export type TeardownHttpClient = (
  request: CleanupRequest,
) => Promise<{ status: number }>;

export interface TeardownResultItem {
  entry: LedgerEntry;
  ok: boolean;
  status?: number;
  error?: string;
}

export interface TeardownReport {
  results: TeardownResultItem[];
  failures: TeardownResultItem[];
  unmanagedWarnings: readonly UnmanagedMutationWarning[];
  interceptionErrors: readonly string[];
}

export async function teardownLedger(
  ledger: RunLedger,
  httpClient: TeardownHttpClient,
): Promise<TeardownReport> {
  const results: TeardownResultItem[] = [];

  for (const entry of [...ledger.entries].reverse()) {
    try {
      const response = await httpClient(entry.cleanup);
      results.push({
        entry,
        ok: response.status >= 200 && response.status < 300,
        status: response.status,
      });
    } catch (error) {
      results.push({
        entry,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return {
    results,
    failures: results.filter((result) => !result.ok),
    unmanagedWarnings: ledger.warnings,
    interceptionErrors: ledger.interceptionErrors,
  };
}
