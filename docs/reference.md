# Den reference

The technical reference that used to be the README. It will be split into separate pages (configuration, CLI, manifests, edge, secrets, tests, MCP) as part of DOC-2.

## Make it your own

1. **Create** a distribution named after your product:

   ```sh
   npx @monster-orange/den@latest create acme      # → ./acme
   cd acme && npm install
   ```

2. **Name** it: `den.yml` holds `product: { name: acme }`, so the CLI is
   `./bin/acme`, env vars are `ACME_*`, state lives in `~/.acme`. Pass
   `--cli`, `--env-prefix` or `--title` to `create`, or edit `den.yml`.
3. **Brand** it: `brand:` in `config/acme.yml` sets the name, tagline and
   banner people see in the CLI and web UI.
4. **Point it at your repos**: set `github_org` in `config/acme.yml`, then
   `./bin/acme register ../shop-api` (or add a manifest per repo under
   `manifests/`).
5. **Run** it: `./bin/acme up`, `./bin/acme web`, `make test`.

Every field, the bin shim, the make fragment and upgrading are in
[docs/distributions.md](distributions.md);
[examples/distribution/](../examples/distribution) is what `create acme` writes.

## Distributions

You run Den through a small repo of your own (a _distribution_):

```
my-dev/
├── den.yml               # who this distribution is (below)
├── package.json          # pins an exact @monster-orange/den version
├── config/<name>.yml     # your org config
├── config/environments/  # one <env>.json per environment
├── manifests/            # manifests for repos that don't carry their own
├── tests/pillars/<pillar>/   # your own suites (e.g. tests/pillars/perf/<module>/test.js)
├── bin/<cli>             # shim: DEN_ROOT=<this dir> exec node_modules/@monster-orange/den/bin/den
└── Makefile              # include node_modules/@monster-orange/den/make/den.mk
```

`den.yml` names the product. Every runtime name derives from it:

```yaml
product:
  name:
    acme # CLI "acme", env vars ACME_*, config/acme.yml,
    # manifests .acme.yml, state ~/.acme,
    # managed clones .acme-services/, workspaces acme-workspaces/
  # Override any of them: cli, env_prefix, config, manifest, state_dir,
  # services_dir, workspaces_dir
```

Den's own checkout is a distribution named `den`, so in this repo the CLI is
`./bin/den`, the config is `config/den.yml`, and env vars are `DEN_*`.

## Repos opt in with a manifest

A repo joins by carrying a manifest at its root (`.<name>.yml`, e.g.
`.den.yml`) whose commands delegate to the repo's own targets. Den never
reaches inside a repo beyond that. When a repo has no manifest, the
distribution can hold one for it in `manifests/<repo>.<name>.yml`; the repo's
own manifest always wins.

```yaml
# demo-api: a self-contained service. Nothing it calls, so it starts alone.
version: 1
name: demo-api
application: shop # the application this repo belongs to (den apps)
compose:
  files: [docker-compose.yml]
  routes:
    api: api:8080 # https://api.demo-api.<edge domain>
services:
  demo-api:
    commands:
      local:
        setup: make setup
        preflight: make test
# OWASP ZAP target for the security pillar (`make test-sec-api env=local`).
security:
  api:
    hosts:
      local: ["https://api.demo-api.globex.localhost"]
```

That is `examples/demo/demo-api/.den.yml`; the other demo repos are in
[`examples/demo/`](../examples/demo/).

## What it does

- **Projects.** A project is a set of repos. Each is either
  _dev-managed_ (your checkout, your branch) or _managed_ (cloned by Den and
  kept on a tracking branch).
- **Derived dependency graph.** Start and stop order comes from real signals in
  each repo — SDK imports, `*_URL` env vars, IaC references, event rules,
  readiness probes — tuned in config with `graph.aliases`, `graph.edges` and
  an optional shared local-infra repo (`graph.infra`).
- **Local HTTPS edge.** One local proxy routes `https://<route>.<domain>` to
  each service, with an optional CA of its own.
