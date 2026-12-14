export interface StackConfig {
  name: string;
  repo: string;
  repoPath?: string;
  dir?: string;
  files: string[];
  routes: Record<string, string>;
  generate: string[];
  uses: string[];
  env: Record<string, string>;
  profiles: string[];
  entrypoint?: string;
  healthchecks?: Record<string, string[]>;
  serviceEnv?: Record<string, Record<string, string>>;
  secretEnv?: Record<string, string>;
  database?: StackDatabase;
}

export interface StackDatabase {
  service: string;
  stamp: string[];
  known: { service: string; run: string[] };
  heads: { service: string; run: string[] };
}

export interface ResolvedService {
  container_name?: string;
  ports?: unknown[];
  networks?: Record<string, unknown> | null;
  environment?: Record<string, string | null> | null;
}

export interface ResolvedProject {
  volumes?: Record<string, unknown>;
  name: string;
  services: Record<string, ResolvedService>;
  networks?: Record<string, { name?: string; external?: boolean }>;
}
