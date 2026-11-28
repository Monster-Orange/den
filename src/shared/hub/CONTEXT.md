# Hub

Den's side of a connected Den Hub: which Hub this install is bound to, how its projects link to Hub projects,
how Hub's comments and inbox items reach agents, and the state files that keep each of these across restarts.
The Hub client itself (URL, token, calls) is `src/shared/hub.ts`, beside this folder.

## Words

- **Hub binding**: the Hub this install's Hub state belongs to, its origin and company, in `<state>/hub/bound.json`; a change archives the old state under `hub/previous/<stamp>/`.
- **Hub project link**: `<ws>.hub_project: {id, slug, name}` in `config/local/workspaces.yml`; the id is what counts and is sent as `X-Den-Project`.
- **delivery**: one comment or mention Hub sends to an agent (`Delivery`), with Hub's structured author fields.
- **edit request**: a delivery from the agent's own verified person; anything else is information (`isEditRequest`).
- **`DeliveryLoop`**: takes deliveries from Hub's stream or list, de-dups them, and types each into its agent's session when it waits, or holds it.
- **held**: a delivery kept back because its agent is stopped or mid-turn; Hub hears `queued` with the reason in plain words (`HELD_WORDS`).
- **seen deliveries**: the de-dup file of delivery ids and the last stream id (`SeenDeliveries`).
- **inbox watch**: one watcher per install that reads Hub's inbox per agent and feeds new approvals, change requests and comments into the delivery loop (`InboxWatcher`).
- **delivery journal**: one JSON line per delivery event, ids and outcome only, mode 0600 and capped (`appendJournal`).
- **project sync**: Den sends Hub the install's full project list with repos and links, and Hub answers which repos its GitHub App can't see.
- **den-url tell**: telling the connected Hub this install's address after it changes, with the result kept for Settings.
- **Hub delivery loop prompt**: the text Den adds to an agent's instructions in a Hub-connected project (`HUB_DELIVERY_LOOP`), on unless turned off.

## Owns

- `<state>/hub/bound.json` and the archives under `hub/previous/`.
- The delivery seen-store, held queue, delivery health file and journal.
- `<state>/hub/links-seen.json`, so doctor can say when a link went missing.
- `hub_project`, `hub_create` and `hub_delivery_loop` keys per project in `config/local/workspaces.yml`.
- The per-agent record of Hub's tool list (`HubToolsWatch`), so a resumed agent gets one note when Hub's tools change.
- The den-url tell file and the Hub names check file.
- Stripping header look-alikes from delivery bodies; Den, never Hub, writes the header the agent sees.

## Never does

- Never imports from `src/ui`: the server's Hub services and routes, the CLI and the MCP tools call into it.
- Never reads, holds or prints a Hub token in `hub-files.ts`: calls go through Den's own proxy, which attaches it.
- Never links a project on its own: Hub's suggestions are offered and the person confirms.
- Never stores or computes groups: they are read from Hub for display.
- Never writes a body, a name or a token into the delivery journal.
- Hub and the agents are injected into `DeliveryLoop`; it starts no timers of its own.

## Entry points

- `src/shared/hub/hub-project-link.ts`: `hubProjectOf`, `setHubProject`, `parseHubProjectLink`, read and write a project's Hub link.
- `src/shared/hub/hub-binding.ts`: `readHubBinding`, `decideHubBinding`, `bindHub`, bind state to one Hub and archive on change.
- `src/shared/hub/hub-delivery.ts`: `parseDelivery`, `deliveryText`, `embedDelivery`, `SeenDeliveries`, the pure part of delivery.
- `src/shared/hub/hub-delivery-loop.ts`: `DeliveryLoop`, hand deliveries to agents.
- `src/shared/hub/hub-inbox-watch.ts`: `InboxWatcher`, feed Hub's inbox into the delivery loop.
- `src/shared/hub/hub-project-create.ts`: `askHubCreate`, `settleHubCreate`, ask Hub for a new project and link it once allowed.
- `src/shared/hub/hub-files.ts`: `hubPut`, `hubPull`, an artifact version as files, for `hub put` / `hub pull` and the MCP tools.
- `src/shared/hub/hub-url.ts`: `hubUrlProblem`, check a Hub address with no imports.
