
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";
import { execSync } from "child_process";
import * as yaml from "yaml";
import type { RawManifest, Environment } from "../../shared/types/index.js";
import { listMakeTargets } from "../../shared/environment-manager/make-targets.js";
import { readDenConfig } from "../../shared/den-config.js";
import { getInvokeCwd } from "../../shared/paths.js";
import { loadAwsProfiles } from "../../shared/environment/aws-profiles.js";

import { product } from "../../shared/product.js";

export interface ServiceInitConfig {
  name: string;
  healthUrl?: string;
  healthCmd?: string;
}

export interface InitOptions {
  name: string;
  services: ServiceInitConfig[];
  entrypoint?: string;
  makeTargets?: string[];
  envHealthUrls?: Record<string, string>;
  envLogGroups?: Record<string, string>;
}

export type InitManifest = RawManifest & { version: number };

export interface StackDetectionResult {
  services: string[];
  ports?: Record<string, number>;
  localPort?: number;
  language?: string;
}


export function detectStackConfig(
  repoPath: string,
): StackDetectionResult | null {
  const candidates = [
    path.join(repoPath, "stack.yml"),
    path.join(repoPath, ".stack.yml"),
    path.join(repoPath, ".stack.yaml"),
  ];

  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) return null;

  try {
    const raw = fs.readFileSync(found, "utf-8") as string;
    const parsed = yaml.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== "object") return null;

    let serviceNames: string[] = [];
    let ports: Record<string, number> | undefined;
    if (parsed.services && typeof parsed.services === "object") {
      const servicesBlock = parsed.services as Record<
        string,
        Record<string, unknown>
      >;
      serviceNames = Object.keys(servicesBlock);
      const collected: Record<string, number> = {};
      for (const [svcName, svcConfig] of Object.entries(servicesBlock)) {
        if (typeof svcConfig?.port === "number") {
          collected[svcName] = svcConfig.port;
        }
      }
      if (Object.keys(collected).length > 0) ports = collected;
    }

    const localPort = extractLocalPort(parsed);

    const language =
      typeof parsed.language === "string" ? parsed.language : undefined;

    if (
      serviceNames.length === 0 &&
      localPort === undefined &&
      language === undefined
    ) {
      return null;
    }

    return {
      services: serviceNames,
      ports,
      localPort,
      language,
    };
  } catch {
    return null;
  }
}

function extractLocalPort(parsed: Record<string, unknown>): number | undefined {
  const config = parsed.config as Record<string, unknown> | undefined;
  if (!config || typeof config !== "object") return undefined;
  const local = config.local as Record<string, unknown> | undefined;
  const defaults = config.defaults as Record<string, unknown> | undefined;
  const raw = local && local.PORT !== undefined ? local.PORT : defaults?.PORT;
  return coerceNumber(raw);
}

