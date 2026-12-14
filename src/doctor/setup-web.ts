export type PortHolder =
  | { kind: "free" }
  | { kind: "ours" }
  | { kind: "other"; program: string };

export interface SetupWebIo {
  port: number;
  holder(): Promise<PortHolder>;
  secretsGate(): boolean;
  start(): Promise<boolean>;
  address: string | null;
  log(line: string): void;
}

export type SetupWebResult =
  | "started"
  | "running"
  | "port_taken"
  | "secrets"
  | "failed";

function addresses(io: SetupWebIo): void {
  if (io.address) io.log(`    ${io.address}`);
  io.log(`    http://localhost:${io.port}`);
}

export async function runSetupWeb(io: SetupWebIo): Promise<SetupWebResult> {
  const holder = await io.holder();
  if (holder.kind === "ours") {
    io.log("\n  ✓ the web server is already running");
    addresses(io);
    return "running";
  }
  if (holder.kind === "other") {
    io.log(
      `\n  ✗ port ${io.port} is held by ${holder.program}, so the web server was not started.\n` +
        `    This Den's address points at port ${io.port}: stop that program, then run setup again.`,
    );
    return "port_taken";
  }
  if (!io.secretsGate()) {
    io.log(
      "\n  ✗ secrets.required is set and the secrets backend is not ready, so the web server was not started.",
    );
    return "secrets";
  }
  if (!(await io.start())) {
    io.log(`\n  ✗ the web server did not answer on port ${io.port}`);
    return "failed";
  }
  io.log("\n  ✓ the web server is running");
  addresses(io);
  return "started";
}
