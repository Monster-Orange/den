
import * as fs from "fs";
import * as path from "path";
import { execFileSync } from "child_process";

import { product } from "../src/shared/product.js";

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, product().configFile);

function detectOrgFromGitRemote(): string | null {
  try {
    const url = execFileSync("git", ["config", "--get", "remote.origin.url"], {
      cwd: ROOT,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const m = url.match(/[:/]([^/:]+)\/[^/]+?(?:\.git)?$/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

function main(): void {
  if (!fs.existsSync(CONFIG_PATH)) {
    console.error(
      `  ✗ ${CONFIG_PATH} not found — are you in the ${product().cli} repo root?`,
    );
    process.exit(1);
  }

  const content = fs.readFileSync(CONFIG_PATH, "utf-8");

  const activeMatch = content.match(/^github_org:\s*(\S+)/m);
  if (activeMatch) {
    console.log(`  ✓ github_org already set to ${activeMatch[1]}`);
    return;
  }

  const detected = detectOrgFromGitRemote();
  if (!detected) {
    console.error(
      `  ✗ could not auto-detect github_org from this ${product().cli} checkout's ` +
        `\`remote.origin.url\`. Add \`github_org: <slug>\` to ${product().configFile} ` +
        "manually.",
    );
    process.exit(1);
  }

  let newContent: string;
  if (/^#\s*github_org:/m.test(content)) {
    newContent = content.replace(
      /^#\s*github_org:.*$/m,
      `github_org: ${detected}`,
    );
  } else {
    newContent = content.replace(/\n*$/, "\n") + `github_org: ${detected}\n`;
  }

  fs.writeFileSync(CONFIG_PATH, newContent);
  console.log(
    `  ✓ healed ${product().configFile}: github_org: ${detected} (auto-detected from origin)`,
  );
}

main();
