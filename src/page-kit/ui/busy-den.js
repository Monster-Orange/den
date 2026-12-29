import {
  busyAction as kitBusy,
  configureBusy,
  registerActions,
} from "/kit/busy.js";

const sh = () => window.denShell;
const t = (key, vars) => sh()?.t?.(key, vars) ?? key;

export const DEN_ACTIONS = {
  save: {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.saveW",
      success: "busy.saveS",
      failure: "busy.saveF",
    },
  },
  "worktree-end": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.wtEndW",
      success: "busy.wtEndS",
      failure: "busy.wtEndF",
    },
  },
  "worktree-end-idle": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.wtEndIdleW",
      success: "busy.wtEndS",
      failure: "busy.wtEndF",
    },
  },
  "agent-order": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.ordW",
      success: "busy.ordS",
      failure: "busy.ordF",
    },
  },
  "project-colour": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.pcW",
      success: "busy.pcS",
      failure: "busy.pcF",
    },
  },
  "delete-project": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.delProjW",
      success: "busy.delProjS",
      failure: "busy.delProjF",
    },
  },
  "setting-undo": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.setUndoW",
      success: "busy.setUndoS",
      failure: "busy.setUndoF",
    },
  },
  "account-pair": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.pairW",
      success: "busy.pairS",
      failure: "busy.pairF",
    },
  },
  "agent-resume": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.agResW",
      success: "busy.agResS",
      failure: "busy.agResF",
    },
  },
  "gate-end": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.gateEndW",
      success: "busy.gateEndS",
      failure: "busy.gateEndF",
    },
  },
  "decide-allow": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.allowW",
      success: "busy.allowS",
      failure: "busy.allowF",
    },
  },
  "decide-deny": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.denyW",
      success: "busy.denyS",
      failure: "busy.denyF",
    },
  },
  "remove-service": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.rmSvcW",
      success: "busy.rmSvcS",
      failure: "busy.rmSvcF",
    },
  },
  undo: {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.undoW",
      success: "busy.undoS",
      failure: "busy.undoF",
    },
  },
  "hub-unlink": {
    who: "Hub",
    autoClose: true,
    keys: {
      working: "busy.unlinkW",
      success: "busy.unlinkS",
      failure: "busy.unlinkF",
    },
  },
  "add-service": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.addSvcW",
      success: "busy.addSvcS",
      failure: "busy.addSvcF",
    },
  },
  "add-feed": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: { working: "feed.addW", success: "feed.addS", failure: "feed.addF" },
  },
  "remove-feed": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: { working: "feed.rmW", success: "feed.rmS", failure: "feed.rmF" },
  },
  "remove-mcp": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "pmcp.rmW",
      success: "pmcp.rmS",
      failure: "pmcp.rmF",
    },
  },
  link: {
    who: "Hub",
    autoClose: true,
    keys: {
      working: "busy.linkW",
      success: "busy.linkS",
      failure: "busy.linkF",
    },
  },
  connect: {
    who: "Hub",
    autoClose: true,
    keys: {
      working: "busy.connW",
      success: "busy.connS",
      failure: "busy.connF",
    },
  },
  "check-address": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "addr.checkW",
      success: "addr.saved",
      failure: "addr.notSaved",
    },
  },
  "ask-hub": {
    who: "Hub",
    autoClose: true,
    keys: {
      working: "pname.askW",
      success: "pname.askS",
      failure: "pname.askF",
    },
  },
  "create-hub": {
    who: "Hub",
    autoClose: true,
    keys: {
      working: "hubp.createW",
      success: "hubp.createS",
      failure: "hubp.createF",
    },
  },
  "check-hub": {
    who: "Hub",
    autoClose: true,
    keys: {
      working: "pname.retryW",
      success: "pname.retryS",
      failure: "pname.retryF",
    },
  },
  "start-agent": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.startW",
      success: "busy.startS",
      failure: "busy.startF",
    },
  },
  "open-terminal": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.termW",
      success: "busy.termS",
      failure: "busy.termF",
    },
  },
  "schedule-allow": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.schAllowW",
      success: "busy.schAllowS",
      failure: "busy.schAllowF",
    },
  },
  "schedule-run": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.schRunW",
      success: "busy.schRunS",
      failure: "busy.schRunF",
    },
  },
  "restart-agent": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.restartW",
      success: "busy.restartS",
      failure: "busy.restartF",
    },
  },
  "cancel-handoff": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.hqCancelW",
      success: "busy.hqCancelS",
      failure: "busy.hqCancelF",
    },
  },
  "agent-mode": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.modeW",
      success: "busy.modeS",
      failure: "busy.modeF",
    },
  },
  "agent-skill-packs": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.packsW",
      success: "busy.packsS",
      failure: "busy.packsF",
    },
  },
  "fresh-start": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "sa.fresh.w",
      success: "sa.fresh.done",
      failure: "sa.fresh.fail",
    },
  },
  "coach-run": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "co.run.w",
      success: "co.run.done",
      failure: "co.run.fail",
    },
  },
  "coach-dismiss": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "co.dis.w",
      success: "co.dis.done",
      failure: "co.dis.fail",
    },
  },
  "coach-unapply": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "co.unap.w",
      success: "co.unap.done",
      failure: "co.ap.undoFail",
    },
  },
  "coach-tell": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "co.tell.w",
      success: "co.tell.done",
      failure: "co.tell.fail",
    },
  },
  "coach-undismiss": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "co.undo.w",
      success: "co.undo.done",
      failure: "co.undo.fail",
    },
  },
  "coach-turn-on": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "co.on.w",
      success: "co.on.done",
      failure: "co.on.fail",
    },
  },
  "start-this-den": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "ag.thisDen.startW",
      success: "ag.thisDen.startS",
      failure: "ag.thisDen.startF",
    },
  },
  "coach-counts": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "co.counts.w",
      success: "co.counts.done",
      failure: "co.counts.fail",
    },
  },
  "coach-apply": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "co.ap.busy.w",
      success: "co.ap.busy.done",
      failure: "co.ap.busy.fail",
    },
  },
  "push-test": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.pushTestW",
      success: "busy.pushTestS",
      failure: "busy.pushTestF",
    },
  },
  "push-forget": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.pushForgetW",
      success: "busy.pushForgetS",
      failure: "busy.pushForgetF",
    },
  },
  "sign-out-all": {
    who: "__DEN_TITLE__",
    keys: {
      working: "set.ui.signOutAllW",
      success: "set.ui.signOutAllDone",
      failure: "set.ui.signOutAllF",
    },
  },
  "send-report": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "fb.busySend",
      success: "fb.busyDone",
      failure: "fb.busyFailed",
    },
  },
  "report-preview": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "fb.busyPreview",
      success: "fb.busyDone",
      failure: "fb.busyFailed",
    },
  },
  "save-report-draft": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "fb.busySave",
      success: "fb.busyDone",
      failure: "fb.busyFailed",
    },
  },
  "discard-draft": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "fb.discard",
      success: "fb.busyDone",
      failure: "fb.busyFailed",
    },
  },
  "follow-project": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "pmode.followW",
      success: "pmode.followS",
      failure: "pmode.followF",
    },
  },
  "check-edge-address": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "edgeAddr.busy.checkW",
      success: "edgeAddr.busy.checkS",
      failure: "edgeAddr.busy.checkF",
    },
  },
  "edge-take-over": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "edgeAddr.busy.takeW",
      success: "edgeAddr.busy.takeS",
      failure: "edgeAddr.busy.takeF",
    },
  },
  "edge-up": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.edgeW",
      success: "busy.edgeS",
      failure: "busy.edgeF",
    },
  },
  "test-person": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.testPersonW",
      success: "busy.testPersonS",
      failure: "busy.testPersonF",
    },
  },
  "keep-running": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "keep.w",
      success: "keep.s",
      failure: "keep.failed",
    },
  },
  "ask-allow": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.askAllowW",
      success: "busy.askAllowS",
      failure: "busy.askAllowF",
    },
  },
  "clear-token": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "keep.clearW",
      success: "keep.clearS",
      failure: "keep.clearF",
    },
  },
  "send-message": {
    who: "Den",
    autoClose: true,
    keys: {
      working: "busy.sayW",
      success: "busy.sayS",
      failure: "busy.sayF",
    },
  },
  "allow-web-app": {
    who: "__DEN_TITLE__",
    autoClose: true,
    keys: {
      working: "busy.emcW",
      success: "busy.emcS",
      failure: "busy.emcF",
    },
  },
  "restart-den": {
    who: "__DEN_TITLE__",
    mode: "reconnect",
    keys: {
      working: "rd.restarting",
      working_body: "rd.reconnects",
      success: "rd.back",
      success_body: "rd.version",
      failure: "rd.notBack",
      failure_body: "rd.notBackB",
    },
  },
};

