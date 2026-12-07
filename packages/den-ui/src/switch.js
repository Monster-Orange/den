import { esc } from "./strings.js";

let seq = 0;

export function switchHtml(o = {}) {
  const label = o.label == null ? "" : String(o.label);
  if (!label.trim()) return "";
  const id = o.id ? String(o.id) : `den-sw-${++seq}`;
  const help = o.help == null ? "" : String(o.help);
  const helpId = `${id}-help`;
  const labelId = `${id}-label`;
  const described = [help && helpId, o.meta && o.metaId].filter(Boolean);
  return (
    `<label class="den-switch" for="${esc(id)}"${o.disabled ? " data-disabled" : ""}>` +
    `<span class="den-switch-text"><span class="den-switch-label" id="${esc(labelId)}">${esc(label)}${o.badge ? ` <span class="den-switch-badge">${esc(o.badge)}</span>` : ""}</span>` +
    (help
      ? `<span class="den-switch-help" id="${esc(helpId)}">${esc(help)}</span>`
      : "") +
    (o.meta ?? "") +
    "</span>" +
    `<input type="checkbox" role="switch" class="den-switch-input" id="${esc(id)}"` +
    ` aria-labelledby="${esc(labelId)}"` +
    (described.length
      ? ` aria-describedby="${esc(described.join(" "))}"`
      : "") +
    (o.name ? ` name="${esc(o.name)}" value="${esc(o.value ?? "1")}"` : "") +
    (o.on ? " checked" : "") +
    (o.disabled ? " disabled" : "") +
    " data-den-switch></label>"
  );
}

export function hydrateSwitch(el, opts = {}) {
  const input = el?.matches?.("input[data-den-switch]")
    ? el
    : el?.querySelector?.("input[data-den-switch]");
  const label = input?.closest(".den-switch");
  const onChange = () => opts.onChange?.(input.checked);
  const onKey = (e) => {
    if (e.key !== "Enter" || e.isComposing || input.disabled) return;
    e.preventDefault();
    input.click();
  };
  input?.addEventListener("change", onChange);
  input?.addEventListener("keydown", onKey);
  return {
    set(on) {
      if (input) input.checked = Boolean(on);
    },
    setDisabled(off) {
      if (!input) return;
      input.disabled = Boolean(off);
      label?.toggleAttribute("data-disabled", Boolean(off));
    },
    on: () => Boolean(input?.checked),
    destroy() {
      input?.removeEventListener("change", onChange);
      input?.removeEventListener("keydown", onKey);
    },
  };
}
