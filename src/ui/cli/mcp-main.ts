import "./mcp-stdout-guard.js";
import { runMcp } from "../mcp/server.js";

runMcp(process.argv.slice(2)).catch((error: unknown) => {
  process.stderr.write(
    `mcp: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});