function coerceNumber(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

export function defaultLocalHealthUrl(
  repoName: string,
  localPort?: number,
): string {
  const port = localPort ?? 80;
  const host = port === 80 ? repoName : `${repoName}:${port}`;
  return `http://${host}/healthz`;
}


export interface PulumiEnvInfo {
  appSubdomain?: string;
  albSubdomain?: string;
  healthPath?: string;
}

export function detectPulumiDeployment(
  targetDir: string,
): Record<string, PulumiEnvInfo> {
  const files: Record<string, string> = {
    dev: "Pulumi.dev.yaml",
    sandbox: "Pulumi.sandbox.yaml",
    staging: "Pulumi.staging.yaml",
    production: "Pulumi.prod.yaml",
  };
  const envs: Record<string, PulumiEnvInfo> = {};
  for (const [env, file] of Object.entries(files)) {
    const p = path.join(targetDir, "pulumi", file);
    try {
      if (!fs.existsSync(p)) continue;
      const parsed = yaml.parse(fs.readFileSync(p, "utf-8")) as Record<
        string,
        unknown
      > | null;
      const cfg = (
        parsed && typeof parsed.config === "object" ? parsed.config : parsed
      ) as Record<string, unknown> | null;
      if (!cfg) continue;
      const bySuffix = (suffix: string): string | undefined => {
        for (const [k, v] of Object.entries(cfg)) {
          if (k.endsWith(`:${suffix}`) && typeof v === "string") return v;
        }
        return undefined;
      };
      const info: PulumiEnvInfo = {
        appSubdomain: bySuffix("app_subdomain"),
        albSubdomain: bySuffix("alb_subdomain"),
        healthPath: bySuffix("alb_health_check_path"),
      };
      if (info.appSubdomain || info.albSubdomain || info.healthPath) {
        envs[env] = info;
      }
    } catch {
      /* empty */
    }
  }
  return envs;
}

function envDomainFromTemplate(template: string): string | null {
  try {
    const host = new URL(template.replaceAll("{repo}", "x")).hostname;
    const i = host.indexOf(".internal.");
    return i >= 0 ? host.slice(i + ".internal.".length) : null;
  } catch {
    return null;
  }
}

export function buildEnvHealthUrls(
  name: string,
  pulumiEnvs: Record<string, PulumiEnvInfo>,
  templates: Record<string, string> | undefined,
  localPathHint?: string,
): Record<string, string> {
  const urls: Record<string, string> = {};
  for (const [env, info] of Object.entries(pulumiEnvs)) {
    const template = templates?.[env];
    const healthPath = info.healthPath ?? localPathHint ?? "/healthz";
    if (info.appSubdomain) {
      const domain = template ? envDomainFromTemplate(template) : null;
      if (domain)
        urls[env] = `https://${info.appSubdomain}.${domain}${healthPath}`;
    } else if (info.albSubdomain && template) {
      const u = new URL(template.replaceAll("{repo}", name));
      u.pathname = healthPath;
      urls[env] = u.toString();
    }
  }
  return urls;
}


export function detectCloudwatchLogGroups(
  repoName: string,
  awsProfiles: Record<string, string>,
  opts: {
    region?: string;
    execImpl?: (cmd: string) => string;
  } = {},
): Record<string, string> {
  const region = opts.region ?? "us-east-1";
  const exec =
    opts.execImpl ??
    ((cmd: string): string =>
      execSync(cmd, {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 5_000,
      }));
  const snake = repoName.replaceAll("-", "_");
  const candidates = [
    `/${snake}`,
    `/${repoName}`,
    `/aws/ecs/${repoName}`,
    `/aws/ecs/${snake}`,
    `/aws/ec2/${snake}`,
  ];
  const found: Record<string, string> = {};
  for (const [env, profile] of Object.entries(awsProfiles)) {
    const envToken = env === "production" ? "prod" : env;
    for (const prefix of candidates) {
      try {
        const raw = exec(
          `aws logs describe-log-groups --log-group-name-prefix "${prefix}" ` +
            `--profile "${profile}" --region "${region}" ` +
            `--query 'logGroups[].logGroupName' --output json`,
        );
        const names = JSON.parse(raw) as string[];
        const hit = names.find(
          (n) => n === prefix || n === `${prefix}/${envToken}`,
        );
        if (hit) {
          found[env] = hit;
          break;
        }
      } catch {
        /* empty */
      }
    }
  }
  return found;
}


export async function detectLiveHealthPath(
  repoName: string,
  opts: {
    port?: number;
    declaredPath?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<{ path: string; status: number } | null> {
  const f = opts.fetchImpl ?? fetch;
  const host =
    opts.port && opts.port !== 80 ? `${repoName}:${opts.port}` : repoName;
  const candidates = [
    ...new Set(
      [
        opts.declaredPath,
        "/healthz",
        "/api/health",
        "/health",
        "/livez",
        "/readyz",
      ].filter((p): p is string => !!p),
    ),
  ];
  for (const p of candidates) {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 1500);
      const res = await f(`http://${host}${p}`, {
        signal: ctl.signal,
        redirect: "manual",
      });
      clearTimeout(t);
      if (res.status >= 200 && res.status < 300)
        return { path: p, status: res.status };
    } catch {
      return null;
    }
  }
  return null;
}


export function buildInitManifest(opts: InitOptions): InitManifest {
  const manifest: InitManifest = {
    version: 1,
    name: opts.name,
  };

  if (opts.services.length > 1 && opts.entrypoint) {
    manifest.entrypoint = opts.entrypoint;
  }

  const STANDARD = ["up", "down", "setup", "restart"];
  const detected = opts.makeTargets
    ? STANDARD.filter((t) => opts.makeTargets!.includes(t))
    : [];
  const cmdNames = detected.length > 0 ? detected : ["up", "down", "restart"];
  const localCommands: Record<string, string> = {};
  for (const t of cmdNames) localCommands[t] = `make ${t}`;

  if (opts.services.length > 0) {
    manifest.services = {};
    for (const svc of opts.services) {
      const serviceEntry: NonNullable<RawManifest["services"]>[string] = {
        commands: {
          local: { ...localCommands },
        },
      };

      if (svc.healthUrl) {
        serviceEntry.health = { local: { url: svc.healthUrl } };
      } else if (svc.healthCmd) {
        serviceEntry.health = {
          local: { type: "shell", cmd: svc.healthCmd },
        };
      }

      const isPrimary =
        opts.services.length === 1 || svc.name === opts.entrypoint;
      if (isPrimary && opts.envHealthUrls) {
        serviceEntry.health = serviceEntry.health ?? {};
        for (const [env, template] of Object.entries(opts.envHealthUrls)) {
          if (env === "local") continue;
          serviceEntry.health[env as Environment] = {
            url: template.replaceAll("{repo}", opts.name),
          };
        }
      }

      if (isPrimary && opts.envLogGroups) {
        for (const [env, logGroup] of Object.entries(opts.envLogGroups)) {
          if (env === "local") continue;
          serviceEntry.logs = serviceEntry.logs ?? {};
          serviceEntry.logs[env as Environment] = {
            type: "cloudwatch",
            logGroup,
          };
        }
      }

      manifest.services![svc.name] = serviceEntry;
    }
  }

  return manifest;
}


export function mergeManifestPreserving(
  existing: RawManifest | null,
  generated: RawManifest,
): RawManifest {
  if (!existing) return generated;

  const OWNED_KEYS = new Set(["version", "name", "entrypoint", "services"]);
  const existingRec = existing as unknown as Record<string, unknown>;
  const generatedRec = generated as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(existingRec)) {
    if (OWNED_KEYS.has(key) || value === undefined) continue;
    if (generatedRec[key] === undefined) generatedRec[key] = value;
  }

  if (!existing.services || !generated.services) return generated;

  const oldKeys = Object.keys(existing.services);
  const newKeys = Object.keys(generated.services);

  for (const [name, genSvc] of Object.entries(generated.services)) {
    const oldSvc =
      existing.services[name] ??
      (oldKeys.length === 1 && newKeys.length === 1
        ? existing.services[oldKeys[0]]
        : undefined);
    if (!oldSvc) continue;

    if (oldSvc.commands) {
      genSvc.commands = genSvc.commands ?? {};
      for (const [env, cmds] of Object.entries(oldSvc.commands)) {
        if (!cmds) continue;
        genSvc.commands[env as Environment] = {
          ...(genSvc.commands[env as Environment] ?? {}),
          ...cmds,
        };
      }
    }

    if (oldSvc.health) {
      const merged = { ...(genSvc.health ?? {}) };
      for (const [env, cfg] of Object.entries(oldSvc.health)) {
        if (env === "local" || !cfg) continue;
        merged[env as Environment] = cfg;
      }
      if (Object.keys(merged).length > 0) genSvc.health = merged;
    }

    if (oldSvc.logs) {
      genSvc.logs = { ...(genSvc.logs ?? {}), ...oldSvc.logs };
    }

    if (oldSvc.depends_on && !genSvc.depends_on) {
      genSvc.depends_on = oldSvc.depends_on;
    }
  }
  return generated;
}


