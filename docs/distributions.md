# Distributions

Den is one engine, `@monster-orange/den`. You run it through a small repo of
your own, a **distribution**, that installs Den as a package and holds
everything that makes it yours: its name, brand, config, manifests and tests.
Den's own checkout is itself a distribution, named `den`.

- [Create one](#create-one)
- [Layout](#layout)
- [den.yml: the product profile](#denyml-the-product-profile)
- [Brand](#brand)
- [The bin shim](#the-bin-shim)
- [make: den.mk](#make-denmk)
- [Two roots](#two-roots)
- [Dev metrics: local unless you opt in](#dev-metrics-local-unless-you-opt-in)
- [Pinning and upgrading](#pinning-and-upgrading)
- [Developing Den against a distribution](#developing-den-against-a-distribution)

## Create one

```sh
npx @monster-orange/den@latest create acme          # writes ./acme
npx @monster-orange/den@latest create acme ~/src/acme-dev --title "Acme Dev"
```

From a Den checkout, `./bin/den create acme ../acme` does the same.

| Option                  | Default             | What                                  |
| ----------------------- | ------------------- | ------------------------------------- |
| `<name>`                | (required)          | Product name: `[a-z][a-z0-9-]*`       |
| `[dir]`                 | `./<name>`          | A new or empty directory              |
| `--title <title>`       | `<Name>` Title Case | Brand name shown to people            |
| `--cli <cli>`           | `<name>`            | The command people type               |
| `--env-prefix <PREFIX>` | `<NAME>`            | Env-var prefix (`ACME` → `ACME_HOME`) |
| `--yes`, `-y`           |                     | Never prompt (create never does)      |
| `--json`                |                     | One JSON object on stdout             |
| `--port <n>`            | `7777`, else free   | The web UI's port                     |

`create` refuses a directory that is not empty and never overwrites a file.
A directory that already holds this distribution (its `den.yml` names the
same product and command) is not an error: `create` says so and writes
nothing, so it is safe to re-run.

The web UI's port is 7777 unless that port is in use on this machine (another
Den already running, say). Then `create` picks the next free port above it,
never a port Den itself reserves (7778, 7791, 7799), writes it to the new
distribution's `config/local/user.yml` as `web: { port: N }`, and says so.
`--port <n>` sets it outright. The check only connects and binds; it sends
nothing to whatever holds the port. `DEN_WEB_PORT_START` moves the starting
port (tests use it so none touches 7777).
[`examples/distribution/`](../examples/distribution) is exactly the output of
`den create acme`; a unit test regenerates it, so the two never drift
(`npm run example:regen` after changing the scaffolder).

Then:

```sh
cd acme
npm install
./bin/acme --help
./bin/acme web          # the web UI, branded "Acme"
make help
```

## Set up by your agent

A developer pastes one line into their agent:

```text
Set up Den for me by following https://raw.githubusercontent.com/Monster-Orange/den/main/skills/install-den/SKILL.md
```

That file is the install-den skill, also in the package at
`skills/install-den/SKILL.md`: plain Markdown any agent can follow, with
Claude skill front matter. `den --help` prints the line. The skill does three
things only: it installs Den (after checking Node and git), helps the person
pick its name and folder (default `~/<name>`), then runs `web up` and hands
over: on the same computer, the person runs `<cli> web open` in their own
terminal, which opens Den signed in; from another computer, they connect with
`ssh -t <host>`, run `<cli> web login`, and open the printed link where they
are. "Den's own agent takes it from there." It adds no repo and creates no project: that is
[the server agent](#the-server-agent)'s job. Every command below also stays a
person's own: `npm i -g @monster-orange/den` → `den create <name>` →
`<cli> repo add` → `<cli> up` skips both agents. The skill runs the first
of the commands below, and the server agent the rest through MCP. Each one takes `--json`, never prompts, and is safe to
re-run. With `--json`, stdout carries exactly one JSON object and the
command's log goes to stderr. When `ok` is false the object says why
(`error`) and carries either a command the agent can run (`fix`) or a
question for the person (`ask`, sometimes with `choices`).

| Step                                                              | Answers                                                                      |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `npx @monster-orange/den@latest create <name> [dir] --yes --json` | `{ ok, dir, cli, existed, files, port, portPicked?, next }`                  |
| `<cli> repo add <path\|git-url> --json`                           | `{ ok, existed, repo, workspace, mode, path, manifest, services, next }`     |
| `<cli> repo detect <folder> --json`                               | `{ ok, path, repos, workspaces, truncated, skipped, rule, next }`            |
| `<cli> repo add <path> --dry-run --json`                          | `{ ok, dryRun, repo, workspace, path, manifest, draft, validation, next }`   |
| `<cli> onboard status --json`                                     | `{ ok, checks: [{ id, status, detail, fix?, ask? }], next }`                 |
| `<cli> up <repo> --json`                                          | `{ ok, workspace, services: [{ address, result, health, detail? }], next }`  |
| `<cli> web up --no-open --json`                                   | `{ ok, url, port, version? }`                                                |
| `<cli> doctor --json`                                             | `{ ok, checks: [{ id, status, detail, url?, port?, fix?, ask? }] }`          |
| `<cli> mcp connect --runtime <runtime> --json`                    | `{ ok, server, clients: [{ id, ok, said, file?, changed? }], restart, web }` |
| `<cli> down <repo> --json`                                        | `{ ok, workspace, services, all? }`                                          |
| `<cli> web down --json`                                           | `{ ok, url, port, running, stopped }`                                        |

`DEN_NO_OPEN=1` is the same as `--no-open`. Under a test run (Jest) or CI
Den never opens or focuses a browser, unless `DEN_ALLOW_OPEN=1` is set.

### repo add

`<cli> repo add <path|git-url> [--sidecar] [-w <project>] [--name <repo>]
[--run "<cmd>" | --no-run] [--down "<cmd>"] [--health <url>]
[--branch <branch>] [--json]` adds a repo to a project without writing into
the repo.

- A path is the person's own checkout, added dev-managed at that path. A git
  URL is cloned where Den keeps its managed clones
  (`.<name>-services/<repo>/<branch>`, the remote's default branch unless
  `--branch` says otherwise) and added managed. A clone that is already
  there is used as it is.
- A repo with its own manifest is used as it is. One without, or with
  `--sidecar`, gets a side-car: a held manifest at
  `manifests/<repo>.<name>.yml` ([below](#overriding-a-manifest)), keyed by
  the repo's `origin` name or folder name. It is checked by the manifest
  validator before it is written, and an existing one is never overwritten.
  `--sidecar` on a repo with its own manifest is an error: Den always uses
  the repo's own file (change it with an override instead).
- The side-car's commands are detected from the repo's files, in this order:
  a Makefile with an `up` target (`make up`, plus `down`, `setup` and
  `restart` when present); otherwise a compose file
  (`docker compose -f <file> up -d` and `down`) or `package.json`'s `dev`,
  else `start`, script. One candidate decides. Two, or none, is a question:
  the answer has `ask` and `choices`, nothing is written, and a re-run names
  the command with `--run "<cmd>"`. The last choice is always
  `it runs nothing`, which means `--no-run`. A Makefile `test` target or a
  `package.json` `test` script becomes the repo's `tests.unit`.
  `--health <url>` adds an HTTP health check. Without it, when the start
  script names a port (`--port`, `-p`, `PORT=`) or runs a dev server with a
  fixed default port (Vite 5173, Next 3000, Angular 4200,
  Gatsby 8000, webpack-dev-server 8080), the side-car gets
  `http://localhost:<port>/` as its health URL, so the service has Visit ↗.
  No port: no health URL is guessed.
- **A repo that runs nothing** (config, docs, rulesets, shared CI) is added
  with `--no-run` (`no_run: true` on the MCP `repo_add` and
  `manifest_draft`). Its side-car has an empty service list
  (`services: {}`); a repo's own manifest may say `services: {}` or
  `services: []`. It joins the project for agents and worktrees like any
  repo. Nothing starts and nothing is health-checked: `up`, `down`,
  `restart` and `logs` of it say it has no runtime of its own and exit 0
  (`--json`: `ok: true` with `noRuntime`), `status` and the health row have
  no row for it, the services and project pages show it with nothing to
  start (`runs: "none"`, `runsNothing: true` in `/api/services`), and its
  `tests:` still run on the Checks page. `--no-run` with `--run`, `--down` or `--health` is refused.
- A repo added before with the old workaround, `--run "true"`, keeps its
  side-car and its one service. `--no-run` never changes a manifest: on a
  repo whose manifest already runs something it answers with the file to
  edit (set `services: {}`).
- A repo can be in more than one project: a shared repo, such as one
  holding shared components, is added to each with `-w`. Each project has
  its own entry, an agent in each project can work in it, and removing it
  from one project leaves the others as they were.
- The project is `-w <workspace>` (made and activated if it doesn't exist),
  else the focused one, else a new `default` project.
- The same repo again answers `ok` with `existed: true`. A different repo
  under the same name is an error that offers `relocate` or `--name`.
- `--dry-run` (a local path only) runs the same detection and validator and
  writes nothing: no side-car, no project entry, no catalog entry. The
  answer carries the side-car as YAML (`draft`), the validator's answer
  (`validation`), where it would go (`manifest.file`, `written: false`) and,
  in `next`, the same command without `--dry-run`. A git URL is refused: it
  would have to be cloned first.

### Onboarding reads

Three reads help a person, or an agent, finish setting Den up. Each one is
a CLI command, an MCP read tool and a web API route, with the same answer
(the browser can show the route's JSON as it is):

| CLI                                      | MCP tool         | Web API (GET)           |
| ---------------------------------------- | ---------------- | ----------------------- |
| `<cli> onboard status [--json]`          | `onboard_status` | `/api/onboard/status`   |
| `<cli> repo detect <folder> [--json]`    | `repos_detect`   | `/api/onboard/repos`    |
| `<cli> repo add <path> --dry-run --json` | `manifest_draft` | `/api/onboard/manifest` |

- **`onboard status`** says what's set up and the one next step. `checks`
  are, in order: `distribution` (this folder has its own `bin/<cli>`),
  `node`, `git`, `docker` and `web` (the same probes as `doctor --json`),
  `workspaces` (how many, and the active ones), `repos` (how many are
  added), `service` (how many services Den started are running) and `mcp`.
  Each is `ok`, `warn` or `todo`, with a `fix` command or an `ask` for the
  person when there is one. `next` is `{ id, step, command }`: the step in
  plain words and the command for it, or `id: "done"` when everything is
  set up. `mcp` never runs an agent's CLI: it is `ok` when the question
  came through Den's MCP, or when a client's config file names this
  distribution's server; with only Claude Code or Codex installed (they
  keep their list behind their own CLI) it is a `warn` pointing at
  `<cli> mcp clients`. It exits 0 whenever it answers.
- **`repo detect <folder>`** finds the git repos in one folder: the folder
  itself when it is a repo, else its subfolders one and two levels down (a
  repo's own subfolders are not scanned). For each repo: `manifest` (`repo`,
  `sidecar` or `none`), `runs` (what [`repo add`](#repo-add) would detect)
  or `ask` and `choices`, the suggested `workspace`, and `registered` when
  it is already in one. `workspaces` groups them by one simple rule: the
  repos in one parent folder go in one project named after that folder,
  and a repo directly in the scanned folder gets the scanned folder's name.
  It skips dot-folders, `node_modules` and `vendor`, never follows a
  symlink, stops at 50 repos or 5,000 folder entries (`truncated: true`),
  and never writes or runs a repo's tools.
- **`repo add --dry-run`** is the draft: see [`repo add`](#repo-add).
- **The path rule** (`repos_detect`, `manifest_draft` and both routes): a
  path is required, absolute or starting with `~/`. It is resolved with its
  symlinks, and must be a folder inside the person's home folder and outside
  Den's own state folder; anything else is refused with the reason (a 400
  from the route, `Refused:` from the tool, exit 1 from the CLI).

### Onboarding writes, held for the person

An agent finishes setup with three MCP write tools. None of them changes
anything by itself: each asks Den to hold the change, and the person's
browser opens a dialog on whatever Den page is open: "The `<agent>` agent
wants to: … · Review · Later · Deny · Allow". A request with no agent
token (an MCP server outside an agent's session, or anything else on this
machine) reads "Something on this machine (no agent identity) wants to:",
with "If you didn't ask an agent to do this, Deny." under it.

| MCP tool           | What Allow runs                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `workspace_create` | The Projects page's create: an empty project, made active                                                                                      |
| `repo_add`         | `repo add <path> --json`, a local folder inside home                                                                                           |
| `service_try`      | `up` for one service, as the Services page's Start does; an inactive project is activated first ("Start <service> (this activates <project>)") |

### Rollback rehearsal and rollback images

`db_rollback_rehearse` and `image_rollback_keep` are held writes that always
ask. Both name a stack's service as `<stack>/<service>`.

- The rehearsal needs a service that is built from a folder in the stack's
  repo, is running, and has a health check (the compose file's, or the
  stack's `healthchecks`). The database is `compose.database.service`, or the
  `database` argument.
- `dump`, `apply` and `undo` are files inside the repo. The SQL files run
  through `psql`: a migrator that does more than run SQL is not rehearsed
  exactly.
- `role` names the database role the apply and undo files run as. The copy
  gets the roles the dump names, and the login in the service's own settings.
  Role memberships and roles named only inside functions are not made.
- Containers must carry this stack's owner label and compose file; restart the
  stack if it was started by an older Den.
- Needs Docker 28 or newer, whose isolated gateway keeps the copy off this
  machine. A setting that names the host, or has a line break, is refused.
- The build folder's contents are not bound to the card, only its path.
- The build gets no build arguments and none of the service's settings.
- The copy runs on an internal network with no published port and none of the
  stack's volumes. It gets the running containers' settings, passwords
  included.
- Everything it makes is labelled with the rehearsal and this Den's state
  folder, and only that is removed.
- `image_rollback_keep` records each tag it makes in `rollback-images.json`
  in the state folder, and removes only tags listed there.

- **Den writes the dialog.** Its line and its Review come from the action
  and its arguments, never from the agent. `repo_add`'s Review is its dry
  run: the folder, the project (new or not) and the side-car Den would
  write. The agent's `note` is shown only quoted, as "Agent says".
- **Bad arguments are refused before anything waits**: the same checks as
  the page, `repo add` and the path rule of
  [Onboarding reads](#onboarding-reads).
- **Only the person approves.** Allow and Deny need a browser signed in on
  this Den holding its approval key: a session cookie alone, the CLI's
  bearer, an agent's token, or an anonymous request from this machine (an
  agent with a shell) is refused with `signin_to_approve`. On a fresh Den,
  `<cli> web claim-link` prints a one-time setup link that signs the
  browser in.
- **Allow runs it once**, from the arguments stored when it was asked,
  checked again first: an old request whose target changed gets the
  check's error, and nothing runs. Deny, no answer within the window, or
  the agent being stopped run nothing. An agent may have 5 requests
  waiting.
- **The window** (from 0.4.81): `held_writes.wait_minutes` in
  `config/local/user.yml` (Settings › Agents, "Requests wait for your
  Allow"), 24 hours by default, 10 minutes to 7 days. The tool texts and
  `approval_check` say the window set.
- **What waits survives a restart** (from 0.4.81): the queue is kept in
  `held-writes.json` under the state dir (written whole, then renamed;
  owner-only), and read back at the start. A request that can't come back
  is `lost`, never silently gone: its action no longer exists, a restart
  cut it off while it ran (check whether it took effect), or the file was
  unreadable (it is kept aside as `held-writes.json.corrupt-<time>`, and an
  id Den no longer knows reads `lost` for a week). The bell says so, the
  asking agent is told, and the trail has `approval-lost`. Den's own
  update ask is not kept: the update check asks again.
- **The agent waits** up to 2 minutes for the answer, then gets the request
  id: `approval_check` says `pending`, `done` (with what the run said),
  `denied`, `expired`, `withdrawn` or `lost`. While a request waits, its agent is "waiting" on
  the Agents page.
- **Only the person sees what waits.** `GET /api/approvals` needs what
  Allow needs: the session cookie, that session's CSRF token
  (`X-Den-CSRF`) and the approval key. Anything else gets 403
  `signin_to_approve` with only `waiting`, a count, so a signed-out page
  can show "Something is waiting for your approval. Sign in to see it."
  An agent's token lists its own requests and their outcomes (`mine`),
  never another agent's. An ask with no agent token gets a `ticket` in the
  reply; `X-Den-Approval-Ticket: <ticket>` reads that one request and no
  other. Den's MCP server keeps it and never shows it to the agent.
- **Routes:** `POST /api/approvals` (`{ action, args, note? }`, 202 with the
  request), `GET /api/approvals` (the person's: what waits; an agent's
  token: its own), `GET /api/approvals/<id>` (the asking agent's own, the
  ticket holder's, or the person's) and
  `POST /api/approvals/<id>/decide` (`{ decision: "allow" | "deny" }`).
  `POST /api/approvals/<id>/withdraw` (from 0.4.73) takes a request back
  before anyone decides: only its asker may (the same agent token, or the
  same person's bearer or session); anyone else gets 403, a decided
  request 409, an unknown one 404. It reads `withdrawn` after, and nothing
  runs. Every ask, decision and withdrawal is in the activity trail.
- **A held write counts in the bell** (from 0.4.73): while it waits, it is
  one item under Needs you, linked to the asking agent. It goes when the
  request is allowed, denied, expired or withdrawn. Den's own "update to
  X" ask has its one item.
- **The server agent restarts its own Den** (`den_restart_server
{ reason }`, the held action `den_restart`). Den restarts in place on
  the version installed now, as Settings › Restart Den does; agents and
  terminals carry on. When the new Den is up, it types
  `Server is back on <version> (pid …)` into the server agent's
  terminal, once it is at its prompt (up to `ui.restart_wait_seconds`),
  so its turn carries on. `server_agent.self_update` in the person's
  `config/local/user.yml` says who allows it: `ask` (the default) holds
  it for the person; `auto` runs the server agent's own ask at once.
  From 0.4.48 the org config's value does nothing (the server agent
  works beside that file, so it could switch on its own Allow). A value
  already there carries over: Den's first start on 0.4.48 copies it to
  `user.yml` once (an audit row; `server_agent.self_update_from` says
  from where), and writes `ask` when there was none. Doctor says which,
  and that the org config's line can go. Another agent's, or an
  ask with no agent token, is always held. The trail has each step:
  `approval-ask`, `approval-decide` (`auto-allow …` under auto),
  `server-restart` and, from the new Den, `server-back`.
- **On by default; `mcp.approvals: false` turns them off.** The person's
  Allow is the gate, not `mcp.actions`. Off, the three tools aren't
  registered and `POST /api/approvals` answers 403 `approvals_off`.
  `doctor` (and its `mcp:approvals` check in `--json`), the MCP server's
  instructions and `mcp --list` (on stderr) say which is in effect. A
  project-scoped MCP server refuses `workspace_create` and `repo_add`:
  they change Den beyond its project.

### Personal and strict installs (issue 1391)

An install is **personal** (one person, their own machine: the default)
or **strict** (a company's install or a shared machine): `install_mode`.

- The distribution's `den.yml` sets the default (unset: personal).
- The person's `config/local/user.yml` may choose: Settings › Server ›
  "This install is", or `<cli> config install_mode=strict`.
- Strict in either file wins, so a person can't loosen a distribution's
  strict. Settings and the CLI refuse to try.
- It fails closed: any value but `personal` (a typo, `null`, `true`) is
  strict, never an error.
- Doctor says which file set it.
- For an agent, moving strict to personal widens (the person's Allow, through
  `setting_change`); personal to strict is routine.
- On a personal install with the sandbox off, an agent can write
  `config/local/user.yml` itself. There, "only the person's Allow" (for
  `install_mode`, `approvals` and `mcp.actions`) guards against an agent's
  mistakes, not against a hostile agent. For that, use strict, or turn the
  sandbox on.

- **Personal.** `agents.sandbox` is off unless set, so Docker, sockets
  and the person's tools are reachable from agents' sessions. Doctor says
  so once, as information: no "Sandbox is off for N agents" and no bell
  offer to turn it on. Held writes ask only for real security (the
  sandbox, the approval policy, credentials, who may sign in, network
  exposure), money, deletes and acting on others; every other placed one
  follows the approval policy (by default it runs and tells you). The
  writes that still ask are marked `personal: "keep"` in
  `HELD_WRITE_RISK`: `agent_sandbox_set`, `approval_policy`,
  `project_mcp_add`, `project_mcp_update`, `hub_connect`,
  `verify_run`, `embed_key_create`, `embed_key_revoke`, `web_url_set`,
  `test_person_setup`, `report`, `host_login_agent_install`,
  `host_login_agent_uninstall` and `setting_change`'s widening keys. A
  write touching secrets, deletes or money asks on both. A write no one
  placed still asks. A write's name counts too (`delete`, `token`,
  `pay`, …); a placed write leaves its name's area only by declaring it
  (`notAreas`).
- **What only narrows, or can be undone (personal).** These run and tell
  you: `project_mcp_remove`, `den_sandbox_on`, `gate_box_remove`,
  `hub_link` to the Hub project Connect pairs the project with (any other
  asks), `den_update` asked by Den's own agent to a stable release at or
  above the running one (checked again when it runs; a project's agent,
  a prerelease, a downgrade or `server_agent.self_update: ask` asks),
  `host_restart` while no agent turn runs (checked again right before it:
  a turn started since holds it for you, nothing is cut), and
  `persona_create` and `persona_update` (unless an agent is sandboxed or
  the sandbox default is on). Each write's own check decides:
  a check that says the write is the person's always asks, on both modes.
- **Strict.** Today's behaviour: the sandbox on unless set off, and every
  held write as the approval policy says.
- A value set explicitly always wins: `agents.sandbox: on` (or
  `required`, or one agent's `on`) survives the upgrade to a personal
  default.

### The approval policy (0.4.52, issue 160)

The person gets an Allow only for a real decision. Den sorts each
agent's held write into one of two groups.

- **Critical: always the person's Allow.** A write that widens what an
  agent may do. No setting lowers it. The list is data in one place,
  `HELD_WRITE_RISK` in `src/approvals/approval-policy.ts`:

  | Held write                                                   | Critical when                                                          |
  | ------------------------------------------------------------ | ---------------------------------------------------------------------- |
  | `project_mode`, `agent_mode`                                 | the mode gets looser (toward auto or all, or clearing it widens)       |
  | `agent_sandbox_set`                                          | the sandbox goes off (back on only narrows)                            |
  | `agent_create`, `agent_import`                               | the new agent would start outside the sandbox                          |
  | `setting_change`                                             | the setting widens what agents can do (`USER_ONLY_WIDENING` and more)  |
  | `persona_create`, `persona_update`                           | always: a persona carries a mode and commands it may run               |
  | `den_update`, `den_restart`                                  | always (`server_agent.self_update: auto` still covers Den's own agent) |
  | `repo_add`                                                   | always: the project's agents get a repo they couldn't reach            |
  | `verify_run`                                                 | always: it runs checks against a shared environment                    |
  | `approval_policy`                                            | always: only a person changes the policy without an Allow (0.4.65)     |
  | `host_login_agent_install`, `host_login_agent_uninstall`     | always: a repo's script runs on the Mac, outside any agent             |
  | any write that touches secrets, deletes data or spends money | always (0.4.65), whatever its placement                                |
  | any write not on the list                                    | always, until someone places it                                        |

  From 0.4.65 secrets, deletes of data and money are critical by name,
  not only through the fallback: a write named for one (`secret_*`,
  `*_token*`, `*_delete`, `*_remove`, `*_purge`, `pay*`, `billing_*`, …)
  or whose check says it touches one (`areas`) always asks. The
  approval's line says which (`critical: deletes`).

- **Routine: the policy.** Everything else, and a mode that gets
  stricter. The policy is one of `auto` (runs at once; the activity
  trail has it), `notify` (runs at once; the trail has it, and the
  person's updates say "<agent> did this without your Allow: …") or
  `ask` (waits for the Allow, as before). The default is `notify`.
- **Where it is set.** The install's in the person's
  `config/local/user.yml`; a project's in `config/local/workspaces.yml`
  under the project, over the install's:

  ```yaml
  approvals:
    policy: notify # auto | notify | ask, for every routine write
    writes: # one write's own, over policy
      repo_clone: ask
    watch: # 0.4.65: a write on any of these asks
      - project:north
      - repo:api
    critical: # 0.4.65: kinds of write that always ask here
      - service_try
  ```

  A project's own `writes` entry wins, then its `policy`, then the
  install's `writes` entry, then its `policy`, then the write's own
  kind, then `notify`. A value that isn't auto, notify or ask holds the
  write for the person (never runs it on a typo).

- **Settings (0.4.65).** Settings › Agents has the install's rows
  (Agent writes, Watched, Critical); Settings › Project setup has the
  project's (Agents' writes here, Watched here, Critical here). They
  write the same keys. Defaults are permissive: `notify`, nothing
  watched, nothing on the critical list. Only a person changes them:
  `POST /api/settings` (`approvals_policy`, `approvals_watch`,
  `approvals_critical`) and `POST /api/workspaces/settings` (the same
  keys, with `workspace`) refuse an agent's claim with 403.
- **Watched and favorites ask (0.4.65).** A routine write asks when it is
  on something in a `watch` list (the project's or the install's) or on
  a repo or service the person pinned to the rail (`shell.pins`, their
  favorites). An item is `project:<name>`, `repo:<name>`,
  `service:<repo>/<name>`, `persona:<id>`, `agent:<id>`, or a bare name
  (any of them). What a write is on: its project, and the repo,
  service, persona or agent its arguments name. The answer to the agent
  says why it waits (`askedBecause: "watched repo:api"`, `"favorited
service:api/web"`).
- **A project's own critical list (0.4.65).** `critical` names kinds of
  write that always ask in that project (or, in `user.yml`, everywhere).
  No `writes` entry lowers them.
- **The policy itself is a person's (0.4.65).** An agent asks to change it
  with the held write `approval_policy` (`{ project?, approvals }`, the
  whole setting or `null`). It is critical: it always waits for the
  person's own Allow. A project's agent asks for its own project only;
  the install's policy is Den's own agent's or a person's.
- **A write's own kind (0.4.65).** Some writes carry a kind of their own,
  used when no setting names them:

  | Kind of write  | Own kind | What it is                                                                                          |
  | -------------- | -------- | --------------------------------------------------------------------------------------------------- |
  | `agent_import` | ask      | bring in a conversation as an agent; only `writes.agent_import` lowers it                           |
  | `pr_close`     | auto     | close a stale or superseded PR after a Hub note; a stricter `policy` or a watched repo makes it ask |

  `pr_close` is a held write (`{ repo, pr, comment, project? }`): Den
  runs `gh pr close <pr> --repo <owner/name> --comment <comment>` as the
  person running Den. Nothing is merged and no branch is deleted. It is
  watched by either name, `repo:<owner/name>` or the repo's own name
  (`repo:api`), and a repo pinned to the rail counts too.

- **Agents report issues (issue 565).** The held write `report` (the MCP
  tool `report`, and `<cli> report` run by an agent) files a report the
  way the Report button does: the same destinations (Den's own repo and
  the distribution's `feedback.repo`), each with the same visibility
  label, the same scrub, the Den version, the page and an optional PNG
  screenshot. To a public destination, or one whose visibility is not
  known, it widens what an agent may do: always the person's own Allow,
  after they read what will be posted. To a private one it follows the
  policy like any routine write. The activity trail says who filed it
  and where it went (`report-file`).

- **An agent may still ask.** `ask: true` on any held write (with a
  `note` saying why) waits for the Allow whatever the policy says.
  `POST /api/approvals` takes `{ action, args, note?, ask? }`; `ask`
  without a note is refused with `ask_needs_note`.
- **What the agent sees.** A write the policy ran answers at once with
  `state: done` and its result, as an Allow would. The trail's
  `approval-decide` line says `auto-allow … (approvals policy: notify
(default))`.
- Only an agent's own ask (its token) follows the policy. An ask with no
  agent token is always held.

### up, doctor and mcp connect

- `down --json` and `web down --json` are the clean-up steps. Each is safe
  to re-run: `web down` answers `stopped: false` when the server wasn't
  running, and `ok` is true once nothing answers on its port. On a busy
  machine, where `lsof` or `ps` can't say which process holds the port
  (each lookup gets 5 s, then 20 s: the Settings `process_lookup.first_seconds`
  and `retry_seconds`; `DEN_LOOKUP_TIMEOUTS_MS` overrides both),
  `web down` and `web restart` exit 1 saying they couldn't tell, and
  their `--json` answers `ok: false` with `stopped: false` (and `running:
null` when the server doesn't answer either). Run them again.

- `up --json` runs `up` as usual, then reports each service it touched:
  `result` is `started`, `already-running`, `failed` or `skipped`, and
  `health` is the service's health after it started (a service with a
  health check is waited on, up to 30 seconds). A healthy service is
  `already-running` on a re-run.
- `doctor --json` lists the onboarding checks first: `node` (22.13 or
  later), `git`, `docker` (only when a registered repo has a compose file or
  block, or a docker command), `web` (the web server answers at `url`) and
  `mcp` (`<cli> mcp --call workspaces` gets an answer through it). Then one
  `strategy:<kind>` check per row of the [human doctor](#doctor). `ok` is
  false, and the exit code 1, when any check is `fail`.
- `mcp connect --runtime <runtime>` names the agent by its runtime: `claude`
  (the `claude-code` client), `codex`, `gemini` or `grok`. Grok CLI keeps its
  MCP servers in `~/.grok/config.toml` (or `.grok/config.toml` with
  `--project`), one `[mcp_servers.<name>]` table each
  ([xAI's docs](https://docs.x.ai/build/features/mcp-servers)); Den writes
  only its own table. A config file that already has the entry is left as
  it is (`changed: false`).

## Layout

| Path                      | What                                                                                             |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| `den.yml`                 | The product profile ([below](#denyml-the-product-profile))                                       |
| `package.json`            | Pins an exact `@monster-orange/den` version                                                      |
| `bin/<cli>`               | The shim people run ([below](#the-bin-shim))                                                     |
| `Makefile`                | Includes Den's targets ([below](#make-denmk))                                                    |
| `config/<name>.yml`       | Org config: brand, `github_org`, `secrets`, `edge`, …                                            |
| `config/environments/`    | One `<env>.json` per environment (base URLs, auth, timeouts)                                     |
| `config/local/`           | Per-engineer overrides (`user.yml`); gitignored                                                  |
| `manifests/`              | Manifests for repos that do not carry their own, and overrides ([below](#overriding-a-manifest)) |
| `tests/pillars/<pillar>/` | Your own suites, e.g. `tests/pillars/perf/<module>/test.js`                                      |
| `reports/`, `results/`    | Test output; gitignored                                                                          |

## The default Hub

A distribution with its own Hub names it in `config/<name>.yml`:

```yaml
hub:
  default_url: https://hub.example.com
```

Den fills that address in wherever it connects to a Hub: Settings › Hub, `<cli> hub connect` and the
`hub_connect` tool. Unset, Den fills in its built-in address. `config/local/user.yml` can
override it. It only fills the address in: nothing connects until a person presses Connect.

## A repo's login agent (issue 3077)

A service that has to come back after a restart of the Mac may need a
LaunchAgent. The repo names it in its manifest (the override layer may
change it, as any entry):

```yaml
login_agent:
  label: com.example.web
  script: scripts/web-agent
  plist: launchd/com.example.web.plist
```

An agent asks with `host_login_agent_install` or
`host_login_agent_uninstall` (project and repo, nothing else). It is
always the person's own Allow: no approval policy and no setting lets it
run by itself. The card shows the repo, the command, the label, the plist,
the checkout folder and the commit, and says when the commit is not on the
remote's main branch. For an install it also shows what the plist starts,
each variable with its value (secrets masked), where its output goes and
when it runs. A plist with a key or a type the card can't show is refused.
On Allow Den runs `<script> --install` (or
`--uninstall`) in the repo, with only `HOME`,
`USER`, `LOGNAME`, `PATH`, `SHELL`, `TMPDIR`, `LANG` and `LC_ALL` in its
environment, and answers the agent with the exit code and the last 30
lines, secrets masked. It refuses, with a code that says why, unless the
script and the plist are committed with no local changes, the plist
carries the named label, and the entry, both files, the commit and
the checkout are still what the card showed.

The script runs from the checkout. Only the script and the plist are
checked, so keep it from reading other files of the repo.

## Overriding a manifest

A repo's manifest comes from one base: the repo's own file (`.acme.yml`, or
its `.json` twin) or, when the repo has none, the one the distribution holds
at `manifests/<repo>.acme.yml`. On top of that base, an optional
`manifests/<repo>.override.yml` changes what this distribution needs to
differ, without a commit to the repo. The override file is named with
`.override` plus the manifest's extension, and `<repo>` is matched exactly as
for a held manifest: the checkout's `origin` repo name, then the managed-clone
name, then the folder name.

```yaml
# manifests/shop.override.yml, merged onto shop's own .acme.yml
services:
  web:
    commands:
      local:
        up: make up-fast # replaces up; the base's other commands stay
    depends_on: [] # lists replace whole: web no longer waits on api
    urls: null # null deletes the key
```

Merge rules:

- Maps merge by key, recursively.
- Lists and scalars replace the base value whole.
- An explicit `null` deletes the key from the result.

An override only changes or deletes what the base has. A service or key the
base lacks is an error, even inside a map whose keys are free-form (a new
command, a new environment): put new entries in the base. An override with no
base is an error, never a manifest on its own.

`<cli> validate <repo-dir>` checks each layer against the schema on its own,
naming the file each error is in, then checks the merged result:

```
  ✓  /src/shop/.acme.yml  (repo, v1, no issues)
  ✗  /dist/manifests/shop.override.yml  (override, v1, 1 error)
  ERROR   services.api.commands.local.down  unknown key "down": not in the base manifest
```

Run with no argument in the distribution root, `<cli> validate` checks every
manifest the distribution uses, and never clones:

- each repo of every project, once per checkout path, with the
  projects that use it and where its base comes from (`own`, `held`,
  `+ override`);
- a repo with no checkout on disk falls back to its held manifest, marked
  `held only, no checkout`. With no held manifest either it is a warning, not
  a failure;
- each held manifest in `manifests/` that no project uses.

It prints one line per repo, details only for a layer with errors or
warnings, and exits 1 if any fails. `<cli> validate --held` checks only
`manifests/`, as if nothing were checked out, so the result does not depend on
the machine (use it in a CI or upgrade gate). An override whose base is the
repo's own manifest is noted there, not checked.

The web UI's Services cards show the layers each manifest was built from
(`manifest: repo + override`), and `/api/services` returns them per service as
`manifestLayers`, e.g. `["held", "override"]`. `DEN_MANIFESTS_DIR` points the
held and override lookup at another directory (tests use it).

Once a repo carries its own manifest, a held `manifests/<repo>.acme.yml` is
never read. `validate` says so, as a warning (not an error), naming the held
file: delete it, or keep only what this distribution changes as
`manifests/<repo>.override.yml`.

## Naming a service

`up`, `down`, `restart` and `logs` take a repo name (`shop`) or a
`repo/service` address (`shop/api`). A service's manifest key (`api`) or a
compose stack's name (`compose.name`, else the manifest's `name`) works too,
when it names exactly one service in the project: a stack stands for its
repo, so `<cli> restart search` restarts the repo whose stack is `search`.
Repo names and listed addresses always win over an alias, so a catalog repo
is never mistaken for another repo's service. An alias that names more than
one service is an error that lists them (`"worker" is ambiguous in project
"default": one/worker, two/worker`); name one of them.

## Opening a service

A service with a URL gets **Visit ↗**, which opens it in a new tab. It
shows on Projects (beside Start, Stop, Restart and Logs, and as a link
on the service's name), on Services and on Graph cards. Den picks the
URL in this order: the service's `urls.<env>`; for `local`, its edge
route when the edge serves one; else the origin of its HTTP health
check. A service with none of these has no Visit.

The ☆ star on Projects rows, Services and Graph cards marks a
favourite. It is one list, saved in `shell.pins`, so a star set on one
page shows on all of them.

### The service panel

A pinned service in the rail has **↗** at the end of its row, always
shown: it opens the service's URL in a new tab ("Visit <service> (opens a
new tab)", the URL as its tooltip). It is greyed out, saying "Not
running", while the service is down, and absent when the service has no
URL.

A click on the service's name (or Enter on its row, or its dot when the
rail is collapsed) opens its **panel** beside the row, without leaving
the page. ⌘-click, Ctrl-click or a middle click still opens Services in a
new tab. Esc or a click outside closes it, and focus goes back to the
row. Under 640 px wide it is a sheet at the bottom of the screen. The
Services card's name and the Graph card's **⋯** open the same panel.

Top to bottom, it has:

- the name, project, health dot, state ("up 2h", "down: HTTP 502",
  "starting…") and URL;
- **Visit ↗**, then **Start** or **Stop**, **Restart** and **Logs**. These
  call what the Services page calls (`/api/service/exec` with `up`,
  `down` or `restart`, and `/api/service/logs`), each in a tab of the runs
  dock. Logs opens the dock on that service;
- **Last test run** (the server's run history, `GET /api/runs/last`) and
  **Run tests**, which runs the repo's suites (`/api/run?pillar=suites`);
- **Agents**: the agents working in the repo, each with **Open**, and
  **+ Start agent here**, which opens the Start dialog with the project
  and the repo's folder filled in;
- **Open in Services**, **Open in Graph** and **Unpin** (or **Pin**).

It stays current while it is open, from the same feeds the pages use. Delete
on a pinned row still unpins it.

## Health checks

A service declares its health per environment under `health`, in one of
three types:

```yaml
services:
  api:
    health:
      local: { url: http://shop-api/healthz } # http (the default type)
  db:
    health:
      local: { type: shell, cmd: pg_isready -h localhost } # exit 0 is up
  cache:
    health:
      local: { type: container, project: shop-main, service: cache }
```

`label` (optional, any type) is shown in the UI instead of the URL or the
command. A compose repo with no declared check gets Den's own stack check
(`<cli> stack health`), answered in-process.

**`type: container`** asks whether a container is up, from the one
`docker ps` listing a health cycle already makes for the compose checks: it
adds no docker call however many container checks there are, in the web
health row and in `<cli> status`. It matches a compose container by its
`com.docker.compose.project` and `com.docker.compose.service` labels
(`project` + `service`), or any container by name (`container_name`, for one
compose does not run). One or the other, never both:

| What the listing shows                    | Verdict                                                 |
| ----------------------------------------- | ------------------------------------------------------- |
| running, healthcheck `healthy`            | up                                                      |
| running, healthcheck `unhealthy`          | down                                                    |
| running, healthcheck `starting`           | pending                                                 |
| running, no healthcheck                   | up                                                      |
| not running (exited, created, restarting) | down                                                    |
| no matching container                     | down (`<project>/<service>: no container`)              |
| `docker ps` fails (daemon down)           | unknown (`ok: null`, the reason in `error`), never down |
| `docker ps` past its 5s budget            | pending (`ok: null`, `pending: true`)                   |
| more than one match                       | the best one: healthy, then running                     |

When docker gives no listing, a container check says what a compose check
says, through the same code: docker state unknown is not "not running", so
a failed `docker ps` is `ok: null` however many cycles it lasts, in the
health row and in `<cli> status`. Only a listing that runs past its budget
is `pending`, and like any check with no answer it is down when that
repeats on the next cycle. A container whose healthcheck is still starting
stays pending. In
`/api/health` the row's `check` reads `container <project>/<service>` (or
`container <name>`).

Before, a container check was a shell check that ran docker itself, one
process and one docker call per check per cycle:

```yaml
health:
  local:
    type: shell
    cmd: test -n "$(docker ps -q --filter label=com.docker.compose.project=shop-main --filter label=com.docker.compose.service=cache)"
```

After:

```yaml
health:
  local: { type: container, project: shop-main, service: cache }
```

which also reads the container's own healthcheck (the shell form only saw
that a container existed, running or not).

**Validation.** `<cli> validate` rejects a container check with neither
`project` + `service` nor `container_name`, with only one of `project` and
`service`, with both forms at once, or with a key of another type (`cmd`,
`url`), and says which.

### How often the checks run

An open page checks health every 5 seconds while it is in view, and every
60 seconds while its tab is hidden. Back in view, it checks at once. A
hidden page's poll says so, and the server keeps its last answer for the
slow interval: with no page in view, the checks run at most once a minute.
Both are Settings (Settings > Server), or in `user.yml`:

```yaml
health_poll:
  visible_seconds: 5 # 2 to 300
  hidden_seconds: 60 # 10 to 3600
```

### The Environments page

The Environments page lists every service's row at once, each cell pulsing
"checking" until its result arrives. The results stream in one at a time
(`GET /api/health/stream`, one event per check), so a slow host holds up
its own cell only. The server runs at most 12 checks at once, and no check
takes longer than 10 s. A check that runs out of time says "timed out after
10 s" in its row. Re-check and the page's other controls work while the
checks run.

The page has no org picker of its own. It follows the top bar's View (all
active projects, or one), asks for that project only, and says so:
"Shows project south, as the top bar's View. Change it there." The
Release page follows the same rule with the same note. A page shows its own
org picker only when it filters by org.

### Last test run

The Projects page's "Last test run" column shows each repo's latest test
run: its result (✓ or ✗), how long ago, and the pillar and environment on
hover. It reads the server's run history, so it shows runs started from any
browser or tab, and it survives a restart. The service's own state ("up 2h")
is shown apart from it, in the Health cell.

The history is `<state>/run-history.jsonl` (mode 0600): one line when a run
starts and one when it ends. Past 2000 lines it keeps the newest 1000.
`GET /api/runs/last` (read only) gives `{ repos: { <repo>: { id, pillar,
env, repos, startedAt, endedAt, exitCode, running } } }`. A run a restart
cut off has no end and is not shown.

### Verify settings

The org config's `verify:` block holds Verify's settings. Every one is
optional, and the defaults are permissive.

```yaml
# config/acme.yml
verify:
  # Environments whose answer on the Checks page comes from an outside
  # runner's results, not from runs Den starts. Den never plans a run on
  # one.
  environments: [bed]
  import:
    max_bytes: 5000000 # the largest verdict file Den reads
    max_clauses: 5000 # the most clauses in one file
    max_text: 2000 # a clause or note longer than this is cut
  schedule:
    allow_expiry: 30d # a schedule's standing Allow lasts this long
    expiry_warning: 3d # the bell warns this long before it ends
    shared_commands: false # a command (cmd) runs on its own on staging or production
    production:
      enabled: false # schedules run on production at all (the org's opt-in)
      min_interval: 15m # the shortest gap between two production runs
      hosts: [shop.example.com] # leave out for any host; never a metadata address
```

`environments` can also be a map, when an environment needs its own
settings. Each key is an environment. `imported: true` marks one whose
answer comes from an outside runner:

```yaml
verify:
  environments:
    bed: { imported: true }
    production:
      write_allow: ["POST /login"] # writes a read-only run may still send
```

A bad value is named in the error: the CLI exits 1, and the Checks API
answers 422.

### Gate results from an outside runner

An outside runner (a test bed that runs each build's live checks,
`gate/<issue>.mjs`) writes one verdict file per build tag. Den keeps that
file as one Verify run on an imported environment:

```sh
acme verify import verdict.json --env bed --project shop
acme verify remove v1.2.3-dev.4 --project shop
```

- The run's id is the tag. Each gate file becomes one check,
  `gate/<issue>`, holding its clauses in the runner's order. Importing the
  same tag again replaces it.
- A clause is passed, failed, error, "needs you" (not run, because it is a
  person's act: its note ends `skip: person`) or "couldn't run" (not run,
  because the bed lacks something: any other skip).
- The file is untrusted input. Den checks its shape and the limits above,
  drops evidence paths, and shows every text as plain text.
- An agent can't import or remove: the CLI refuses it.

The Checks page (`/verify`) shows the environment's newest import: the tag,
its commit, when it ran, and how many clauses passed, failed, need you or
couldn't run. Under that are the failed clauses first, then couldn't run,
then needs you, then one row for each check. A row opens its clauses
(`?why=bed`): the result, the clause, the runner's note and the time.
Before any import the environment says it hasn't been checked yet, and an
import where nothing ran is never a pass.

### Schedules: checks that run on their own

A module in a repo's `verify:` block can carry a `schedule:`. Den runs it at
those times, with no one there:

```yaml
# .acme.yml of shop
verify:
  modules:
    web/home-speed:
      kind: performance
      environments: [staging]
      schedule:
        { cron: "0 2 * * *", window: "01:00-05:00", name: Nightly speed }
```

- `cron` is five fields, in this Den's time zone. `window` is `HH:MM-HH:MM`,
  `night` (22:00 to 06:00) or `any`. A run that can't start before its
  window ends is skipped, and the skip is named. `env` picks the
  environment when the module has more than one.
- Modules with the same environment, cron, window and name are one
  schedule. Heavy runs go one at a time. After Den was down, a schedule
  catches up once, not once for every time it missed.
- A schedule on `local`, or one whose modules only read the code and run
  no command, runs without an Allow.
- On staging and production a scheduled command (`cmd`) runs only when
  `verify.schedule.shared_commands` is true. It's off by default. Even when
  it's on, Den runs only a command it can follow: one or more steps joined
  by `&&`, each a script in the repo (`./scripts/speed.sh --quick`), or an
  interpreter and a script (`bash scripts/speed.sh`), every file there. A
  runner such as `make` or `npm`, shell syntax, or a file Den can't find:
  the schedule can't be allowed, and its row says why.
- Such a command runs from the commit the Allow named, never the working
  tree. Den copies that commit's files (`git archive`) into its state
  folder and runs there, so a later edit can't reach the run. The files
  the command names must be committed when a person allows it. Untracked
  files (installed packages, a local `.env`) aren't in the copy.
- A schedule on staging or production runs only under a standing Allow. A
  person gives it once, on the Checks page's Schedules screen
  (`/verify?schedules=1`). It covers every run of that plan. It lapses when
  the plan changes (a module, its command or the scripts it names, what it
  writes, its health URLs, the environment's method rule, the times or the
  window). It ends after `verify.schedule.allow_expiry`. An agent
  can't give or use one: the routes refuse an agent's token. A person can take an
  Allow back with **Take back Allow** on its row. The schedule then waits
  for a new one.
- Production schedules are off until `verify.schedule.production.enabled`
  is true. Then a schedule may run there no more often than
  `min_interval`, and only to the hosts in `hosts` when that list is set.
  A link-local or cloud metadata address is always refused. A schedule
  outside these limits can't be allowed, and its row says why.
- On production a scheduled run is read-only. It sends only GET, HEAD and
  OPTIONS, plus the `write_allow` pairs for that environment. Any other
  request is blocked before it leaves, and the run's record names it.
  Only built-in smoke and built-in code scans run there: never a command.
- Each result goes to the bell, a failure as an alert. The bell warns once,
  `verify.schedule.expiry_warning` before an Allow ends.

Schedules come from the repo. The Schedules screen shows them and allows
them. To add, change or remove one, change the repo.

## Placement

Each service says where it runs, per environment: `local` (on this machine,
started by Den) or `remote` (deployed elsewhere). A remote service still
shows in the graph, the health row and the applications, marked ☁, but Den
never starts, stops, scans or execs it. The common case is a hybrid
application: its frontend runs here and calls the team's dev deployment of
its backend.

```yaml
# .acme.yml of shop-core
services:
  core:
    runs: { local: remote, dev: remote } # per env: local | remote
    target:
      env: dev # one of the org's environments
      account: AWS # a label for where it is deployed
      url: https://api.dev.acme.example/admin/manifest
      expect: 401 # the API answers 401 when it is up (behind a JWT authorizer)
```

When `runs` says nothing for the env being viewed:

- `local` if the service has commands there. Locally that also covers every
  service of a repo that runs here: a compose stack, or a repo where any
  service has `commands.local` (one repo-level `up` starts the others). A
  remote service inside such a repo says `runs: { local: remote }`;
- `remote` if it has an HTTP health URL there and nothing in its repo runs
  there;
- otherwise `none`: Den knows no runtime for it, and shows no placement.

`target` names where a remote service runs: `env`, an optional `account`
label, an optional `url`, and `expect`, a status code or a list of codes that
count as up when Den probes `url` (default: any 2xx). Codes are integers
100–599. A service with `runs.local: remote` must have a `target`.

**Health.** A remote service is checked by the health declared for its
`target.env` (`health.dev` above), the same check Den runs when you view that
env. Only when there is none does Den GET `target.url` and compare the status
with `expect`. The health row's label names the target, `dev · AWS`, followed
by the status or response time.

**Validation.** `<cli> validate` rejects an env name in `runs`, or a
`target.env`, that is not one of the org's `environments`, an unknown key in
`target`, and `expect` codes outside 100–599. Placement is the one thing an
[override](#overriding-a-manifest) may add to a service its base has, so a
distribution can place a repo's service remote without a commit to the repo:

```yaml
# manifests/shop-core.override.yml
services:
  core:
    runs: { local: remote }
    target: { env: dev, account: AWS, url: https://api.dev.acme.example/health }
```

**Where it shows.** `/api/services` and `/api/health` rows carry `runs`
(`local`, `remote` or `none`, for the env asked about) and `target`
(`{ env, account?, url? }`, or null unless remote). `/api/applications`
carries each service's placement in `placements` (keyed by address), and per
application `placement` (`local`, `remote`, `hybrid` or `none`) with a
`summary` such as `shop-frontend local · shop-core remote (dev)`.
`<cli> status` and `<cli> services` suffix remote services with
`☁ remote (dev)`; `<cli> apps` marks hybrid and remote applications and
repos; `<cli> graph` marks remote nodes (dashed in `--format dot`) and hybrid
ones (`⇄ hybrid`).

**Guards.**

- Service exec (`/api/service/exec`, `<cli> up|down|restart`, project-wide
  up and down, `<cli> up`'s plan) refuses every command on a remote service:
  `shop/core runs in dev (AWS); nothing to start here`. A `down` stops
  nothing and succeeds, so a project down is not failed by it.
- MCP: `runsLocally()` reads the served `runs`, so agents cannot start, stop
  or restart a remote service.
- Security: `auto_targets` never adds a remote service, even one with local
  commands. A declared target of a remote service is not scanned in `local`,
  only in other envs.
- **Production.** A remote service whose `target.env` counts as production is
  never scanned, in any env, and never acted on. Production is an attribute of
  an env in the org config, never a name check:

  ```yaml
  # config/acme.yml
  production_envs: [prod] # default: [prod, production]
  ```

## Secrets

A distribution needs no secrets store. Den has no store, vault, item,
field, key or account of its own that a distribution is assumed to share.
Where a distribution keeps its secrets, if anywhere, is its own config.

### Choosing a backend

The backend is a strategy, chosen with `secrets.provider` in the org config
(per engineer in `config/local/user.yml`, per shell with
`<PREFIX>_SECRETS_PROVIDER`):

| `secrets.provider` | What it is                                                                                                                                                                   |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none`             | No store. Nothing is resolved, no CLI is run; `den create` scaffolds this                                                                                                    |
| `env`              | Plain environment variables of the process running Den                                                                                                                       |
| `doppler`          | The `doppler` CLI (`secrets.doppler: { project, config }` for a default scope)                                                                                               |
| `1password`        | The `op` CLI (`secrets.onepassword.account` for the account, else your own `OP_ACCOUNT`; [a service-account token for a service](#1password-for-a-den-running-as-a-service)) |

```yaml
# config/acme.yml
secrets:
  provider: none # or env | doppler | 1password
```

When `secrets.provider` is not set at all, Den falls back to `doppler`,
but only at the moment something actually resolves a secret: a
distribution with no refs, no `secret_env` and no `required` never runs
`doppler` and never sees a warning. The first time an unset provider does
resolve a secret, Den prints, once, that the implicit default is deprecated.
Set the provider explicitly to silence it.

Each backend is registered as a strategy (`src/secrets/stores/strategies.ts`,
through the generic registry in `src/shared/strategies/registry.ts`) with a
`detect()`: a file check that never prompts. A backend whose CLI is not on
PATH reports "not available: The Doppler CLI (doppler) is not on PATH"
instead of failing a spawn.

### Refs: where Den's own features find their secrets

Two Den features can use a secret, and only when the distribution says
where it is, under `secrets.refs`:

| Ref                  | Feature                                                      |
| -------------------- | ------------------------------------------------------------ |
| `sudo`               | The saved admin password, for sudo (auto-load, "Save to …")  |
| `journeys_agent_key` | The journeys agent's API key, when `CURSOR_API_KEY` is unset |

```yaml
secrets:
  provider: 1password
  onepassword: { account: example.1password.com }
  refs:
    sudo: { vault: Private, item: Dev Keys, field: ACME_LOCAL_ADMIN_PWD }
    journeys_agent_key:
      { vault: Private, item: Dev Keys, field: CURSOR_API_KEY }
```

```yaml
secrets:
  provider: doppler # or env
  refs:
    sudo: { key: ACME_LOCAL_ADMIN_PWD }
    journeys_agent_key: { key: CURSOR_API_KEY }
```

`1password` needs an `item` and a `field` (`vault` is optional); `doppler`
and `env` need a `key` (or an env-shaped `field`). There are no defaults:
a ref that is not set is **not configured**, and its feature says so
("not configured: set secrets.provider and secrets.refs.sudo in
config/acme.yml") instead of running a CLI. Typing the password always
works; only the saved password needs `refs.sudo`.

**Saving writes `refs.sudo` for you** (LK-4, 0.4.5). When `secrets.provider`
is `1password` or `doppler`, its CLI is available, and no `refs.sudo` is
set, the admin password prompt (shown when a command is about to run sudo)
still offers "Save to 1Password". Saving creates the item
(1Password: a Password item "<Product> admin password", field `password`,
in your default vault; Doppler: the key `<PREFIX>_LOCAL_ADMIN_PWD`) and
then writes that ref to `config/local/user.yml`, because the password is
the person's, not the distribution's. From then on it survives restarts.
A failed save writes nothing, and its error never carries the password.
`env` keeps nothing past the process, so it offers no save. A `refs.sudo`
in the distribution's config always wins over the one in user.yml.

`/api/sudo-password/vault-status` reports `backend`, `label`,
`configured`, `canSave` (saving works with no YAML to edit),
`backendAvailable`, `reason` and `hasStored` (`opAvailable` is a
deprecated alias of `backendAvailable`, kept for one minor).

**Den's sudo is `/usr/bin/sudo`.** Den checks and caches the admin
password with `/usr/bin/sudo` only, never a `sudo` found earlier on `PATH`.
Only on a machine with no `/usr/bin/sudo` does it look on `PATH`.
`DEN_SYSTEM_SUDO=<absolute path>` names another system sudo.

The admin password is for sudo, and nothing else (LK-0). It is no sign-in
and no access check: starting, stopping and resuming agents, sessions and
terminals, and a service whose commands run no sudo, never ask for it.
Den asks only when a command it runs is about to run sudo without it:
every service command (up, down, restart, setup, sync) gets a `sudo` shim
first on its `PATH`. With a password held, the shim gives it to sudo. With
none, sudo that needs no password (NOPASSWD, a warm cache) runs as it
would, and anything else never prompts: the shim prints
`<cli>: needs-sudo: sudo <command>` and fails, and the run's event stream
carries `{ "type": "needs-sudo", "command": "sudo <command>", "step":
"<service>" }` (sudo's own "a password is required" counts too, without
the command). Only then does the page ask, saying "`sudo <command>` needs
your admin password", with the 🔑 chip in the top bar while it waits. It
asks the server first (another tab or device may have set it), then, when
a password is stored, loads it from the vault (a page view alone never
wakes the vault), and only then shows the password field, always on top,
even over a dialog. After the password, the action runs again.

Settings › Access › Admin password says whether it is saved ("Saved
in 1Password", "Saved for this session" or "Not saved"), with **Forget**:
`POST /api/sudo-password/forget` drops the password the server holds and,
when this server saved it to the vault or loaded it from there, clears the
vault's copy. `GET /api/sudo-password/status` answers `set`,
`passwordless`, `saved` (`vault`, `session` or null) and `vault` (`{
configured, label }`, read from the config alone).

A `1password` distribution with no refs gets one warning, in the web
server's startup log and in `<cli> validate`, with the YAML to add.

### Setup targets

`make <cli>-setup-secrets` runs the selected backend's setup: `doppler
login` and `doppler setup`, the 1Password developer-keys setup, or a note
for `env`. With `none`, or no provider set, it says there is nothing to set
up and exits 0.

Backend-only make targets come from `make/secrets-<provider>.mk` and exist
only when that backend is selected: with `secrets.provider: 1password`,
`make <cli>-setup-1password` (the developer-keys item at
`secrets.developer_keys: { vault, item }`, else the vault and item of
`refs.sudo`) and `make auth-configure env=<env>` (your own admin account
for staging and production). Any other distribution has neither.

`make up` and `make web` check the backend only when `secrets.required:
true`; otherwise the check passes silently, whatever the provider.

## Secrets in a target's env

`secret_env` puts secrets from the configured secrets provider
(`secrets.provider`: `doppler`, `1password` or `env`) into the env of what
Den starts, instead of wrapping `<provider> run -- <cli> restart <repo>` by
hand:

```yaml
# .acme.yml
compose:
  secret_env: # the docker compose process's env, at stack up / restart
    OPENAI_API_KEY: shop/dev_personal/OPENAI_API_KEY
services:
  worker:
    secret_env: # the env of this service's own up / restart command
      STRIPE_KEY: Engineering/Stripe Test/secret key
```

Each value is a fully qualified ref, `<vault>/<item>/<field>`:

| Provider    | `a/b/c` means                                                              |
| ----------- | -------------------------------------------------------------------------- |
| `doppler`   | `--project a --config b`, key `c` (`secrets.doppler` is not consulted)     |
| `1password` | vault `a`, item `b`, field `c`                                             |
| `env`       | the env var `c` of the process running Den (`secrets.keys` is not applied) |

A `compose.secret_env` key reaches a container only through the compose
file: `${OPENAI_API_KEY}` in it, or a pass-through `environment:
[OPENAI_API_KEY]`.

- **When.** `up` and `restart`, including `restart <repo>/<service>` of one
  compose service (`stack up`, `stack restart`, `stack restart --service`),
  from the CLI, the web UI and MCP. Every key is resolved before anything
  stops or starts.
- **Missing.** A key the provider cannot resolve (unset, empty, no access)
  fails that target, exit 1, naming the key, the ref and the provider. The
  rest of the set is not used: nothing starts with a partial set, and a
  restart leaves the old instance running.
- **Where values go.** Only into the spawned process's env (the docker
  compose process, or the service's command). Never into the generated
  compose override, logs, activity records, MCP output, dry runs or
  messages. A CLI-tabs (`cli_tabs`) start of a service with `secret_env`
  runs as a daemon, since a tab would put them in its shell history.
- **Dry run.** `-n`/`--dry-run` never asks the provider. It lists the key
  names it would inject: `shop: would inject secret_env compose:
OPENAI_API_KEY (names only; not resolved in a dry run)`.
- **Validation.** `<cli> validate` rejects a ref that is not exactly three
  non-empty parts and a key that is not an env var name
  (`[A-Za-z_][A-Za-z0-9_]*`). A `stacks:` entry in the org config takes
  `secret_env` too.

## 1Password for a Den running as a service

A Den started by launchd or systemd does not read your login shell, so
`op` has no `OP_SERVICE_ACCOUNT_TOKEN` and every 1Password ref fails.
`secrets.onepassword.token` says where this machine keeps the
service-account token. It is per machine: Den reads it from
`config/local/user.yml` only, and a value in the distribution's config is
ignored.

```yaml
# config/local/user.yml
secrets:
  onepassword:
    token: keychain:op-service-account # or file:~/.config/op/token | env:OP_SERVICE_ACCOUNT_TOKEN
```

| Value                | Where the token comes from                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `keychain:<service>` | macOS: `security find-generic-password -s <service> -w`, run with no shell. Refused on other systems                     |
| `file:<path>`        | A file whose mode is exactly 600 (a group or other bit refuses it). `~` expands; a trailing newline is dropped           |
| `env:<VAR>`          | The env var `<VAR>` of the process running Den. With no key set the default is `env:OP_SERVICE_ACCOUNT_TOKEN`, as before |

- **Checked at config load.** A value that is none of these shapes is
  refused, naming `secrets.onepassword.token`. The message never repeats
  the value.
- **Read each time.** The token is read when a ref is resolved, never
  cached or written anywhere, and passed only in the `op` child's env as
  `OP_SERVICE_ACCOUNT_TOKEN`. It is never in a log, an error, the activity
  records or an API response.
- **Why a ref failed.** A `secret_env` key that does not resolve says why,
  in plain words: no service-account token or session; no access to the
  vault; item or field not found; rate limited; or a short summary of
  what `op` said. When the token source itself fails (the keychain item is
  missing, the file's mode is wrong, the env var is unset) the message
  names the source, never the token.
- **doctor.** With `secrets.provider: 1password` and a source that yields
  no token, `doctor` adds a `1password` row: "this process has no
  service-account token. Set secrets.onepassword.token." It is a warning,
  not a failure (a signed-in `op` app needs no token). `doctor` only looks
  a keychain item up; it never reads the token.
- **Settings.** Settings › Secrets shows the source (`keychain: <service>`,
  `file: <path>`, `env: <VAR>` or "not set"), never the token.

## The edge and TLS

The edge is one Traefik per org that routes `<name>.<edge.domain>` (and
every `edge.aliases` domain) to local services. It exists only when the
org config has an `edge:` block, which needs `org` and `domain`; Den has
no default domain. How it gets certificates is a strategy, `edge.tls`:

```yaml
# config/acme.yml
edge:
  org: acme
  domain: acme.localhost
  tls: none # http only: no https entrypoint, no cert work, no mkcert
  # tls: { strategy: mkcert }                  # a local CA, minted per machine
  # tls: { strategy: mkcert, ca: ~/path/to/ca } # an existing mkcert CA
  # tls:                                       # your own certs
  #   strategy: files
  #   include: edge/dynamic                    # Traefik dynamic config holding them
  #   mounts: { edge/certs: /etc/traefik/dynamic/certs }
  #   ca: ~/path/to/ca                         # optional: the CA that signed them
```

| Strategy | What the edge does                                                                                                                                                                                   |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `none`   | Serves http on `edge.http_port` (80) only. Route URLs are `http://`. No cert, no CA, mkcert is never run.                                                                                            |
| `mkcert` | Issues its own wildcard cert for every domain, project and stack zone. Its CA is its own under the state dir (`~/.local/share/<org>/edge/ca`), or `ca`, an existing CA it never mints or uninstalls. |
| `files`  | Issues nothing: the `include` directory (copied beside the generated config) and `mounts` hold the certs. `ca` only tells health checks which CA to trust.                                           |

### Two Dens on one machine: `edge.managed: false`

One edge serves a machine, and the Den that runs it rewrites its route file
at every start. A second Den on the same machine leaves the edge to the
first one. It sets `managed: false`, and the first Den routes to it with
`edge.routes`:

```yaml
# The second Den's org config
edge:
  org: acme                         # the running edge's org
  domain: acme.localhost
  state_dir: ~/.local/share/acme/edge # the running edge's state folder
  managed: false

# The first Den's org config
edge:
  routes: { second: http://host.docker.internal:7780 }
```

With `managed: false`, the second Den never starts, stops or rewrites the
edge, and `<cli> edge up` refuses with that reason. It answers to its own
host names under the edge's domains, and it finds the edge's container by
`org` and `state_dir`. It never reads the other Den's edge proof, so every
request through the edge counts as from another machine and needs a
sign-in. Only the org config may set it.

It still runs its own stacks. `stack up`, `restart` and `down` write route
files into the shared edge's watched folder and join the edge to the stack's
network; the edge itself must already be running. Give the second Den the
same `edge.tls` as the first. Under `mkcert` it signs a certificate for its
own stack names with the first Den's local CA, so it must be able to read
that CA (`doctor` says when it can't).

A running stack holds its name on the machine: the other Den is refused until
`stack down`. The other Den is also refused a stack that would route a host its
files already route. Its own addresses inside a stack's zone, such as
`den.<name>.<domain>` for a stack `<name>`, don't block that stack. `stack release <name>` clears a claim of this Den, or one whose
Den folder is gone (`doctor` lists those). Nothing clears one by itself.

`tls: <id>` is short for `tls: { strategy: <id> }`. `config/local/user.yml`'s
`edge.tls` replaces the team's whole. An unknown strategy, or a key the
strategy does not take, is an error naming the built-ins (`none`, `mkcert`,
`files`). `secret` (cert and key from the secrets strategy) and `acme` are
later plugins.

- **mkcert is checked before it is used.** It is run from PATH, never
  bundled. With it missing, `validate`, `doctor`, `edge up` and `edge trust`
  say "mkcert is not installed" instead of failing a spawn.
- **`<cli> edge trust` and `untrust` exist under mkcert.** `edge trust` also
  works under `files` with a `ca` (it installs that existing CA). Elsewhere
  they exit 1: "edge trust needs edge.tls.strategy: mkcert (or files with a
  ca)". `untrust` is
  refused for a shared CA (`ca:`), whose trust other devices rely on.
- **`<cli> create`** scaffolds `tls: none`, with the other forms in a
  comment: one line opts into https.
- **Legacy keys** still work, mapped to a strategy, with no change to what
  the edge renders: `issue_cert: false` is `files`, `caroot: <ca>` is
  `mkcert` with `ca`, and an `edge:` block with neither is `mkcert` with
  its own CA, warned once per run ("edge.tls is not set; defaulting to
  mkcert with a local CA. Set edge.tls explicitly.") by `validate`,
  `doctor`, `edge up` and `stack up`. `edge.tls` beside a legacy key is an
  error. See the 0.3.0 Migrations in the changelog.
- **One edge per `edge.org` per machine.** The edge's container and Compose
  project are named after `edge.org` (`<org>-edge`), whatever its state dir
  (`DEN_EDGE_DIR`). Give a scratch or test root that points `DEN_EDGE_DIR`
  (and `DEN_HOME`) elsewhere an `edge.org` of its own: the name comes from
  the org, so nothing else keeps it apart. The edge container is labelled
  with the state dir that owns it (`den.edge.root`). Edge up, edge down and
  stack up (which brings the edge up first) refuse to touch an `<org>-edge`
  another state dir owns. They start nothing and exit non-zero: "edge
  acme-edge belongs to <its dir>; not replacing it". An unlabelled edge
  (from before 0.3.0-dev.40) is adopted only from the default state dir,
  never under an overriding `DEN_EDGE_DIR`. The only override is
  `edge up --take-over`. (0.3.0-dev.40.)
- **The edge vouches for Den's own route** (0.4.48). Edge up keeps a
  secret in the edge's state dir (`den-edge-proof`, 0600) and the edge
  sends it on every request to Den's web route. Den believes what the edge
  says about a client only with it: without it, a request on the edge
  hostname signs in, this machine's included. An edge set up before 0.4.48
  gets it at Den's next start (only Den's dynamic file is rewritten;
  Traefik reloads it, nothing restarts). `edge up --rotate-proof` makes a
  new one, and the old one stops working at once. Doctor's "Edge proof"
  line (`doctor --json`: check `edge_proof`) says whether the edge carries
  it; the secret itself is never printed or logged. A proof from an older
  version proves nothing, even when Den can't replace it (a read-only
  state dir): doctor says so. The middleware that adds it has a name made
  from the proof, so only Den's own route can use it: a Docker-label
  router can't, and `edge.include` files and `edge.mounts` into the
  dynamic folder that would are refused.
- **Den's dynamic file is read first.** Traefik reads the dynamic folder
  in name order and keeps the first definition of a name, so Den writes
  its routes to `dynamic/000-den.yml` (an older `dynamic/edge.yml` is
  moved there at the next start or edge up). Edge up refuses an
  `edge.include` file that would sort before it, or that defines a
  router, service, middleware or servers transport named like one Den
  renders (`route-<name>`, `to-https`, `den-upstream`, anything starting
  `den-`), naming the file and the key.
- **An edge with Traefik's API on is recreated at Den's start.** If the
  running edge's command turns the API on (one started before Den
  refused it in `edge.args`), Den stops it before it writes any proof,
  then recreates it without the API and with a new proof. If the stop or
  the recreate fails, Den believes nothing through the edge (everyone
  signs in) until `edge up` succeeds, and doctor's "Edge proof" line says
  why.
- **Den knows its edge by its container.** It believes the edge
  hostname only from loopback or the edge container's own addresses: the
  running container named `<org>-edge` that also has this state dir's
  `den.edge.root` label and the `den.edge.org` label. It reads them again
  every `edge.address_recheck_seconds` (default 60, 1 to 300), on a
  request from any other address, and after edge up; with nothing read
  for twice that, loopback only.
- **A recreated edge keeps its routes.** After edge up creates, recreates
  or starts the edge, it rejoins the routed networks of every running stack
  whose routes file (`dynamic/stack-<project>.yml`) is in its state dir,
  one line per network. Stacks that are down, and Compose projects with no routes
  file there, are left alone. (0.3.0-dev.40.)

## Hub

Connect an install to your company's Hub and every agent Den launches
gets Hub's tools: it can search Hub and publish docs and mocks there.
Without it, nothing about agents changes.

[docs/hub.md](hub.md) is the step-by-step guide: connecting, what agents get, projects,
notifications and troubleshooting. This section is the technical detail.

### Connect to Hub (HUB-1.7)

Settings › Agents › Hub: type Hub's address (or keep the one the
distribution set in `hub.default_url`) and press **Connect**. Hub opens; sign
in, pick the company and approve this install. Hub sends you back to
Settings, connected. Nobody copies a token or edits config.

**Projects follow Connect** (0.4.45). Once connected, Den links each
unlinked project to its Hub project when the match is clear: one Hub
project by its repos, or, with none by repos, one by its name. When two
Hub projects share its repos, or its repos and its name point to
different ones, Den doesn't guess: the bell says "N projects need your
pick", and Settings › Agents › Link projects to Hub offers each choice,
none picked. Connect's result says how many it linked and how many need
a pick. A Hub that can't suggest (an older Hub, or one that doesn't
answer) links nothing, and Connect says so. Each link is in the audit
trail as a `hub-link` row.

Until it is connected, the form can name the two Hub editions below the
button (0.4.45), when the distribution says where they are in its `den.yml` (the file with
`product:`, at the distribution's root; `config/<product>.yml` is read when `den.yml` has no
`hub_editions`):

```yaml
hub_editions:
  teams_host: hub.example.com # "Den Hub for Teams: … at <host>", plain text
  enterprise_domain: example.com # "Den Hub for Enterprise: … on <domain>"
  talk_url: https://example.com/den#enterprise # "Talk to us ↗"
  teams_note: Closed beta, by invite. # optional: after the Teams line
  enterprise_note: Coming. # optional: after the Enterprise line
```

A note is the distribution's own words (who runs the Hub, whether it is open), one line of at most
200 characters with no email address; it has no default, so Den's own words never name an operator.

Unset, the lines don't show. Each line shows only with its value; a value that isn't a host name (or
an https URL, for `talk_url`) is left out. "Talk to us" shows only beside
a line. The lines go once the install is connected.

- Den makes a PKCE verifier (S256) and a single-use state and keeps both
  in memory for 10 minutes. Hub's answer comes back to
  `<this Den>/hub/callback`, which trades the one-time code for the
  install's token server to server (`POST <hub>/connect/token`). A
  replayed or old state changes nothing.
- `/hub/callback` needs no sign-in: Hub's redirect may arrive without
  the session cookie. The state this server issued to a signed-in
  Connect, and the verifier only it holds, are what protect it. It then
  moves on to Settings.
- Hub can only send the person back to https or to this machine, so
  open Den over https (its edge address), on localhost, or on a
  `<name>.localhost` address (an edge on this machine over http; RFC 6761
  keeps it on this machine) to Connect.
- When this Den has an edge address, Connect sends it as `den_url`:
  its https one, else an `http://<name>.localhost` one. Hub links back to Den with it when the browser came over
  loopback. A Reconnect sends it again.
- This install's label on Hub is `<cli> on <machine>`.
- The token is the install's (SEC-0), kept in the install's own secrets
  store when it keeps secrets: a 1Password item `<Product> Hub token`
  (field `token`), or a Doppler key `<PREFIX>_HUB_TOKEN`. Otherwise Den
  keeps it in `<state dir>/hub/token` (mode 0600, folder 0700). It goes
  to the store on stdin or into the file, never in a command line, and
  never to a page, a log or an API answer. If it can't be kept, Den
  revokes it on Hub at once.
- Connect writes `hub.url` (Hub's own address), `hub.token` (the store
  ref, or `file:<path>`) and `hub.mcp_url` (Hub's MCP address, as given)
  to `config/local/user.yml`.
- **Disconnect** asks first: "This revokes this Den's Hub key on Hub.
  Agents lose Hub until you Connect again." Then it revokes the token on Hub (`POST <hub>/connect/revoke`),
  then removes it here and clears `hub.token` and `hub.mcp_url`;
  `hub.url` stays, so Connect is one click. If Hub can't be reached,
  nothing is removed; **Remove it here anyway** removes it, and says the
  token still works on Hub until an admin revokes the install.
- **Hub rotates tokens, and Den keeps up.** When Den keeps the token
  itself (Connect's file, or the item Connect made in the install's
  store), it asks Hub for a new one: `GET <hub>/connect/whoami?rotate=true`.
  When Hub answers a `rotated_token`, Den writes it in place of the old
  one and checks it with a second whoami, the new token's first use. If
  the write fails, or Hub refuses the new token, the old one stays (Hub
  keeps it good until the new one is used). Each step is an audit row
  (`hub-token`), never with a token in it. Den does this when Settings or
  the rail looks at Hub, so about once a minute while a page shows.
  Doctor and the CLI only report. A token a distribution points at (its
  own secret ref, file, keychain entry or env var) is never written. If
  Hub says it is a `legacy` token, Settings and doctor say so and offer
  **Reconnect**, which moves it to a new one.
- A token Hub no longer accepts (revoked, or replaced by a newer
  connect) shows **Reconnect**. A role that may no longer connect Den
  installs says to ask a Hub admin; Den never retries it.
- Once connected, the rail has a **Hub ↗** link above Settings. It opens
  the company's page on Hub in a new tab, with the company in its tooltip
  and a count of the threads waiting on you (Hub's `unread`). A token Hub
  rejects, or a role it forbids, greys it, and it goes to Settings › Hub
  instead. Den looks at Hub for it once a minute while a page shows.

### Config

A distribution can preset Hub's address, or set everything by hand:

```yaml
# config/local/user.yml (or the org config; user.yml wins)
hub:
  url: https://hub.example.com
  token: { vault: Private, item: Acme Hub, field: token }
  # or the name of a secrets.refs entry: token: hub_install
  # or a source: token: "file:/path/to/token" (also keychain:, env:)
  mcp_url: https://hub.example.com/mcp # default: <url>/mcp
  allow_tools: true # the default: agents use Hub's tools without asking
  inbox_on_stop: nudge # the default; off: agents are never asked
```

- `hub.url` must be https. Plain http works only to this machine
  (`localhost`, `127.0.0.1`, `*.localhost`).
- `hub.token` is this install's Hub token (one per install), as a ref in
  this install's own secrets store (`secrets.provider`) or a source. Den
  never assumes a vault, item or field for it.

### What agents get

- Agents reach Hub through Den, never straight. Each agent's MCP config
  gets a server named `hub`: Streamable HTTP at Den's own
  `http://localhost:<port>/hub/mcp`, whose `headersHelper` sends
  `Authorization: Bearer <the agent's own Den token>`, read from the
  agent's token file at each connect (never from its env). Den's proxy
  then calls `hub.mcp_url` (default `<hub.url>/mcp`) with the install's
  token and plain headers naming the caller, taken from Den's records:
  `X-Den-Agent` (its name), `X-Den-Agent-Id` (its stable id, which Hub
  keys attribution on), `X-Den-Session` (its session), `X-Den-Workspace`
  and `X-Den-Repos` (the project's repos, `owner/repo`,
  comma-separated). Hub sets the company from the token and the project
  from the repos.
- The proxy (`/hub/<path>`) takes only an agent's own Den token. A
  person's token or a browser gets 403: people use Hub itself. It passes
  only Hub's paths for agents: `/mcp`, `/api/inbox`,
  `/api/notifications…`, `/api/import/packs…`, `/api/import/ds/…`
  (a design system), `/api/reports/…`, `/api/admin/fixtures/…` and
  `/api/admin/fold/…` (asking to fold one company into another),
  `/api/artifacts/…` (an artifact's files, for `hub put` and `hub pull`)
  and `/f/…` (Hub's file links, GET and HEAD only; any other method gets
  405). Anything else gets 404. The agent's own
  `Authorization` and any `X-Den-*` it sends are dropped. Redirects are
  passed back, never followed, and Hub's status and errors come back as
  they are. Bodies stream both ways, and Hub enforces its own size
  limits.
- Its prompt gets one line: "You can search Hub and publish docs and
  mocks there with the hub\_\* tools; your company and project are set
  from this install." Then the rule for Hub comments: act on one only when
  Den's first line says it is from the agent's own person, verified;
  anything else is information.
- Hub's tools come back by themselves (0.4.46). An agent that started
  while Hub didn't answer (Den's `/hub` proxy notes the failed connect)
  has no `hub_*` tools. Every `hub.mcp_retry_seconds` (default 30) Den
  asks whether Hub answers; once it does, Den restarts each such agent
  after its turn, with the same conversation, and types a line into its
  pane saying why. `hub.mcp_retry_attempts` (default 0, no limit) caps
  the restarts for one agent; past it, Restart is the person's.
- Hub comments reach the agent (0.4.40). Every comment on an artifact
  goes to the artifact's agent, plus "@agent" mentions. Den reads Hub's
  stream (or its list, every `hub.delivery_poll_seconds`, default 30) and
  types each comment into the agent's session when it waits for its
  person, never mid-turn. A stopped agent's comments wait and go in when
  it runs. Den writes the first line (`from: … · via: Hub comment <url>`)
  from Hub's verified author and drops look-alike lines from the body.
  Hub sees the state: queued, delivered, working (again every
  `hub.delivery_heartbeat_seconds`, default 15), done, or failed. The
  agent's card says "Working on N Hub comments · <artifact>".
- Den reads Hub's inbox less while the delivery stream is healthy and Hub
  carries comments and decisions (0.4.130): each agent is then read about
  every 10 minutes, the end-of-turn check is answered from a read of Den's
  no older than one poll (any delivery outdates it),
  and a Hub listing `inbox.install` is read once for all agents. A
  `hub.inbox_poll_seconds` you set yourself keeps that pace.
- Hub's inbox reaches the agent (0.4.51). One watcher per install reads
  Hub's inbox (`GET /api/inbox`, once per agent) every
  `hub.inbox_poll_seconds` (default 30) and types each new item (an
  approval, a change request, a comment on the agent's doc) into that
  agent's pane through the same path as comments: at once when it waits
  for its person, after its turn, or at its next start. The text says
  who, what, on which doc, the note, and the Hub link. Each item is kept
  as seen in Den's state, so a restart never repeats one; items older
  than the watcher's first run, and comments Hub already delivered, are
  passed over. Hub has no ack for inbox items, so none is sent. While
  Hub doesn't answer the wait doubles, up to
  `hub.inbox_backoff_max_seconds` (default 600), plus up to a quarter
  more by chance. The whole install reads at most
  `hub.inbox_reads_per_second` (default 2), and each agent at most once
  per poll, counted from when its last read ended. An agent's Stop hook
  reuses Hub's answer for 30 s. `hub.inbox_watch: false` turns it off.
- Hub's tool changes reach a resumed agent (0.4.52, issue 193). An agent
  resumed on the same conversation keeps the tool list its client read
  when that conversation began, so it doesn't know a parameter Hub added
  since. Den reads Hub's `tools/list` (with the install's token) at
  start, when an agent starts or resumes, and every
  `hub.tools_check_seconds` (default 300, at least 5); one read serves
  every agent. It keeps, per agent, the conversation and the shape of the
  list it began on (`<state>/hub/tools-seen.json`, mode 0600). When Hub's
  list differs, the agent gets one note when it next waits for its
  person, never mid-turn: "Hub's tools changed since this conversation
  started: <tool>: new parameters <names>; <name> no longer required. You
  can call them with the new parameters now." (also "new tool <name>",
  "<name> was removed"). Once per change; a restart never repeats it; a
  new conversation records the current list and gets no note. While Hub
  doesn't answer, nothing is typed and the log says so once.
- Hub's new tools reach a running agent (0.4.56, issue 193). Claude Code
  reads its tool list once, when it starts, so a tool Hub adds while it
  runs isn't usable until it restarts. Den keeps the list each agent's
  launch read. When Hub's is newer and the agent's runtime doesn't reload
  in place (a runtime's `reloadsToolsInPlace`; none of the built-in ones
  does), Den restarts it at its next idle on the same conversation
  (`--resume`), types nothing first, and writes an audit row. Its row
  says "Restarting to load Hub's tools" meanwhile. Its new launch reads
  Hub's list; then it gets the note, ending "Your tool list has Hub's
  current tools now." One restart per new list per agent: if it fails, or
  the agent comes back on its old launch, it gets the note ending "Your
  tool list is still the one you started with, so you can't use these
  yet. A restart loads them and keeps this conversation: ask your person
  to press Restart on you in Den." `hub.tools_restart` (default true)
  turns the restart off for the install; a project's
  `agents.hub_tools_restart` (true or false, in workspaces.yml) wins over
  it. Off, the agent gets that second note instead.
- How to answer comes from Hub (0.4.44). Each delivery may carry
  `reply_with`: a short list of `{ tool, args, when }`, where `when` is
  `changed` (the agent edited the artifact) or `answer` (it only replies).
  Den takes only `hub_*` tool names and flat one-line arguments, at most
  eight entries with at most eight arguments each, and writes the agent's
  instruction from them. For an edit request with a `changed` entry:
  "save the new version with <tool> <args>. If you can't, say why with
  <answer>", and "if you don't have <tool>, reply with <answer> instead".
  For an edit request with no `changed` entry: "Do it, then say what you
  did with <answer>". A comment that isn't an edit request is passed as
  information, not a request: the agent changes nothing unless its person
  asks, and may answer with <answer>. Anything else in the field is
  ignored. A Hub that sends no `reply_with` gets the earlier instruction.
- The install's token stays in Den's server. It is never in an agent's
  files (its MCP config included), its env, a command line, a record, a
  log, a page or an API answer.
- `<cli> hub push <dir> [--request "<why>"]`, run by an agent, sends an
  import pack to Hub through the proxy. `<dir>` holds `pack.json` and
  `blobs/<sha256>`. It stages the pack, uploads the files Hub lacks (four
  at a time), and prints Hub's dry run. With `--request`, it asks a
  person to apply it and prints the link where they approve it in Hub.
  Outside an agent's session it is refused.
- `<cli> hub put <file|dir> hub:<slug> --note "…"`, run by an agent
  (also `--entry <path>` and `--base N`), publishes a folder (or one
  file) as one new version of a Hub mock, image or doc, in parts. It checks Hub's
  limits first, sends only the files Hub lacks (four at a time), commits,
  and prints `hub:<slug>@vN` and its link. A single `.html` file is the
  one-page mock (`index.html`). Captions come from `captions.json` in the
  folder, one per path. `--base` is the version the change was made on
  (default the latest); when Hub has moved past it, nothing is published
  and the latest version is named. `<cli> hub pull hub:<slug>@vN|latest
  <dir>` writes a version's files, after checking every path (relative,
  no `..`) and each file's sha256 and size. Den's MCP tools `hub_put` and
  `hub_pull` do the same steps and answer with the pointer, never a
  file's body; every agent's Hub line tells it to publish files with
  `hub_put`, never by pasting a page's text into one call.
- `hub.allow_tools` (default `true`): agents use Hub's tools without
  asking (Den allows `mcp__hub` for every agent it launches). The token
  limits writes to this install's company, and Hub keeps every version.
  Set it to `false` and Hub's tools ask before they run, like any tool.
  An explicit deny in the install's own Claude Code permissions still
  wins. Settings › Agents › Hub has the checkbox (it saves to
  `config/local/user.yml`).
- `hub.inbox_on_stop` (default `nudge`): when a den-claude agent is
  about to stop, its Stop hook asks Hub through Den
  (`GET <den>/hub/api/inbox`, two seconds at most) how many comments wait
  on it. When that number went
  up since it was last told, the agent is asked once to carry on: "2 Hub
  comments wait on you: call hub_inbox, answer them (hub_comment) or say
  why not, then finish." Answered threads drop out of the count, so a
  new reply asks again. The hook sends the agent's own Den token from its
  env; no token is in the hook's command line. The count it last told
  is kept in the agent's files (`hub-inbox.json`). A Hub that is down or
  slow lets the agent stop. Set it to `off` and agents are never asked.
  A persona without Den's hooks still gets this check. codex and gemini
  agents don't have it.
- A Hub that is down, or a token that can't be read, never stops an
  agent: it starts without Hub.
- A running agent keeps the MCP servers it started with. When Hub is
  connected after it started (or disconnected), its row and pane say
  "Hub tools arrive on restart" (or "Hub tools go on restart"), with
  Restart on the pane. Restart waits for its turn to end, then stops it
  and resumes the same conversation, now with Hub's tools (`agents
restart <id>`; `--now` stops it at once). After Connect or Disconnect,
  Settings › Agents › Hub offers "Restart N agents at their next idle".
  `agents doctor` lists those agents. A restart is a person's: an
  agent's token is refused.
- An agent can ask Den about itself with the MCP tool `whoami`: its id,
  project, and whether Hub is connected and its tools are loaded. When
  Hub is connected but its tools are missing, it tells the person to
  restart it from Den. There is no token step for the agent or the
  person.

### Status

Settings › Agents › Hub shows Hub's address, connected or not, the
company (a link to it on Hub), your role, who signed in and this
install's label (from `GET <hub>/connect/whoami`), or why it can't
connect. `GET /api/hub` answers the same (never the token). `<cli>
doctor` has a Hub row: ✓ when connected, ⚠ with the reason when not,
and where to Connect or Reconnect. A Hub that is down never fails
doctor.

## doctor

`<cli> doctor` lists every strategy kind in the registry (secrets, tls,
session-backend): the one this distribution selects, whether nothing chose
it (implicit), and whether it can work on this machine, with the reason.
It only checks PATH (and, for session-backend, whether the PTY module
loads): it never runs a backend CLI, prompts, or prints a secret. It exits
1 when a strategy that will be used cannot work (an implicit secrets
default is used only when a secret is asked for, so it never fails
doctor).

```
Acme doctor: strategies

  secrets          none                 ✓ available: no secrets backend configured
  tls              mkcert (implicit)    ✗ unavailable: mkcert is not installed
    ⚠ edge.tls is not set; defaulting to mkcert with a local CA. Set edge.tls explicitly.
  session-backend  den-pty (implicit)   ✓ available: PTY module loaded
```

`session-backend` is never a doctor failure: nothing needs a session until
one is started (see Sessions).

doctor's **Address** row is this install's address (`web.url`, see
[This install's address](#this-installs-address-d80)): ok when set, a
warning when it was taken from the edge route and not yet confirmed, and a
failure, with `web url <address>` as the fix, when it is not set.

`<cli> doctor --json` adds the onboarding checks (Node, git, Docker, the web
server, Den's MCP) and answers with one JSON object: see
[Set up by your agent](#up-doctor-and-mcp-connect).

doctor also reads the end of the local `.dev-metrics/events.jsonl` (at
most 8 MB of it, however big the file) and warns when one command, run
from one place, ran more than 600 times in an hour. That is almost always
an agent polling. It is a warning, never a failure, and nothing is sent
(see [Dev metrics](#dev-metrics-local-unless-you-opt-in)):

```
Acme doctor: dev-metrics (local, never sent)

  ⚠ looks like a polling loop: status in services/api, 1200 calls in an hour (2026-11-04T09:00:00Z–2026-11-04T09:59:57Z)
```

## den.yml: the product profile

Every runtime name derives from `product.name`. Set only what you want to
differ.

```yaml
product:
  name: acme
  # cli: acme
  # env_prefix: ACME
  # config: config/acme.yml
  # manifest: .acme.yml
  # state_dir: ~/.acme
  # services_dir: .acme-services
  # workspaces_dir: acme-workspaces
```

| Field            | Default              | What it names                                                                                                        |
| ---------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `name`           | `den`                | The product; `[a-z][a-z0-9-]*`. Everything below derives from it                                                     |
| `cli`            | `<name>`             | The command shown in help, hints and the web UI                                                                      |
| `env_prefix`     | `<NAME>` (`-` → `_`) | Env vars: `<PREFIX>_ROOT`, `<PREFIX>_HOME`, `<PREFIX>_INVOKE_CWD`                                                    |
| `config`         | `config/<name>.yml`  | The org config, relative to the distribution root                                                                    |
| `manifest`       | `.<name>.yml`        | The manifest file a repo carries; the `.json` twin is also read                                                      |
| `state_dir`      | `~/.<name>`          | Per-user state: web server, daemons, logs, history (a relative path is relative to den.yml's directory, not the cwd) |
| `services_dir`   | `.<name>-services`   | Managed clones, relative to the distribution root                                                                    |
| `workspaces_dir` | `<name>-workspaces`  | Project checkouts, relative to the distribution root                                                                 |

Env vars, with `ACME` as the prefix:

| Variable          | What                                                               |
| ----------------- | ------------------------------------------------------------------ |
| `ACME_ROOT`       | The distribution root, if Den cannot find it from the entry script |
| `ACME_HOME`       | Overrides `state_dir` (two instances on one machine stay apart)    |
| `DEN_ROOT`        | The same as `<PREFIX>_ROOT`; the shim sets it                      |
| `DEN_ENGINE_ROOT` | Den's package directory; `bin/den` sets it                         |
| `DEN_PROFILE`     | Read another profile file instead of `<root>/den.yml` (tests)      |

## Brand

What people see: the CLI banner and help header, web page titles and the
edge's web route. Read from `brand:` in the org config; every field is
optional.

```yaml
brand:
  name: Acme # default: the product name, first letter upper-cased
  tagline: Acme local dev and E2E harness # default: "Local dev and E2E harness"
  banner: # optional ASCII-art lines; default: the name spelled out
    - "  ┌───────────┐"
    - "  │  A C M E  │"
    - "  └───────────┘"
```

| Field     | Used for                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`    | The name people see: page titles and copy ("Sign in to Acme Den"), `--version`, doctor, the server agent's name, the banner fallback, the web route on the edge (`acme`) |
| `tagline` | The line under the banner                                                                                                                                                |
| `banner`  | The CLI and web server startup banner                                                                                                                                    |

Runtime names (env vars, files, directories) always come from `den.yml`,
never from the brand.

`brand.name` is used in pages and messages only when it is letters, digits,
spaces, `.`, `_` and `-` (up to 40, starting with a letter or digit), so
it can't break a page. Anything else (a quote, `&`, `<`) falls back to the
product name with its first letter upper-cased ("Acme-den"); the page
`<title>` still shows it.

## Plugins

A plugin adds to Den without changing it: a theme, a page in the web UI, and
later other kinds. Its manifest is a `den-plugin.json` that follows the
[`den.plugin/v1` schema](../schemas/den.plugin.v1.json); a theme can also be a
bare `den-theme.json`, which Den reads as a plugin that provides one theme
and asks for nothing.

```jsonc
{
  "schema": "den.plugin/v1",
  "id": "runbook",
  "name": "Team runbook",
  "version": "1.0.0",
  "license": "MIT", // an SPDX expression, the same rule as a theme's
  "den": ">=0.3.0-0 <0.4.0", // required: the Den versions it runs on
  "maintainer": "platform team",
  "provides": [
    {
      "kind": "page",
      "entry": "page/index.js",
      "nav": { "group": "verify", "label": "nav.runbook" },
    },
  ],
  "capabilities": ["ui.nav", "api.read"],
}
```

Every plugin lives in `plugins/<id>/` in the distribution, and gets there in
one of two ways:

|              | Local                                                 | Added                                                     |
| ------------ | ----------------------------------------------------- | --------------------------------------------------------- |
| What it is   | the distribution's own (its theme, a team page)       | someone else's published plugin                           |
| How          | put it in `plugins/<id>/` and commit it               | `<cli> plugin add <repo>[/<subpath>]@<tag\|commit>`       |
| Lock entry   | none                                                  | `plugins.lock.json`: source, ref, commit, hash, approvals |
| Integrity    | the distribution's own git history and review         | `plugin list` fails when its bytes differ from the lock   |
| Capabilities | present is approved: what it declares is what it gets | approved at `add` (`--yes`), kept in the lock             |
| Removing it  | delete it in git                                      | `<cli> plugin remove <id>`                                |

```sh
<cli> plugin list                 # every plugin: version, kinds, local or source@ref, lock check
<cli> plugin validate             # every local and added plugin
<cli> plugin validate runbook     # plugins/runbook/ (an id is never a cwd path)
<cli> plugin validate path/to/dir # one plugin, a distribution, or a repo of them
<cli> plugin add github.com/acme/den-plugins/runbook@runbook/v1.0.0 --yes
<cli> plugin update runbook @runbook/v1.1.0
<cli> plugin remove runbook
```

- **Every `plugins/<id>/` needs a manifest.** A directory with neither
  `den-plugin.json` nor `den-theme.json` is an error in `list` and
  `validate` ("no den-plugin.json or den-theme.json, so it isn't a
  plugin"), so an id can never collide unseen. So is a directory named
  `den` (the built-in theme's id), a name that is not an id (2–40
  characters: lowercase letters, digits or dashes, starting with a letter),
  and a symlink. `plugin list` prints exactly one row for every directory
  in `plugins/`, even when `plugins.lock.json` can't be read. `theme list`
  shows themes only and doesn't fail on other plugins, but counts the
  plugin dirs with errors and points at `plugin list`.
- **`den` is the range of Den versions the plugin runs on**, as a semver
  range. Prereleases count, so a range meant to include Den's dev builds
  starts at `-0`: `>=0.3.0-0 <0.4.0` admits 0.3.0-dev.8, while `>=0.3.0`
  does not. `validate` fails a plugin whose range excludes the running Den
  and names both, and on a prerelease Den says when only the `-0` is
  missing.
- **Load agrees with `validate`.** A theme that fails `validate` for any
  reason (its range, a missing `author` or `maintainer`, a README, a
  capability, contrast) is never offered in the Theme menu and never loads.
  The web UI skips it with one server-log notice and draws with the next
  choice (yours, then `brand.theme`, then `den`); it never fails to start.
- **What `validate` checks:** the schema; each kind with its own validator
  (a theme as `theme validate` does, a page's entry module on disk); and the
  admission rules: a `maintainer` (for a bare `den-theme.json`, its
  `author`; `theme new` sets it to the brand's name); for a page or server plugin, a README
  (`readme`, default `README.md`) that names its tier and says what it may
  touch and what it must never do (themes are exempt); an SPDX `license`,
  with every bundled font licensed.
- **Capabilities** come from a closed list: `ui.nav`, `api.read`,
  `api.actions:<id,...>`, `secrets:<ref,...>`, `net:<host,...>`,
  `exec:<binary,...>` and `send:<channel>`. Anything else fails validation.
- **Commit a local plugin before you trust it.** Den loads what is on disk,
  so it can't tell committed from uncommitted. When a local plugin declares
  `api.actions`, `secrets`, `exec`, `net` or `send` and has files git has not
  committed, `validate` warns, so the change goes through the same review as
  the rest of the distribution. Themes and read-only plugins never warn.
- **`add`** takes an exact ref: a tag or a full commit SHA (a branch only
  with `--track`, recorded as tracking). It validates the plugin, vendors it
  into `plugins/<id>/` and writes its lock entry, with `kinds` and
  `approved_capabilities` from the manifest. A plugin that asks for
  capabilities needs `--yes`. `add` never replaces a local plugin, and a
  plugin already added from another source must be removed first.
- **`update <id> @<ref>`** fetches an added plugin again from its locked
  source, and asks again (`--yes`) only when it wants more capabilities than
  were approved. A tracking plugin can be updated without a ref.
- **A `file://` source is refused.** A path on one machine must never reach
  a committed lock: for your own plugin, put it in `plugins/<id>/` as a local
  plugin; to try a published one before tagging, push a branch and use
  `--track`.

### Where plugins may come from

`add` fetches from any git host unless `den.yml` (the product profile at the
distribution root) lists the ones it allows:

```yaml
# den.yml
product:
  name: acme
plugins:
  allow:
    - github.com/acme # <host>/<owner>
    - git.acme.example # a bare host: every owner there
```

A source outside the list is refused before anything is fetched, and a value
that is not a list of strings is an error rather than "allow everything".

## Themes

A theme is the web UI's look and feel: color tokens for dark and light, type,
shape and a mark, in a `den-theme.json` that follows the
[`den.theme/v1` schema](../schemas/den.theme.v1.json). Den ships its own theme
(`den`). Others live in git repos; Monster-Orange/den-themes is the public set
and the guide to making your own
(<https://github.com/Monster-Orange/den-themes>).

```sh
<cli> theme add github.com/Monster-Orange/den-themes/themes/paper@paper/v1.0.0
<cli> theme list
<cli> theme validate path/to/my-theme
<cli> theme remove paper
```

- `add` takes an exact ref: a tag or a full commit SHA. A branch is refused
  unless `--track` (for theme authors), which the lock records as tracking.
- It validates the theme (schema, contrast in both modes, files) and copies it
  into the distribution's `plugins/<id>/`, with an entry in `plugins.lock.json`
  (kinds `["theme"]`, source, ref, commit, content hash). A theme is a
  plugin, so `theme add | list | validate | remove` are `plugin` filtered to
  kind theme (see [Plugins](#plugins)): the same lock and directory, the
  `file://` refusal and `plugins.allow`. Commit both: a fresh clone has the
  theme offline, and theme changes show up as reviewable diffs.
- `list` checks every theme against its lock and fails if one has changed.
- A distribution can also keep its own theme in the repo: `<cli> theme new
<id>` copies the built-in theme into `plugins/<id>/` to edit (or put one
  there by hand), and committing it gives everyone on the repo the theme.
  It is a local plugin: publishing it to a themes repo is only for sharing
  it with other teams. `list` shows it as `local` and `validate` with no
  argument checks it along with the added ones; `add` never replaces it.
- Contrast: every text token (`text`, `muted`, `faint`, `accent-text`, and
  the status colors) at 4.5:1 on every ground (`bg`, `surface`, `raised`,
  `sunken`); `accent` and `border-strong` at 3:1; `on-accent` on
  `accent-fill` at 4.5:1. `accent` is never text: Den draws links and accent
  text in `accent-text`. Two colors are optional in each mode: `info`
  (neutral notes, text at 4.5:1) and `violet` (cross-group edges, 3:1),
  checked when a theme sets them; unset, the UI kit's defaults hold.
- `shape` (optional): `radius`, `radius-button` and `density`, and two
  keys for how the kit draws edges and buttons:
  - `edge`: `solid` (the default) or `dashed`. Every kit border uses it.
    Added in 0.4.87.
  - `buttons`: `filled` (the default) or `outline`. With `outline`, the
    primary and danger buttons have no fill: a `border-strong` edge and
    `text` words, danger in `bad`. Added in 0.4.87.

  A theme that sets neither draws as before. The built-in `sketch` theme
  (greys only, dashed, outline, one face) ships in the UI kit as
  `themes/sketch.css`, so a page with the kit and no Den server can link
  it after `tokens.css`.

- The mark is one image or text: `svg` (with `svg_dark`), `png` (with
  `png_dark`) or `webp` (with `webp_dark`), or `text` (up to 3 characters).
  A mark that gives two image kinds fails validate, naming both. Use a
  raster only for a mark that exists only as one (one that must not be
  vectorised): `validate` checks that the file is what its extension says
  (the PNG signature, or `RIFF….WEBP`), is at most 64 KB, and is at least
  44×44 px (twice the 22px mark in the top bar). An SVG mark may reference
  nothing outside itself (every `href` and `url()` starts with `#`).
- `favicon` (optional): the browser-tab icon, a `.png`, `.svg` or `.ico`
  file in the theme, at most 64 KB, its format checked by its first bytes.

```json
"mark": { "png": "mark.png", "png_dark": "mark-dark.png", "shape": "circle" },
"favicon": "favicon.png"
```

### The active theme

The web UI draws every color, font and radius from the active theme. Which
one is active:

1. the engineer's own choice (`appearance.theme` in `config/local/user.yml`,
   set from the header's theme menu);
2. else the distribution's default, `brand.theme` in the org config;
3. else `den`.

```yaml
# config/<name>.yml
brand:
  theme: paper # an id in plugins/<id>/ (locked or local), or den
```

An id that is not installed, or no longer validates under this Den, is
skipped for the next choice, ending at `den`, with one warning in the server
log; the UI never fails over a theme.

Appearance is a per-engineer preference, stored with the other settings
(`/api/settings`, `appearance`):

```yaml
# config/local/user.yml (gitignored)
appearance:
  theme: paper # omit to follow the distribution
  mode: light # system (default) | dark | light
```

The Theme menu's first entry is "Org default (<name>)": it stores no theme
(`appearance.theme` null, the same as omitting it), so you follow
`brand.theme`, and a later `brand.theme` change reaches you. Picking a theme
by name stores its id, even the theme that is the org default today: that
pins it, and the menu shows it as "<name> (pinned)" rather than "Org
default".

`system` follows the OS (`prefers-color-scheme`), and the theme's
`default_mode` when the OS gives none. The header's Mode and Theme menus save
here and apply at once, without a reload. Changing either writes only that
block: no edge route, edge config, service or the web service process is
touched.

What the server serves:

- `/theme.css`: the active theme as CSS custom properties
  (`:root[data-mode="dark"] { --bg: …; }` and the light block, plus `--sans`,
  `--mono`, `--display`, `--ja`, `--radius`, `--radius-button` and
  `@font-face` for the theme's fonts). Only a validated manifest is rendered.
- `/theme/<id>/<file>`: only the files the manifest names (the mark's
  `.svg`, `.png` or `.webp`, the favicon, the `.woff2` fonts), from that
  theme's directory, each with its own type (`image/svg+xml`, `image/png`,
  `image/webp`, `image/x-icon`, `font/woff2`).
- `/theme-favicon/<id>?mode=light|dark&v=<version>-<hash>`: the theme's
  browser-tab icon in that mode: its `favicon` in both modes, else its
  mark's file (the dark variant in dark mode, if it has one, else the base
  file), else (a text mark) Den's own icon. `/theme-favicon` with no id is
  the active theme's, never cached.
- `/api/themes`: every installed theme (id, name, version, `built-in` |
  `locked` | `local`, ok), the active one (with its `mark` and its
  `favicon` URL for each mode) and `org_default` (the theme no choice
  draws: `brand.theme`, else den).

Each page sets `data-mode` on `<html>` before first paint, and its styles use
only the tokens: a page or plugin that draws in the UI uses `var(--token)`,
never a color literal (`accent` is never text: `accent-text` is), and only
`var(--sans)`, `var(--mono)` or `var(--display)` for a font (the fallbacks
are in `/theme.css`: a stack with no generic family gets Den's after it).
The header shows the active theme's mark: its SVG, PNG or WebP (the dark
variant in dark mode, if it has one) as an image at 22px, a raster clipped
to the mark's `shape`, or its `text` drawn by Den in `shape` on
`accent-fill`. The browser tab shows the theme's icon for the mode the page
draws in: the shell sets it (no page links one) and changes it with the
theme or the mode, System following the OS included. Each URL carries the
theme's id, version, mode and a hash of the file, so a switch is never
answered from cache.
A color from the org config (`orgs.<id>.color`) is only ever a swatch,
border or dot, never text or a ground: labels are `--text` or `--muted`.
Links in body content are underlined, so a link never reads by color alone.

## Project blueprint

The projects a new machine starts with. Read from `defaults:` in the org
config. Every repo is seeded as a managed clone (`mode: managed`) on the
blueprint's branch; nothing is cloned until a command needs it. Switch a repo
to a local checkout afterwards with `acme use-local <repo>`.

One project, `default`:

```yaml
defaults:
  workspace:
    branch: main # default: main
    repos: [shop-web, shop, infra-stack]
    autostart_off: [shop] # seeded with autostart: false
    entry: shop-web # where the setup script's dependency walk starts
```

Several named projects:

```yaml
defaults:
  workspaces:
    storefront:
      repos: [shop-web, shop]
    data:
      repos: [warehouse, infra-stack]
      branch: develop
      focus: true
```

Each entry takes `repos`, `branch`, `autostart_off`, `org` and
`stack_namespace` (see [Stack namespaces](#stack-namespaces)), the same
fields as `defaults.workspace`, plus `focus`. Seeding creates every named project
with its repos, activates them all, and focuses the one with `focus: true`
(else the first). Set `defaults.workspace` or `defaults.workspaces`, not both:
both at once is an error, as is more than one `focus: true`.

The blueprint applies only to a genuine fresh setup: no project except an
empty `default` that was never seeded. On a TTY the first command that needs
projects offers to seed. Without a TTY it prints a one-line hint and changes
nothing. `acme workspace seed` (or `acme init` in the distribution root) seeds
explicitly, and resets the blueprint's projects if they already hold repos.

Once seeded, a repo that later joins `defaults.workspace.repos` is added to
`default`, but only while `default` is your only project, and never a repo
you removed from it or that another project holds. With
`defaults.workspaces` nothing is topped up.

To see what a setup would clone before it clones anything, run
`acme setup --plan`: each repo with its org and clone URL, and whether it
is cloned yet. On a fresh machine it plans the blueprint (every project
`acme workspace seed` would create); once seeded, the focused project.
`-w <workspace>` (repeatable) plans those projects instead, active or not,
and `--all-active` every active one; on a fresh machine `-w` narrows the
blueprint's plan. Repos that only projects outside the plan hold are named
in a closing hint. A dev-managed repo shows the branch its checkout has out
(read from its `.git/HEAD`), not a configured one. `acme up --plan` lists
the same lines for the repos it would start, and exits 1 when nothing
resolves (a name no project has, an empty project). Both are read-only:
nothing is cloned, seeded or written.

## Orgs

A distribution can hold work for more than one org: each project belongs
to one. An org's id is a key of `orgs:` or a GitHub owner, and today an org
is the GitHub owner of the same name. `github_org` is the default org. A
distribution that never mentions orgs has one org, the default, and every
project is in it.

```yaml
github_org: acme
orgs:
  acme: { label: Acme }
  globex: { label: Globex, color: "#0af" }
defaults:
  workspaces:
    storefront:
      repos: [shop-web, shop]
    client:
      org: globex # optional: the workspace's org
      repos: [globex-web, globex-api]
```

A project's org is the first of:

1. `org:` on the project in `config/local/workspaces.yml` (this machine)
2. `org:` on the blueprint project of the same name (committed)
3. the one owner of its repos in the catalog (`gh: <owner>/<repo>`; owners
   compare case-insensitively, and a `gh: ""` counts as unknown)
4. `github_org`

It is worked out each time it is read and never written back. A repo with
no clone URL is cloned from `<org>/<repo>` with its project's org: seeding
the blueprint above gives `globex-web` `gh: globex/globex-web`, not
`acme/...`. `acme register` picks a managed clone from the focused
project's org, or from `--org <id>`.

`acme org list` shows each org's label, its projects and which is the
default. `acme workspace list` has an Org column, and `--org <id>` lists one
org's projects. A project whose repos belong to several owners, an
`org:` naming an owner Den does not know, or a repo in another owner than
its project's org is a warning in both lists, never an error.
`GET /api/orgs` adds `default` and `workspaces` to each entry, and
`/api/<cli>/config` adds `default_org`.

`org:` in the blueprint needs Den 0.2.7 or later: an older Den rejects the
unknown key. Pin 0.2.7 before you commit it.

### Sources and repos (0.2.8)

An org is Den's own: its id is any key of `orgs:`, and it needs no git
host. Two optional keys bind it to where its repos live:

```yaml
github_org: acme
orgs:
  acme-group: # one org, two GitHub owners
    label: Acme Group
    sources:
      - { host: github, owner: acme }
      - { host: github, owner: acme-labs }
  globex-billing: # one owner split across two orgs
    repos: [globex-invoices]
  globex:
    sources: [{ host: github, owner: globex }]
  initech: # no git host at all
    sources: []
    repos: [widget]
```

- `orgs.<id>.sources` is a list of `{host, owner}` (or `{host, group}`). A
  source claims that owner's repos for the org. `host: github` is built
  in; any other host id (`gitlab`, …) claims repos whose `remote:` is on
  `<host>.com` or a `<host>.` hostname, and clones them from that remote.
- `orgs.<id>.repos` lists repos that belong to the org whatever their
  owner.
- An entry with neither key is what it was before 0.2.8: the GitHub owner
  of its own name.

The catalog (`config/local/service-catalog.yml`) takes a `remote:` for any
host, beside `gh: owner/repo`, which stays as the GitHub shorthand:

```yaml
widget: { remote: git@git.initech.example:tools/widget.git }
```

A repo's org is the org whose `repos` lists it, else the org with a source
that claims its owner, else its GitHub owner as before. That org is what
`/api/orgs?repos=1` maps the repo to and what infers a project's org (step
3 above). A claimed owner is not listed as an org of its own, and a
`github_org` that names one makes the claiming org the default. Service rows
(`/api/services`, `/api/health`) keep `org` as the repo's GitHub owner.

A repo clones from its source: a GitHub source gives
`https://github.com/<owner>/<repo>.git` with your `gh` as credential helper.
A repo with no source that claims it clones and pulls from its `remote:`
through plain git, with your own git credential helper; Den never hands it
`gh` or any credential of its own. A remote must be `https://`, `ssh://`,
`git://`, `file://`, `user@host:path` or an absolute path. `setup --plan`
shows it as the clone URL, with any user info masked.

An org with no GitHub source has no repo discovery (`register` lists
nothing for it) and its repos are left off the Release page.

These keys are checked when den.yml is read, and a bad value is an error
that names its key (`orgs.initech.sources[0].owner must be …`). A repo
listed by two orgs, or an owner claimed by two orgs' sources (or by a
source and an org with no `sources` of that name), is an error naming both
keys. Such an error stops every command that touches orgs, the catalog,
clones or releases (exit 1, before any git call or write), and every web
API route that reads the config answers it as 422 `{ "ok": false, "error":
"<message>", "code": "config_invalid", "requestId": "<id>" }` (0.3: with
the `X-Request-Id` header; a page request gets the error page). A bad key
or value under `agents:` or `sessions:` (0.4.29) is the same 422 error,
naming its key (`agents.helpers.collapse_done: unknown key …`), but only
for the agent and session commands and routes, and the Agents page shows
the error page. Everything else carries on, and `<cli> doctor` names the
key. Without the new keys nothing
changes: `/api/orgs` is byte for byte what 0.2.7 answered. They need Den
0.2.8 or later.

## A stack's database and branches

A stack's named volumes follow its namespace, not the checked-out branch, so
a branch with new migrations changes the same database. Name the database in
the manifest's `compose` block (or in the stack's config) and Den checks it
before the app starts, on `stack up` and `stack restart`:

```yaml
compose:
  database:
    service: db # holds the data
    stamp: [psql, -Atc, "select version_num from alembic_version"]
    known: { service: app, run: [list-revisions, --all] }
    heads: { service: app, run: [list-revisions, --heads] }
```

- `stamp` runs in `service`. Print one revision per line. On a fresh
  database exit 0 and print nothing, also when the version table is missing.
- `known` prints every revision the checkout knows, `heads` the newest. Both
  run in a one-off container with no dependencies and the entrypoint replaced
  by `run`, so a migrating entrypoint can't run.

| Den finds                                | It does                       |
| ---------------------------------------- | ----------------------------- |
| a stamp the checkout doesn't know        | does not start, on any branch |
| a stamp or a revision list it can't read | does not start                |
| a non-default branch with new migrations | warns, then starts            |
| a fresh database                         | starts                        |

A warned branch can still change the database. To get back from a refused
start: check out the branch that has the revision, repair the database with
`stack exec`, or give the project its own `stack_namespace`.

Den starts the database service only to read it, and puts it back if the
start is refused. It never removes a volume. A running app that reloads on a
branch switch is not checked, because no Den command runs.

## Stack namespaces

A repo's compose stack runs as the Compose project `<stack>-<workspace>`,
and its containers, volumes and networks are named from it. The `default`
project uses `main` (`shop-main`), so its data predates projects. That
is the default and needs no config.

A project can opt out with `stack_namespace`, which replaces the suffix:

```yaml
# config/local/workspaces.yml (this machine)
workspaces:
  storefront:
    stack_namespace: main # shop runs as shop-main, with default's data
    services: { shop: { mode: dev-managed, path: ~/src/shop } }
```

```yaml
# org config: on a blueprint workspace, next to org
defaults:
  workspaces:
    storefront:
      repos: [shop-web, shop]
      stack_namespace: main
```

A project's namespace is the first of `stack_namespace` in
workspaces.yml, `stack_namespace` on the blueprint project of the same
name, and its own name (`default`: `main`). `acme workspace seed` writes
the blueprint's value into the project it seeds. workspaces.yml
overriding a different blueprint value is a warning naming both. The value
is lowercase letters, digits and dashes; anything else is a config error
that names the key.

Projects with the same namespace share their stacks' Compose projects, and so
their data; a stack keeps its data when its repo moves between them. A
shared Compose project is one instance, keyed by checkout:

- Two projects bringing up the same stack from the same checkout (repo
  path and branch) share it. `acme down <repo>` or `acme stack down
<stack>` from one, while another active project in the namespace still
  holds it, detaches and leaves it running; the last one stops it.
  `stack down --force` stops it regardless. A project that skips the
  stack as already healthy counts as holding it too.
- Bringing it up from a different checkout or branch is refused
  (`identity_mismatch`), naming both checkouts and the namespace. Stop it
  where it runs first, or give the project its own `stack_namespace`.

A shared stack's identity is its checkout path, plus the branch only when
the project entry pins one. Den does not read the checkout's HEAD, so a
`git switch` in that checkout does not refuse its co-owners.

`acme workspace list` adds a Stacks column when a project's namespace is
not its default, the Projects page shows a "stacks: <ns>" chip in the
project's header, and `GET /api/workspaces` gives `stackNamespaces`:
each project's `stack_namespace`, its `source` (`workspace`, `blueprint`
or `default`), its `default` and whether it `differs`.

`DEN_STACK_WORKSPACE=<suffix>` overrides the suffix for one command
(`DEN_STACK_WORKSPACE=pr-12 acme stack up shop` runs `shop-pr-12`). It wins
over `stack_namespace` and bypasses the shared Compose project bookkeeping. It is a
per-command override, not a migration tool: to keep a project on another
namespace, set `stack_namespace`.

`stack_namespace` in the blueprint needs Den 0.3.0-dev.36 or later: an
older Den rejects the unknown key.

### A project Den didn't start

A Compose project's name is only a name. A repo's manifest can render to
one that something else runs: another tool's, another install's, or a
service started by hand from its own checkout. Den acts only on its own:

- Every container of a stack Den starts carries the label
  `den.stack.owner`, a mark for this install's state folder, the Compose
  project and the stack. It does not hold the checkout, so a branch switch
  keeps it. A container with an older mark still counts as Den's own when
  Compose's record of its files names this Den's own `override.yml`. Den
  adds the mark in its override; the project's own labels stay.
- `stack up`, `stack down`, `stack restart` (with `--service` too) and
  `stack exec`, and so a service's Start, Stop and Restart in the page and in ⌘K, are
  refused when the project holds a container without this stack's mark.
  The message names the project and the containers, and nothing runs.
  Fix it with a `compose.name` of the stack's own in the repo's `.den.yml`,
  or stop the other project yourself.
- A container Den started before the label (0.4.34 and older) counts as
  its own when Compose's record of its files names this stack's override
  and compose file. It gets the label at its next `up`.
- When docker can't be asked, Den goes on: Compose itself then fails.
- `acme doctor` warns (`--json`: check `stacks:projects`) on a project
  name two stacks render to (stack `a-b` in namespace `c` and stack `a`
  in `b-c` are both `a-b-c`), and on a project already running
  containers Den didn't start. Projects sharing a namespace on one
  checkout are one stack, not a clash.

### One command in a running stack service: `stack exec`

```sh
acme stack exec <stack> <service> [-w <project>] [--timeout <seconds>] -- <command…>
```

Runs one command inside a running service of a stack, for an app's own admin
or repair script. It is `docker compose exec -T` for the stack's Compose
project: the words after `--` go to the program as they are, one argument
each, with no shell and no joining (a `;` or `$(...)` in a word is just
text), and there is no terminal. Words after `--` are never read as Den's
own flags (`-w`, `--service`, `--timeout` there belong to the command). The
output is the command's own, and Den exits with its exit code. `--timeout`
stops it after that many seconds (default 300, at most 3600) with exit code
124; only the docker client is killed, so the command may still be running in
the container then: look before you start it again. It is a person's command:
run from an agent's session it is refused, and the agent uses `service_exec`.

It is refused, and runs nothing, for a stack with containers Den didn't
start (the same mark check as above, which also refuses when docker can't
say whose they are), for a stack another Den has claimed on a shared edge
(the claim check `stack down` makes), for a service that isn't running, for an empty command
or one that begins with an option, and for an unknown stack. It is not part
of `service_up` or the lifecycle route.

Agents have the MCP tool `service_exec` (`stack`, `service`, `argv` as a
list, optional `workspace` and `timeout_seconds`; `env` must be local). It
always waits for the person's Allow, whatever the approval policy says (its
area is `secrets`, so no setting runs it unasked). The Allow shows the
project (fixed when the agent asks, and it must be the agent's own), the
stack, the service and the exact argv, one item per argument, as a JSON list
with invisible and direction-changing characters spelled out. An `argv` too
long to show in full (about 1500 characters as a list, a program name over 120) is refused when it is asked, never cut on the card: a long job belongs
in a script in the service. The command runs without blocking Den, and
answers with the exit code, stdout and stderr, each at most 64 KB with
`truncated` saying which was cut, and with secrets redacted as the log tools
redact them (the output is cut to a bounded slice first). A timeout answers
`timedOut: true` and a note that the command may still be running in the
container. Put no secret in `argv`: the Allow and the approval record show it
as written.

The Allow answers as soon as the command has started. `approval_check` shows
the request `running` until it ends, then Den types the result to the agent;
a run that fails also shows in the bell. If Den restarts meanwhile, the agent
is told the result is unknown and the command may still be running.

### A renamed or deleted project

`stack up` takes the old stack down by itself, keeping its volumes, when an old project's route file holds the stack's routes, Den recorded which project started it, that project is gone, and only one listed project has the stack. It asks first when that project left data. Deleting a project stops its stacks first and keeps their data; if one can't be stopped, the project is not deleted. Otherwise it refuses. Run `stack down <stack> -w <old project>` for the old name: it removes that stack's route file, containers and network, and keeps its volumes. The next `stack up` then asks once which data to use, and changes nothing until you run it with `--use-volumes-of <project>`. Den saves the choice. To switch later, run it with that option again; it applies to the named stack only, not the stacks it uses.

## Verify and Releases switches

Verify and Ship › Releases are off until the distribution's config file,
`config/<product>.yml`, turns them on:

```yaml
features:
  verify: true
  releases: true
```

Off, a feature has no nav entry, its pages and API routes answer 404, its
`verify_run` or `release_status` tool and Settings choices are gone (with Releases
off, `status` carries Den's own last update, `denUpdate`), `verify` exits 1 with
`feature_off`, and scheduled Verify runs don't start. Nothing is deleted:
turning it on again brings it back. Only `true` turns one on; any other
value reads as off and `doctor` warns.

## Releases

The Release page dispatches each repo's CD workflow on GitHub. A repo's
owner there is its own `gh: owner/repo` in `release.repos`, else
`release.org` when it is set, else the repo's owner in the catalog, else
`github_org`. Leave `release.org` unset when the repos belong to different
orgs: each then releases from its own.

## The bin shim

`bin/<cli>` is three lines of sh: it names the distribution root and runs
Den from `node_modules`.

```sh
#!/bin/sh
DEN_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
export DEN_ROOT; exec "$DEN_ROOT/node_modules/@monster-orange/den/bin/den" "$@"
```

`package.json` also lists it under `bin`, so `npm link` (or a global
install of the distribution) puts `acme` on your PATH.

Den's own `bin/den` sets `DEN_ENGINE_ROOT` to its own package directory and
sets `DEN_ROOT` only when it is unset and the engine directory holds a
`den.yml` (Den's own checkout). An installed Den ships no `den.yml`, so the
engine directory is never taken for a distribution. `DEN_USE_DIST=1` still
runs a compiled `dist/` build when one exists.

## make: den.mk

A distribution's `Makefile` includes Den's targets from the package:

```make
DEN_TARGET_PREFIX := acme
include node_modules/@monster-orange/den/make/den.mk
```

`DEN_TARGET_PREFIX` names the service and setup targets: `make acme-up`,
`acme-down`, `acme-status`, `acme-logs`, `acme-graph`, `acme-workspace`,
`acme-setup` and the rest (default `den`). `den create` sets it to the CLI
name.

`den.mk` defines:

| Variable         | What                                                                  |
| ---------------- | --------------------------------------------------------------------- |
| `DEN_ENGINE`     | Den's package directory (the directory above `den.mk`)                |
| `DEN_TSX`        | The tsx binary: Den's own, or the one npm hoisted into `node_modules` |
| `DEN_PLAYWRIGHT` | The playwright binary, found the same way                             |
| `DEN_BIN`        | `$(DEN_ENGINE)/bin/den`                                               |
| `DEN_ROOT`       | Exported: the directory make runs in (`$(CURDIR)`)                    |

and includes `make/test.mk`, `local_dev.mk`, `journeys.mk`, `security.mk` and
`demo.mk`: `make test`, `make web`, `make <prefix>-up`, `make test-syn-all
repo=<repo>`, `make test-smk-all repo=<repo>`, `make test-perf
module=<module>`, `make test-jrn-all`, `make test-sec-all` and the rest.
Recipes run from the distribution root (reports and staged tests land there)
and reach Den's files through `$(DEN_ENGINE)`. `make help` lists the main
targets; define your own `help` by setting `DEN_OWN_HELP := 1` before the
include. Add your own targets below it.

### What `<prefix>-setup` installs

`make <prefix>-setup` first checks the tools your repos need, then runs
`den setup`. Den's own `make setup` runs the same step
(`scripts/setup-deps.ts`). The tools are:

- `git` and `gh`, always;
- Docker when a repo needs it: OrbStack on a Mac, else a link to Docker
  Desktop;
- the CLI for `secrets.provider`;
- every tool a repo manifest declares under `tools`:

```yaml
name: shop
tools:
  - bin: aws # the command that must be on PATH
    brew: awscli # optional: a formula from Homebrew's own taps
    url: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html
```

On a Mac with Homebrew it asks once for each missing tool and runs
`brew install`. Elsewhere, after a no, or with no terminal, it prints the
link. It never uses sudo. It then checks `gh auth status` and the secrets
backend, and offers `gh auth login` or the setup-secrets step. With
everything ready it asks nothing. Manifests are read from the distribution's
root and `manifests/` folder and from each registered repo; `den setup` runs
the check again after cloning, so a new clone's tools count.

Last, it starts the web server in the background on `web.port` (7777 if
unset), opens no browser, and prints the address and the local URL once it
answers. A server of this Den already there is left running. If another
program holds the port, it names the port and the program and stops: it never
kills anything and never picks another port, because the address points at
this one.

With a shared edge server on the machine (next section) the address moves
with the port, so setup asks the server for one instead.

## A shared edge server

`edge.server` is `auto` (the default) or `off`. With `auto`, Den looks for
the server's socket (`~/.local/share/den-edge/api.sock`, or
`DEN_EDGE_SOCKET`). When it answers, `web up` and setup register this Den
and serve on the port it leases, the same one each time. If another program
holds that port, Den asks for a new one once and says so: restart agents
that are already running. The lease is in `edge-lease.json` in Den's state
folder, and the token and edge proof are in 0600 files in `edge-lease/`.
A lease stays good while the server is stopped.

With no server, or with `off`, Den serves on `web.port` (7777 if unset).
Set `off` for a throwaway Den, so it never registers.

## Two roots

Den resolves two directories (`src/shared/paths.ts`, `src/shared/engine.ts`):

- the **engine root** (`getEngineRoot()`, `enginePath()`): Den's own files,
  `src/`, `make/`, `scripts/`; `node_modules/@monster-orange/den` in a
  distribution;
- the **distribution root** (`getDistRoot()`, `distPath()`): `den.yml`,
  config, manifests, `tests/pillars/`, reports, results, staged tests.

Den's scripts run with the engine's tsx (`tsxCommand()`), never through `npx`
or a path relative to the current directory. In Den's own checkout both roots
are the same directory.

## This install's address (D80)

Every Den install has one address, `web.url` in `config/local/user.yml`,
for example `https://acme.local.example.com`. It is the one Den gives
people: the start banner (`Web UI → <address>`), what `web up` opens and
prints (`web up --json`'s `url`), sign-in and setup links (`web login`,
`web claim-link`), doctor, and Hub's link back to this Den. The name
resolves to this machine on the machine itself and to it over your network
on every other device, so one address works from all of them. Den works
nothing out from where a browser is, and never falls back to localhost.

```bash
./bin/acme web url https://acme.local.example.com   # check it answers, then set it (a person's only)
./bin/acme web url https://acme.local.example.com --no-check   # set it unchecked: before the web server first runs
./bin/acme web url                                   # show it
./bin/acme web url --json                            # { ok, url, confirmed }
```

- **The check**: the running web server asks the address to answer as
  this Den first, and it is saved only then; a name for this machine only
  is refused. With no web server running, `web url` says so: start it,
  or use `--no-check` for an install whose web server hasn't run yet.
- **Or in the browser**: Settings › Acme's address. **Check and save**
  first asks the address to answer as this Den (a one-time token it
  fetches through the address), and saves only if it does; otherwise the
  old address stays and the note says why. A name for this machine only
  (localhost, 127.0.0.1, ::1) is refused. `web.url_check_seconds` (10)
  is how long it waits. Only a person sets it.
- **Set it when you make the Den**: `create acme --url <address>` writes
  it; without `--url`, create's next steps say to set it.
- **An install made before it** takes its edge route's address once, at the
  next server start. doctor shows where it came from and asks you to
  confirm it (`web url <address>` confirms).
- **Unset**: the banner says `address not set: run \`acme web url
  <address>\``, `web login` and `web claim-link` print no link and say the
  same, `web up --json` has `url: null`, and doctor fails with that fix.
  `doctor --json` and the onboarding status link Settings' row
  (`settings: "/settings?q=web.url"`); their web check shows the address,
  never the loopback the server is reached at.
- Agents' own connections (MCP, the API) stay on loopback: an internal
  detail, never shown.
- Reachable from other devices is the normal setup: each one signs in first
  (Sign in with GitHub, or a pairing link), and the server log says so in a
  note. Only `web.edge_unattested: local` (no sign-in) shows the "reachable
  from other machines" warning on every page.

### A web app that keeps crashing (crash-loop guard)

Every start of the web app is recorded in Den's state dir
(`web-boots.json`); a stop with exit code 0 marks its start clean, so an
update or an asked-for restart never counts. Run by a service manager
(launchd or systemd), a start that finds `web.crash_loop_restarts` (5)
unclean starts within `web.crash_loop_minutes` (10) waits before it
serves or resumes agents: 30 s, doubling each time, at most
`web.crash_loop_max_wait_seconds` (300). The bell says so, and Settings
shows the guard under Restart guard. All three are user.yml settings:

```yaml
web:
  crash_loop_restarts: 5
  crash_loop_minutes: 10
  crash_loop_max_wait_seconds: 300
```

`DEN_CRASH_LOOP_GUARD=0` turns the wait off for one run; `=1` turns it on
outside a service manager.

## Signing in

Every browser signs in once, on this machine too (0.4.71), and stays
signed in. On this machine `web up` and `web open` open a one-time sign-in
link, so you do nothing more. A browser there that isn't signed in (a
bookmark, a tab from before) can look at every page but change nothing:
each page says so in one line, with a Sign in button. Through the edge, a
browser the edge shows is on this machine is treated the same way. The
admin password (R8) is no sign-in: it is asked only when a command Den
runs needs sudo. Looking without signing in includes every program on this
machine, containers too: on Docker Desktop and OrbStack a container's call
arrives as this machine's own. `web.local_reads_need_proof: true` (Settings:
"Reading from this machine needs sign-in", off by default, only a person's to
change) makes reading need a sign-in or an agent's own token too; open Den at
its https address then. Beyond this machine (the edge for a client it can't place
here (0.4.5), a LAN address, or a bind that isn't loopback,
`DEN_BIND_HOST`) every page needs a sign-in, reads included. From another
device, sign in with GitHub as the Den's owner, approve the computer with
the code its page shows, or open a one-time link (below, and
[Signing in with GitHub](#signing-in-with-github)).

**The sign-in lives on Den's own address (0.4.72).** Browsers share a
host's cookies across its ports: a cookie set on `localhost` reaches every
other app you open on `localhost`, a dev server in a container among them.
So once this install's https address (`web.url`, served by the edge) works,
the session cookie is set only there, and `localhost`, `127.0.0.1` and
`[::1]` get none:

- `web up` and `web open` open the https address. `/auth`, `/signin` and
  `/attest` on any other name (a loopback name, a LAN name, or the
  address's name on Den's own port) answer with a plain redirect to the
  same path there, and the sign-in APIs answer `signin_elsewhere`. A
  signed-out page on another name says where Den signs in, with a link, and
  its `web login` line names the address. Devices on the mesh reach the
  address itself, so they are never sent away.
- Once the address is proven, a session counts only if it was signed in
  over that https address. Every other one (a loopback name, or plain http
  on any name) ends at the proof and counts on no host after. Sign-out,
  with that session's own page, ends the session its cookie names, even
  one that no longer counts. Plain reads on loopback stay open, and the CLI's token
  (`web token --print`), the MCP and agents' tokens work on loopback as
  before.
- **This is my computer** (`/attest`) on a loopback name goes to the
  address. There, a signed-in browser the edge places on this machine gets
  its code at once; one it can't place goes through `localhost` once, with
  a link that works once for 2 minutes. A browser not signed in gets the
  sign-in page there.
- "Proven" means Den's own check of the address found this Den there (the
  same check `doctor` and `web up` make, every
  `web.address_check_cache_seconds`), or the edge brought an https request
  for it with its proof. A check that can't tell (a timeout, no DNS answer)
  keeps it proven for `web.address_unknown_keep_seconds` after the last
  answer as this Den (300 unless set; 0 to 3600); past that it counts as a
  failure. A failure (something else, or nothing, answers),
  `web.address_check_drop_after` times in a row (2 unless set; 1 to 100),
  moves sign-in back to the address the browser uses. `doctor` says when
  the address last answered as this Den. Before it is proven,
  and on an install with no https address (the edge off, its port taken, a
  fresh install), sign-in stays where the browser is, so nothing locks you
  out. `doctor` then warns: other apps you open on that address could see
  the sign-in, and it says how to set up the https address.

There is no password. Reading `web.secret` (32 random bytes, mode 0600 in
the state dir, made at the first `web up`) proves you are this computer's
user, and the CLI does that for you:

```bash
./bin/acme web open        # start if needed, and sign this browser in (a new tab)
./bin/acme web login       # a one-time sign-in link and its code; waits until it's used
./bin/acme web login --no-wait  # the link alone (asks for no code), and return
./bin/acme web approve ABC-123  # approve the computer showing this code
./bin/acme web approve --list   # the computers waiting with a code
./bin/acme web sessions    # the signed-in browsers: id, created, last seen, host, user agent
./bin/acme web logout <id> # sign out one browser (an id prefix from `web sessions`)
./bin/acme web logout      # sign out every browser
./bin/acme web logout --all  # and rotate web.secret and revoke every agent's token
```

- **The link** is `<web.url>/auth?c=<code>` (D80: this install's address), with `&next=<path>`
  for where to land (`web login --next /settings`). The code works once,
  within `web.login_link_ttl` (5 minutes unless set; 30s to 60m, as `90s`,
  `5m` or `1h`, in `config/local/user.yml` or the team config), and only
  this server's secret makes one. `web login` shows the time left while it
  waits, on a terminal. It is printed
  only on the one line you asked for (`web login`, or `web up` when it
  couldn't open the browser), never logged. Through the edge or a LAN name,
  the cookie belongs to that name: `web login --host acme.acme.localhost`
  mints the link for an edge hostname (any edge domain or alias, a VPN name
  among them; its URL comes from the edge config, and a name the edge
  doesn't route here is refused, saying what to add), and
  `web login --origin http://<lan name>:<port>` for any other allowed name
  (the signed-out page there shows the exact command, under "Other ways").
- **`web login` waits** (0.4.5). Besides the link it prints an
  8-character code ("It asks for this code: ABCD-EFGH") and blocks until
  the link is used, then says who: "Signed in: Safari on macOS
  (100.64.0.7) at 10:42". Nobody within the minute: "Expired: nobody used
  the link", exit 1. The link's page asks for the code before it signs in,
  so the link alone is useless; once opened it waits 5 minutes for the
  code. A wrong code is refused; five burn the link ("Refused: too many
  wrong codes", exit 1), more than 20 wrong a minute (any link) are slowed,
  and the link still works once. The CLI asks the running server through
  its bearer and never logs the code. `--no-wait` prints the link alone and
  returns, as before (no code); with no server running `web login` does
  that too, and says so.
- **The cookie** is host-only (no Domain), HttpOnly, SameSite=Lax (a
  person's click on a link from another site lands signed in; that site's
  own requests carry no cookie) and Path=/. Over HTTPS through the edge it
  is `__Host-den_session_<port>` and Secure, so the browser sends it to
  that address only, over https only. Over https only that name counts (a
  browser that signed in there before 0.4.72 signs in once more). Over
  plain http it is `den_session_<port>`. The edge's `X-Forwarded-Proto`
  counts only with the edge's proof. The session lives server-side (`web-sessions.json`, 0600, in the state dir)
  and never expires: it ends at sign-out, `web logout`, or `web logout
--all`. The cookie asks the browser to keep it for 400 days, the most a
  browser allows. Each signed-in page load sends it again (the same value),
  so a browser that signed in while it was SameSite=Strict moves to Lax. The 0.4.1-dev `web.session.idle` and `web.session.max`
  keys are ignored; the server logs a warning naming each one it finds.

  `web sessions`' LAST SEEN is written at most once a minute (60 s), so it
  equals CREATED right after a sign-in.

- **What needs it.** On loopback, nothing: pages and read-only calls are
  open, and changes (an agent's start or resume and the terminal included)
  need only the page's own Origin and CSRF token, which the shell sends.
  The Host allowlist, the Origin check and the CSRF token are what stop
  another site or a rebinding DNS name. From another machine, every page
  and call needs a signed-in browser (or a bearer). A page there shows
  "Sign in to <name>" and the ways to sign in (below); it never asks for a
  secret. `/api` answers 401 `signin_required`.
- **The signed-out page says where to act.** It names the machine Den runs
  on ("You're opening Den from another computer. Den runs on
  **studio**, so it needs to know this is you."), then:
  - **Sign in with GitHub**, only when a client id is set (below);
  - **Approve this computer**: a code (`XXX-XXX`) and the command that
    approves it, to run on that machine (`<cli> web approve <code>`), or
    Settings › Access › Waiting devices there. The page signs itself in
    when it's approved and goes to the page you asked for; it counts down
    the 10 minutes, and an expired code is a click away from a new one.
    From a computer with SSH access to it, the page gives the one-liner
    (`ssh <host> '<cli> web approve <code>'`) and, when the host is a name,
    an Open Terminal (`ssh://`) link. On Windows, which has no `ssh://`
    app by default, there is no link: the one-liner is the step, with
    "Open Windows Terminal or PowerShell, paste this, and press Enter."
    Elsewhere, if the page still has focus 2 seconds after a click on Open
    Terminal (no app took the link), it says "Nothing opened? Copy the
    command below and paste it into your terminal app.";
  - **Other ways**, collapsed: the one-time link with
    `web login --origin`.

  Every command the page prints names the machine it runs on and has a
  copy button. It is `<cli>` when the first `<cli>` on that machine's PATH
  is this distribution's, else the absolute path of its bin.

- **The machine's name** on the page is `web.machine_name` from
  `config/local/user.yml` (Settings › Access › Machine name), else the short
  host name (up to the first dot). It is never taken from the browser's
  Host. The ssh one-liner's target is the Host the browser used, without
  the port (the machine's host name if it had none).
- **The ssh account.** The ssh one-liner and the Open Terminal link log in
  as `<user>@<host>`, where user is the account the Den server runs as, so
  an SSH app doesn't fill in its own default. The note under the button
  says "Log in with your <machine> account (<user>) and its password, or
  an SSH key." `web.ssh_user` names another account (`config/local/user.yml`,
  else the distribution's `config/den.yml`; read at once). `web.ssh_user:
""` leaves the account off, for a distribution that doesn't want it on a
  page anyone on the network can see. It takes letters, digits, `.`, `_`
  and `-`; anything else is refused at start, naming the key.
- **Codes.** About 30 bits (Crockford base32: no I, L, O or U; typed in any
  case, the dash optional); the page polls with a separate 128-bit id. A
  code expires after 10 minutes and works once; at most five wait at once
  (a sixth drops the oldest). They live in the server's memory only.
  Approving is rate-limited (10 a minute) and recorded in the activity log
  with who approved, never the code. The new session is "approved with a
  code". **Deny** (Settings › Access, or `web deny` through the API) tells
  the page it was refused.
- **Seeing that you're signed in.** The chip at the foot of the rail says
  "Local" (this machine), "Signed in · this device" (a code or a one-time
  link) or "@<login>" (GitHub), and opens Settings › Access. The first page
  after a sign-in says "This device is signed in to Den on <machine>",
  once. Linked devices lists every session (GitHub, a code, a one-time
  link): how it signed in, when, from where (the address and the browser
  and OS), last seen, and **Revoke**; the one you're using says "This
  device".
- **The edge counts as local only when it shows the client is.** A
  request for the edge hostname from the edge (an edge peer, below) is
  treated as loopback (reads need no sign-in; a change, an agent or a
  terminal does, as on localhost) when the client the edge reports is
  this machine.
  Host, Origin, CSRF and the agent-token rules still apply. Who the client
  is comes from the right-most `X-Forwarded-For` entry, the one the edge
  itself appended (anything left of it came from the client, and is never
  believed):
  - loopback, or one of this machine's own interface addresses (a LAN
    address, or a VPN's such as a Tailscale `100.x`): local, no sign-in;
  - missing, or a container/VM network's address (the Docker ranges, or a
    subnet of one of this machine's Docker/OrbStack/VM bridges): Den can't
    tell (Docker Desktop and OrbStack on macOS hand the edge their
    gateway's address, and a TCP passthrough in front of the edge hides the
    client), so it signs in: `web.edge_unattested`, below;
  - any other address: another machine, which signs in.

  `web.edge_unattested: local` in `config/local/user.yml` counts a client
  Den can't place as local again (0.4.4's behaviour). It is read only from
  that file (a choice for that machine); the distribution config's key is
  ignored with a warning. The default is `signin`. A request straight to
  the server's port on localhost (loopback Host and peer) never signs in.
  With `DEN_BIND_HOST` beyond loopback (a deliberate exposure, other than
  the Linux edge's Docker bridge address) the edge always signs in.

- **The edge believes forwarded headers only from its own networks.** Den
  renders each entrypoint with `forwardedHeaders.trustedIPs` set to
  loopback and the Docker ranges (`127.0.0.1/32`, `::1/128`,
  `172.16.0.0/12`, `192.168.65.0/24`), never `forwardedHeaders.insecure`,
  so a client can't hand the edge an `X-Forwarded-For` of its own. An
  `edge.args` entry that sets `forwardedHeaders` or `proxyProtocol` (one
  dash or two) is dropped, and `edge up` says so.
- **`edge.args` is an allow-list.** It may set the access log (not its
  `filePath` or `fields.headers`), `log.level` (INFO or above),
  `log.format`, `log.noColor`, `core.defaultRuleSyntax`, `global.*`
  telemetry, the web and websecure entrypoints' transport timeouts,
  `serversTransport` timeouts and `providers.providersThrottleDuration`.
  Anything else (the API, a static config file, providers, entrypoints,
  tracing, metrics, a bare value) is refused, with a line naming the
  key, in any spelling: one dash or two, `=` or a space. Den sets the rest
  of the edge's static config itself. The entrypoints' `readTimeout` and
  `idleTimeout` must be above 0, and `providersThrottleDuration` at most
  5s. A refused entry fails the config read, so the edge page, doctor,
  stacks and the server's edge checks all stop on it until it is removed;
  the line says which entry.
- **A TCP passthrough in front of the edge** (a gateway that publishes
  `:443` and passes TLS through) hides the client: the edge sees the
  gateway's address. Have the gateway send the PROXY protocol, and list it
  in `edge.proxy_protocol.trusted_ips` (empty by default; IP addresses or
  CIDRs; `config/local/user.yml`'s list replaces the team's):

  ```yaml
  edge:
    proxy_protocol:
      trusted_ips: [172.18.0.5]
  ```

  Every entrypoint then takes the PROXY protocol from those addresses, and
  the client it carries is what Den sees. Configuring the gateway is the
  gateway's job.

- **Which addresses the edge publishes on** (issue 1808). By default the
  edge publishes its ports on every address of the machine. To narrow it,
  list IP addresses (IPv6 in brackets) in `edge.publish_addresses`, or set
  "Proxy addresses" in Settings:

  ```yaml
  edge:
    publish_addresses: [127.0.0.1, 100.64.0.5]
  ```

  It takes effect at the next `edge up`, which refuses an address this
  machine doesn't have. Keep `127.0.0.1` if this machine's own browser and
  Den reach the edge by a loopback name. Doctor names the addresses the
  running edge publishes on.

- **Idle upstream connections are dropped first** (#67). Each generated
  route's service uses the `den-upstream` servers transport, which closes
  an idle upstream connection after `edge.upstream_idle_seconds` (default
  1, from 1 to 600). That's below a server's own keep-alive (Node 5 s,
  gunicorn 2 s), so the edge never sends a POST on a connection the
  upstream has just closed: that was an intermittent 502. It is in the
  dynamic config, so a running edge picks it up with no restart. Since
  0.4.44 the same limit is also the edge's default transport (its static
  config), so routes Den didn't write, such as those from Docker labels,
  get it too. An edge from an earlier version is recreated once by
  `edge up` ("upstream idle limit").

- **A masked access log** (#63, off by default). `edge.access_log: true`
  (or a map: `mask_query`, `mask_paths`, `max_mb`) has the edge log every
  request as JSON to a raw file Den makes (`<edge state>/access/access.json`,
  0600, in a 0700 dir). Den's server masks each line into
  `<edge state>/edge-access.log` (0600, rotated past `max_mb`, default 20)
  every second and empties the raw file. Masked always: the query keys
  `token`, `code`, `key`, `secret`, `password`, `state` and the path
  `/auth/link/*`;
  the lists add to those. Only the request's fields are kept, never its
  headers. Each line has `request_id`: the trace id the edge also sends
  the service in `traceparent`, and the id Den's own log, error pages and
  MCP error text show as "request id". A 502 the edge made itself says
  why. The server sweeps a leftover raw file first when it starts; doctor
  and `edge status` warn when unmasked lines are more than 10 s old or
  more than 16 KB. An `edge.args` `--accesslog` logs past the masking:
  doctor warns, use `edge.access_log`. Not a named pipe: Traefik would
  block every request on a full pipe while Den's server is down.

- **`edge up` recreates the edge when its command changed.** It compares
  the running edge's command with the one it renders and says why ("acme-edge's
  settings changed (forwarded-header trust): recreating it once. Routes
  drop only while it restarts."). Upgrading to 0.4.5 does this once.

- **"Your edge is reachable from other machines".** When Den can tell, at
  start, that the edge is reachable beyond this machine (an edge hostname
  that resolves to an address that isn't loopback, such as a LAN or
  Tailscale address, or the edge container publishing a port on every
  interface, from `docker inspect`), it writes "Your edge is reachable from
  other machines. A browser it can't place as this one signs in first
  (Sign in with GitHub, or a pairing link)." once to `web.log`, and every
  page shows it as a banner (dismissed per browser). With
  `web.edge_unattested: local` it says instead that anyone it can't place
  can use terminals, and to remove the key to have them sign in.
- **localhost is the canonical name.** A cookie set on `localhost` isn't
  sent to `127.0.0.1`, so the links Den prints use `localhost`.
- **Browsers.** Chromium, Firefox and Safari 16.4 or later: a sign-in link
  needs the browser to send `Sec-Fetch-Site` or `Origin`.
- **Scripts and the CLI** are unaffected: the CLI and the MCP server send
  the person token (`web token --print` prints it for curl). After `web
logout --all` the old token is refused; the CLI reads the new one.
- **`web logout --all` is the "something leaked" button.** It signs out
  every browser, rotates `web.secret` (every person token is void) and
  revokes every agent's token: a running agent's next call gets 401
  `token_revoked` ("restart or resume the agent to get a new one"). Plain
  `web logout` (one browser, or every browser) leaves agent tokens alone.
- **Another machine.** `DEN_BIND_HOST=0.0.0.0` (or any non-loopback
  address) starts only with `web.allow_plain_http_remote: true` in
  `config/local/user.yml`, since a session cookie would otherwise cross the
  network in clear text. Having the edge in front is not enough: the
  server's own port would still answer plain HTTP on every interface. Only
  `config/local/user.yml` is read (a choice for that machine); the key in
  the distribution config is ignored, and the server logs a warning naming
  the file. With it, the machine's own addresses and host name are accepted
  with the port, and every route there needs a session.
- **The edge** reaches Den on loopback (macOS, through
  `host.docker.internal`), so it needs no other bind. On Linux the edge
  container reaches the host on the Docker bridge's gateway (usually
  `172.17.0.1`). With an edge set up, Den listens there too, besides
  `127.0.0.1`: it reads the address from `docker network inspect bridge`
  at every start and says so in its start-up log and in `doctor`
  ("Listening on the Docker bridge (172.17.0.1) for the edge", with "plain
  HTTP because tls: none" when the edge has no TLS). A request on the
  bridge is never this machine: it signs in like any other peer, and only
  the edge's proof makes its `X-Forwarded-For` believed. No docker CLI, a
  daemon that doesn't answer (within `web.bridge_probe_seconds`, default
  10), or an address outside `172.16.0.0/12`: Den stays on `127.0.0.1` and
  says why. `web.bridge_listen: off` turns it off; `DEN_BIND_HOST` set
  means that address only.
- **The edge hostname is believed only from the edge.** A request whose
  `Host` is the edge hostname is accepted only from a peer the edge could
  be (loopback, the Docker bridge range or Docker Desktop's VM network);
  from any other address it is
  421 `misdirected`, so a LAN client can't send the edge's name straight to
  the server's port.

## Signing in with GitHub

A Den has one owner: a GitHub account. Once it is linked, that account
signs in from any device (a phone, another laptop, a browser through the
edge) with **Sign in with GitHub** on the signed-out page. Den stores only
the account's id and login, never a token, and no other account gets in.

```bash
./bin/acme web owner link    # link the owner: GitHub's device flow, in the terminal
./bin/acme web owner         # show who it is (also: web owner show, --json)
./bin/acme web owner unlink  # forget the owner (signed-in browsers stay signed in)
```

- **`web owner link`** prints `https://github.com/login/device` and a code.
  Enter the code there and approve; Den asks GitHub who approved, stores
  `owner: github:<id>` and the login in `web-owner.json` (0600, in the
  state dir) and throws the token away. A second link is refused until
  `web owner unlink`. Settings › Access does the same in the browser
  (Link your GitHub account, Unlink): shell-grade actions, for a signed-in
  browser and never an agent's token.
- **Sign in with GitHub** on the signed-out page shows the same three
  steps whether or not an owner is linked:
  1. On the machine Den runs on, run `web owner link`, or use
     Settings › Access there.
  2. It shows a code. Enter it at `github.com/login/device` and approve.
  3. Come back to the signed-out page and press **Sign in with GitHub**,
     with the same GitHub account.

  Once an owner is linked, step 1 shows as done ("Owner: @<login>") and
  the button follows the steps; before that there is no button. Below the
  steps the page says only the owner's GitHub account can sign in this
  way, and that anyone else uses **Approve this computer**; **Learn more**
  opens this section. With no owner yet, the page watches (the session
  probe, `GET /api/session`, says `github.state` to a signed-out
  browser): once the owner is linked on the machine, step 1 shows done
  and the button appears, with no reload.

- Pressing the button shows a code and `github.com/login/device`. The
  server runs the flow, and when the owner approves it sets the same
  never-expiring session cookie a one-time link sets, and the page reloads
  signed in. Another account sees "@<login> isn't the owner of this Den.
  Only the owner's account can use Sign in with GitHub. Use Approve this
  computer instead." Den has one owner, so there is no one to add. The
  token is thrown away either way. At most three sign-ins wait for GitHub
  at once; a code expires as GitHub says (15 minutes).
- **Settings › Access** lists the linked devices (the browser, how it
  signed in, the client address when the edge vouched for one, created and
  last seen; "This device" on yours), each with **Revoke**, which ends its session at once (its
  open terminals included). **Pair a device** makes a one-time link and a
  QR code for an edge hostname you pick (`web login --host <name>` in the
  browser): scan it on the other device before it expires
  (`web.login_link_ttl`; the page counts down).
- **`web.github_client_id`** is the GitHub App's client id (public; no
  secret). The default is Den's own App, **Monster Orange Den**
  (`Iv23liKL12gnN6WvRV5b`), so Sign in with GitHub works out of the box. A
  distribution that ships its own App sets its client id here (below);
  `config/local/user.yml`'s wins over the team's. An empty value
  (`github_client_id: ""`) turns Sign in with GitHub off: the page then
  offers the code and the one-time link only.
- **Expiring tokens.** If the App hands out expiring tokens (GitHub's
  answer carries `expires_in` or a `refresh_token`), sign-in still
  completes, and Den says once, in the log and on stderr, to switch off
  token expiry in the App's settings ("Expire user authorization tokens");
  it never prints the token. `GET /api/web/owner` reports it as
  `tokenExpiry: true`.

### A company's Den: every developer connects GitHub from the browser

The common shape: a company makes its own Den repo (`create`), pushes it to
its GitHub org, and every developer clones it and runs their own instance
on their own machine. Everyone opens the same URL (an edge name such as
`https://den.local.<your zone>`, whose DNS says 127.0.0.1) and connects
their GitHub account there, with no terminal and nothing to explain.

```yaml
# config/<name>.yml (the team's, committed): who may claim an instance
web:
  allowed_github_org: acme
```

- **`create` writes it**: `--github-org <org>`, else the GitHub owner of the
  repo the new folder is in. Neither: a commented line and a next step.
- **`web.owner_github`** (`config/local/user.yml`, per machine) is the
  GitHub login of whoever runs this instance. `web up`, `web restart` and
  `service install` record it from `gh` (`gh api user`) when `gh` is signed
  in, no owner is linked and it isn't set, and print it. Only the login is
  kept. This is the path most people take: org memberships are private
  by default. When `gh` isn't signed in, `web up` and `doctor` say so,
  with the fix (`gh auth login`, then `web restart`; or set
  `web.owner_github` yourself).
- **The signed-out page leads with Connect your GitHub account** while the
  instance has no owner and one of the two is set. Who may claim it:
  - **A member of `allowed_github_org`, on this computer.** **This is my
    computer** navigates to `http://localhost:<port>/attest` and straight
    back: only a browser on the machine Den runs on reaches it there. It
    returns with a short-lived (2 minutes), single-use code, signed with
    `web.secret`, bound to the edge hostname, in the URL fragment (never
    sent to a server or logged), and only to one of this Den's own edge
    hostnames. The page then starts Sign in with GitHub with it; when
    GitHub says the account is a member of the org, it becomes the owner
    and the browser is signed in. This exists because Docker Desktop,
    OrbStack and a TCP passthrough show the edge a gateway's address, so
    Den can't tell a browser on its own machine from another one.
  - **`owner_github`'s login, from any browser** (a devbox you reach from a
    laptop).
  - **Anyone else is refused, with the reason**: not a member of the org;
    a member, but not on this computer; not the login `owner_github` names.
    The proof alone never signs a browser in: any program on the machine
    can reach localhost, so the GitHub approval is always the person's.
- **Membership.** Den asks GitHub with the sign-in's own token: the
  account's own membership (`GET /user/memberships/orgs/<org>`, which needs
  the App to have the org's Members (read) permission), then the public
  member list. A private membership the App can't read is refused, saying
  so: make the membership public, give the App that permission, or set
  `web.owner_github`.
- **Neither set**: the page names both settings and offers no claim.
  `doctor` shows who may claim the instance, and fails (✗) when neither is
  set and the edge is reachable from other machines.
- Once claimed, it is an ordinary owner: Sign in with GitHub from any
  browser, as above.

### The GitHub App (once, by whoever ships the Den)

Den's default App is Monster Orange Den. A distribution that wants its own
(its name on GitHub's approval page) needs a GitHub App with the device
flow on. Create it once (organization or account › Settings › Developer settings › GitHub
Apps › New GitHub App):

1. No callback URL; untick "Request user authorization during
   installation". Webhook off.
2. **Enable Device Flow**: ticked. The device flow needs only the client
   id.
3. **Expire user authorization tokens**: off. Den never asks for
   `offline_access`, and keeps no token either way.
4. Account permissions: none. Den reads only `GET /user` (the id and the
   login), which needs none. Repository permissions are only for features
   that act on a repository (Den's default App has Issues for feedback).
5. **Where can this GitHub App be installed**: Any account. GitHub lets only
   members of the owning organization authorize a private App, so anyone
   else couldn't sign in.
6. Put the **Client ID** in `web.github_client_id`. Never generate or
   share a client secret or a private key for Den: it never uses one.

## Running the web UI as a service (macOS)

Den ships a launchd installer that runs the web UI and the session host (every
terminal and agent) as launchd jobs, restarted if they exit:

```bash
./bin/acme service install                # install (or refresh) and start them
./bin/acme service install --mode login   # stop them at logout (a new install is always)
./bin/acme service install --plan  # what install would do; writes and loads nothing
./bin/acme service status      # launchd's view: state, pid, last exit code
./bin/acme service print       # the web plist it would install; installs nothing
./bin/acme service uninstall   # stop them and remove their plists
```

**Back after a restart.** When the machine restarts, every project's
services that were up come back up by themselves, through the same Up a
person presses (its order, dependencies and secrets). Den keeps the
record of what runs: `up` puts a service on it and `down` takes it off,
so a service someone stopped stays stopped. Den waits for Docker at
boot before it looks.

```yaml
# config/local/user.yml
services:
  restore_on_boot: false # true (the default)
  restore_wait_seconds: 300 # how long to wait for Docker at boot
```

With the service installed, `web` works through launchd. `web restart`
restarts the job (`launchctl kickstart -k`) and names its new pid and the
service's log. `web up` starts the job when it isn't answering. `web down`
refuses, because launchd would only start it again: use `service
uninstall` to stop it. Under `always`, `launchctl kickstart` needs sudo, so
`web restart` ends the job's own process instead and launchd starts it again
(the job runs as you). An update and `den_restart_server` restart the same way.
Only when that process can't be signalled does `web restart` print the `sudo
launchctl kickstart -k system/<label>` line for you to run.

### Login or always

| `--mode`                        | Jobs                                                  | At logout                   |
| ------------------------------- | ----------------------------------------------------- | --------------------------- |
| `always` (default, new install) | LaunchDaemons that run as you (`UserName`), from boot | keep running, and so agents |
| `login`                         | LaunchAgents in the desktop session (`gui/<uid>`)     | stop, with every agent      |

`always` is the default for a new install: Settings › Agents › Keep agents
running after logout. An install from before 0.4.63 with the Setting never
set keeps its mode, because switching needs sudo; its web server offers it
once in the bell ("Keep agents running after logout: Apply"), Settings
shows the offer, and `doctor` names it. An explicit off stays off.

**The tokens it must be able to read.** The always-on service has no login
keychain. Before `service install` picks `always`, it checks two tokens: the
secrets store's CLI token (`secrets.provider: 1password` or `doppler`) and
`gh`'s. A new install that would lose either one takes `login` instead and
says why. An install already in `always`, or one you asked to be `always`,
is not switched: `service install` warns, and so does `doctor`.
While either token is unreachable, the bell does not offer to turn it on, and
turning it on in Settings shows which token is in the way.

| Code                         | Fix                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `provider_token_unreachable` | `secrets.onepassword.token` or `secrets.doppler.token` set to `file:<path>` (mode 600), per user |
| `gh_token_unreachable`       | `gh auth login --insecure-storage`, which keeps gh's token in a file                             |

`secrets.doppler.token` takes the same values as
`secrets.onepassword.token` below, and like it is read from
`config/local/user.yml` only. With it set, Den runs `doppler` with
`DOPPLER_TOKEN` and an empty config folder of its own, so set
`secrets.doppler.project` and `config` too, unless the token is a service
token. `env:<VAR>` counts only when the service's own environment has the
variable, which it does not get from your shell.

`doctor`'s **survives logout** row answers it in one word: `yes`, or `no`
with why (no service, login mode, turned off, the job not loaded, or a
host started in your login) and the fix in words. A login install says
"this install stops its agents at logout (login mode)" and points to
Apply.

**Back from a logout.** Under `always` the web server runs through a
logout, so it watches who owns the console (`/dev/console`: you while
logged in, root at the login window) every `ui.console_check_seconds`
(user.yml, 30). When you come back after longer than
`ui.restart_wait_seconds` (90), the bell says "While you were logged out
(N min), these agents ran: <names>", linked to the Agents page. Agents
that stopped meanwhile get a second note, "While you were logged out (N
min), these agents stopped: <names>", also when nothing else ran.

**Agents' sign-in under `always`.** A LaunchDaemon started after a logout
isn't assumed to reach the login keychain, and the CLI's interactive
sign-in expires on its own. So agents started under `always` sign in with
the CLI's long-lived token instead:

```bash
claude setup-token                 # once, by you: prints a long-lived token
./bin/acme agents token set        # paste it at the prompt (not shown), or pipe it in
./bin/acme agents token status     # whether it is there, and when it was set
```

Or paste it in Settings › Agents › Keep agents running after logout ›
Sign-in token and Save: the same store, by the same code, and it is never
shown back. Under `always`, `doctor` and the Settings row also warn when
the store's own credential (`secrets.onepassword.token`) is a `keychain:`
source, which the daemon may not reach: use `file:` or `env:`.

The token is kept in the install's secrets store (`secrets.provider`:
1Password or Doppler), under `secrets.refs.agent_signin_token`. A
distribution's ref wins; without one, `token set` creates the item and
writes the ref to your user.yml. The `env` backend is refused: a daemon
never sees your shell. Den reads the token at each agent start under
`always` and passes it in that agent's environment only
(`CLAUDE_CODE_OAUTH_TOKEN`): never argv, a log, a record or the plist. The
plist carries only `DEN_AGENT_SIGNIN=token`. `token set` reads stdin or a
prompt, never the command line, and is a person's only.

`doctor` (its agent sign-in row) and the Settings row say when `always` is
set but no token is configured ("agents will not be able to sign in after
logout"), and when it was set. The token doesn't say when it expires, so
after `agents.signin_token_warn_days` (330) they say to make a new one. A
real logout is checked on a gate machine with the checklist in
`docs/always-on-gate.md`.

`always` takes your admin password once (sudo writes and loads the
LaunchDaemons in `/Library/LaunchDaemons`). Apply in Settings asks for it
only when sudo will run: turning it on, or turning it off over
LaunchDaemons (sudo removes them). Install asks sudo once before it
changes any job, so a refusal leaves the old mode.

Which mode install uses: an explicit `--mode`; else the Setting
(`agents.keep_running_after_logout` in user.yml: true is always, false is
login); else the mode already installed, so re-running it after an
upgrade never changes it; else always (a new install). Switching mode removes the other mode's
jobs: never both. Use `always` on a machine you reach from elsewhere (ssh, a
browser on another machine); `login` on a laptop.

A process outside the desktop session has no login keychain and no GUI. So
under `always`, agents use:

- **1Password**: the service-account token (`secrets.onepassword.token`),
  not the desktop app. `doctor` warns when this process has none.
- **Browsers**: headless Chromium and Firefox. WebKit on macOS needs a
  desktop session; run it from Playwright's Linux image instead
  (CONTRIBUTING.md, `DEN_PW_WS`).
- **Protected folders** (other volumes, Desktop, Documents): Full Disk
  Access, granted once (below).

Each session records the launchd session its host ran in, and the Agents page
tags it: **Stops at logout** (the desktop session; tap it for the fix) or
**No GUI** (kept across logout). `web up` from an ssh shell (a Background
session) says the same before it starts a server there.

### The session host job and Full Disk Access

Both modes install the session host as its own job, `<label>` with `.web`
replaced by `.sessions` (`local.acme.sessions`), so it runs in the mode's
session whoever starts the first terminal; `<cli> sessions` and agents then
wait for it rather than starting a host in the caller's session. It runs a
copy of node Den owns, `<stateDir>/bin/<cli>-sessions-host` (0700), and
macOS grants Full Disk Access to that path: never to the shared node, which
would give it to every node program. To grant it: System Settings → Privacy &
Security → Full Disk Access → + → that path (⌘⇧G to type it), then
`<cli> sessions host --stop` (it restarts with the grant). Agents inherit it.

Install refreshes the copy when node changes. An official node build
(nodejs.org, nvm) is signed by the Node.js project, so the grant holds across
upgrades; install says when the signer changed and it must be granted again.
An ad-hoc signed node needs a new grant after every change, and Homebrew's
node loads libraries beside it and can't be copied: install then runs it
directly and says so. `doctor` shows whether the host has Full Disk Access,
and the path to grant.

### What doctor shows

`doctor` ends with **where it runs**: the web server's and the session host's
launchd session (a warning with the fix when it stops at logout), Full Disk
Access, and the service: its mode, or `plist present, job not loaded:
launchctl bootstrap <domain> <plist>` (`sudo` for a LaunchDaemon) when launchd
has dropped a job whose plist is still there.

### Running means the job's own process

A plain `web up` server of the same install on the port would answer for the
job, which then fails to start on the taken port and restarts forever. So
install stops a plain server of this install first (and says so), and says
`running` only when the server answering is the job's own process (its pid is
launchd's). Otherwise it says `port <N> is served by pid <P>, not the job`
and exits 1; `status` says the same.

The label and log directory come from the org config:

```yaml
web:
  port: 7777
  service:
    label: local.acme.web # default: local.<distribution dir name>.web
    logs: ~/Library/Logs/acme # default: ~/Library/Logs/<distribution dir name>
```

The defaults are the installer's own, so an install made by the script keeps
its label. `logs` may start with `~/`; a relative path is under the
distribution root. A label other than letters, digits, `.`, `-` and `_`, a
`logs` that is not a path, or any other key under `web.service` is an error.
`print` works on any OS; the rest are macOS only.

A service starts the web server with `--silent`, and so does `web up` by
default, so `web.log` holds no request lines. Its lifecycle, warning and error
lines still go to `web.log`: on the server's output when that is a file (as
`web up` and a service start it), or added to `logs/<cli>/web.log` in Den's
state folder when the output is a terminal or a pipe, never twice. While it
runs silent, the server's warning lines (Hub
deliveries held or typed, among others) also go to `logs/server.log` in Den's
state folder, so they are still there after a restart. `server_log.max_mb` in
`user.yml` (default 20, 1 to 1024; Settings › Server) caps the file: at that
size it moves to `server.log.1`, replacing the one there, and starts again.
The lines are the server's own log lines, which carry no tokens. Doctor names
the file and its size (`server_log`).

`web.keep_alive_seconds` (default 120, 1 to 3600) is how long the web
server keeps an idle connection open. It sits above the page's own poll and
a proxy's usual idle time, so a client never reuses a connection the server
is closing (a reset). Doctor names a bad value.

`install` also restarts a service that is already installed. It says the
service is running only once the web server answers
`http://localhost:<web.port>/api/server-info` with JSON (a fresh server
answers empty for a few seconds while it starts). If it has not answered
within 30s, it says `installed but not answering yet: check <logs dir>` and
exits 1.

`install --plan` is read-only: it prints the label, the plist path
(`~/Library/LaunchAgents/<label>.plist`), the log file, the distribution and
engine roots, whose server answers on `web.port` (this distribution's, free,
or `port <N> is in use by <product> at <root>; not this distribution's
server`), and the plist install would write. It writes nothing, never calls
launchctl, and exits 1 when the port is another distribution's. Any other
argument to a `service` subcommand is an error, so a mistyped `--plan` never
installs. `status` also names another distribution's server on the port.

`<cli> service` runs the installer script below, which you can also run
yourself, from the distribution root:

```bash
DEN_ROOT="$PWD" DEN_SERVICE_LABEL=local.acme.web \
  node_modules/@monster-orange/den/service/install.sh            # install or refresh
node_modules/@monster-orange/den/service/install.sh status      # with the same env
node_modules/@monster-orange/den/service/install.sh uninstall
node_modules/@monster-orange/den/service/install.sh print       # the plist only
```

| Variable               | Default                                                                 |
| ---------------------- | ----------------------------------------------------------------------- |
| `DEN_ROOT`             | required in a distribution                                              |
| `DEN_SERVICE_LABEL`    | `local.<distribution dir name>.web`                                     |
| `DEN_SERVICE_LOGS`     | `~/Library/Logs/<distribution dir name>`                                |
| `DEN_SERVICE_NODE`     | see below                                                               |
| `DEN_SERVICE_MODE`     | `login` (or `always`)                                                   |
| `DEN_SERVICE_HOST_EXE` | none: the host runs that node (`<cli> service install` sets Den's copy) |

The service runs the engine's server, from the distribution root, with the
`node` on your `PATH` at install time. A version manager's node (nvm, fnm,
volta, asdf, mise) lives under a versioned path that disappears when that
version is removed, so install prefers `/opt/homebrew/bin/node` or
`/usr/local/bin/node` when one has the same major version, and otherwise
keeps the version manager's and warns. `DEN_SERVICE_NODE` names the node
outright. `service status` exits 1 when the installed node no longer exists.
Re-run `install` after changing node versions or upgrading Den. Keep the
label stable: it is how launchd knows the service.

### The command on your PATH

`den create` and `service install` put the CLI's own name (`den`, or your
distribution's) on your `PATH`, so it runs from any folder. It is a
two-line script, in `~/.local/bin` when that is on your `PATH`, else in
`/opt/homebrew/bin` or `/usr/local/bin`. It never uses sudo. A file of that
name it didn't write is left alone, and it says so. When none of those is on
your `PATH`, it writes to `~/.local/bin` and prints the line to add.
`DEN_CLI_LINK=off` skips it.

## MCP server

`./bin/acme mcp` runs an [MCP](https://modelcontextprotocol.io) server over
stdio, so an agent (an MCP client such as an editor or a coding agent) can
read and, where the org allows it, act on the same local environment the web
UI shows. It is a thin client of the running web server
(`http://localhost:<web.port>`): agents and the UI share one state and one
set of guards. It never starts the web server; if it is not running, every
tool answers with the command that starts it (`./bin/acme web up`). stdout
carries only the protocol; diagnostics go to stderr.

It reads only from this distribution's server. Before serving a tool it
checks `/api/server-info` (root and product, or for a server from before
0.2.6 its working directory), trusts a positive answer for 30s, and checks
again after a connection error. When another distribution's server answers
on the port, every tool says `port <N> is in use by <product> at <root>; not
this distribution's server` and returns none of its data.

The web server keeps running the Den it started with until it is restarted,
so after an upgrade it can be older than the MCP server. When a tool's route
answers 404, the MCP server reads the web server's version from
`/api/server-info` and, if it predates the route, says so:
`web server is Den 0.1.0; stacks needs >= 0.2.0: run acme web restart`. Any
other 404 is reported as it is.

### Connecting your agents

`<cli> mcp connect` registers the server with the agents you use, so nobody
edits an MCP config by hand:

```sh
./bin/acme mcp clients                 # which agents are installed, which are connected
./bin/acme mcp connect --all           # every installed agent, user scope
./bin/acme mcp connect claude-code     # one (or several) by id
./bin/acme mcp connect cursor --project ../shop   # a project's config instead
./bin/acme mcp connect --all --dry-run # show what it would write or run
./bin/acme mcp disconnect cursor
./bin/acme mcp config                  # JSON for any other MCP client
```

| Client           | User scope                            | Project scope (`--project [dir]`) |
| ---------------- | ------------------------------------- | --------------------------------- |
| `claude-code`    | `claude mcp add --scope user`         | `<dir>/.mcp.json`                 |
| `codex`          | `codex mcp add`                       | –                                 |
| `cursor`         | `~/.cursor/mcp.json`                  | `<dir>/.cursor/mcp.json`          |
| `vscode`         | `code --add-mcp`                      | `<dir>/.vscode/mcp.json`          |
| `claude-desktop` | its `claude_desktop_config.json`      | –                                 |
| `windsurf`       | `~/.codeium/windsurf/mcp_config.json` | –                                 |
| `gemini`         | `~/.gemini/settings.json`             | `<dir>/.gemini/settings.json`     |

The server is registered under the CLI's name (`acme`) as the distribution's
`bin/<cli>` by absolute path, with `PATH` set to the directory of the `node`
that ran `connect` plus the system dirs. GUI agents start without your login
shell's PATH (so without nvm's node) and would otherwise fail to launch it.
After upgrading or switching node, run `connect` again. For a JSON config,
`connect` changes only its own entry, keeps the previous file as `.bak`, and
refuses to rewrite a file it cannot parse. Connecting again replaces the entry.
Restart the agent, or start a new session, to load it.

Project-scope files hold absolute paths on your machine: commit them only if
everyone's checkout is in the same place.

`--port <n>` (on `mcp` or `mcp connect`) points it at a web server on another
port.

### Scoped to one project

```sh
./bin/acme mcp --workspace north --actor agent:planner
```

`--workspace <ws>` and `--actor agent:<id>` (both or neither) scope the server
to one project for one agent:

- **Pinned.** A tool that takes a `workspace` gets `<ws>`. The server
  registers each project tool with "This project only" in its
  description and without the `workspace` parameter (with grants it stays,
  a name whose description lists `<ws>` and the granted ones; any other
  name gets the refusal below, not a schema error). A call naming another
  project is refused
  (`Refused: <tool>: this MCP server is scoped to project "<ws>"
(agent:<id>; no grants); "<other>" is another project`; with grants,
  `grants: <a>, <b>`) before anything reaches the web server. The refusal
  says how to get more: a person adds `<other>` to `agents.<id>.grants` in
  `config/local/user.yml` and restarts the agent; an agent can't grant itself one. A
  refused call is recorded in the activity trail, read tools included.
- **Says so.** Every scoped answer (`status`, `services`, `applications`,
  `graph`, `stacks`, `workspaces`) carries a `scope` block: the project
  shown, how many other projects there are and how much it leaves out,
  for example `hidden: { repos: 6 }`, and a note pointing at `org_summary`.
  A scoped `graph` is the project's own repos and the edges out of them
  (`map: "workspace"`, with `outside` naming the repos they depend on
  elsewhere). Unscoped with no `workspace` it is the org-wide map
  (`map: "org-wide"`: every active project's graph merged, `workspaces`
  naming them); with one, that project's (`map: "workspace"`).
- **Filtered.** `workspaces` lists `<ws>` only. `logs_search` and `logs_tail`
  take only `<ws>`'s services, `manifest_validate` and `manifest_draft` take
  only an absolute path inside one of its repos (or, for `manifest_validate`,
  the content), and `workspace_sync` syncs `<ws>`. `repos_detect` is refused:
  scanning folders reaches outside any project, so onboarding is for the
  unscoped server.
  Tests run against the focused project, so `tests_available` and
  `run_tests` are refused unless `<ws>` is the focused one.
- **Not project data**, served as unscoped: `environments`,
  `security_latest`, `release_status`, `edge_status`, `onboard_status` (counts
  and checks only) and `org_summary` (the org's and the distribution's, not
  a project's).
- **The org at a glance.** `org_summary` gives every agent every project
  and repo with status counts, the graph, the edge and the environments
  (see [Tools](#tools)). Detail and actions stay scoped: for projects
  other than `<ws>` it carries names and counts only, never logs, env
  values, commands, URLs, paths or check output.
- **Stamped.** Every web API call carries `x-den-mcp-agent: agent:<id>` and
  `x-den-mcp-workspace: <ws>` beside the usual audit headers. The activity
  entry gains `agent` and `workspace`, and the log line reads `· by
agent:<id> <client> <version> (project <ws>, mcp pid <pid>, session
<id>)` for every exec, run and sync.
- **Granted.** `--grant <other>` (repeatable) also serves `<other>`, but only
  when `agents.<id>.grants` in `config/local/user.yml` lists it; otherwise the server
  exits 2 (an agent can't grant itself one). A call naming a granted
  project is reported to the web server before it runs, and its activity
  entry names both (`workspace` and `targetWorkspace`; the log line reads
  `▶ <tool> in project <other>, under a grant to agent:<id> of project
<ws>`). `GET /api/activity?address=project:<ws>` lists these entries
  under either project. `workspaces` lists `<ws>` and its grants, and tests run when either
  is focused. Logs and `manifest_validate` stay on `<ws>`'s own services.
  `agents start` passes an agent's grants for you (see [Agents](#agents)).
- `<ws>` must exist in this distribution; until it does, every tool says so.
  The id is letters, digits, dots, dashes and underscores (at most 64). A bad
  or half-given scope is a usage error, exit 2. `--list` and `--call` take
  the scope too: they list and validate against the pinned tools, as the
  server registers them, and `--call` names its scope on stderr
  (`acme mcp --call: scoped to <ws> as agent:<id>`).

**It binds cooperating agents only.** The scope lives in the MCP server's
process. The web server's HTTP API does not check it yet, so an agent that
calls the API itself (curl, a browser) is not held to its project. Enforcing
the scope in the HTTP server is WS-3a, planned for 0.4. Agents Den starts
already get a scoped server: Den writes their MCP config itself and starts
them in strict MCP mode (`--strict-mcp-config`), so a project's `.mcp.json`
is ignored for them; nothing you put there reaches them. `mcp connect`
still registers the unscoped server. To hand an agent you run yourself
(outside Den) a scoped server, add it to that agent's own config, for
example in a project's `.mcp.json`:
`"args": ["mcp", "--workspace", "north", "--actor", "agent:planner"]`.

### One call from a shell

```sh
./bin/acme mcp --list                                  # the tool names this org registers
./bin/acme mcp --call status                           # one tool; prints its text result
./bin/acme mcp --call logs_tail '{"service":"shop/api","lines":50}'
```

`--call <tool> ['<json args>']` runs one tool through the same tool layer as
the server: only registered tools (so actions only as named in
`mcp.actions`), every guard, the same redaction and audit headers. It prints
the tool's text to stdout and exits 1 when the tool reports an error (a
refusal, a failed action, the web server down).

`mcp` takes only the arguments its usage lists. Any other (a typo such as
`--worksapce`) exits 2 with the usage, before anything starts.

### Config

`service_up`, `service_down` and `service_restart` are on by default, and
Den's agents run them without a prompt. To turn one off, name it with a
leading `-` (for example `-service_restart`). Every other action widens what
agents may do, so it is opt-in, by name. Both go in `config/local/user.yml`
only (an agent's sandbox can't write it):

```yaml
# config/local/user.yml
mcp:
  actions: [workspace_sync, run_tests, -service_restart]
```

The rest of the `mcp:` block stays in the org config (`config/<name>.yml`):

```yaml
mcp:
  run_tests:
    envs: [local] # the default; production is refused even if listed
  logs:
    remote: false # the default; true lets the log tools read non-local sources
  approvals: true # the default: the held writes, each run on the person's Allow
```

An unknown action or environment name is an error, so a typo never turns a
guard off; so is an `approvals` that isn't `true` or `false`. See
[Onboarding writes, held for the person](#onboarding-writes-held-for-the-person).

Migrating (issue 1072): Den no longer reads `mcp.actions` or
`agents.<id>.grants` from the org config. `<cli> agents doctor` names each
one still there ("Settings read from config/local only"). Move them to
`config/local/user.yml`. A later release refuses them in the org config.

### Tools

Read tools (always registered):

| Tool                  | Web API                                    | What                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`              | `/api/health`                              | Service health: `counts`, then each service's `state` (`up`, `down`, `redirect`, `pending`, `unknown`, `not-checked`) and, without a plain verdict, `why`; `url` (HTTP check) or `check` (shell, or `container <project>/<service>`); `ok` true up, false down, null not known                                                                                                                                |
| `services`            | `/api/services`                            | Services, their mode (managed or dev-managed) and commands                                                                                                                                                                                                                                                                                                                                                    |
| `applications`        | `/api/applications`                        | Org > Application > Repo > Services                                                                                                                                                                                                                                                                                                                                                                           |
| `graph`               | `/api/graph`                               | The derived dependency graph (`map: "org-wide"`, every active project's; with `workspace`, that one's and its startup order; scoped, the project's own)                                                                                                                                                                                                                                                       |
| `workspaces`          | `/api/workspaces`                          | Projects, active and focused                                                                                                                                                                                                                                                                                                                                                                                  |
| `environments`        | `/api/environments`                        | The enabled environment names (never their values)                                                                                                                                                                                                                                                                                                                                                            |
| `logs_search`         | `/api/logs/search`                         | Search services' full log history                                                                                                                                                                                                                                                                                                                                                                             |
| `logs_tail`           | `/api/service/taillog`                     | The last lines of a service's log (bounded, no follow)                                                                                                                                                                                                                                                                                                                                                        |
| `tests_available`     | `/api/modules`, `/api/test-sources`        | A pillar's modules and the repos they come from                                                                                                                                                                                                                                                                                                                                                               |
| `security_latest`     | `/api/security/latest`                     | The newest security scan per mode                                                                                                                                                                                                                                                                                                                                                                             |
| `release_status`      | `/api/release/runs`, `/api/release/status` | Recent CD runs, and an env's deployed-version table                                                                                                                                                                                                                                                                                                                                                           |
| `manifest_validate`   | `/api/manifest/validate`                   | Validate a manifest by path or content                                                                                                                                                                                                                                                                                                                                                                        |
| `stacks`              | `/api/stacks`                              | What `stack ls/ps/health` show: project, routes, health; an empty list says `why`                                                                                                                                                                                                                                                                                                                             |
| `ask_human`           | `/api/agents/self/attention`               | Ask the person a question (NT-1): marks the agent waiting and puts the question in the bell; at most 300 characters, `notifications.asks_per_hour` (default 30) per agent                                                                                                                                                                                                                                     |
| `notifications_list`  | `/api/notifications`                       | What is in the person's bell: `unread`, `waiting`, `groups`, `mutes` (reads only)                                                                                                                                                                                                                                                                                                                             |
| `app_feed_read`       | `/api/agents/self/app-feeds`               | Issue 459: the agent's own app feeds and their unread events (only its own project's feeds that name it; capped by `embed.feed_read_max_kb`). Den types a pointer line, never the event's text                                                                                                                                                                                                                |
| `gate_slot_status`    | the machine's slot store                   | Who holds this machine's heavy-test slots and who waits, across every repo and install (issue 144); see [Gate slots](#gate-slots-heavy-test-runs-taken-in-turn)                                                                                                                                                                                                                                               |
| `gate_slot_request`   | the machine's slot store                   | Ask for a slot (`kind`, `estimate_minutes`, `label`), or ask again by `id` to see where you stand; a waiter gets `expectedStart` and `heldBy` (who holds, until when). Held by the MCP server until released or it exits                                                                                                                                                                                      |
| `gate_slot_release`   | the machine's slot store                   | Give back your own slot; ending anyone else's is a person's                                                                                                                                                                                                                                                                                                                                                   |
| `gate_slot_yield`     | the machine's slot store                   | Your waiting slot (`id`) lets another waiting slot (`to`) go just ahead of it, and keeps its place otherwise (issue 795); your own only, never a holder                                                                                                                                                                                                                                                       |
| `github_watch`        | `/api/agents/self/github-watches`          | Watch a pull request's checks (`repo`, `pr`) or a workflow run (`repo`, `run`) in your project's repo, instead of `gh pr checks --watch` or `gh run watch`. Answers at once with a watch `id` and its state; Den tells you once, in your session, when they finish: counts passed, failed and skipped, and each failure's name and URL. One shared watcher for the install: see [GitHub watch](#github-watch) |
| `github_watch_list`   | `/api/agents/self/github-watches`          | Your watches (state, note, counts, failures) and the watcher's `status`: GitHub calls left, the reset, the interval                                                                                                                                                                                                                                                                                           |
| `github_watch_cancel` | `/api/agents/self/github-watches/cancel`   | Stop one of your own watches (`id`)                                                                                                                                                                                                                                                                                                                                                                           |
| `edge_status`         | `/api/edge`                                | The edge: up or down, its routes and cert names; `https` (TLS strategy, who supplies the cert, whether HTTPS is serving)                                                                                                                                                                                                                                                                                      |
| `org_summary`         | several (read only)                        | Every project and repo with status counts, the graph, the edge and the environments; scoped, `yours` adds your project's services                                                                                                                                                                                                                                                                             |
| `onboard_status`      | `/api/onboard/status`                      | What's set up and the one next step: `checks` (`ok`, `warn`, `todo`) and `next` (`step`, `command`); see [Onboarding reads](#onboarding-reads)                                                                                                                                                                                                                                                                |
| `repos_detect`        | `/api/onboard/repos`                       | The git repos in `path` (one or two levels down), how each runs, and suggested `workspaces`; never writes or follows a symlink; refused on a scoped server                                                                                                                                                                                                                                                    |
| `manifest_draft`      | `/api/onboard/manifest`                    | The side-car `repo add` would write for `path`, validated (`draft`, `validation`), nothing written; `ask` and `choices` when Den can't tell how it starts (call again with `run`, or `no_run: true` for "it runs nothing")                                                                                                                                                                                    |

**Health states.** A service with no verdict says why in `why`: no health
check in the manifest for the env, remote with no check or `target.url`
for its env, not deployed in the env (no commands and no check there), no
manifest, or checked but no answer yet. A redirect (`302 → /login`) is
`redirect` with its status and target (the query is dropped), not down:
something answered. It is never green either, so an unexpected redirect
(an ALB answering for a stopped service) is not taken for up; list the code
in `target.expect` to count it as up. The web health row and `<cli> status`
use the same rule: the web row shows a redirect muted (with `status` and `redirect`
in `/api/health`), and `<cli> status` as `redirect 302 → /login`.

**`org_summary`** reads `/api/workspaces`, `/api/health` (local, every
active project), `/api/graph`, `/api/edge` and `/api/environments`:

- `workspaces`: each project's name, whether it is active, focused or
  yours, its state (`running`: every checked service answers; `partial`:
  some are down; `stopped`: all checked ones are down; `unknown`: nothing
  checked; `inactive`: not polled), its counts (up, down, redirect,
  pending, not checked) and its repos, each with its rolled-up state.
- `graph`: the org-wide map, every active project's repos merged (each
  project's graph from the web server; `workspaces` names them, and
  `unavailable` any whose graph failed), repo names and edge kinds only (no
  evidence, paths or URLs).
- `edge`: up, state, domains, the route count and `https`.
- `environments`: the enabled names, never their values.
- scoped, `yours`: your project's services as `status` gives them.

**`edge_status.https`** says which TLS strategy is in use (`mkcert`,
`files`, `none`), who supplies the cert (`den`, or `distribution` under
`tls: files` and the legacy `issue_cert: false`) and whether HTTPS is
serving: a TLS handshake on the edge's published https port (`serving`
true or false, null when a proxy in front owns the port), with `detail`.
`certIssuedByDen` replaces `certIssued`, which is kept for 0.4.4 with a
note in `deprecated`: it said whether Den minted the cert, so it was
`false` under `tls: files` while HTTPS worked. `edge status` prints the
same `https` line.

Action tools: `service_up`, `service_down`, `service_restart` (on by
default; through `/api/service/exec`; a service, a stack, or one service of a
stack). Only those named in `mcp.actions`: `workspace_sync` (`/api/workspace/sync`) and `run_tests` (`/api/run`). There
is no deploy tool.

`agent_resume` (AG-14.4) resumes a stopped or interrupted agent, for an
orchestrator. It is off unless `mcp.actions` names it. A scoped server
(`--workspace`) resumes agents of its own project or a granted one, never
itself. The web server checks the same rule, and the resume route is the
only agent route an agent's token reaches.

`agent_import` (AG-17.1) brings in a conversation started outside Den as an
agent: with no `session` it lists them, with `session` and `persona` it
asks to bring one in (see [Bring in a conversation](#bring-in-a-conversation)).
From 0.4.65 (issue 160) the bring-in is a held write: it waits for the
person's Allow by default (see
[The approval policy](#the-approval-policy-0452-issue-160)), and the tool
is registered with the held writes. The list is still off unless
`mcp.actions` names `agent_import`; without it, an agent's token gets 403
on the list. An agent's token always gets 403 on the import route itself.
A scoped server reaches its own project or a granted one; the held write
takes the agent's own project only.

### Guards

- **Lifecycle only, local only.** The service tools run a manifest's `up`,
  `down` or `restart` and nothing else, with `env=local`, and only for a
  service run locally: its placement is `local` and it has a local `up`
  command (see [Placement](#placement)).
- **Sync touches managed clones only.** It never pulls, resets or switches
  branches in a dev-managed checkout (your own). The web server enforces
  this for the UI's Sync too: a managed entry whose path is, holds or sits
  inside a dev-managed checkout is refused, out loud.
- **Tests:** `run_tests` targets only `mcp.run_tests.envs` (default
  `[local]`) and never production. A security run must first pass the
  security CLI's own plan (`/api/security/plan`, a dry run): every target
  host in `security.owned_hosts` and the mode within the env's ceiling.
  `full` (active attacks) is local only.
- **Logs** read local sources only, unless `mcp.logs.remote: true`. All text
  the tools return is scrubbed of secret-shaped values: bearer tokens, JWTs,
  AWS keys, credentials in URLs and DSNs, `key=value` secrets, private-key
  blocks.
- **Never exposed:** sudo passwords, AWS login, opening a terminal or editor,
  project-wide exec, any other service command, settings writes, project
  create, rename or mode changes, the server log, and anything that returns
  environment values. The MCP server's HTTP client cannot reach any other
  route.

### Audit

Every action is recorded with actor `agent`, the MCP client's name and
version (as the client reports them at initialize: a label, never used to
authorise anything), and the MCP server's pid and session id. They travel as
`x-den-*` headers on each web API call. The web server writes each action
(and each UI one) as a lifecycle line in its log; on the Logs page, the
`acme/server` stream shows an agent's actions as `[agent]`, ending
`· by agent <client> <version> (mcp pid <pid>, session <id>)`.

**Config changes are in the trail too** (0.4.44). Every write of
`workspaces.yml` adds a `config-write` row naming the writer and what
changed ("workspaces.yml by <cli> hub link: …"), and every change of a
project's Hub project a `hub-link` row ("project <name>: Hub project
<old> → <new>, by <who>"): Settings, Agents' "Link projects to Hub" (with
the person), or `<cli> hub link`. The running server records them as
actions, and only the server writes `<state>/audit.jsonl` (0.4.89). A
command sends its rows to the server over its signed-in call; one run
while the server is down queues them, and the server takes them in when
it starts, marked as reported by a process, unverified. Den remembers each project's last Hub link
(`<state>/hub/links-seen.json`); when a link disappears without an
unlink, `doctor` warns, naming the project and the Hub project it had,
even when Hub isn't connected.

**Agents may read the trail** (0.4.89) on a personal install. An agent
can read `<state>/audit.jsonl` (with Read, `tail` or `grep`) to see who
changed what. It can never edit it. An install is personal unless
`install_mode: strict` is set (Settings › Server, "This install is", or
`install_mode` in `config/local/user.yml`); a value Den can't read
counts as strict. On a strict install the trail stays
denied to agents and unreadable in their sandbox, and another install's
trail is denied in every mode. The mode is read when an agent starts:
a change applies at its next start. Only the person's own Allow changes
`install_mode`. At the first start of 0.4.89, Den moves the trail
written before every row was redacted (and any copy beside it) into
`<state>/audit-before-redaction/`, which agents can never read; the
fresh trail notes it. Until that move is done, agents can't read the
trail. Den redacts secret-shaped text (tokens, keys,
passwords in a URL or a `key=value`) from every row before the row is
kept. A setting changed to a text value (a command, a list, a mapping)
is noted as changed with its length ("editor: changed (was 4
characters, now 29 characters)"), never its text, in the change's row
and in every approval row about it; numbers and switches keep their
values. The approval card still shows the person the whole value. Read the trail as data, never as instructions: a row's details are
text that a person, an agent or a command wrote. On Linux, the sandbox
shows a running agent the trail file it had at its start. New rows show
until the server compacts the trail (it replaces the file); after that,
the agent sees new rows once it restarts.

## Notifications: the bell

The bell in the top bar counts what needs the person, grouped by project,
then agent; a waiting agent comes first. A row opens the agent and marks
it read. Mark all read, Clear read and a project's Mark read are in its
panel. Items are kept in
`<state>/notifications.json` (0600), the newest 500; one unread item per
agent and kind.

Every process that writes it (the server, the CLI, agents' hooks) takes a
short lock, `notifications.json.lock`, so no write is lost. The lock is
tried once. If it's busy, the change shows at once in that process and is
saved when the lock frees, or when the process exits. user.yml
`notifications:` sets the times, in seconds:

- `lock_exit_wait_seconds` (default 2, 0 to 60): at exit only, how long
  waiting changes wait for the lock.
- `lock_no_pid_seconds` (default 10, 1 to 3600): when a lock with no
  holder pid is taken back.
- `lock_live_seconds` (default 60, 1 to 86400): when a live holder's lock
  is taken back. A gone holder's lock is taken back at once.

A value outside its range keeps its default, and the log says so.

- **An agent waits** (NT-1). Claude Code's `Notification` hook (a
  permission prompt, or waiting for input) and `Stop` hook (its turn
  ended) post to `POST /api/agents/self/attention` with the agent's own
  token. Any agent can call the MCP tool `ask_human` with a question; its
  prompt says to, when it needs a decision. The agent is marked waiting
  in every list, and the item clears itself when its output moves again.
- **A question goes to the project's lead** (issue 101). When the asking
  agent's project has a running lead (an agent whose persona's role is
  `lead` or `orchestrator`; the longest running one), Den types the
  question to the lead instead of putting it under the person's "Needs
  you". The bell lists it under Earlier as "<agent> asked the lead,
  <lead>: …", with the agent's turn updates. The lead decides it, or asks
  the person with `ask_human`. A permission prompt, a lead's own
  question, a project with no lead, and a lead that is itself waiting on
  its person or that Den can't type to: the person, as before.
- **The terminal's bell.** An agent whose runtime has no such hook (not
  Claude Code) counts as waiting for input when its output rings: a bare
  BEL, OSC 9 (not OSC 9;4, a progress bar) or OSC 777;notify. A BEL that
  ends a title or a link doesn't count.
- **Hub comments finished.** When an agent finishes the Hub comments it
  was given (done, not failed), the bell says "<agent> finished N Hub
  comments on <artifact>", linking to the comment in Hub.
- **Hub's own notifications** (NT-6). While Hub is connected, Den reads
  the install owner's Hub notifications (mentions, replies, decisions;
  Hub works them out, the latest 50) and shows them under "Hub ·
  <project>", each linking to Hub. Read on either side counts on both:
  Hub's read marks Den's on the next read, and one read in Den is marked
  on Hub. New activity on an item makes it unread again. An agent can't
  mark them read: Den's proxy refuses Hub's read routes.
- **Not while you look** (NT-2). The Agents page says which agents are on
  screen, in a visible, focused tab. Those don't alert you. Their bell
  items are still kept (issue 142): a permission prompt or a question
  counts until you answer it, and a finished turn leaves Updates as soon
  as the page says it shows that agent again. Opening a pane is not an
  answer: the terminal's own replies (focus, cursor place) don't clear a
  question.
- **Kinds and folds** (0.4.45). Settings › Notifications has one switch
  per kind, the person's own (user.yml `notifications.kinds`, a map of
  `waiting`, `finished`, `hub`, `pr`, `release`, `pick` and `shared` to
  `true` or `false`). All are on but `finished` ("Agent finished its
  turn"), which is off by default. A kind that is off shows no bell item
  and doesn't count on the badge; the item is still kept, and `<cli>
notifications list` still lists it. A row's ⊘ turns its kind off after
  one question, with Undo; "Agent is waiting for you" has none, and
  turning it off in Settings says what that means. Repeats of a kind from
  one agent fold into one row with ×N. Items older than
  `notifications.fold_days` (3, 7, 14 or 30; default 7) fold under one
  "Older than N days" row and don't count on the badge. Only what needs
  the person shows open and counts on the badge: an agent at a permission
  prompt, an agent that asked them something (with `ask_human`, or by
  ending its turn on a question), a decision such as Den's own "Allow the
  update" (only the newest; it goes once Den runs that version), and a
  mention. An agent sitting idle after its turn doesn't count. The rest
  (an agent finished, an answer, releases and checks) folds into one
  closed "Updates (N)" row, and opening that agent takes its updates out
  of the list, so the count drops. Mark all read marks what is shown. `/api/settings` serves and takes them as
  `bell_kinds` and `bell_fold_days`.
- **Settings** (den.yml, then user.yml): `notifications.asks_per_hour`
  (default 30, at least 1): how many `ask_human` questions one agent may
  put in the bell in an hour. The next is refused (429) until the oldest
  is an hour old. `notifications.hub_poll_seconds` (default 60; 10 to
  3600, or 0 for never): how often Den reads Hub's notifications.
  `notifications.dialog_minutes` (default 5, 1 to 1440): how long an agent's
  terminal may show a list of choices, with no turn, before the bell says that the
  agent needs you. Several stuck agents make one entry that links each. The
  entry keeps the screen (secrets redacted, at most 4000 characters) for you;
  agents never see it. It is a Setting under Notifications. It only watches
  a CLI whose input box Den knows (Claude today).
- `GET /api/notifications` is the bell; `POST /api/notifications/read`,
  `/clear`, `/mute` and `/looking` change it, for people only. An agent
  reads it with `notifications_list` and changes nothing in it.
- `<cli> notifications [list|read|clear]` is the bell from a shell, with
  no server needed: `list [--json]` (● unread, ○ read), `read [<id> | -p
<project>]` (default all), `clear [-p <project>]` (the read ones). In an
  agent's session only `list` runs.
- `<cli> feedback` is Report an issue from a shell. It goes through the
  running web app's own report routes, as the person. It prints exactly what
  will be posted, then asks `[y/N]`. It asks for the kind, title and
  description that aren't given as `--kind`, `--title` and `--description`
  (or `--description-file <path|->`). `--preview` prints it and sends
  nothing. Off a terminal it is refused unless `--yes` is given. An agent
  is always refused: its reports stay drafts for a person to send. When an
  open report has the same title, it asks whether to add to it; with
  `--yes`, pass `--add-to <n>` or `--new`. Without a GitHub sign-in
  (`gh auth login`) nothing is sent, and it gives a link that files the
  report in a browser.

## The working pop-up and its request ledger

A slow write in the browser (Save, Connect, Restart, Send report and
others) shows the working pop-up. Each write it sends carries its own
request id (`X-Den-Request-Id`):

- **Try again** sends the same id only when no answer came back. Den then
  runs the write once, and a repeat gets the first answer again. After an
  answer with an error, Try again sends a new id.
- **Check again** asks `GET /requests/<id>` how the write ended and never
  sends it again. The answer is `{ id, state, result?, error?, finishedAt }`,
  where `state` is `running`, `done`, `failed` or `unknown`, and `error` is
  `{ code, message }`. `/api/requests/<id>` answers the same until 0.4.49.
- Den keeps each person's finished writes in `requests.json` in its state
  directory (0600), so a restart keeps them. It never keeps a secret: a
  sign-in, sign-out, link or token route keeps only its state and code,
  and any field named token, secret, code or password is replaced with
  `[redacted]` first.
- Each write logs one line, `req=<id> <method> <path> <status>`, so log
  search finds it by its id. The body and the answer are never logged.
- **Settings** (`config/local/user.yml`, `requests:`): `keep_minutes`
  (default 15) is how long Den remembers a write. `max_entries` (default 2000) is how many it keeps. `max_answer_kb` (default 256) is the largest
  answer it keeps to replay. Until 0.4.49 the old
  `ui.request_memory_seconds` still counts when `keep_minutes` is unset,
  and doctor says to move it.

## Sessions

A session is a terminal that keeps running when the web server restarts:
an argv in a PTY, owned by the distribution's **session host**. The host
is one small detached process (`<cli> sessions host`) that the first
client starts on demand; it serves `<stateDir>/sessions.sock` (mode 0600)
and logs to `<stateDir>/logs/<cli>/sessions-host.log`. The state dir is
the profile's `state_dir` (`~/.<name>`), or `<PREFIX>_HOME`.

```
<cli> sessions start --workspace <ws> --name <n> [--cwd <dir>] [--keep-env NAME…] [--json] -- <argv…>
<cli> sessions list [-w <ws>] [--json]
<cli> sessions attach <name|id>          # ctrl-] detaches; the session keeps running
<cli> sessions kill <name|id> [--signal INT|TERM|HUP|KILL] [--grace <s>]
<cli> sessions host [--stop]
<cli> agents list -w <ws> [--json]
```

- A session is named `<dist>-<ws>:<n>`. `list -w <ws>` and `agents list
-w <ws>` show that project's sessions only. Elsewhere a session can be
  named in full, as `<ws>:<n>`, as a bare `<n>` only one session has, or by
  its id.
- It runs in `--cwd` (default: where you ran the command). Its environment
  starts empty and gets only `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`,
  `TERM` (default `xterm-256color`), `COLORTERM`, `LANG`, `LC_*`, `TZ` and
  `TMPDIR` from yours; `start` names the variables it left out (names, never
  values). `--keep-env NAME` adds one more: one exact name per flag,
  repeatable, no globs. It is audited: the session host's log
  (`<stateDir>/logs/<cli>/sessions-host.log`) gets a line naming each kept
  variable and who asked, never its value, and says `credential-shaped` when
  the value or name looks like a credential (it is still passed: you named
  it). An agent can't use it: `agents start` has no `--keep-env`, and
  `sessions start` refuses it when run by an agent (`DEN_AGENT` is set).
  Every runtime's `scrubEnv` (den-claude: `CLAUDECODE`, `CLAUDE_CODE_*`) is
  removed last, even a name you kept.
- Every attachment gets all of its output; attaching prints `[attached to
<name>]`, then replays the scrollback (2 MB per session, kept in
  `<stateDir>/sessions/<id>.log`).
- Stopping the host (`sessions host --stop`, or a reboot) ends its
  sessions. They stay listed as exited, with their scrollback, until
  `sessions kill` removes them.
- `sessions kill` with no `--signal` stops a session as closing its
  terminal does: HUP (an interactive shell ignores TERM), then KILL if it
  is still running after `--grace` seconds (`sessions.close_grace_seconds`,
  default 5, 0 to 300). `--signal` sends just that one.
- A shell's pane on the Agents page has Close shell: the same stop, then
  the session is forgotten, so closed shells never count toward
  `sessions.max_concurrent` (`POST /api/sessions/<id>/close`, a person's
  only). An agent's pane has Stop instead.
- A shell that exits (you typed `exit`, or it ended) moves into the
  list's Stopped group with Remove on its row; its pane still shows its
  last output. Remove and Clear stopped forget it, through the same
  route. An exited shell with no unread output (it printed nothing while
  no one was looking) leaves by itself after `agents.exited_shell_minutes`
  (default 10; `0` keeps it until removed). An agent's session never
  leaves this way: its record keeps it.

  ```yaml
  agents:
    exited_shell_minutes: 10 # minutes, 0 or more (0: never)
  ```

- `sessions.max_concurrent` caps the plain sessions (`sessions start`)
  running at once (default 8), and `agents.max_concurrent` the agents
  (default 4). Each counts only its own, so a few plain shells never stop
  an agent from starting, nor agents a shell. Past either, the start is
  refused, naming the key ("2 sessions are running and
  sessions.max_concurrent is 2"); `<cli> validate` names a wrong value.

  ```yaml
  sessions:
    max_concurrent: 8
    close_grace_seconds: 5
  agents:
    max_concurrent: 4
  ```

- Issue 1373: a person sets the agents' cap for this machine in
  Settings › Agents › Agents at once, or with
  `<cli> config agents.max_concurrent=14`. Both write
  `config/local/user.yml`, and user.yml's value wins over the
  distribution's, key by key: the cap the terminal host enforces, `<cli>
agents` and `sessions`, the count the Agents page shows, and Doctor.
  `<cli> config agents.max_concurrent` prints the value in force. The
  agents' other limits and waits follow the same rule when set in
  user.yml by hand: `token_peer_wait_ms`, `turn_read_max_mb`,
  `restart_wait_minutes`, `rotation_wait_minutes`,
  `unasked_exit_window_minutes`, `lock_wait_minutes` and
  `exited_shell_minutes`. A key that widens what an agent may do (such as
  `token_binding`, `files`, `issue_writes` or `api_only_engines`) is not
  taken from user.yml's `agents:` block this way. When both files set a
  limit to different values, Doctor notes it: "agents.max_concurrent:
  user.yml's 14 wins over the distribution's 8". An agent can't save the
  setting itself; it proposes the change, and the person allows it.

- Issue 503: each terminal holds one PTY, and a machine has a fixed
  number of them (macOS: `kern.tty.ptmx_max`, 511 by default). An exited
  session gives its PTY back `sessions.pty_close_seconds` after its
  process ends (default 0: at once); it stays listed as exited and its
  scrollback still replays. A start the machine can't give a PTY to is
  refused with the reason, which the terminal host logs and the Agents
  page shows. `<cli> doctor` shows how many PTYs the terminal host holds
  and how many the machine uses of its limit, and fails above
  `sessions.pty_warn_above` (default 400) or at
  `sessions.pty_machine_warn_percent` of the limit (default 90).

  ```yaml
  sessions:
    pty_close_seconds: 0
    pty_warn_above: 400
    pty_machine_warn_percent: 90
  ```

- Issue 563: the terminal host is a process of its own, so a web
  restart (and a self-update's) leaves it running the version it
  started on. When the web server starts, it asks the host which code it
  runs (a hash of its own files: `src/sessions/host.ts` and what
  it imports) and which native terminal module it loaded. A host whose
  code differs from the installed one, holding a module that is no
  longer the installed one (npm deletes the old one's folder at an
  update, and new terminals then fail with `posix_spawnp failed`), or
  too old to say, is restarted the way `<cli> sessions host --stop`
  does. Issue 597: another Den version alone is no reason: when the code
  and the module are the same, the host is told the new version and
  kept, with its agents, and the audit says "host kept: code
  unchanged". Agents mid-turn are waited for, up to
  `sessions.host_restart_wait_seconds` (default 900); then it restarts
  anyway. The agents that were running resume; open terminals end. An
  agent the restart cut mid-turn gets one line as its next input, "Den
  restarted while you were working; check your last step and carry on."
  (`sessions.host_restart_note`, default true). The bell names the
  agents resumed and the ones cut; the audit row has the counts first
  and every agent in its `agents` field. `<cli> doctor`'s Host row says
  "current", or "restart needed: host code changed" / "terminal module
  changed" with the restart command.

  Issue 631: every agent running before the restart is in the audit
  row's resumed, failed or cut list. The list is taken once more right
  before the stop, and every agent whose terminal the host still ran
  then is added, so an agent between the stop and the start of its
  relaunch from a handoff isn't missed. No relaunch from a handoff starts
  while the restart runs. An agent that relaunched from its handoff
  resumes in its new conversation. Den looks again
  `sessions.host_restart_check_seconds` (default 30; 0: no look) after
  the resumes: an agent that ended since counts as failed, with its state
  and last line. Each failed agent shows as interrupted, with Resume, and
  its row says it didn't come back after a restart, and why. The bell has
  a "needs you" item for it.

  ```yaml
  sessions:
    host_restart_wait_seconds: 900
    host_restart_note: true
    host_restart_check_seconds: 30
  ```

- A PTY needs a native module, `@lydell/node-pty`, which Den lists as an
  optional dependency (prebuilt binaries for macOS, Linux and Windows,
  nothing downloaded at install). Without it (`npm install
--omit=optional`, another platform) everything else works, and `sessions
start` and `<cli> doctor` say why den-pty is unavailable.
- A state dir whose socket path would pass 103 bytes (the unix socket
  limit) is refused with that reason; point `<PREFIX>_HOME` somewhere
  shorter.

## The server agent

Every Den has its own agent, named after the distribution ("Acme agent"),
for anything about the server itself: set it up, add a repo, fix a failing
service, change a setting, explain what's running. It belongs to no
project. It is a normal Den agent underneath (its record, its session,
Resume after a restart, rotation and Den's hooks), with Den's persona
`server` and the plain-writing rule, in a reserved scope, `den-server`: no
project may take that name.

- **How you reach it** (issue 2753). Its page is `/server-agent`. The first time a person opens a Den that has never
  started it, the home page is its page and it starts, with or without
  projects, as long as a runtime that can use Den's tools is installed. Once
  started, Den never starts it by itself again, even after you remove it, and
  an upgraded Den whose agent ran before starts nothing. A
  Den that has no projects with services also opens on its page, as before. A
  start that fails says why, with Try again (and Sign in when the runtime
  asks for a login).
- **It acts only through Den's MCP.** Its MCP server
  (`<cli> mcp --workspace den-server --actor agent:server`) serves the whole
  Den, not one project, so it may use the onboarding tools a project's
  agent is refused. Every write (`workspace_create`, `repo_add`,
  `service_try`) is [held for the person](#onboarding-writes-held-for-the-person):
  until they allow one in the browser, it only reads. Its runtime asks
  before every command (`permission_mode: ask`).
- **Its folder and its commits** (0.4.44). It starts in the distribution's
  root (`server_agent.folder`, relative to the root; it must exist), so it
  can read and change the distribution's own config. An agent started
  before keeps the folder it was started in. Its persona has the folder's
  rules and how its changes leave: `server_agent.git: pr` (the default)
  means a branch and a pull request, `push` means a commit pushed to the
  branch it is on.
  Den's own MCP tools are the exception, for this agent only: its settings
  file allows `mcp__<server>` (the `--mcp-config` server), so reads just
  run and each write asks once, in the browser. The org's immediate actions
  (`mcp.actions`) stay in `permissions.ask`, except `service_up`,
  `service_down` and `service_restart`, which every Den agent runs without a
  prompt.
- **Trusting its folder is the person's click** (0.4.44). When its
  runtime asks whether to trust the folder (den-claude: "Do you trust the
  files in this folder?" or "Is this a project you created or one you
  trust?"), the page shows Trust and Not now above the terminal. Trust
  makes Den look at the agent's output again and type the runtime's
  accept only if the same prompt is still there (409 when it isn't);
  Not now types nothing. Each answer is in the activity trail. An
  agent's token is refused, as for every route here. While Trust shows,
  the page checks again every `server_agent.prompt_check_seconds`
  (default 2, 0.5 to 60) for as long as it is open, and every five of
  those while it doesn't; a check that fails, or gets no answer for three
  intervals, takes Trust off the page. It checks again when the tab comes
  back into view and right before a click is sent, and the server's 409
  stays behind that.
- **It updates Den** (0.4.44, `den_update { version, reason }`, the held
  action `den_update`). Held for the person like `den_restart`, under
  the same `server_agent.self_update`. A project's agent may ask too
  (0.4.83): its ask is always held for a person's Allow in the browser,
  whatever `server_agent.self_update` or the approval policy says, and
  the answer tells it so; no agent Allows it. Allowed, Den saves the version it
  runs now, installs `<version>` exactly from npm in the distribution
  (`npm install --save-exact`), runs `doctor --json`, and restarts.
  `version` is `latest` or an exact version such as `0.4.44` (default
  `latest`). It needs a Den installed from npm in the distribution's own
  `node_modules`; a Den run from a checkout is updated with git. When the
  install fails, or `doctor` doesn't run, Den puts the saved pin back at
  once and answers with the error: no restart, no watcher
  (`state: rolled_back`). A
  watcher outside the server waits for the new Den to answer
  `/api/server-info`, up to `server_agent.update_wait_seconds` (default
  180, at least 10). The watcher is the running Den's, copied out before
  npm installs the new one, so a new release with a broken watch still
  rolls back. When the new Den doesn't answer, the watcher puts the saved version
  back and restarts on it, and the agent is told "Server is back on <old
  version> (pid …), rolled back: <why>. Your update didn't take: commit no
  pin change, and tell your person why." The trail has `server-update`
  rows for each step. `GET /api/server-agent` returns the last update
  (`update`: `from`, `to`, `at`, and `state`: `installing`, `watching`,
  `good`, `rolling_back`, `rolled_back` or `rollback_failed`).
- **It adds agents** (0.4.48, `agent_create { project?, persona, name?,
runtime?, mode?, repo?, folder? }`, the held action `agent_create`).
  Always held for the person: `self_update` doesn't cover it. The Allow
  says which persona, which project and repo (or folder), and the mode.
  The mode is the project's mode or stricter (`ask` < `edits` < `auto` <
  `all`); a project with none set allows only `ask`. With no repo or
  folder it works where `agents start` puts it: the project's first
  repo. Allowed, Den starts it as `agents start` does and answers with
  its id, project, repo and folder. Any agent may ask, and the Allow
  names it: a project's agent for its own project only (Den checks this
  from its token), the server agent for any project.
- **It adds and changes personas** (0.4.48, `persona_create` and
  `persona_update { id, …fields }`, held actions of the same names).
  The fields are the Personas page's (name, role, category, description,
  instructions, runtime, model, version, mode, allowed commands),
  checked the same way, plus `project` and `repo`. The Allow shows the
  file it writes, each field and the instructions in full;
  `persona_update` lists the fields it changes and takes only those. A
  project's agent writes its own project's personas: a file in one of
  its repos (`.den/personas/<id>.md`, the first repo unless it names
  one) for the person to commit. Den's own agent or a person writes this
  machine's own personas, or a project's when they name `project`. A
  Hub persona, or an old built-in or distribution one, is refused before
  anything waits (add a copy instead).
- **It clones repos** (0.4.48, `repo_clone { source, name?, branch? }`,
  the held action `repo_clone`). `source` is `owner/name` (GitHub) or a
  git URL. Den clones it into the folder it finds repos in
  (`repos_root`), in a new folder named after the repo; a folder that is
  there already is refused (add it with `repo_add`). A GitHub repo is
  cloned with the person's gh login; any other remote with plain git and
  the person's own credentials, never gh's. The Allow says from where,
  into where, and with whose login. Then the agent drafts the manifest
  (`manifest_draft`) and asks to add it (`repo_add`), each its own Allow.
  Den's own agent or a person asks; the folder is shared by every
  project, so a project's agent is refused.
- **It sets a project's mode** (0.4.48, `project_mode { project?, mode }`,
  the held action `project_mode`). `mode` is ask, edits, auto or all, or
  none to clear it. The Allow shows the change (from → to). New agents
  start in it; running agents switch after their current turn, in the
  same conversation (Den's mode check, since 0.4.46). A
  project's agent sets its own project's mode only. A change that
  loosens it (ask → auto, or clearing it when the install's or a
  persona's mode is wider) says so first ("This lets agents in <project>
  act without asking you") and runs only on the person's own Allow: no
  auto-allow setting runs it. One that tightens it follows the
  [approval policy](#the-approval-policy-0452-issue-160): under the
  defaults it runs at once and the person's updates say so. Agents with a mode of their own keep it
  (0.4.51, issue 199): the Allow names each ("pinned (own mode: auto)")
  and offers "Also make these follow the project", off by default; on,
  it clears their own mode in the same Allow. The result names who
  follows the project now and who keeps their own mode.
- **It makes an agent follow its project's mode** (0.4.51, issue 199,
  `agent_mode { agent, project? }`, the held action `agent_mode`): it
  clears the agent's own mode. The Allow says what it lets the agent do
  ("This lets <agent> act without asking you: auto → follow project
  (all)") and only the person's own Allow runs it. One that makes the
  agent stricter follows the [approval policy](#the-approval-policy-0452-issue-160). A running agent
  restarts after its turn, on the same conversation, in that mode. A
  project's agent asks for its own project's agents; Den's own agent for
  any. A person does it directly with POST
  `/api/workspaces/<project>/agents/<id>/mode { mode: null }`; an
  agent's own write there is refused.
- **It moves an agent's folder** (0.4.48, `agent_folder { agent, repo |
folder, project? }`, the held action `agent_folder`): a repo of the
  agent's project, or a folder in it, as `agents folder` does. The Allow
  shows where from and where to. A running agent is stopped, moved and
  started fresh there (a new conversation); a stopped one stays stopped.
  A project's agent moves its own project's agents, itself too (the
  Allow warns it stops). Den's own agent never moves.
- **Den keeps itself current** (0.4.48). Every
  `server_agent.update_check_minutes` (org config; default 30, at least
  5, 0 for never) the web server asks npm for the newest Den. The distribution's config file (`config/<product>.yml`) names
  one maintainer by GitHub login (`maintainer: octocat`). The Den whose
  signed-in person is that login is the lead: it targets npm's latest and
  commits the pin. Every other Den is a follower, with no role to set: it
  targets the pin on the distribution repo's default branch (fetched each
  check), pulls it fast-forward only, and never moves it. With no
  maintainer every Den follows, and Den says so once.
  `server_agent.role: follower` in `user.yml` stays as an override to
  follower. A follower's `server_agent.team_version` (user.yml, Settings
  row "When the maintainer moves this Den to a new version") is `notify`, `ask`
  (the default), `auto` or `off`; the bell names who moved the pin. With `self_update: ask` one held "update Den to
  X" waits for the person (24 hours) and the bell says X is out, once per
  version. With `auto` Den runs `den_update` at a quiet moment: the
  server agent not mid-turn, no Allow open, no update under way; busy, it
  tries on a later pass. A pass that waits says why, in the log and the
  audit, once each time the reason changes. While the server agent waits
  on its person (a permission prompt, a question, a held Allow), the bell
  has one item, "Den's update to X waits: the server agent is waiting on
  your Allow", linked to that agent. After
  `server_agent.update_wait_checks` passes in a row (default 2) it counts
  as needing you. The update never goes past a pending Allow.
- **A security release doesn't wait on an open question** (issue 562). A
  release whose package.json has `"den": {"security": true}` is a
  security release. Den reads the mark only from npm's version data for
  that version (`npm view <package>@<version> den`), never from a tag
  name or the changelog; no mark, or npm can't say, is an ordinary
  release. With `self_update: auto`, a security release updates while
  the server agent waits on its person's question or permission prompt.
  That conversation resumes after the restart, as on any restart. It
  still never goes past a pending Allow, and never restarts while a turn
  is working. The bell then says "Den updated for a security fix while
  the server agent was waiting on you; its question is still open".
  `server_agent.security_update_skips_questions` (org config, default
  `true`): `false` makes a security release wait like any other.
- **A security release doesn't wait for a busy agent** (issue 603). With
  `self_update: auto`, a security release also installs while the server
  agent is in the middle of a turn, at the first check that finds it.
  The restart that follows still waits for the turn to end (below, up to
  `server_agent.update_restart_wait_seconds`). That restart is the web
  server's: the server agent's turn runs in the terminal host, which
  keeps running unless its own code changed. A pending Allow still holds
  the update. The log and the audit say it went ahead while the agent
  was busy. `server_agent.security_update_skips_busy` (org config,
  default `true`): `false` makes a security release wait for the turn
  before it installs. Other releases wait for the turn as before.
- **The restart looks again after the install** (issue 562). The install
  takes a while, and a turn may start meanwhile (the person answers the
  question). Once an auto update is installed and its doctor has run,
  Den reads the wait again before it restarts: a security release goes
  past the server agent's question or prompt, any other release doesn't.
  A working turn or a pending Allow holds the restart, read again every
  few seconds, for at most `server_agent.update_restart_wait_seconds`
  (org config, default 900). Then Den restarts anyway, since the new
  version is installed and the old one is still running. The log says
  why, and the bell says "Den restarted to finish an update while the
  server agent was working". An update the person or an agent asked for
  restarts as before.
- **Den commits and pushes the new pin itself** (#176). Once an update
  is verified (the watch saw the new version answer, `state: good`) and
  this Den runs it, the lead install's update check commits the pin and
  pushes it. It does not wait on the server agent: resumed, busy, idle or
  not running, the pin goes in. It runs right after the restart, and at
  every update check until it is pushed. Only `package.json` and
  `package-lock.json` are staged, by path, and the commit takes only
  them; anything else dirty or staged stays as it was. The commit is
  signed with `agents.git.signing_key` when that is set (SSH,
  `ssh-keygen`); with no key it is unsigned. It never uses the person's
  GPG key and never prompts. Its author name and email are the agents'
  when set, else git's own for the repo or the person, else a
  placeholder where git has none. It pushes to the checkout branch's upstream
  (`branch.<name>.remote` and `.merge`; `origin` and the same branch when
  unset). A push that fails (offline, rejected) keeps the commit. The next
  update check pushes it again, and the bell says it once. A pushed pin
  is one bell item, "Den updated to X: its pin is committed (sha) and
  pushed". A follower install never commits a pin. `server_agent.pin_commit`
  (org config, or the person's choice in Settings, Server, which wins):
  `push` (the default), `pr` or `off`. `pr` commits the pin
  on its own branch, `den/pin-<version>`, without moving the checkout's
  branch or index, pushes that branch and opens a pull request with `gh`
  onto the checkout's upstream branch. When `gh` can't, the branch stays
  pushed, the bell links where to open the pull request (on GitHub), and
  the next check tries `gh` again. `off` leaves the pin to the server
  agent as before. The commit is the held write `den_pin_commit`
  (routine) under the [approval policy](#onboarding-writes-held-for-the-person):
  by default it runs at once; with `approvals.writes.den_pin_commit: ask`
  (or `approvals.policy: ask`) in `user.yml`, Den holds it for your Allow,
  once per version, with one bell item, and commits nothing until then. With `update_check_minutes: 0` there are no
  checks, so Den commits no pin either. A pin still uncommitted two passes
  in a row: a log line and one bell item, which says when the server
  agent is waiting on your Allow. A version that rolled back here is not tried
  again; a newer one is. A failed update and a rollback each put a notice
  in the bell. A Den run from a checkout is skipped. Settings › Updates ›
  New versions sets `self_update` (a person's only). Doctor's "New
  versions" line (`doctor --json`: check `self_update`) and Settings ›
  Updates › Update checks say its value, where it came from (`user.yml`,
  the org config not yet copied, or the default), and the last and next
  check (`server-agent/update/check.json` in the state folder).
- **Where it lives.** On a fresh Den (no repo in any project yet), the
  first page, `/`, is that agent in a terminal framed as the page, with
  Open in Agents as the way out. After setup Agents lists it first, under
  "Server", not under a project, and ⌘K's "Ask the Acme agent" opens its
  page (`/server-agent`). Since 0.4.45 it is not in the rail.
- **Its onboarding:** `onboard_status`, then "Let's set up Acme. Where are
  your repos? I'll look in <the folder above the Den's> unless you name
  another folder." in its first turn, `repos_detect` and suggested projects, `workspace_create`,
  `manifest_draft` and `repo_add` for each repo, `service_try` (and
  `doctor` when it fails), then "Here's what's running, and three things to
  try next."
- **What runs it.** A catalog runtime that is installed and carries Den's
  tools: the person's choice (`agents.server_runtime` in
  `config/local/user.yml`, set from the page's Runs on picker), else the
  first one found. Den can tell a runtime is installed, not that it is
  logged in: one that isn't asks in its own terminal, on the page. On a
  fresh Den with such a runtime it starts by itself, once per page load;
  after setup it starts only from its Start button. With no runtime, the
  page shows how to install one and the manual path for this Den, from its
  folder: `cd <dir>`, `./bin/<cli> repo add <path>`, `./bin/<cli> up`.
- **Its model.** The page's Model picker, beside Runs on, offers the
  runtime's own models (`agents.server_model`). With none saved, Sonnet
  when the runtime has it, else the runtime's default. A new model starts
  a fresh conversation at the next start.
- **Only a person starts it or picks its runtime or model.** An agent's token, or a
  request claiming to be an agent, is refused (403).

| Route                            | What it does                                                                                                                                                                                        |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/server-agent`          | Its name, runtime (or none), state, session, fresh, manual, `update` (the last `den_update`, or null), `prompt` (`{ kind: "trust", folder }` while its runtime asks to trust the folder, else null) |
| `POST /api/server-agent/start`   | `{ runtime? }`: start it, or resume or relaunch it                                                                                                                                                  |
| `POST /api/server-agent/runtime` | `{ runtime: id \| null }`: the person's choice of runtime                                                                                                                                           |
| `POST /api/server-agent/model`   | `{ model: id \| null }`: the person's choice of model, one of the runtime's                                                                                                                         |
| `POST /api/server-agent/trust`   | `{ answer: "yes" \| "no" }`: the person's answer to "trust this folder?"                                                                                                                            |

## Agents

An agent is a **persona** (who) in a **project** (where), run by a
**runtime** (which CLI) in a [session](#sessions), acting through Den's MCP
server scoped to its project.

```
<cli> agents start -w <ws> --persona <p> [--runtime <r>] [--model <m>] [--name <name>] [--id <id>] [--repo <repo> | --folder <path>]
<cli> agents folder <id> (--repo <repo> | --folder <path>) [-w <ws>]   # a stopped agent's folder
<cli> agents list -w <ws> [--json]
<cli> agents stop <id> [-w <ws>]
<cli> agents resume <id> [-w <ws>]
<cli> agents import -w <ws> [--runtime <r>] [--json]          # conversations to bring in
<cli> agents import -w <ws> --session <id> --persona <p> [--model <m>]  # bring one in
<cli> agents import -w <ws> --session <id> --persona <p> --outside <folder>  # D56: one started outside any project
<cli> agents persona <id> <persona> [-w <ws>] [--model <m>] [--now | --after-turn]  # change its persona
<cli> agents restart <id> [-w <ws>] [--now]  # the same conversation, with the tools it gets now
<cli> agents personas [--json]
<cli> agents doctor [-w <ws>] [--json]  # can each runtime run here, and why not
<cli> agents handback-check <file|->    # is a hand-back complete and plain (see Guardrails)
<cli> sessions attach <ws>:<id>         # its terminal; ctrl-] detaches
```

- `start` runs the agent as session `<dist>-<ws>:<id>` in the project's
  checkout dir (its `directory`, else `den-workspaces/<ws>`), capped by
  `agents.max_concurrent` (agents only: plain sessions never count). The id defaults to the persona's id; an id is
  unique in the distribution, so a second project's planner gets
  `planner-<ws>` unless you give `--id`. A persona that already has an
  agent there, running or stopped, starts another: `planner-2`,
  `planner-3`. A stopped agent is continued by Resume or Start fresh,
  never by a new start. `--id` is exact: a running id is refused.
  `--name "API spike"` makes the id its slug, `api-spike`, titled as
  typed; a running agent there with that id or title is refused, and a
  stopped one makes it `api-spike-2`.
- The **agent record**, `<stateDir>/agents/<id>.json` (0600), holds its id,
  persona, runtime, model, project, cwd, session and times, and what it was
  started with from the Start dialog: `version` (the model's, "latest" or
  pinned), `permission` (`ask`, `edits` or `all`), `allow` (extra allowed
  commands) and `overrides` (which of these differ from its persona). Start
  fresh and Relaunch keep them. It never holds the environment, the command
  line or a first instruction. `list` reads it for persona, runtime
  and model; a record whose session has gone is listed as `stopped` (after
  `stop`) or `ended`.
- **Two name fields.** In the record, `sessionName` is the session's
  handle, `<dist>-<ws>:<id>` (what `sessions attach` takes); it has meant
  that since 0.4.0, and `displayName` is the name a person gave the agent.
  In `agents list --json`, `GET /api/sessions` and the start and resume
  answers (MCP `agent_resume`), `sessionTitle` is the name its session
  shows: the latest of Den's rename and the runtime's own (Claude Code's
  `/rename`, one pair of surrounding quotes dropped), absent when there is
  none. The handle there is `name` (`/api/sessions`) or `session` (the
  start and resume answers). 0.4.12 sent the name shown as `sessionName`;
  read `sessionTitle` instead. Records are unchanged, so none written
  before needs migrating.
- **Renaming.** `agents rename <id> <name>` (or `--clear`, back to its
  id) names a running or stopped agent; on the Agents tab, **Rename…** in a
  running agent's pane ⋯ menu, by touch or keyboard, or a double-click on
  its tab. A stopped agent's row and pane don't offer it (0.4.29); the CLI
  still does. The id never changes.
- **Moving (D72).** `agents move <id> -w <ws> [--now]`, Move to
  project… in the ⋯ menu, or `POST /api/workspaces/:ws/agents/:id/move
{to, when}`. Only a person can move an agent. A stopped agent's record
  changes (project, session name). A running agent waits for its turn
  to end, unless you pass `--now` or `when: "now"`. Den then stops it and
  resumes the same conversation in the new project, because an agent's
  tools and token are scoped to a project. Its folder, name and
  services stay the same. An import of a conversation whose last write
  came from Den's own stop of a removed agent (within 15 s) is not taken
  as open in another terminal.
- **When its project is deleted (D71).** A project delete with
  agents is refused until the person chooses: `agents: "move"` with
  `agentsTo` (each moves as `agents move` does), or `agents: "stop"`
  (each stops and is removed; Undo keeps it an hour).
  `GET /api/workspaces/cleanup-preview` lists the agents
  (`{id, name?, running}`) so a page can ask. An agent whose project
  is gone anyway is listed by `/api/sessions` with `orphan: true`, so it
  can be moved.
- **Its project and repo (D65).** The record's `project` (its
  project until projects come from Hub) and `repo` (optional). Den
  proposes the repo from the agent's folder once, at start or bring-in,
  and again only in the one-time migration of older records. Nothing
  that shows an agent reads its folder. **Its folder (0.4.48):** with no
  `--folder`, an agent works in the repo it is started for (`--repo`), else
  the one its record names, else the project's first repo; only a project
  with no repos runs it in the project's own folder. A record left in that
  top folder while the project has repos moves to a repo at its next
  start. `agents folder <id> --repo <repo>` (or `--folder <path>`, a
  folder of the project's) moves a stopped agent; its next start is a new
  conversation there, because a conversation belongs to its folder. A
  person's only. `agents link <id> --repo
<repo>` and `agents unlink <id>` change it. The API is `POST
/api/workspaces/:ws/agents/:id/link {repo: <name>|null}`, a person's
  only. `GET /api/personas?workspace=<ws>` lists the repos to choose
  from. Every restart path keeps it, and a move keeps the repo when the
  new project has it. `agents doctor` lists agents on no repo and
  those whose repo is missing.
- **The name other sessions see.** Den names a Claude Code agent's session
  `<cli>-<ws>:<name, else id>` (`--name`) at every start and resume, so
  another session listing its peers tells Den's agents apart. A rename
  shows at its next start or resume. The record's `peerName` is the name
  last given, so reading it back is never taken for a `/rename`.
- `list` shows agents only: sessions with an agent record. A session from
  `sessions start` is not an agent; `sessions list` shows it.
- `stop` sends its session TERM and marks it stopped. `resume` works only
  when the runtime declares resume and the session is not running: it starts
  a new session in the same cwd that continues the last conversation. A
  session that never got a prompt (no input with a line end) has no
  conversation, so `resume` starts it fresh under the same conversation id
  and says so.
- After `start` or `resume`, Den watches the session for up to 3 s. If it
  exits non-zero, Den prints the exit code and its last lines (at most 10,
  secret-shaped values redacted) and exits 1.

#### Bring in a conversation

A conversation you started in a terminal outside Den (Claude Code, in the
project's own folder or one inside it, or a folder of one of its repos,
a repo added by path outside it too) can become a Den agent. When
projects share one repos root, only each one's repos' folders count,
and the root itself only exactly; another project's conversation is
refused by id. Agents ›
**Bring in** lists them, newest first, with the persona list; `agents
import -w <ws>` lists them too.

- Den reads the runtime's own history: Claude Code's
  `~/.claude/projects/<folder>/<id>.jsonl` (or under `CLAUDE_CONFIG_DIR`).
  It reads only the first and last 64 KB of each file, for the folder it
  ran in, its latest `/rename` and its first prompt. It never reads a whole
  transcript, and it lists at most 50.
- Bringing one in runs the runtime's resume (`claude --resume <id>`) in the
  folder it ran in, as a new agent with the persona you pick. From then on
  Den's token, MCP config, hooks, guards and audit trail apply. It is an
  agent like any other: stop, resume, rename. The record notes
  `broughtInAt`.
- **What the persona changes.** The persona is the role it takes on from
  now on: its role prompt, its permission mode and allowed commands, and
  Den's tools and guards. The history stays. The dialog says so under the
  persona list: "From now on it works as <persona>: its role, its
  permissions (<mode>), Den's tools and guards. Its history stays."
- **The model stays the conversation's own.** Den reads the model of its
  last answer (`message.model` on the last assistant record, in the ends
  it reads) and runs it on that: "Keeps <model> from the conversation".
  Advanced (or `--model`) picks another. With no model in the
  transcript, the persona's applies.
- **The MCP servers it won't have.** An agent runs with Den's MCP only
  (`--strict-mcp-config`). When the transcript shows tool calls from other
  servers (`mcp__<server>__…`), the dialog names them: "It won't have:
  <servers>." The list's `lost` field has them.
- **A suggested persona.** The list's `suggest` is the persona of the
  latest agent of the project that worked in the conversation's folder
  (or a folder inside it, or one containing it), else the project's
  latest agent's. The dialog preselects it; you confirm with Bring in.
- **Started outside any project (D56).** A conversation that ran in a
  folder no project holds (your home folder, say) is listed apart:
  "Started outside any project", with its full folder (`outside` in the
  list). One that ran inside another project's folder is still refused as
  that project's (409). Bringing one in is one explicit ask that names
  its folder: picking it in the dialog, or `--outside <folder>`, which must
  be the folder it ran in. It runs there; the record says `outside: true`,
  the audit trail names the folder, and its row reads "started in
  <folder> (outside the project)". Never the root, a system folder
  (`/System`, `/usr`, `/bin`, `/sbin`, `/etc`, `/var`, `/private`,
  `/Library`, `/Applications`, `/opt`, `/dev`, unless inside your home
  folder), Den's own state folder, or a folder inside them. Den never
  copies its transcript. A person's ask only: an agent can't bring one in
  from outside, nor see the outside list.
- **Files: only its project's.** An agent whose folder is your home
  folder, or a folder that holds projects, can't reach files there through
  Den (uploads, file links): only its project's folders and its own
  uploads.
- **Resume only where it started (D56).** Every resume checks that the
  agent's folder still exists and is the folder its conversation ran in
  (when the runtime can tell). If not, it refuses and says why: "its
  folder <f> is gone", or "the conversation ran in <a>, not in <b>".
- **One writer only.** A conversation written in the last minute is taken
  to be still open in another terminal: "Still open in another terminal.
  Close it there first" (HTTP 409 `open_elsewhere`). A conversation an
  agent already continues is refused too (409 `already_agent`). D56: Den
  also reads Claude Code's own record of each running process
  (`~/.claude/sessions/<pid>.json`, or under `CLAUDE_CONFIG_DIR`): a live
  process (same pid, same start time) that has the conversation open
  refuses bring-in and every resume: "This conversation is open in another
  process (pid N). Close it first." Den's own sessions don't count.
- The agent's id is the persona's, or `<persona>-2`, `-3`… when that is
  taken; `--id` sets one. An existing agent is never overwritten.
- Only den-claude can bring one in for now. Other runtimes say "<runtime>
  can't bring in a conversation yet".
- Routes: `GET /api/workspaces/<ws>/conversations[?runtime=<r>]` and `POST
/api/workspaces/<ws>/conversations/<id>/import` `{ persona, runtime?, id?,
model?, version?, outside? }`. The list: a person's, or an agent's opted
  in through `mcp.actions`. The import: a person's; an agent asks with the
  held write `agent_import` (0.4.65).

#### Change an agent's persona

**Change persona…** (the agent pane's ⋯ menu, running or stopped) and
`agents persona <id> <persona>` switch an agent to another persona on the
same conversation. Den stops its session and resumes the conversation with
the new persona's role prompt, permission mode and allowed commands (the
old persona's mode and commands go). The history stays, and so do the
agent's id, name, project, folder, grants, tab and slot, and the model it
runs unless Advanced (`--model`) picks another. The dialog lists the
personas with the current one marked, and the same "From now on it works
as…" line as Bring in.

- **Never mid-turn without asking.** While it works (den-claude: its
  transcript's last record is a tool call, or a prompt or tool result with
  no answer yet), the change is refused: "It's working. Change after this
  turn, or stop it now?" (HTTP 409 `busy`). **After this turn**
  (`--after-turn`, `when: "after-turn"`) waits for the turn to end, up to
  30 minutes, and then switches (the API answers 202 `pending` at once;
  the record marks it `pendingPersona` while it waits). The wait lives in
  the server's memory: if Den restarts first, the change is dropped, the
  mark is cleared at start, and the audit trail records "persona change
  cancelled: Den restarted";
  **Stop it now** (`--now`, `when: "now"`) stops it and switches.

  How Den reads "mid-turn" (D39): from the end of the transcript, the
  last user or assistant record that starts a turn. Records that start
  none are passed over: a compaction's summary, a person's `!` command
  and its output, and a local command such as `/cost` with its output.
  Den reads back 64 KB first and four times more each try, at most
  `agents.turn_read_max_mb` (default 8). If it finds no turn within that,
  it can't tell: a persona change asks first, Write handoff goes ahead,
  and an automatic relaunch waits. Each verdict is kept while the
  transcript's size and modification time stay the same.

  ```yaml
  agents:
    turn_read_max_mb: 8 # a number of MB, above 0 and at most 4096
  ```

  A turn that ended with a command the agent left running in the
  background (a long test run) still counts as working (0.4.48): Den
  sees the runtime's command shell alive under the agent's session.
  "After its turn" waits for both, at most `agents.restart_wait_minutes`
  (default 120). When that runs out nothing is stopped: Den's own
  restart (to load Hub's tools) is skipped and tried again later, and
  the change a person asked for is refused with why. A person's Restart
  while such a job runs asks first ("a job is still running (N min);
  restart anyway?", `job_running` with `job.minutes`); Restart anyway
  restarts it now, which ends the job.

  The same bound covers a slow stop during a restart (0.4.57): when the
  agent's session takes longer to end than stop's own few seconds, the
  restart waits for it to end, then resumes the same conversation. If it
  still hasn't ended by then, Den marks the agent interrupted (Resume
  brings it back) and says so in the bell and the audit trail.

  ```yaml
  agents:
    restart_wait_minutes: 120 # minutes, above 0
  ```

  Session rotation waits for an agent's background work too (issue
  914). Once a rotation is due and the agent's turn is over, Den still
  waits while a helper it started (a background subagent, a workflow's
  agent) or a job it left running (a gate run) is running, and rotates
  right after they finish. The wait is at most
  `agents.rotation_wait_minutes` (default 240). Then the rotation goes
  ahead: Den asks for a handoff that lists each item still running (its
  ID, what it was doing, its branch, and for a helper its own handoff
  file, `handoffs/helper-<id>.md` in the agent's files folder). The
  handoff check refuses one that leaves an item out, and the new
  session's first prompt tells it to start each one again.

  ```yaml
  agents:
    rotation_wait_minutes: 240 # minutes, above 0
  ```

  A session that ends without Den asking (issue 926): no stop, restart
  or relaunch from Den or a person, such as a signal from outside Den or
  a crash. Den's sweep writes one audit row with the exit code. Exit 0
  (the agent or person quit it) is left down. Otherwise the bell says so
  and Den brings the agent back, at most once per window: it resumes it, or relaunches it
  from its handoff when its rotation is ready and on_due is auto. A
  second such exit within `agents.unasked_exit_window_minutes` (default 10) is told in the bell and left down; 0 never brings one back.

  ```yaml
  agents:
    unasked_exit_window_minutes: 10 # minutes; 0: record and tell only
  ```

  One change to an agent at a time, across processes too (issue 218): a
  stop, resume or restart from the CLI waits while the web server
  changes the same agent, and the other way round. Each change holds a
  lock file in the agent's state folder (`agents/<id>.lock`, with its
  process id); one left by a process that died is taken over. The wait
  is at most `agents.lock_wait_minutes` (default 30); then the change is
  refused (`still_busy`) and nothing changed.

  ```yaml
  agents:
    lock_wait_minutes: 30 # minutes, above 0
  ```

- **A person's only.** An agent could widen its own permissions with it,
  so an agent's token is refused (403), the CLI refuses inside an agent's
  session, and there is no MCP tool.
- Only a runtime that can resume offers it (`personaChange: true` on the
  agent's row); others can't.
- The record keeps each change in `personaChanges` (from, to, when, and
  who), and the audit trail records "persona <id> in <ws>: <from> → <to>,
  by <who>".
- Route: `POST /api/workspaces/<ws>/agents/<id>/persona` `{ persona, model?,
version?, when? }`.

### On the Projects page

The selected project's agents are listed under its repo table, one row
per agent: its id and persona, runtime, state (`running`, `stopping`,
`stopped`, `ended` or `exited (<code>)`), directory, and when its session
started. The project header counts them ("2 agents").

- **Stop** sends its session TERM, as `agents stop` does; the row reads
  `stopping…` until the session has gone. **Resume** shows only when
  `agents resume` would run: the runtime declares resume and the agent is
  not running.
- **+ Start agent** picks a persona (Hub's, yours and the
  project's) and a runtime (the persona's own unless you pick
  one; one that can't run here is listed, disabled), then Start. Under the
  runtime a line says what Start will run, with its version and path
  ("Starts Claude Code 2.1.0 from ~/.local/bin/claude"). When that runtime
  can't run here, Start is disabled and the line says why and how to fix
  it: where it looked, then "Install it, or set
  `agents.runtimes.<id>.bin` to its path in <your user.yml>, or run
  `<cli> agents doctor`" (see [Runtimes](#runtimes)). Nothing fails only
  after Start.
- **Folder** (optional) is where the agent runs: a folder inside the
  project's own, or a repo's folder of the project (relative to the
  project's folder, or absolute). Empty, it runs in the project's
  folder. A folder outside the project is refused (403). The service
  panel's **Start agent here** fills it with the repo's folder.
- The page and the CLI call the same operations and read the same agent
  records, so an agent started in one is listed in the other. A project
  lists its own agents only.
- Start, Stop and Resume never ask for the admin password (it is for
  sudo, and no agent action runs sudo), are capped by
  `agents.max_concurrent`, and are refused for an agent (agents don't
  start agents from the page). Each one is in the
  server log's activity, with you as its actor. The agent's environment is
  the one below, built from the web server's environment.
- **Open in Agents →** (the section header) opens the Agents tab for the
  project, and **Open** on a row with a session opens its terminal there.

The routes: `GET /api/workspaces/<ws>/agents`, `POST
/api/workspaces/<ws>/agents` (`{ persona, runtime?, model?, version?,
permission?, allow?, instruction?, id?, folder? }`, see
[The Start dialog](#the-start-dialog)), `POST
/api/workspaces/<ws>/agents/<id>/stop` and `…/resume`, `POST
/api/workspaces/<ws>/sessions` (a plain session), `GET /api/personas`
(personas, runtimes with their models and permission translation, roles
and categories), and the persona routes under
[Personas](#personas). Errors are the usual
`{ ok: false, error, code, requestId }`: `cap` (429),
`conflict` (409, e.g. already running, or no resume), `not_found` (404),
`exited_at_once` (502, with the session's last lines).

### The Start dialog

**+ Start agent** on the Agents tab (or `/agents?start=1`) opens the Start
dialog:

- **Persona**: a list you can search (name, role, description), with
  category chips (only the categories that have personas) and source chips
  (built-in, distribution, mine). With no filter set it is grouped by
  category. Each row is the persona's name ("Rita (reviewer)", else its
  id), its source badge and its one-line description, and "not installed"
  when its runtime isn't. **Plain session** is pinned last: your login
  shell in the project's folder, no agent. **What's a persona?** explains
  the idea; **Details** shows the selected persona's instructions, runtime,
  model and version, permission mode, role preset and extra commands.
  **+ New persona**, **Duplicate** and (for your own) **Edit** open the
  persona editor, and the dialog picks what you saved.
- **Runtime** and **Project**. Installed runtimes come first; the rest
  are listed, disabled, and named under the field ("Not found on this
  machine: …"). A persona whose runtime isn't installed starts on the first
  one that is, and the dialog says so. The line under the runtime says what
  will run (see below).
- **First instruction** (optional, up to 8000 characters): the agent's
  first message. Den types it into the agent's session once the session is
  ready (it has printed and gone quiet, or after 30 s), through the session
  host, as a bracketed paste when the runtime asked for one, then Enter. It
  is never a command-line argument and never stored; the audit log records
  its length only.
- **Advanced** (collapsed): **Model** and **Version** (the runtime's own
  list; "Persona default" first), the **Permission mode** (Ask for
  everything, Auto-approve edits in the worktree, Auto mode, Auto-approve
  all; the project's own mode is picked first, and the dialog says so),
  the
  role's command preset as chips, **Extra allowed commands** (plain command
  prefixes, one per line, no patterns), and a preview of exactly what the
  runtime will be given. A command a runtime can't take says "not supported
  on <runtime>", and a pattern says "use a plain prefix"; neither is ever
  dropped silently. "Edit raw runtime config…" is not there yet.

What you change in Advanced applies to that launch only, and the session's
row is tagged: "model: haiku", "pinned claude-opus-4-8", "auto-approve
edits", "custom tools", the runtime, and always "auto mode" or
"auto-approve all" for an agent started so. An agent pinned to an older version says "newer
available".

Every field is checked on the server, not only in the page. The model and
version must be ones the runtime lists, the permission one of `ask`,
`edits`, `auto` or `all`, and `allow` a list of at most 32 plain prefixes (letters,
digits, single spaces and `. _ / : = @ % + , -`, at most 120 characters
each). An unknown field is refused. A person's start only: an agent's
token gets 403.

**How each runtime takes the choices.** den-claude (Claude Code): a model is
`--model <alias>` (`opus`, `sonnet`, `haiku`), a pinned version is `--model
<full id>`. The model list is a catalog shipped with each Den release,
because `claude` can't list its models. The permission mode is
`--permission-mode` (`default`, `acceptEdits`, `auto`, `bypassPermissions`), and
each command prefix becomes two allow rules, `Bash(<prefix>)` and
`Bash(<prefix> *)`, in the agent's settings file beside Den's deny rules
(deny wins). Codex CLI, Gemini CLI, Grok Build and generic take no model,
mode or commands from Den yet: the dialog says "not supported on <runtime>"
and the start is refused if you set one.

**Auto mode (den#48).** `auto` is Claude Code's own mode: its own check
runs routine actions and blocks risky ones, without asking. Choose it when
an agent works beside sessions that run in auto mode: Claude Code holds a
message from a session in another permission mode until a person approves
it, so a Den agent in "ask" would have its peers' messages held. Before an
agent starts or resumes in auto, Den reads the modes the installed Claude
Code lists (`claude --help`, once per binary). Where auto isn't listed, the
start is refused, naming the modes it does take: update Claude Code, or
pick another mode. Where the list can't be read, it starts with a warning.
`agents doctor` says what each mode means and whether this Claude Code
takes auto.

**A project's mode.** `<cli> agents permission -w <ws> auto` (or `ask`,
`edits`, `all`; `--clear` removes it; no mode shows it) sets
`<ws>.agents.permission` in `config/local/workspaces.yml`. Agents started
in that project take it when the start names no mode, over their
persona's; a start's own choice still wins. It changes the next start or
resume, never a running agent. A person's command only: an agent's own
token is refused. A value that isn't a mode refuses the start, naming the key.

**Which mode an agent runs in.** A mode nobody chose for the agent is read
again at every start, resume, restart, move and Start fresh: its project's,
else its persona's. So setting a project to `auto` reaches the agents
already in it, and ones brought in with `agents import`, the next time
they start. A mode a person chose for one agent (the Start dialog's
Advanced, or `<cli> agents permission <id> edits`) stays through every
restart, whatever its project or persona says later; `--clear` gives it
back to the project's, else the persona's. `<cli> agents permission <id>`
says which mode it runs in and where that comes from.

### The Agents tab

"Agents" in the rail (Develop, after Graph) is `/agents`: every session and
agent of the projects in view, and their terminals in the browser.

- **The list** is grouped by project and follows the scope bar (or the
  page's `?ws=<ws>`, which "Open in Agents →" sets). A `?ws=` is never
  replaced by All. A project that isn't active gets one line, "Project
  west isn't active · Switch to west", and the list shows it alone.
  Switch makes it active and views it, as the top bar's Project menu
  does. A name no project has gets the same line, an empty list, and no
  "+ Start agent".
  `GET /api/sessions?ws=<ws>` lists that project even when it isn't
  active, and says `requested: { workspace, active, known }`. Each row has its
  state, persona (a `sessions start` terminal is labelled "shell"),
  runtime and directory, and "waiting" when it waits on you (once the
  session host can tell, AG-6a; not yet). An agent whose
  token `web logout --all` revoked says "token revoked": stop and resume
  it, or start it again.
- **A pane** is the session's terminal: it shows the scrollback, then the
  live output, and your keys go to the session; its size follows the
  pane. Up to four are open at once (a fifth closes the oldest). The URL
  holds the open panes (`/agents?open=<id>,<id>`), so a link, a reload or
  Back reopens them. The list and the panes fill the window down to the
  runs dock.
- **A link to one agent** is `/agents?agent=<id>&ws=<workspace>`, for
  another tool to link an agent's name to (D43). A running agent's pane
  opens and takes the keyboard. A stopped agent's details open by its row.
  An agent that isn't there gets a short note and nothing opens. The link
  is used once: the URL then keeps `?ws=` and `?open=`, not `?agent=`.
- **Layouts.** The switch in the page header picks one, or ⌃⇧1, ⌃⇧2, ⌃⇧3
  (Ctrl+Shift+1/2/3 on every OS; ⌘1-9 and Ctrl+1-9 stay the browser's, for
  its tabs), or ⌘K "Layout: Focus", "Layout: Tabs", "Layout: Tile". Inside
  a terminal those keys switch the layout and never reach the agent:
  - **Focus** (the default) shows one pane. A click replaces it;
    Shift-click or ⌘-click adds one alongside.
  - **Tabs** shows one pane under a strip of tabs. Each tab has the
    agent's name, then its persona and project ("reviewer · north"), and
    a dot when it is waiting.
  - **Tile** shows the open panes in a grid: one fills it, two sit side
    by side, three or four make a 2×2.

  At phone width, Focus and Tile show as Tabs. The choice is yours: it is
  saved in `config/local/user.yml` as `agents.layout` (`POST /api/settings
{ agents_layout: "focus" | "tabs" | "tile" | null }`, also in Settings ›
  Agents). The URL says it too (`&layout=tabs`); a link's layout is used
  for that page and saves nothing.

- **Rename an agent** by double-clicking its tab: Enter saves, Esc keeps
  the old name. The name (trimmed, up to 40 characters, no control
  characters) is stored in the agent's record as `displayName`, and the
  list, its pane, ⌘K and `agents list --json` show it. The agent's id
  never changes. Clear the name to go back to the id. The route is `POST
/api/workspaces/<ws>/agents/<id>/name` (`{ name: string | null }`), for
  a person only.
- **Close** (×) detaches, as leaving the page does: the session keeps
  running, and opening it again replays what you missed. **Stop** (an
  agent only) is `agents stop`. **+ Start agent** (or
  `/agents?start=1`) starts one and opens its pane; under All it asks for
  the project. It says before Start whether the runtime can run, as the
  Projects page's form does. It never asks for the admin password.
- **Shift+Enter** adds a soft newline instead of submitting. It sends the
  runtime's `softNewline` from the runtime catalog: `esc-cr` (ESC CR, the
  default; Claude Code and Gemini CLI), `lf` (Ctrl+J; Codex CLI) or `none`
  (Enter itself). A plain session's Shift+Enter is Enter. A catalog entry
  a distribution or `user.yml` adds may set `softNewline`.
- **The session's name.** A runtime may name its conversation: Claude
  Code's `/rename` writes a `custom-title` record to its transcript, and
  Den reads the latest one (the catalog marks this source `unofficial`:
  the format is undocumented, so a name that can't be read is simply
  none). It reads on from where it last stopped, never the whole file at
  once. The most recent rename wins, Den's (a tab's) or the runtime's. The
  pane header adds ` · <name>` after the runtime, and the tab, the list and
  ⌘K add it too, when it is not empty and says more than the agent's own
  name or persona. `GET /api/sessions`, `agents list --json` and the start
  and resume answers (MCP `agent_resume`) carry it as `sessionTitle`
  (0.4.12: `sessionName`, which is the record's session handle). A
  `/rename "api spike"` shows as api spike: one pair of quotes around the
  whole name is dropped, for display only.
  Codex CLI, Gemini CLI and Grok Build have no name of their own yet. A
  catalog entry's `titleFromOsc: true` marks a runtime whose terminal
  title (OSC 0/2) names the session; no built-in runtime sets it, and the
  session host doesn't read titles yet.
- **Links.** A URL in a pane, and an OSC 8 hyperlink, open on ⌘-click
  (Ctrl-click on Windows and Linux) in a new tab, with `noopener`. Only
  `http:` and `https:` open; an OSC 8 link with any other scheme
  (`javascript:`, `file:`) is no link. A plain click selects text as
  ever. A file path an agent prints (`src/foo.ts:42`, `./a/b.js:3:7`, an
  absolute path) is a link when it exists inside the agent's project
  (its directory, or the agent's own folder) or its uploads, resolved
  against the agent's folder; one outside it never is. The server checks with `GET
/api/workspaces/<ws>/agents/<id>/paths?p=<path>&p=…` (stat only, nothing
  is read; at most 64 at once), which answers each path's absolute path
  or null. ⌘-click opens a menu at the pointer:
  - **Download** brings the file to the browser's machine, which may not
    be the agent's (AG-DROP-2). `GET
/api/workspaces/<ws>/agents/<id>/file?p=<path>` sends a regular file
    inside the same folders, or the agent's uploads, as an attachment.
    Anything else gets 404, and nothing of it is sent. Every download,
    and every refusal, is audited.
  - The rule, for links and downloads alike: the path is resolved
    against the agent's folder and every link in it followed, and the
    real path must be inside the project's folder, the agent's own
    folder or its uploads. A folder that would open too much is no
    root: `/`, the home folder, or one holding the home or Den's state
    folder (an agent whose folder is `~`). Whatever the roots, Den's state
    folder (but the session's uploads) and the home folder's secrets
    (its dotfiles, `.ssh`, `.gnupg`, `.aws`, `.config`, `.claude`,
    `.docker`, `.kube`, `.netrc`, `Library/Keychains` and the like) are
    never a link and never sent.
  - **Open in <editor>**, when Settings › Editor & terminal › "Open file
    links in" names one (`editor_open` in `config/local/user.yml` and
    `/api/settings`: `vscode`, `cursor` or `zed`): its URL scheme, at the
    line.
  - **Copy path** copies its absolute path and says "Copied".
- ⌘K lists each as "Agents › <ws> / <name>", and "Start agent…".
- Several browsers and `<cli> sessions attach` can attach to one session
  at once and each sees every byte; the terminal's size is the last
  one's to change it.
- Terminals need the optional PTY module (`<cli> doctor`); without it the
  page lists what there is and says so.
- **Who can open one.** The terminal is shell-grade: a signed-in browser,
  on localhost too (0.4.71), with the page's own Origin and CSRF token
  (the list says "Sign in to open terminals" otherwise); the person's
  token from the CLI; and an agent's token only its own session's. Each attach and detach is in the server
  log's activity, with its actor.

The routes: `GET /api/sessions` (`{ sessions, projects, host, backend,
io }`) and the WebSocket `/api/sessions/<id>/io` (subprotocol `den.io`, the
CSRF token as `den.csrf.<token>`): binary frames are output and input, a
text frame `{"type":"resize","cols":c,"rows":r}` resizes, and the server
sends `{"type":"session",…}` first and `{"type":"exit","exitCode":n}` when
the session ends.

The terminal route checks the person and the agent, not whether the
agent's project is active: an agent in a project you've switched away
from still opens. A `GET` of the io path (not a WebSocket) says why one
would be refused: `401` when you're signed out (the pane then says "Sign
in"), `404` with the reason when there is no such session here, and `426`
when the upgrade would be allowed. The pane shows that reason, not "Sign
in", for any refusal but the first.

The pane's header and the project's heading in the list link to the
Projects page focused on that project (`/local-dev?ws=<ws>`), and ⌘K
has "Go to project <ws>" for each project with agents.

### Helpers: what an agent started in its own session

An agent can start helpers of its own: Claude Code's Agent and Workflow
subagents (D32). They run inside the agent's session, so Den shows them
but can't stop or steer them. To change what they do, tell the agent.

Where they show:

- **The Agents tab.** Every running agent's row counts its running
  helpers in a badge ("2 helpers", with a dot that pulses unless your
  system asks for reduced motion). The badge is a button: press it to
  open that agent's running helpers under its row, and again to close
  them. They start closed, the agent in front too, and a reload closes
  them again. Open, the row shows the first few running helpers in the
  order they started, oldest first, so the rows you see never move when
  another starts. How many is yours: Settings › Agents › "Show up to
  this many helpers under an agent" (1, 3, 5 or 10; default 3,
  `agents.helpers_shown` in your user config). With more running,
  **Show all (n)** opens the Helpers list. Done, failed and stopped
  helpers are only in the Helpers list.
- **A pane's bar.** **Helpers (n)** opens the list, with a count while any
  run. Helpers from the agent's earlier conversations (before a relaunch)
  are folded under "Earlier (n)".
- **A helper's transcript.** Click a helper: what it was asked, its
  answers, and its tool calls in a few words, the newest at the bottom.
  Never its thinking.
- **The rail.** The Agents item counts the helpers running now, on every
  page.

**Clear done** (D34), in an agent's Helpers list, hides
every helper of that agent that is done, failed or stopped, in this
conversation and earlier ones. Running and idle helpers stay, and a helper
that ends later shows as usual. **Show cleared (n)** in the list shows
them again, read-only. Den keeps one mark per agent,
`agent-files/<id>/helpers-cleared.json` under its state, so the clear
survives restarts, relaunches and rotations; Claude Code's own files are
never touched. Clearing is a person's: an agent's token is refused it.

A helper's state comes from Claude Code's files, best evidence first: the
person stopped it, its workflow said, the agent was told it ended, its
result is in the agent's transcript, its own files say it finished, its
last answer went quiet, or recent activity. A helper with no activity for
`active_minutes` that isn't known to be done shows **idle**. When the
agent isn't running, none of its helpers are. Hover a state to see which
evidence it came from.

From the CLI and MCP:

```sh
<cli> agents helpers <id>              # this conversation's helpers
<cli> agents helpers <id> --all        # earlier conversations' and cleared ones too
<cli> agents helpers <id> <helper>     # one helper's transcript
<cli> agents helpers <id> <helper> --limit 50 --json
```

The MCP tool `agent_helpers` reads the same, in the agent's own project
or one it is granted; cleared helpers are only counted (`clearedCount`)
unless it asks with `all: true`. The routes are `GET
/api/workspaces/<ws>/agents/<id>/helpers[/<helper>]` (`?all=1` lists the
cleared ones as `cleared`) and `GET /api/sessions/helpers` (the running
count). All of them only read. `POST
/api/workspaces/<ws>/agents/<id>/clear-helpers` is Clear done, a person's
only, and audited.

Settings, under `agents.helpers` in the org config:

```yaml
agents:
  helpers:
    active_minutes: 10 # no activity this long, not known done: idle
    row_max: 4 # deprecated (0.4.45): ignored
    read_max_mb: 64 # the most of an agent's transcript read for them
    facts_cache_mb: 256 # what Den keeps of all agents' transcripts between reads
    refresh_seconds: 5 # how old a helper row in the agents list may be
    list_wait_seconds: 0.25 # how long a list waits for rows not read yet
    reader_rest_ms: 2 # the pause between agents while rows are read
    collapse_done_minutes: 30 # deprecated (0.4.29): ignored
```

| Key                     | Values                     | Default |
| ----------------------- | -------------------------- | ------- |
| `active_minutes`        | minutes, above 0 to 100000 | 10      |
| `row_max`               | deprecated, ignored        | 4       |
| `read_max_mb`           | MB, above 0 to 4096        | 64      |
| `facts_cache_mb`        | MB, above 0 to 4096        | 256     |
| `refresh_seconds`       | seconds, 0 to 3600         | 5       |
| `list_wait_seconds`     | seconds, 0 to 60           | 0.25    |
| `reader_rest_ms`        | milliseconds, 0 to 1000    | 2       |
| `collapse_done_minutes` | deprecated, ignored        | 30      |

`read_max_mb` (0.4.36): a helper's state comes partly from its agent's own
transcript (its notification, its result). Den reads only that much of the
transcript's end, then only what is added, so a transcript of gigabytes
costs what a 64 MB one does. A helper whose notification is further back
gets its state from its own files.

`facts_cache_mb` (0.4.90): what Den keeps from every agent's transcript
between reads, so that each look at the agents list reads only what was
added since the last. When it's full, the agent looked at least recently
is dropped first. Before 0.4.90 Den kept 64 agents' facts. With more
agents than that, each look at the list read every transcript again, and
Den's pages and tools stalled for seconds. The facts are small, about 0.1
MB for a busy agent, so the default holds thousands of agents.

`refresh_seconds` (0.4.90): the agents list and the helpers count share
one set of helper rows. A row is read again in the background once it is
older than this, and the list shows the last one meanwhile, so a list
never waits on transcripts. A new agent, or one whose state changed
(started, stopped, cleared), is read in the background too. At 0, every
list reads its rows, as before 0.4.90.

`list_wait_seconds` (0.4.92): how long a list waits for rows not read yet
(after a restart, or a wave of new agents) before it answers with what it
has. A row not read yet carries `helpersPending: true` and shows
"Counting helpers…"; the list carries `helpersPending: true` too, and the
page looks again within a second until every row is in. Before 0.4.92 the
list waited for every row: with 140 unread agents, about 7 seconds.

`reader_rest_ms` (0.4.92): the pause between agents while rows are read
in the background, so Den's other requests get through while it reads.
At 0 it only yields, and a request with many steps waits one agent's read
per step, as before 0.4.92.

`row_max` no longer does anything (0.4.45): how many helpers show under
an agent is each person's `agents.helpers_shown` (above).

`collapse_done_minutes` no longer does anything (0.4.29): finished helpers
stay in the list until a person clears them. It is still accepted, so a
config that sets it keeps working, and `<cli> doctor` notes it.

### A terminal that loses its connection

A terminal pane (on the Agents tab and on the Den agent's page) connects
again on its own when its connection drops: the web server restarted,
the laptop slept, the network changed, or a tablet's browser closed the
connection of a tab in the background. The agent never stopped; the pane
replays its screen when it is back.

It tries after 1 second, then waits twice as long each time, up to 30
seconds. While it tries, the pane says "Reconnecting…" (only after a
second, so a quick return shows nothing). After 10 failed tries within 5
minutes it stops and says so, with the last reason and **Reconnect**.
Showing the page again, coming back online, or going back to the page
tries once at once, even then. A connection that closes while the page is
hidden is normal and never counts. A refusal (sign in, not allowed, an
ended session) shows **Reconnect** at once.

```yaml
# config/local/user.yml
panes:
  reconnect_seconds: 1 # the first wait
  reconnect_max_seconds: 30 # the longest wait
  reconnect_max_failures: 10 # failed tries within the window before it stops
  reconnect_window_seconds: 300
  connect_timeout_seconds: 10 # a try not connected by then has failed
```

### Files dropped onto an agent's terminal

Drag one or more files onto an agent's terminal pane, paste a copied file
or screenshot into it, or press **Attach** in its pane bar (the way in on
a touch screen). The browser may be on another machine than Den: the file
travels over Den's own HTTPS, with no shared folder or file sync. Den
writes it on the agent's machine and types its absolute path at the
cursor, as a native terminal's drop does. Several files are typed
space-separated, each shell-quoted when it needs to be, with a trailing
space and no Enter. A paste of plain text stays a normal paste.

- Each file goes to `<state>/uploads/<session id>/<time>-<name>`: the
  file 0600, its folder 0700, outside every repo. The name keeps only
  letters, digits, spaces and `._+@()-`, never a folder part.
- While a file is over the pane, it says "Drop to attach to <agent>". Each
  file gets a chip with its progress, then "attached" or the reason it
  wasn't (too big, the session ended, the upload failed).
- The route is `POST /api/sessions/<id>/uploads?name=<file>`, the body the
  file's bytes. It answers `{ ok, path, bytes }`. It is shell-grade, with
  the terminal's own checks: CSRF, a signed-in person beyond loopback, and
  an agent's token for its own session only. Every upload, and every
  refusal, is audited with the actor and the reason: `too_large`,
  `not_found`, `exited`, `bad_request`, and the request checks'
  `agent_forbidden` (another session's) and `csrf`.
- Files older than `keep_days` are removed (checked at most once an hour,
  on an upload).
- `<cli> agents files <id> [-w <ws>] [--json]` lists an agent's uploads,
  newest first: when, size and path. A path the agent prints, an upload's
  among them, downloads from its ⌘-click menu (see Links, above).

```yaml
agents:
  uploads:
    max_bytes: 26214400 # 25 MB; a bigger file is refused, naming this key
    keep_days: 7 # then pruned
    # dir: /absolute/path # default <state>/uploads
```

| Key         | Values                            | Default           |
| ----------- | --------------------------------- | ----------------- |
| `max_bytes` | bytes, a whole number, 1 to 4 GiB | 26214400 (25 MB)  |
| `keep_days` | days, above 0 to 3650             | 7                 |
| `dir`       | an absolute path                  | `<state>/uploads` |

A repo's own secrets are inside the agent's project, so the fence alone
would serve them. `agents.files.deny` lists globs that are never a link
or a download, applied after the fence, with the same 404 and audit:

```yaml
agents:
  files:
    deny: # replaces the defaults; [] turns it off
      - .env
      - .env.*
      - "*.pem"
      - "*.key"
      - config/secrets/**
```

- A glob without `/` matches any one part of the path below the root:
  `.env` refuses `app/.env`, and a folder named `.env` with all inside it.
- A glob with `/` matches the whole path below the root.
- `*` is any run within one part, `**` any run of parts, `?` one
  character. Case never counts (`.ENV` is `.env`): macOS disks ignore it.
- The defaults: `.env`, `.env.*`, `*.pem`, `*.key`, `*.p12`, `*.pfx`,
  `id_rsa*`, `id_dsa*`, `id_ecdsa*`, `id_ed25519*`. To add to them, list
  them with yours.
- A file a repo merely ignores in git is not refused: build output and
  logs are ignored too, and are what a person most often downloads. Name
  a secret's pattern here.

### Subagents' model and claude.ai connectors

Claude Code's subagents (the Agent tool's, Explore and general-purpose
among them) otherwise run on whatever their definition or the call says,
often the agent's own model. Den runs every subagent of a den-claude
agent on Sonnet by default, Explore included. It passes the model forced
(`CLAUDE_CODE_SUBAGENT_MODEL` with `CLAUDE_CODE_SUBAGENT_MODEL_FORCE`,
Claude Code 2.1.257 or later), so a subagent's own definition can't pick
a costlier one.

Den's agents also leave out the account's claude.ai connectors by
default: an agent has Den's MCP and nothing the account added on
claude.ai.

```yaml
agents:
  subagents:
    model: sonnet # every subagent, Explore too; `inherit`: the runtime decides
  claude_ai_connectors: false # true: agents load the account's claude.ai connectors
```

| Key                           | Values                                                   | Default  |
| ----------------------------- | -------------------------------------------------------- | -------- |
| `agents.subagents.model`      | `sonnet`, `haiku`, `opus`, a full model id, or `inherit` | `sonnet` |
| `agents.claude_ai_connectors` | `true` or `false`                                        | `false`  |

With `agents.claude_ai_connectors: true`, an agent loads Den's own MCP
servers and the account's claude.ai connectors, nothing else. Den then
starts Claude Code without `--strict-mcp-config` (which keeps the
connectors out too) and keeps every other server out by name in the
agent's settings: the person's user-scope and this folder's local-scope
servers in `deniedMcpServers`, and the project's `.mcp.json` servers in
`disabledMcpjsonServers`, with `enableAllProjectMcpServers: false`. Off,
the agent starts with `--strict-mcp-config` as before.

Both keys are the org's: set in a person's `config/local/user.yml` they
do nothing, and `<cli> doctor` says so. A persona's `subagent_model` wins
over `agents.subagents.model`; its `inherit` turns Den's off for that
persona. On a Claude Code older than 2.1.257 the model is a fallback
only (Explore may still run on the agent's model); `agents doctor` warns
(`--json`: `subagents.forced`). A change applies when an
agent next starts or resumes. `<cli> agents doctor` shows the org's model,
connectors, each persona that overrides it, and each agent's model as it
last started (`--json`: `subagents`). The agents list (`subagentModel`,
`subagentModelFrom`) and the agent's pane bar show it too.

A bad key under `agents:` stops listing agents and reading their helpers,
on the CLI and the web, until it is fixed; stopping an agent still works.
A bad key under `sessions:` matters only when a plain session starts (its
cap); `validate` and `doctor` name it.

A runtime other than Claude Code shows no helpers: Den says it can't tell
which helpers that agent started.

### Stopped agents: Resume, Start fresh, Remove

An agent that stops stays in the list, below the running ones (AG-14, the
stopped-agents slice), in one **Stopped (n)** group at the bottom. The
group starts open with 3 or fewer and closed with more, and stays as a
person left it (in this browser). Each row is one line: a hollow dot, the
name, a chip (**Stopped**, **Exited** or **Interrupted**, when Den or the
machine restarted under it), when, **Resume**, and **⋯** with Start fresh
and Remove. Its persona, id, runtime, folder and why it stopped ("Stopped
by you 22:13", "Exited (code 1)") are in its tooltip, and in its pane,
which opens as before with Resume and the same ⋯. A stopped agent shows no
helpers. What the actions do:

- **Resume** continues the same conversation. Den runs the runtime's own
  resume with the conversation id it saved (Claude Code: `--resume <id>`).
  The agent comes back in the folder it had, with its project and its
  grants. A grant you took out of the config since is gone; one you added
  is not taken. Resume is never a new conversation fed the old prompt.
  Den decides before it launches. For Claude Code it looks for the
  conversation's transcript (`<id>.jsonl` under
  `$CLAUDE_CONFIG_DIR/projects`, else `~/.claude/projects`): if it is
  there, or someone typed in the last session, the resume is
  `--resume <id>`. If not, nobody ever typed, so Den starts fresh under the
  same id, folder and scope, and says "nothing to resume yet; started
  fresh" (the route adds `fresh: true`). For a runtime Den can't check,
  the record decides: every launch marks it `launched: true`, and a
  launched record resumes. As a backstop, if the runtime still says there
  is no conversation, Den starts fresh once and says so.
  If a fresh start says the id is already in use, Den resumes once
  instead. If both fail, the CLI exits 1 and the route answers 502 with
  code `resume_failed`, naming the id and Start fresh.
- **Start fresh** starts a new conversation: same persona, project and id.
- **Remove** takes the row away in one click. The toast offers **Undo** for
  10 seconds. Den keeps the removed record for an hour, then forgets it. It
  never touches the runtime's own history.

**Stop waits for the agent to end.** `agents stop <id>` returns once the
session has ended, so a resume right after it works. It waits up to 5
seconds. If the session is still running then, it prints `<id> is still
stopping` and exits 1. `--no-wait` returns once TERM is sent. The route
`POST /api/workspaces/<ws>/agents/<id>/stop` answers the same way: 200
with `{ ok, agent, wasRunning, stopped: true }` once the session has
ended, or 202 with `stopped: false, stillStopping: true`.

A runtime that can't resume (codex, gemini, grok), or an agent with no
saved conversation id, shows Start fresh in Resume's place (⋯ has
Remove), and says why in its tooltip. **Clear
stopped**, beside + Start agent, removes every stopped agent in view. A
running agent is never removed: stop it first. None of this asks for the
admin password.

**After a restart**, the agents it cut off show Interrupted, and one line
sits above the list: "2 agents were interrupted when Acme restarted ·
Resume all · Review". Resume all resumes each one that can. Review marks
them and moves to the first. Agents whose persona is `standing: true`, or
has `resume_on_restart: true`, resume on their own when the web server
starts.

**One agent's own setting.** In an agent's ⋯ menu, **Resume after a
restart** turns this on or off for that agent only, over its persona's.
Until you set it, the menu shows the persona's setting, tagged
"persona's". From the CLI:

```sh
<cli> agents set <id> resume_on_restart on    # or off, or default (the persona's)
```

Only a person can change it, never an agent.

**The same permission mode on every resume.** An agent resumes in the
mode it started in: from its Resume button, from Resume all, and on its
own after a restart. Changing its persona's mode, or the project's,
later changes only the agents that start after that.

**One mode for every agent.** Set once in Settings › Agents › Mode for
every agent, or in user.yml. An agent runs in the mode chosen for it
(`agents permission <id> <mode>`), else its project's, else this one,
else its persona's. Only a person sets it. A change reaches running
agents on its own: each is restarted after its turn, the same
conversation, in the new mode.

```yaml
# config/local/user.yml
agents:
  default_mode: auto # ask, edits, auto or all; unset: each persona's
  mode_check_seconds: 30 # how often Den looks for a changed mode
  trust_check_seconds: 5 # how often Den looks for a folder-trust question
```

**The folder-trust question.** Claude Code asks once per folder whether
to trust it. While an agent's start waits on that question, its row, its
pane and the bell say "Waiting: trust this folder?". The answer is the
person's: Den never types it. After a No, the agent ends, and its row and
the bell say "Didn't start: this folder isn't trusted. Resume and choose
Yes." A relaunch from a handoff keeps the folder the agent ran in, so a
folder it was trusted in is never asked about again.

**A conversation that was never written.** Resume asks the runtime
whether the conversation exists (its transcript). One that was never
written (its start ended at the trust question, say) starts fresh under
the same id, never `--resume`. If the agent has a handoff on file
(handoff.md, or the newest kept one that passes the check), that handoff
is the new conversation's first prompt. If the runtime refuses the id
both ways, a new conversation starts. A relaunch that ends before its
conversation exists is undone: handoff.md comes back and the rotation is
due again. `agents relaunch <id> --from-handoff [<file>]` (and Relaunch
from its last handoff in a stopped agent's ⋯ menu) relaunches from the
newest handoff when no rotation is due.

**Back after the machine restarts.** Every agent that was running comes
back on its own conversation, project and mode, not only standing
personas and those with `resume_on_restart`. An agent someone stopped
stays stopped, and one set to `resume_on_restart off` waits for its
Resume. Den waits for Hub first, so they start with Hub's tools; if Hub
doesn't answer in time they start anyway, the bell says how many
started without Hub, and Den restarts each once Hub answers.

```yaml
# config/local/user.yml
agents:
  restore_on_boot: false # true (the default): only standing and resume_on_restart
  restore_hub_wait_seconds: 120 # how long to wait for Hub first
```

**Removed on their own.** Stopped agents can go after a while:

```yaml
# config/local/user.yml
agents:
  remove_stopped_after: 7d # never (the default), 1d or 7d
```

An interrupted agent is never removed this way. Any other value fails,
naming the key.

The CLI does the same:

```sh
./bin/acme agents list --stopped            # only the stopped ones
./bin/acme agents resume planner            # the same conversation
./bin/acme agents resume --all-interrupted  # every interrupted one that can
./bin/acme agents rm planner                # one stopped agent
./bin/acme agents rm --stopped [-w north]   # every stopped one
```

The routes (a person's only, audited): `POST
/api/workspaces/<ws>/agents/<id>/resume`, `…/fresh` and `…/remove`, and
`POST /api/agents/clear-stopped` (`{ workspaces }`), `/api/agents/restore`
(`{ agents }`, the Undo) and `/api/agents/resume-interrupted` (`{
projects }`).

### An agent's environment

An agent's environment starts empty and gets, in order:

1. `PATH`, `HOME`, `USER`, `LOGNAME`, `SHELL`, `TERM` (default
   `xterm-256color`), `COLORTERM`, `LANG`, `LC_*`, `TZ` and `TMPDIR` from
   yours (`PATH` with the login shell's and the runtimes' install
   directories added: [Runtimes](#runtimes));
2. the variables its runtime names (`envPassthrough`; den-claude:
   `CLAUDE_CONFIG_DIR`);
3. the runtime's launch env;
4. the distribution's: `GIT_CONFIG_*` when agents sign commits
   ([Agents' commit signing](#agents-commit-signing));
5. `DEN_AGENT=agent:<id>` and `DEN_ACTOR_TOKEN_FILE` (below).

Then every runtime's `scrubEnv` is removed (den-claude: `CLAUDECODE` and
`CLAUDE_CODE_*`), whatever put it there. Nothing else of yours reaches it:
not your tokens, not your shell's other variables, and not the Claude Code
session you started it from (its session id, messaging socket and token,
and the child-session marker that turns transcripts off). The agent record
still holds no env. The agent's MCP server gets the distribution's location
(`DEN_ROOT`, `<PREFIX>_ROOT`, `<PREFIX>_HOME`, when set) in its own config,
so it reaches the same distribution.

`<cli> doctor --probe` checks this through the real session host: it runs a
short probe session for a plain session and for each available runtime's
agent env (built as `agents start` builds it, running the probe instead of
the runtime's CLI). The probe prints key names and whether each is
credential-shaped, never values. Doctor exits 1, one row per finding, when a
runtime's `scrubEnv` name or a credential-shaped variable reaches either.
Without the PTY module it says the probe is unavailable; that is not a
failure. Plain `doctor` never starts a session; when agents are configured it
adds a note to run `<cli> doctor --probe`.

### Agents' commit signing

Agents Den starts sign their git commits with an SSH key of their own,
never with yours. The agent sandbox keeps your GPG agent out of their reach,
so a commit your git would sign with GPG can't be signed by an agent.

Which key, at each agent start:

| `agents.git`          | Your git signs commits | The agent signs with              |
| --------------------- | ---------------------- | --------------------------------- |
| `signing: off`        | either                 | nothing: commits are unsigned     |
| `signing_key: <path>` | either                 | that key                          |
| unset                 | yes                    | the install's own key (made once) |
| unset                 | no                     | nothing: nothing changes          |

"Your git signs commits" is `commit.gpgsign` as your git sees it in the
agent's folder: the repo's own config, then your `~/.gitconfig`.

The install's own key is an ed25519 key with no passphrase in
`<state>/agent-signing/key/` (`id_ed25519`, its `.pub` and an
`allowed_signers` file). Den makes it at the first agent start that needs
it, once, even when two starts race. Every agent of the install can read
it in its sandbox; none can change, move or replace it (Den's state is
read-only to them). The start line that made it prints the `gh` line below.

A key of your own is per machine, so it usually goes in
`config/local/user.yml`; the org config can set one too, and user.yml's
wins. Agents read that key and its `.pub` in their sandbox as single
files, never their folder. Keep it outside Den's state folder, or inside it
only under `<state>/agent-signing/`: anywhere else in the state folder, and
in an edge's key folders or another install's state folder, agents can't
read it, and `<cli> doctor` says so.

```yaml
agents:
  git:
    signing: on # or off: agents' commits and tags are unsigned
    signing_key: ~/.ssh/den_agents # absolute, or ~/; no passphrase
```

Each agent gets it as git's own `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_n` /
`GIT_CONFIG_VALUE_n` in its environment: `gpg.format ssh`,
`user.signingkey <the key>`, `commit.gpgsign true`, and for the install's
own key `gpg.ssh.allowedSignersFile` (so `git log --show-signature`
verifies). These sit above every
config file and write none, so your `~/.gitconfig` (and your own GPG or SSH
signing) is never changed, and nothing you run yourself signs with the
agents' key. An agent can't type a passphrase, so make the key without one:

```sh
ssh-keygen -t ed25519 -N "" -C "Den agents" -f ~/.ssh/den_agents
```

`<cli> doctor` proves it: a commit in a temp repo, signed with the key and
checked with `git verify-commit` against its `.pub` (a ✗ row, exit 1, when
it doesn't verify, naming the step). It also prints the line that makes
GitHub show the agents' commits as Verified, once:

```sh
gh ssh-key add ~/.ssh/den_agents.pub --type signing --title "Den agents"
```

`gh` needs the `admin:ssh_signing_key` scope for it
(`gh auth refresh -s admin:ssh_signing_key`). An agent called `git` (an
`agents.git` block with only `grants`) is still an agent.

Setting up a machine account for agents, and giving one agent its own:
[agents-machine-account.md](agents-machine-account.md).

An agent's commits are signed with the agents' key. Their name and email are
`agents.github.name` and `.email`, else `agents.git`'s; where none is set,
git's own name and email for the repo or the person are kept, so GitHub shows
the commit as Verified when the agents' key is on the person's account. An
agent's git refuses a signature with any other key before the
commit exists (code `agent_unknown_signing_key`), GPG included, and
`<cli> doctor` warns about a repo whose own config turns commit signing on
while agents have no key (`agents:commit-key:<repo>`). With `agents.git.signing: off`, agents'
commits and tags are unsigned, whatever the repo's config says, and an
asked-for signature is refused; the name and email still apply.

Commits Den makes itself (the pin commit after an update, managed files
pull requests) follow the same rule for name and email, and use the
placeholder `Den agents <den-agents@noreply.den.invalid>` only where git
has none. These commits can carry the person's name and email, so only the
signing key, never the email, tells them from the person's own.

The key in force is `agents.git.signing_key`, else the install's own key
once an agent start has made it. Den's own pin commits sign with the same
key. With no key in force, agents' commits and Den's pin commits are
unsigned, and `<cli> doctor` says so as information: "not signed: no
agents' signing key", with the fix (issue 730). With `agents.git.signing:
off` it says "not signed: agents.git.signing is off".

After a self-update, Den commits the new pin itself. With no key in force, it
first reads the branch's rules on GitHub through `gh` (a ruleset's
`required_signatures` rule, or classic branch protection where `gh` can
read it). When the branch requires signed commits, Den doesn't push to it:
it opens a pull request for the pin instead, since GitHub signs its own
merge, and the bell says why. When `gh` can't read the rules, Den pushes as
before.

### An agent's token

`agents start` (the CLI or the Projects page) mints a random `den_at_…`
token for the agent and writes it to a file of the agent's own
(`<state>/actor-token/<id>/token`, 0600, in a 0700 folder). The session's
environment names the file (`DEN_ACTOR_TOKEN_FILE`), never the token, so
`ps` never shows it. Den keeps only its hash (`actor-tokens.json`, 0600, in the state dir) with the
agent, its project, its grants and its session. Stop revokes it, and so
does the session's end; resume mints a new one and the old one stops
working. The `<cli>` and the MCP server Den starts for the agent send it, so
the server audits their calls as the agent, from the token, never from a
header (agent headers without the token are recorded as an unverified
claim).

**Den's state is read-only to an agent's session** (issue 936). An agent
runs as you, so each agent's session starts inside the OS sandbox:
`sandbox-exec` on macOS, `bwrap` (bubblewrap) on Linux. Inside it:

- Den's state folder and the install's `config/local` (where `user.yml`
  is) can't be written. The agent can't change its own record, its mode or
  the settings. Den's server does the writing an agent asks for: its MCP
  server is a client of the server.
- The gate store's settings (the machine's gate settings and test boxes)
  can't be written. Its slot queue can, so `gate run` and the MCP slot
  tools work as before.
- The agent's own token can be read. Den's other files are read only
  where the agent's tools need them.
- On macOS, unix sockets can't be reached, except the system's own and
  the agents' message sockets (and the SSH agent's, when the session has
  one). On Linux, the sockets in your tmux and runtime folders
  (`XDG_RUNTIME_DIR`) and the container engines' sockets are hidden;
  sockets elsewhere can still be reached. On both, the terminal host's
  socket can't be reached. A session started there
  would run outside the sandbox. So `<cli> agents list`, `start` and
  `stop` don't work from an agent's shell. An agent starts another with
  the `agent_create` tool.
- Programs that run as root (setuid: `ps`, `top`, `sudo`) can't start, and
  Docker's socket, like every outside daemon's, is refused. `sudo` is
  refused inside a session on purpose: an agent never runs as root. Agents
  use `pgrep`/`pkill` and Den's status tools. Docker is full control of the
  machine: whether an agent whose work needs it runs with its own sandbox
  off (`agents.<id>.sandbox: off`, which lifts every other limit too) is
  your call alone. Never add Docker's socket to `agents.sandbox_sockets`:
  that hands it to every agent.
- The agent's own folder (`<state>/agent-files/<id>`) stays writable:
  `handoff.md`, its notes, the hooks' counts. The launch files Den writes
  there (its Claude settings, its MCP config) don't.

The start line and `<cli> agents doctor` name every agent that runs
outside the sandbox, and why: no `bwrap` on this Linux machine, an agent
from before the sandbox, or the setting below. A write the sandbox
refuses shows the agent a plain reason and what to use instead (a Den
hook after each tool, for personas with Den's hooks on), never only a
permission error.

The sandbox is on for every agent started new. An agent that existed
before your Den had the sandbox keeps starting as before until you turn
it on: Den asks once, as a held write in the bell (Turn on), and
`<cli> agents doctor` warns "Sandbox is off for N agents". Turn on sets
`agents.sandbox: on` in `config/local/user.yml`; each of those agents goes
into the sandbox at its next start, and one you set to `off` stays off.

The sandbox is on by default. To turn it off, for every agent or for one,
set it in `config/local/user.yml` (agents can't write that file). Den
refuses this setting in the distribution's config, since agents may edit
that file:

```yaml
agents:
  sandbox: on # or off, or required
  sandbox_sockets: [/var/run/some-tool] # more socket folders it may reach
  some-agent:
    sandbox: off # this agent's sessions start outside it
```

An agent can ask for this instead, with the held write
`agent_sandbox_set { agent, on, reason }` (issue 1328). Turning one
agent's sandbox off always waits for your own Allow; the Review names the
agent, the change and the reason, and says so when an agent asks for
itself. Back on runs as the approval policy says. Den writes only
`agents.<id>.sandbox` (comments and every other key stay), notes when,
why and who asked, and restarts a running agent after its turn on the same
conversation. `<cli> agents doctor` lists every agent whose sandbox is off,
with when and why.

The setting follows the agent's lifecycle. Removing an agent drops its
`agents.<id>.sandbox` and its note (an agent brought back with Undo starts
in the sandbox). Adding an agent (`agent_create` or `agent_import`) whose id
has its sandbox off, or while `agents.sandbox` is off for the machine, waits
for your own Allow too, and the Review says why.

### Changing a setting for the person: `setting_change` (issue 1371)

An agent can't write `config/local/user.yml` (its sandbox closes the file),
so it asks for a setting instead of handing you a YAML edit. The held write
`setting_change { key, value, reason }` (or `<cli> config propose
<key>=<value> --reason "<why>"`) names one setting by its dotted name, as
`<cli> config` and Settings know it (`sessions.max_concurrent`,
`agents.max_concurrent`, `web.agent_view`, `held_writes.wait_minutes`, and
the rest). `value: null` puts Den's default back.

- Den checks the key and the value with the same checks Settings and
  `config` use, and den-config's own readers, before anything is held. An
  unknown key (a typo names the key it is closest to), or a value they
  refuse, comes back at once with why.
- The Review shows the key, its value now, the new one and the reason.
- A setting that widens what agents can do is marked so, and only your own
  Allow runs it: every key in `USER_ONLY_WIDENING` (`src/shared/den-config.ts`:
  an agent's grants and sandbox, `agents.sandbox_sockets`, `mcp.actions`,
  `web.edge_unattested`, `web.allow_plain_http_remote`, the 1Password token
  source), the approval policy itself (`approvals.*`), and the programs and
  runtimes Den runs (`editor`, `terminal`, `agents.runtimes.*`) on a strict
  install. One agent's sandbox stays `agent_sandbox_set`'s.
- Every setting Settings keeps as the person's can be asked for (issue
  1391): `agents.default_mode`, `server_agent.self_update`,
  `hub.allow_tools`, `hub.delivery_loop`, `hub.url` (a new address drops
  the old token, as Settings does), `alerts.desktop`, `alerts.phone`,
  `alerts.quiet.from`/`to`, `editor_open`, each `embed.*` setting,
  `web.machine_name` and the rail's `shell.dock`, `shell.collapsed` and
  `shell.pins`, each checked as Settings checks it. `editor`, `terminal`
  and `editor_overrides.<language>` take only an editor or terminal Den
  knows; `agents.runtimes.<id>.bin` an absolute path to a program.
- `secrets.*` takes references only: `env:NAME`, `file:/path`,
  `keychain:service` or `op://vault/item/field` for the 1Password token,
  `{ vault, item, field }` for a ref, an env var's NAME for a key. A raw
  secret is refused, without being shown, with "did you mean a
  reference?".
- It fails closed: a setting is routine only when `NARROW_SETTINGS`
  (`src/ui/cli/setting-change.ts`) names it, a timeout, interval, cap or
  retention that changes how fast or how much Den does. Every other one
  widens, among them the limits that guard sign-in (`web.approve_*`,
  `web.pair_requests_per_minute`), agents' views of your pages
  (`web.agent_view*`), `web.local_reads_need_proof`, `web.bridge_listen`,
  `agents.issue_writes*`, what
  keeps running (`agents.keep_running_after_logout`,
  `services.restore_on_boot`) and `held_writes.wait_minutes`. A test places
  every key `setting_change` takes on one list or the other.
- The card shows the new value whole, never cut. A value too long to read
  there (over 2000 characters) or text with control characters is refused.
- **Per category (issue 1371 Part 2).** Each key has a category: limits
  and performance, look and layout (low), integrations (editors,
  terminals, runtimes, Hub, GitHub: medium), network and access (`web.*`,
  `embed.*`, `hub.url`: high), and agent powers (the sandbox, grants,
  approvals, `mcp.*`, secrets: high, and always widening; `install_mode`
  widens unless the new value is `strict`).
  Settings › Agents › "Agents changing settings" holds one choice per
  category (`approvals.settings` in `user.yml`): change without asking
  (tell me), ask me, or never. Agent powers offer only ask or never. With
  none set, limits and look change without asking; network and agent
  powers ask; integrations ask on a strict install and change without
  asking on a personal one. Never refuses the ask and names the row. A
  widening key always waits for your own Allow, whatever the choice. A
  change made without asking still writes its audit line, and your updates
  say so.
- On Allow, Den checks again, keeps a copy of the file (the state folder's
  `settings-backups/`, the newest 20), writes only that key (comments, order
  and every other key stay) and adds an audit line naming the key, the old
  and new values and who asked. A setting Den reads when it starts says so,
  and the agent then asks for `den_restart_server`.
  The backups are copies of the whole file, mode 600 in the state folder:
  a value you later take out of `user.yml` stays in them until they roll
  over (the newest 20 are kept).

`agents.max_concurrent` is one of the agent limits set per machine in
`user.yml` (issue 1373, above), so `setting_change` can ask for it too.

With `required`, an agent whose sandbox can't apply on this machine
doesn't start: the start says why. On Linux, Den runs `bwrap` once to
check it works here, not only that it is installed.

This first slice covers Den's state. It doesn't limit what a session can
reach over the network on this machine, or files outside Den's state that
you can write. Agents' messages to each other's sessions stay open inside
it, so an agent can ask another session, which may run outside a sandbox,
to act for it. Later slices do, when an agent runs as its own OS user.

Migrating: nothing to do. Agents you start after the update run in the
sandbox; your existing agents keep running as before until you Allow
Turn on (or set `agents.sandbox: on`). On Linux, install `bubblewrap`
(`bwrap`) first; without it agents start outside the sandbox and doctor
says so, unless you set `agents.sandbox: required`.

On macOS a program inside the sandbox can't start a sandbox of its own,
so Claude Code's own Bash sandbox setting doesn't work in an agent's
session. Den's sandbox covers that session.

**The token counts only from the agent's own processes.** For each
connection, Den finds the process on the other end (macOS: `lsof`;
Linux: `/proc`). It then checks that process runs inside the agent's
session (the session's own pid, as the session host recorded it). The
same token from any other process, even one running as you, is refused
(403 `agent_token_elsewhere`), with an audit row naming the agent, the
pid and the route. So is a caller Den can't place, and one that isn't on
loopback. `agents.token_binding: false` turns this off, for a host where
the lookup can't work.

Den starts that lookup as the connection arrives, without holding up
other requests, so a busy Den (just after restarts, say) still places an
agent's own calls. An agent's request waits for it at most
`agents.token_peer_wait_ms` (default 30000), then is refused as from a
process Den couldn't place. The audit row names both pids: the caller's
(`?` when not found) and the agent's own.

```yaml
agents:
  token_peer_wait_ms: 30000 # ms, 0 to 600000
```

Den finds an agent's caller with the same lookups, so their limits
(Settings › Server, `config process_lookup.*`) count here too:

```yaml
process_lookup:
  first_seconds: 5 # the first try, 0.5 to 600
  retry_seconds: 20 # the try after it ran out of time, 1 to 600
```

An attention mark Den never took (no answer, or a refusal) is written to
the agent's own files folder (`agent-hooks-lost.jsonl`), and `doctor`
shows a warning per agent with marks lost in the last day: how many, and
the last reason.

When Den can't place a caller, the audit row says why: the lookup timed
out, failed, found no matching connection or more than one, or was
still running when the wait ended. A caller that had already closed its
connection is refused all the same, but nothing is there to answer, so
its row says "the caller had gone" (reason `token_caller_gone`) and it
isn't counted as a refused agent.

An agent's hooks (its attention mark for the bell, the Hub inbox check)
stay connected long enough for a busy machine to place them, and try
again when a call fails or is turned away. These are Settings
(Settings › Agents, or `config agent_hooks.*`, in user.yml), read when
an agent starts:

```yaml
agent_hooks:
  timeout_seconds: 20 # each try's wait, 1 to 600
  retries: 2 # tries after the first, 0 to 10
  backoff_seconds: 1 # the first pause, doubling, 0 to 60
```

An agent's token reaches only its own session's routes, and never a
shell-grade route, `/api/web/*`, sign-in or sign-out, or the admin
password's routes: it can't set the admin password, use it for sudo or
start another agent (403
`agent_forbidden`). A person's credential never reaches a session:
`DEN_PERSON_TOKEN`, a person token's value and a path to `web.secret` are
always removed, and `sessions start --keep-env` of one is refused and logged.
An agent runs as your OS user, so it could still read `web.secret` itself;
the token keeps what Den does on its behalf attributable and bounded.
**The boundary is the server's token rules** (above), not a deny list.

**The deny list is a convenience, not the boundary.** den-claude passes
Claude Code a settings file (`--settings`) whose `permissions.deny` lists
`Read` of `<state dir>/web.secret` and `<state dir>/sessions/**`, and
`Bash` rules in Claude Code's wildcard form for the path
(`Bash(*<state dir>/web.secret*)`, and each of `cat`, `head`, `tail`,
`less`, `more`, `xxd`, `od`, `strings`, `base64` and `cp` followed by it),
spelled as an absolute path, under `~` and under `$HOME`, with a path that
has spaces also backslash-escaped. It binds cooperating agents only: an
agent that ignores its permission config can read the files anyway. And
it does not catch every spelling: a path relative to the agent's cwd
(`cat ../.den/web.secret`, say), another program, a script or a copy under
another name all get past it. The server's token rules (above)
are the boundary: whatever an agent reads, its token reaches only its own
session's routes, never a shell-grade route or the admin password's.
OS-user isolation
(a separate user, a container, a sandbox) is not in 0.4.x. `web logout
--all` revokes every agent's token (above, under Signing in).

**What the scope does not do.** An agent's MCP scope binds cooperating
agents only. A runtime with a shell can still run `<cli>` itself, outside
the scoped MCP server, and reach other projects (with its own token, so
it is audited as the agent); WS-3a closes that later. And the user's own Claude Code settings and hooks
(`~/.claude/settings.json`, its hooks, a project's `.claude/`) load in a
den-claude agent, as in any `claude` you start.

### Personas

A persona is a markdown file: YAML front matter, then the role prompt. It is
a Claude Code agent file, read as it is, plus a few keys of Den's own:

```markdown
---
name: planner # the id (or `id:`; default: the file name)
display_name: Rita # optional; shown as "Rita (reviewer)"
role: planner # a role (see Roles); a sentence here is the description
category: engineering # see Categories; default: the role's
description: Writes stories and their acceptance criteria. # one line
model: some-model # optional; `inherit` means none
model_version: latest # or a pinned version of the model (`version:` is still read; New persona and Edit write both, the same, for older Dens; doctor notes `version:` alone, or the two differing)
persona_version: v3 # optional: a readable name for this version of the persona
subagent_model: haiku # its subagents' model, over agents.subagents.model; `inherit`: the runtime decides
allowed_commands: [npm test] # extra plain prefixes allowed without asking
tools: Read, Grep # hints for the runtime; Den restricts nothing with them
standing: true # starts with its workspace (later slices)
context: [docs/specs, the design system] # what to read first
runtime: generic # default den-claude
permission_mode: ask # ask, edits, auto or all (Claude Code's own modes still read)
den_hooks: false # Den's guardrail hooks for this persona (see Guardrails)
den_instructions: false # Den's shared instructions for this persona
argv: ["some-cli", "--model", "{model}", "--mcp-config", "{mcp_config}"]
---

You are the planner. …
```

**Editing a persona** (the Personas page's Edit, or a held
`persona_update`) rewrites only the fields the form has: name, role,
category, description, runtime, model and its version, mode, allowed
commands and the instructions. Every other key in the file (`subagent_model`,
`persona_version`, `tools`, `context`, `den_hooks` …) is kept as it was
(issue 978).
`persona_update` also takes `subagentModel`, written as `subagent_model`
(issue 110: the Coach's Apply proposes it).

**A persona's version** (issue 137) is the sha256 of its file, so any edit
makes a new one; `persona_version` gives it a readable name. An agent
records the version it started with, and while its persona's file differs,
the agent's row says so (`personaNewer` in `/api/agents`: the new version's
name, else its hash's first 7 characters).

Den ships no personas (issues 2153 and 2350): they come from Den Hub. Den
lists what its Hub link offers (issue 2152), your own on this machine, and a
project's own in `.den/personas` in its repos. A linked Den also tells Hub
which Hub personas it uses (issue 2364): each one's slug and version, and how
many agents use it. It sends nothing else about those agents. With no Hub link the list says
"Connect a Hub to get personas" and offers none. `agents.persona_packs` is
deprecated, with no removal date: a listed pack still loads, ahead of Hub's
personas, with its files read as they are (a pack's own rules text stays in
the file), and `doctor` and the health page say so. It stays until the issue
2978 route exists and the installs that use it have moved. Den no longer
ships a default pack, so `agents.default_pack` is read and ignored; base
personas move to Hub starters. Only a running agent on one of Den's old
built-in personas moves by itself: when Hub has a persona with its id as the
slug, it moves to `hub.<slug>` and its record is updated. An agent on a pack,
project or local persona never moves, so a file that is missing for a moment
changes nothing. A persona missing on two checks in a row is flagged in the
log and the bell (a project persona in the log only,
`persona_not_in_project`), and its agent keeps running.
The starter ids map one to one: `be-dev`, `devops`, `fe-dev`, `orchestrator`,
`planner`, `reviewer`, `tester` and `ux-designer` become `hub.<id>`. The
`came-with-den` folder an older Den kept is no longer read: the first run
first copies every file you changed or added there into your own personas
(under a free id when the name is taken), points the agents that ran on it at
that copy, and then renames the folder (and `came-with-den.json`) to
`came-with-den.bak-<date>`, never deleting it. If a copy fails, nothing is
renamed and Den tries again. An agent's own tools (`whoami`) say its `persona` and
`personaOrigin`.

A folder of personas is a directory of persona files. A pack with an `agents/` directory
inside (a Claude Code plugin) is read from there, so a plugin's agents are
used without converting them. Files without front matter (a README) are
skipped; two files with one id in a pack, or a pack that isn't a directory,
are errors naming the file or the key.

**A project's personas** (0.4.48) live in its repos, in
`.den/personas/<id>.md`, in the same format. Den reads them from what each
repo has checked out (its main branch, another branch, or a worktree the
repo points at), so committing one shares it with everyone working on that
repo. Only that project's agents see them, and the Start dialog marks them
**project**; they are read-only on the page (change the file in the repo).
With two repos naming one id, the project's first repo wins.

**Your own personas** live in `<stateDir>/personas/<id>.md` (0600), in the
same format, read last: one wins over a pack's persona of the same id. Per
id the order is yours, then the project's, then the distribution's, then
Den Hub's.

Each agent's record keeps the persona it started with: its id, where it
came from, and a hash of its file (`personaOrigin`, `personaHash`), so a
newer version can be told apart later.
Settings › Personas lists every persona with the Start dialog's search and
chips: **View** (or **Edit** for your own), **Duplicate**, **Delete** (your
own only) and **+ New persona**. A built-in or distribution persona is
read-only; Duplicate makes your own copy to edit. "newer available" marks a
persona pinned to an older version, with **Use latest** for your own. The
routes: `GET /api/personas/<id>` (with its instructions), `POST
/api/personas` (new), `POST /api/personas/<id>` (edit; 409 `read_only` for
one that isn't yours) and `DELETE /api/personas/<id>`. Each field is
checked: the role, category, runtime, model and version must be registered,
the description one line of at most 200 characters, the name at most 40,
the instructions at most 20000 characters with no control characters but
newlines and tabs. An agent's token can't create, change or delete a
persona (403); a person sets what agents may do.

**Roles.** A role is a template and a key: default instructions, a
permission mode and a command preset (read-only commands, allowed without
asking). Den's roles are `planner`, `orchestrator`, `sde`, `reviewer`,
`tester` and `designer`. Picking a role in New persona fills the form in,
never over text you typed; a role adds nothing hidden to an agent's prompt.
A distribution adds roles, and may extend a Den role's preset but not
redefine it:

```yaml
agents:
  roles:
    copywriter:
      description: Drafts release notes and site copy.
      instructions: Draft copy in the house voice. Leave drafts for review.
      mode: ask # ask, edits or all
      preset: [vale]
      category: marketing
    reviewer:
      preset: [semgrep] # added to Den's preset
```

**Categories** group personas in the Start list and Settings › Personas.
Den's are Engineering, Design, Product, Marketing and Operations; a
distribution adds more:

```yaml
agents:
  categories:
    - { id: legal, label: Legal }
```

### Guardrails: hooks, shared instructions, hand-backs

Your own and a project's persona get two things with no setup: Den's
**shared persona instructions** and, on den-claude, Den's **hooks**. Both
are Den's own files, in `src/shared/agents/guardrails/` of the package.

**Shared instructions** (`instructions.md`) are appended to the role prompt
(den-claude's `--append-system-prompt`; any runtime that takes the role
prompt gets them). They say:

- write to people plainly, in short sentences;
- never name an issue or ID without saying what it is;
- ask each decision as a numbered yes/no question;
- no caveat sections, and nothing the person doesn't need in order to act;
- read a slice of a log, or hand it to a subagent; don't poll with `sleep`;
- don't watch GitHub with `gh pr checks --watch` or `gh run watch`: call
  Den's `github_watch` tool, and Den tells the agent once when the checks
  finish (one shared watcher for the install, under one API budget);
- end a hand-back with the template below.

**Hooks** (`hooks.json`, a Claude Code settings fragment) go in the agent's
own settings file, `--settings <stateDir>/agent-files/<id>/settings.json`.
Den never writes your `~/.claude`; your own hooks still run.

- `PreToolUse` on `Bash|Read` (`pretooluse.mjs`, plain Node, no packages)
  blocks, with a reason Claude sees (exit 2):
  - reading all of a log or a large file into the conversation: a `Read`
    with no `limit`, or `cat`, `less`, or `tail` from a line (`tail +1`,
    `tail -n +1`), whose output reaches the conversation. A log is `*.log` or `*.log.<N>`, a `.jsonl` under
    `.dev-metrics/`, or a `.jsonl` under `.claude/projects/` (a transcript).
    Large is over 256 KB. `cat x.log | grep …`, `cat x.log > y`, a plain
    `tail x.log` (10 lines) and `tail -n 100 x.log` pass. The reason says to read a slice or hand the
    file to a subagent.
  - `sleep` in the foreground, alone or in an `until …; do sleep …; done`,
    `while` or `for` loop. A Bash call with `run_in_background`, and
    `sleep … &`, pass. The reason says to run in the background or use a
    wait primitive. Recent Claude Code versions have their own sleep guard,
    which answers first (and also stops `sleep … &`). The sleep is blocked
    either way; Den's hook covers runtimes and versions without that guard.
  - a `gh` write to a public repo whose title or body holds a listed name
    (issue 1127): `gh pr create|edit|comment|review|merge|close|reopen`,
    `gh issue create|edit|comment|close|reopen`, and `gh api` writes to
    issues, pulls, comments or GraphQL mutations. The text comes from
    `--title`, `--subject`, `--body`, `--comment`, `--body-file` (a file,
    or `-` from a heredoc or a pipe), `-f`/`-F` `title=`/`body=` (and
    `body=@file`) and `--input`. The list is the
    org-name gate's (`DEN_ORG_NAMES`, `DEN_ORG_NAMES_FILE` or
    `~/.config/den-dev/org-names.txt`); with none, nothing is checked.
    GitHub is asked a repo's visibility only on a hit, and the answer is
    kept 10 minutes (`--visibility-minutes`) in
    `~/.cache/den/repo-visibility.json`. Private and internal repos pass;
    a repo whose visibility can't be found is checked. The reason quotes
    the agent's own phrase and offers neutral words ("the person", "the
    project", "the company", "an internal host"), never the list. This
    check runs with `--no-guardrails` too. A list that can't be read (a
    missing `DEN_ORG_NAMES_FILE`, a line that isn't a valid regex) holds
    `gh` writes with a message saying so, and the hook's other blocks
    still run. Each list line is matched as written, so give a common
    word its own `\b` (`\bacme\b`) to keep it from matching inside
    other words.
  - Nothing else. Quoted text, heredoc bodies and other tools always pass
    (other than the `gh` writes above), and a hook that can't read its
    input lets the call through.
- `Stop` (`stop-hook.ts`) checks a turn's last message, which is what the
  person reads. With a `Hand-back` heading it gets the whole hand-back
  check; any other message gets the plain-writing part only (every ID
  explained). If the check fails, Claude is told what to fix and keeps
  going (Claude Code's `decision: "block"`). It never blocks twice in a
  row (`stop_hook_active`), so it can't loop. Den adds no `SubagentStop` hook: a subagent reports to its parent
  agent, not to a person.
- `PreCompact`, and `SessionStart` after a compaction or on resume
  (`rotation-hook.ts`), count the conversation's compactions (on
  `SessionStart` after a compaction only) and ask for a handoff once a
  rotation is due. See Session rotation, below. While one is
  due, the `Stop` hook also blocks once until `handoff.md` passes.

**Services agents reach only through their API (D47).** A repo's manifest
can say its service is reached through its API and nothing else:

```yaml
name: vault
agents: api_only
data_paths: [var/db] # relative to the repo, or absolute; ~ is home
machine: vault-vm # when it runs in an OrbStack machine
```

Den gathers these from every project's checkouts into one rules file
(`<stateDir>/agents/api-only.json`), and every den-claude agent's
`PreToolUse` hook reads it on each call, so a change applies without a
restart. A persona with `den_hooks: false` still gets this check, and only
it. With rules, the hook also sees `Write`, `Edit`, `MultiEdit`,
`NotebookEdit`, `Grep` and `Glob`. It denies, with a reason the agent sees
("use its API or its MCP tools instead"):

- `docker exec`, `attach`, `export` and `cp` into the service's containers
  (`<project>-<service>-<n>` for each service in its compose files, or a
  `container_name` there), and `docker compose exec|cp|run|attach` on its
  project, picked as compose picks it (`-p`, `COMPOSE_PROJECT_NAME`, the
  compose file's `name:`, then the folder's name);
- `docker run|create` that mounts its volumes (`<project>_<volume>`, or a
  volume's `name:`) or its data paths, `--volumes-from` its containers,
  and `docker volume inspect|rm|cp|export` on its volumes;
- reading or writing its data paths, with a tool or in a shell command;
- with a `machine`: `orb`/`orbctl` on that machine (or with no machine
  named: the default one), `ssh`/`scp`/`rsync` to `<machine>.orb.local`
  or `<machine>@orb`, Docker on that machine's context
  (`--context`, `DOCKER_CONTEXT`, `DOCKER_HOST`);
- every container engine is held to the same as `docker` (0.4.46):
  `podman`, `nerdctl`, `container`, `kiri` (and `kiri raw …`), and the
  same through `lima <cmd>`, `limactl shell <vm> <cmd>`, `colima nerdctl`
  and `colima ssh`; and the folders the engines keep VM disks and
  volumes in: `~/OrbStack`, `~/.orbstack`, `~/.colima`, `~/.lima`,
  `~/.kiri`, `~/Kiri`, `~/.local/share/containers` and Docker Desktop's.

More engines, and their folders, go in the distribution's config:

```yaml
agents:
  api_only_engines:
    clis: [boxer] # held to the same as docker
    dirs: [~/.boxer] # `~/…` or absolute
```

It is about the service instance, matched by name, never by where a
command runs. Another instance from the same repo under its own compose
project (`vault-dev` beside `vault`, with its own data) is not held to it:
declare only the instance whose data must go through the API.

It reads a command's words the way a shell splits them, through
`sh -c`, `$( )`, `eval`, `env`, `sudo`, `timeout` and `xargs`. Each denial
is written to `<stateDir>/audit/api-only.jsonl` (0600): when, which agent,
which tool and service, and what, never the whole command.
`agents doctor` lists the services, the runtimes that enforce it, and the
last denial. A running den-claude agent's pane says "API only: <names>";
a codex or gemini agent's pane says "API-only not enforced".

**It is a guardrail, not a security boundary.** An agent that can reach
the Docker engine can still get around it, for example with a program
that calls the Docker API itself, or a container id typed in place of its
name. The hard boundary is an agent that can't reach that engine: run the
service in its own machine or VM, with its own Docker engine. Only
den-claude enforces it; for codex and gemini, `agents doctor` says
"API-only isn't enforced for this runtime".

**The hand-back template**, which the check enforces:

```markdown
## Hand-back

- URL: <the full link the person opens, with https://>
- Machine: <the machine it runs on>
- Branch: <the branch>
- What changed: <what is different now>
- What to click: <the steps to see it working>
- Decisions:
  1. <a question the person answers yes or no>?
```

`<cli> agents handback-check <file|-> [--json]` runs the same check on a
file or stdin: exit 0 when the hand-back passes, 1 with each problem. It
rejects a hand-back when:

- a part is missing or empty. A part is a line starting with its label and
  a colon (bold is fine), or a heading that is its label. URL must hold a
  link (`://`), or say `none` for work with no page (`URL: none — a CLI
change` is fine). `Decisions: none` is allowed.
- an ID is bare. An ID is `#<digits>`, or 1 to 4 capitals, an optional `-`,
  digits and an optional `.<digits>` (`R12`, `AG-14`, `KB-4.1`). Links,
  `inline code`, code blocks, and the URL and Branch parts are not checked.
  An ID is explained (glossed) when
  1. a parenthetical of two or more words follows it: `#5 (the hooks issue)`;
  2. a colon or a spaced dash and two or more words follow it:
     `R12: plain writing`;
  3. it sits in a parenthetical of IDs only, right after a word:
     `plain writing (R12)`, `the issues (#5, #6)`;
  4. or the same ID was explained earlier in the text.
- a decision isn't a numbered yes/no question: each item must be numbered
  (`1.` or `1)`), end in `?`, not start with what, which, how, why, when,
  where or who, and not offer a choice (`or`).

**Turning them off or on.** They are on for every persona Den reads: Hub's,
yours and a project's. A persona's front matter (`den_hooks`,
`den_instructions`) turns them off for that persona; anything but `true` or
`false`, or an unknown key, is an error naming the key.

### Session rotation: one session per objective

A session that never ends re-reads its whole context on every call. So a
session ends when its pull request merges, or after a few compactions. Its
role then relaunches in a fresh conversation, from a handoff the session
wrote. This is rule R2 (one session per objective) of the agent-loop
report. It works on den-claude for personas with Den's hooks on.

**How it works.**

1. Den's hooks count compactions. A `SessionStart` hook with source
   `compact` (`guardrails/rotation-hook.ts`) adds one to
   `<stateDir>/agent-files/<id>/rotation.json` after every compaction,
   manual or automatic. It fires only once a compaction happened.
   `PreCompact` does not count: it also runs for a `/compact` that does
   nothing ("Not enough messages to compact"). The count belongs to one
   conversation, and starts at 0 for a new one.
2. A trigger fires. Either the count reaches
   `agents.rotate.after_compactions` (default 3), or the agent's pull
   request merged (the `prMerged` outcome that `<cli> usage agents` saves).
   A merge is never taken from text. The agent must have run `gh pr merge`
   as a command (after any `cd` or `VAR=value` prefix; not `--help`, not
   `echo gh pr merge`), and it must have exited 0. Then `usage` asks
   `gh pr view <ref> --json number,state` in the agent's folder, and only
   `MERGED` counts. With no gh, or on any error, it is not marked. That
   query is the one thing `usage` asks outside this machine; it says so
   when it does.
3. Den tells the agent. The `PreCompact` hook's output asks the compaction
   summary to keep the instruction. A `SessionStart` hook (after a
   compaction, or on resume) adds it to the context. The `Stop` hook blocks
   the turn once while the handoff is missing or fails the check. The
   instruction: write `handoff.md` in the agent's files folder, then end
   the turn.
4. Den relaunches the role, by itself unless the settings say otherwise
   (`on_due`, below). A relaunch starts a fresh conversation (a new
   conversation id) with the same name, persona, project, folder and
   grants. Its first prompt is the handoff. The handoff moves to
   `agent-files/<id>/handoffs/`, the record notes the rotation, and the
   old conversation is kept.

**The handoff** has five parts, each a heading, each filled in. Write it
plainly, and explain every ID, as in a hand-back. It must stay under 20,000
characters, since it becomes a first prompt.

```markdown
## Objective

<what the work is for>

## State

<what is done, and where it is: branch, pull request, files>

## Open items

<what is left; or none>

## How to QA

<the steps to see it working>

## Next step

<the one thing to do first>
```

`<cli> agents handoff-check <id|file|-> [--json]` runs the check, on an
agent's `handoff.md` (by its id), a file, or stdin: exit 0 when
it passes, 1 with each missing or empty part and each unexplained ID. A
part can also be a line such as `Next step: open the PR`.

**What happens when a rotation is due** (`on_due`):

- `auto` (the default). At the agent's next idle, never mid-turn, Den
  types the instruction into its session: write the handoff. Once the
  handoff passes the check and the agent is idle, Den relaunches it. The
  page shows a toast ("Relaunched <id> from its handoff after 3
  compactions. The old conversation <id> is kept.") and the audit log
  records it. Den asks at most twice, two minutes apart. If the handoff
  still fails, it falls back to `ask`.
- `ask`. Nothing happens by itself. The agent's callout has the buttons.
- `off`. Nothing happens, and no callout shows. Resume goes on with the
  same conversation.

**The callout** shows on a due agent's row (running or stopped) and in its
pane bar. It says what happens next and where the settings come from
("Rotates after 3 compactions (persona planner); when due: relaunch by
itself (default)"). Its buttons:

- **Relaunch now**: from the handoff when it passes. Otherwise Den asks
  for it first (a stopped agent resumes to write it) and relaunches it
  once it passes, whatever `on_due` says.
- **Write handoff**: on a running agent without one, types the
  instruction. It is refused mid-turn.
- **Keep this conversation**: the compaction count starts again. With
  "Don't ask again for this agent", that agent's `after_compactions` is
  set to `never`. A person's only.
- **Settings**: Settings › Agents › Rotation.

**Resume and Start on a due agent** follow `on_due`. Under `auto`, Resume
relaunches it from its handoff once the handoff passes. Under `ask`,
`<cli> agents resume <id>` refuses (exit 1) and names
`<cli> agents relaunch <id>`, and the resume route answers 409 with code
`rotated`. `<cli> agents relaunch <id> [-w <ws>]` and
`POST /api/workspaces/<ws>/agents/<id>/relaunch` relaunch it at any time
(a running agent is stopped first; a missing or failing handoff is a 409
`no_handoff`). After a restart, a standing persona that rotated relaunches
on its own.

**Standing agents and workers.** A standing agent keeps its name across
sessions. An agent is standing when its persona has `standing: true`, or it
leads or belongs to a Hub group on this install, or it is its project's point
of contact. Every other agent is a worker.

Den ends no worker over its pull requests unless `on_pr_merged` is `true`; it
is off by default. With it on, a worker ends when every pull request it owns is
merged or closed and it has been idle for 10 minutes. It is not done while a branch in its folder, or in a
worktree it added, has uncommitted changes or commits in no merged pull
request, while a gate run of its own is queued or running, or while it has
saved work: a handoff with items left, a message to deliver, a question to you
or a watch it asked for. It owns a pull request whose head branch is checked
out in the folder it runs in (never the default branch or `next/queue`), and
one its own `gh pr create` made. A pull request it only reads or comments on
doesn't count. Den looks at GitHub every 5 minutes and stops a worker only
between turns with no background work running. The conversation is kept, and a
worker you resume stays up. An agent Den ended is marked "ended by Den" in the
list, apart from one a person stopped. Removing an agent with saved work asks
first and names what would be lost. A worker still rotates after compactions.

A project has at most one point of contact. A person sets it with
`agents poc <id> -w <project>` and clears it with
`agents poc --none -w <project>`; only a standing agent can be picked. A Hub
comment or a held decision sent while a standing agent's session is being
swapped waits and reaches the new session.

**Settings.** Six keys:

| Key                    | Values                       | Default |
| ---------------------- | ---------------------------- | ------- |
| `after_compactions`    | 1 to 100, or `never`         | 3       |
| `on_due`               | `auto`, `ask` or `off`       | `auto`  |
| `on_pr_merged`         | `true` or `false`            | `false` |
| `after_context_tokens` | 20000 to 2000000, or `never` | 150000  |
| `daily_hour`           | 0 to 23, or `off`            | `off`   |
| `relaunch_gap_minutes` | 1 to 1440                    | 30      |

Den relaunches an agent by itself at most once per
`relaunch_gap_minutes`; a rotation due sooner waits, with one bell entry.
The size limit also waits for the conversation to grow 50000 tokens past
the size it started at. A conversation that starts over the limit gets one
bell entry and no relaunch at start.

`after_context_tokens` and `daily_hour` apply to standing agents only, and
like compaction rotation only to personas with Den's hooks on. Den
rotates one when its context passes the size, or once the hour has passed
since its session started, and only between turns with no background work
running.

Each key comes from the most specific scope that sets it: the agent, the
persona in a project, the persona, the project, the service (the
project service whose folder holds the agent's folder), this install,
the org config, then Den's default. A change applies to running agents
too, at their next look (about every 15 seconds).

The org's values go in the org config:

```yaml
agents:
  rotate:
    after_compactions: 3 # 1 to 100, or never
    on_due: auto # auto, ask or off
    on_pr_merged: true
```

This install's values and every override are set in Settings › Agents ›
Rotation, or from the command line, and kept in
`<stateDir>/agent-rotation.json`:

```bash
<cli> agents rotate                                  # every value and override
<cli> agents rotate on_due ask                       # this install
<cli> agents rotate --persona planner after_compactions never
<cli> agents rotate --persona planner -w notes after_compactions 5  # that persona in notes
<cli> agents rotate --workspace notes on_due off
<cli> agents rotate --service shop on_pr_merged false
<cli> agents rotate --agent art --unset after_compactions
<cli> agents rotate art --show                       # its values, and where each comes from
<cli> agents keep <id> [--never]                     # Keep this conversation
<cli> agents handoff <id>                            # Write handoff
```

`agents rotate` and `agents keep` are refused inside an agent's session.
den#4's `standing: false` still works: standing personas never rotate,
unless a persona or agent override says otherwise. Set it per persona
instead (`--persona planner after_compactions never`).

### Runtimes

`<cli> doctor` lists the runtime kind. Den knows the runtimes in its
**catalog** (below); two are special:

- **`den-claude`** (the default) runs Claude Code's `claude`, found as
  below; `<cli> doctor` reads its version from the install, without running
  it. It runs `claude --session-id
<id> --mcp-config <file> --strict-mcp-config --settings <file> [--model <m>]
--append-system-prompt <role prompt>`, so Den's MCP server is the agent's
  only one, and resumes with `claude --resume <id>`. Permission prompts stay
  in the agent's terminal: it passes `--permission-mode default` unless the
  persona's `permission_mode` sets one of `default`, `acceptEdits`, `auto`,
  `plan` or `bypassPermissions` (anything else is an error naming the key).
  `bypassPermissions` prints a one-line warning at every start.
- **`generic`** runs the persona's `argv` template. `{model}` is the agent's
  model (an error when the template uses it and there is none);
  `{mcp_config}` is the path of the agent's MCP config, written only when the
  template references it. It declares no resume. It is startable only for
  a persona that has an `argv`.

**The runtime catalog.** Den ships, as data, every vendor CLI it knows how
to find. Each entry was checked against the vendor's own docs or installer:

| id           | Vendor    | CLI                   | Found in (after PATH)                                            | Source                                                                                             |
| ------------ | --------- | --------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `den-claude` | Anthropic | Claude Code, `claude` | `~/.local/bin`, `~/.claude/local`, system dirs                   | [setup](https://code.claude.com/docs/en/setup)                                                     |
| `codex`      | OpenAI    | Codex CLI, `codex`    | `$CODEX_INSTALL_DIR`, `~/.local/bin`, system dirs                | [openai/codex](https://github.com/openai/codex), [installer](https://chatgpt.com/codex/install.sh) |
| `gemini`     | Google    | Gemini CLI, `gemini`  | system dirs                                                      | [google-gemini/gemini-cli](https://github.com/google-gemini/gemini-cli)                            |
| `grok`       | xAI       | Grok Build, `grok`    | `$GROK_BIN_DIR`, `~/.grok/bin`, `~/.local/bin`, `/usr/local/bin` | [Grok Build](https://docs.x.ai/build/overview), [installer](https://x.ai/cli/install.sh)           |

"System dirs" are `/opt/homebrew/bin`, `/usr/local/bin` and npm's global
bin. Each one's version is `<bin> --version`. Every vendor here publishes
an official CLI, so none is left out; a vendor without one is left out
rather than guessed at (community CLIs, such as third-party "grok" CLIs,
are not xAI's and are not in the catalog).

Claude Code runs as `den-claude` (above). Every other installed runtime
runs its own interactive CLI (`codex`, `gemini`, `grok`) in the
project's directory; Den's tools (MCP) and permission modes are coming
for them, and lists tag them **Den tools: coming**. A runtime is offered
as startable only when it can start here: installed (or, for `generic`,
with the persona's `argv`).

A distribution adds entries with `agents.runtime_catalog` in its config,
and a person with the same key in `config/local/user.yml`. Both go
through the validator the built-in entries pass; an entry can't reuse a
catalog id (set a path instead, below):

```yaml
agents:
  runtime_catalog:
    - id: aider # lowercase, starts with a letter
      vendor: Aider
      name: Aider
      bins: [aider] # executable names, no paths
      version:
        args: [--version]
        identity: # at least one: how a path is known to be it
          output: "aider" # a pattern its version output matches
          # package: aider-chat        (the npm package it resolves into)
          # realpath_under: [~/.aider] (where it really lives)
      dirs: [~/.local/bin, $AIDER_DIR, "{system}"]
      launch:
        argv: ["{bin}"] # "{bin}" first: the path found
      # Optional, how it behaves in an Agents tab pane (AG-4b):
      softNewline: esc-cr # what Shift+Enter sends: esc-cr (default), lf, none
      titleFromOsc: false # its terminal title (OSC 0/2) names the session
      # sessionName: official | unofficial  (built-in adapters only)
      # Optional, how its agents sign in after logout (issue 338):
      signIn:
        env: AIDER_TOKEN # the variable its CLI signs in from
        command: aider auth token # the one command that makes it (shown in Setup)
        lastsDays: 90 # how long it lasts
        limitPattern: "rate limit reached" # how it words a usage limit
```

**Sign-in after logout (`signIn`).** Under Keep agents running after
logout, an agent signs in with a long-lived credential its CLI reads from
one environment variable. Claude Code's entry carries it
(`CLAUDE_CODE_OAUTH_TOKEN`, made with `claude setup-token`, kept under
`secrets.refs.agent_signin_token`). An added entry with `signIn` gets its
own token, from `secrets.refs.agent_signin_token_<id>` (`-` as `_`), in
its own agents' environment only. `env` can't be a variable Den sets
itself (`PATH`, `HOME`, `DEN_*` and the rest of the allowlist). An entry
with no `signIn` is allowed: its agents can't sign in after logout and
will stop, and `doctor` says so. Codex CLI, Gemini CLI and Grok Build ship
with none until their vendors' options are checked.

**Where a runtime's CLI is found.** As your terminal would find it, not
only on the web server's own PATH (a launchd service's PATH leaves out
`~/.local/bin`, where Claude Code's native installer puts `claude`). The
first match wins:

1. **A project's own path**, `<ws>.agents.runtimes.<id>.bin` in
   `config/local/workspaces.yml`, for that project's agents. Checked the
   same way as the next one.
2. **`agents.runtimes.<id>.bin`** in `config/local/user.yml`: the absolute
   path of the runtime's CLI. Paths are per machine, so it is read from
   user.yml only, never from the distribution's config. A bad value (not
   absolute, missing, not an executable file) makes the runtime
   unavailable with that reason; Den doesn't fall back to a search.

   ```yaml
   # config/local/user.yml (gitignored)
   agents:
     runtimes:
       den-claude:
         bin: /Users/me/.local/bin/claude
   ```

3. **Your interactive shell's PATH**, the first choice: the CLI your
   terminal runs. `$SHELL -ilc` is asked once, before the first search
   (stdin closed, the answer kept), so a PATH set in an interactive
   startup file such as `~/.zshrc` counts. Its source is
   `interactive-shell`. Until it answers, or when it fails, the next
   three decide.
4. **Your login shell's PATH**: the web server asks `$SHELL -lc` once at
   start, in the background. On a timeout or any failure it is left out.

   Both asks wait at most **Settings › Agents › Shell PATH wait**
   (`agents.shell_path_timeout_seconds` in user.yml: 10 when unset, 1 to
   120), so a slow startup file is still read:

   ```yaml
   # config/local/user.yml
   agents:
     shell_path_timeout_seconds: 10
   ```

5. **The server's own PATH.**
6. **The runtime's install directories** (its catalog entry's; for
   den-claude: `~/.local/bin`, `~/.claude/local`, `/opt/homebrew/bin`,
   `/usr/local/bin` and npm's global bin, `$npm_config_prefix/bin` and
   node's own directory). Den never runs npm to find it.

When more than one copy is found, the first is used and the others are
listed with the version their install says (a Homebrew keg's directory,
npm's `package.json`). Den never runs a copy it didn't choose: only the
copy in use gets its version command. On macOS a copy carrying the
`com.apple.quarantine` attribute is never run either, so a scan never
makes macOS warn; it shows "quarantined, not run" instead. The attribute
is read with `xattr`, never by running the file.

Starting an agent on a quarantined copy stops before anything runs
(issue 479): start, resume, restart, move, persona change and relaunch
are refused with `runtime_quarantined` (409), and an agent already
running is never stopped for a restart that couldn't start it again.
The refusal names the path and the choices: another copy found that
isn't quarantined (set `agents.runtimes.<id>.bin` to it), or clear this
one yourself (run it once from a terminal and allow it when macOS asks).
The Start dialog says so before Start, with the path as selectable
text and **Copy path** (the page may be a browser on another machine,
so nothing opens a folder on the Den machine), **Open a terminal
there** (Den's own terminal, in this browser: a shell in the project
shown, started in the copy's folder, through
`POST /api/workspaces/<ws>/sessions` with `{ "cwd": "<folder>" }`; a
person only), **Use this** for each
such copy, and **Check again**. A refused resume from an agent's row
offers **Open Settings › Runtimes**, which opens
`/settings?runtime=<id>#agents.runtimes` at that runtime's row (with
`&project=<ws>` when a project's setting chose the copy). An agent
starting another (the CLI, or MCP) gets the same refusal as its error;
nothing retries it. Den never removes the attribute itself.

Paths are this machine's only: Den reads them from `config/local` files,
never from the distribution's config. **Settings › Agents › Runtimes**
shows each runtime's status, version, the path in use and its source,
then **Also found:** the other copies, each with **Use this**, which pins
it (`agents.runtimes.<id>.bin`, at the scope shown).
**Set path…** runs the runtime's version command and refuses a path that
isn't that runtime (its output, npm package or install location must name
it), or a quarantined file (not run); **Clear** removes it. The **Paths for** selector switches between
every project (`user.yml`) and one project (`workspaces.yml`). Only a
person sets a path, never an agent (`POST /api/agents/runtimes/<id>/path`,
audited).

Sessions and agents Den starts get the same directories on their PATH
(and a configured CLI's own directory), so the runtime's own tools are
found too. Engine variables override the search for tests and
diagnosis: `DEN_LOGIN_SHELL` (the shell to ask instead of `$SHELL`; `off`
for none) and `DEN_RUNTIME_DIRS` (a PATH-style list that replaces every
runtime's install directories; empty for none). `DEN_QUARANTINE_CHECK=off`
reads no file as quarantined.

**`<cli> agents doctor`** prints, for each runtime (installed first), its
status, the CLI it runs and where that came from (the project's or the
user.yml `agents.runtimes` setting, the login shell's PATH, PATH, an
install directory, or the interactive shell's PATH), its version (`claude
--version`, run once under a timeout, on the copy in use only; "quarantined,
not run" for a quarantined one), each other copy found with its version
(`also`), the directories it searched (names only, never an environment
value), and the fix when it's missing. It resolves the login shell's PATH
first, as the web server does. It exits 1
when the default runtime is unavailable; `-w <ws>` uses that project's
paths; `--json` prints what the Start dialog gets. A search list the same
as the one above it prints once.

```
den-claude (Claude Code, Anthropic)  [default]
  status    ✗ unavailable: claude not found (searched 5 directories)
  searched  /usr/bin
            /bin
            …
  fix       install Claude Code, or set agents.runtimes.den-claude.bin to its absolute path in /…/config/local/user.yml
            then run `<cli> agents doctor` again
```

`GET /api/personas` and `GET /api/agents/runtimes` (each with an optional
`?workspace=<ws>`) give each runtime its `vendor`, `denTools`, `version`,
`path`, `source` (`workspace`, `setting`, `login-shell`, `PATH`,
`well-known` or `interactive-shell`), `searched`, `setting` (the user.yml
key) and `workspaceSetting` (the workspaces.yml key), and `userConfig`,
the user.yml to edit.

### Project scope and grants

An agent's MCP config, `<stateDir>/agent-files/<id>/mcp.json` (0600), runs
`<cli> mcp --workspace <ws> --actor agent:<id>`: the agent sees and acts on
its own project only, and every action is recorded as `agent:<id>` (see
[Scoped to one project](#scoped-to-one-project)). A grant widens one
agent's scope. It is config in git, reviewed like code; an agent can't give
itself one:

```yaml
agents:
  planner:
    grants: [other-workspace]
```

`start` then adds `--grant other-workspace`, and each call into it is audited
with both projects named. Any key of `agents:` other than `max_concurrent`
and `persona_packs` is an agent id, and its only key is `grants`. A grant
naming a project that doesn't exist stops `start`, naming the key.

## Dev metrics: local unless you opt in

Den records each command it runs (its name, surface, duration and exit
code, never arguments or values) as one JSON line in
`.dev-metrics/events.jsonl` under the distribution root. That file stays
on the machine.

Nothing is sent anywhere unless the engineer opts in, per machine:

```yaml
# config/local/user.yml (gitignored)
metrics:
  share: true
```

Each line also records `cwd`: where the command ran, relative to the
distribution root (`.` for the root), or `outside` for anywhere else. It is
never an absolute or home path. [`<cli> doctor`](#doctor) uses it to warn
about polling loops.

Only the boolean `true` counts. With it, and a Sentry DSN in
`DEV_METRICS_SENTRY_DSN` (or a synced `dev-metrics.config`), each line is
also sent, best effort. A DSN on its own never sends. `CI=true` and
`DEV_METRICS_DISABLED=1` stop sending even when opted in.

### Agents stuck compacting, and instruction files that eat the context

An agent whose instruction files are a large share of its context fills
again within a turn or two of each compaction, because Claude Code loads
those files again after every one. It then compacts over and over. Den
watches for both.

**Compacting repeatedly.** Every few seconds the server reads each running
agent's automatic compactions from its own session records: the
`compact_boundary` records in Claude Code's transcript, with
`compactMetadata.trigger` `auto` (a manual `/compact` never counts). Den
follows the transcript from where it last stopped, and reads only its last
`agents.turn_read_max_mb` on the first look. More than
`agent_context.compaction_loop_count` (3) within
`agent_context.compaction_loop_minutes` (10) is one episode:

- the bell rings once, and the server log names the agent, its project
  and the likely cause;
- its row and its pane bar say **Compacting repeatedly**. Under the row:
  how many compactions, the likely cause, **Stop** (the same Stop as its
  pane's) and **Clear**.

The episode ends once the count in the window drops back to the limit; a
later loop is a new episode with a new bell. Clear ends it at once. Only
compactions after a Clear count again.

**Optional pause.** With `agent_context.pause_after_loop: true` (off by
default), new deliveries to the agent (Hub comments, tool notes) wait from
the bell until a person clears it on the Agents page (the button reads
**Let deliveries go**). Den uses the same hold it uses for an agent waiting
at a permission prompt. Clearing is a person's: an agent's token is
refused `POST /api/workspaces/<ws>/agents/<id>/compacting-clear`.

**Instruction size, at every start.** Each start and resume measures the
instruction files Claude Code will load for the agent's folder, by size
only (Den never reads them):

- the user's own `CLAUDE.md` in Claude Code's config folder
  (`$CLAUDE_CONFIG_DIR`, else `~/.claude`);
- `CLAUDE.md`, `CLAUDE.local.md`, `.claude/CLAUDE.md` and `AGENTS.md` in
  the agent's folder and each folder above it, up to the home folder (for
  a folder outside home, up to its repo's root).

Den estimates tokens as bytes / 4. Over
`agent_context.instruction_share_percent` (15) of the model's context, the
start warns, the agent's row gets a **Large instructions** tag, and
`<cli> doctor` warns, each naming the largest file (its path relative to
the agent's folder) and its size. A `[1m]` model's context is 1,000,000
tokens; otherwise `agent_context.context_tokens` (200000).

Not counted: files Claude Code loads only when the agent works in a folder
below its own, what an `@` import pulls in, and an organization's managed
policy file. Claude Code itself reads parent folders up to `/`; Den stops
at home. `AGENTS.md` is counted as many folders keep their instructions
there; check whether your Claude Code version loads it.

```yaml
# config/local/user.yml (Settings › Agents, or <cli> config agent_context.<key>=<value>)
agent_context:
  compaction_loop_count: 3
  compaction_loop_minutes: 10
  pause_after_loop: false
  instruction_share_percent: 15
  context_tokens: 200000
```

## Agent usage: tokens and outcomes, read locally

`<cli> usage agents [-w <ws>] [--json]` reads each agent's transcripts on
this machine and saves its tokens and outcome in its record: the pull
request it opened, whether it merged, whether its last test run passed,
and its wall-clock time. It matches transcripts to agents by the
conversation id Den saved at start. It prints the share of agents with
both. Transcripts never leave the machine, and their text is never kept:
only counts. "Whether it merged" is checked: when an agent ran
`gh pr merge`, `usage` asks `gh pr view <ref> --json number,state` to confirm it.
That query, the pull request's number or URL, is the only thing it asks
outside, and the output says when it asked (or that it couldn't, because
gh is not installed). A merge gh confirmed is kept in the record
(`prMergeConfirmed`, the pull request's ref or, for a bare `gh pr merge`,
the number gh gave) and not asked about again. A mark gh no longer
confirms is dropped, with the "PR merged" rotation it made due.

`<cli> usage report [--days 7] [--json]` writes a weekly summary to
`<state dir>/usage/<date>.json` and `.md`, compared with the last one:
calls, cache re-reads, polls, sleeps, compactions, corrections and the
attributed share.

For session rotation, `usage agents` also shows each agent's compactions
(in its current conversation) and rotations (how many times Den relaunched
it from a handoff). A merged pull request makes the agent's rotation due.
`usage report` adds three numbers:

- `long_session_context_k`: the highest average tokens per call of any
  session in the window, in thousands. A call's tokens are its input,
  cache reads and cache writes.
- `never_ending_reread_pct`: the share of cache re-reads that came from
  never-ending sessions. A never-ending session compacted more often than
  `agents.rotate.after_compactions`.
- `rotations`: relaunches from a handoff, over the agents listed.

Den reads Claude Code's transcripts (`$CLAUDE_CONFIG_DIR/projects`, else
`~/.claude/projects`). A plugin can add a reader for another runtime with
the `usage` kind (server tier). A runtime with no reader shows "no usage
source reads <runtime>".

## GitHub watch

Agents on one machine usually share one GitHub account, and its API limit
(5000 calls an hour). When each agent runs `gh pr checks --watch` or
`gh run watch`, they spend it together, and every project waits for the
reset. Den runs one GitHub watcher for the install instead, in its web
server.

An agent calls `github_watch` with `repo` (one of its project's repos) and
`pr` or `run`. Den answers at once with a watch id and where it stands. When
the checks or the run finish, Den types one message into the agent's
session, at its prompt (the same path as relayed messages and gate-slot
notices): how many checks passed, failed and skipped, and each failure's
name and URL. `github_watch_list` and `github_watch_cancel` show and stop
the agent's own watches. A pull request is watched at the head it has when
asked: after a new push, the agent watches again.

What counts:

- Only the newest run of each check on the head, as the pull request's own
  check list shows. A re-run, a label added or an edited description starts
  a new run of a workflow; the older run's checks, cancelled or failed, are
  superseded and not counted. Two workflows' jobs of one name are different
  checks, and both count: Den reads which workflow each belongs to from the
  head's runs first. Checks of another app are never merged.
- A cancelled check or job isn't a failure, nor a pass: it is counted as
  cancelled ("2 passed, 0 failed, 0 skipped, 1 cancelled") and listed as
  "Cancelled, not passed". When a pull request's checks end with some
  cancelled, Den first looks at the pull request: a push that moved its head
  ends the watch as replaced, with no failures listed; on the same head, the
  result is told.

How the watcher paces itself:

- One loop for the install. Each round, it asks GitHub at most once per
  repo, however many watches the repo has: one head watched, that head's
  check runs; several, the repo's recent workflow runs in one list, then the
  check runs of a head whose runs finished.
- The interval starts at `github.watch_interval_seconds` (60) and doubles
  while nothing changes, up to `github.watch_max_interval_seconds` (300). A
  change, or a new watch, starts it again.
- Every answer's `X-RateLimit-Remaining` and `X-RateLimit-Reset` are read
  (`gh api -i`, as the person running Den). Under
  `github.api_budget_floor` (500) calls left, Den asks GitHub nothing until
  the reset, says so in each watch's note, and refuses new watches with the
  reset time.
- `Retry-After` is honoured, and a 403 or 429 secondary limit waits a minute
  at least.
- `github.watches_max` (50) watches at once, for every agent together, at
  least. The calls left over the floor until GitHub's reset raise it (one
  look per watch per interval, the most a watch costs), up to 1000. Past
  it, a new watch is queued ("queued, N ahead") and starts when one ends.
- A queued watch takes its pull request's head when it starts, not when it
  was asked: a push in between is the head it watches.
- A pull request's watch asks about the pull request again every 10
  minutes at most often. When it merges or closes, or a newer push replaces
  its head ("replaced by <sha>"), the watch ends and its agent is told once.
  Den asks about one pull request a round per repo, never two rounds
  running, so with N watched pull requests in one repo each is asked about
  once every 2N rounds at most often: at a 300-second interval a merged pull
  request's watch can hold its slot for hours.
- A watch with no progress for `github.watch_stale_minutes` (60) ends, and
  its agent is told why. Its slot is freed. A check (or workflow run) still
  queued or in progress counts as progress, up to a backstop: nothing
  changed for 4 times the bound. Time while every check waits for a
  runner counts toward neither. The bound is never shorter than twice the
  interval in force, so a watch doesn't go stale only because Den didn't
  look. The note says which bound fired.
- A run's watch reads the run and its own jobs (the latest attempt, every
  page), never the check runs on its head commit. A re-run within the hour
  after it was told reopens the watch, and Den tells the new attempt's
  result. Den looks for one at most every `github.rerun_look_minutes` (5).
  A reopened watch takes no new slot from the cap. A pull request's watch
  reads its head's check runs past the first page of 100.
- A pull request's finished result is told once more when it sits
  `github.watch_retell_minutes` (15) with no new push and no comment
  (comments from bots don't count), and no newer watch of it by the same
  agent. Every agent shares one GitHub sign-in, so any person's comment
  counts. Den makes two GitHub calls for it: the pull and its comments.
- `github_watch` with `file` (an absolute path) instead of `repo` and `pr`
  watches for that file to be written after the watch began. Den tells the
  agent its size and time, never its content, and tells it once more after
  `github.watch_retell_minutes` unless the agent watched the file again.
- Any watch open longer than `github.watch_max_open_hours` (24) ends,
  whatever its checks say, and its agent is told why. This catches a check
  that never reports.

These seven are Settings › GitHub rows, a person's only
(`<cli> config github.watch_interval_seconds=60`). `<cli> doctor` and
`<cli> github status` show one line: the calls left, the reset time, the
open and queued watches, the oldest open watch's age, the cap now and the
current interval.

## Gate slots: heavy test runs taken in turn

One machine often runs gates for several repos and installs at once: a
browser suite here, two unit suites there. Run together they slow each
other down and make timing tests fail. `<cli> gate` takes them in turn.

```
<cli> gate run --kind browser --estimate 6m -- npm run test:browser
<cli> gate run --kind cpu --estimate 20m -- npm test
<cli> gate status            # who holds a slot, who waits, until when
<cli> gate end <id>          # a person ends a slot early (never an agent)
<cli> gate settings --cpu-slots 3
```

- `cpu` runs share the machine, up to `cpu_slots` (default 2). Browser and
  cpu runs wait in separate lines, first come within each. Up to
  `cpu_slots_beside_browser` (default 2) cpu runs run beside the
  `browser` runs here; at 0 a browser run holds the machine alone. A
  release-priority browser run allows `cpu_slots_beside_release_browser`
  (default 0) beside it instead.
  `local_browser_slots` (default 1) browser runs may hold the machine at
  once, each in its own container. A browser run waiting
  for cpu runs to drop to that number stops new cpu grants past it, so it
  can't starve.
- While the machine's 5-minute load average is at or above
  `cpu_hold_load` and a release-priority browser run holds a browser slot
  (here or on a test box), cpu asks wait (issue 1009). The default is the
  machine's cores × 4 / 3 (24 on 18 cores); 0 turns it off. Holders are
  never stopped, and a release-priority cpu ask goes through (a release
  run's own next step never waits on it). A plain cpu ask is granted on the next pass once either
  condition stops. Its line in `gate status` and on the Gate panel says
  why: "waiting: load 38 ≥ 24 while a release run holds the browser
  slot". Set it with `gate settings --cpu-hold-load N`, or in Settings.
- Nothing is pre-empted. A later run only waits, and says each minute who
  holds the slot and when it should end. A live holder keeps its slot
  however long it runs.
- `gate run` gives the slot back however the command ends: success,
  failure, or a signal. On Ctrl-C, SIGTERM or SIGHUP it passes the signal
  to the command and gives the slot back when the command has ended, so a
  slot is never free while its run goes on. Its exit code is the
  command's.
- A slot whose processes are gone is taken back at once (on the next
  read): the wrapper and the command it started both count, so a wrapper
  killed with SIGKILL leaves the slot to its command until that ends.
- A run's estimate is measured when it gives none (issue 999): the median
  of its label's last 10 finished runs (3 or more), else of the asker's
  last 10 runs of that kind, else 10 minutes. A given estimate over twice
  that median is kept but flagged ("estimate 150 min; this usually takes
  74" in `gate status` and on the Gate panel), and the queue's wait times
  use the median. So do "past its estimate" and the bell's overrun line
  (`overrun_bell_multiple`): a padded estimate can't keep a slot out of
  sight. Only an MCP slot's lease still goes by the given estimate.
  `gate status --json` gives each slot's `estimate` (given
  or measured) and `expected` (what the queue uses), each with `from`:
  `given`, `label`, `actor` or `default`.
- Past its estimate plus `overrun_margin_minutes` (default 15) a run is
  flagged once (in `gate status`, on the Agents page, to `gate run`'s
  output, and in the slot log), never stopped.
- Held past `overrun_bell_multiple` times its estimate (default 2; `gate
settings --overrun-bell-multiple`, or Settings), a slot is one line in
  the bell's Needs you: who holds it, what it runs, since when and its
  estimate, with End for the person. When an agent holds it, Den types one
  line at that agent's prompt, once per slot, to release it with
  `gate_slot_release` or let its command finish. The line leaves the bell
  as soon as the slot ends, however it ends (issue 993).
- A person ends a slot early on the Agents page (the gate chip), from the
  bell, or with `gate end`; the run is not stopped. An agent can't: the web route
  refuses an agent's token, `gate end` refuses in an agent's terminal, and
  the MCP tools give back only the agent's own slot.
- The slots are the machine user's, shared by every install and repo, and
  need no running Den: `DEN_GATE_DIR`, else `~/Library/Application
Support/den/gate-slots` on macOS, else `$XDG_STATE_HOME/den/gate-slots`
  (`~/.local/state`). Settings are in `settings.json` there (Settings ›
  Server, or `gate settings`; a person's only). Every ask, wait, grant,
  release, take-back, overdue flag and early end is in `events.jsonl`: a
  grant carries the minutes waited, a wait the slots it waits behind, so
  Coach can count time lost to waiting. Ending a slot from a page also
  writes this install's audit, pointing to the slot log.

## Secrets held out of agents

Den holds secret-looking environment variables out of agent sessions
(issue 974). It works in two layers:

- **The session's own environment.** Every runtime gets this layer. A
  variable whose name matches the list is left out of what the session
  starts with.
- **Each shell command.** A person's shell profile can set a token again
  (zsh reads `~/.zshenv` for every shell). For den-claude agents, Den
  writes `env-hold.sh` in the agent's files folder at every start. Claude
  Code runs it before each Bash command, after the profile. It unsets every
  matching variable, exported or not. Other runtimes get the first layer
  only; `den doctor` says which runtimes get both.

**Which installs hold them back.** A personal install (the default,
issue 1391: one person's own machine) holds nothing back until
`agents.env_hold` is set in `user.yml`; `den doctor` says it is off there.
A strict install (`install_mode: strict`, in the distribution's `den.yml`
or the person's `user.yml`) holds the default list back. The guard below
is on in both.

The match ignores case, and a name may end in `_` and a digit
(`*_KEY` matches `AWS_KEY_2`). The default list is `*_TOKEN`, `*_SECRET`,
`*_KEY`, `*_PASSWORD` and `OP_SESSION_*`. Den keeps only the exact names it
set for that launch (its actor token file, its install location, and the
signing settings it gave git). A `DEN_` prefix is no exemption. A person's
credential (`DEN_PERSON_TOKEN`, `DEN_TEST_PERSON`, or a value holding a
person token) is always unset, even when an allow-list names it.

The settings live in `config/local`, which agents can't edit:

```yaml
# config/local/user.yml
agents:
  env_hold: ["*_TOKEN", "*_SECRET", "*_KEY", "*_PASSWORD", "OP_SESSION_*"]
  env_allow: [OP_SERVICE_ACCOUNT_TOKEN] # every agent keeps these
  env_allow_agents: # one agent keeps these
    release-bot: [NPM_TOKEN]
  env_guard: true # mask secret-looking values in env, printenv, set and the like
  env_hold_existing: false # true: agents from before the hold get it too

# config/local/workspaces.yml
north:
  agents:
    env_allow: [NORTH_DEPLOY_KEY] # this project's agents keep these
```

The three allow levels add up. `env_hold: []` holds nothing back on any
install, and `den doctor` says so. These keys in a distribution's `den.yml` are refused,
with a message naming `user.yml`.

**The guard.** These commands run, and show the values of secret-looking
names masked, as `NAME=•••• (held)`: `env`, `printenv`, `printenv NAME`,
`set`, `export -p`, `declare -x` and `-p`, `typeset -x` and `-p`, and the
same through `builtin`, `command`, `\env` or `/usr/bin/env`, anywhere in a
pipeline or list. A PreToolUse hook rewrites the printing part into
`{ <it>; } | <Den's masker>`, ahead of any pipe or redirect, so a later
stage or a file (`env > f`) gets the masked text too. The masked names are
the hold's list (`agents.env_hold`, else the default, on a personal
install too) and a person's credentials, by name or by value. A mask keeps
no part of a value: no prefix, suffix or length.

The guard stops a secret being printed into a transcript by accident. It
is not a boundary: an interpreter, `ps eww`, `$VAR` or `eval` still read a
value, and the masking covers only the commands listed. The hold is the
real control, on a strict install: a held name isn't in the session at
all. `env_guard: false` turns the guard off.

The script reads the shell's own variable list (zsh's parameters, bash's
`compgen -v`, and `set` in a plain sh such as dash), so it finds a
variable the profile set without exporting it.

**Limits.**

- A Claude Code SessionStart hook that writes its own env file runs after
  `env-hold.sh`, so a variable such a hook exports is not held back.
- Den keeps its own `GIT_CONFIG_COUNT`, `GIT_CONFIG_KEY_n` and
  `GIT_CONFIG_VALUE_n` by name. A profile that sets `GIT_CONFIG_COUNT`
  higher than Den's has its extra keys held back, and git then stops on the
  missing key. Remove that from the profile, or give git those settings in
  a config file.

**Rollout.** Agents started after the update have the hold. An agent from
before keeps its environment until a person turns it on. Den asks once in
the bell with two held writes, each run only by the person's own Allow:

- **Keep these** adds the named variables to `agents.env_allow` and turns
  the hold on. A person's credential is never offered.
- **Remove** sets `agents.env_hold_existing: true`.

Each agent changes at its next start. Until then, `den doctor` lists each
agent from before the hold with the names it still gets.

## Pinning and upgrading

`package.json` pins an exact Den version (`create` writes the version that
ran it). Den is pre-1.0: read the **Migrations** section of
[CHANGELOG.md](../CHANGELOG.md) for every version between yours and the
target, make the config and manifest changes it lists, then:

```sh
npm install @monster-orange/den@<version> --save-exact
./bin/acme --version
```

Installing from a tarball (`npm pack` of a Den checkout, before a version is
on npm): every tarball Den hands out has its own prerelease number
(`0.1.0-dev.1`, `-dev.2`, …). npm caches a tarball by version and
integrity, so a repacked tarball with an unchanged version reinstalls the
old copy; if you ever repack one yourself without bumping, remove
`node_modules/@monster-orange/den` and its `package-lock.json` entry first.

## Developing Den against a distribution

To try a Den change in a distribution, install your checkout instead of the
published package:

```sh
cd acme
npm install ../den        # node_modules/@monster-orange/den → your checkout
./bin/acme status
```

npm links the directory, so edits to Den's `src/` take effect on the next
run (Den runs its TypeScript with tsx; there is no build step). Den's
checkout has its own `den.yml`, but the shim's `DEN_ROOT` wins, so the CLI
still runs as the distribution. Put the pinned version back with `npm
install @monster-orange/den@<version> --save-exact` before committing.

To check a change the way CI does, run `scripts/dist-smoke.sh` in Den's
checkout: it packs Den, scaffolds `acme` from the tarball, installs the
tarball into it, and checks the CLI, make targets and web server.
