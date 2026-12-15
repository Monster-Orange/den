export interface EnvironmentConfig {
  name: string;
  baseUrls: {
    web: string;
    api: string;
    services: Record<string, string>;
  };
  auth?: AuthConfig;
  auth0?: {
    domain: string;
    clientId: string;
    audience: string;
    clientSecretEnvFile?: string;
  };
  timeouts: {
    api: number;
    pageLoad: number;
  };
}

export type AuthProviderName = "auth0" | "cognito" | "local-jwt" | "none";

export interface AuthConfig {
  provider: AuthProviderName;
  browser?: BrowserLoginConfig;
  cognito?: {
    region: string;
    clientId: string;
    useIdToken?: boolean;
  };
  localJwt?: {
    secretKey: string;
    issuer?: string;
    audience?: string;
    ttlSeconds?: number;
    claims?: Record<string, unknown>;
  };
}

export interface BrowserLoginConfig {
  loginPath?: string;
  signedInPath?: string;
}

export interface Credentials {
  regular: {
    username: string;
    password: string;
    auth0ClientId?: string;
  };
  elevated?: {
    username: string;
    password: string;
  };
  lastUpdated: string;
}

export interface TestResult {
  timestamp: string;
  pillar: Pillar;
  environment: string;
  test: string;
  status: "passed" | "failed" | "skipped";
  duration: number;
  user: string;
  error?: string;
  screenshot?: string;
  trace?: string;
  metadata?: Record<string, unknown>;
}

export interface SlackConfig {
  webhookUrl: string;
  enabled: boolean;
  notifyOn: {
    testComplete: boolean;
    testFailure: boolean;
    thresholdExceeded: boolean;
  };
  thresholds: {
    failurePercentage: number;
  };
  channel: string;
}

export interface TestSummary {
  pillar: string;
  environment: string;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  duration: number;
  passRate: number;
}

export interface FlakyTest {
  test: string;
  runs: number;
  failures: number;
  flakyRate: number;
}

export interface TrendData {
  date: string;
  passRate: number;
  avgDuration: number;
  totalTests: number;
}

export type Environment =
  | "local"
  | "dev"
  | "sandbox"
  | "staging"
  | "beta"
  | "prod"
  | "production";
export type Pillar =
  | "synthetic"
  | "integration"
  | "performance"
  | "smoke"
  | "journeys"
  | "security"
  | "suites";

export interface ValidationError {
  path: string;
  message: string;
  suggestion?: string;
  file?: string;
}

export interface ValidationResult {
  valid: boolean;
  version: number;
  errors: ValidationError[];
  warnings: ValidationError[];
}

export type LogSource =
  | { type: "process"; distinct?: boolean }
  | { type: "shell"; cmd: string; distinct?: boolean }
  | {
      type: "cloudwatch";
      logGroup: string;
      logStream?: string;
      region?: string;
      distinct?: boolean;
    };

export type ServiceHealthConfig =
  | { type?: "http"; url: string; label?: string }
  | { type: "shell"; cmd: string; label?: string }
  | ({ type: "container"; label?: string } & (
      | { project: string; service: string; container_name?: undefined }
      | { container_name: string; project?: undefined; service?: undefined }
    ));

export type CommandDef =
  | string
  | { cmd: string; detachable?: boolean; interactive?: boolean };

export type DependsOnEntry = string | { service: string; wait?: boolean };

export interface ServiceManagementConfig {
  commands?: Partial<Record<Environment, Record<string, CommandDef>>>;
  logs?: Partial<Record<Environment, LogSource>>;
  health?: Partial<Record<Environment, ServiceHealthConfig>>;
  urls?: Partial<Record<Environment, string>>;
  links?: ServiceLink[];
  depends_on?: DependsOnEntry[];
  security?: { openapi?: Partial<Record<Environment, string>>; skip?: boolean };
  runs?: Partial<Record<Environment, ServiceRunsValue>>;
  target?: ServiceTargetConfig;
  secret_env?: Record<string, string>;
}

export type ServiceRunsValue = "local" | "remote";

export interface ServiceTargetConfig {
  env: string;
  account?: string;
  url?: string;
  expect?: number | number[];
}

export interface ServiceLink {
  label: string;
  urls: Partial<Record<Environment, string>>;
}

export interface ReleaseSourceConfig {
  version?: string;
  field?: string;
  deployment?: string;
}

export interface ReleaseManifestConfig {
  workflow?: string;
  environments?: Partial<Record<Environment, ReleaseSourceConfig>>;
}

export interface TestSuiteConfig {
  cmd: string;
  cwd?: string;
  label?: string;
  environments?: Environment[];
}

export interface SmokeStorageFixtureConfig {
  endpoint?: string;
  endpointFromEnv?: string;
  apiEndpoint?: string;
  apiEndpointFromEnv?: string;
  bucket?: string;
  bucketFromEnv?: string;
  accessKey?: string;
  accessKeyFromEnv?: string;
  secretKey?: string;
  secretKeyFromEnv?: string;
  cleanupContext?: SmokeCleanupContextConfig;
  setup?: CommandDef;
  teardown?: CommandDef;
  adminProbePath?: string;
  adminProbe403Hint?: string;
  teardownEnv?: Record<string, string | number | boolean>;
}

export interface SmokeObjectStoreCleanupTargetConfig {
  endpoint?: string;
  endpointFromEnv?: string;
  bucket?: string;
  bucketFromEnv?: string;
  accessKey?: string;
  accessKeyFromEnv?: string;
  secretKey?: string;
  secretKeyFromEnv?: string;
}

