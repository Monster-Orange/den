const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );

const CHOICES = ["allow", "ask", "deny"];
const rowsOf = (ctx) =>
  Array.isArray(ctx.data?.agents_account_pairs)
    ? ctx.data.agents_account_pairs
    : [];

function headHtml(ctx, row) {
  const none = rowsOf(ctx).length
    ? ""
    : `<p class="dn-k-h" data-pairs-none>${esc(ctx.shell.t("set.agents.account_pairs.none"))}</p>`;
  return (
    `<span class="dn-k-l">${esc(row.label)}</span>` +
    `<p class="dn-k-h">${esc(row.description)}</p>${none}`
  );
}

function shell(ctx, row) {
  const t = (k, v) => ctx.shell.t(k, v);
  const login = (n) => t("set.agents.account_pairs.login", { n });
  return [
    { kind: "note", id: `${row.id}.about`, html: headHtml(ctx, row) },
    ...rowsOf(ctx).map((p) => ({
      kind: "picker",
      id: `${row.id}|${p.from}-${p.to}`,
      label: `${login(p.from)} → ${login(p.to)}`,
      style: "seg",
      value: p.choice,
      options: CHOICES.map((c) => ({
        value: c,
        label: t(`set.agents.account_pairs.o.${c}`),
      })),
    })),
  ];
}

async function act(id, ctx, _el, choice) {
  const [from, to] = String(id).split("|")[1].split("-").map(Number);
  await ctx.post({ agents_account_pairs: [{ from, to, choice }] });
  return true;
}

export const accountPairsRow = {
  id: "agents.account_pairs",
  category: "agents",
  label: "Accounts agents may continue on", // words-ok: the approved mock v7's words
  description:
    "When this computer’s login moves to another account, an agent whose conversation began on the first one stops and waits. Choose, for each pair Den has seen, whether Den may restart each waiting agent in its own conversation and tell it to carry on. Den never answers the account question for you. It restarts only an agent showing the account notice, not mid-work, at most once per login move. Pairs appear here after Den first sees them.", // words-ok: the approved mock v7's words
  keywords: ["agents", "account", "login", "allow", "continue", "stopped"],
  scope: "user",
  control: {
    type: "custom",
    render: (host, ctx) => {
      host.innerHTML = headHtml(ctx, accountPairsRow);
    },
  },
  shell,
  act,
  keys: ["agents_account_pairs"],
  read: (ctx) => rowsOf(ctx),
  write: (v, ctx) => ctx.post({ agents_account_pairs: v }),
};
