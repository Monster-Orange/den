import { describe, expect, it } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { connectEdge } from "../../../src/edge/server-client.js";
import { MAX_SOCKET_PATH } from "../../../src/sessions/paths.js";

const long = path.join(os.tmpdir(), "x".repeat(MAX_SOCKET_PATH), "api.sock");

async function codeOf(socket: string): Promise<string | undefined> {
  const err = await connectEdge({ socket })
    .status()
    .then(
      () => null,
      (e: NodeJS.ErrnoException) => e,
    );
  return err?.code;
}

describe("3275: the shared edge server's socket", () => {
  it("over the unix socket limit: a plain rejection naming path and length", async () => {
    const client = connectEdge({ socket: long });
    await expect(client.status()).rejects.toMatchObject({
      code: "socket_path_too_long",
      path: long,
      bytes: Buffer.byteLength(long),
    });
    await expect(client.available()).resolves.toBe(false);
  });

  it("missing, or nothing listening: still a clean rejection", async () => {
    const dir = fs.mkdtempSync(path.join("/tmp", "e3275-"));
    try {
      const socket = path.join(dir, "api.sock");
      expect(await codeOf(socket)).toBe("ENOENT");
      fs.writeFileSync(socket, "");
      expect(["ECONNREFUSED", "ENOTSOCK"]).toContain(await codeOf(socket));
      await expect(connectEdge({ socket }).available()).resolves.toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
