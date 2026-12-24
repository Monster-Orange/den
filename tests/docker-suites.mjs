export const DOCKER_SUITES = [
  "tests/unit/edge/access-log.integration.test.ts",
  "tests/unit/edge/edge-aside-routes.integration.test.ts",
  "tests/unit/edge/edge-empty-routes.integration.test.ts",
  "tests/unit/edge/edge-include-takeover.integration.test.ts",
  "tests/unit/edge/edge-live-sync.integration.test.ts",
  "tests/unit/edge/edge-proof-labels.integration.test.ts",
  "tests/unit/edge/edge-proof-traefik.integration.test.ts",
  "tests/unit/edge/edge-terminal-key.browser.test.ts",
  "tests/unit/edge/edge-shared-den-2408.integration.test.ts",
  "tests/unit/edge/upstream-idle.integration.test.ts",
  "tests/unit/edge/proxy-route.integration.test.ts",
  "tests/unit/edge/stack-takeover-3127.integration.test.ts",
  "tests/unit/projects/rehearsal.integration.test.ts",
];

export const dockerSuiteRegex = () =>
  "/(" + DOCKER_SUITES.map((f) => f.replace(/[.]/g, "\\.")).join("|") + ")$";