export function formatManifestYaml(manifest: Record<string, unknown>): string {
  const header = [
    `# ${product().manifestYml} — service manifest (format: see the Den README)`,
    "#",
    "# Dependency ORDER is derived automatically from real signals (SDK imports,",
    "# *_URL env vars, IaC refs, EventBridge rules) — you do NOT need depends_on.",
    "# Add depends_on only for an explicit `wait: true` readiness gate.",
    "",
  ].join("\n");

  const { version, name, ...rest } = manifest;
  const ordered: Record<string, unknown> = {};
  if (version !== undefined) ordered.version = version;
  if (name !== undefined) ordered.name = name;
  Object.assign(ordered, rest);

  return header + yaml.stringify(ordered, { lineWidth: 100 });
}


/* istanbul ignore next */
function prompt(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

/* istanbul ignore next */
export async function runInit(
  targetDir: string = getInvokeCwd(),
): Promise<void> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const denYmlPath = path.join(targetDir, `${product().manifestYml}`);

    if (fs.existsSync(denYmlPath)) {
      const answer = await prompt(
        rl,
        `${product().manifestYml} already exists. Overwrite? (y/N): `,
      );
      if (!answer.match(/^y$/i)) {
        console.log("Aborted.");
        return;
      }
    }

    let existingManifest: RawManifest | null = null;
    try {
      existingManifest = yaml.parse(
        fs.readFileSync(denYmlPath, "utf-8"),
      ) as RawManifest;
    } catch {
      /* empty */
    }

    console.log(
      `\n  ${product().cli} init — scaffold a new ${product().manifestYml}\n`,
    );

    const dirName = path.basename(targetDir);

    const stackDetection = detectStackConfig(targetDir);
    let serviceNames: string[] = [];

    if (stackDetection?.localPort !== undefined) {
      console.log(
        `  Detected local port ${stackDetection.localPort} (stack.yml config.local.PORT)`,
      );
    }
    if (stackDetection && stackDetection.services.length > 0) {
      console.log(
        `  Detected .stack.yml with services: ${stackDetection.services.join(", ")}`,
      );
      const useStack = await prompt(
        rl,
        "  Import service config from .stack.yml? (Y/n): ",
      );
      if (!useStack.match(/^n$/i)) {
        serviceNames = stackDetection.services;
      }
    }

    const name = await prompt(rl, `  Repo name [${dirName}]: `);
    const resolvedName = name.trim() || dirName;

    if (serviceNames.length === 0) {
      const svcsInput = await prompt(
        rl,
        "  Service names (comma-separated, e.g. api,worker) [api]: ",
      );
      serviceNames = svcsInput.trim()
        ? svcsInput
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : ["api"];
    }

    let entrypoint: string | undefined;
    if (serviceNames.length > 1) {
      const ep = await prompt(
        rl,
        `  Front-door service (entrypoint) [${serviceNames[0]}]: `,
      );
      entrypoint = ep.trim() || serviceNames[0];
    }

    const pulumiEnvs = detectPulumiDeployment(targetDir);
    const declaredPath = Object.values(pulumiEnvs).find(
      (e) => e.healthPath,
    )?.healthPath;
    const live = await detectLiveHealthPath(resolvedName, {
      port: stackDetection?.localPort,
      declaredPath,
    });
    if (live) {
      console.log(
        `  Detected live health endpoint: ${live.path} (HTTP ${live.status})`,
      );
    } else if (declaredPath) {
      console.log(
        `  Using pulumi-declared health path: ${declaredPath} (service not running — unverified)`,
      );
    }

    const services: ServiceInitConfig[] = [];
    for (const svcName of serviceNames) {
      const svcPort =
        stackDetection?.ports?.[svcName] ?? stackDetection?.localPort;
      const isPrimary =
        serviceNames.length === 1 || svcName === (entrypoint ?? "");
      const detectedPath = live?.path ?? declaredPath;
      const port = svcPort ?? 80;
      const host = port === 80 ? resolvedName : `${resolvedName}:${port}`;
      const defaultUrl =
        isPrimary && detectedPath
          ? `http://${host}${detectedPath}`
          : defaultLocalHealthUrl(resolvedName, svcPort);
      const health = await prompt(
        rl,
        `  Health check for "${svcName}" — URL or shell cmd [${defaultUrl}]: `,
      );
      const resolved = health.trim() || defaultUrl;
      if (resolved.startsWith("http")) {
        services.push({ name: svcName, healthUrl: resolved });
      } else {
        services.push({ name: svcName, healthCmd: resolved });
      }
    }

    const makeTargets = listMakeTargets(targetDir).targets;
    if (makeTargets.length > 0) {
      const std = ["up", "down", "setup", "restart"].filter((t) =>
        makeTargets.includes(t),
      );
      if (std.length > 0) {
        console.log(`  Detected make targets: ${std.join(", ")}`);
      }
    }

    const envHealthUrls = buildEnvHealthUrls(
      resolvedName,
      pulumiEnvs,
      readDenConfig().env_health_urls,
      live?.path ?? declaredPath,
    );
    if (Object.keys(envHealthUrls).length > 0) {
      const kind = Object.values(pulumiEnvs).some((e) => e.appSubdomain)
        ? "public app host"
        : "internal ALB";
      console.log(
        `  Deployed health URLs (${kind}, from pulumi): ${Object.keys(envHealthUrls).join(", ")}`,
      );
    } else {
      console.log(
        "  No deployed-host evidence in pulumi/ — skipping health.<env> URLs (add by hand; they survive re-init).",
      );
    }

    const envLogGroups = detectCloudwatchLogGroups(
      resolvedName,
      loadAwsProfiles() as Record<string, string>,
    );
    if (Object.keys(envLogGroups).length > 0) {
      console.log(
        `  Detected CloudWatch log groups: ${Object.entries(envLogGroups)
          .map(([e, g]) => `${e}=${g}`)
          .join("  ")}`,
      );
    } else {
      console.log(
        "  No CloudWatch log groups detected (no live AWS session or no matching groups) — add logs.<env> by hand if needed.",
      );
    }

    const manifest = mergeManifestPreserving(
      existingManifest,
      buildInitManifest({
        name: resolvedName,
        services,
        entrypoint,
        makeTargets,
        envHealthUrls:
          Object.keys(envHealthUrls).length > 0 ? envHealthUrls : undefined,
        envLogGroups:
          Object.keys(envLogGroups).length > 0 ? envLogGroups : undefined,
      }),
    );
    const yamlContent = formatManifestYaml(
      manifest as unknown as Record<string, unknown>,
    );

    if (existingManifest?.services && manifest.services) {
      const keptKeys = Object.keys(manifest.services);
      const missing = Object.keys(existingManifest.services).filter(
        (k) => !keptKeys.includes(k),
      );
      const renamed =
        missing.length === 1 &&
        Object.keys(existingManifest.services).length === 1 &&
        keptKeys.length === 1;
      if (renamed) {
        console.log(
          `  ⚠ service key renamed: ${missing[0]} → ${keptKeys[0]} (existing settings carried over)`,
        );
      } else if (missing.length > 0) {
        console.log(
          `  ⚠ services dropped from the manifest: ${missing.join(", ")} — restore from git if unintended`,
        );
      }
    }

    fs.writeFileSync(denYmlPath, yamlContent, "utf-8");
    console.log(`\n  ✓ Wrote ${denYmlPath}\n`);
    console.log("  Next steps:");
    console.log(
      `    make ${product().cli}-register   — add this repo to your service catalog`,
    );
    console.log(
      `    make ${product().cli}-validate   — validate the manifest\n`,
    );
  } finally {
    rl.close();
  }
}
