

export const OP_TEST_VAULT = "test-accounts";



export const HEALTH_CHECK_TIMEOUT_MS = 3_000;
export const HOSTED_HEALTH_CHECK_TIMEOUT_MS = 10_000;

export const CLI_SPAWN_TIMEOUT_MS = 5_000;

export const STACK_HEALTH_UNKNOWN_EXIT = 3;

export const GH_API_TIMEOUT_MS = 15_000;

export const OP_CLI_TIMEOUT_MS = 60_000;

export const GIT_REMOTE_TIMEOUT_MS = 2_000;

export const DAEMON_QUICK_EXIT_MS = 3_000;

export const DAEMON_RETRY_DELAY_MS = 5_000;

export const LIVE_TAIL_LINES = 500;

export const DETACH_WINDOW_MS = 5_000;

export const READINESS_TIMEOUT_MS = 60_000;

export const READINESS_INTERVAL_MS = 1_000;

export const DAEMON_SHUTDOWN_GRACE_MS = 5_000;


export const BRANCH_CACHE_TTL_MS = 60_000;

export const REPO_CACHE_TTL_MS = 5 * 60_000;


export const MAX_LOG_BYTES = 128 * 1024 * 1024;

export const ROTATED_KEEP_BYTES = 32 * 1024 * 1024;

export const LOG_SWEEP_INTERVAL_MS = 15 * 60_000;


export const TEST_FILE_EXTENSIONS: Record<string, string[]> = {
  smoke: [".smoke.ts"],
  synthetic: [".spec.ts", ".test.ts"],
  integration: [".spec.ts", ".test.ts"],
  performance: [".js"],
};

export const SKIP_TEST_DIRS = [
  "user-flows",
  "helpers",
  "fixtures",
  "utils",
] as const;


export const DEFAULT_PORT = 7777;

export const RESERVED_DEN_PORTS: readonly number[] = [7778, 7791, 7799];
