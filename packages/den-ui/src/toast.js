export const TOAST_WORDS = {
  en: {
    retry: "Try again",
    undo: "Undo",
    close: "Close",
    done: "Done",
    copy: "Copy",
    copied: "Copied",
  },
  es: {
    retry: "Intentar de nuevo",
    undo: "Deshacer",
    close: "Cerrar",
    done: "Hecho",
    copy: "Copiar",
    copied: "Copiado",
  },
  ja: {
    retry: "もう一度試す",
    undo: "元に戻す",
    close: "閉じる",
    done: "完了",
    copy: "コピー",
    copied: "コピーしました",
  },
};

export const PLAIN_MS = 2200;
export const ACTION_MS = 10_000;

const hook = {
  lang: () => document.documentElement.lang?.slice(0, 2) || "en",
  words: {},
  css: null,
};

export function configureToast(h) {
  Object.assign(hook, h ?? {});
}

export function toastWord(key) {
  const l = hook.lang();
  return (
    hook.words?.[l]?.[key] ??
    TOAST_WORDS[l]?.[key] ??
    TOAST_WORDS.en[key] ??
    key
  );
}

function ensureCss() {
  if (document.getElementById("tst-css")) return;
  let near = null;
  for (const l of document.querySelectorAll('link[rel="stylesheet"]')) {
    const u = new URL(l.href, location.href);
    if (/(^|\/)toast\.css$/.test(u.pathname)) return;
    if (!near && /(^|\/)(tokens|base|button|busy|shell)\.css$/.test(u.pathname))
      near = u;
  }
  const href =
    hook.css ||
    (near ? new URL("toast.css", near).href.replace(/\?.*$/, "") : null);
  if (!href) return;
  const l = document.createElement("link");
  l.id = "tst-css";
  l.rel = "stylesheet";
  l.href = href;
  document.head.append(l);
}

let stack = null;
let watching = null;

const isModal = (d) => {
  try {
    return d.matches(":modal");
  } catch {
    return false;
  }
};

function homeFor(anchor) {
  const own = anchor?.closest?.("dialog");
  if (own && isModal(own)) return own;
  return (
    [...document.querySelectorAll("dialog[open]")].filter(isModal).at(-1) ??
    document.body
  );
}

function settle() {
  if (!stack) return;
  const home = stack.parentElement;
  const lost = !stack.isConnected || (home?.tagName === "DIALOG" && !home.open);
  if (lost) return place(homeFor(null));
  if (!stack.childElementCount || (home.tagName === "DIALOG" && isModal(home)))
    return;
  const want = homeFor(null);
  if (want !== home) place(want);
}

function place(home) {
  if (stack.parentElement !== home) home.append(stack);
  try {
    if (stack.matches(":popover-open")) stack.hidePopover();
    stack.showPopover();
  } catch {
    stack.removeAttribute("popover");
  }
}

export function toastStack(anchor) {
  ensureCss();
  if (!stack) {
    stack = document.createElement("div");
    stack.className = "den-toasts";
    stack.setAttribute("data-toasts", "");
    stack.setAttribute("popover", "manual");
  }
  const at = homeFor(anchor);
  place(at);
  if (!watching) {
    watching = new MutationObserver(settle);
    watching.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["open"],
    });
  }
  return stack;
}

const open = new Map();

export function dismissToast(id) {
  open.get(id)?.close();
}

export function showToast(spec) {
  const { id, text, kind = "ok", actions = [], anchor } = spec;
  if (id != null) dismissToast(id);
  const into = toastStack(anchor);
  const el = document.createElement("div");
  el.className = `den-tst den-tst-${kind}`;
  el.setAttribute("data-toast", kind);
  el.setAttribute("role", kind === "error" ? "alert" : "status");
  const msg = document.createElement("span");
  msg.className = "den-tst-msg";
  msg.setAttribute("data-toast-msg", "");
  msg.textContent = text ?? "";
  el.append(msg);
  if (spec.lines?.length) {
    const list = document.createElement("ul");
    list.className = "den-tst-lines";
    for (const line of spec.lines) {
      const li = document.createElement("li");
      li.textContent = line.text;
      for (const [k, v] of Object.entries(line.data ?? {}))
        li.setAttribute(`data-${k}`, v);
      list.append(li);
    }
    el.append(list);
  }

  const lasts =
    spec.ms ?? (kind === "error" ? 0 : actions.length ? ACTION_MS : PLAIN_MS);
  let timer = 0;
  let left = lasts;
  let since = 0;
  let holds = 0;
  const close = () => {
    clearTimeout(timer);
    el.remove();
    if (id != null && open.get(id)?.el === el) open.delete(id);
  };
  const start = () => {
    if (!lasts) return;
    since = Date.now();
    timer = setTimeout(close, left);
  };
  const hold = () => {
    if (!lasts || holds++) return;
    clearTimeout(timer);
    left = Math.max(1000, left - (Date.now() - since));
  };
  const letGo = () => {
    if (holds && !--holds) start();
  };
  el.addEventListener("mouseenter", hold);
  el.addEventListener("mouseleave", letGo);
  el.addEventListener("focusin", hold);
  el.addEventListener("focusout", letGo);

  const button = (key, label, onClick) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "den-btn den-tst-btn";
    b.setAttribute("data-toast-btn", key);
    b.textContent = label;
    b.addEventListener("click", () => {
      close();
      onClick?.();
    });
    el.append(b);
    return b;
  };
  const copier = (a) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "den-btn den-tst-btn";
    b.setAttribute("data-toast-btn", a.key);
    b.textContent = a.label ?? toastWord("copy");
    b.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(a.copy);
        b.textContent = toastWord("copied");
      } catch {
        getSelection()?.selectAllChildren(msg);
      }
    });
    el.append(b);
  };
  for (const a of actions)
    if (a.copy != null) copier(a);
    else button(a.key, a.label ?? toastWord(a.key), a.run);
  if (actions.length || kind === "error" || !lasts) {
    const x = button("close", "✕");
    x.classList.add("den-tst-x");
    x.setAttribute("aria-label", toastWord("close"));
  }

  into.append(el);
  start();
  const handle = { el, close };
  if (id != null) open.set(id, handle);
  return handle;
}
