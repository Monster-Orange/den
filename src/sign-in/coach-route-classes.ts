type Entry = {
  methods: readonly ["POST"];
  path: string;
  cls: "mutating";
  why: string;
};

const M = (methods: Entry["methods"], path: string, why: string): Entry => ({
  methods,
  path,
  cls: "mutating",
  why,
});

export const COACH_WRITE_ROUTES: readonly Entry[] = [
  M(
    ["POST"],
    "/api/coach/run",
    "issue 52: the Coach's Run now, a person's (read-only: it reads transcripts and saves counts)",
  ),
  M(
    ["POST"],
    "/api/coach/seen",
    "issue 3137: the Coach page marks its worth-doing findings seen, a person's, so the menu count and the daily note leave them out",
  ),
  M(
    ["POST"],
    "/api/coach/turn-on",
    "issue 3137: Turn on, on the Coach page when it is off, a person's own action: it turns the Coach on at once",
  ),
  M(
    ["POST"],
    "/api/coach/dismiss",
    "issue 52: Dismiss a Coach finding, a person's (a reason kept when given)",
  ),
  M(
    ["POST"],
    "/api/coach/undismiss",
    "issue 52: Undo a Coach finding's dismissal, a person's",
  ),
  M(
    ["POST"],
    "/api/coach/apply",
    "issue 2757: Apply a Coach finding's change, a person's only (the same signed-in check as the bell's Allow): the change is allowed in the same press, and Undo puts it back",
  ),
  M(
    ["POST"],
    "/api/coach/unapply",
    "issue 2757: Undo an applied Coach change, a person's only; refused once the persona changed since",
  ),
  M(
    ["POST"],
    "/api/coach/tell",
    "issue 2757: Tell the running agent a Coach finding and samples, a person's only (a message, no change)",
  ),
];
