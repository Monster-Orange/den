import { dockerSuiteRegex } from "./tests/docker-suites.mjs";
import quarantineList from "./tests/quarantine.cjs";
import testWorkersModule from "./tests/test-workers.cjs";

const { loadQuarantine, quarantinedFiles, quarantineMode } = quarantineList;

const workers = testWorkersModule.testWorkers();

const docker = (process.env.DEN_TEST_DOCKER ?? "").trim();
if (docker && docker !== "skip" && docker !== "only")
  throw new Error(`DEN_TEST_DOCKER is skip or only (got "${docker}")`);
const dockerIgnored = {
  skip: [dockerSuiteRegex()],
  only: [`^(?!.*${dockerSuiteRegex()})`],
}[docker];

const quarantine = quarantineMode();
const quarantineIgnored =
  quarantine === "only"
    ? (() => {
        const files = quarantinedFiles(loadQuarantine().entries);
        return files.length
          ? [
              `^(?!.*/(?:${files.map((f) => f.replace(/[.]/g, "\\.")).join("|")})$)`,
            ]
          : [".*"];
      })()
    : [];
const ignored =
  dockerIgnored || quarantineIgnored.length
    ? [...(dockerIgnored ?? []), ...quarantineIgnored]
    : undefined;

export default {
  ...(workers
    ? { maxWorkers: /^\d+$/.test(workers) ? Number(workers) : workers }
    : {}),
  preset: "ts-jest/presets/default-esm",
  testEnvironment: "node",
  roots: ["<rootDir>/tests"],
  testMatch: ["**/*.test.ts"],
  ...(ignored
    ? { testPathIgnorePatterns: ["/node_modules/", ...ignored] }
    : {}),
  extensionsToTreatAsEsm: [".ts"],
  moduleNameMapper: {
    "^@monster-orange/den/pw-guard$":
      "<rootDir>/src/gate/pw-guard-export.ts",
    "^chalk$": "<rootDir>/tests/__mocks__/chalk.cjs",
    "^inquirer$": "<rootDir>/tests/__mocks__/inquirer.cjs",
    "^k6/http$": "<rootDir>/tests/__mocks__/k6-http.cjs",
    "^(\\.{1,2}/.*)\\.js$": "$1",
    "^/([A-Za-z0-9_-]+)\\.js$": "<rootDir>/src/ui/server/public/$1.js",
    "^/kit/([A-Za-z0-9_-]+)\\.js$": "<rootDir>/packages/den-ui/src/$1.js",
    "^/([a-z][a-z0-9-]*)/ui/([a-z0-9][a-z0-9._-]*)\\.js$":
      "<rootDir>/src/$1/ui/$2.js",
  },
  transform: {
    "^.+\\.[jt]sx?$": [
      "ts-jest",
      {
        useESM: true,
        tsconfig: "./tsconfig.jest.json",
        diagnostics: false,
      },
    ],
  },
  collectCoverageFrom: [
    "src/**/*.ts",
    "!src/pillars/**",
    "!src/gate/pillars/**",
    "!src/scripts/**",
    "!src/**/*.d.ts",
    "!src/shared/**/index.ts",
    "!src/{sign-in/auth/token-providers,projects/environment-manager,secrets/stores}/index.ts",
    "!**/*.test.ts",
    "!src/sign-in/auth/auth0-helper.ts",
    "!src/sign-in/auth/token-refresh.ts",
    "!src/sign-in/auth/api-token.ts",
    "!src/sign-in/auth/token-providers/auth0.ts",
    "!src/projects/environment-manager/service-runner.ts",
    "!src/sessions/terminal/tabs.ts",
    "!src/gate/cli/test-runner.ts",
    "!src/edge/web-command.ts",
    "!src/ui/cli/index.ts",
    "!src/shared/cli/prompts.ts",
  ],
  coverageThreshold: {
    global: {
      branches: 80,
      functions: 80,
      lines: 80,
      statements: 80,
    },
  },
  coverageDirectory: "<rootDir>/coverage",
  setupFilesAfterEnv: ["<rootDir>/tests/setup.ts"],
  globalSetup: "<rootDir>/tests/global-setup.mjs",
  globalTeardown: "<rootDir>/tests/global-teardown.mjs",
  workerIdleMemoryLimit: "1GB",
  ...(quarantine
    ? {
        testEnvironment: "<rootDir>/tests/quarantine-env.cjs",
        reporters: ["default", "<rootDir>/tests/quarantine-reporter.cjs"],
      }
    : {}),
};
