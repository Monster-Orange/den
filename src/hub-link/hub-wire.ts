import * as fs from "fs";
import * as path from "path";
import { getEngineRoot } from "../shared/paths.js";

let version: string | undefined;

function denVersion(): string {
  version ??= (
    JSON.parse(
      fs.readFileSync(path.join(getEngineRoot(), "package.json"), "utf8"),
    ) as { version: string }
  ).version;
  return version;
}

export const denWire = (token: string): Record<string, string> => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/json",
  "x-den-version": denVersion(),
  "x-den-protocol": "1",
  "x-den-capabilities": "deliveries.author-agent, deliveries.held",
});
