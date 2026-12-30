import { showToast } from "/kit/toast.js";
import { whyOf } from "/settings/ui/approval-why.js";

const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const rowHref = ({ kind, project }) =>
  project
    ? `/?settings=workspace.approvals_writes.${kind}&project=${encodeURIComponent(project)}`
    : `/?settings=agents.approvals_writes.${kind}`;

const settingsHref = (id, project) =>
  project
    ? `/?settings=workspace.${id}&project=${encodeURIComponent(project)}`
    : `/?settings=agents.${id}`;

function whyHref(a) {
  const { code, project, category } = a.why;
  if (code === "watched") return settingsHref("approvals_watch");
  if (code === "critical") return settingsHref("approvals_critical", project);
  if (code === "project" || code === "all")
    return settingsHref("approvals_policy", project);
  if (code === "setting") return `/?settings=agents.settings_${category}`;
  if (code === "always") return null;
  if (code === "pinned") {
    const repo = a.why.item.replace(/^[a-z]+:/, "").split("/")[0];
    return `/services#repo-${encodeURIComponent(repo)}`;
  }
  if (code === "self_update") return "/?settings=server.self_update";
  const own = project ?? a.dontAskAt?.project;
  return settingsHref(`approvals_writes.${a.action}`, own);
}

function line(dlg, id, text) {
  const p = document.createElement("p");
  p.id = id;
  p.className = "help";
  p.textContent = text;
  dlg.querySelector("#den-ap-what").after(p);
  return p;
}

function bold(text) {
  const b = document.createElement("b");
  b.textContent = text;
  return b;
}

const groupOf = (a, t) =>
  a.dontAskAt?.category ? t(`ap.group.${a.dontAskAt.category}`) : null;

function kindWords(a, t) {
  const group = groupOf(a, t);
  return group
    ? t("ap.dontAsk.group", { group })
    : lowerFirst(t(`crit.k.${a.action}`));
}

function whyLine(dlg, a, t) {
  dlg.querySelector("#den-ap-why")?.remove();
  if (!a.why) return;
  const { code, item, area, project } = a.why;
  const reason =
    code === "always"
      ? lowerFirst(
          area ? t(`ap.every.${area}`) : t(`crit.why.${whyOf(a.action)}`),
        )
      : t(`ap.why.${code}`, {
          agent: a.agent,
          item: item?.replace(/^[a-z]+:/, ""),
          project,
          kind: t(`crit.k.${a.action}`),
        });
  const tail = code === "always" ? ` ${t("ap.askedEvery")}` : "";
  const p = line(dlg, "den-ap-why", "");
  p.append(bold(t("ap.why")), ` ${reason}${tail}`);
  p.dataset.why = code;
  const href = whyHref(a);
  if (!href) return;
  const link = document.createElement("a");
  link.href = href;
  const names = {
    agent: "ap.why.changeKind",
    project: "ap.why.changeSetting",
    all: "ap.why.changeSetting",
    setting: "ap.why.changeSetting",
    self_update: "ap.why.changeSetting",
    watched: "ap.why.changeWatch",
    pinned: "ap.why.show",
  };
  link.textContent = t(names[code] ?? "ap.why.change");
  p.append(" ", link);
}

export function paintChoice(dlg, a, t, decide) {
  dlg.querySelector("#den-ap-covers")?.remove();
  dlg.querySelector("#den-ap-next")?.remove();
  dlg.querySelector("#den-ap-watch")?.remove();
  whyLine(dlg, a, t);
  if ((a.choices ?? []).includes("stop_watching"))
    return watchChoice(dlg, a, t, decide);
  if (!(a.choices ?? []).includes("dont_ask")) return;
  const project = a.dontAskAt?.project;
  const covers = line(dlg, "den-ap-covers", "");
  covers.append(
    bold(t("ap.dontAsk.coversHead")),
    ` ${t("ap.dontAsk.covers", {
      kind: kindWords(a, t),
      where: project
        ? t("ap.dontAsk.inOwn", { project })
        : t("ap.dontAsk.every"),
    })}`,
  );
  if (project) covers.dataset.own = project;
  if (a.dontAskAt?.category) covers.dataset.group = a.dontAskAt.category;
  dlg.querySelector("#den-ap-why")?.after(covers);
  choiceButton(dlg, "den-ap-next", t("ap.dontAsk"), () =>
    decide("allow", { dont_ask: true }),
  );
}

