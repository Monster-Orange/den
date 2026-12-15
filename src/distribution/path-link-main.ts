import * as fs from "fs";
import * as path from "path";
import { getDistRoot, getEngineRoot } from "../shared/paths.js";
import { product } from "../shared/product.js";
import { cliLinkLine, linkCli } from "./path-link.js";

const cli = product().cli;
const own = path.join(getDistRoot(), "bin", cli);
const target = fs.existsSync(own)
  ? own
  : path.join(getEngineRoot(), "bin", "den");
const dirs = process.env.DEN_CLI_LINK_SYSTEM_DIRS;
const line = cliLinkLine(
  linkCli({
    cli,
    target,
    env: process.env,
    ...(dirs === undefined
      ? {}
      : { systemDirs: dirs.split(path.delimiter).filter(Boolean) }),
  }),
  cli,
  target,
);
if (line) console.log(line);
