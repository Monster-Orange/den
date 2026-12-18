import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from "@jest/globals";
import { termPane } from "../../../src/ui/server/public/term-pane.js";

class FakeSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  binaryType = "";
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number; reason: string }) => void) | null = null;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  say(msg: object) {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  drop(code = 1001) {
    this.readyState = 3;
    void this.onclose?.({ code, reason: "" });
  }
}

const g = globalThis as Record<string, unknown>;
let fetched: string[];
let closes: { opened: boolean; refused: boolean }[];
const saved: Record<string, unknown> = {};

const words = {
  signin: () => "",
  refusedUnknown: () => "",
  refusedStatus: () => "",
  notAnswering: () => "",
};

function pane() {
  return termPane({
    id: "s1",
    term: () => ({ reset() {}, write() {} }),
    csrf: async () => "tok",
    words,
    onClose: (c: { opened: boolean; refused: boolean }) => closes.push(c),
  });
}

async function connected() {
  const c = pane();
  void c.connect();
  await jest.advanceTimersByTimeAsync(0);
  FakeSocket.all[0].open();
  return c;
}

beforeEach(() => {
  jest.useFakeTimers();
  FakeSocket.all = [];
  fetched = [];
  closes = [];
  for (const k of ["WebSocket", "location", "document", "window", "fetch"])
    saved[k] = g[k];
  g.WebSocket = FakeSocket;
  g.location = { protocol: "http:", host: "den.test" };
  g.document = { hidden: false, addEventListener() {} };
  g.window = { addEventListener() {} };
  g.fetch = async (url: string) => {
    fetched.push(String(url));
    return { status: 404, json: async () => ({ error: "gone" }) };
  };
});

afterEach(() => {
  jest.useRealTimers();
  for (const k of Object.keys(saved)) g[k] = saved[k];
});

describe("issue 2224: a pane does not dial a session that has ended", () => {
  it("an exit message and then a close: no second socket and no probe of the same address", async () => {
    const c = await connected();
    FakeSocket.all[0].say({ type: "exit", exitCode: 0 });
    FakeSocket.all[0].drop();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(fetched).toEqual([]);
    expect(closes).toEqual([{ opened: true, refused: false, why: "1001" }]);
    c.stop();
  });

  it("a session already marked exited when the pane connects: a close does not redial", async () => {
    const c = await connected();
    FakeSocket.all[0].say({ type: "session", id: "s1", exited: true });
    FakeSocket.all[0].drop();
    await jest.advanceTimersByTimeAsync(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(fetched).toEqual([]);
    c.stop();
  });

  it("a close with no exit message still reconnects", async () => {
    const c = await connected();
    FakeSocket.all[0].say({ type: "session", id: "s1", exited: false });
    FakeSocket.all[0].drop();
    await jest.advanceTimersByTimeAsync(2_000);
    expect(FakeSocket.all).toHaveLength(2);
    c.stop();
  });

  it("after an ended session a manual retry dials again, and its later close reconnects", async () => {
    const c = await connected();
    FakeSocket.all[0].say({ type: "exit" });
    FakeSocket.all[0].drop();
    await jest.advanceTimersByTimeAsync(5_000);
    expect(FakeSocket.all).toHaveLength(1);
    c.retry();
    await jest.advanceTimersByTimeAsync(0);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1].open();
    FakeSocket.all[1].drop();
    await jest.advanceTimersByTimeAsync(2_000);
    expect(FakeSocket.all).toHaveLength(3);
    c.stop();
  });
});