const nameOf = (item) => item.replace(/^[a-z]+:/, "");
const listWhere = ({ from, project }, t) =>
  from.length > 1
    ? t("ap.stopWatch.both", { project })
    : from[0] === "project"
      ? t("ap.dontAsk.in", { project })
      : t("ap.dontAsk.every");

function choiceButton(dlg, id, text, press) {
  const b = document.createElement("button");
  b.type = "button";
  b.id = id;
  b.className = dlg.querySelector("#den-ap-deny").className;
  b.textContent = text;
  b.addEventListener("click", press);
  dlg.querySelector("#den-ap-allow").before(b);
}

function watchChoice(dlg, a, t, decide) {
  const at = a.stopWatchAt;
  const item = nameOf(at.item);
  const covers = line(dlg, "den-ap-covers", "");
  covers.append(
    bold(t("ap.stopWatch.coversHead")),
    ` ${t("ap.stopWatch.covers", { item, where: listWhere(at, t) })}`,
  );
  if (at.still) covers.append(` ${t("ap.stopWatch.still")}`);
  covers.dataset.watch = at.item;
  dlg.querySelector("#den-ap-why")?.after(covers);
  choiceButton(dlg, "den-ap-watch", t("ap.stopWatch", { item }), () =>
    decide("allow", { stop_watching: true }),
  );
}

function watchSaid({ stopWatch: w, result }, t, what) {
  const item = nameOf(w.item);
  const head = (
    result?.ok !== false ? doneWords(result, t, what) : what
  ).replace(/[.。]$/, "");
  const said = showToast({
    id: "stop-watch",
    kind: w.ok ? "ok" : "error",
    ms: w.ok && !w.still ? 10_000 : 0,
    text: w.ok
      ? [
          t("ap.stopWatch.done", { what: head, item }),
          ...(w.still ? [t("ap.stopWatch.still")] : []),
        ].join(" ")
      : t("ap.stopWatch.failed", { what: head, item, error: w.error }),
  });
  const link = document.createElement("a");
  link.href =
    w.from.length === 1 && w.from[0] === "project"
      ? settingsHref("approvals_watch", w.project)
      : settingsHref("approvals_watch");
  link.setAttribute("data-settings-row", "approvals_watch");
  link.textContent = t("ap.why.changeWatch");
  said.el.append(link);
}

function doneWords(res, t, what) {
  const out = [t("ap.done", { what })];
  if (res?.following?.length)
    out.push(t("ap.res.following", { list: res.following.join(", ") }));
  if (res?.ownMode?.length)
    out.push(
      t("ap.res.own", {
        list: res.ownMode
          .map((o) => t("ap.own.item", { agent: o.agent, mode: o.mode }))
          .join(", "),
      }),
    );
  return out.join(" ");
}

export function said(reply, a, t, what, toast) {
  if (reply.stopWatch) return watchSaid(reply, t, what);
  if (!reply.dontAsk) return toast(doneWords(reply.result, t, what));
  const { kind, ok, error, project } = reply.dontAsk;
  const group = groupOf(a, t);
  const label = group ?? t(`crit.k.${kind}`);
  const where = project
    ? t("ap.dontAsk.in", { project })
    : t("ap.dontAsk.every");
  const ran = reply.result?.ok !== false;
  const head = (ran ? doneWords(reply.result, t, what) : what).replace(
    /[.。]$/,
    "",
  );
  const said = showToast({
    id: "dont-ask",
    kind: ok ? "ok" : "error",
    ms: ok ? 10_000 : 0,
    text: ok
      ? t("ap.dontAsk.done", { what: head, kind: kindWords(a, t), where })
      : t("ap.dontAsk.failed", { what: head, error }),
  });
  const link = document.createElement("a");
  link.href = a.dontAskAt?.category
    ? settingsHref(`settings_${a.dontAskAt.category}`)
    : settingsHref(`approvals_writes.${kind}`, project);
  link.setAttribute("data-settings-row", kind);
  link.textContent = project
    ? t("ap.dontAsk.linkIn", { project, kind: label })
    : t("ap.dontAsk.link", { kind: label });
  said.el.append(link);
}

export function signin(b, t, showBanner, hideBanner) {
  if (!(b && b.code === "signin_to_approve" && b.waiting > 0))
    return hideBanner("approvals");
  showBanner("approvals", {
    title: t("ap.signin.title"),
    text: t("ap.signin"),
    action: {
      label: t("ap.signin.btn"),
      run: function () {
        location.assign(
          "/signin?again=1&next=" +
            encodeURIComponent(
              location.pathname + location.search + location.hash,
            ),
        );
      },
    },
  });
}
