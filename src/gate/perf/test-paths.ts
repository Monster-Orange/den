import * as path from "path";
import { getDistRoot } from "../../shared/paths.js";

export const PERF_DIST_TESTS_DIR = path.join("tests", "pillars", "perf");

export const PERF_TEST_ENTRY = "test.js";

export function getPerfTestsRoot(root: string = getDistRoot()): string {
  return path.resolve(root, PERF_DIST_TESTS_DIR);
}

export function getPerfTestFile(
  moduleName: string,
  root: string = getDistRoot(),
): string {
  return path.join(getPerfTestsRoot(root), moduleName, PERF_TEST_ENTRY);
}
