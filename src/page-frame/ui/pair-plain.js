export * from "./pair-text.js";

export function codeHtml() {
  return '<input id="den-pair-code-in" class="den-pair-code mono" autocomplete="one-time-code" spellcheck="false" autocapitalize="characters" maxlength="7">';
}

export function wireCode(wrap) {
  const input = wrap.querySelector("input");
  return {
    clear: () => {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.focus();
    },
  };
}
