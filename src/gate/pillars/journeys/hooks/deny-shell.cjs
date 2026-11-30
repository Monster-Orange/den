#!/usr/bin/env node

"use strict";

function emitDenyAndExit() {
  process.stdout.write(
    JSON.stringify({
      permission: "deny",
      user_message: "Shell execution is disabled for journey agents.",
      agent_message:
        "Shell commands are denied in this sandbox. Use the provided " +
        "journey tools (browser_* / http_request) to accomplish your goal.",
    }),
  );
  process.exit(0);
}

try {
  process.stdin.resume();
  process.stdin.on("data", () => {});
  process.stdin.on("end", emitDenyAndExit);
  process.stdin.on("error", emitDenyAndExit);
} catch {
  emitDenyAndExit();
}
