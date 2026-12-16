import { execFile, spawn } from "child_process";
import { promisify } from "util";
import * as path from "path";
import { flatKeyFor } from "./keys.js";
import { parseOpTokenSource, readOpToken } from "./op-token.js";
import { getStateDir } from "../../shared/paths.js";
import type { PreflightResult, SecretRef, SecretsProvider } from "./types.js";

import { product } from "../../shared/product.js";
const execFileAsync = promisify(execFile);

export interface DopplerOptions {
  project?: string;
  config?: string;
  keys?: Record<string, string>;
  timeoutMs?: number;
  bin?: string;
  token?: string;
  configDir?: string;
}

export class DopplerProvider implements SecretsProvider {
  readonly name = "doppler" as const;
  private readonly timeout: number;

  private readonly bin: string;

  constructor(private readonly opts: DopplerOptions = {}) {
    this.timeout = opts.timeoutMs ?? 30_000;
    this.bin = opts.bin ?? "doppler";
  }

  scopeArgs(ref?: SecretRef): string[] {
    if (ref?.scoped) return ["--project", ref.vault, "--config", ref.item];
    const a: string[] = [];
    if (this.opts.project) a.push("--project", this.opts.project);
    if (this.opts.config) a.push("--config", this.opts.config);
    return a;
  }

  private async access(): Promise<{
    env: NodeJS.ProcessEnv;
    args: string[];
  }> {
    if (!this.opts.token) return { env: process.env, args: [] };
    const where = "secrets.doppler.token";
    const r = await readOpToken(parseOpTokenSource(this.opts.token, where));
    if (!r.ok) throw new Error(`${where}: ${r.reason}`);
    const dir = this.opts.configDir ?? path.join(getStateDir(), "doppler-cli");
    return {
      env: { ...process.env, DOPPLER_TOKEN: r.token },
      args: ["--config-dir", dir],
    };
  }

  private async cli(args: string[]): Promise<string> {
    const a = await this.access();
    const { stdout } = await execFileAsync(this.bin, [...args, ...a.args], {
      timeout: this.timeout,
      env: a.env,
    });
    return String(stdout);
  }

  keyFor(ref: SecretRef): string {
    return flatKeyFor(ref, this.opts.keys);
  }

  async isReady(): Promise<boolean> {
    try {
      await this.cli(["me", "--json"]);
      return true;
    } catch {
      return false;
    }
  }

  async get(ref: SecretRef): Promise<string> {
    const key = this.keyFor(ref);
    const out = await this.cli([
      "secrets",
      "get",
      key,
      "--plain",
      ...this.scopeArgs(ref),
    ]);
    return out.trim();
  }

  async tryGet(ref: SecretRef): Promise<string | null> {
    try {
      const v = await this.get(ref);
      return v.length > 0 ? v : null;
    } catch {
      return null;
    }
  }

  async set(ref: SecretRef, value: string): Promise<void> {
    const key = this.keyFor(ref);
    const a = await this.access();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        this.bin,
        ["secrets", "set", key, "--silent", ...this.scopeArgs(ref), ...a.args],
        { stdio: ["pipe", "ignore", "pipe"], env: a.env },
      );
      let stderr = "";
      child.stderr?.on("data", (d) => (stderr += String(d)));
      child.on("error", reject);
      child.on("close", (code) =>
        code === 0
          ? resolve()
          : reject(
              new Error(`doppler secrets set ${key} failed: ${stderr.trim()}`),
            ),
      );
      child.stdin?.end(value);
    });
  }

  async delete(ref: SecretRef): Promise<void> {
    const key = this.keyFor(ref);
    try {
      await this.cli([
        "secrets",
        "delete",
        key,
        "--yes",
        "--silent",
        ...this.scopeArgs(ref),
      ]);
    } catch (err) {
      const e = err as { stderr?: unknown };
      throw new Error(
        `doppler secrets delete ${key} failed: ${String(e.stderr ?? "").trim()}`,
      );
    }
  }

  async preflight(): Promise<PreflightResult> {
    if (!(await this.isReady())) {
      return {
        ok: false,
        message:
          "Doppler CLI is not installed or not logged in.\n" +
          "Install: brew install dopplerhq/cli/doppler  then: doppler login",
      };
    }
    try {
      await this.cli([
        "secrets",
        "--only-names",
        "--json",
        ...this.scopeArgs(),
      ]);
      return { ok: true };
    } catch {
      return {
        ok: false,
        message:
          "Doppler is logged in but no project/config is selected.\n" +
          `Run \`doppler setup\` in the repo, or set secrets.doppler.project/config in ${product().configFile}.`,
      };
    }
  }

  runPrefix(): string[] {
    return [this.bin, "run", ...this.scopeArgs(), "--"];
  }
}
