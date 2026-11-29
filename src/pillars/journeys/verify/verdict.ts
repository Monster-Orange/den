
import type { FailureKind } from "../runner.js";
import type { JourneyAssertion } from "../spec/schema.js";
import type { RunLedger } from "../tools/ledger.js";
import {
  runAssertions,
  type AssertionResult,
  type VerifierProbeClient,
} from "./assertions.js";

export interface VerifiableOutcome {
  failure_kind?: FailureKind;
}

export interface Verdict {
  passed: boolean;
  failure_kind?: FailureKind;
  results: AssertionResult[];
}

export function composeVerdict(
  outcome: VerifiableOutcome,
  results: AssertionResult[],
): Verdict {
  const verdict: Verdict = {
    passed:
      outcome.failure_kind === undefined &&
      results.every((result) => result.passed),
    results,
  };
  if (outcome.failure_kind !== undefined) {
    verdict.failure_kind = outcome.failure_kind;
  }
  return verdict;
}

export async function verifyJourney(
  assertions: readonly JourneyAssertion[],
  outcome: VerifiableOutcome & { ledger: RunLedger },
  client: VerifierProbeClient,
): Promise<Verdict> {
  const results = await runAssertions(assertions, outcome.ledger, client);
  return composeVerdict(outcome, results);
}
