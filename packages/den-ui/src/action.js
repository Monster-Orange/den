import {
  busyAction,
  busyActionOf,
  configureBusy,
  holdDots,
  registerActions,
} from "./busy.js";
import { BUSY_WORDS } from "./busy-words.js";
import { showToast, toastWord } from "./toast.js";

export const DELAYS = [1000, 3000, 8000];
export const TIMEOUT_MS = 55_000;
export const IDEMPOTENT_RETRIES = 2;

const config = { delays: DELAYS, keepId: false };
const states = new Map();
const pendings = new Map();
const lanes = new Map();
let watching = null;

export function configureAction(c) {
  Object.assign(config, c ?? {});
  configureBusy({ keepId: config.keepId });
}

export function actionState(key) {
  return states.get(key) ?? null;
}

const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 12)}`;

const later = (ms) => new Promise((r) => setTimeout(r, ms));

const marked = (key) =>
  [...document.querySelectorAll("[data-den-action]")].filter(
    (el) => el.getAttribute("data-den-action") === key,
  );

const held = new Map();

function holdMarked() {
  for (const [key, state] of states) {
    if (state !== "pending") continue;
    const mine = held.get(key) ?? held.set(key, new Set()).get(key);
    for (const el of marked(key)) {
      if (el.getAttribute("aria-busy") === "true") continue;
      holdDots(el, true);
      mine.add(el);
    }
  }
}

function setState(key, state) {
  if (state) states.set(key, state);
  else states.delete(key);
  if (state !== "pending") {
    for (const el of held.get(key) ?? []) holdDots(el, false);
    held.delete(key);
  }
  const busy = [...states.values()].includes("pending");
  if (busy && !watching) {
    watching = new MutationObserver(holdMarked);
    watching.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  } else if (!busy && watching) {
    watching.disconnect();
    watching = null;
  }
  if (busy) holdMarked();
}

const isResponse = (r) =>
  !!r && typeof r.ok === "boolean" && typeof r.status === "number";

async function bodyOf(res) {
  try {
    return await res.clone().json();
  } catch {
    return null;
  }
}

async function once(spec, id, attempt) {
  const stop = new AbortController();
  let timer = 0;
  const late = new Promise((_, rej) => {
    timer = setTimeout(() => {
      stop.abort();
      rej({ network: true, timeout: true });
    }, spec.timeoutMs ?? TIMEOUT_MS);
  });
  try {
    const result = await Promise.race([
      Promise.resolve().then(() =>
        spec.run({ id, attempt, signal: stop.signal }),
      ),
      late,
    ]);
    if (isResponse(result) && !result.ok) {
      const body = await bodyOf(result);
      throw { status: result.status, response: result, body };
    }
    return result;
  } catch (err) {
    if (err instanceof TypeError || err?.name === "AbortError")
      throw { network: true, cause: err };
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

const passing = (err) =>
  !!err?.network || [408, 425, 429].includes(err?.status) || err?.status >= 500;

async function attempts(spec, first) {
  const retries = spec.retries ?? (spec.idempotent ? IDEMPOTENT_RETRIES : 0);
  let id = first;
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(spec, id, attempt);
    } catch (err) {
      if (attempt >= retries || !passing(err) || spec.next?.(err)) throw err;
      if (!err.network && !config.keepId) id = newId();
      await later(
        config.delays[Math.min(attempt, config.delays.length - 1)] ?? 0,
      );
    }
  }
}

async function inLane(lane, work) {
  if (!lane) return work();
  const before = lanes.get(lane) ?? Promise.resolve();
  let open;
  const mine = new Promise((r) => (open = r));
  lanes.set(lane, mine);
  await before;
  try {
    return await work();
  } finally {
    open();
    if (lanes.get(lane) === mine) lanes.delete(lane);
  }
}

function define(name) {
  const had = busyActionOf(name);
  if (had) return had;
  const words = {};
  for (const l of Object.keys(BUSY_WORDS))
    words[l] = {
      working: BUSY_WORDS[l].send_working,
      failure: BUSY_WORDS[l].send_failure,
    };
  registerActions({ [name]: { who: BUSY_WORDS.en.server, words } });
  return busyActionOf(name);
}

async function say(def, spec, err) {
  let text =
    typeof spec.failure === "function" ? await spec.failure(err) : spec.failure;
  if (!text) return;
  for (const l of Object.keys(def.words)) def.words[l].failure = text;
}

export function runAction(spec) {
  const { key } = spec;
  if (!key) throw new Error("runAction: a key is required");
  if (states.get(key) === "pending") return pendings.get(key);
  const name = `action:${key}`;
  const def = define(name);
  const button = spec.button ?? marked(key)[0] ?? null;
  let settle;
  const outcome = new Promise((r) => (settle = r));
  pendings.set(key, outcome);

  const done = (result) => {
    setState(key, null);
    pendings.delete(key);
    const text =
      typeof spec.success === "function" ? spec.success(result) : spec.success;
    if (text || spec.undo)
      showToast({
        id: name,
        anchor: button,
        text: text || toastWord("done"),
        actions: spec.undo
          ? [{ key: "undo", run: () => undo({ result }) }]
          : [],
      });
    spec.onDone?.(result);
    settle({ ok: true, result });
  };

  const undo = (with_) =>
    runAction({
      key: `${key}:undo`,
      run: () => spec.undo(with_),
      lane: spec.lane,
    });

  setState(key, "pending");
  let result;
  busyAction(
    name,
    async (headers) => {
      setState(key, "pending");
      try {
        result = await inLane(spec.lane, () =>
          attempts(spec, Object.values(headers)[0]),
        );
      } catch (err) {
        await say(def, spec, err);
        throw err;
      }
      if (isResponse(result)) {
        const body = await bodyOf(result);
        if (body?.held?.url) return body;
      }
      return result?.held?.url ? result : {};
    },
    {
      button,
      slot: name,
      toastFast: false,
      skipDone: () => true,
      onDone: () => done(result),
      onFail: (error) => {
        setState(key, "failed");
        pendings.delete(key);
        spec.onFail?.(error);
        settle({ ok: false, error });
      },
      next: (error) => spec.next?.(error) ?? null,
      undo: spec.undo ? (error) => void undo({ error }) : null,
    },
  ).then((answer) => {
    if (pendings.get(key) === outcome) {
      setState(key, null);
      pendings.delete(key);
      settle(
        answer?.held
          ? { ok: true, result }
          : { ok: false, error: { network: true } },
      );
    } else if (states.get(key) === "failed") setState(key, null);
  });
  return outcome;
}
