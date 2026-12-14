import { lockGiveUpLines } from "../gate/lock-wait.js";
import type { OnboardCheck } from "./doctor-onboard.js";
import type { GateStore } from "../gate/store.js";
import { boxOffWords, gateBoxesView } from "../gate/view.js";
import { localDateTime } from "../shared/local-time.js";

export function boxLines(store: GateStore): ReturnType<typeof boxRows> {
  const rows = boxRows(store);
  return { ...rows, lines: [...rows.lines, ...lockGiveUpLines(store.dir)] };
}

function boxRows(store: GateStore): {
  lines: string[];
  check: OnboardCheck;
} {
  const boxes = gateBoxesView(
    store,
    store.list().map((e) => ({ granted: !!e.grantedAt, box: e.box })),
  );
  if (!boxes.length)
    return {
      lines: [],
      check: { id: "gate_boxes", status: "ok", detail: "no test boxes set" },
    };
  const rows = boxes.map((b) => {
    const when = b.checkedAt ? ` (checked ${localDateTime(b.checkedAt)})` : "";
    const off = boxOffWords(b);
    const what = off
      ? `skipped, ${off}`
      : b.state === "unchecked"
        ? "not checked yet (checked when a slot on it is about to be given)"
        : b.state === "open"
          ? `open${when}`
          : `skipped, ${b.state}${b.reason ? `: ${b.reason}` : ""}${when}`;
    const mark =
      b.state === "held" ||
      b.state === "unreachable" ||
      b.state === "low" ||
      b.state === "unknown"
        ? "⚠"
        : "✓";
    return {
      mark,
      text: `${b.name}  ${b.held} of ${b.slots} browser slots held; ${what}`,
    };
  });
  const warn = rows.some((r) => r.mark === "⚠");
  return {
    lines: [
      "",
      "Test boxes (gate slots)",
      "",
      ...rows.map((r) => `  ${r.mark}  ${r.text}`),
    ],
    check: {
      id: "gate_boxes",
      status: warn ? "warn" : "ok",
      detail: rows.map((r) => r.text).join("; "),
    },
  };
}
