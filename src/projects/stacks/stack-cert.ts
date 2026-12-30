import * as fs from "fs";
import { adoptedMark } from "../../edge/adopted-guard.js";
import * as path from "path";
import { atomicTempPath, writeFileAtomic } from "../../shared/atomic-write.js";
import { must } from "../../edge/exec.js";
import { edgeDomains, routeHost } from "../../edge/render.js";
import { StackEdgeError } from "../../edge/stack-edge.js";
import { caDir } from "../../edge/tls.js";
import type { EdgeConfig } from "../../edge/types.js";

const needsOwnCert = (edge: EdgeConfig) =>
  edge.managed === false && edge.tls.strategy === "mkcert";

export function assertStackCa(edge: EdgeConfig): void {
  if (!needsOwnCert(edge)) return;
  const dir = caDir(edge);
  try {
    for (const f of ["rootCA.pem", "rootCA-key.pem"])
      fs.accessSync(path.join(dir, f), fs.constants.R_OK);
  } catch {
    throw new StackEdgeError(
      "stack_cert.ca_unreadable",
      `the edge's local CA in ${dir} can't be read, so no certificate can be signed for these stacks`,
    );
  }
}

const certFiles = (edge: EdgeConfig, project: string) => {
  const base = path.join(edge.stateDir, "certs", `stack-${project}`);
  return [`${base}.pem`, `${base}-key.pem`, `${base}.names`];
};

export function stackCertificate(
  edge: EdgeConfig,
  stack: string,
  project: string,
): { certFile: string; keyFile: string } | null {
  if (!needsOwnCert(edge)) return null;
  const [certFile, keyFile, stamp] = certFiles(edge, project);
  const names = edgeDomains(edge).map((d) => `*.${routeHost(stack, d)}`);
  const want = names.join("\n");
  const have = fs.existsSync(stamp) ? fs.readFileSync(stamp, "utf-8") : null;
  if (have !== want || !fs.existsSync(certFile)) {
    assertStackCa(edge);
    fs.mkdirSync(path.dirname(certFile), { recursive: true });
    const [cert, key] = [atomicTempPath(certFile), atomicTempPath(keyFile)];
    must("mkcert", ["-cert-file", cert, "-key-file", key, ...names], {
      env: { CAROOT: caDir(edge) },
    });
    fs.renameSync(key, keyFile);
    fs.renameSync(cert, certFile);
    writeFileAtomic(stamp, want);
  }
  const served = (f: string) => `/etc/edge/certs/${path.basename(f)}`;
  return { certFile: served(certFile), keyFile: served(keyFile) };
}

export function removeStackCertificate(
  edge: EdgeConfig,
  project: string,
): void {
  if (!needsOwnCert(edge) || adoptedMark(edge.stateDir)) return;
  for (const f of certFiles(edge, project)) fs.rmSync(f, { force: true });
}