let ready = false;

export function setUpBusy() {
  const lang = sh()?.lang?.() || "en";
  const words = (keys) => {
    const w = {};
    for (const [k, key] of Object.entries(keys)) w[k] = t(key);
    return { [lang]: w };
  };
  const map = {};
  for (const [name, a] of Object.entries(DEN_ACTIONS))
    map[name] = { ...a, words: words(a.keys) };
  registerActions(map);
  if (ready) return;
  ready = true;
  configureBusy({
    lang: () => sh()?.lang?.() || "en",
    idHeader: "X-Den-Request-Id",
    statusUrl: (id) => `/requests/${encodeURIComponent(id)}`,
    report: sh()?.report ? (info) => sh().report(info) : null,
    toast: (text) => sh()?.toast?.(text),
    open: (url) => window.location.assign(url),
    logUrl: "/logs",
    reconnect: {
      url: "/api/server-info",
      back: (now, before) =>
        now?.pid != null &&
        (!before ||
          now.pid !== before.pid ||
          String(now.startedAt) !== String(before.startedAt)),
      version: (now) => now?.version ?? "",
      waitMs: (before) =>
        Number(before?.restartWaitSeconds) > 0
          ? Number(before.restartWaitSeconds) * 1000
          : 90_000,
      done: (now) =>
        window.dispatchEvent(
          new CustomEvent("den:server-back", { detail: now }),
        ),
    },
  });
}

const UNDO_DOCS = "https://github.com/Monster-Orange/den-edge#undo-a-takeover";

function explainAdopted(err) {
  if (err?.code !== "edge_adopted.stopped") throw err;
  const line = t("edge.adopted.line");
  err.message = line;
  err.data = {
    ...err.data,
    help: {
      kind: "setup",
      title: t("edge.adopted.title"),
      line,
      actions: [
        { label: t("edge.adopted.docs"), href: UNDO_DOCS, primary: true },
      ],
    },
  };
  throw err;
}

export function busyAction(name, run, opts = {}) {
  setUpBusy();
  return kitBusy(
    name,
    async (headers) => {
      try {
        return await run(headers);
      } catch (err) {
        return explainAdopted(err);
      }
    },
    opts,
  );
}

export { holdDots, holdRow } from "/kit/busy.js";
