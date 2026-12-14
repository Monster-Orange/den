import { setupTools, type SetupTool, type ToolSources } from "./setup-tools.js";

export interface SetupDepsIo {
  sources: ToolSources;
  has(bin: string): boolean;
  interactive: boolean;
  ask(question: string): Promise<boolean>;
  run(cmd: string, args: string[]): number;
  ghSignedIn(): boolean;
  secretsReady(): boolean;
  setupSecrets(): number;
  log(line: string): void;
}

export interface SetupDepsResult {
  installed: string[];
  missing: string[];
  notReady: ("gh" | "secrets")[];
}

async function install(io: SetupDepsIo, tool: SetupTool): Promise<boolean> {
  const brew =
    io.sources.platform === "darwin" && tool.brew && io.has("brew")
      ? ["install", ...(tool.cask ? ["--cask"] : []), tool.brew]
      : null;
  const link = () => io.log(`  ✗ ${tool.id}: install it from ${tool.url}`);
  if (!brew || !io.interactive) {
    link();
    if (io.sources.platform === "darwin" && tool.brew && !io.has("brew"))
      io.log("    Homebrew installs it for you: https://brew.sh");
    return false;
  }
  const command = `brew ${brew.join(" ")}`;
  if (!(await io.ask(`  ${tool.id} is missing. Run \`${command}\`? (Y/n): `))) {
    link();
    return false;
  }
  if (io.run("brew", brew) !== 0) {
    link();
    return false;
  }
  if (tool.id === "docker") io.log("    Open OrbStack once to start Docker.");
  return true;
}

async function signIns(
  io: SetupDepsIo,
  missing: readonly string[],
): Promise<SetupDepsResult["notReady"]> {
  const notReady: SetupDepsResult["notReady"] = [];
  if (!missing.includes("gh") && !io.ghSignedIn()) {
    if (
      io.interactive &&
      (await io.ask("  gh is not signed in. Run `gh auth login`? (Y/n): "))
    )
      io.run("gh", ["auth", "login"]);
    if (!io.ghSignedIn()) notReady.push("gh");
  }
  const cli = io.sources.secretsCli?.bin;
  if (!(cli && missing.includes(cli)) && !io.secretsReady()) {
    if (io.interactive) io.setupSecrets();
    if (!io.secretsReady()) notReady.push("secrets");
  }
  for (const what of notReady)
    io.log(
      what === "gh"
        ? "  ✗ gh is not signed in: run `gh auth login`"
        : "  ✗ the secrets backend is not ready: run the setup-secrets target",
    );
  return notReady;
}

export async function runSetupDeps(
  io: SetupDepsIo,
  covered: readonly string[] = [],
): Promise<SetupDepsResult> {
  const installed: string[] = [];
  const missing: string[] = [];
  for (const tool of setupTools(io.sources)) {
    if (covered.includes(tool.id) || io.has(tool.id)) continue;
    ((await install(io, tool)) ? installed : missing).push(tool.id);
  }
  const notReady = covered.length ? [] : await signIns(io, missing);
  return { installed, missing, notReady };
}
