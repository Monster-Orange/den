import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../shared/atomic-write.js";
import type { UserConfig } from "../shared/den-config.js";

export const OP_TOKEN_FILE = "op-service-account-token";

export interface OpTokenFileDeps {
  stateDir: string;
  readUser: () => UserConfig;
  writeUser: (user: UserConfig) => void;
}

export interface OpTokenView {
  set: boolean;
  saved: boolean;
}

const filePath = (stateDir: string) => path.join(stateDir, OP_TOKEN_FILE);

export function opTokenView(raw: unknown, stateDir: string): OpTokenView {
  const set = raw !== undefined && raw !== null;
  return { set, saved: raw === `file:${filePath(stateDir)}` };
}

export function saveOpToken(token: string, d: OpTokenFileDeps): void {
  const user = d.readUser();
  const file = filePath(d.stateDir);
  writeFileAtomic(file, `${token}\n`, { mode: 0o600 });
  d.writeUser({
    ...user,
    secrets: {
      ...user.secrets,
      onepassword: { ...user.secrets?.onepassword, token: `file:${file}` },
    },
  });
}

export function removeOpToken(d: OpTokenFileDeps): boolean {
  const user = d.readUser();
  const file = filePath(d.stateDir);
  const ours = opTokenView(user.secrets?.onepassword?.token, d.stateDir).saved;
  if (ours) {
    const onepassword = { ...user.secrets?.onepassword };
    delete onepassword.token;
    d.writeUser({ ...user, secrets: { ...user.secrets, onepassword } });
  }
  fs.rmSync(file, { force: true });
  return ours;
}
