import * as fs from "fs";
import * as os from "os";
import * as path from "path";

export const ROOT = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "doctor-")),
);
fs.mkdirSync(path.join(ROOT, "config"));
fs.writeFileSync(path.join(ROOT, "den.yml"), "product:\n  name: den\n");
fs.writeFileSync(path.join(ROOT, "config", "den.yml"), "{}\n");
process.env.DEN_ROOT = ROOT;
