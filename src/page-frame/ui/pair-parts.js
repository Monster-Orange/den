import { codeInputHtml, wireCodeInput } from "/kit/code-input.js";

export * from "./pair-text.js";

export function codeHtml() {
  return codeInputHtml({
    id: "den-pair-code-in",
    length: 6,
    groups: [3, 3],
  });
}

export function wireCode(wrap, allow, t) {
  return wireCodeInput(wrap, {
    onComplete: () => {
      if (!allow.disabled) allow.focus();
    },
    words: { progress: t("err.signin.codeProgress") },
  });
}