export interface SmokeCleanupContextConfig {
  objectStores?: Record<string, SmokeObjectStoreCleanupTargetConfig>;
}

export interface SmokeCleanupFixtureConfig {
  setup?: CommandDef;
  teardown: CommandDef;
  adminProbePath?: string;
  adminProbe403Hint?: string;
  teardownEnv?: Record<string, string | number | boolean>;
}

export interface SmokeFixturesConfig {
  storage?: Partial<Record<Environment, SmokeStorageFixtureConfig>>;
  cleanup?: Partial<Record<Environment, SmokeCleanupFixtureConfig>>;
}

export interface SmokeServiceConfig {
  testDir: string;
  testMatch: string;
  baseUrlKey: "api" | "web";
  auth: ("admin" | "user" | "beta")[];
  fixtures?: SmokeFixturesConfig;
}

export type PerfOptionalFieldType = "boolean" | "select" | "string" | "number";

export interface PerfOptionalField {
  name: string;
  label: string;
  type: PerfOptionalFieldType;
  env: string;
  default?: string | number | boolean;
  description?: string;
  options?: Array<{ value: string; label: string }>;
  emit?: string;
  disabledWhen?: { field: string; equals: string | number | boolean };
}

export interface PerformanceServiceConfig {
  enabled?: boolean;
  testDir: string;
  testMatch: string;
  baseUrlKey: "api" | "web";
  service: string;
  tags?: string[];
  fixtures?: SmokeFixturesConfig;
  optionalFields?: PerfOptionalField[];
}

export type PerformanceModuleConfig = PerformanceServiceConfig;

export interface SyntheticsConfig {
  testDir: string;
  testMatch: string;
  baseUrlKey: "api" | "web";
  auth: ("admin" | "user" | "beta")[];
}

export interface JourneysConfig {
  testDir: string;
  testMatch: string;
  app?: unknown;
}

export interface GitHubManifestConfig {
  environments?: Partial<Record<Environment, string>>;
}

export type SecurityMode = "baseline" | "api" | "full";

export interface SecurityServiceConfig {
  baseUrlKey?: "api" | "web";
  hosts?: Partial<Record<Environment, string[]>>;
  openapi?: string;
  auth?: ("admin" | "user" | "beta")[];
  exclude?: string[];
  modes?: Partial<Record<Environment, SecurityMode[]>>;
}

export interface RawManifest {
  name: string;
  entrypoint?: string;
  smoke?: Record<string, SmokeServiceConfig>;
  performance?: Record<string, PerformanceServiceConfig>;
  synthetics?: SyntheticsConfig;
  journeys?: JourneysConfig;
  security?: Record<string, SecurityServiceConfig>;
  services?: Record<string, ServiceManagementConfig>;
  github?: GitHubManifestConfig;
  release?: ReleaseManifestConfig;
  tests?: Record<string, TestSuiteConfig>;
  verify?: unknown;
  application?: string;
  kind?: RepoKind;
  contributes_to?: string[];
  agents?: "api_only";
  data_paths?: string[];
  machine?: string;
  compose?: ManifestComposeConfig;
}

export type RepoKind = "service" | "module" | "library";

export interface ManifestComposeConfig {
  name?: string;
  dir?: string;
  files?: string[];
  routes?: Record<string, string>;
  generate?: string[];
  uses?: string[];
  env?: Record<string, string | number | boolean>;
  profiles?: string[];
  healthchecks?: Record<string, string[]>;
  service_env?: Record<string, Record<string, string | number | boolean>>;
  secret_env?: Record<string, string>;
  database?: {
    service: string;
    stamp: string[];
    known: { service: string; run: string[] };
    heads: { service: string; run: string[] };
  };
}

export interface MigrationResult {
  manifest: RawManifest;
  fromVersion: number;
  toVersion: number;
  changes: string[];
}

export interface DiscoveredRepo {
  repoName: string;
  repoPath: string;
  manifest: RawManifest;
}

export interface ServiceCatalogEntry {
  gh?: string;
  remote?: string;
}

export type ServiceCatalog = Record<string, ServiceCatalogEntry>;

export interface WorkspaceServiceEntry {
  autostart?: boolean;
  mode: "dev-managed" | "managed";
  path?: string;
  branch?: string;
}

export interface WorkspaceConfig {
  fixture_made?: true;
  name?: string;
  agents?: {
    runtimes?: Record<string, { bin?: unknown } | null>;
    permission?: unknown;
    hub_tools_restart?: unknown;
    max_per_project?: unknown;
    mcp_servers?: unknown;
    event_feeds?: unknown;
  };
  approvals?: unknown;
  services: Record<string, WorkspaceServiceEntry>;
  directory?: string;
  repos?: Record<string, string>;
  editor?: string;
  seeded_repos?: string[];
  org?: string;
  stack_namespace?: string;
  hub_project?: unknown;
  hub_rename?: unknown;
  hub_create?: unknown;
}

export interface WorkspacesFile {
  active: string[];
  focus?: string;
  workspaces: Record<string, WorkspaceConfig>;
  seed_declined?: true;
  legacy_default?: "removed" | "answered";
}

export interface ResolvedService {
  address: string;
  repoName: string;
  subsystem: string;
  repoPath: string;
  branch: string | null;
  mode: "dev-managed" | "managed";
  stack?: { name: string; service?: string };
}

export interface TokenSet {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  [key: string]: unknown;
}
