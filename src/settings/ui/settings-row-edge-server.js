import { seg } from "./settings-common.js";

export const edgeServerRow = {
  id: "server.edge_server",
  category: "server",
  label: "Shared edge server",
  description:
    "den-edge serves every __DEN_TITLE__'s address on this machine. When it's running: __DEN_TITLE__ uses it. Never: __DEN_TITLE__ uses its own; choose it only to undo den-edge's takeover. Saving restarts nothing. Until the takeover is undone, addresses keep working but stacks can't start or change. __DEN_TITLE__'s port may change at its next restart.",
  keywords: ["edge", "den-edge", "shared", "takeover", "edge.server"],
  scope: "user",
  keys: ["edge_server"],
  control: seg([
    { value: "auto", label: "When it's running" },
    { value: "off", label: "Never" },
  ]),
  read: (ctx) => ctx.data.edge_server ?? "auto",
  write: (v, ctx) => ctx.post({ edge_server: v }),
};
