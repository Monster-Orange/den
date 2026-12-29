import { SHARE_ENV, Worker } from "worker_threads";

export interface ExecFailure {
  message: string;
  code?: string | number;
  killed?: boolean;
}

export interface ExecAnswer {
  stdout: string;
  failure?: ExecFailure;
}

const SOURCE = `
const { parentPort } = require("node:worker_threads");
const { execFile } = require("node:child_process");
parentPort.on("message", ({ id, cmd, args, timeout }) => {
  const send = (stdout, e) =>
    parentPort.postMessage({
      id,
      stdout: stdout ?? "",
      failure: e ? { message: e.message, code: e.code, killed: e.killed } : undefined,
    });
  try {
    execFile(cmd, args, { encoding: "utf8", timeout }, (e, stdout) => send(stdout, e));
  } catch (e) {
    send("", e);
  }
});
`;

interface Thread {
  worker: Worker;
  waiting: Map<number, (a: ExecAnswer) => void>;
  end: (message: string) => void;
}

const GRACE_MS = 3000;

let thread: Thread | null = null;
let ids = 0;

function start(): Thread {
  const worker = new Worker(SOURCE, {
    eval: true,
    execArgv: [],
    env: SHARE_ENV,
  });
  const t: Thread = { worker, waiting: new Map(), end: gone };
  function gone(message: string) {
    if (thread === t) thread = null;
    for (const done of t.waiting.values())
      done({ stdout: "", failure: { message } });
    t.waiting.clear();
  }
  worker.on("message", ({ id, ...answer }: ExecAnswer & { id: number }) => {
    t.waiting.get(id)?.(answer);
    t.waiting.delete(id);
    if (!t.waiting.size) worker.unref();
  });
  worker.on("error", (e) => gone(e.message));
  worker.on("exit", () => gone("the lookup thread ended"));
  worker.unref();
  return t;
}

export function execOffLoop(
  cmd: string,
  args: string[],
  timeout: number,
): Promise<ExecAnswer> {
  return new Promise((done) => {
    try {
      const t = (thread ??= start());
      const id = ++ids;
      let late: NodeJS.Immediate | undefined;
      const deadline = setTimeout(() => {
        late = setImmediate(() => {
          t.end("the lookup thread stopped answering");
          void t.worker.terminate();
        });
      }, timeout + GRACE_MS);
      t.waiting.set(id, (answer) => {
        clearTimeout(deadline);
        clearImmediate(late);
        done(answer);
      });
      t.worker.ref();
      t.worker.postMessage({ id, cmd, args, timeout });
    } catch (e) {
      done({ stdout: "", failure: { message: (e as Error).message } });
    }
  });
}
