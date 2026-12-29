const MARK = "\u0000";

export function cardLines(a, lines) {
  const keys = a?.detailKeys ?? [];
  const marked = keys.map((k) =>
    k?.vars?.settings ? { ...k, vars: { ...k.vars, settings: MARK } } : k,
  );
  const [word] = lines({ details: [""], detailKeys: [{ key: "n.settings" }] });
  return lines({ ...a, detailKeys: marked }).map((line, i) => {
    const [before, after] = line.split(MARK);
    if (after === undefined) return [before];
    const { id, project } = keys[i].vars;
    const href = `/?settings=project-agents.reads.${encodeURIComponent(id)}&project=${encodeURIComponent(project)}`;
    return [before, { href, text: word }, after];
  });
}

const link = ({ href, text }) =>
  Object.assign(document.createElement("a"), { href, textContent: text });

const ownWorktree = (a) => a.action === "service_try" && !!a.params?.folder;

export const bellLines = (a, lines) =>
  ownWorktree(a) ? [] : cardLines(a, lines);

export function allowButtons(a, tr, esc) {
  const button = (what, key, cls) =>
    `<button type="button" class="den-btn${cls}" data-bell="${what}" data-ap="${esc(a.id)}">${esc(tr(key))}</button>`;
  return ownWorktree(a)
    ? button("allow-card", "ap.review", "")
    : button("allow", "bell.ap.allow", " primary") +
        button("deny", "bell.ap.deny", "");
}

globalThis.document?.addEventListener("click", (e) => {
  const b = e.target.closest?.('[data-bell="allow-card"]');
  if (b)
    window.dispatchEvent(
      new CustomEvent("den:approvals-poll", { detail: b.dataset.ap }),
    );
});

const logsPage = (address) =>
  `/logs?open=${encodeURIComponent(address.includes("/") ? address : `${address}/${address}`)}`;

function doneWords(a, res, t) {
  const out = [t("ap.done", { what: window.denApWhat(a) })];
  if (res?.following?.length)
    out.push(t("ap.res.following", { list: res.following.join(", ") }));
  if (res?.ownMode?.length)
    out.push(
      t("ap.res.own", {
        list: res.ownMode.map((o) => t("ap.own.item", o)).join(", "),
      }),
    );
  return out.join(" ");
}

export function sayResult(a, res) {
  const shell = window.denShell;
  const failed = res?.ok === false;
  if (!ownWorktree(a))
    return shell.toast(
      failed
        ? shell.t("ap.failed", { error: res.error || "?" })
        : doneWords(a, res, shell.t),
    );
  if (failed && document.getElementById("services-pane")) return;
  const { service } = a.params;
  const url = failed ? null : res?.url;
  const vars = { service, agent: a.agent, error: res?.error };
  const key = !failed
    ? "svc.wt.runs"
    : res.mainBack
      ? "svc.wt.noStartBack"
      : "svc.wt.noStart";
  shell.toastAction(
    shell.t(key, vars),
    shell.t(url ? "svc.wt.open" : "svc.wt.logs"),
    () =>
      url
        ? window.open(url, "_blank", "noopener")
        : window.location.assign(logsPage(service)),
    10_000,
  );
}

function fillWorktreeCard(el, all) {
  const root = el.parentElement;
  const part = (id) => root.querySelector(`#${id}`);
  el.textContent = all.slice(0, 3).join("\n");
  el.hidden = false;
  part("den-ap-review").hidden = true;
  const list = document.createElement("ul");
  list.className = "den-ap-own-list";
  list.id = "den-ap-lines";
  for (const line of all.slice(3, -1))
    list.appendChild(document.createElement("li")).textContent = line;
  el.after(list);
  const waits = part("den-ap-waits");
  waits.textContent = `${all.at(-1)} ${waits.textContent}`;
}

export function fillCardLines(el, a, lines) {
  el.parentElement.querySelector("#den-ap-lines")?.remove();
  el.parentElement.querySelector("#den-ap-review")?.removeAttribute("hidden");
  if (ownWorktree(a)) return fillWorktreeCard(el, lines(a));
  el.replaceChildren(
    ...cardLines(a, lines).flatMap((parts, i) => [
      ...(i ? ["\n"] : []),
      ...parts.map((x) => (x.href ? link(x) : x)),
    ]),
  );
}
