import { L } from "./settings-common.js";

const PAGE = "/server-agent";

const STATUS = {
  none: ["set.ui.saNone", "Not started. Nothing handles new versions until it runs."],
  running: ["set.ui.saRunning", "Running."],
  stopping: ["set.ui.saRunning", "Running."],
};
const OTHER = ["set.ui.saStopped", "Stopped."];

export function drawServerAgent(host) {
  host.innerHTML = `<a class="den-btn sm" href="${PAGE}">${L("set.ui.saOpen", "Open")}</a>`;
}

const configInvalid = () =>
  typeof document !== "undefined" &&
  document.querySelector("#den-shell")?.dataset.configInvalid === "1";

drawServerAgent.shell = async (ctx, row) => {
  const state = configInvalid()
    ? "unknown"
    : await ctx.shell
        .api("GET", "/api/server-agent")
        .then((b) => (b && typeof b.state === "string" ? b.state : "unknown"))
        .catch(() => "unknown");
  const none = state === "none";
  const [key, en] = state === "unknown" ? [null, ""] : (STATUS[state] ?? OTHER);
  return {
    kind: "action",
    id: row.id,
    label: row.label,
    help: row.description,
    ...(key ? { status: L(key, en) } : {}),
    buttons: [
      {
        label: none ? L("set.ui.saStart", "Start") : L("set.ui.saOpen", "Open"),
        href: PAGE,
        ...(none ? { primary: true } : {}),
        attrs: { "data-sa-state": state },
      },
    ],
  };
};