- **Test pillars.** `smoke`, `browser` (synthetic Playwright), `api`,
  `journeys` (agent-driven), `perf` (k6), `security` (OWASP ZAP against hosts
  you own) and `suites` (a repo's own commands). A `suites` run where every
  suite was skipped, or none matched, says "Nothing ran" and is not a pass:
  the CLI exits 3, the page shows it, and MCP's `run_tests` returns an error
  with `outcome: "nothing ran"`.
- **Releases.** A release view over the repos and deploy workflows your config
  lists.
- **Agents and sessions.** `sessions start` runs a terminal that outlives the
  web server; `agents start` runs a persona (your own, a repo's or Den Hub's) in a
  project's checkout, with an MCP server pinned to that project and a
  token of its own. The web UI's Agents tab lists them and opens their
  terminals. In an agent's terminal or message input, "/" goes to the agent
  (Claude Code's slash commands, skills and the like); Den's own commands are
  in ⌘K.
- **Browser sign-in, on this machine too.** On localhost (and through the
  edge when it shows the browser is on this machine) a browser that isn't
  signed in can read, but every change, agent and terminal needs a sign-in;
  `web up` and `web open` open a one-time sign-in link for it.
  Anywhere else, every route needs one: Sign in with GitHub as the Den's
  owner (`<cli> web owner link` links the account once), approving the
  computer with the code its page shows (`<cli> web approve <code>`, or
  Settings › Access › Waiting devices), or a one-time link (`<cli> web
login`, which waits until it's used; `web open` opens it; Settings ›
  Access pairs a device with a QR code). The rail's chip shows who you are.
- **Den Hub.** Connect an install to your company's Hub from Settings › Hub. Agents then
  search Hub and publish docs and mocks there, and comments and approvals in Hub reach them. See
  [docs/hub.md](hub.md).
- **Web UI and CLI** over the same state.

## Strategies

Concerns that vary by org are strategies selected in config, never hard-wired:

| Concern          | Built-in choices                        | Chosen in                                                                                                            |
| ---------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Secrets backend  | `none`, `env`, `doppler`, `1password`   | `secrets.provider` in the org config; per engineer in `config/local/user.yml`; per shell `<PREFIX>_SECRETS_PROVIDER` |
| Test-user tokens | `local-jwt`, `cognito`, `auth0`, `none` | `auth.provider` in `config/environments/<env>.json`                                                                  |

A new secrets backend implements `SecretsProvider`
(`src/secrets/stores/types.ts`) and registers as a strategy
(`src/secrets/stores/strategies.ts`); a distribution needs no store at all
(`none`, see "Secrets" in `docs/distributions.md`). A new identity provider implements a token
provider in `src/sign-in/auth/token-providers/`.

## CLI

```bash
den up [repo]          # start the repo's derived dependency closure (-x deps only, -n dry run)
den down [repo]        # stop it cleanly (--with-deps: and what it sits on)
den restart [svc...]   # restart services (-A <app> for a whole application)
den status             # service health for the active workspace
den apps               # Org > Application > Repo > Services
den graph [repo]       # the derived dependency graph
den logs [repo]        # tail a repo's local logs
den use-local [repo]   # use your checkout · use-managed [repo] to switch back
den workspace list     # workspaces (activate · deactivate · use · create · delete)
den run                # run test suites (interactive, or with options)
den web                # the web UI (open · login · sessions · logout · token)
den sessions list      # terminals that outlive the web server (start · attach · kill)
den agents list -w ws  # a workspace's agents (start · stop · resume · personas)
den doctor             # the strategies in use and whether each can work (--probe)
den --help             # everything else
```

`up`, `down`, `restart` and `setup` take `-w <workspace>`. Without it, a
service you name is found in the focused project first, then across the
other active projects; when it is in several, the error lists the `-w`
command for each.

In a distribution the command is that distribution's `cli` name.

### Test beds

A test bed is an install that runs Den's live checks against stub agents.
Mark it at install time with `den create <name> --test-bed` (it writes
`web.test_install: true` in the distribution config; Settings, `config` and
an agent's token can't change it), and start it with the test launcher on
its own state folder, with no owner. `den doctor` says whether an install is
a test bed.

To give the test bed's fixture person a name on the rail, set it by hand
next to `web.test_install` in the distribution config:

```yaml
web:
  test_install: true
  fixture_person:
    name: Robin Example # one line, at most 64 characters, no @
    login: robin-example # a GitHub-style login, at most 39 characters
```

Use an invented name, never a real person's. The rail shows the name over
the login; the audit and the server log still say "fixture person". Den makes
no GitHub call for it. A wrong value, or the key in
`config/local/user.yml`, is ignored with a warning at start; it never stops
Den. On an install that isn't a test bed it does nothing, and `den doctor`
says so.

Signed in on a page, the fixture person can start, stop and restart a service
on local. It can't run any other service command, or one on another
environment.

A test driver that runs inside an agent-like environment and needs to act
as the person (start or end a stub agent, answer a fixture prompt) runs
`den --test-person <command>`. It doesn't remove environment variables. On
a test bed the command runs as the person, and the audit row says it came
from the test-person path. On any other install it is refused with a clear
error, and nothing runs.

## Sending feedback about Den

**Built-in feedback first.** Every page and pop-up in Den has a Report button. It sends a screenshot, the page and
the Den version to the install's feedback repo, and it shows whether that repo is private or public. Ask your
person to press it. An agent can't press it yet: a `den report` command and agent tool are coming (issue 565).

**Fallback.** Open an issue at https://github.com/Monster-Orange/den/issues/new. Check for an existing issue first.
Put in the Den version (`den --version`), the OS, the steps, and what you expected against what happened. The repo
is public: never paste secrets, tokens, private repo names, customer or company names, or internal URLs.

## Developing Den

```bash
npm ci
npm run typecheck
npm run lint
npm test
DEN_ORG_NAMES_FILE=<patterns file> node scripts/org-name-gate.mjs
```

CI runs the same gates. The org-name gate fails the build when any file names
an organisation, product, host or account; its patterns are kept out of this
repo (a CI secret) so the list itself is never published. See
[CONTRIBUTING.md](../CONTRIBUTING.md).

## License

[MIT](../LICENSE)
