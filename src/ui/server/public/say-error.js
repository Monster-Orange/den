const KEYS = {
  not_typed: "say.notTyped",
  not_submitted: "say.notSubmitted",
};

export function sayError(err, name, t) {
  const key = KEYS[err?.code];
  if (key) {
    err.message = t(key, { name });
    err.whole = true;
  }
  return err;
}
