# Changelog

All notable changes to Den are documented here. Each release lists the
config and manifest changes a distribution must make to move to it under
**Migrations**.

## [0.4.134] - unreleased

### Changed

- While an agent works and Den reaches it over its socket, a later Hub message no longer waits for the one before it to be seen (issue 2886).

### Fixed

- Den now sends a long message it pasted into a Claude agent's input box when an earlier message ending the same way is still on the screen. It used to take its own paste out again (issue 3603).
- Den no longer clears or sends text a person pasted or typed into a Claude agent's input box. Its message waits and goes once the box is empty, with no bell for the first 10 idle minutes. After a restart, Den still sends its own paste, once, when nothing was typed since (issue 3588).
- A terminal opens by itself when one load of its code fails. Den tries again twice within 5 seconds, then says it could not connect and shows Retry. Before, the pane closed without a word and only another click opened it (issue 128).

## [0.4.133] - 2026-12-31

This release includes 0.4.132, which was not published.

### Added

- Coach has a second view, Measures, beside Findings (issue 797). Week by week, for all agents, one project or one agent, it shows tokens and the cache hit rate, and time spent waiting on a person, on the test queue, or idle. A number with no record says "No data yet". It is counted on this machine at each Coach run.
- Coach's Measures also shows releases per week and the time from first commit to release, read from published GitHub releases (issue 797). How long without work counts as idle is a setting, `agents.coach.idle_minutes`.
- Settings › Agents has a "Triage new reports daily" row, off by default, and an agent can ask to turn it on with `setting_change` (`agents.coach.triage`); that always waits for your Allow (issue 801).
- Coach and `den usage` now also read Codex agents' sessions (issue 111). If two Codex agents shared a folder at the same time, the session counts for neither.
- Settings › This Den › Hub lists skill versions that wait (issue 2788). Under "Ask me first", a new version of a Hub skill, code Hub approved included, waits until you press Allow. A version whose code isn't approved on Hub yet, or that has a file the approval doesn't cover, waits with no Allow, and agents now keep the version they have instead of getting none, unless Hub recalls that older version or stops offering the skill. A recalled version can't be allowed.
- On a phone, an agent opens as its conversation: answers as formatted text, tool steps folded, with a button for the terminal (issue 302). An agent Den can't read stays on its terminal and says why.
- In that view only your own words are in a bubble, and the last one says whether it arrived; a failed one has Send again (issue 302). Messages from another agent, Den or Hub fold to one line that says who sent them.
- On a phone, a request that waits for you sits above the message box: Allow or Deny for one Den holds, and "Answer in the terminal" with a row of keys for one only the terminal can answer (issue 302).
- On a phone, a stopped agent opens as its conversation with Resume above the message box, a conversation after a fresh start says so, and Details is in the agent's "⋯" menu (issue 302).
- An agent's row now says when messages to it are waiting, failed or not confirmed, and a message from you or Hub that needs you to do something rings the bell (issue 2886).

### Changed

- A pin no longer makes Den ask before an agent's change; pins only order lists (issue 3131). A watch still asks, and its card can now allow the change and stop watching.
- A message to an agent that Den can reach over its socket is no longer held for words in its input box, a running turn or a screen Den can't read; an open permission or trust dialog still holds it (issue 2886).

### Fixed

- On a busy machine, the first agent start no longer fails because the terminal host needs more than 15 seconds to start: Den waits up to 60 seconds while the host's process is alive, and says at once when it has died (issue 3606).
- Most `den` commands that fail now end by themselves after their error message. They could stay open without end (issue 3601).
- An agent that takes more than 5 seconds to stop during its own relaunch is no longer left stopped until a person starts it: Den relaunches it from its handoff once its session has ended (issue 3595).
- Bell lines for undelivered messages, held agents and app feeds now show in Spanish and Japanese, not only English (issue 2886).
- A message to a Claude agent that Den can't confirm now ends as failed, "could not confirm", instead of staying "sent, not confirmed" (issue 2886).
- Messages waiting for a stopped agent whose runtime Den can't find on this machine now fail with that reason and ring the bell, instead of waiting without end (issue 2886).
- When Claude refuses a typed message and puts it back in its box, Den now presses Enter at most four times, takes its own text out and marks the message "could not confirm" (issue 2886).
- A message Den typed into a Claude agent's input box is now sent. On a terminal shorter than 60 rows, an old screen could stay under the box in Den's reading, so Den never pressed Enter (issue 2886).
- On a phone, the keys under a request are off until the terminal can take them, so a tap is no longer lost (issue 302).
- A Hub message no longer reaches an agent twice when Den stops in the middle of delivering it (issue 2886).
- A file watch no longer misses a file written at the moment of the ask (issue 2195).
- Messages held for a permission dialog now arrive after the dialog is closed, and Den recognises the folder trust screen of Claude Code 2.1.358 (issue 2886).
- A message that Den tries to type and can't send now records why and rings the bell, instead of waiting without a word (issue 2886).

## [0.4.132] - unreleased

### Added

- The Coach can hand open reports filed from Den to the Den agent once a day to triage: it comments on each and labels it `triaged`, and closes nothing (issue 801). Off unless `agents.coach.triage: true` is set in `user.yml`; it writes under `agents.issue_writes`.
- Settings has a Shared edge row, and `edge.server` (`auto` or `off`) can be set with `config` and `setting_change`, so turning off the shared edge server needs no hand edit (issue 2744). A change an agent asks for always waits for your Allow.
- The Coach's Improve button now also covers findings on repeated messages, long waits for an answer, repeated asks, asks an agent could decide itself, and requests passed on as its own (issue 2757). Each adds a short instruction to the agent's persona, which you can edit before you press Apply. Undo puts it back. On a phone, a finding's buttons stay on one line; "Start <agent>" reads "Start" there.
- Copy all to Hub on Settings › Personas (issue 2474). It lists what will be copied, left alone or copied under another name, then copies after you press Copy. If one fails, it says which and why, with Try again. An agent's request still waits in the bell, and now names each persona.
- An agent can rehearse a database rollback before a deploy (issue 3401): `db_rollback_rehearse`, a held write that always asks. It builds the service's new image, fills a throwaway Postgres from a dump, runs the apply SQL files and then the undo SQL files, checks the schema is as before, and starts the image the service runs now against that copy. The running stack is not touched, and everything made is removed, at the next start of Den too.
- `image_rollback_keep`, a held write that always asks, tags the image a service runs now so a bad deploy can go back to it. Den keeps the newest 3 per service; the card names any older tag it would remove.
- The test slot log now says when a waiting ask starts being skipped, with a reason code, and when it comes back (issue 2976).
- Den can give an agent's conversation as text, with secrets hidden: the server part of reading an agent on a phone (issue 302). An agent can read its own only.

### Changed

- Coach: Undo now also removes the folder access that the same Improve asked for, takes back a folder request that still waits, and shows while one waits (issue 2757). Access you allowed another way stays, and the finding links to it in Settings.
- The line under each setting now says who changed it in plain words (issue 2979): "Changed by you just now" when you made the change, "Changed by <name> 2 minutes ago" for anyone else, and "Never changed" as before, in English, Spanish and Japanese. `/api/session` gives a signed-in person a new field `me`, the name a change made from this Den is stored under; the kit's history line (den-ui 0.41.0) takes a new `you` flag and the new words `kit.setrow.lastyou` and `kit.setrow.lastyounow`. Everyone signed in to this Den, also through GitHub, reads as "you" for changes made in the browser (issue 3446). Pointing at "just now" shows the exact time.
- An agent's `services` reply, and its empty `stacks` reply, now name the folders these tools run and say they can't run a worktree's branch yet (issue 3420).
- An agent's empty `stacks` reply now shows the smallest `compose:` block or `stacks:` entry that would add a stack, with a docs link for the block (issue 3420).
- When the shared edge has taken over a Den's edge folder, Den leaves it alone (issue 2744): no route copy, no `edge up` or `edge down`, no new claim files. To undo the takeover, follow "Undo a takeover" in den-edge's README (https://github.com/Monster-Orange/den-edge#undo-a-takeover): a Den that registered with the shared edge also needs `edge.server: off` and a web server restart. Den marks its own claim files and route files so the shared edge can tell it is current. Restart Den's web server after upgrading.

### Fixed

- A message no longer waits for hours because an agent's own answer quoted a dialog's wording, such as Esc to cancel or a numbered list, above its input box (issue 2792).
- After Den gives up on a restart, an agent whose old process is still running is listed as stopping, and nothing is typed into it (issue 241).
- A stack's route file is no longer set aside when the edge reports a missing certificate that the file doesn't use, as could happen after undoing a shared-edge takeover (issue 2744).
- On the Agents page, a Den agent that ran before but has no row now shows as "Not running" with Start, in place of an empty "This Den" band (issue 2257).
- A Den set up with projects before anyone opened it no longer runs with no server agent and no word of it (issue 2257). Doctor warns when the server agent was never started (`server_agent`), and Settings › Updates starts with a server agent row: its state, and Start or Open on its page. Only a person can start it, as before. The server agent coming back after Den restarts is now under test.
- A link to a Den page in a release note now shows in What's new as a link you can follow, instead of raw text (issue 3515).
- Copy for Slack in What's new keeps a release note link's words and path as text, so the path still reads in Slack (issue 3515).
- A slow upload through the edge is no longer cut off after 60 seconds (issue 3459): the edge now gives a whole request 10 minutes to arrive, unless `edge.args` sets its own `readTimeout`. The edge restarts once to pick this up.
- On a phone, the Gate label on the Agents page no longer turns into an oval or runs into the count line; its text stays inside it (issue 3495).
- On a Mac, a stuck "who is calling" lookup no longer holds up every later one until Den restarts (issue 3489).
- In a dialog's or pop-over's foot, Report's label is now the same size as the other buttons' (issue 3474).
- A GitHub watch on a pull request no longer says "All passed" when a workflow run on its head ended cancelled, failed or timed out although every job reported success (issue 3462). The notice names each run that did not succeed, with its id and how it ended. A run replaced by a newer run of the same workflow on the same head is still left out.
- Settings links given by Doctor and the agents' instructions open the row they are about (issue 3493): the 1Password token, the agents' GitHub token and Hub. A `?q=` word that names no single setting fills the Settings search box with that word instead of opening another pane.
- On a phone, Report in Den's own dialogs is now as tall as the other buttons, 44 px (issue 3485).
- On a Mac, finding which process is calling Den no longer holds up other requests while `lsof` and `ps` start (issue 3469).
- On a phone, every button at the foot of a kit dialog or pop-over (Report, Cancel, Save, Close) is 44 px tall; the approval sheet at the bottom of the screen keeps its 32 px look (issue 2376).
- On a phone, the buttons of a pop-up message (Undo, Retry, Copy details, ✕) are a full 44 px to tap, and the error message now spans the screen with its buttons under the text (issue 1216).
- Den reads Hub's inbox far less (issue 3452): while the delivery stream is healthy and Hub says it carries comments and decisions, each agent's inbox is a backstop read about every 10 minutes; the end-of-turn check is answered from Den's own read when it can be; and a Hub that offers one read per install is asked once for all agents. A `hub.inbox_poll_seconds` of your own still sets the pace.
- `service_restart`, `service_up` and `service_down` find a service in any of a repo's stacks, not only the first; when two stacks list it, the refusal names both (issue 3450).
- A gate slot ask skipped for 10 minutes because Den can't reach its agent now tells the agent why, once, and `gate_slot_status` shows `waitingWhy` instead of an expected start (issue 2976).
- `agents rotate <id> --show` lists every rotation setting with its value and source, and takes `--json`. The audit log no longer hides the value of the context size limit (issue 2492).
- `logs_search` and `logs_tail` now read the log of a running compose service whose container has a name of its own (issue 3418). Den finds it by the folder Compose started it from, never by name alone. When no container matches, the answer says which names and folder Den looked for.
- An agent's `services` reply names the folders its tools run only for the local env, and gives each folder whole (issue 3420).
- Coach's Improve dialog now shows the files an agent couldn't read and lets you allow the folders, each after your Allow in the bell; agents can read every worktree of their project; Settings lists what each agent may also read; and a Tell for an agent that isn't running waits for its next start, with a Start button on the row (issue 3379).
- An agent's extra reads can't be widened by swapping an allowed folder for a link, or by pointing its repo at another project's worktrees; "Settings" on the Allow card is now a link to the agent's list (issue 3424).
- An agent's extra reads go when the agent is removed, a Grep of the project's own checkout is no longer refused because an allowed folder contains it, a checkout swapped for a link opens nothing, and worktrees of a submodule or a `./.bare` project are readable again (issue 3424).
- While an agent runs, its worktree reads stay with the checkout and git folder its project had when it started: changing either afterwards opens nothing (issue 3424).
- After a restart that failed, the next one asks the shared edge for Den's port again instead of using the port it remembered.
- A restart that moves Den to a new port no longer asks you to sign in again in the browser that asked for it.
- A restart or update allowed in the bell, and a second restart during a move, also follow Den to a new port.
- The page's restart Den now finds Den again when the shared edge moves its port.
- `logs_search` and `logs_tail` now read the Den server's own log, including the rotated file (issue 3382). An agent sees only the lines of its own project and the fixed lines about Den itself, with a count of the lines withheld; lines written before this update are withheld from agents. The server now logs the first input that arrives on each terminal connection, so you can tell whether typing got through. When there is no log, the answer says where Den looked.
- Just after a restart, Den no longer says nobody is waiting while the bell still holds an agent's question (issue 3377): the waiting list is read back from the store before the server answers. When Den can't yet tell, the notifications answer says `waitingPartial`
- A Den that gets its first lease during an update now rolls back to its new port, not the old one (issue 3405).
- When the shared edge's lease moves Den to another web port, a start or an update is no longer taken for a failure: `web up --json` answers with the port Den started on, and the update watcher finds it there, both for the update and for a rollback. This helps updates from 0.4.132 on: an update into 0.4.132 still uses the older watcher (issue 3405).
- After you press Disconnect in Settings › Hub, Personas shows the unlinked state with "Link to Hub", and new agents are no longer offered the personas read from that Hub (issue 3396). Agents already running keep their text. A token that can't be read for a moment clears nothing.
- A skill turned off for an agent stays off when its pack is renamed (issue 3394)

## [0.4.131] - 2026-12-29

### Added

- An Allow card now has "Allow, and just do it next time". After that, Den runs that kind of write without a card; each one is in the audit. Secrets, deletes, money, anything that widens what an agent may do and watched things still ask every time. Each kind has its own row in [Settings](/settings#agents.approvals_writes.agent_create) (`/settings#agents.approvals_writes.agent_create`), and every card says why it asks (issue 3131).

### Fixed

- Agent writes have two choices, "Ask me first" and "Just do it" (issue 3512). Under "Just do it" nothing pops up; the bell's history lists it as "Done for you". A saved "Run and tell me" or "Run, no note" shows as "Just do it".
- Coach keeps Undo on every applied finding, and Undo takes back only what that apply added. If someone has edited those lines, it changes nothing and links to the persona (issue 3502).
- Coach shows "Worse since your change" in the warning colour, not green (issue 3502).

## [0.4.130] - 2026-12-29

### Fixed

- A message Den sends an idle agent no longer waits 2 minutes behind one the agent answered at once: Den now reads in the agent's own record that the turn is over (issue 3458).
- A message from Den is no longer held without end on an idle agent because of unsent words in its input box, when the agent is reached over its message socket: nothing is typed into the box. It still waits while a turn runs, a dialog is open or you're typing (issue 3458).
- An idle agent no longer reads as still working after a slash command such as `/reload-plugins`, or keeps a cleared draft held because of the grey suggested text on its input line (issue 2976).

## [0.4.129] - 2026-12-28

### Changed

- Skills from Hub is now on by default on a Den linked to a Hub. If you'd turned it off before, turn it off again (turning it off used to save nothing, so it is on now) in [Skills from Hub](/settings#agents.hub_skills) (`/settings#agents.hub_skills`); a saved `hub.skills: false` stays off. A version that carries code is given only once an Owner or Admin approved it on Hub.

### Added

- Skills from Hub whose code your company's Owner or Admin approved on Hub reach agents with their files, with no second approval in Den (issue 2788). Other code stays held, with a link to the skill on Hub
- "Copy all to Hub" for personas, as one request you allow once (issue 2474). It lists each persona as copy, skip (already in Hub) or rename: a persona whose name a different one has in Hub is copied as "<name> (from <Den>)", and nothing in Hub is overwritten. Use `agents personas copy-to-hub` (add `--dry-run` to only list, `--json` for scripts), or the MCP tool `persona_copy_all`. An agent can ask for it; only your Allow runs it.
- A project's lead agent can restart its own project's agents and keep their conversations (issue 3156): `agent_restart`, a held write that follows the approval policy. One Allow covers the whole list and shows each agent, the reason and whether it is mid-turn. An agent that is mid-turn restarts when its turn ends.

### Fixed

- After upgrading, a Den fetches Hub's skill list in full once, so approved code isn't left held by the list an older Den kept (issue 2788)
- On Linux, finding which process is calling Den no longer holds up other requests while it reads the list of processes.
- Starting an agent waits for a slow disk about half as often (issue 3397): Den still forces the agent's record, session, conversations and token list to disk, but no longer the files it makes again at every start.
- `den_ask` reaches an agent in a project with no lead role (issue 3388). A project with one running agent gets the ask; with several, the refusal lists them. A new `agent` field names a running agent, for example the one that asked. Both Dens need this version to name an agent.
- Coach counts a persona's subagent calls only from when its subagent model was changed, and counts fork subagents apart, since a fork always runs on its parent's model; when forks make up the Opus share it offers a line telling the persona to use a general-purpose subagent for searches and checks (issue 3380)
- 0.4.128 did not fix the pauses that come about every 15 seconds (issue 2064). 0.4.129 removes one cause: the check that asks whether a project's lead agent is running (the Den-to-Den ask heartbeat) built every agent's full row, which reads each agent's conversation and helper files; it now only looks at the running sessions. Other causes may remain, and the issue stays open until a busy Den shows no calls over 200 ms.
- Peek no longer says "Could not connect" when the server refuses the terminal: it says the person may not open it, with the server's reason, and offers no Retry. Signed out (401) shows the sign-in words, and a dropped connection keeps "Could not connect" with Retry (issue 3345).
- On a phone the Agents list reaches down to the Runs bar instead of stopping at 60% of the screen, and each row's line now runs under its more (⋯) button (issue 3376).
- Den's tests remove the temp folders they make, and a test run that leaves one behind now fails (issue 3274)
- A gate run started with no `--label` no longer borrows the program name's machine-wide time, so long runs stop showing a false overrun in the bell (issue 3354)
- The Account pop-up's focus watcher stops when the pop-up never opened (issue 3290)
- An Agents page pane that opened while the list could not be read now still follows its agent to the new session after a restart (issue 3389)
- The Coach tab offers Improve only when pressing it would change something; the dialog says what Apply will do and lists refused files by path, a stopped agent's row says it isn't running, a told or applied row says when instead of offering Tell again, and "Also seen" is now "Nothing to change" (issue 3379)
- The Account pop-up returns focus to the account entry in the rail even when the rail drew that entry again while the pop-up was open (issue 3290).
- The browser request guard no longer fails a test with "Route is already handled" when a page route is added while requests are in flight; a refused request is still blocked and reported (issue 3342).
- The page-load test cases that start a Den server now say how long they may take, so a slow start no longer fails them at the 10 s default (issue 3333).
- A line typed through `den sessions attach` now ends that agent's open question in the bell, like one typed in the web terminal (issue 3266).
- A kept question now follows its agent: a folder change tells the new conversation the question, and a project move points the question's bell entry at the new project (issue 3338).
- An unreadable file in `came-with-den` no longer lets its agent move to the Hub version of that persona: the agent stays put, the log names the file (`came_with_den_unreadable`), and the next run copies it once it can be read (issue 3278).
- Settings search also finds a field in a section of another level, and opening it lands on the field (issue 3375) (den-ui)
- Settings and Account wait for the files a style sheet already in the page imports, not only for the sheet itself, so the Save button no longer moves when Settings opens while the persona form is still loading its styles (issue 3307).
- Stopping an agent that is waiting on a permission prompt or a dialog now stops it at once, and it stays resumable (issue 3335).
- A scratch Den (one that keeps its state in a temporary folder) can no longer change the test-gate settings the whole machine shares (issue 3323). The write is refused with `gate_shared_folder`, on the web, the command line and the agent tools. Give the scratch Den `DEN_GATE_DIR` or its own `HOME`.
- An agent stopped on a dialog now shows the dialog's question and choices in the bell and says it needs an answer; its project's lead is told once (issue 3334).
- The line after Den restarts agents for an update names an agent that stopped on a dialog as needing an answer, instead of counting it as restarted (issue 3334).
- When Den itself resumes an agent, it sets the CLI's two resume-question thresholds out of reach, so a long session isn't held on that question (issue 3334).
- In a settings pane, a list row's "see all" link no longer puts its row under "N more" (issue 2672). Only a row marked `more: true` goes under More now, and the row types let a list row carry its link again. Ships in den-ui 0.40.1.
- An agent started just as Hub stopped answering is no longer restarted when Hub comes back, if it had already used Hub's tools.
- Deleting a project now stops its stacks first and keeps their data; a stack that cannot be stopped keeps the project, with Try again (issue 3127).
- A test run given an estimate is no longer called overdue against the usual time of other commands: only past runs under the same label can shorten what was asked (issue 1537).
- A refused `stack down` keeps the stack's routes, so a stack that is still running stays reachable (issue 3314).
- The settings test helper no longer counts a request the browser cancelled while leaving the page as an error (issue 2422) (den-ui 0.40.1).
- A test now holds the bell's 99+ count inside its 44 px tap area on a phone's top bar (issue 3279).
- Opening `/settings` no longer crashes the network process of Playwright's Linux WebKit, which left the page loading for good (issue 2450). The page redirects at once, and now asks for its icons and web app manifest only after the redirect

### Known issues

- 653 (an agent's terminal over the https edge) was not proven on the bed for this release.

## [0.4.128] - 2026-12-21

### Fixed

- The npm package carries the built page scripts again, so the Coach page, its menu count and the React parts of Settings load on an install from npm (issue 3318). Releases from 0.4.122 to 0.4.127 shipped without them.
- Saving gate settings no longer overwrites what was saved while it waited for the gate lock (issue 3303).
- A question an agent asked you no longer disappears when its session rotates, when it restarts, or when the web server starts in between; a rotated agent is told its open questions (issue 3319).
- Settings: text you select in a field while the pane finishes loading stays selected, so typing replaces the old value instead of adding to it (issue 2947).
- Den no longer pauses for a moment every 15 seconds on an install with many agents: one look at the agents reads each project's services once, not twice per agent (issue 2064).

## [0.4.127] - 2026-12-21

### Migrations

- `review_ok` now signs the pull request's base branch too: `<owner/repo>#<pr> <base branch> <head sha>` and a newline. For a repo that already lists reviewer keys: take the new `scripts/review-ok.mjs`, keep the same keys, and have the OKs on open pull requests signed again.
- After the update, restart agents that are already running, or their heavy commands don't go through the test gate.
- `agents.default_pack` is now ignored. `agents.persona_packs` is deprecated (it still loads). The `came-with-den` folder and `came-with-den.json` are renamed to `came-with-den.bak-<date>` on the first run; files you changed or added there are copied into your own personas first.

### Added

- On a phone, the Agents list shows one bar (issue 302): the menu button, the title with its view menu, the needs count and a + menu for Start agent and Import. The first agent row sits right under it. The menu button on every page on a phone now also holds Search, Report, Light or dark and Den's health.
- A linked Den tells Hub which Hub personas it uses (issue 2364): each one's slug and version, and how many agents use it, sent at start and on each change. Hub needs its matching update to show it; until then Den tries again, at most hourly.
- An agent can ask to install or remove a repo's macOS login agent (issue 3077): `host_login_agent_install` and `host_login_agent_uninstall` run the script the repo's manifest names under `login_agent`, only after your own Allow, and only for the entry, files and commit the card shows.
- Agents that stopped because this computer's Claude login moved to another account can now carry on by themselves (issue 2592). The bell asks once per pair of logins, with one Allow for every waiting agent; Settings › Agents has the choice for each pair. Only a signed-in person can allow a pair, and Den never answers the account question for you.
- An agent can ask the lead of a project in another Den on this machine to act, with `den_ask` (issue 2978), when that project has no Hub group. The lead acts under its own Den's approval policy, and the ask approves nothing. It answers with `den_ask_reply`, and the answer comes back to the asking agent; after 30 minutes with no answer the asker is told. Refusals name a code (no_such_project, no_lead, lead_not_running and others). A Den can refuse all such asks with the setting `agents.accept_den_asks` (on by default). Dens on other machines are not covered.
- With a shared edge server on the machine, `stack up`, `stack down` and `edge status` go through the server's API instead of Den's own edge files (issue 2744). A route the server refuses to remove no longer blocks `stack down`, and a server that does not answer is reported, not replaced by Den's own edge.
- A new Den now starts its own agent. The first time you open a Den that never started it, the home page is that agent's page and the agent starts, with or without projects. Opening Den agent from the menu or Agents never starts anything by itself; a Den agent that was never started shows a Start button, and one you removed is never called "never started". A start that fails says why, with Sign in and Try again, and never stays on "Starting the agent…". A Den with no agents says so and offers New agent on Agents, a project's page and the top bar. (issue 2753)

### Changed

- A reviewer's signed OK names the base branch it approves the change into.
- The pre-push hook refuses a dev tag (`v<version>-dev.<n>`) whose annotation has no items line, with a one-line reason (issue 3140). The line is `items: 2886, 2307`: lowercase, at the start of the line, issue numbers only, the form the cut and the promotion read. A line `scope: full` says a full release bed run is on purpose. Other tags and branch pushes are left alone.
- The gate now takes `node --test`, `eslint`, `npm run typecheck` and `npm run lint*` runs too, by default. A list you set stays as you set it.
- After a project was renamed or deleted, `stack up` frees its stack by itself and keeps the data (issue 3127). It does so only when Den's start record names a project that is gone and exactly one listed project has the stack; otherwise it refuses and says what to run.
- Den no longer ships personas of its own (issue 2350). Personas come from Den Hub, your own folder and a project's `.den/personas`; with no Hub link the list says to connect one and shows none. An agent on one of Den's old built-in personas moves to the Hub version (`hub.<slug>`) when Hub has that id, and its record is updated; an agent on a pack, project or local persona never moves by itself. A persona missing on two checks in a row is flagged in the log (`persona_gone_everywhere`, with a bell note; for a project persona only the log code `persona_not_in_project`), and the agent keeps running. Agents on the Hub version run with Den's hooks and shared instructions on, as for any Hub persona. A starter id (be-dev, devops, fe-dev, orchestrator, planner, reviewer, tester, ux-designer) maps to `hub.<id>`, and a built-in agent's record that still says the plain id resolves to it until it moves. The carried `came-with-den` folder (and its done-file) is renamed aside to `came-with-den.bak-<date>` on the first run, never deleted. Every file you changed or added there is first copied into your own personas folder (under a free id when the name is taken), and the agents that ran on it follow the copy. An agent's own tools read (`persona`, `personaOrigin`) now say which persona it runs. Copy to Hub now finds a persona only a project has. `agents.persona_packs` still loads a listed pack, rules text and all, ahead of Hub's personas; it is deprecated, with no removal date, and `doctor` and the health page say so (`persona_packs_deprecated`). Den no longer ships a default pack, and `agents.default_pack` is read and ignored.
- One click from every page to the Den agent and the Coach (issue 3137). The menu has both, the Coach with a count of new findings worth doing. The Den agent comes first in Agents under "This Den", and is never in Pinned or My order. The Coach page leads with what is worth doing, and the Coach now runs by itself every day at 6:00 (`agents.coach.run_at`), with at most one bell note a day.
- On a phone the top bar is one row, with the company over the project; the theme switch is in the ☰ menu, and the logo has no ring (issue 3091) (den-ui 0.40.0).
- With a shared edge, `stack up` and `stack restart` first ask the edge server who holds the stack's routes. If another project or another Den holds them, or the server can't say, nothing is started or created, and the message names `stack down <stack> -w <old project>` (issue 3127, part of 2744).
- `stack up` and `stack restart` now check every named stack for a question about old project data before any of them starts, so `stack up one two` no longer starts `one` and then stops at `two` (issue 3258). Deleting a project retires its saved stack choices, so a new project with the same name is asked which data to use instead of starting on the old project's data; a project deleted and re-created by hand can't be told apart, so its saved choice stays. When no project is left, the command Den prints names the stack namespace after `-w`.
- Test gate (issue 3246): while a release-priority browser run waits for this machine, no new unit test run starts here, however early it asked, and browser runs on test boxes no longer count against it. `den gate status` names the runs it waits for and when. Such a run still starts alone, so it can wait longer than a plain one. `release_pass_other_kind_minutes` now only orders the queue.

### Fixed

- Settings and Account open only once their styles have loaded (issue 3305). Before, a style file that came late moved the Save button, and a press on it at that moment was lost without a word. A style file that fails doesn't hold them closed, and one that never answers holds them for 5 seconds at most.
- An open question from an agent stays put in more cases (issue 3267): a full bell no longer pushes it out, a different second question gets its own row, the Enter that answers a dialog isn't counted for the next one, and one dialog reported twice alerts once. A question you dismissed by hand, followed by the turn ending, now shows "finished".
- Tests: the live checks for issues 415 and 746 close the "old default project: keep or rename?" question with Keep before they click, so they no longer time out behind it on a test install (issue 2474).
- In dark, the highlighted row in Den's menus now stands out from the menu, so it can be seen (issue 3228).
- When Den can't read the owner's public name from GitHub at start, the log now says why (issue 1555): the cause's code and message, never headers or tokens. A connection that was refused or reset, or a name lookup that failed for now, is tried once more before giving up.
- Den no longer brings an agent back after you answer No to the folder trust question; it waits until you start it.
- Settings no longer draw a pane twice after Save, which could close a list you had just opened.
- Agents page: removing an agent or closing a terminal while its pane is still connecting no longer asks for the session that was just removed, so the page logs no 404 (issue 2224).
- Tests: the shared helpers that open a signed-in page or a settings pane open it once more when the browser itself failed to load it (issue 2273).
- Den no longer reroutes a command that a deny or ask rule could match.
- A slot-overdue notice now names both figures when a run was given a longer estimate than it usually takes (issue 2789): a `gate run --estimate 20m` that usually takes 2 min reads "past the 2 min it usually takes (you asked for 20 min)", in the notice to the agent and in the bell, and no longer shows a bare 2 min estimate.
- A menu on a Codex, Gemini or Grok screen with many lines of help under it now holds the message too (issue 3210).
- Your own message to a Claude agent now shows delivered once the agent has read it, instead of "sent, not confirmed", including one that arrives while it is busy. One the agent has queued stays waiting until the agent takes it, however long that is (issue 3203).
- A message waiting in a Claude agent's queue is let go once the agent is idle, so it can't hold up your later messages, and a queued message is still found however much the agent has written since (issue 3203).
- A busy agent no longer gets its messages one at a time (issue 2886). Over the session socket, Den now hands over every waiting message in order without waiting for the earlier one to be read; each stays its own message. Your own words still wait until nothing ahead of them is unread, and typed delivery still goes one at a time.
- Settings: when one Save covers two changes and one is refused, the one that saved is no longer marked "Not saved", and Cancel keeps it (den-ui 0.39.3).
- A file watch no longer ends with the same "file watch ended" line many times (issue 2944). Asking again for a file you already watch now keeps the one open watch, instead of starting a new watch for each ask.
- On the tests page, a service's dot no longer stays on "running" after its start stream drops (issue 3218).
- Den no longer asks about, or offers, a deleted project's volume that was removed by hand (issue 3258).
- Den names the configuration it can't read instead of blaming the projects file, a failed docker call no longer says "Nothing was changed", and `--use-volumes-of` works for a released old project whose name later reads two ways (issue 3127).
- On a Mac, Den no longer crashes on start when the shared edge's socket path is too long for a unix socket (over 103 bytes); it carries on without it. (issue 3275)
- A browser an agent gets from the gate on a test box can now open a page on the Hub Den is linked to (issue 2623). Before, it failed at once with net::ERR_BLOCKED_BY_CLIENT, because the gate's request guard refused every address on port 443. The gate now adds the linked Hub's exact https address to the run's allowed addresses (`DEN_GATE_ALLOW`), and nothing else: another https host, a look-alike name, a subdomain, plain http, an address with a user name or another port stay blocked. Signing in to a Hub page is not part of this change.
- Tests: live check 2451 (the core journey on a shared edge) logs each step's time, gives each step its own limit, and clears what an earlier cut-off run left behind before it starts; live check 1668 finds an agent's home when the test install masks part of its resume token (issue 3217).
- Tests: a live check for issue 3127 renames a project whose stack has a database on real Docker, and checks that `stack up` under the new name refuses or asks first, changes nothing until told, and then reads the same rows back.
- Tests: the takeover's tests fail when a docker failure says nothing was changed again, and when a released record of another project skips the check that a name reads one way only (issue 3127).

## [0.4.126] - 2026-12-19

### Fixed

- An agent's question to you no longer disappears from Needs you before you answer it (issue 1813). Another agent's message, a Hub notice, a later permission request or a restart of Den used to clear it. It now leaves only when you answer, approve or dismiss it, when the agent withdraws it, or when the agent stops. An answer typed through `den sessions attach` is not seen by Den yet: dismiss the question yourself then (issue 3266).

## [0.4.125] - 2026-12-19

### Fixed

- A deleted project's stack data is no longer handed to another project without asking (issue 3258). When a project Den no longer has left data for a stack, `stack up` in another project refuses once, before it changes anything, and prints both choices: use the old project's data, or start with this project's own. Neither deletes anything, and Den remembers the choice. This also applies after a project was renamed by hand in the projects file: Den can't tell that from a delete. A stack that already took its data over on 0.4.124 is not asked. A project that already has its own data is asked once too, and its running stack keeps running.

## [0.4.124] - 2026-12-19

### Fixed

- A stack blocked by a renamed or deleted project can be freed: `stack up` now refuses before it changes anything and says to run `stack down <stack> -w <old project>`, which works for a project Den no longer has and keeps its data. The next start uses that data. If both projects have data, or more than one project has the stack, Den changes nothing until you choose with `--use-volumes-of <project>` (issue 3127).

## [0.4.123] - 2026-12-19

### Added

- With a shared edge server on the machine, Den registers with it and serves on the port it leases (issue 2744). New setting `edge.server` (`auto`, the default, or `off`). With no server nothing changes.

### Changed

- A link to `/local-dev?project=<name>&edit=poc` opens the project page with the point of contact picker open and the focus in it (issue 3117). It saves nothing until you pick.
- Tests: when the phone terminal-keys test stops, its failure line now shows the terminal's connection, what was sent and which keys were tapped.

### Fixed

- On a phone, the terminal keys appear once the terminal is ready, so an early tap is no longer lost (issue 3096).
- A test that starts a child process and waits for it can no longer hold a CI shard for 30 minutes (issue 3032). Every `spawnSync`, `execSync` and `execFileSync` call in `tests/` now sets a timeout (90 seconds, 5 minutes for a build or install) with SIGKILL, and a new check fails any test file that adds one without it.
- With the setting `agents.account_pairs` (empty, so off, by default; changing it needs a person's Allow, and no page has a control for it), Den restarts an idle agent held on the account notice after the Claude login moves between a listed pair of accounts, then sends it one carry-on message (issue 2592). Restarts wait their turn in the restart queue, Den types nothing into the notice, and the audit log names a pair that is not yet allowed. It is not proven that a restart frees a held agent: this has been seen once.
- Tests: a folder a running server deletes while a test lists it no longer fails the test.
- A message reaches an agent whose Claude config folder differs from Den's own (issue 2886). Den now looks for the agent's messaging socket and transcript in the folder the agent was started with.
- On a phone, an agent's ⋯ menu now always offers the terminal keys. Opened before the terminal had loaded, the menu used to leave them out.
- The delivery journal now says which route carried a Hub delivery (issue 2886): a `typed` event carries `route` `socket` or `typing`, and `delivery_journal` shows it. Before, `typed` was written whenever the handover succeeded, so a delivery that went over the agent's session socket looked like keystrokes.
- Text typed at a Claude agent's input prompt while its terminal reconnects is no longer lost: it is sent once it is back, only as plain text with at most one Enter, to the same prompt. Otherwise nothing is sent, including keys typed just after it reconnects while Claude is away from its prompt. Plain shell terminals and other agents do not keep keys typed while disconnected.
- Tests: the kept-keys rules (issue 3168) are now checked after a second drop, for a half-drawn input box and for another runtime's screen.
- The failure notice the outbox sends back to an agent whose message could not be delivered (issue 3111) now goes through the outbox like every other notice, so it is no longer typed into the sender's input while the sender is busy.
- Tests: a read-only view that WebKit failed to load is opened once more, with a new link.
- Tests: a WebKit page that never finished loading is loaded once more, and the failure says the page did not load.
- CI: after a re-run, the summary check reads each test shard's newest results, not its first.
- In Settings, pressing Clear while a save is still finishing no longer shows "Saved." over the new change: the footer counts it, so you can save it (issue 3151).
- A screen reader now reads the help note of a settings field: text fields in a form, number, textarea and select fields name it in their description, before any error (issue 3183).
- Den no longer takes a question on an agent's screen (a yes/no, a password or a choice marked with `❯`) for its input prompt, so it holds the message instead of typing it and Enter at the question (issue 3182).

## [0.4.122] - 2026-12-18

This release includes 0.4.121, which was not published.

### Changed

- The restart bar and an agent's row now include agents whose session started on a different Claude account from the one signed in now (issue 2592). The row says "started on another Claude account", and the bar says "{n} agents need a restart." Den records, at each session start, a short hash of the Claude account and organization ids; no token or email is stored. Nothing is pressed on any agent's screen.

### Fixed

- A message that was sent once more after a restart and then lost without a trace no longer holds back the messages behind it (issue 2886). An old "queued" or "held" mark from before that send no longer counts.

### Known issues

- On a phone, the row of terminal keys (Esc, Ctrl-C, the arrows) may stop answering in Safari. One automated test of it, in Safari's engine, sometimes hangs, and the cause is not known yet. If it happens to you, reload the page. (issue 3096)

## [0.4.121] - unreleased

### Added

- A reviewer agent now gives its OK through the new `review_ok` tool (issue 2307): Den signs `<owner/repo>#<pr> <head sha>` with the reviewer's own key (made on first use, never the key workers sign commits with) and posts a comment whose first line is `Reviewer OK: <head sha>`, followed by the SSH signature. Any agent can call it, only on an open pull request in its own project, and only an OK signed with a key listed in `.den/reviewers.allowed_signers` counts; the answer gives the line for the repo's `.den/reviewers.allowed_signers`. Coach still reads the first line.
- A project's lead agent can read `delivery_journal` for the agents of its own project, and the Den's own agent for any project (issue 3043): give `agent`. Anyone else asking for another agent's rows is refused, and the refusal is recorded. The rows hold no message text, links or thread ids, as before.
- Codex agents now get the Den skill packs (issue 2974): each agent has its own Codex home that links your own Codex folder and adds the pack's skills, and your own skills win a clash. With no Codex folder of yours, Codex launches as before.
- Gemini agents now get the Den skill packs (issue 2974), the same way as Codex: each agent has its own Gemini home that links your own .gemini folder and adds the pack's skills.
- Grok agents now get the Den skill packs (issue 2974): Den passes each verified pack folder to Grok with --plugin-dir, only when that Grok's own --help lists the flag (otherwise it starts as before, with a warning).
- Skills from Den Hub now reach Codex, Gemini and Grok agents too (issue 2974): the Hub skills an agent is offered go in the same way as its skill packs (linked into the per-agent home for Codex and Gemini, passed as plugin folders for Grok), a skill held back is named at launch, and a Claude plugin of the same name no longer holds a Hub skill back from a runtime that does not read Claude plugins.
- Every release now has to pass the core journey: start a set of services, restart one and stop them all, from Den's pages, Den's CLI and an agent. The check can't be quarantined or waived. (issue 2451)
- Every Den mock now starts from one template, `docs/den-mock-template.html`, that carries den-ui's own tokens and base styles inline, copied from the installed package by a script, and defines no colours or fonts of its own (issue 2996). Mocks had come out orange because a page pasted the kit's tokens and then laid an old palette over them. The server agent's pack and the Hub doc say so, and a test fails if the template defines a colour of its own, if its inlined styles differ from the package, or if it uses a token the kit does not define.

### Fixed

- On the Services page and the Test runs page's services view, starting a service that keeps running no longer leaves every Start, Stop and Restart button disabled until you reload (issue 2451). The buttons come back as soon as the service has started, and a start that fails at once says so.
- A message handed to an agent whose session then ended no longer sits as "handed" forever and holds back every message behind it (issue 2886). Claude had only queued it, so Den sends it once more after two minutes, unless the agent had read it. A person's "/" line is never sent again.
- A reviewer's OK on a pull request now has to be signed (issue 2307). `scripts/review-ok.mjs` checks an SSH signature in the namespace `den-review-ok`, over `<owner/repo>#<pr> <head sha>`, against the reviewer keys in `.den/reviewers.allowed_signers` (as the base branch has it), and refuses a key that signed one of the pull request's commits. It refuses the whole signers file for a wildcard, a marker or a repeated id, and counts two OKs from one key as one. `EVENT=merge_check` makes the same check at merge time. A plain `Reviewer OK: <sha>` line no longer sets the `review-ok` status.
- On the Agents page, picking an agent's row right as the page restores its panes no longer leaves the keyboard on the row (issue 1992). Before, a restore's idle focus for the same pane, queued a frame earlier, could cancel the pick's own focus, so typing went nowhere until a click. Two flaky terminal tests that hid this are back in the suite.
- A terminal pane no longer redials a session that has ended (issue 2224). Before, when a session ended, Den sent the page an exit message and then closed the socket, but the pane took that for a dropped link and dialled again every second or more: each try logged a 404 for the socket and a second 404 for its follow-up check, so the page's console filled with errors. Now a pane that has been told the session exited stays quiet after the close. A manual reconnect still dials again.
- In Settings, a choice you make just after a Save, while the pane is redrawing, is no longer put back to the old value; it stays marked as not saved and Save stays on (issue 3084).
- A Hub comment held for an agent that is asking for permission now says so (issue 3037). The held status sent to Hub and the line on the agent's row read "asking for permission" and link to that agent in Den, where the Allow is, instead of "not at its prompt". Den still types nothing into the question.
- A merged pull request no longer ends a worker whose GitHub issue is still open (issue 2619). Den reads the issue from the worker's branch name (`w/<issue>-<slug>`); the list says "issue still open", and if GitHub can't be read the worker stays, as it does for any saved work Den can't check.
- An agent is now told at most once when Hub's tools change (issue 2977). The notice goes through the message queue and is never typed into the agent's input, so it can no longer pile up unsent. When the install's restart setting is off, the agent is not asked to have a person press Restart. When Den restarts an agent to load the new Hub tools and the restart fails, it tries again after 10 minutes, up to 3 times for one tool change.
- Den no longer types a gate overrun notice for a slot that was already released (issue 2843). A notice held back while the agent was busy is now dropped once its slot is gone.
- On a phone or tablet, a finger drag scrolls back through an agent's terminal, and your place stays while the agent writes; flick down to reach the newest line again. A finger tap opens a web link, with no key held; a mouse click on a link still needs ⌘ or Ctrl (issue 302).
- On the Agents page, the Hub record link on a working agent's row now uses the kit's link colour in light and dark, visited or not, instead of the browser's default blue and purple (issue 3038).
- The bell's Review button no longer loses the keyboard when the server agent's terminal connects late (issue 1332). The terminal takes the keyboard on connecting only when nothing else on the page has it.
- The bell list no longer moves the keyboard focus to another row when it repaints: it keeps it on the row it was on, so Peek's focus return after Esc holds and the Peek bell-row test stops timing out in CI (issue 2047).
- When the Hub feed carries comments, Den's inbox watcher no longer drops a comment just because of its kind (issue 3054). Before, every inbox comment was passed over, so a comment the feed never delivered was lost. Now it is passed over only when a delivery already carried its thread; a review's delivery counts the threads it names. A comment on any other thread is typed to the agent from the inbox. If the inbox is read before the feed's delivery arrives, a comment can be typed twice.
- A Hub delivery's journal now always starts with `received`, also for one Den took from its saved queue after a restart, and a long hold no longer fills it (issue 3045). Before, a delivery held while the agent flipped between busy and not at its prompt wrote a `held` row at every flip, 84 to 87 rows in 10 hours. Now the first row for each reason is written at once, repeats of the same reason are counted and written after 1 minute, then 2, 4 and so on up to an hour, and `delivery_journal` shows the held rows of one delivery and reason as one row with a `count`. When the journal file reaches its size cap, it also no longer throws away the rows of a delivery that is still unfinished.
- A GitHub watch on a run that did not succeed now names the run's own result, and no longer says "All passed" when a run was cancelled, timed out or failed without a failed job (issue 2955). A run notice also says where the run was dispatched: the run id, its title, its branch and the commit, not just GitHub's head commit.
- A notice that went in once is no longer typed a second time when another notice goes out between a late Enter and its retry (issue 2802). Den remembers each delivery that went through, by its own id, for the wait time and drops its retry; a repeated message with the same text is still typed.
- When Den cannot type a notice into an agent (a GitHub watch notice, for one), the log line "couldn't type … kept for the next try" now says why (`reason=draft`, `not_at_prompt`, `busy` and so on), and the agent's delivery journal gets a `held` event with that reason the first time it changes. Before, a notice could wait 30 to 50 minutes with a try every 13 seconds and nothing saying why (issue 3034).
- A gate slot request marked top priority that is granted but never claimed no longer keeps the head of the line (issue 3016). Before, each unclaimed grant lapsed after 3 minutes and was granted to the same request again at once, which held one of the machine's two cpu slots idle for about 2.5 hours. After it has been passed unclaimed 3 times, the request goes back to its place by ask time until it is claimed.
- A pull request whose workflow runs finished is no longer left on "Den reads the checks next" when many watches share a repo (issue 1135). Den now reads the checks of a finished pull request before it takes its turn at the other lookups, so the notice with the passed, failed and skipped counts arrives.
- On the Agents page, ⌘-click (Ctrl-click off a Mac) on a long web link in an agent's terminal opens the whole link again (issue 3057). An agent that draws its own screen breaks a link longer than the row over several rows itself, and only the first row was a link, cut at the row's end, so the page it opened lost its end or its #anchor, and a click on the next rows did nothing. Such a link is now one link from any of its rows; a short link at a row's end is never joined to the next row's first word.
- A notice Den types into an agent after it waited (a GitHub watch notice held while the agent's session was being replaced, for one) now says how long ago it was sent, as "[Sent 47 min ago.]", when that is two minutes or more; a notice typed at once reads as before. Before, several old notices arrived together with nothing to tell a stale result from a fresh one (issue 3034).
- A gate slot notice is dropped when it stopped being true before it was typed (issues 2845 and 2841): a grant for a slot that was released or already claimed, a "passed to the next in line" for an ask that is gone, an overrun warning for a slot a finished gate run released. A notice that was held back and is still true now says how old it is.
- Deleting a project: the check for work that exists only on this computer now also finds a repo inside a folder git ignores and Den leaves out, such as `build/`, and counts the commits of a bare repo that has no remote (issue 2908). A bare repo that has a remote still shows as "Den couldn't check it". Submodules that are not checked out are still not shown.
- After you sign in to switch Hubs, the open Settings dialog's Hub row now shows the new company. A redraw asked for while another was running used to join it, so the row could stay on the old company (issue 3078).
- The Change persona and Bring in pop-ups now show the Skills field, as Start agent does (issue 2838). In Change persona it shows the skills the agent already had turned off, and the choice is saved with the agent; it is kept on resume and restart. Bring in sends the choice with the new agent. A skill that carries code stays held and can't be ticked.
- A Homebrew Node upgrade no longer breaks a running Den (issue 2984). Den's launch paths now name Homebrew's stable `opt/node` link, never a `Cellar/<version>` path. The terminal host reports its node, restarts onto one that is there, and rewrites its login item when it does. `den doctor` has a node row for the server, the session host and the login items.
- Opening a stopped server agent resumes its conversation again, even when a rotation is ready (issue 2859). Den had relaunched it from its handoff instead. The rotation stays ready and still happens at the next normal point; the handoff is kept.
- The coach run command now refuses an agent, as Run now on the page already did (issue 2906): only a person starts a coach run. coach show stays open to agents.
- The Coach no longer keeps every prompt text in memory while a run lasts (issue 2928). It keeps the newest 1000 per agent. Counts are unchanged: five large agents peaked at about 2.2 GB before and about 1.2 GB after.

### Changed

- The Settings dialog's General (Access), Server, GitHub, Updates and Embedding panes now draw their plain rows with the same React rows (issue 2947). They look and behave as before.
- The Settings dialog's Tests pane now draws its plain rows with the same React rows as the Agents pane (issue 2947). They look and behave as before.
- The Settings dialog's Agents pane now draws its plain rows (on/off switches, numbers, text and pickers) from a React island that reads through one shared query client (issue 2947, step 1). The rows look and act exactly as before, one footer Save still saves them, and a value saved in one place shows in every other place with no reload. den-ui gains React row components (`SettingRow`, `RowMeta`, `SettingRowView`) that match the classic rows tag for tag, checked by a parity test. The build adds `npm run build:islands` and a size check (the shared client stays under 10 KB gzipped, the Settings island under 75 KB), and a check that no page fetches outside the client.
- On a phone (a touch screen 480 px wide or less), tapping an agent opens it on its own full screen (issue 302): a bar with Back, the name and a ⋯ menu, the terminal, and an always-present message box. Back returns to the list where it was. The ⋯ menu has Stop (it asks first), Terminal keys (Esc, Ctrl-C, Tab, Enter and the four arrows, in one small row) and Attach. With the on-screen keyboard up the bar and keys step aside and the last lines stay in view. The reading area has 2 px margins on all four sides, and the buttons on a phone are much smaller: 32 px on the agent screen, and 28 px for Start agent on the list. On the list, reordering is one way only, dragging the handle: the Reorder button and Up, Down and Done are gone on a phone. Desktop is unchanged.
- On a phone, the approval question (an agent asks to do something) is a sheet at the bottom of the screen: Allow and Deny are full width, one under the other, 32 px high, with Later as a plain line under them (issue 302). On a desktop nothing changes.

## [0.4.120] - 2026-12-18

### Added

- Every message Den types to an agent now goes through the outbox (issue 2886): a person's Say message and an app's message, the first instruction after a start, and the note after a host restart no longer write to the terminal on their own. A Say message to a busy agent with a session socket goes over the socket and is never typed. A test fails on any new direct terminal write outside `src/outbox`. A person's own words (a Say message, the first instruction, a shared page) arrive exactly as typed, with no `[den:<id>]` in front, so `/help` still runs; a line that starts with `/` goes by typing only, once.

### Fixed

- Den's notices now reach every agent without a "Held message from another session" prompt (issue 2886): Den writes `crossSessionInbound: "accept"` into each agent's own settings file, so an agent in any permission mode, auto-approve all included, takes Den's messages at once.
- After a restart or update, Den tells its own agent that it is back every time, and also tells the project agent that asked for it (issue 2886). Before, a restart a project agent asked for told nobody. Each outbox row now records whether its receiver was idle or busy when it was handed over.
- A busy agent that is due to rotate gets one rotation notice at a time (issue 2886): while one is waiting for it to reach its prompt, Den no longer queues a second copy, and a waiting notice is not counted as asked.

## [0.4.119] - 2026-12-18

### Fixed

- Messages to agents, including Den's own notices, go by the direct route; typing is only the fallback.
- Den no longer types a notice after words a person has typed but not sent (issue 2849). It reads the box before it types: if the box holds words Den didn't type itself, the notice waits until they are sent or deleted, however the words got there (the web page, `den sessions attach`, or before a Den restart). An empty box that shows grey hint text still gets its notice at once.

## [0.4.118] - 2026-12-17

### Fixed

- `make setup` from a fresh clone no longer stops at a missing scripts/setup-deps.ts; the package ships the setup scripts the make targets call (issue 3058).

## [0.4.117] - 2026-12-17

### Added

- Agents can read Den's Hub delivery journal for their own deliveries (issue 2956): the new read tool `delivery_journal` returns each event's time and outcome (received, held, typed, repeat, done and so on), newest first, 50 to a page with a `next` cursor, and counts over every matching event. Give a `delivery_id` to see only that delivery, so an agent can tell whether Den typed it once. Ids, times and kinds only: no message text, links or thread ids, and never another agent's events.
- A published persona's newer version now reaches an agent at its next start (issue 2764). A version that only changes the instructions is used at once. A version that asks for more permission waits for the person's Allow, shown on the Allow card and the persona row. The new setting "New text versions" (`hub.new_text_versions`, `auto` or `ask`) lets the person be asked first for every new version. A persona Hub lists as retired holds the resume of an agent that used it, with the code `persona_retired`, until the person picks another persona. When a persona has no approved version, an agent using it keeps the version it has and the bell says so. Hub does not say why a persona left its list, so the bell note also shows when the owner deletes it or stops sharing it, unless Hub lists it as retired. Den behaves as before when Hub does not send the new fields.

### Changed

- When Den holds a notice because an agent looks busy, its log now names the exact reason each time it changes (issue 2976): `reason=draft`, `dialog`, `waiting`, `turn`, `recent_output`, `not_at_prompt` or `unreadable`. A slot grant that reaches an idle agent late can now be traced to the reason.
- Settings › This Den › Agents now has one way to save (issue 2946). A footer holds Save and Cancel; Save sends every changed setting at once, and changed settings are marked "Not saved" until then. Closing with changes asks "Save changes?" with Discard, Keep editing and Save. A value that is out of range is refused under its field and nothing is saved. den-ui adds `askChoice` to the dialog kit, and `mountSettingsShell` puts a footer Save on any pane that passes `onChange` (pass `footer: false` to keep saving each field on its own). den-ui 0.37.0 carries the footer: `mountSettingsShell` gives a dialog a Save and Cancel footer when it has `onChange` (`footer: false` keeps the old save-on-change), and the kit's strings are split into `strings-en.js`, `strings-es.js` and `strings-ja.js`.
- When Den refuses an action for a known reason, the page shows an alert with the fix instead of an error box (issue 2945): the agent cap now says how many agents are running, the most allowed, and offers See running agents and Change the agent limit. An error Den doesn't know keeps the error box with Report.

### Fixed

- A notice no longer waits for hours for an idle agent whose prompt Den can't find on its screen (issue 2976). When the agent's turn is over, no dialog is showing, and the prompt has been missing for 2 minutes, Den types the notice anyway and logs `reason=prompt_fallback`. A dialog or an unfinished turn still holds it. This is why slot grants and Hub comments reached some idle agents hours late.
- `setting_change` now takes true and false sent as text (issue 3023). An agent asking to turn on `outbox.socket_route` was refused with "must be true or false" because the value arrived as the text "true"; every on/off setting now accepts either form.
- A ⌘-click (Ctrl-click) on a notification row in the bell now opens its link in a new tab, as on the link itself. Before, a click on the row but off the link opened it in this tab whatever the keys. The "Load more" link of a list also lets a ⌘-click or middle-click through to its own address when it has one (issue 3004).
- The alert for a known limit (the agent limit, for one) now uses the language chosen in Den, as the pages do, not the browser's: someone who chose Japanese in Den with an English browser gets the Japanese alert (issue 3003).
- Starting a stack is no longer skipped as "already up" when a service it takes in through a Compose `include:` has no container (issue 2536). Services in included files, one level or nested, now count with the rest, so such a stack reads as down until every service that `up` starts is running.
- The outbox now records who sent each message to an agent (issue 2886): a Hub comment is typed for the sender `hub`, and a GitHub watch or gate notice for `den`, so one route can tell the senders apart.
- The handoff check no longer sends a handoff back for its wording (issue 2929). An ID with no description, or a handoff that is too long, is now a warning: Den accepts the handoff, relaunches the role, and puts the warnings at the top of the new session's first prompt so it can fix the text. Only a missing or empty required part (Objective, State, Open items, How to QA, Next step), an empty or unreadable file, a handoff over 100,000 characters, or running background work the handoff leaves out still sends it back. `agents handoff-check` exits 0 and prints the warnings for a handoff with only wording problems.
- In the Start an agent pop-up, the four Permission mode choices under Advanced are an even two-by-two grid at every width, with equal cells and no cut text (issue 2836).
- A Hub that gives no answer no longer holds up the sync of company skills (issue 2763). After the first skill file that times out or fails to connect, Den asks for no more files that round and keeps the copies it already holds; the next round starts with the skills it did not reach. Any answer from Hub, such as a 500 or a 403, holds back only that one skill. A skill held back keeps its old text and is offered only where both its old limit and its new one allow it.
- The Peek test for a click on the agent's bell row runs again, at 1280 and 390 px (issue 2127): it was skipped after its wait for every socket to close timed out now and then. It has not been reproduced in 58 case runs, including 4x to 16x CPU throttle, so the issue stays open; if it times out again, the error lists the sockets still open and the peek's state.
- A gate slot that names a test box now counts on this machine too (issue 2948): its command runs here and only the browser is on the box, so the memory and swap holds and the cpu slots count it, and the line it prints says so. A box that is no longer set when the slot is granted ends the run with a plain reason and never starts it here.
- `den up <repo>` no longer runs a managed repo's setup a second time after `den setup <repo>` already ran it (issue 2777): `setup` now writes the same marker `up` checks. And `up` can no longer end with exit code 0 before it started the service it was asked to start: it exits 1 and says so. The report that the command also ended without a word, with a Compose stack, is not reproduced yet and the issue stays open for it.
- Deleting a project: if the work shown in the pop-up was pushed while the pop-up was open, Delete now goes ahead instead of asking for a tick that is no longer there (issue 2908). The command line no longer says "nothing was changed" when some files may already be gone, and a test now covers the check made just before anything is removed.
- A notice stuck in an agent's input box while the agent is busy is no longer typed again every ten minutes (issue 2645). Den types the text over again only when the agent is known to be idle, and at most once, so a long wait no longer ends with a dozen copies arriving as one turn.
- A notice is no longer typed into an agent's box on top of its own earlier text (issues 2784 and 2645). Den now looks several times, a fraction of a second apart, and waits for a fully drawn screen before it counts a message as sent or forgets text it saw in the box, so a half-drawn screen no longer makes it paste the same notice again or lose it unsent.
- On a phone, the version tag in an Agents list row now wraps inside its row instead of running past it (issue 2927).
- The release auto-promote job now counts a `release/bed` verdict or a required item's status only when a listed tester set it (issue 2722), reading the list from `RELEASE_BED_CREATORS` in its own environment; before, a status from any account made it build, sign and push a version commit before the release run refused it. `docs/releasing.md` now says what the job does with a PASS that has items that failed to run, and what the Den server alerts on (issue 2723).
- Deleting a project: the check for work that exists only on this computer no longer freezes Den while it runs (issue 2908). It asks git without waiting, and the folder and the two kinds of repos are checked side by side. A fetch of one other ref, such as a pull request's head, no longer makes a repo look freshly fetched.
- A ⌘-click (Ctrl-click) on a link in an agent's terminal now opens its tab during the click itself (issue 3004). Before, Den waited up to 300 ms and opened it from a timer, which Safari's pop-up blocker can stop. A plain click still opens nothing, and a drag still selects text.

### Security

- Den 0.4.108 to 0.4.116 could, when it typed a message to an agent again, take the echo of the earlier copy for its new text and press Enter into a prompt it does not recognise, which can accept that prompt's default. Den now notes what is on the screen before it types, and presses Enter only when the text shows as new input. Recognised permission and trust dialogs were never affected. See [GHSA-3cv3-r3fh-pp46](https://github.com/Monster-Orange/den/security/advisories/GHSA-3cv3-r3fh-pp46).

## [0.4.116] - 2026-12-16


### Added

- When the socket route is on (`outbox.socket_route`, off by default), a message the person declines at Claude Code's held-message box, or pulls back into the input, now fails with the reason `declined` or `taken-back` and is never typed instead, and an agent that sent it is told by a typed notice (issue 2886). Nothing changes while the switch is off.
- Messages to agents get a second route (issue 2886, step B): Den can hand a message to an agent's own session socket and read the agent's record for the message id. The socket route is off by default; turn it on with `den config outbox.socket_route=true`. A message not seen in the record after 2 minutes is sent again by typing, marked `[den:<id> again]`, and Den counts a late first copy. Nothing in Den sends through the queue yet, so no one sees a change.
- den-ui 0.36.0 adds a suggestions menu (`suggestions-menu.js` and `.css`, issue 2763): a person types "/" as the first character of a text box and picks from a short list without leaving the box. The host gives it the rows, the text to put in and its own words; the kit narrows the rows as the person types, handles the arrow, Enter, Esc and Tab keys, keeps the focus in the box, opens above or below it and works on a phone and with a screen reader. Nothing in Den uses it yet.

### Changed

- The top bar shows company and project names in full (issue 2749). The search box is narrower and gives way to them, the small-caps labels go before any name is cut, and on a phone the names have their own line. The default project is marked "(default)". Crumbs no longer draw over each other on a narrow window (issue 1080). Nothing in the bar is cut: status chips with no room fold into one button with a count, a version that does not fit moves to the side menu, and a squeezed search shows its icon alone.

### Fixed

- Den now logs one line when it tells Hub a delivery is held, with the delivery id, the agent and the reason code, and check 750 keeps the second Den's delivery journal in its evidence (issue 2953), so a failed held-ack row can be answered from what the run kept.
- The line under the Agents title no longer reads "0 agents" above a list of stopped agents (issue 2847). It now adds the stopped count, as the list's own Stopped band shows it, such as "0 agents · Stopped (2) · All projects". With no stopped agents the line is unchanged.
- In the Agents list, My order, the count keeps a clear gap from "Mark all seen" on a phone (issue 2905). Before, the two touched on a narrow screen.
- The Coach page draws the list of improved findings again when an improved finding is no longer in the findings list (issue 2907). It had drawn nothing since a private helper was left out of the page's imports.
- A GitHub watch no longer tells an agent 19 to 27 minutes late (issue 2918). Den looked at GitHub and told agents in one chain, so one agent that was slow to take its notice held up every other watch and notice behind it. Looking and telling now run apart: a slow agent delays only its own notices, notices to one agent still go one at a time and in order, and one watch is never told twice.
- An agent could start with another persona's instructions when Hub later served a different persona under the same short name and version (issue 2834). Den kept the old text. It now keeps each persona's text by its Hub id, checks that a fetched text is the listed persona's (same id and version), and moves an agent to a newer version only when it is the same persona. An agent that started before this change moves only if its saved text is the one Hub offers now; otherwise it keeps its own text until it is started fresh. One that has no text under the new name yet is held with a note that Den can't reach Hub, and starts once Hub answers.
- The Agents page's Project view now keeps a project that has no running agents, with its heading and a count of 0 (issue 2888).
- In the Agents list, a stopped or pinned agent's name is never cut. A stopped row wraps by its real width: the mark, the time and the buttons share a second line at the right edge (issue 2890).
- Deleting a project now keeps its files unless the person says otherwise (issue 2871). In the folder and repos pop-ups, Keep is the default: the filled button, focused when the pop-up opens, so Enter and Escape both keep the files. Delete is outlined before it. Den first lists work that exists only on this computer: commits on any branch that no remote has, files not committed, stashes, worktrees with unsaved work, and files git ignores (a fixed list of folders such as node_modules and build is left out, but a `.env`, `.pem`, `.key`, `.sqlite` or `.db` file inside one is named). Delete is refused until the box is ticked, and Den checks again when Delete is pressed. A repo Den could not check counts as holding unpushed work. "Pushed" rests on what this computer last fetched, and the pop-up says how long ago. The server refuses, so the page, the command line and agents all get the same answer. The command line changed too: `workspace delete` now keeps the project's files; add `--delete-files` to remove them, and `--delete-unpushed` to remove unpushed work as well. A folder that could not be removed no longer answers "ok" and the project stays listed.
- Agents stopped on an account switch warning are now named in the bell, each with a link to its own page (issue 2909). Before, one entry said how many agents were held and linked only to the Agents list.
- Den's own commits (the pin commit after an update, and managed files pull requests) now keep git's own name and email, signed with the agents' key, and use the placeholder only where git has none (issue 2856). They show as Verified on GitHub.
- After an update, the Agents page answers "Restart all at their next idle": it says when Den already has the agents queued or is waiting for the computer to be less busy, names them in the audit log, and a queued agent no longer offers Restart (issue 2878).
- The Settings test "release priority 0 saves at once, and Undo puts the number back" no longer fails now and then (issue 2521). It read the field the moment the undo's save was answered, before the page had put the number back, so a slow machine saw 0. It now waits for the number to read 1, and it is out of quarantine. This was a stale read in the test, not a bug in Undo.

## [0.4.115] - 2026-12-15

### Fixed

- The Agents page's view switch and its Focus/Tabs/Tile row, and the Terminal/Coach tabs on the server agent's page, now match their approved designs (issue 2869).
- Setting the agents' commit name or email in your own settings no longer drops the signing key your organisation's config sets (issue 2868). The two blocks are now merged key by key, so the key in force stays the same and agents' commits stay Verified; your own signing key, `signing: on` or `signing: off` wins over the organisation's.

### Removed

- The Agents list no longer has a Standing view (issue 2435). The switch is Need, Project, My order and, with a Hub group, Group; a saved Standing choice opens Need. Agents that stay standing keep their identity, rotation and point of contact, and each project's point of contact is still set from its page.

## [0.4.114] - 2026-12-15

### Added

- Start agent has a Skills field (issue 2763): the skills Hub offers this agent, each ticked, so the person can untick one for that agent only. A skill with code is shown held back and can't be ticked, and a runtime that doesn't get skills yet says so. The choice stays with the agent across resume and relaunch.
- Den keeps a local copy of your company's skills from Den Hub, checking each file, so the copy is there when Hub isn't (issue 2763). Turn on Skills from Hub in Settings and Claude Code agents get them at their next start; a version that carries code is held back. Off by default.
- Each Coach finding on unclear asks, frequent refusals and polling has an Improve button (issue 2757). It shows the change to the agent's persona, which you can edit; pressing Apply makes it at once, and Undo puts it back. A persona Den or a distribution ships is changed as your own copy. "Tell <agent>" sends the running agent the finding and three examples, and the finding later says whether the number moved.

### Changed

- Settings is easier to scan (issue 2672). Server is split into Server, Updates, Tests and GitHub, and the address rows moved to Access. Each section shows the everyday rows and keeps the rest under a More button, and a skill pack's skills sit behind a Choose skills button. Search lists every matching row, says which are under More, and opens More when you pick one. The Command line and Distribution sections are gone, with their read-only rows. Row help says things in plain words, and the Update checks value wraps on a phone. den-ui 0.35.0 has the More button and the full search results.
- An agent running as your own or a company Hub persona takes the version Hub now offers on its next resume or relaunch, instead of staying on the version it started with (issue 2763). It keeps its old text if Hub stops offering the persona.
- In the Start an agent pop-up, the Name and Folder boxes now have a border and padding like the pop-up's other fields, on a phone and a laptop, in light and dark (issue 2827). They and the pop-up's drop-downs use the UI kit's own input style, so the pop-up no longer carries a rule of its own for them. The drop-downs are a little taller (36 px).

### Fixed

- The Den's own server agent is listed on the Agents page with any project picked, in every view, running or stopped (issue 2854). It was left out of a single project's view unless pinned, so it could not be found. It uses the row and "Server" group it already has under All projects, and the Terminals page is unchanged.
- Install replaces a `PATH` command it wrote for an install that is gone, when it sits earlier on the `PATH` than the folder it would pick (issue 2778). It was reported as someone else's file and left broken.
- In the Start an agent pop-up, the Model and Version drop-downs under Advanced are now as tall as the pop-up's other drop-downs (36 px, not 31), the follow-up to issue 2827.
- The pop-up that approves a waiting computer opens even when its helper files fail to load (issue 2805). It shows a plain code field, as it did before the code boxes.
- Once Den is connected to Hub, the company name is Hub's (issue 2022): the page header no longer shows the edge's short id on a new install, and a rename in Hub follows within a few minutes. It wins over `org.title`. Disconnecting goes back to the local name.
- Pressing Show runs just as a page opens no longer shuts the runs dock again (issue 2680). The page's first read of your saved settings could answer after the press and put the old closed state back. A dock you opened or resized is kept.
- An agent's commits keep the git name and email of the repo or the person unless `agents.git` or `agents.github` sets one (issue 2853). 0.4.113 forced a placeholder email on them, so GitHub showed them as Unverified on an install whose agents' key is on the person's account. The agents' key still signs them, and an agent still never signs with the person's key. Saving `agents.git.name` or `agents.git.email` now says it applies when an agent next starts, and names the running agents to restart. An agent started on 0.4.113 keeps the placeholder until you stop and resume it.
- Hub comments, approvals and finished watches reach an idle agent at once again (issue 2790). A change of the agent's that was waiting for your Allow held every one of them, for hours. A permission or trust dialog, a pause, a busy turn and your draft still hold them.
- Resume is always offered when an agent has a conversation to resume (issue 2852). A rotation that is due no longer hides or refuses it: Resume continues the same conversation, from the page and `agents resume`, and the rotation counts again from there instead of taking the agent back at once. A second button, "Start fresh from handoff", sits beside it. An agent with no conversation, or a runtime that cannot resume, still has no Resume.

## [0.4.113] - 2026-12-15

### Added

- The UI kit has a one-time code input (DS component 15). It's one real field, drawn as a box per character, and typing, Backspace, the arrows and a paste work box by box. Den's sign-in code page (8 cells) and both places that approve a computer (6 cells) use it in place of one wide field (epic 2022).
- `make <prefix>-setup` installs the tools your repos need (issue 2743): git, gh, Docker, the secrets CLI and what a repo manifest lists in the new `tools` field. It asks before each install, never uses sudo, and checks the sign-ins. Then it starts the web server in the background, unless one is already running.
- Den gives back a test slot by itself when its agent is stopped or waiting on a dialog, the run is past twice its estimate and its command has been silent (issue 2582). The command is stopped, the agent is told why, and the bell keeps a note. New setting `gate_slots.holder_silent_minutes` (default 10).
- A stack can name its database (`compose.database`), and Den checks it before the app starts (issue 2539). If the database is at a revision the checked-out branch doesn't have, or its stamp can't be read, the stack is not started. A non-default branch with new migrations gets a warning that it will change the stack's own database. With no `compose.database`, a non-default branch of a stack with volumes gets one line saying nothing is checked.
- When a release ships, the lead Den tells its Hub which issues it closed, for Den and for any product listed under `release.watch` (issue 2480).
- After install, the command-line tool is on your `PATH` (issue 2756): `den create` and `service install` write it to `~/.local/bin`, or a writable system folder, without sudo. A file of that name they didn't write is left alone.
- A project's point of contact is told when an action in Hub is waiting for a person's decision (issue 2600). It can't approve or deny it.
- A release publishes itself once its test bed passes it: a new job on the release owner's machine makes the signed version commit and starts the release (issue 2477). A required item (`.github/release-required-items`) now needs its own `release/bed-item/<number>` success for that dev tag, or the release is refused. Install it with `node scripts/train-promote.mjs install <a clean checkout>`. A refused step, or no release 15 minutes after a pass, rings the bell and tells the project's lead agent.
- Agents and scripts can post to Den's bell with `den notifications post`, and the daily train posts its alerts there unless `DEN_TRAIN_ALERT_CMD` is set (issue 2493). An agent's post is marked with its name.
- Agents stopped on the runtime's "This session belongs to another account" dialog are no longer silent: one bell note says how many, Doctor names them, and each row on the Agents page says why. Den presses no key; answer the dialog in each agent (issue 2592).
- One agent can have its own GitHub identity, set in `agents.github_agents.<agent-id>`, and a new page, `docs/agents-machine-account.md`, says how to set up a machine account (issue 2568).

### Changed

- The signed-out page shows the way in that works from where the browser is. From another computer, it leads with the command to run on the Den machine, or over ssh to it (`ssh <user>@<machine>.local`, never the edge's hostname). It offers Sign in with GitHub only when it works from there, and approving with a code only when a signed-in browser can approve it. On the Den machine, it shows only `web up`. Printed commands use the bare CLI when the person's own bin folder runs this install, and a code the server won't give says why. It stands alone, without the app around it (issue 2021).
- A merged pull request no longer ends a worker unless you turn that on (issue 2619): `on_pr_merged` is now off by default. To keep the old behaviour, set `agents.rotate.on_pr_merged: true`.
- A Hub decision on a held change now reaches the agent in the same shape as Den's own: one `held:` line with the held id, kind, decision, who, when, note, what was asked, the result link and the result (issue 2400). A Hub that sends no such object delivers as before.
- Agents: commands run with the project's environment (issue 2507).
- Settings has a row, When the maintainer moves this Den to a new version: Notify me, Ask then update (the default), Update by itself, or Off (issue 2443). Searching update, maintainer or version lists it. The bell says who moved this Den to a new version. Settings also says who maintains this Den's version, or that you do. Updates and restarts run only between your agent's turns.
- When the maintainer changes this Den's settings without moving the version, the bell says who did it (issue 2443). Ask then update shows a restart request you can allow or deny. Update by itself restarts between your agent's turns. Off says nothing. Den takes the new settings (fast-forward only) before it restarts.

### Fixed

- A Den notice is no longer left typed in an agent's message box (issue 2647). Den takes its own unsent text out one line at a time and checks each, presses Enter again for a busy agent whose screen keeps changing, never types a notice on top of a leftover, and remembers what it typed across a restart.
- A gate slot asked for by an agent's tool is no longer granted while the agent is busy and can't hear of it, so it isn't passed on unclaimed again and again. The agent keeps its place, is told at its prompt, and after 3 unclaimed passes is asked to claim or cancel. (issue 2754)
- The setup agent page's terminal follows the theme: switching between light and dark with the page open now changes its colours too, instead of leaving a light box on a dark page (issue 2750).
- An agent's new test-slot requests no longer queue behind its own overrun slot, where it could not read the message asking it to free it (issue 2640). They are refused at once, naming the slot and how to end it, and the overrun also reaches the project's lead.
- After a Hub outage, an agent that started while Hub didn't answer is restarted once, not twice: the check for changed tools now leaves an agent whose Hub tools didn't load to the restart that reconnects them (issue 2276).
- An agent that Den's own check could not look at when Hub's reconnect restarted it, but that did load Hub's tools, is no longer restarted a second time once Hub answers (issue 2276). It is still restarted once when Hub's tools changed from what Den last knew.
- The By group list shows only the groups with a member on this Den. The others, which belong to other projects, fold under a collapsed "Other groups (N)" control (issue 2293).
- Adding a repo by clone URL records its GitHub name (issue 2755), and so does adding a checkout whose origin is an `ssh://git@github.com/` URL, which `github_watch` refused before.
- "Default" is now a setting that points at a project, not a project's name (issue 2729). It shows as "(default)" after that project's name, and Settings, All projects, Default project picks it. A new Den has no project; a setup's first project is named after the Den. No project can be named `default`. An empty `default` project is removed once, with Undo; one with repos or agents stays, and Den asks once whether to rename it. Any project can be deleted: deleting the default asks which takes over, and deleting the only one leaves Den with none. Commands that name no project use the default, or ask you to name one.
- The Coach counted nearly every message between agents as unanswered, because it did not read replies in the form the runtime saves them (issue 2757). It now does.
- A held request to start an agent no longer stays pending when that agent is started another way (issue 2123). Den marks it done, tells the agent that asked and names the running one, and a later Allow starts no second copy.
- A browser test of the rotation callout no longer fails at random (issue 2725). Its agent was idle, so the server's rotation timer could take the queued handoff away before the page showed it.
- With it on, Den keeps a worker that still has saved work (issue 2619), and the list says why. An agent Den ended looks different from one you stopped, and removing one with saved work asks first and names what would be lost.
- Den now records it when it ends a worker whose pull requests are merged, and tells you, with a Resume button (issue 2618). The project's point of contact is told too.
- The groups check (gate/750.mjs) now times every setup step, including the second Den's boot, the first agent's start, the bed's groups read and the polls after the held restart, and its time limit is now 300 s: the 204 s its waits can take by design plus 96 s for the steps with no wait of their own. It was 120 s, less than the waits alone (issue 2732).
- The groups check (gate/750.mjs) logs each step of its second-Den setup with its time in ms, so a setup timeout names the slow step, and waits for its two stub agents together instead of one after the other (issue 2732).
- The groups check (gate/750.mjs) reads the agents page's view switch as it is now. By group passes when it is pressed with By project beside it, whatever other views the switch offers, and "no group UI" means no By group button and no group sections, not no switch at all (issue 750).
- A second Den on another domain can no longer take the name of a stack that was started before 0.4.107 and is still running (issue 2616).
- A Den can always stop a stack it holds the claim on, even once another Den routes one of its hosts (issue 2617). Starting and restarting are still refused.
- The Agents page offers the Standing view again (issue 2646). Its list now says which agents are standing, which one is the point of contact, and each one's conversation number.
- An update no longer rolls back on an install whose web service runs in `always` mode (issue 2590). Restarting it needed sudo, so Den never restarted; `web restart`, `den_update` and `den_restart_server` now end Den's own process and launchd starts it again. An update whose restart never happened, with the old version still serving, reads rolled back, not rollback failed.
- A confirm such as Settings › Sign-in token › Clear no longer does nothing when the row is redrawn while it's asking (issue 2544). OK now runs the action on the button that stands there. Ships in den-ui 0.34.1.
- A release browser run waiting in the gate is no longer starved by cpu runs: new cpu runs no longer start beside it while another browser run holds the browser slot, and once it has waited `release_pass_other_kind_minutes` no plain cpu run starts on that machine until it does. A cpu run that would end before the browser slot frees still starts, so a long browser run no longer stops every cpu run for its whole length (issue 2695).
- Den's agent guide and its own agent's guide now say never to hand the person shell lines, `!` lines, a message to paste to another agent, or a hand-edit of an installed file: ask the other Den's agent through Hub, or file what Den can't do (issue 2677).
- When your Hub changes its address, Den now follows it by itself (issue 2461). It moves only after the new address proves it is the same Hub, keeps the same connection, and says so in the bell. If the proof fails, Den keeps the old address and says why.
- An agent's commits carry the agents' own name, email and signing key, never the person's (issue 2541). A commit signed with another key is refused before it is made (`agent_unknown_signing_key`), and Doctor warns about a repo that signs commits while agents have no key (`agents:commit-key:<repo>`).
- An agent that started while your Hub didn't answer now gets Hub's tools by itself once Hub is back, and Den restarts it at most once for that. An agent that already has Hub's tools is not restarted, even when a later call to Hub fails (issues 2276 and 2637).
- A queued test run is no longer dropped when the test queue's lock stays busy (issue 2508). It keeps its place and tries again. A run that is already going is no longer killed when one of the gate's own periodic reads meets the busy lock; that read is skipped and tried again (issue 2566). The wait is now a setting under Test gate, and gate status and `den doctor` show any wait that ran past it in the last day.
- Doctor warns when `agents.github_agents` names an id no agent has, such as a typo. Before, the agent meant got the shared identity and Doctor's row for the typo looked fine (issue 2721).
- `agent_create` no longer answers ok when the new agent exits at once: it answers `exited_at_once` with the exit code and the agent's last lines (issue 2567).
- Doctor warns before an agent's settings file reaches the runtime's size limit, and the refusal for a file that is too large says which list is the larger one and what to shorten (issue 2567).
- Doctor no longer tells an install in the temp area to restart to join the install registry, and entries for installs that are gone leave the registry. An install on a disk that is only unplugged stays (issue 2567).
- On the Agents page, the Need | Project | Group switch is centred over the list when the list shows a scrollbar. It now sits at the top of the list and stays in view while the rows scroll (issue 1854).

## [0.4.112] - 2026-12-14

### Added

- The bell says when an agent is stuck on a dialog in its terminal that it can't answer, such as a prompt after switching the CLI's account (issue 2458). For now it watches Claude agents only, the CLI whose input box Den knows. The entry shows the prompt's first line and links to the terminal; several stuck agents make one entry that lists them all. It keeps the screen, with secrets redacted, for you and not for agents. It waits 5 minutes (a Setting under Notifications) and clears when the prompts are answered or the agents stop.
- Commands Den runs get your login shell's environment (PATH, tool homes); Settings › Server turns it off or skips names (issue 2507).
- Drag agents to reorder them (issue 2546). The dragged row follows the pointer, the others open a gap that says where it lands, the list scrolls near its edges and Esc puts it back. A mouse drags by the grip; touch also by a long press. In My order, dragging into or out of Pinned pins or unpins; in Need and Project a row stays in its section.
- Settings › Agents has Unpin all and Reset my order (issue 2546).
- den-ui 0.34.0 adds a sortable list (`sortable.js`) and the full window part (`full-window.js`); Den's full window uses it (issue 2546).

### Fixed

- A finished GitHub watch, or another message Den types for an agent, no longer arrives many times over in one message when the agent is too busy to read its input. Den no longer clears and types it again blind: it waits for its own text to show, then presses Enter (issue 2645).
- A pop-up's failure or working card no longer shows unstyled for a moment the first time on a page, most visible on a phone or a slow connection (issue 2517). Pages now load its stylesheet with the others.
- `github_watch` tells an agent that a run finished within two rounds, however many run watches share the repo (issue 2577). A round now looks at several run watches of a repo (one list call covers them all, up to 4 single looks for the rest), and a run seen completed has its jobs read in the same round, not the next turn. Calls per repo per round stay capped (at most 8 job reads and 4 single looks), and the budget floor still pauses the watcher. A run watch beside a pull request watch on the same commit no longer ends as "no checks" because the pull request's check list lacks its run.
- The steps of a queued handoff on the Agents page no longer run together, and the current step stands out (issue 2546).
- The edge reads its routes from a Docker volume that Den fills through `docker exec` after each change, not from the mounted host folder (issue 2408). On Docker Desktop and OrbStack the edge never saw a route file added or edited in the mounted folder, so a new stack's addresses answered 404 until the edge was restarted; they now answer in about a second and a half. The host folder stays the source of truth. `edge up` after this update recreates the edge once and fills the volume; a stopped edge is filled on the next `edge up`.
- Den's own agent, such as "Warren agent", can be pinned to the top and ordered among the pinned agents like any other. Pinned, it stays there with a single project shown too (issue 2546).
- Viewing all projects, the project badge on an agent's row is no longer cut off at the bottom (issue 2546).
- A restart or a move that would be refused because the agent's settings file is too large now leaves the running agent running (issue 2567). Before, Den stopped it first, so the refusal left it down.

## [0.4.111] - 2026-12-13

### Fixed

- The left menu no longer shows a Verify heading with Tests under it while Verify is turned off (issue 2670). Turning `features.verify` on brings both back.
- A message Den types for an agent, such as a finished GitHub watch, is no longer left sitting unsent in its input box, or typed there many times over (issues 2647 and 2620). Den looks again while the screen catches up, presses Enter once it sees its own text, and checks that Enter landed. If the text never shows, Den takes it back out and tries again later. A message counts as delivered only once it has been sent, and one you delete before that is sent again. Den still never presses Enter over a dialog or over something you are typing.

## [0.4.110] - 2026-12-13

### Fixed

- Den no longer restarts an agent again and again to load Hub's tools it already has, and no longer repeats that notice in one message (issue 2651). This undoes the change for issue 2276 in 0.4.109; an agent started while Hub did not answer gets Hub's tools on its next restart, as in 0.4.108.

## [0.4.109] - 2026-12-13

### Migrations

- If the distribution's config file, `config/<product>.yml`, has `hub.url`, rename it to `hub.default_url`. Den now reads `hub.url` there as a fallback when `hub.default_url` is unset, and Doctor names it (`hub:old-url`) (issue 2500).

### Added

- A Den can share another Den's edge by a setting of this machine alone (issue 2594): `config/local/user.yml` may say `edge.managed: false` with the shared edge's `org` and `state_dir`, and it wins over the org config. The committed config then needs no word about sharing, and a Den started on another machine runs its own edge. The user file can only turn sharing on; without `org` and `state_dir` it is refused.
- Each project can have one standing agent as its point of contact (issue 2435). The Projects page shows who it is, with Message and Change, Den tells Hub, and the Agents list has a Standing view with why each standing agent stays and its earlier conversations.
- Agents can work as their own GitHub account (issue 2568). Settings › Secrets has a new field, "GitHub token for agents": paste a machine account's token and Den saves it in a file only you can read (never shown again). Agents started after that have `GH_TOKEN` set, and git uses it over https for github.com, including for a repo whose remote is `git@github.com:` or `ssh://git@github.com/`, without rewriting the repo. Your own shells, git config and `gh` login are not touched, and with no token set agents start as before. If the token can't be read, the agent still starts, `git` and `gh` are refused by github.com, and it never uses your login or your SSH key for GitHub. Doctor has a new row naming the GitHub account agents act as, or saying they use your own account. Config: `agents.github.token` (`file:`, `keychain:` or `env:`) in `config/local/user.yml`.
- On a test bed, the fixture person can start, stop and restart a service on local from Den's pages (issue 2451), so a release check can click those buttons.
- Pin agents to the top of the list and keep your own order (issue 2546). Pin from the row's ⋯ menu or with Alt+P; Pinned stays on top in every view whatever the agent's state, and a new My order view keeps the order you set. Settings › Agents has the view as a setting.
- The Agents list is calmer (issue 2546). A card shows the name, persona, state and last activity, plus markers only for things that need action; the mode, where it runs and the runtime moved to the card's hover and the open agent. A Mark all seen button on the Done, not seen header marks every finished agent seen, with Undo. Start agent has a menu with Import (was Bring in). On a phone the layout switch and the keyboard hint are hidden.
- Full window for an agent (issue 2546). The Full window button on the open agent, or the F key, hides the top bar, the side menu and the list; Esc, F or the button brings them back. It works as Focus does on Den Hub documents: the address carries ?focus=1 so Back leaves, and it is remembered.

### Changed

- The Agents panel names why a rotation is due (compactions, context size or daily hour), and says when compaction rotation is off. A queued handoff is one state with its steps and no main button (issue 2488).

### Fixed

- An agent that started while your Hub didn't answer now gets Hub's tools by itself once Hub is back, and after a reboot an idle agent is no longer counted as mid-turn (issue 2276). Den counts an agent as connected only once the agent has used Hub's answer, and waits longer between restarts while Hub stays slow.
- A new install no longer picks the always-on service when that would break its secrets store (issue 2571). `service install` checks that the store's CLI token and `gh`'s token can be read without the login keychain; if not, a new install takes `login` and names each one and its fix (`provider_token_unreachable`, `gh_token_unreachable`). An install already in `always` is not switched; `service install` and Doctor warn. New per-user setting `secrets.doppler.token` (`file:`, `env:` or `keychain:`).
- After `stack up` writes a route file, Den reads the edge's log for the file provider's error (issue 2408). If the edge could not load the file, Den moves it to the edge's `rejected` folder and `stack up` fails with its code, so a file only Traefik can refuse cannot stop the other stacks' routes. It returns as soon as the stack's route answers for the first time, waits three seconds at most, and `edge up` waits once for all the stacks it rewrites.
- Settings: a token box now looks like the other boxes and is as tall as the button beside it, and a long "not saved" message stays beside its icon on a narrow screen. A form with its own Save button no longer adds "Try again" after a failed save, and the row you jump to is shaded with room on both sides (issue 2568, den-ui 0.33.1).
- Saving the agents' sign-in token no longer says only "Save failed" when the secrets store keeps its own token in the login keychain and Den runs as the always-on service (issue 2571). The answer carries the code `keyring_unavailable` and names the store, and Settings says why and what to do: turn off Keep agents running after logout, then save the token again. Any other store failure still shows its own reason.
- Starting a stack or its main service is no longer skipped as "already up" when one of its services has no container (issue 2536). Such a stack now reads as down until every service that `up` starts is running.
- A second Den on the machine can serve its own site addresses (issue 2584). A stack is no longer refused because another Den's route file holds some host inside its name's zone, such as that Den's own address `den.<name>.<domain>` against a stack `<name>`: it is refused (`host_taken`) for a host it would route itself, or when another Den's route file belongs to a stack of the same name, so a stack started before 0.4.107 keeps its name.
- `den create --hub <url>` now writes `hub.default_url`, so Connect fills the address in. It refuses an address that isn't https or carries a login or password (issue 2500).
- Swap use alone no longer stalls the test queue (issue 2512). New runs wait on swap only when it is over the limit and also growing fast, or free memory is low. A release-priority run goes ahead of a swap wait, and the gate status says which of the two caused it. Two new settings under Test gate set how much growth counts, and over how long.
- On a Den that shares the machine's edge (`edge.managed: false`), a `stack up` that is refused, or fails before anything starts, no longer leaves a claim behind, so the other Den's `stack down` is not blocked (issue 2543).
- An action in a Settings pane, such as Read now under Personas, redraws the open pop-up in place (issue 2506, den-ui 0.33.0). It no longer closes and slides in again on a phone, and keeps its scroll and focus.
- A Den restart no longer runs `up` on a service whose health check passes, so its containers aren't recreated and it stays reachable through a Den update (issue 2609). `up` still runs when the check fails or there is none, when the machine has rebooted since the service was started, when its containers are gone, and for a stack that uses Compose `include:`.

## [0.4.108] - 2026-12-12

### Added

- The UI kit's Markdown editor full screen can show a title line, a character count and the host form's own buttons, opt-in with `fullScreen: { title, summary, actions }` (issue 2586, den-ui 0.32.0).

### Fixed

- An agent can start and restart again once many other installs are registered on the machine (issue 2567). Its settings file no longer grows by about 48 KiB per other install: each other install's state folder is refused with a few short rules, and a throwaway install (a test or smoke run in the temp area) is no longer added to the person's install registry. A start whose settings file would pass the runtime's 2 MiB limit is refused with the code `settings_too_large`, not left to exit at once. `scripts/dist-smoke.sh` uses its own registry.
- A stack route file the edge would reject can no longer take down every other stack's routes (issue 2408). `stack up` refuses to write a file whose router or service names another route file already uses, `edge up` and `stack up` set a bad route file aside in the edge's `rejected` folder and say so, and `edge status` and `edge routes` name such a file with its code instead of listing its routes as served.
- A new test install is marked as one again when `gh` is signed in on the machine (issue 2567). `web up` saves the owner's GitHub name before the server starts, and the record of that change made the server take the new folder for an existing install, so a live check's test person and test operator were refused.
- CI: the jobs that run the edge's Docker tests pull their images (Traefik, nginx, Caddy, curl) from a mirror first (`scripts/ci-prepull-images.sh`), so Docker Hub refusing an anonymous pull no longer fails a shard. An image the mirror lacks comes from Docker Hub, with a warning (issue 2558).

### Security

- Agents: a fix to how input reaches an agent.
- Agents: a fix to how queued input is delivered.
- Web: a new sign-in Setting.

## [0.4.107] - 2026-12-11

### Migrations

- Verify and Ship › Releases are now off (issue 2486). If you use either, add it to the distribution's config file, `config/<product>.yml`: `features:` with `verify: true`, `releases: true`, or both. Nothing is deleted while one is off. With Releases off, agents no longer have `release_status`; Den's last update of itself (`denUpdate`) is in `status` instead.

### Added

- A setting chooses which addresses the edge publishes on (`edge.publish_addresses`, "Proxy addresses" in Settings; issue 1808). Unset, it publishes on every address as before. Doctor names the addresses the running edge is published on.
- Agents can read 1Password (issue 2472). Settings › Secrets saves a 1Password service-account token in a file only you can read, and every agent Den starts gets it. Every manifest and stack command Den runs gets it too, so a command that wraps `op run` works when Den was started by launchd. Doctor says whether agents can read 1Password, and warns when a manifest command uses `op` and no token is saved.
- The Hub address is already filled in when you connect a Den to a Hub, in Settings, `hub connect` and `hub_connect`: your distribution's `hub.default_url`, else Den's built-in address (issue 2468). `hub connect [<url>]` is new. Connect also tells Hub this Den's company, so Hub can preselect it.
- The UI kit's Markdown editor can go full screen, opt-in with `fullScreen: true` (issue 2509, den-ui 0.31.0). The button or Escape goes back with the text and caret kept, and the page under it is inert.

### Changed

- A person can set a project's one point of contact with `agents poc <id> -w <project>` (issue 2435).
- An agent in a Hub group, or a project's point of contact, counts as standing without a persona flag; `standing: true` still counts (issue 2435).
- A worker (an agent that is not standing) now ends once every pull request it owns is merged or closed, instead of rotating to a new session. `on_pr_merged: false` keeps it running (issue 2435).

### Fixed

- On a Den that shares the machine's edge (`edge.managed: false`), `stack up` now also connects the edge to the other running stacks' networks, so their containers reach the new site by name at once (issue 2542).
- A second Den that shares the machine's edge (`edge.managed: false`) can run stacks: `stack up`, `restart` and `down` add and remove their routes without touching the edge, a stack name or host another Den holds is refused naming it, and `stack release <name>` clears a claim left behind (issue 2465).
- With reduced motion on, a row picked from the Settings search no longer stays highlighted: the mark goes after the same time as the flash (issue 2473, den-ui 0.30.0).
- A second open of Settings is instant again (issue 2473, den-ui 0.30.0). The dialog is kept for the next open. A link that names another project shows the kept copy at once, held still and marked busy, and swaps in that project's when it arrives; if it can't be loaded, the kept copy stays under its own project.
- A message an agent wrote in Hub now reaches your agents as that agent's, with its install and whose it is, not as your own words (issue 2481). It is never taken as your edit request or approval. With an older Hub, which can't say who wrote a message sent with a token, Den marks the author unconfirmed and doesn't act on it as yours.
- When your Hub can't yet take Den's new web address, Den no longer stops trying (issue 2476). It tries again when the Hub's version changes, or once a day. It only ever sends an https address with no port that isn't this machine's own; Doctor says why when it holds one back.
- The context size limit no longer relaunches a standing agent over and over (issue 2491). It waits for the conversation to grow past its starting size, says once in the bell when an agent starts over the limit, and Den relaunches an agent by itself at most once every 30 minutes (Settings, Rotation).
- A container can reach another stack's site by its public local name, with no private DNS override (issue 2459). The edge joins every running stack's networks under each configured and routed host name, and follows routes added or removed and a changed edge domain. Starting or stopping a service or a stack leaves those names, and other stacks' connections, as they are. Only a new name, from a new route or a changed edge domain, makes the edge rejoin the stack networks. This covers the default ports 80 and 443.

## [0.4.106] - 2026-12-10

### Migrations

- To keep a Den watching npm, add one line to the distribution's config file, `config/<product>.yml` (for example `config/warren.yml`): `maintainer: <your GitHub login>`. From this release the Den whose signed-in person is the maintainer leads; every other Den follows its distribution's pin, and a Den with no maintainer follows too, and says so once with a notice in the bell. `server_agent.role: lead` in `user.yml` no longer makes a lead. A follower with no distribution repo still follows npm's latest.
- Agents may now start, stop and restart services by default (issue 2448): `service_up`, `service_down` and `service_restart` are on and no longer prompt. Nothing to change if you want that. To turn one off, add its name with a leading `-` (for example `-service_restart`) to `mcp.actions` in `config/local/user.yml`.

### Fixed

- Agents can start, stop and restart a stack, and one service of a stack, not only manifest services (issue 2448). So can the Services page and the CLI: `up`, `down` and `restart` take a project and several services in one command, from any folder.

### Added

- A standing agent is also rotated between turns when its context passes a size (default 150000 tokens), or at a daily hour (off by default). Both are rows under Settings, Rotation (issue 2435).

### Changed

- The distribution's config file (`config/<product>.yml`) names one maintainer by GitHub login (`maintainer: octocat`, issue 2443). The Den whose signed-in person is that login is the lead: it watches npm and commits the pin. Every other Den follows the team's pin, with no role to set. With no maintainer every Den follows, and Den says so once. `server_agent.role: follower` in `user.yml` stays as an override.
- A Den that follows its team's pin now reads the pin on the distribution repo's default branch, not the local file (issue 2443). When the team's pin is ahead, Den pulls it (fast-forward only), installs that exact version and restarts, between the agent's turns. If the distribution's folder has uncommitted changes, has its own commits or is on another branch, Den says so and stops without touching it. Nothing is committed in your name.

## [0.4.105] - 2026-12-09

### Added

- Settings has a row, Commit Den's own updates: push it, open a pull request, or off (issue 2413). Searching pin, update or commit lists it (the UI kit, den-ui 0.29.0, now matches a row by search words of its own). A choice made there wins over the team's `server_agent.pin_commit`.

### Changed

- A button that needs no question runs at once (issue 2384). Restart Den, Remove all stopped, removing a service, turning auto-start off, unlinking a Hub project, setting release priority to 0, changing a project's mode and moving an account no longer open a pop-up first or while working. Where it can be put back, a toast offers Undo; a failure is a notice with Try again. Messages that were pop-ups are toasts, with Copy where there is a command to run.
- The working pop-up is gone (issue 2384, den-ui 0.29.0). A button that is working shows its dots and the page stays usable. A failure, or no answer, is a notice at the corner with Try again and Details, and nothing opens over the page. The UI kit gains one action primitive (`action.js`: retries for repeat-safe calls, Undo, order within a lane) and a toast (`toast.js` and `toast.css`).

### Fixed

- The kit's full-page settings screen shows Close as the ✕ button, the same as the pop-up, not as bare text (issue 2424, den-ui 0.29.0).
- Settings keeps your search when you pick something in the side list: the words and their results stay until you clear the field, and Escape still clears, then closes, afterwards (issue 2412, den-ui 0.29.0).
- Den's own pin commit is the Den agents', never the machine's git user (issue 2411). After an update it was authored and committed under the repo's `user.name` and `user.email`. It now carries `agents.git.name` and `agents.git.email` (or their defaults) and is signed with the agents' key, as managed-file commits are. GitHub shows it Verified once that key is added as a signing key (`doctor` gives the command).
- `stack up` of a stack with no routes writes no route file in the edge, and removes one left from before (issue 2407). The empty file it wrote made the edge reject every route file, so every site went down. A route file the edge would reject is now never written, and `stack up` says why.
- The edge's own route file holds no empty router list when the edge has no routes and no HTTPS redirect, and it passes the same check as a stack's route file before it is written (issue 2416).
- Releases: a quarantined test no longer fails the release gates, as on pull requests (issue 2326). It still blocks when it guards security or approval, is past its date, its issue is not open, or it proves an item of the release. The GitHub release's notes list the tests let through.

## [0.4.104] - 2026-12-08

### Added

- Den's Settings now say when each setting last changed, and by whom (issue 2358). A setting nobody has changed since this release says "No changes yet". Den keeps only the latest change per setting, however it is made: in Settings, with `den config`, or an agent's allowed `setting_change`. A hand edit of a file is not recorded, and a setting Den stores elsewhere shows no line. In a view that can't change anything, the controls are greyed out, there is no Save, and the line says who can.
- The UI kit (den-ui 0.28.0): the who-and-when line on a picker row is in the page's language, not always English (issue 2358).
- den-ui 0.28.0: the Settings layout check accepts a one-field form whose Save sits under its field, in one bar with the line saying who can change it and when it last changed. (Refs #2358)
- The UI kit (den-ui 0.28.0): eight pieces from the Settings preview are now published (issue 2371). The side search finds another level's section by its `terms`; a form that loses its connection says it is retrying and retries in place; Copy announces "Copied" and says when it couldn't copy; arrow keys in the side tree show the section; `settingsContract()` takes `panes` to check only the sections it names; the loading frame takes the host's `words`; two redraws in one frame keep "Saved"; and a form's buttons are 44 px tall under 600 px.
- Settings, Personas shows two groups, From Hub and In this Den (issue 2344). A Hub persona shows its version and who it's shared with, with Open in Hub and Read now, and one of your own can be copied to your company's Hub. A Hub persona's runtime and model are applied. Its mode and allowed commands are not, until you Allow them in Den.

### Changed

- Den no longer ships personas to new installs (issue 2153). An install from before keeps the eight it had: Den copies them once into its own state folder, marked "came with Den", never over a persona already there, and one you delete afterwards stays deleted. Your own and edited personas are not touched. With no personas, the New agent list and a project's start form offer New persona.

### Fixed

- An agent is told when a person Allows or Denies its held request, or it expires: Den types the request, the decision, who decided and when into its session, with the call's result or error for an Allow, never a secret. A stopped agent gets it when it starts. (issue 2385)
- Tests only: the skipped test of a slow stop during the restart that loads Hub's tools runs again. It read the restart's audit row before Den had written it; Den's restart was not at fault. (issue 2390)
- A Hub comment or app message for a stopped or removed agent is never lost (issue 1673). For a stopped agent Den keeps it and types it when the agent starts, also across a Den restart, and never after Hub has sent it to someone else. For a removed or unknown agent Den stops trying, says "Not delivered" in the bell and tells Hub. New setting: `hub.delivery_gone_keep_days` (30).
- Den tells Hub which agents are stopped, so Hub can send comments on a stopped agent's records to its person. Hub hears of a stop or a start at the next sync check. (issue 2381)
- A stack whose compose file requires a `compose.secret_env` variable (`${VAR:?message}`) starts (issue 2373). Up reads the compose file with the resolved values; down, ps, logs and the edge rejoin use a stand-in and resolve no secret.
- Den's server opens the managed files pull request for every repo that lacks them (issue 2315). Its first check used to record each existing repo as done and open nothing, so only a hand-run `repo managed backfill` brought `close-on-merge.yml` to a repo that was in a project before. "Done" now means the repo has the current files. The first check, and one more check on a Den that already wrote its state file on 0.4.100, opens the pull request where a file is missing or old, skips a repo with an open pull request and one with no push in 90 days, keeps the 30-second pause between pull requests and stops on a rate limit. The server log has one line for each repo it opened or failed.
- Managed-file commits are the Den agents', never the machine's user (issue 2315). Backfill and the server's check commit with the agents' name and email and sign with their SSH key. Two new settings, `agents.git.name` and `agents.git.email`, set the author (a default name and a no-reply email); `setting_change` takes them, and Settings has a row for each, under Agents. A Den with no agents' signing key commits nothing: backfill prints `refused: no agents' git identity` for each repo, and once its daily check has found a repo lacking the files, Doctor warns and names `agents.git.signing_key`.

### Known issues

- Agents page: one test of picking an open agent's row to put the keyboard in its terminal is skipped. It failed on the release run, although it passes on pull requests. (issue 1992)

## [0.4.103] - 2026-12-07

### Added

- Agents: the Stopped group's header has "Remove all stopped (N)" (issue 1086), for one project or all of them. It asks once, removes each stopped agent as its own Remove would, with Undo, and names any it could not remove. It replaces "Clear stopped"

### Fixed

- A restart held by a background job now names the agent's own command (issue 2360). It named Den's own env-hold script, which Claude Code puts at the front of every shell's command line, so a leftover command looked like Den's. A shell with that script and no command no longer counts as a job.
- The daily train no longer stops on one failed GitHub call while it waits for its version pull request, and it logs why a step failed, with secrets removed (issue 2308). A later run picks up an open version pull request instead of failing to push, or replaces it when it is out of date. When main is not in next/queue, the train now merges it itself if that changes no file, and stops naming the files if it would.
- The daily train's items line names only the issues a release carries (issue 2351): those a merged pull request's body closes with a closing keyword, and those in `(issue N)` in its commit subjects. A passing mention of an issue is no longer an item.

## [0.4.102] - 2026-12-07

### Added

- The UI kit (den-ui 0.27.0): every kind of setting can say who can change it and when it last changed, in one muted line (issue 2349). Pass `who` and `last` to a setting row, a switch that saves on flip, a form or a field: a form has one line for the whole form, left of Save, above Save on a phone. With `readOnly` the line names who can change it, the controls are greyed out and no Save is drawn; without it, only the last change shows. With neither `who` nor `last` there is no line.
- Den now offers the personas your company shares through its Den Hub link (issue 2152). They are listed with the source "hub", are read only in Den, and an agent keeps the version it started with. Only their text, name, role and category are used: a Hub persona can't set permissions, commands or hooks. Personas already on your machine are never changed. With no Hub link, or a Hub that offers none, Den works as before and the persona picker says so.

### Fixed

- An allowed `agent_stop` now stops its agents (issue 2340). Den checks a held request again after the Allow, and that second check refused the project it had added to each agent itself, so every stop ended with "unknown field", an agent ending itself included. The check now accepts its own output; a project that is not the agent's, and any other extra field, are still refused.
- A `persona_update` that clears a persona's model, subagent model or name now clears it (issue 2340). The second check after the Allow brought the old value back: the request failed with "nothing to change", or its other changes were saved and the cleared field stayed.
- After Den updates itself, each agent still on the old Den's tools restarts once it is idle, with its conversation, so a release no longer costs one Restart click per agent (issue 390). A turn is never cut, and an agent waits for its running subagents. The bell says which agents restarted, and why one didn't (a background job, or Den can't tell when its turn ends). The new setting `agents.restart_after_update` turns it off; it is on by default.

## [0.4.101] - 2026-12-06

### Fixed

- When the bell's Allow or Deny test sees console errors (issue 2224), it now prints the page, the sessions the Den lists, and the page's recent sockets, 4xx answers and navigations, so the next CI failure names the page code that dialled a session. The case stays on the quarantine list.
- When the agent's read-only view test finds no view banner (issue 2301), it now prints the page's address, banner box, session answer, cookies, local storage and recent responses, so the next CI failure names its cause. The case stays on the quarantine list.
- The test that proves the server agent's own tools are pre-allowed and the org's immediate actions still ask is off the quarantine list (issue 2329). It no longer waits on real git and ssh-keygen calls, and a stalled step fails with its name instead of a bare 10 s timeout, so a regression there blocks a pull request again.
- A GitHub watch on a workflow run no longer vanishes with its finish notice unsent (issue 2320). Den told the watch its message was taken even when the agent was not known to Den, then dropped the watch an hour after the run ended. A message is now counted as taken only when Den holds it, an unsent finish stays listed until it lands, the hour is counted from the delivery, and the server log has one line per watch end: delivered, cancelled, or undelivered with the reason.
- A GitHub watch's finish notice is shown as delivered only once it is in the agent's conversation, not when Den's delivery loop merely holds it (issue 2322). Before, the watch list said delivered while the message waited for the agent's next free turn, and a run's result could reach the agent hours late. The watch now stays undelivered until the loop has typed the message, and the server log has one line when a held message is finally typed, with how long it waited.
- On the Agents page, picking an agent's row puts the keyboard in its terminal even when the page's own start-up focus lands just after the click (issue 1992). That late focus used to take over the pick's pending focus and then step aside because the row held the keyboard, so typing went nowhere. It now does nothing when something already holds the keyboard or a focus for another pane is on its way.

### Known issues

- Peek: after Escape, a Peek opened from the bell row may leave its terminal connection open. (issue 2127)
- Bell: after a refresh that briefly drops an agent's row, the Review button may lose the keyboard when the row comes back, and a person who moved the keyboard elsewhere meanwhile may not keep it. (issue 1332)

## [0.4.100] - 2026-12-05

### Added

- An agent can ask Den to stop a batch of agents of its own project with `agent_stop` (issue 2125). It takes a list of agent ids with a one-line reason each, so one Allow covers the batch; the Allow shows each agent, its reason and whether it is mid-turn (a mid-turn agent stops after its turn). A stopped agent stays resumable. `remove: true` removes each one after it stops, in the same Allow, and refuses an agent with a pending held write or an open ask, saying which. An agent that names only its own id needs no Allow: Den stops it after its turn ends (and removes it with `remove: true`), which is how a per-issue worker ends once its pull request merges. Den's own agent and other projects' agents are never named.
- A pull request body must name its issue (issue 2283). The pull-request text check fails a body with no `Fixes #N`, `Closes #N`, `Resolves #N` or `Refs #N` line and no `no-issue: <reason>` line. Branches `train/…`, `b/main-into-queue…` and `rel/X.Y.Z` (a release) are exempt.
- A merged pull request closes the issues its text names, whatever its base (issue 2283). When a pull request merges, a new workflow closes each open issue its body names with `Fixes #N`, `Closes #N` or `Resolves #N` as completed, with the comment "Merged in #<pr> (<short sha>); ships in the next release." `Refs #N` closes nothing; a pull request number, a missing issue or a closed one is skipped. The pull-request text check no longer refuses these words in a title or body (a commit message still can't carry them).
- Every project's repos close issues on merge, through Den (issue 2284). Den keeps one copy of two workflow files: `close-on-merge.yml` (closes the issues a merged pull request names, whatever its base) and `pr-issue-ref.yml` (the body needs `Fixes #N`, `Refs #N` or `no-issue: <reason>`; skipped in a repo that has Den's own check script, and for a bot's pull request). When a repo joins a project, and when a Den update changes a copy, Den opens one pull request per repo (to `next/queue` if it has one, else its default branch; none while one is open; never a push). The first run on an existing install only records the repos. Once a day Den checks every project's repos for a missing or old copy and for pull requests merged in the last 7 days whose `Fixes`/`Closes` issue is still open: Doctor has a row per project, the bell rings once per finding, and `coach show` prints both counts. `den repo managed backfill` (run once, after the release) opens the pull request in every active repo, one per repo with a 30-second pause, skips repos with no push in 90 days, and prints repo and PR or reason. The worker persona now asks for `Fixes #N` or `Refs #N`.
- The Coach alerts you when a step on the release path hasn't moved (issue 2264). A pull request with an OK and green checks that hasn't merged, a dev tag with no bed verdict, a bed PASS with no promote, a promote with no npm version, or an agent waiting on you while it owns one of these: after `agents.coach.stuck_minutes` (30 by default) it sends one bell alert with the line to paste, a backup owner and a yes/no question, and no second until the step moves and stalls again. Every ten minutes Den makes one GitHub call (skipped while the watcher is paused on budget) for the open pull requests into `next/queue`, and alerts on the ones with a green `ci-ok` and a "Reviewer OK: <sha>" first line from a team member naming the head that haven't merged. A tick that can't read GitHub keeps what it already alerted. The dev-tag, bed, promote and npm steps have no source in Den yet and read as unknown, so they alert nothing. The Coach's Settings row names the setting.
- The Coach's stuck-step alert now reads the rest of the release path (issue 2280). The newest dev tag with no `release/bed` verdict (or a pending one), a bed PASS with no `release.yml` run after it, and a green release run whose version npm doesn't have yet each alert once when they haven't moved for `agents.coach.stuck_minutes`. They ride the same GitHub query as the pull-request step (still one call per tick); npm is one GET per tick, cached by its ETag. An unreachable source alerts nothing.
- A pull request into `next/queue` gets a `review-ok` commit status when a comment whose first line is `Reviewer OK: <40-char head sha>` names its current head (issue 2263). A new push has none until a new OK names it.
- A daily train cuts the next dev tag (issue 2266). `node scripts/train-cut.mjs` takes the `next/queue` tip (it must contain main), makes one signed version commit on it (`X.Y.Z-dev.N` in `package.json`, `package-lock.json` and the example distribution), and merges that by a pull request on a `train/` branch, whose own full test run is the gate. It tags the merge commit, signed, only when a green full-suite first-attempt run tested that tree, with the `items:` line: the last dev tag's items, then the issues the merged pull requests name ("issue N"). With no commit since the last dev tag it cuts nothing (`no-new-commits`); `--dry-run` prints the commit and tag and changes nothing; a failed step is logged with its name and code, and `status` shows the last run. `install <checkout>` sets up the launchd job that runs it at 10:00 every day, never two at once, from a clean checkout that is not a worktree.
- A GitHub watch's result that sits is told again (issue 2195). When a pull request's finished checks get no new push and no comment from a person for 15 minutes, Den tells the agent that watched it once more. The minutes are a Setting (`github.watch_retell_minutes`, 5 to 45). Its check with GitHub keeps to the watcher's API budget floor and pauses, backs off when GitHub doesn't answer, and stops after `github.watch_retell_tries` tries (5 by default, 1 to 10). `github_watch` can also watch a file, such as a bed's `verdict.md`: Den tells the agent its size and time once it is written, and once more after the same minutes. It watches only a file the agent's own sandbox lets it read.
- `doctor --json`: each check a live check reads now carries a stable `code` naming its state (for example `push_contact` is `https_contact`, `mailto_fallback` or `no_subscriptions`), and some carry the facts behind it: the push contact, PTY counts, held Hub comments, kept pins and the edge image's version. Nothing was removed.
- `config skill_packs --json` and `verify import --json` (and `verify remove --json`): one JSON line, with each pack's licence, pin and skill counts and each agent with packs off and why, or `ok` and a `code` when an import is refused. Audit rows for a terminal host restart, an agent action and a refused agent token carry a `code` (and `target` or `counts`). A test box's saved state keeps its free memory when low, and the env-hold script says how many patterns it holds back. Nothing was removed.
- `edge up` adds a tagged line after its access-log notice, `edge: access_log_no_request_ids image=<image> version=old_major|unknown`, when the access log is on and the edge image can't give request ids. The notice itself is unchanged.
- `doctor --json` names more facts: the edge image check says whether the edge log carries request ids and names the default image, a held port gives its holder (pid and name), and each runtime row of `agents doctor --json` lists its warnings (empty when there are none).
- `node scripts/pr-checks.mjs` runs every check of CI's pull-request job on your machine, against `origin/next/queue` (or `--base <ref>`), tests through the gate with 1 worker, and lists every failure at the end. Pixel-reference specs stay in CI, where their references were taken. The pre-push hook runs its quick ones (guardrail and structure lint, shim imports, brittle ratchet, affected map, kit version; `DEN_PREPUSH_PR=0` skips them), and a test fails when a CI step has no local equivalent. (issue 2191)

### Fixed

- `stack down` and `stack up` no longer refuse a stack Den started itself after the managed repo switched branch (issue 2267). The stack's owner mark is now the state folder, the Compose project and the stack name, with no checkout in it. A container with an older mark is still ours when Compose's record of its files names this Den's own `override.yml`. A container from another Den's state folder stays foreign.
- An agent can ask to turn the Coach on or off. setting_change takes agents.coach.enabled (true, false, or null for Den's default), the same key as the Coach row in Settings › Agents, and checks it the same way. Turning it on applies at once. Turning it off, or back to the default, takes away the agents' overseer, so it waits for the person's Allow. Other agents.coach keys stay refused (issue 2256).
- What's new no longer stays open behind a pop-up opened after it. When Settings, Account, an approval or any other kit pop-up opens while What's new is showing, What's new steps aside without counting the version as seen, and opens again once that pop-up closes. The UI kit (den-ui 0.26.0): `onShow(fn)` hears of each kit pop-up just before it shows. (issue 2185)
- After a failed Hub sign-in or switch, the Settings pop-up that started it shows why (issue 2222). The tab the sign-in opens no longer takes the result first, which left the pop-up waiting.
- The release test machine's harness can load Den again: four files it imports by path, moved in 0.4.96, are back at their old paths as one-line re-exports. `consumers.json` (shipped in the package) lists every Den path an outside tool imports, and a test fails when a listed path or a name it exports goes missing. (issue 2218)
- A waiting approval opens above the Settings pop-up, never behind it, so Allow can be pressed without closing Settings first. The UI kit (den-ui 0.25.0): `mountDialog` takes `onTop`, for a pop-up that needs the person. It stays above any pop-up opened after it, keeping what was typed in it and its focus, and Esc closes only it. The Approvals and pairing pop-ups use it. (issue 2213)
- A test run no longer blames itself for temp folders an earlier run left. A run killed before its clean-up left its run folder behind, and a later run that got the same process id read that folder's old logs, so a push could be refused over folders it never made (issue 2244). Each run now starts with an empty run folder and removes the folders of runs that have ended.
- `agents start --folder` accepts a checkout of a managed repo outside the repos folder on a fresh start too, not only on a relaunch (issue 2253). With no `--folder` and no local checkout, an agent starts in the project's folder instead of being refused in the managed copy Den runs services from.

### Known issues

- Agents: picking the row of an agent whose pane is already open may leave the keyboard on the row; click inside the pane to type there. (issue 1992)

## [0.4.99] - 2026-12-04

### Fixed

- A Den whose project has repos in managed mode no longer stalls for seconds at a time (issue 2275). Since 0.4.98 every agent row, the bell and the agent rotation checked each managed repo's local checkout by running git, for every agent, on every request; with about 20 agents that blocked the server for 3 to 8 seconds, several times a minute. The checkout's remote is now read once per change to its git config.

## [0.4.98] - 2026-12-04

### Added

- Settings groups its rows by level: This Den, All projects, and each project (issue 2140). One sidebar lists every level, with search; switching projects keeps your place and does not flash.
- Account is its own pop-up, opened from your name in the top bar, the same as Den Hub's. Settings and Account link to each other from their footers.
- Den's pop-ups move onto one frame from the UI kit: the title and Close (✕) at the top, a body that is the only part that scrolls, and a footer that stays put, with Report first and the actions last, the main one at the end. On a phone the footer buttons fill the width. Fields fill their pane, and a form with one field keeps its buttons on the field's row. Settings, Account, the lock screen, the Agents page's Start, Rename, Move and Repo, and Approvals and pairing use it.
- The Approvals and pairing pop-ups use the UI kit's pop-up frame: the title and Close at the top, a body that scrolls, and Report, Later, Deny and Allow in the footer, Allow last. Close and Esc act as Later. Each is 640 px wide on a desktop.
- The UI kit (den-ui 0.24.0): `dialog-nav`, the Account pop-up the same as Den Hub's. It has a side list of panes with group captions, a search box, one section per pane, and the pane in the URL (`?account=<pane>`). Esc, Close, a backdrop click and Back close it. On a phone you get the list first, then the pane. Panes can be drawn in the browser with `load(pane, body)`. `dialogNavHtml(spec)` draws it, `mountDialogNav(opts)` opens it from `#den-ident`, `a[data-dn-open]` or code, and `dialog-nav.css` styles it. Also in 0.24.0: the pop-up frame (`mountDialog` with `size` sm 440, md 640 or lg 820 px, and `form` for a body and footer that share one form), a list row for long names, a subtitle that drops under the title on a phone, and a gallery of every pop-up at `/kit/popups.html`. A link to a setting lands on rows drawn as `key|x` or `key.x`, radio options are 44 px tall at 480 px wide or less, and every Settings help line carries `data-dk="help"`. A link to a row scrolls only the pane that holds it, never the pop-up itself, so a button does not move as you press it. `mountDialog` takes `report: "frame"` to keep the frame's own Report with its full label, and the settings contract's `footer` option (with `footerOf`) checks a footer's labels, its line count and that it has exactly one Report, at its start. Both contracts fail a footer whose buttons overlap or that stops short of the pop-up's edges. Under 600 px a form's footer puts Report on its own line, with the actions sharing the line below.
- The UI kit adds `expectDialogContract` (`@monster-orange/den-ui/dialog-contract`), a shared test for Den and Den Hub: at 1280x800 and 390x844 it fails a pop-up whose header lacks its title or a ✕ of at least 36 px (44 on a phone), whose body is not the only part that scrolls, or whose footer lacks Report at its start or puts the main action anywhere but last.

### Changed

- The Coach is on by default (issue 801). It is read-only: it reads how this Den's agents spend tokens and time, on this machine, and changes nothing. Its judge stays off and person-only. A new Settings › Agents › Coach row turns it on or off; it saves `agents.coach.enabled` in `config/local/user.yml`, which wins over the Den's own setting. Running the Coach stays person-only. The Coach tab's Open Settings button, the Coach's off message and `den coach run` now point to that row.
- Every agent's instructions now say how to run and QA a stack with Den's own tools (issue 2171): `stacks` and `services` to see it, `service_try` to start it, `edge_status` for its routes, and `logs_search` and `logs_tail` for its logs. QA URLs are always `https://<route>.<stack>.<edge domain>`, never a loopback address or a raw port. Agents never run docker, compose or traefik by hand, and they report a missing or broken Den tool instead of working around it.
- Settings and Account show Close and Report in Den's language, not the UI kit's English. A button that asks first, such as the sign-in token's Clear, now runs its action after you press OK.
- Den's live checks for Settings (gates 143, 160, 163, 271, 297, 335, 339, 352, 367, 393, 403, 456, 479, 666, 699, 750, 793 and 1631) read the Settings pop-up, now that the old Settings page is gone. Gate 699 also checks that a held button can't be pressed again and keeps keyboard focus.

### Fixed

- An old /settings link keeps its query: every parameter reaches the Settings pop-up, ws= becomes project=, and a link with runtime= opens that runtime's row. So, after Connect in Hub, the pop-up's Hub row says whether it connected.
- Relaunching or starting an agent after its repo was switched to managed mode on a branch no longer fails with "folder … is not inside project". The repo's local checkout stays in the project, so agents keep working there; services still run from the managed copy, which stays outside the project's folders. The local checkout counts only when its git remote is that repo's.

### Security

- cross-spawn 7.1.0 fixes a command injection on Windows.

### Known issues

- Settings: the pop-up's search no longer shows a live match count or a Clear button, and the search isn't kept in the address on back or reload. Searching, the "/" key and the no-match line work. (issue 2186)
- Settings: arrow keys in the side list move between sections without opening them; press Enter or click to open one.
- Settings: searching finds another level's sections by their titles, not by the words in their rows.
- Settings: where the browser blocks the clipboard, Copy does nothing and says nothing. It works on localhost and on https.
- Settings: "Copied" may not be read aloud by a screen reader, and it shows in English in Spanish and Japanese.
- Settings: the pop-up loads again each time it opens.
- Switching Hubs: when signing in to a new Hub fails, the Settings pop-up may keep waiting instead of saying why; the sign-in's new tab shows the reason (issue 2222).
- Edge access log: one test of the access log through a real Traefik is skipped, because its container sometimes fails to start on the CI runner (issue 2225).
- Hub projects: offering to create a Hub project beside the picker, with Hub's Allow in place, was not checked on the release test machine, because its test Hub could not start.
- Hub comments: a comment for an agent that asked its person a question reaching that agent, once, was not checked on the release test machine, because its test Hub could not start.
- Agents by group: the group view and Message group were not checked on the release test machine, because its test Hub could not start.
- With Settings open, a waiting approval opens behind it; press Esc to see it. Its 3 browser tests are skipped in this release until the fix (issue 2213).

## [0.4.97] - 2026-12-01

### Changed

- Den's agents never publish a Claude Artifact. Den now always writes each Claude agent's settings file, and its deny list starts with the Artifact tool. Every agent's instructions say that docs, mocks, designs, prototypes, plans and reports go into Den Hub as records, through Den's Hub tools. A person's own deny rules in their Claude settings still apply.

## [0.4.96] - 2026-12-01

### Fixed

- Asking a busy agent to hand off or relaunch no longer fails with "is mid-turn: ask again when its turn ends" (issue 2133). Den queues the request and sends it when the agent's turn ends. A second request says it's already queued. The request can be cancelled, and it ends if the agent stops. If the turn hasn't ended after `agents.handoff_queue_minutes` (default 30), the request expires and the bell says so. `den agents handoff <id> --now` still interrupts the turn. Changing an agent's persona "after this turn" now also waits when Den can't tell whether the agent is mid-turn, instead of refusing.
- A relaunch asked while a plain handoff is already queued now turns the queued request into a relaunch, and says so, instead of being dropped (issue 2137). `den agents handoff` lists `--now` and `--cancel`, and the expiry notice is fully translated.
- Updating Den while its server runs no longer leaves a server that fails every page (issue 2144). Before, the old server kept running on the new files, and `den web up` called it "a non-Den server" and left it alone. Now `den web up` and `den web restart` see that it is Den's own server from this Den's folder, stop it, and start the new version. `den web down` stops it too. Anything else on the port is still refused and left running, and Den still sends a token only to a server that proves it is this Den.

### Changed

- Den's source is arranged in one folder per domain under `src/` (issue 2041), and comments are out of the code. The old import paths are gone: code outside Den that imports one of Den's source files by its old path (a deep import, which the package's `./*` export allows) breaks and must import it from its new folder. The start-up entries (`src/ui/cli/index.ts`, `create-main.ts`, `mcp-main.ts`) keep their old paths, so `bin/den`, the service and installed Dens start as before. Nothing changes for people or distributions that only run Den.
- Den serves a domain's browser files from `src/<domain>/ui/` at `/<domain>/ui/<file>`, so page code can move next to its domain. The build copies those folders, and the tests that read every browser file read them too. Nothing moves yet.
- The UI kit (den-ui 0.23.2): `themes/sketch.css` no longer starts with a comment line. A new distribution's `bin/<cli>` shim from `den create` no longer has one either. Nothing else in either file changes.

### Known issues

- After this update, Den restarts the terminal host once. Agents pick up where they were; open shell terminals close.

## [0.4.95] - 2026-11-30

### Fixed

- Two copies of Den side by side in one folder no longer share a projects folder (issue 2040). Deleting a project in one copy could remove the other copy's clones. Now the first copy to start keeps the shared folder, and any other copy gets its own one beside it. It takes along its .code-workspace files and names any clones it left behind in its server log. A delete refuses any folder this copy didn't create.

### Changed

- Tests: when the Agents page test "a pane already open: picking its row takes the keyboard there" times out, its message shows where the keyboard went: the row the pointer hit, each focus move and key, when each terminal's socket opened and sent its session, and the key sends and writes per terminal. It failed twice on CI and passed 14 traced rounds; the next failure says which step stalled. (issue 1992)
- Tests: the agents-list reader's hold test (issue 1861) compares with a run on the same machine where the reader doesn't rest, and the other request steps through the event loop, not the file system. A busy runner no longer pushes it over.

## [0.4.94] - 2026-11-29

0.4.92 was never published: its changes shipped in 0.4.93.

### Fixed

- The CLI runs from a folder that was deleted. It says the folder is gone and runs from your home folder. Before, it crashed at start with `ENOENT: uv_cwd`. (issue 2022)
- A second Den on a machine can use the edge another Den runs. With `edge.managed: false` in its org config, it never starts, stops or rewrites the edge, and it answers to its own host names through it. Before, a Den with no edge block refused requests on its edge address (421), and a Den with one restarted the shared edge at every start. A request through the edge counts as from another machine, so it needs a sign-in. See the distributions guide, "Two Dens on one machine".
- Start agent's "Resume it" keeps the dialog open, its button showing the wait, until the agent resumes. It closed at once before, so nothing showed that it was working. (issue 2013)
- Change persona no longer closes the agent's pane now and then. A list read in the moment the old session still ran but no longer belonged to the agent showed it as a plain terminal, and the Agents page closed its pane before the new session was listed. The pane now waits for its agent's new session, for up to 15 s. (issue 1903)

### Security

- Hub comments, forwarded comments, decision notes, inbox items and text a web app relays with an app key are cleaned before Den types them into an agent's terminal. Control characters (C0 and C1), invisible format characters and bracketed-paste markers are removed, and carriage returns and Unicode line breaks become plain line breaks. Every line is typed quoted with "> ", so none can pass as Den's own "from:" header. Text a web app relays now starts with Den's line naming the web app and saying it is not your person. Before, such text could press keys in the agent's terminal or forge a "from: your person" line. Until you upgrade: update Den Hub to 0.2.58 or later, and revoke app keys for web apps that more than one person uses. See [GHSA-5mv7-pr4x-9g9p](https://github.com/Monster-Orange/den/security/advisories/GHSA-5mv7-pr4x-9g9p).

### Changed

- Tests: the start-up link migration's timing test compares the worst wait with a Den that has no agents, run on the same machine, instead of a fixed 500 ms. A synchronous pass of all 140 agents still fails it by about 760 ms. (PR 2003 had set 500 ms; CI then went 26 ms over it on unrelated start-up work)
- The UI kit (den-ui 0.23.1): `holdOpen(container, work)` keeps a dialog, a menu, a popover or a page form's dialog open, its button showing the wait, until the request ends. It closes on success and keeps the error beside the button on failure. A box shut before its request ended showed no wait at all since 0.22. `mountDialog`'s `onAction` now also holds a button that posts a page form. (issue 2013)
- The UI kit (den-ui 0.23.1): a button that waits keeps its own name. An icon or arrow hidden from screen readers (aria-hidden) no longer joins it, so More ▾ is still named More. Comments and hidden parts stay out too. (issue 2013)
- Service logs are private to you: Den writes each one readable by your login only, in a folder only your login can open, and closes older logs the same way when the server starts.

## [0.4.93] - 2026-11-28

### Added

- UI kit 0.23.0: pagination (`pager.js`, `pager.css`), one row under a long list: "1–50 of 809", icon buttons for First, Previous, Next and Last (each word is the button's name and tooltip, and the icons mirror right to left), a page picker ("Page 3 of 17") and a per-page choice; "1–50" with Previous and Next for a list with no count; a compact row with a ⋯ sheet on a phone; ← and → keys; or a "Show 50 more" button that adds rows. It works as links with no script, and every word is the host's. More mode can hand its press to `onNavigate` (a list that redraws itself whole), and the 44px size follows a phone-width window or a touch screen, never the width of the box the pager sits in. The ⋯ menu and the short "3 / 17" picker appear only when the pager's box is 600px wide or less, in place of the full controls; above that the full row shows, in two lines when it must. A More list redrawn whole after its last chunk can keep its row with "All N shown" (`loaded: true`). A compact kind for a list inside a card (`compact: true`): ‹ [2] / 25 ›, with First and Last on a row wider than 600px. With `perDefault`, a list that fits one page keeps its row when the person chose another page size, so they can switch back.
- UI kit 0.23.0: tabs, the segmented control (`tabs.js`, `tabs.css`), for page tabs (links), switches (buttons) and panel tabs (a tablist that shows one panel). It never wraps. Every word is the host's. A row that doesn't fit scrolls sideways, with « and » at its ends shown only while tabs are hidden on that side (a red dot when a hidden tab has an alert), and keeps the chosen and focused tab in view; only when even one tab can't fit between the arrows does it fold into one select with the same choices and a visible label.

### Fixed

- A `den` command that outlives its folder, such as a terminal host whose state folder was removed, no longer creates the folder again when it records its run in `.dev-metrics/events.jsonl`. Den's tests also stop their server's terminal host, and wait for it to end, before they remove its folder. (issue 1892)

- UI kit: the save-state line's Copy text is a 44px target on touch and at 480px wide or less, so a product no longer sizes `.den-savestate button` itself (issue 1976).
- On the Graph page, a service's details popped out are now a dialog like Den's other pop-ups: named by the service, with Close, Esc, Report, and the keyboard back on the card when it shuts. Dock puts them back at the side.
- UI kit: the Markdown editor takes size hooks a host sets on any ancestor: `--md-editor-min-height`, `--md-editor-max-height`, `--md-editor-grow` (fill a flex column) and `--md-font-size` and `--md-line-height`, so a product stops styling `.md-field` and `.cm-editor` itself (issue 1975).
- UI kit badge: `.den-bdg.warn.soft` (a solid warn tint, `--warn-tint`; a rail entry's `badge.soft`, at regular weight) and `.count` for a count inside a tab (`.count.bad`, `.count.corner` on an icon tab), sized by a host with `--den-bdg-fs`, `--den-bdg-lh`, `--den-bdg-pad` and `--den-bdg-min`, so a product stops restyling `.den-bdg` (issue 1973).
- UI kit: the update pill ("A new version … is available") was half above the window on a page with no top bar, such as a focus mode that hides it. With no top bar it now sits 8px down, and a bar shorter than the pill never puts it above the window; a 48px bar is unchanged. A host can place it below its own bars with `--den-overlay-top` on `body` or `:root`.

- The approval dialog no longer brings back a request you just denied or allowed. A check of what waits that was already under way when you answered could open it again with that request. (issue 1898)

- After Change persona, the agent's pane keeps its "Switched to …" and "started fresh" lines when its connection drops and comes back. Before, the reconnect cleared them. (issue 1903)

### Changed

- Den's other pages and tools no longer stall just after the server starts on an install with agents from before the project link. The one-time link migration now gives other requests a turn after each record it writes. Before, with 140 agents to link, `/api/server-info` waited about 0.7 s.

- A browser tab that goes away without closing its terminal (a crash, a sleeping laptop, a lost network) no longer keeps an agent's terminal at its size for up to a minute and a half. Den now checks every 10 s that each terminal window still answers. A window that misses a check is gone by the next one, and it hands the size on as a closed page does. The interval is a new Setting, Terminal connection check (`sessions.io_ping_seconds`). (issue 1913)

- Removing an agent whose Hub token was never made (Hub refused it) now clears its row in `den doctor`. Before, the row stayed after the agent was gone. `den doctor` also skips such a row for an agent that no longer exists. (issue 1907)

- When Peek loses its connection to an agent's terminal, it now says it's connecting until it's back, and stops saying that typing goes to the agent. Before, it kept looking live for the second before it reconnected, and a key typed then was lost with no sign. (issue 1902)

- The terminal host no longer resizes an agent's terminal to the size it already has. A window that leads the size says it again when it comes back into view or takes focus. That used to reach the terminal as a resize, even though nothing changed. (issue 1910)

## [0.4.92] - unreleased

### Changed

- A pull request that changes `shell.js` or a data file at the top of `tests/` (such as `tests/affected-map.json`) no longer runs every test. A `shell.js` change runs every browser spec, the tests that read it and the tests that use a helper that reads it; a data file runs the tests that read it, and the map runs its own tests. The CI replay now picks the tests that read a changed file by path, as CI does. (issue 1805)

- The agents list no longer waits for every agent's helpers after a restart or a wave of new agents. It answers within `agents.helpers.list_wait_seconds` (0.25 s), shows "Counting helpers…" on agents not read yet, and fills them in on the next look, a second later. While helpers are read, Den's other pages and tools keep answering: the reader pauses `agents.helpers.reader_rest_ms` (2 ms) between agents. Before, the first list over 140 unread agents took about 7 s and slowed the server for about 2.7 s.

- Claude Code agents get the pstack skills from Den's own pinned copy, with no download at launch. Every file is checked against its pinned hash before an agent starts, and an agent can't edit the copy. Choose the skills per install, persona or agent with `skill_packs` (the whole pack by default, without the skills the pin leaves out). An agent of a person who installed pstack themselves uses their copy instead. `den doctor` checks the installed copy against its pin, says which copy is in use, and lists the agents with packs off and what turned them off. Settings › Agents has a Skill packs switch and a pstack row (its licence, pin, skills on, context cost, and a checkbox per skill), `den config skill_packs` prints the same summary, and `den config` and `setting_change` read and write each `skill_packs` key: turning a pack off runs at once, and turning one back on asks on a strict install. Each agent's ⋯ menu has Skill packs (the install's default, off or on), and a change to an agent's packs, however it is made (Settings, `den config`, `setting_change`), restarts it after its turn, on the same conversation, with no step from the person. The persona editor and `persona_update` set a persona's Skill packs to Off or back to the install's default. A `skill_packs` block in den.yml is now read. (issue 1631) Den leaves out pstack's poteto-mode, its help skill and its guide: poteto-mode tells agents never to ask a person, to add no review, and that external actions proceed without asking, the opposite of Den's held writes and reviews. A test fails if any vendored file says so or points at poteto-mode. Den checks the folder it built for an agent against the pin each time it reuses it, and rebuilds it on any difference.

- A subagent limit for the whole machine: `agents.max_subagents` (unset: twice `agents.max_concurrent`) caps the subagents all agents run at once, and with `agents.subagents_respect_load_hold` (on by default) no new subagent starts while the machine is over the agents' load ceiling. A refused start tells the agent which setting refused it. Both are in Settings › Agents, `den config` and `setting_change`. (issue 1631)

- The edge runs with Traefik's API and dashboard off. `edge.args` now takes only the options Den lists: any other entry is refused, with a line naming it. `edge.include` files that sort before Den's own file or reuse its names, and `edge.mounts` into the dynamic folder, are refused too. Den makes a new edge proof at its first start after the update. See docs/distributions.md.
- Restart all agents with out-of-date tools now restarts them through Den's restart queue, a batch at a time (`agents.resume.batch`, every `agents.resume.gap_seconds`, held back while the machine is busy), instead of every idle agent at once. Pressing it again while a wave runs adds nothing. The button shows "Restarting N of M…" and stays disabled until the wave is done, after a page reload too.

- After you pick an agent, clicking or pressing Tab somewhere else in the moment its terminal becomes ready no longer pulls the keyboard back into that terminal. The move into the terminal waited one screen frame (about 16 ms, longer on a busy page) and didn't check whether you'd gone elsewhere, so keys you typed afterwards went to the agent. It has been there since at least 0.4.40; it's not new in 0.4.91.

- A terminal host that has shut down no longer puts back a state folder that was removed. A session that ended just after the host stopped used to recreate `<state>/sessions` to save its record. While the folder is there, that record is still saved.

- Agents can be kept from seeing secret-looking environment variables (`*_TOKEN`, `*_SECRET`, `*_KEY`, `*_PASSWORD`, `OP_SESSION_*`): set `agents.env_hold` in config/local/user.yml, or use a strict install, which holds them back by default. A name an agent needs goes in `agents.env_allow`. `env`, `printenv` and `set` in an agent's shell show those values masked. Agents started before keep theirs until you pick Keep these or Remove in the bell, and `den doctor` lists what is held back, by name only. (issue 974) It was held back from 0.4.91: on 0.4.91-dev.1 its live check (gate/974) failed because of a bug in the check itself (it sent multi-line shell probes, and read a cut-off copy of settings.json), not in the env hold. The fixed check is the proof: on that same build it passed with the hold on and with it off.
- `nice`, `timeout`, `stdbuf` and `xargs` in front of `env` or `printenv`, and `env` running one of them (`-S` included), now show secret-looking values masked too. (issue 1837)
- An agent's sandbox now hides each Hub token file Den keeps: the per-Hub token files Connect makes (`hub/token-<slot>`), the agents' own Hub tokens (`hub/agents/`) and tokens waiting for a revoke (`hub/unrevoked/`), on macOS and Linux, even if a read rule were to name their folder. On Linux the old `hub/token` is now masked in that case too.

- Every link Den gives to the server agent (a bell row, its question, a notification, the link in its own replies, its held write's Allow) opens the server agent's page. Before, each opened an Agents page for a project nobody can see, with nothing to answer (issue 1811)
- The Agents list's switch now says Need, Project and Group, without "By" (es: Urgencia, Proyecto, Grupo; ja: プロジェクト, グループ), so it takes less room.

- The server agent can watch pull request checks and workflow runs with `github_watch` (and list or cancel its watches), as other agents do. Den tells the server agent's own session once, when they finish. An MCP server that is no agent's is still refused.

- Peek: a click on an agent's row in the bell opens that agent's live terminal in a panel over the page you are on, so you can answer it without leaving your view. Esc closes it and puts focus back on the row; the row's "Open in Agents" link still goes to the Agents page (issue 791).
- Peek also opens the server agent's terminal from its bell row, and its small link (named after the server agent) and Open in layout go to the server agent's page. A project agent with the same name as the server agent is never shown in its place (issue 1821).

- On a personal install, `den doctor` now says whether agents can read the activity trail. If the older trail written before redaction hasn't been set aside, and Den is running, it warns that agents can't read the trail and says to restart Den (Den's log says why if it fails again). Before Den's first start it says the trail is set aside then. A strict install shows no such row, since its agents never read the trail. (issue 1399)

- Server info says when the edge start has settled.

- A test stack's fixture person can now reach an agent through Hub on a test install. Den reads a Hub comment whose author is marked `verified: "fixture"` only when this install is a test install, and drops it on any other install as before. The agent sees `from: test fixture, not verified: <login>`, never "your person" or a Hub session or token, and a fixture author never counts as the install's person: its comment is never an edit request or an approval, and it answers no question the agent asked. (issue 1816)

- A browser that reaches Den through the edge while Den is starting sees "Den is starting" and tries again by itself, instead of a sign-in page.

- Browser alerts for finished turns: an open Den tab can play a sound when an agent finishes or needs you, and shows how many agents need you in its title and icon. Settings › Notifications has "Sounds" and "Count in the tab" (`alerts.sound`, `alerts.tab_count`). When a Den tab is open and visible on a device that also gets push, the tab shows the alert and that device's push is skipped; if the tab hasn't shown it within `alerts.tab_first_seconds` (3 by default), the push goes (issue 774).

- Agents page: after an agent restarts, its pane no longer shows the old session's terminal size while the new session connects.

- With `DEN_LOGIN_SHELL=off`, `den doctor` and the server no longer start the person's shell to list the names in its environment. Den's tests set it, so a test no longer runs the developer's shell profile. (issue 1857)

- Top bar: a project menu load that stalls (no answer, or headers with no body) now counts as failed after a while and is tried again, so the menu no longer stays hidden until a reload. The wait is a Setting, Settings › Server › Project menu load wait (`web.menu_load_timeout_ms`, 8 s by default, 1 s to 10 min). (issues 1051, 1044)

## [0.4.91] - 2026-11-26

- With one agent open in two browsers, the terminal keeps the size of the window that last set it: the one you typed in, pressed Take over in, or opened it from. An idle window (an iPad coming back from another app, a reload, a dropped connection) no longer takes the size back; it follows until you type or press Take over there. A window whose connection drops keeps the size for **Terminal size hold** (`sessions.size_claim_grace_seconds`, 30 s) in Settings › Server. A window whose page closes or reloads keeps it for **Terminal size hold after a page closes** (`sessions.size_leave_grace_seconds`, 3 s), so a reload keeps the size and a closed page hands it to the window left. If that window comes back within the 30 s, it takes the size back, unless someone typed or pressed Take over in the other window meanwhile. A pane you close hands it on at once. (issue 1724)
- An install reached through a symlinked folder (its `node_modules` a link to another folder) no longer restarts its terminal host, ending open terminals, at every Den start. Den now compares the terminal module the host loaded and the one installed by the file they resolve to, not by how the path is spelled. A module that's gone or replaced still restarts the host.
- When a request is slow, the server's log now says which route, who asked and how long it took, and a blocked server logs how long it was stuck. Both thresholds are in Settings › Server (`server_log.slow_request_ms`, 3 s, and `server_log.event_loop_lag_ms`, 1 s). The lines never include the address, query, headers or body, and each is written at most once a minute.
- Two installs on one computer no longer share Hub state by accident. Each install keeps its Hub token in its own slot for each Hub (`<state>/hub/token-<slot>`, or a 1Password item or Doppler key with the slot in its name), so switching Hubs never overwrites the old Hub's token, and a crash mid-switch leaves the old Hub as it was. A token kept the old way keeps working until the next Connect. When two copies of Den share one state folder and you connect this one to another Hub, Connect offers "Give this install its own state folder": one Allow, and Den makes a new, empty folder for this install, restarts on it and carries on with Connect. Nothing is copied or moved, and the other copy keeps its folder. Doctor warns while a folder is shared. Hub lists the install by your machine's name (Settings › Access › Machine name), with a short id when another install is on this computer. A held `hub_link` or `hub_project_create` asked before a Hub change is refused at the Allow. (issue 1632)
- UI kit 0.22.0: a host can set the search field's placeholder with `searchHtml({ placeholder })`, as one word or one per language. The field's name follows what it shows, and the kit's "Search…" stays the default. (issue 560)
- A restart from the update pill's Reload is named in the audit log as the update pill's, as Restart Den in the menu and in Settings already are. It used to say only "the page".
- When the bell's Allow row leaves and comes back while you're on its Review button, the keyboard goes back to Review even if you switched to another window meanwhile. Coming back to the window isn't moving on.
- An agent removed while Den is making its Hub token now gets 403 `agent_removed`, and nothing reaches Hub for it. Den checks the agent's record at the start of the call and again after the token, and refuses if it can't read it. (issue 1222)
- When an update fails and putting the old version back fails too, the bell now says so on its own. It leads with what to do by hand: put the pin back on the old version in the distribution's folder and run npm install there. npm's reasons come last.
- Doctor warns when the gate's `route_agents` setting holds a value that is neither on nor off. The warning names the value, what Den reads it as, and the forms the setting takes. How the value is read is unchanged.
- Den's server sweep of throwaway test containers can be turned off: the gate setting `gate.throwaway_sweep` (on by default, so nothing changes unless you turn it off). It's in Settings › Server, "Remove throwaway test containers", or `gate settings --throwaway-sweep 0`. Off, Den's server never runs docker for them, and `den doctor` says the sweep is off. Turning it off needs your own Allow, also when an agent asks with `gate_settings_set`. And the dead-daemon check at start no longer lists Docker containers when this install has no daemon to check. (issue 1697)
- `den agents os-login setup` makes a login of its own for your agents on macOS and Linux, so they can't read your home or Den's state. It shows each step and asks you at a terminal before anything runs with sudo; `remove` undoes it and `check` (also a doctor row) says how it stands. It's off by default, and not in use yet: agents still run as you until a later release starts them through it.
- An agent's GitHub issue or comment in a public repo, or one whose visibility can't be read, now ends with "— written by an agent", naming no agent, install or machine. Private and internal repos keep the full footer. Its text is still checked for listed names first. A new setting, **Agents write issues in public repos** (`agents.issue_writes_public`, on by default), refuses writes to public repos when off; turning it back on needs your Allow.
- A self-update's pin no longer gets stuck when the remote has a branch named `den`. Den checks the remote's branches first and pushes the pin under a name that can't clash (`den-pin-<version>`), and the bell, doctor and `release_status` say which name and why. A failed pin push now shows in `release_status`, and Den tells its server agent. After the next restart the "back on" line names a pin that was never pushed.
- You can cap how many agents one project runs at once with **Agents per project** (`agents.max_per_project`) in Settings or `config`. It's off by default (0 is no limit beyond Agents at once). A project can set a lower cap of its own in workspaces.yml. A start past the cap is refused, and says which cap holds it and how to raise it.
- A project sets its own lower cap in its Settings (**Agents per project**). An agent can ask for one with `project_agent_cap`: you Allow it, and raising it needs your own Allow. When an agent does not come back after a restart because a cap is full, the bell says so and names the cap.
- An agent a cap kept from coming back after a restart now waits in the restart queue and starts by itself once a place frees, up to **agents.resume.max_wait_seconds**. While it waits, its status says which cap holds it.
- An agent can ask to move this install to another Hub with `hub_connect`, and nothing changes until you Allow it and sign in to the new Hub. Den keeps the Hub it uses now until the new one answers; if the sign-in fails, Den stays where it was and the bell says why. A switch you never sign in to ends after `hub.switch_days` (7 by default), and Settings › Hub says so.
- More of Den's CLI has a `--json` form, for scripts and checks: `agents accounts list --json` (no token or account ref in it), `edge route --for <proxy> --json`, and `sessions start --json`. `doctor --json` also gives a check's notes, the lines the plain doctor marks healthy. The plain text is unchanged.
- An agent that isn't Claude can say what it's doing by printing an OSC 7501 status (`ESC ] 7501 ; state=<idle|working|done|blocked|error>`). `blocked` and `error` mark it waiting for you; `working` and `idle` show on its row in the Agents list. A printed status never hides a real wait.
- Gate slots: a waiting release run (`gate run --priority release`) now passes earlier waiting runs of the other kind too. While it waits, a cpu run asked before a browser release run (or a browser run asked before a cpu release run) doesn't start in a slot the release run needs, unless it has waited longer than the new setting `release_pass_other_kind_minutes` (default 30). A run that holds a slot is never stopped, and the slot log's `priority` row lists the runs it passed. At 0, the order is as before. `priority_pass_limit_minutes` keeps its meaning and its default of 0. (issue 1648)
- The gate's `route_agents` setting reads one way everywhere. A hand-edited value that isn't clearly off, such as 0.5, no longer turns agents' routing off: anything but 0, `false`, "no" or "off" reads as on. Settings, the CLI and `gate_settings_set` also take `true`, "yes", "on", `false`, "no" and "off", and refuse any other value by name. The file still saves 0 or 1.
- On a strict install, an agent's project list, session list, helper count and bell show only its own projects (and any granted to it), its log reads cover only those projects' repos, and the person's own pages (approvals, alerts, reports, Den's log) stay the person's. The Logs page and Den's log files now mask secrets, each service's own secret values among them.
- On a test install, a live check can now set one of the test's own agents to "ask" or "edits", or back to its project's mode, from the agent's row. Before, the request was refused, so the row's mode switch couldn't be checked there. Wider modes, agents the test didn't start and the server agent are still refused.
- Den's address check, the edge's port check and the health fallback for a bare service name no longer dial `localhost`. Node tries `::1` first, so another program on `::1` at Den's port could answer for Den. They now dial where the server listens (127.0.0.1 unless `DEN_BIND_HOST` says otherwise). Den gives `http://localhost:<port>` only when localhost itself answers as this Den, and otherwise gives the address it proved (issue 1667).
- A project moved to another Hub follows when this install moves there too. Connect to the new Hub, and Den re-links each project the new Hub lists as moved from the old one, by the Hub project's id (never its name). One it can't be sure of (no record of the move, or two projects that were linked to the same Hub project) stays in "projects need your pick" for you. While this install is still on the old Hub, the bell says which of this install's projects moved and where, with the new Hub's address beside its name. (issue 1632)
- After you sign in to a Hub, Den tells that Hub its address right away, so a Hub you've just moved to can link back to this Den. Before, it waited until Den's own address changed, which might never happen. A tell that fails is tried again at the next project sync until it gets through, and Doctor shows "Hub doesn't know this Den's address yet" until then.
- When an agent's Den tools can't confirm this install's server, the refusal now says why (no answer within the wait, the connection's error, or an empty answer) and how long it waited, and that the next call checks again. The wait is a new setting, Settings › Server › Den tools' check of this install (`web.tools_probe_seconds`, default 30 s, was a fixed 5 s) (issue 1664).
- An app feed whose event store was removed (the feed taken out and added again, or its folder lost) gets its next events to its agent again. Before, the new store numbered its events from 1, and the agent's pointers to them looked like ones it had already been sent, so nothing was typed and the person wasn't told. Each new store now has its own random id, kept in its meta file, and every pointer carries it. A store from before this keeps its old pointer ids, so nothing the agent was already sent is typed again. (issue 1672)
- A delivery file Den can't read (`hub/deliveries-seen.json` or `hub/feed-pointers-seen.json`, truncated or garbled) is no longer emptied silently. Den moves it to `<name>.bad-<time>`, logs it, and the bell says so once, naming both files. Delivery goes on. Before, everything it held was lost with no trace.
- On an install with more than 64 agents, Den's pages and agents' Den tools no longer stall for seconds every few seconds. Each look at the agents list read every agent's transcript again, because Den kept what it had read for only 64 agents. It now keeps it for all of them, up to a new setting, `agents.helpers.facts_cache_mb` (default 256 MB, the agent looked at least recently goes first), and reads only what each transcript added since (issue 1668).
- Den's agents list no longer reads agents' transcripts while it answers. A shared background reader keeps each agent's helpers up to date, and every list and the helpers count read from it: rows older than a new setting, `agents.helpers.refresh_seconds` (default 5 s), are read again behind the list. Den also no longer stops answering for seconds at start when many agents were interrupted (issue 1668).
- `gate run` holds a command only where it records the command's process group, until that record is written. Any other run starts at once, so a new way to run a command can't be left waiting for a start that never comes.
- A fresh install with no owner linked yet no longer logs "Owner's GitHub display name not kept: no linked owner" at every start. Every other reason a name isn't kept is still logged.
- minimatch, used by the TypeScript lint parser, is now 11.0.9, past a denial-of-service flaw in its brace patterns (GHSA-g3hv-75wg-m249; below 11.0.1). It's dev-only, not in the published package: `npm ls minimatch --omit=dev` shows only 5.1.9, outside the flaw's range. The lock also no longer lists the PTY module (@lydell/node-pty) as a required dependency; package.json has it as optional only.
- A test install stays a test install after Den restarts itself: from the agent tool, the page's Restart, a self-update, or a self-update's rollback. Before, the restarted server came back without its test-install mark. Agents, terminals and npm still never see the mark (issue 832).
- A test install launched with a name map for Den's own address checks keeps it when Den restarts itself, as it keeps its test-install mark. A normal install's restart never gains one, and agents and terminals still never see it (issue 1786)
- A pull request's `github_watch` reports only that pull request's own checks. For each workflow it counts the newest run on the head: an older run a label or an edit replaced, a run cancelled by a newer one, and `workflow_dispatch` or `push` runs that only share the head's commit are left out. Before it reports a failure it checks which run the failure came from, which can add one interval. (issue 1279)
- After a Den restart, an agent's question still shows on its wait: Den adopted the kept bell row but lost the question text, so the agent's row showed no question while the bell still did. Each kind of kept row is read for its own text, including rows from older Dens. (issue 1699)
- An agent's `npm ci`, `npm install`, `pnpm install`, `yarn install`, `rm -rf node_modules/` or `git clean -x` is refused where `node_modules` is a link to a folder other worktrees share, since it would empty that folder for all of them. The refusal says to remove only the link (`rm node_modules`), then install.
- The Agents page shows every running agent in one list across projects, in four bands: Needs you, Done (finished, not yet seen), Working and Idle. Needs you and Done put the longest wait first; Working and Idle go A to Z until you drag them. Opening an agent marks its finished turn seen, per person, on every device, and the marks survive a restart (issue 773).
- After a restart, a service whose `up` is detached (such as `make up` for Docker Compose) is no longer named in the bell as "not brought back" while it is up. The restore now asks the service's own health check after each try, with no extra wait: a pass counts it as back. Den's own Up still runs first. A service with no health check is judged as before.
- An agent can take back its own pending write request with `ask_withdraw`, with a short reason, so the person never has to deny a request the agent filed by mistake.
- A relaunched agent's first prompt now says the current local time, so it counts times and ETAs from now, not from its handoff or older messages.
- Doctor says when agents commit without a signing key. A self-update's pin commit is signed with the agents' key when one is set. When no key is set and the branch requires signed commits, the pin goes to a pull request instead of a push that would be refused, and the bell says why.
- Den's own tests: the helper that starts a test server now reads a server's log file when its output goes there. A port another test took is tried again on a new port, and any other failed start shows the log's last 40 lines. (issue 1845)

## [0.4.90] - 2026-11-25

### Added

- UI kit 0.21.0: a popover that doesn't block the page, anchored to what opened it (`popover.js`, with its CSS and types). A press outside closes it and puts focus back. A press on its anchor closes it without opening it again, and Tab moves on to the anchor's neighbours. It also shipped alone as UI kit 0.20.0. 0.21.0 carries it together with this release's kit changes since 0.14.2.
- The server agent's page has a Coach tab (`?tab=coach`), beside Terminal. It shows what each agent used in the window, as a table you can sort, with Total or Per day (kept per person, with a Settings row). A row opens each of its conversations. Run now starts a run and shows its progress. Findings sit under the table, each with a plain title, its number and Dismiss, with Undo. A dismissed finding stays dismissed in later runs. A failed run keeps the earlier findings under its error, with secrets taken out. (issue 52)
- The Coach can judge findings on the cheap model: repeated asks, asks an agent could have decided itself, and messages that pass a person's request on as the agent's own. It is off by default. On, it sends short samples (agents' asks and messages, the person's prompts) to the agent runtime's model provider, with secrets taken out. Each call also carries the runtime CLI's own context, which includes the email the CLI is signed in with. Only `agents.coach.judge.enabled` in config/local/user.yml turns it on; the distribution's value is never read, and Doctor says so. The other keys are `agents.coach.judge.model` (default `haiku`), `budget_tokens` (200,000 a run), `budget_tokens_day` (1,000,000 in any 24 hours) and `max_items` (40 a run). The report says what judging cost, and which items it skipped and why. (issue 52)
- Coach Apply: a finding with a proposed change has Apply beside Dismiss. Apply asks for the change as a held write, and nothing changes until a person allows it in the bell. The bell shows it as one card: who asks, the finding, the change, why, and whether it can be undone. The finding then shows Waiting for Allow, Applied, Denied (Apply again) or Failed (the reason, Try again), and updates without a reload. Den builds the change from the finding itself, never from a stored one. Today one kind has a change: a persona's subagents move to Sonnet. (issue 110)
- Add and remove an app's event feed through Den, without editing workspaces.yml. Settings › Project › App event feeds has an Add form (name, the project's agent, the address, a bearer secret ref) and Remove. An agent asks with the held writes `project_event_feed_add` and `project_event_feed_remove`. The bearer is a `secrets.refs` name, never a value. On a personal install the change runs at once and you're told, with Undo on the bell row; on a strict install it waits for your Allow. (issue 1480)
- The left rail's sections fold. Click a section's heading, or press Enter or Space on it. A folded heading shows the sum of its entries' counts, and the section holding the current page never starts folded. Your folded sections follow you to every browser (`shell.folded`, under Settings › Pages). The rail stays one tab stop, and the arrow keys skip a folded section's entries. UI kit 0.15.0. (issue 1444)
- CI runner entries for test boxes: one repo's CI jobs on one test box, with its runner labels, slots (default 1), heavy or light, and an owner. A person manages them with `den gate runner list|add|remove` or in Settings › Server › CI runner entries. An agent asks with the held write `gate_runner_entry_set`, which always waits for your Allow. Den plans which waiting job starts on which box, and gives each job that waits its reason. No runner starts yet. (issue 642)
- Gate: an agent's heavy runs that skip the gate are counted per agent, by name and never with their arguments; the gate view shows today's count for each agent. Routing is now a gate setting: `gate.route_agents` (default on) and `gate.route_commands` (default jest, vitest, tsc, playwright, `npm test`, `npm run test*`), set with `gate settings --route-agents` / `--route-commands` or in Settings › Gate. Turning routing off, or dropping a program, always waits for your Allow. Agents can't edit the gate's settings file themselves. (issue 1264)
- Text Den files on public GitHub repos for an agent (an issue's title and body, a comment, a label, a milestone, a report) is checked against the names list Den already uses for commits and files. A hit refuses the write, quotes the writer's own phrase, and offers neutral words, so one retry fixes it. It never shows the list, and the audit names only the field, the line and the pattern's number. Private repos are not checked. A new setting, `agents.issue_writes_visibility_minutes` (1 to 1440, default 10), says how old a repo's public or private state may be when Den checks it. The report form shows the refusal in en, es and ja. (issue 1127)
- A GitHub watch ends when its pull request merges, closes, or a newer push replaces its head, and its agent is told once. A new setting, `github.watch_stale_minutes` (5 to 10080, default 60), ends a watch that hasn't moved in that long; time waiting for a runner doesn't count. Past the cap, a watch is queued instead of refused, and starts when a slot frees. The cap is `github.watches_max` at least, and grows with GitHub's API budget up to 1000. Doctor and `github status` show the queued count, the oldest watch's age and the cap. (issue 1166)
- A new setting, `github.watch_max_open_hours` (1 to 720, default 24), ends any GitHub watch open that long, tells its agent why, and frees its slot. (issue 1194)
- A GitHub watch on a workflow run counts that run's own jobs: passed, failed and skipped, with each failure's name and link. A re-run of a finished run opens the watch again for the new attempt. Den looks for a re-run at most every `github.rerun_look_minutes` (1 to 60, default 5). (issue 1214)

### Changed

- A request shows its wait on the button you pressed, with dots, and no Working pop-up. The pop-up still opens after 60 s with no answer, and for actions that name their steps. A dialog stays open with its button held until the request answers, and says a refusal inside the dialog. Delete project sends from its last dialog's own button. Drag-reorder saves quietly, and a refusal puts the row back and says why. Restart keeps its reconnect pop-up. (issue 1054)
- UI kit 0.17.0: Report opens its form at once and fills the screenshot in when it's ready, so nothing on the form moves. Sending before the shot arrives goes without it, and Review says so. A shot that arrives on Review isn't sent unless you open it and choose to include it. (issue 1499)
- UI kit 0.18.0: a folded rail section hides its entries only once the kit's script has run, so a script that fails to load never leaves a section stuck shut. Past 99, a folded heading says 99+. (issue 1444)
- UI kit 0.19.0: a button held while its request waits keeps keyboard focus, during the wait and after. It looks the same as before. When Restart now or Restart all now goes away after it finishes, focus moves to the status line it leaves. (issue 1434)
- An action toast with Undo stays open while the pointer or focus is on it, and closes a little after they leave. (issue 52)
- Den's redaction now covers every kind of token Den makes, not only embed keys. (issue 52)
- Agents can't read or edit a repo's `.stack-secrets.yml` or Den's cached browser sign-ins (`playwright/.auth/`). The OS sandbox blocks them too. `.stack-secrets.example.yml` and the rest of each repo stay readable. Services and test runs still read these files, through Den's own processes. Doctor has a "repo secrets" row: it lists each stack secrets file present by its repo folder's name and counts the cached sign-ins, and warns for each agent running without the sandbox. It never shows a value or a full path. (issue 1507)
- Doctor's 0600 files row is a note, not a warning, when every agent's last start was inside the OS sandbox. For each agent whose last start was outside it, Doctor adds a warning naming what that agent's shell can read: which of Den's credentials exist, and how many stack secrets files. It says a person turns the sandbox on with `agents.sandbox` in user.yml. (issue 1521)
- An event feed that may reach only public addresses connects to the exact address Den checked, and refuses a redirect. Feeds you wrote or allowed are unchanged. (issue 1491)
- A GitHub watch no longer counts checks that a newer run on the same head replaced. Cancelled is counted and listed apart from failed. When some checks end cancelled, Den looks at the pull request again before it reports, so a push that cancelled the old head's runs ends the watch as replaced, with no failures. (issues 1279, 1065)
- The self-update pin is built on the remote branch's tip, never on the checkout's local HEAD, so commits not pushed yet don't ride along. A checkout ahead of its remote gets the pin as a pull request, and the bell and Doctor say why. A retry after a failed push builds the pin again on the new tip. (issue 1195)
- After the self-update pin is pushed, a checkout behind it moves up to the pin, so its next pull doesn't stop on local changes. Files you had staged stay staged. When another local change is in the way, the checkout stays put, and the bell and Doctor say to pull to get the pin. (issue 1202)
- `gate run` refuses a jest, vitest or `playwright test` command that names no test files and no filter, since it would run every test. Pass `--all-tests` when a full run is meant. An agent's own bare test run is refused the same way.
- `gate box status` shows each test box's Chromium build and platform. Tests tagged `@visual-reference` go only to a box whose browser matches their references' record, and the gate says why it refused one. One deadline (`box_check_timeout_seconds`) covers the whole read of a box's browser.

### Fixed

- No page is taller than the window. Settings' hidden labels for screen readers made it 9,000 to 17,000 px taller, and Home's agents table caption up to about 200 px. The wheel couldn't scroll there, but find-in-page or a focus could, showing empty space with no Runs bar. The page's main area now holds them (issue 283).
- In the bell, a repaint while Mark all read or Clear read waited no longer takes the hold off the pressed button, so it can't be pressed again mid-request. (issue 1524)
- In the bell, a press lets go of its button once the answer is in. Before, a failed press could leave it disabled. UI kit 0.16.0. (issue 1054)
- A project's Mark read in the bell marks the same items the server does. (issue 1339)
- An update check that came due while the server was stopped runs at start, instead of one whole interval later. A check that stops partway no longer makes every later start check again. (issue 298)
- Log history and `logs_search` find the container of a service whose only log source is a `docker compose logs <service>` command. Before, they said no container was found while the live tail worked. (issue 244)
- A test box's hold file given as `~/…` is read in the box user's home, so a paused box no longer gets runs. A hold Den can't check counts as held, with the reason, and Doctor shows it. (issue 1597)
- A gate run whose process ended but wasn't reaped no longer holds its slot. (issue 1320)
- A test box whose memory can't be read says why. A Linux box without `MemAvailable` reads MemFree, Buffers and Cached instead. (issue 1381)
- A pull request watch no longer stays "running" in a busy repo after every run on its head has ended. Asking to watch a pull request whose head moved starts a new watch on the new head. (issue 1560)
- A sign-in, sign-out or web secret rewritten within one clock tick is no longer missed. (issue 1582)
- When the owner's GitHub display name isn't kept at start, the server log says why. (issue 1555)
- Doctor finds the agent token refusals written just before 0.4.89's first start moved the activity trail aside, for an hour after the move. (issue 1509)
- The Agents page reports its panes busy until start-up has opened them all.

### Migrations

- A test box saved with a hold file `~/x` is read and saved as `x` in the box user's home. Any other `~` form (`~`, `~user/…`) is now refused, with the reason: give a path in the home or an absolute path. (issue 1597)
- An agent that read a repo's `.stack-secrets.yml` or `playwright/.auth/` itself is now refused. Start stacks and run tests through Den, which still reads them. (issue 1507)

## [0.4.89] - 2026-11-24

Installs that don't set `install_mode` are now personal installs: agents run without the sandbox, and Den no longer nags about hardening. A strict mode is there as an option (`install_mode: strict`). (issue 1391)

### Added

- `den doctor` has a section on installs that share this login: how many other installs run as the same login on this computer (never their paths), whether this install is in the install registry, and any 0600 file in the state folder that agents' deny rules don't cover, named by its path, never read. A fresh install whose server hasn't started yet is fine there: it joins the registry at its first start. (issue 728)
- An agent can ask to change this machine's gate slot settings, with the held write `gate_settings_set` (or `gate settings … --reason`), which `setting_change` couldn't reach. Den checks the keys and values as Settings › Gate does, and the card shows each key's value now and the new one. On a personal install it's written at once and you're told; on a strict install it follows your choice for Limits and performance, except that turning `gate.browser_requires_container` off waits for your Allow. Every gate settings write now takes the gate's lock. (issue 1395)
- An agent can ask for any Den setting it may not change itself, with the held write `setting_change`: the card shows the key, its value now and the new one, and nothing is written until the person allows it. Settings are grouped by category (limits, look, integrations, network, agent powers). On a personal install, limits, look and integrations change at once and the person is told, with Undo on the bell row; network and agent powers ask. On a strict install every category asks unless the person chooses otherwise. Raising how many agents or sessions run at once past twice the person's own value always asks. (issue 1371)
- Restarting agents for new tools answers for each agent before anything waits: restarting now, after its turn, waiting on a background job it started (with the job's command and how long it has run), or Den can't tell. An agent waiting on a job gets "Restart now (ends the job)", and with two or more waiting there's "Restart all now", on the Agents page and in Settings › Hub. A restart no longer waits silently for a background job and then gives up. (issue 1407)

### Changed

- Personal installs: agents' asks that only narrow what agents may do, or can be undone, run and tell you instead of waiting: removing a project's MCP server, turning the agent sandbox on, removing a test box, linking a project to the Hub project Connect pairs it with, Den's own agent updating Den to a stable release at or above the running one (unless `server_agent.self_update: ask`), restarting the terminal host while no agent turn runs (a turn that starts first holds it for you), and adding or changing a persona while nothing is sandboxed. Strict installs are unchanged. (issue 1403)
- On a personal install (`install_mode`, personal unless set to strict), agents may read Den's activity trail again, to see who changed what; on a strict one it stays denied. Only the web server writes it, so they still can't edit it. At its first start, Den moves the trail written before this into a folder agents can't read. Den redacts secret-shaped text (tokens, keys, credentials) from every string in every row, and a setting changed to a text value (a command, for one) is noted by its length, never its text; the approval card still shows the person the whole value. (issue 1391)
- On a test install, the fixture person that live checks sign in as may also validate a manifest by path (`GET /api/manifest/validate?path=…`), as it already could with posted text. The route still reads only inside a project's repos, and refuses any other path without quoting it. A fixture session exists only on a test install. The live check `gate/1391.mjs` proves personal and strict installs on throwaway Dens: personal by default, an agent outside the sandbox, an agent's limit change written at once, with its bell row and Undo; the same change held on a den.yml-strict install; and the person's `config install_mode=personal` refused there. Allow and Undo stay the person's: the check proves the fixture is refused both. (issues 1391, 1403, 1371)
- The activity trail has one writer: the web server. A `den` command sends each of its audit entries to the running server, which records whom the command's credential names. While the server is down, entries wait in a queue and come in later as reports, marked unverified; `den doctor` counts the last day's. Commands an agent runs keep their audit entries now. (issue 1369)

- Gate: on strict installs, while browser runs need a container, a declared browser endpoint on this machine must be a running container's. A ws:// address on loopback, on one of the host's own addresses, or a name that resolves to one, is accepted only when `docker ps` shows a container publishing that address and port; a name that doesn't resolve, or Docker that can't be asked, is refused. A new level, `gate settings --browser-requires-container 2`, also refuses `self`. Personal installs are unchanged.

### Fixed

- `config agents.<limit>` reads every agent limit (`restart_wait_minutes`, `lock_wait_minutes` and the rest): its value in force as stdout's last line, and where it came from (user.yml, den.yml or Den's default) on stderr. Before, all but `agents.max_concurrent` stopped with the usage line. Every agent limit can now also be set with `config`, in Settings' agents limits, and by an agent's `setting_change` (Limits and performance), each checked as den.yml's agents block is. An agent's setting change card now shows an unset limit's Now as its value in force, "Now: 5 (Den's default)" or "(from den.yml)", never "not set", so you see what the change replaces. One lookup serves both. (issue 1417)
- Manifest validation no longer quotes a value that isn't in a field's list of choices. It names the value's kind and length instead (`invalid value (a string of 4 characters) — must be one of: admin, user, beta`), as a wrong type already does, so validating a file by path never echoes what it holds. (issue 1412)
- A Linux test box gets its browser slot again when the gate runs on macOS. Den read the box's /proc/meminfo with sftp into /dev/stdout, which macOS sftp can't write to, so every Linux box read "memory unknown" and was skipped. Den now copies the file into a new private folder, reads it and removes the folder. The box still runs nothing for the check. (issue 1381)
- web.log keeps the server's lifecycle, warning and error lines when the server runs with `--silent`, as `web up` (by default) and a service run it. A test install's fixture sign-in line ("fixture person signed in (live checks, a test install)") was in audit.jsonl but not in web.log. With the server's output a terminal or a pipe, these lines are also added to `logs/<cli>/web.log` in Den's state folder. No line is written twice. (issue 1344)
- Every line the web server writes to its own output (web.log under `web up` and a service) passes through secret redaction, as its other log files already did. A web.log that was readable by others is made private (0600) when the server next adds to it. (issue 1368)
- The agents' cap set on this machine wins. `agents.max_concurrent` in `config/local/user.yml` was ignored, so a person had to set it in the distribution's config too. Now user.yml's value wins over the distribution's, key by key, everywhere the cap is read: the terminal host's cap, the CLI, the Agents page's count and Doctor. Settings › Agents gets an "Agents at once" row, and `config agents.max_concurrent` sets and reads it. The agents' other limits and waits follow the same rule in user.yml. Doctor notes when the two files differ. (issue 1373)
- A pin in the old format no longer vanishes, and one bad entry in the pins file no longer drops all the others. (issue 1217)
- When Den's own agent updates the pinned Den version and a branch rule refuses the push, the change goes to a pull request instead of failing. (issue 1189)
- On a Mac, a browser test run with no `--box` goes to a free test box instead of the host. (issue 1198)
- The notification store takes its lock for every write, so a write from another process is never lost. (issue 1348)
- `page_view` says its view link is the agent's own, never a person's. (issue 1243)
- UI kit 0.14.2: a bell row opens on a click anywhere on it (issue 420), and a question asked over What's new is the only pop-up (issue 864).

### Migrations

- Installs with no install_mode become personal: agents run outside the sandbox unless `agents.sandbox` or an agent's `agents.<id>.sandbox` is set, and those stay as set. Doctor shows "Install mode: personal (default)" once, as information. Strict is an option (`install_mode: strict`). (issue 1391)

## [0.4.88] - 2026-11-23

### Added

- Groups from Den Hub. They show by themselves when your Den Hub supports groups. Set this in Settings › Hub › Groups from Hub (Auto, On or Off), or with `den config hub.groups=auto|on|off`. Off never asks Hub. The Agents page gets a "By group" view beside "By project": each Hub group with its lead marked, and this Den's agents under their group. "Message group" opens Hub's own composer in a new tab, where the person sends with their Hub sign-in. A group message to an agent whose Hub tools didn't load is acknowledged as held, with the reason. Den reads groups with the install's token and keeps them in memory for `hub.groups_cache_seconds` (default 30, from 5 to 3600; also in Settings). `den hub groups` prints the same read as the page. (issue 750)
- UI kit 0.14.0: a group header component.
- Agents: a person can turn one agent's sandbox off, or back on, from a held write the agent asks for (`agent_sandbox_set`). Turning it off always waits for the person's own Allow, and the card says when an agent asks for itself; turning it back on runs at once. The setting follows the agent: it goes when the agent is removed, and creating or importing an agent that would start outside the sandbox needs the person too. Den restarts only that agent, and Doctor lists every agent running outside the sandbox with who turned it off and why. (issue 1328)
- Doctor: an "Installs on this login" section shows how many other Den installs run as this login (a count), whether this install is in the install registry, and any private state file no agent rule covers yet (paths only). (issue 728)

### Fixed


- UI kit 0.14.1: the rail's foot (Settings, the account entry, Collapse, and the drawer's Report) stays in view when the rail's groups are taller than the window; the groups scroll above it, and an entry reached by keyboard stops above the foot, never under it. The foot entries now sit in one `.den-rail-foot` element after the spacer: a host that walks the rail's children finds them there. (issue 1341)
- Agents' git commits sign again inside the sandbox when the person's git signs with GPG. The sandbox keeps the person's GPG key out of reach, so agents now sign with their own SSH key by default when the person's git signs commits: an install-owned key, made once, readable to agent sessions and never writable by them. `agents.git.signing_key` still picks a key, which must sit outside Den's state folder or in its `agent-signing` folder (Doctor says so if not), and `agents.git.signing: off` keeps the old behaviour. Doctor checks signing inside the sandbox and shows the one-time step that makes GitHub show the agents' commits as Verified. When gpg fails inside a session, the note says why. (issue 1316)
- A message Den delivers to an agent (a Hub comment, a lead or group message, the tools note) no longer sends the person's unsent draft with it. While the person has text on the agent's input line, deliveries wait in order, and the agent's terminal shows how many are waiting. Den never submits a draft; after `agents.draft_hold_max_minutes` (default 30) the person is belled once and deliveries keep waiting. A draft typed outside Den's terminal (for example a local tmux attach) isn't seen. (issue 1311)
- On the Agents page, a tab or row the person picks while the page is still opening the panes its link asked for stays in front; the rest open behind it. Once every pane is open, picks and `?front=` work as before. (issue 1315)
- Agent sessions in the sandbox can use the Unix sockets they make themselves again (a local test server, a database, a dev server). Each session gets its own private temp folder, set as `TMPDIR`, removed when the session ends; sockets other programs own stay refused, and so does another session's folder. On Linux the folder lives under Den's state folder, out of other sessions' sight. (issues 1325, 1331)
- "Allow this computer?" opens only when someone on another computer asks to sign in: a signed-out page waits for its "Sign in from another computer" button instead of asking by itself. The dialog says where the request came from and when, its code box is empty with a plain label, and Deny has the focus. Each request is logged, without its code. (issue 1333)
- Doctor and Hub link suggestions skip a project with no repos, services or agents, the built-in `default` included: no warning and no suggestion. Rows for things not set up or not in use yet (sign-in with no address, push, the secrets, usage, runtime and session strategies) say so instead of warning. (issue 1334)
- The bell's "Mark all read" and "Clear read" are quick again: one write for all entries, the button shows busy in itself, and the rows change at once (and come back with a message if the change fails). Refreshing the bell no longer waits for the machine-wide test-run lock, which could stall every page while a test run held it. (issue 1339)
- The Tests module picker moves into place when its list finishes loading after it opened, so no rows are left out of view or under the output pane. (issue 1343)
- Agents: when the sandbox refuses `ps`, `top`, `sudo` or the Docker socket, the note says it's the sandbox, why, and what to use instead, rather than blaming Den's state. A call that succeeded gets no note, even when its output mentions "Operation not permitted". (issues 1326, 1357)
- The server never waits on its own thread for the machine-wide test-run lock or for a memory reading: it waits by timer, and a request that can't get the lock in time gets "busy, try again" (503 with Retry-After) instead of stalling every page. When the memory reading is missing or stale, new test runs hold until it's known again; the last good reading counts for the gate setting `memory_reading_keep_seconds` (default 30). Platforms with no reading say "not measured". (issue 1349)
- The bell's per-project "Mark read" shows busy in its button and marks that project's rows at once, and puts them back with a message if the change fails. (issue 1339)

## [0.4.87] - 2026-11-23

### Security

- Den 0.4.86 and older let an agent's session reset a person's projects, and create, activate or delete projects, from the CLI (GHSA-hj78-247f-gqv6), and read the edge's state folder, which holds the edge proof (GHSA-9fvg-6fx3-r3vw). Upgrade to 0.4.87; the edge gets its new proof at the next start. Doctor's Edge secrets rows name each stack whose generated secrets have not changed since, with its project, to rotate them the stack's own way.
- Agents: the deny rules cover every credential file and folder in Den's state folder, and the edge's whole state folder, for Read, Edit and Bash. When the edge's folder holds this install's own files, only its protected parts are named. (issue 728)
- Agents: installs that share an OS user list themselves in an install registry, and an agent's deny rules cover the other installs' credential files and edge folders too. (issue 728)
- Edge: Den gives the edge a new proof once, at its next start. People stay signed in. A page loaded in the few seconds before the edge reloads may ask to sign in. (issue 728)
- CLI: person-only verbs go through the running server with the person token. The server checks the caller, makes the change and writes the audit row, and an agent's session is refused. With no server listening, the CLI makes the change itself. This covers the agents, agents token and agents accounts verbs, notifications, web owner, gate end and gate box, hub link, workspace, gate settings, verify import and remove, agents folder, and workspace seed and init with a reset. (issues 989, 1182)
- Config: settings that widen what an agent may do are read from config/local/user.yml only: `agents.<id>.grants` and `mcp.actions`. `agents doctor` names each one it finds in the distribution's config, and names a user.yml agent block it skips for a misspelt or extra key. (issue 1072)
- Hardening: the request log writes every sign-in route's id as `:id`. The api_only guardrail matches a path both as spelled and where it really is. An agent's launch files are in its own deny rules. GitHub sign-in starts are counted per address under `web.pair_requests_per_minute`, and a start replaces only the same browser's pending sign-in. A held service start runs only the "up" command its dialog showed. (issue 362)
- sudo store: a safer temp directory. (issue 121)

### Added

- Agents: Den's state is read-only to an agent's session. A new agent's session runs in the OS sandbox (sandbox-exec on macOS, bwrap on Linux). Its own folder and the gate's slot queue stay writable. A refused CLI verb names the MCP tool or held write to use instead. New settings, in config/local/user.yml only: `agents.sandbox` (`on`, `off` or `required`), `agents.<id>.sandbox` and `agents.sandbox_sockets`. An agent from before this release keeps starting as before until the person Allows Turn on in the bell, or sets `agents.sandbox: on`; `agents doctor` says how many are still off. A session started before the sandbox, or with it off, keeps its old access until it is relaunched. (issue 936)
- Package: Den's package exports the test-box browser guard as the `./pw-guard` subpath, with types and no Playwright dependency: `checkBaseUrl`, `allowOf`, `allowFromEnv`, `allowedUrl`, `guardContext`, `guardBrowser`, `pinLoopbackNames`, `connectOptions`, `connectGuarded`, `warnBoxExpose`, and the run's own-ports registry (`ownPorts`, `boxOwnPort`). `connectGuarded` returns a browser that is already guarded when the connection exposes this machine's network, and closes the browser if guarding fails. (issue 1010)
- Bell: an agent or the person can withdraw a question once it is settled elsewhere, with a one-line reason: MCP `ask_withdraw`, `den ask withdraw <id> --reason "…"`, or the API. This works for a question routed to the project's lead too, and the lead is told. The row stays as a read update saying "settled: <reason>". (issues 1008, 1058)
- Bell: Hub's "shared with you" items show in Den's words, in en, es and ja, under the Shared with you switch. (issue 581)
- Agents: back from a logout, the bell names the agents that ran and the agents that stopped meanwhile. Doctor has a "survives logout" row. New setting `ui.console_check_seconds` (default 30). (issue 163)
- Agents: restarts go through one queue: a few agents at a time, working agents first, under a load ceiling. Hub tool restarts use it too. New settings `agents.resume.batch` (default 4; 0 means all at once), `agents.resume.gap_seconds` (default 30), `agents.resume.load_ceiling` (default cores × 2; 0 means none) and `agents.resume.max_wait_seconds` (default 600), on Settings › Agents and with `den config`. (issue 1129)
- Agents: an agent still on an older Den's tools shows Restart on its pane bar and in its row, and counts as stale in doctor and `GET /api/agents/stale`. (issue 1223)
- Agents: an agent whose Hub tools failed to load shows it in its row and pane, and `whoami` says a restart is needed. (issue 749)
- Server agent: it can propose the install's address as a held write (`web_url_set`), run only on the person's Allow. The card warns when the new host isn't this machine or an address Den serves. Den tells Hub whenever its address changes. (issue 869)
- Services: the services that were up come back after a restart and stay up. Den waits for the container runtime, tries a service that died up to 3 times in all, and the bell and doctor say what came back. Settings has a person-only switch, "Bring back services after a restart" (`services.restore_on_boot`, default on). (issue 1225)
- Server: while Den runs as a service, its warning and error lines also go to `<state>/logs/server.log`, with secrets redacted, rotated once at the cap. New setting `server_log.max_mb` (default 20). (issue 707)
- Coach: counts each agent's asks to a person and messages to other agents, read-only, with thresholds under `agents.coach.findings` (for example `sentence_words`, default 25). (issue 52)
- Gate: test boxes get a time window (`window: "HH:MM-HH:MM"`) and an on/off switch (`gate box enable|disable`, Settings › Test boxes). A box outside its window or turned off gets no new slot and no contact. A per-box `recheck_seconds` overrides `box_recheck_seconds`. A box on macOS gets a memory check. (issues 625, 857)
- Gate: a waiting run keeps its place across a restart for `waiter_return_minutes` (new, default 10; 0 keeps the old rule). The same run asking again takes back its place. (issue 867)
- Gate: a cpu run gets `DEN_GATE_WORKERS`, its share of the cores. New cpu runs wait while the 5-minute load is over `load_hold_per_core` × cores (new, default 3; 0 turns it off), only while another cpu run is going. (issue 1048)
- Gate: new runs wait while free memory is under `memory_free_min_percent` (new, default 10) or swap in use is over `swap_hold_gb` (new, default 8), only while another run here is going. Doctor warns when running VMs promise more than `vm_memory_share` × RAM (new, default 1). `gate status` and the Gate pop-up show memory, swap and VMs. 0 turns each off. (issue 1274)
- Gate: a run's command starts in its own process group, and whatever is left when the run is gone is stopped, TERM then KILL after `reap_grace_seconds` (new, default 10). No run starts its command while the 5-minute load is at or over `max_start_load` (new, default cores × 1.5), for up to `max_start_wait_minutes` (new, default 10). The command runs with no terminal, so a password prompt fails at once. (issue 1132)
- Gate: a run's throwaway containers (labelled `den.ephemeral=1`, `den.gate.run`, `den.gate.store`) are removed when its slot ends, on the server's tick and once at start. A container kept per checkout (`den.ephemeral=stop`, `den.gate.checkout`) is stopped when its checkout has no live run, never removed. `gate run` gives its command `DEN_GATE_STORE` and `DEN_GATE_CHECKOUT`. (issues 1263, 1289)
- Agents: Den's hook sends an agent's single plain jest, vitest, tsc, playwright or `npm test` command through `gate run`. Gate settings `route_agents: false` turns it off, and `route_commands` sets the list. (issue 1264)
- Health checks poll every 5 s while the page is in view and every 60 s while its tab is hidden: new settings `health_poll.visible_seconds` (default 5) and `health_poll.hidden_seconds` (default 60). (issue 1022)
- Hub: Connect shows which company it joins, and one review links every project, in one Hub approval. The catch-all project is never linked on its own. Settings › Hub has Switch company. (issues 646, 648, 649)
- Test installs: the fixture person can be made from a one-time setup value (`<PREFIX>_FIXTURE_SETUP_SECRET` in the server's start environment, then `web fixture-person --from-setup-secret`). (issue 1018)
- Test installs: set up a test install's test person from your own Den, under Settings › Access › Test installs on this computer, with a held write run only on the person's Allow. The test install opts in with `<PREFIX>_TEST_ANNOUNCE=1`. New setting `web.test_grant_seconds` (default 30, at most 120). (issue 816)
- Test installs: a name map for Den's own address checks, from `<PREFIX>_TEST_RESOLVE` in the server's start environment, used only while the install is a test install. (issue 1073)
- Test installs: the fixture person may show an invented name on the rail (`web.fixture_person` in the distribution config only), and may make and remove its own projects. (issues 1210, 1215)
- Themes: `shape` gains `edge` (`solid` or `dashed`, default `solid`) and `buttons` (`filled` or `outline`, default `filled`). The UI kit has a sketch theme built from them. (issues 788, 1137)
- Kit: a preview helper draws a page or component in a sandboxed frame, at a chosen width and theme. (issue 789)

### Changed

- Kit: one shared button, `.den-btn`, with a danger variant, used by the kit's dialogs. A stopped agent's detail actions are the kit's small size. (issues 673, 1085)
- Add Service is drawn by the kit's dialog, in en, es and ja. (issue 806)
- Bell: a held write's Allow row reads in the page's language. (issue 746)
- Agents: a notice that needs the person is read by its type, not its wording, and an AskUserQuestion shows as its question. (issue 828)
- Agents: a refused call tells the agent what to do, and doctor counts refusals per agent. (issue 1131)
- Gate: `gate settings --priority-max 0` changes nothing and exits 1 unless `--yes` is given, when release priority is on. The words are in the person's language. (issue 963)
- Gate: an ask's measured estimate reads only the slot log's tail. (issue 1002)
- Gate: SIGQUIT is passed on again, and a command dumping core gives its slot back as the dump starts. (issue 1055)
- Release: the release workflow publishes the tested dev tag's tree, not main's newest commit, and only after the test bed passes.
- The UI kit is 0.13.0.

### Fixed

- Sign-in: "This device is signed in" shows once after a sign-in, even when another part of the page checks the session first. (issue 1299)
- Sessions: a failed read of the sessions file never costs a session. Writes wait for one lock and answer 503 "try again" while a read fails. A damaged file is moved aside and recorded in the activity trail. New setting `web.sessions_lock_wait_ms` (default 2000). (issue 1299)
- Agents: a missed lookup of an agent's caller tries again under load, and several processes on one connection count only when all are inside the agent's session. (issue 1131)
- Safer saves: every state file is written whole, and a check keeps it so. (issue 786)
- Linux: a service's identity is its start in clock ticks and the boot id, so `den down` stops it after the clock is stepped. (issue 639)
- `web up`: a launcher that exits first is never reported as "did not become ready". (issue 804)
- Top bar: a failed load of the project menu is tried again. (issue 1051)
- Report: the phone's rail drawer has its own Report. (issue 81)

### Tests

- CI: a check refuses closing keywords in a pull request's title, body and commits (use Refs #N). `pr` and `pr-shards` may use self-hosted runners, with labels from `DEN_SELF_HOSTED_LABELS`. (issue 1226)
- The pre-push hook takes its root from the checkout it runs in. (issue 1252)
- Every pop-up is checked statically for Report. (issue 81)
- Live checks for issues 187 and 828, and gate 402 sets the person's own pins aside. Project colours are checked at 1440, 1280 and 390 and in the bell, the pseudo-locale bell check sees the kit's words, and a test keeps the test-install birth import first. (issues 187, 828, 402, 168, 1025, 814)

### Migrations

- An install that set `mcp.actions` or `agents.<id>.grants` in the distribution's config loses them at upgrade until they are moved to config/local/user.yml. `agents doctor` names each one. (issue 1072)
- Agent sandbox: nothing to do. Existing agents keep running as before until Turn on, or `agents.sandbox: on`. On Linux, install `bubblewrap` first; without it agents start outside the sandbox and doctor says so, unless `agents.sandbox: required` is set. (issue 936)
- A script that turns release priority off with `gate settings --priority-max 0` must add `--yes`. (issue 963)
- `web.fixture_person` is read from the distribution config only. (issue 1210)
- None required for the new gate, agents and server settings above: each has a default. To keep the old rules, set `waiter_return_minutes`, `load_hold_per_core`, `memory_free_min_percent`, `swap_hold_gb` and `max_start_load` to 0, and `agents.resume.batch` to 0.

## [0.4.86] - 2026-11-22

### Fixed

- Bell: Allow and Deny in "Needs you" decide again. Since 0.4.84 both showed an error and decided nothing; the Allow pop-up kept working. A new test fails on any busy action a page uses that isn't registered. (issue 746)
- Hub inbox: an install reads Hub's inbox at most `hub.inbox_reads_per_second` times a second (default 2), each agent at most once per poll, and agents' turn ends share one answer for 30 s. After a restart, a Den with many agents read it many times a second. (issue 1273)

## [0.4.85] - 2026-11-22

### Added

- Gate: a browser run with no `--box` takes the first free test machine. (issue 1033)
- Gate: a test box can serve several Playwright versions (`gate box add <name> --pw 1.61=ws://… --pw 1.63=ws://…`, `playwright_endpoints` in settings, or Settings › Test boxes). A run gets the endpoint that serves its own version. (issue 1017)
- Gate: new setting `cpu_hold_load` (default cores × 4 / 3; 0 turns it off). While the machine is loaded and a release run holds the browser slot, the gate holds new cpu grants. (issue 1009)
- Gate: the slot log records who changed a gate setting, from the CLI or the Settings page, and the page says when release priority is off. (issue 963)
- Gate: a live check may declare the release items it proves (`export const items = [715, 991];`), so a tag's bed runs it for those items.
- Agents: whoami gives Den's address for people (web.url) and full links to the agent, its project, notifications and the Allow page. A held write carries its full Allow link. (issue 1016)
- Doctor says when a background job holds the terminal host's restart, with the agent and the job's minutes.
- Release: the release job refuses a release whose files differ from the newest tested `v<version>-dev.N`, apart from the release's own version lines and the changelog (`scripts/release-tree.sh`). The two publish jobs run in the GitHub `release` environment, on main only.

### Changed

- CI: pull requests run on Node 24 only, with test shards split by measured time. (issue 998)
- Held writes: a finished request (done, denied, expired, withdrawn, lost) reads back as how it ended for a week, after a restart too, instead of 404. Only its id, asker, action, state, times and outcome are kept, with secrets redacted. (issue 1045)
- Test operator: on an operator install, the test operator may attach and close its own shell through the install's own edge, when the edge's proof holds and the edge says the client is this machine. Every other operator act stays loopback-only. (issue 1034)
- Top bar: on a tablet the search gives way before the project picker. (issue 981)
- `service install` accepts `--no-open`, as `web up` does.
- `up` with nothing to start names the project, not "the active project".
- Gate: `gate run` passes on SIGINT, SIGTERM and SIGHUP to its command. SIGQUIT keeps its default for now. (issue 1055)

### Fixed

- Bell: a repaint keeps an unchanged row, so a click on Allow lands. (issue 1024)
- Bell: the Allow row's Review shows the held write's details. (issue 746)
- Bell: a row that opens on a click shows the pointer cursor.
- Gate: a stopped run frees its slot. (issue 1023)
- Gate: a box run's loopback names resolve to one host. (issue 991)
- Kit: on touch, a menu row's mark stays at the end of its line. (issue 898)
- The update pill stays readable where the backdrop blur doesn't draw.
- The handoff check no longer reads ID-shaped parts of file paths as IDs. (issue 1021)
- Colour checks no longer read an issue number in a comment as a colour.
- The UI kit is 0.9.3 (nav inventory, shell and update-pill styles).

### Tests

- A local run sees what CI sees. (issues 1036, 1026)
- Test files are type-checked. (issue 1012)
- Steadier browser tests: theme isolation leaves out the server's timer writes (issue 748), picker-tablet sets its companies once the page has settled (issue 1044), report-everywhere closes What's new before clicking (issue 986), the crumb menu's ✓ test runs at tablet widths again (issue 981), and the identity, token-binding, project health and graph health tests wait for the whole answer.
- Live check 601 finds the loopback port from the bed's host address.

## [0.4.84] - 2026-11-22

This release includes 0.4.83, which was not published.

### Changed

- Tests: the agents page's stop-ship typing check waits for the reloaded pane's terminal, then for the typing, instead of a fixed pause. (issue 983)

- Gate: a test box can run Den's own browser suites. `gate run --box … --base-url http://127.0.0.1:*` covers the ports the run opens itself, never 80 or 443, and the browser test helper holds a box's pages to the run's base URLs. (issue 991)

## [0.4.83] - 2026-11-22

### Added

- Terminals: shells have their own Terminals page and list, apart from agents. Running ones first, then exited ones with Restart and Remove. (issue 482)
- Notifications: Settings lists the devices that get push alerts, with Send a test alert and Forget. (issue 172)
- Agents: an agent can file a report through Report, with `den report` or the MCP `report` tool. A public destination waits for the person's Allow. (issue 565)
- Buttons that wait on the server show pulsing dots in place of their label until it answers. The UI kit is 0.9.2. (issue 698)
- a test install created as one (empty state folder, launch flag, mark) gets its fixture person at creation, and on loopback its fixture session may open, use and close its own test terminals (Den's fixed stub, never a shell), and message and relaunch project agents, as the test operator (audited `test:operator`); any other install refuses it. Changed: starting a plain session or setting a runtime path refuses every agent claim, the fixture person's too.
- `create --hub <url>` writes hub.url into the new distribution's org config.
- Agents can open a read-only view of their own Den's pages (MCP `page_view`), on this machine for a few minutes. Every write is refused, and views are logged with the agent's name. Settings › Access turns it off.
- An app's server-sent events feed can be delivered to one project agent. Den types a pointer when the agent is idle, the agent reads the events with the new app_feed_read tool, the state is in Settings and the limits are Settings (issue 459).
- Den can read from an agent's screen whether Codex, Gemini, Grok or Claude (with hooks off) is working, waiting for you, or idle, using rule sets ported from herdr (Apache-2.0), shipped with Den and listed in THIRD_PARTY_NOTICES.
- Gate: `gate run` gives its command `DEN_GATE_SLOT`, `DEN_GATE_SLOT_KIND` and `DEN_GATE_SLOT_BOX`; a nested `gate run` of the same kind and place runs inside the held slot instead of waiting behind it (issue 928).

### Changed

- The Hub delivery loop is built into every agent's instructions in projects connected to Hub. It is on by default, can be turned off in Settings › Hub or per project, and a project can add its own text.
- Gate slots: a release-priority browser run runs alone by default; `cpu_slots_beside_release_browser` (default 0) sets how many cpu runs may run beside it. Other browser runs keep `cpu_slots_beside_browser` (issue 751).
- Agents: restarting an agent whose rotation is due (for example when a connected tool server's tools change) relaunches it from its handoff in a new conversation instead of leaving it stopped; the rotation sweep also brings back a due agent a restart left stopped (issue 923).
- Agents: an agent whose session ends without Den asking (a signal from outside, a crash) is recorded in the audit trail, shown in the bell, and brought back once (from its handoff when its rotation is ready); exit 0 is left down. New setting `agents.unasked_exit_window_minutes` (default 10; 0: record and tell only) (issue 926).
- Session rotation waits for an agent's running sub-agents, workflows and gate runs (up to agents.rotation_wait_minutes, default 4 h); a forced rotation's handoff must list each one, and the new conversation starts them again.
- Agents: when Den reconnects an agent's Hub tools while a dialog waits for its person, its note waits too, and the bell says so.
- An owner's Hub approval clears the bell's questions that name it as soon as it arrives, and other agents in the project whose question named it are told.
- Allow dialog: every held write's Review lines are shown in the page's language (es, ja), not only project_mode's. (issue 205)
- Stacks: Den acts only on the Compose projects it started. Up, down and restart (and Start, Stop and Restart on the page and in ⌘K) are refused when a stack's project has containers Den didn't start for it, naming them; doctor warns when two stacks share a project name or a project runs others' containers. (issue 39)
- Validate checks every file it opens where it really is and reads that same file; doctor flags a repo root that is far too broad.
- Held writes waiting for your Allow lead Needs you. (issue 746)
- Held writes: how long a request waits for the person is a setting, `held_writes.wait_minutes` (default 24 hours), and waiting requests survive a restart; one a restart can't bring back answers lost. (issue 742)
- Hub deliveries: Den logs each one's outcome (no content) in hub/deliveries.jsonl, and doctor shows the last 24 hours.
- Test installs: the fixture person's say and relaunch reach only the bed's own agents, which Den marks when it starts them on the test-person path; it reads only screenshots it filed and can't take off a person's pins. (issues 943, 946, 956)
- Updates: when a project's agent asks to update Den, the update waits for a person's Allow (a held write). Only the Den agent (id `server`, with the token's server scope) can update with no person, when that setting is on. A project agent can't be created with the id `server`; a persona named `server` needs `--id`. (PR 877)
- Project drop-down: no "CLI default" tag beside the picked project. Picking a project still makes it the CLI default, and the Projects page still shows the tag. (issue 897)

### Fixed

- Pins save again from live checks on a test install: the fixture person may write the rail's own prefs, nothing else that is a person's.
- Agents at phone width: the "server isn't responding" banner no longer pushes the To line under the open runs dock.
- Den's note after it restarts an agent for Hub's tools now waits and rings the bell when the agent shows a list or a question, instead of waiting silently.
- Bell: a "waits for you" question goes as soon as it is answered.
- Report: the repository pill follows the destination's real visibility; a private one gets no public warning.


## [0.4.82] - 2026-11-22

### Added
- CLI: on a test bed (`create --test-bed`), `--test-person` lets a test driver's command line act as the person, on the record (audit `via: test-person`); refused on any other install; `doctor` shows whether an install is a test bed (issue 636).

- Agents: `issue_write` lets an agent create an issue, comment, label or set a milestone in one of its own project's GitHub repos, at once and audited. It never closes, reopens, deletes, transfers or locks. Which persona roles may use it is the person-only setting `agents.issue_writes`; `agents.issue_writes_per_hour` (default 60) limits the whole install. Each issue and comment says which agent and install wrote it.
- Agents: one shared GitHub watcher per install. `github_watch` (a pull request's checks or a run in the agent's project), `github_watch_list` and `github_watch_cancel`. Den tells the agent once when it finishes, with each failed check. It backs off while nothing changes and stops polling near the GitHub API budget. New settings: `github.watch_interval_seconds` (60), `github.watch_max_interval_seconds` (300), `github.api_budget_floor` (500), `github.watches_max` (50). Doctor and `github status` show the budget.
- Gate slots: `local_browser_slots` (default 1): browser runs that may hold this machine at once. Browser runs on a test box don't use one. (issue 751)

### Changed

- Gate slots: cpu and browser runs wait in separate lines. A cpu run no longer waits behind every queued browser run, and a browser run never waits behind a cpu run. (issue 751)
- Gate slots: up to `cpu_slots_beside_browser` cpu runs (new setting, default 2) run beside the browser runs on this machine. 0 keeps the old rule: a browser run runs alone. A browser run on a test box doesn't count. (issue 751)
- Gate slots: a release-priority run passes every plain waiting run of its kind, however long it has waited. `priority_pass_limit_minutes` now defaults to 0 and applies only between release-priority runs. (issue 751)

- Agents: when an agent exits right after it starts, the page shows the lines it printed, not just its exit code (issue 89).
- Tests: browser tests no longer assume the browser runs on the same machine (issue 191).

### Migrations

- None required. To keep the old gate rules, set `cpu_slots_beside_browser` to 0 and `priority_pass_limit_minutes` to 60.

## [0.4.81] - 2026-11-21

### Changed

- Sign-in: a new device asks to sign in, and a person already signed in approves it by typing the code the new device shows (Settings › Access, or the pop-up). Sign-in links open the request rather than signing in at once. The code stays on the new device's screen: `web login` names the device and its address, never its code. A request that is refused for being too many no longer uses up the link. (issue 819)
- Sign-in page: a browser that isn't signed in gets a page listing this install's ways in (GitHub sign-in, asking from this device, a link from a terminal on the host), each marked set up or not. From another machine with none that works, it says so and how to fix it. API callers get the same 401 as before. (issue 868)

### Fixed

- Address: the one-time address Den takes from its edge prefers a route the distribution names over the route Den makes from the brand, so an install no longer takes a name only its own host can open. An address taken that way is corrected once at start, with an audit row; a confirmed address, or one a person set, is never changed. Doctor's unconfirmed-address row lists the other edge addresses.
- `web url` no longer says to restart the web server: the address is in use as soon as it is saved.

## [0.4.80] - 2026-11-21

### Added

- Gate slots: CI runners ask for release priority over HTTP, as `gate run --priority release` does. (issue 739)
- Gate slots held over MCP: the agent is told when its slot is granted, a slot never claimed passes to the next run, and a held slot has a lease. (issue 714)
- Test boxes: a browser slot per test box. An agent asks to add or remove a box with the held writes `gate_box_set` and `gate_box_remove`. Nothing changes until a person Allows it in the browser, and the card shows every field. (issue 625)
- `gate yield <my-id> --to <their-id>` and the MCP tool `gate_slot_yield`: the owner of a waiting entry lets one waiting entry behind it go just ahead. Never a holder; the slot log records it. (issue 795)
- Priority classes per project, with optional windows. New settings `class_order`, `class_map` and `class_windows`. A higher class goes first among waiting runs; nothing is pre-empted. With no classes set, the queue works as before. (issue 803)

### Changed

- Gate: on macOS a browser slot needs a container browser (a `ws://` or `wss://` address, or `self`). A browser started on a shared Mac can take its window server down and sign every session out.

### Checks

- The bed's touched run of v0.4.80-dev.2 (715 and 726): 715 passes 5 of 5. Its two reds are the same as on 0.4.79 and nothing in this release touches them: 653's terminal attach over https gets a 403 (being proven as the test person's scope), and 726 skips because a throwaway Den has no person session (issue 814). Released on "no new red against the last release".

## [0.4.79] - 2026-11-21

### Changed

- Sign-in: Den prints a sign-in link or code only in a terminal. Where there is none (a script, a service log), `den web up` prints the address and says to run `den web login` in a terminal.
- The UI kit (`@monster-orange/den-ui`) is published as 0.9.1. It carries 0.4.78's pop-up font fix to apps that use the kit from npm.

## [0.4.78] - 2026-11-21

### Fixed

- Agents: a Den command an agent runs in its shell reaches the install it runs under. On an install with its own state folder (`<PREFIX>_HOME`), the agent's shell read the default folder, and Den refused its token as not live. That refused `ask_human`, a self-restart and every other `mcp --call` from the shell. The agent's session env now carries the install's root and state folder, the same paths its MCP config gets. Paths only. The live installs checked on the build machine use their default state folder, so their agents were not affected. (issue 629)
- Pages settle when Den refuses some of their reads. The shell reads every refused answer in full, so no request is left open. Its 3-second checks never stack up, and a refused waiting list stops being checked for the page. (PR 827)
- Pop-ups no longer draw in a serif font. What's new (the release notes), Local Dev's "turn off auto-start" question and the Releases page's deploy dialogs are now the kit's dialog, with its own font, Close, Esc, Report and focus handling. The cause: on pages whose font is set on the main area rather than on the page itself (Agents, Settings and others), a pop-up added to the page took the browser's default serif. The kit now also gives the page itself and every dialog its sans font, with its own font list after the theme's, so a theme without one never falls back to serif. The "turn off auto-start" question is now in Spanish and Japanese too. (issue 793)
- Agents: an agent's permission mark in the bell clears as soon as the tool it asked about runs, even when the run comes within a second of the dialog. (issue 609)
- Hub comments reach an agent that has a background job running. An agent that started a background shell (a log watcher, a test run) and then ended its turn now gets its Hub comments at once. Before, Den held them for as long as the shell ran, sometimes for hours, saying "the agent is busy with a turn". Restarts still wait for such a job, and a person's Restart still asks first. The page, the CLI and the restart's error now say "a background job it started is still running (N min)". (issue 732)
- Changing a Den's Hub (a new address, or another company) is clean. The comment delivery state and each project's Hub link are archived under `hub/previous/`. The old cursor and held comments never reach the new Hub, the old Hub's bell items go, and the bell says how many projects need a pick again. The old Hub token is revoked on every path: Settings, `POST /api/settings`, `hub_connect`, Connect to another Hub, Connect again for another company, and a `hub.url` edited in the config file (seen at start). A token the old Hub couldn't hear is listed in doctor (`hub:unrevoked`), and Den retries the revoke at each start. Doctor has a new `hub:previous` row. (issue 726)
- Doctor's terminal host row no longer tells you to run a command that stops every agent. Right after an update it says Den restarts the host when agents are idle, since when, and for at most how long. If Den's restart failed, or none ran, the fix is a held write, "Restart the terminal host when agents are idle": after one Allow it waits for agents mid-turn, restarts the host and resumes them. (issue 731)

### Added

- Test installs and a test person for live checks. On a test install (the mark in the distribution config, the launch flag, its own state folder, and no other person signed in), a person sets up a test person once in Settings › Access. Live checks then sign in as that test person with `web fixture-login`. The test person reaches only the pages and the few writes live checks need. It never counts as a person at a person-only check, never opens an agent's terminal, and is refused anywhere else. (issue 810)
- Gate slots: `gate run --priority release --reason "<why>"` lets a release run that a person waits on go ahead of the other waiting runs of its kind. The MCP tool `gate_slot_request` takes `priority` and `reason` too. It never stops a running slot. One such run per kind has priority at a time, and it never passes a run that has waited `priority_pass_limit_minutes` (60). Each jump is in the slot log with who, why and the runs it passed; `gate status` and the Agents page show it. New settings: `priority_max` (1), `priority_pass_limit_minutes` (60), `priority_agents` (on). (issue 715)

### Checks

- The 0.4.78 candidate ran on the live-check bed as the test person: the full bed on v0.4.78-dev.5 (its verdict kept unchanged, plus a rescored copy giving the proof for each clause the test person may not reach), then 101, 142, 327, 629 and 732 again on v0.4.78-dev.6. Den's self-restart came back on a new process in about 2 s.
- Clauses that need a person are covered in CI instead, suite by suite. What CI does not cover, plainly:
  - a real browser attaching an agent's terminal through the real https edge (653): CI checks the sign-in on a modelled edge upgrade, and the terminal itself on localhost;
  - a restart of the real terminal host while an agent's hook is calling (609): CI checks the hook's waits and retries against a slow Den;
  - a Den moving between two real Hubs and two real companies (726): CI checks each step on one server against fake Hubs.
- 732 (a Hub comment waits while the agent is mid-turn, and is typed once the turn ends): the turn-ended and restart clauses passed on the bed. The mid-turn clause is covered in CI (tests/unit/agents/job-not-busy.test.ts). On the bed, the stub agent closed its own turn, which Den read correctly.
- Live checks for 726 (a throwaway second Den changes Hub by address, back, and by company), 732 (a background shell under the agent, from the stub's `/bg`), 731 and 715.

### Migrations

- None.

## [0.4.77] - 2026-11-20

Fixes for issues reported by the person running Den, plus the 0.4.78 items that were ready.

### Fixed

- Hub comments reach an agent that asked its person a question. The person's comment is often the answer, and it now clears the question in the bell. Hub shows why a comment is waiting on a Den install. (issue 701)
- Hub comments: one agent that hangs no longer holds other agents' comments. The bell says why a comment is waiting, for every reason, after `hub.delivery_held_bell_minutes` (default 5). A typed comment with no answer after `hub.delivery_answer_minutes` (default 30) is marked "delivered, no answer yet", and the agent's next comments go on. `doctor` lists held comments per agent, with their age and reason. (issue 701)
- Hub comments: Den says when they aren't arriving. `doctor` has a "hub comments" row (the Hub it reads, stream open, last good read, last comment). After `hub.delivery_alert_minutes` (default 15; 0 turns it off) with no good read, the bell says "Hub comments aren't arriving" with the reason. A quiet Hub never raises it. (issue 702)
- Hub comments: a stream with no bytes for `hub.delivery_stream_silence_seconds` (default 75) is reopened, and the list is read once. Hub's own end of a long stream reopens at once, and a list failure is no longer silent. (issue 703)
- Agents: Resume never fails on a conversation that was never written. It starts the agent fresh under the same id, with its last handoff as the first prompt, and never returns a 502. A relaunch keeps the agent's folder. (issue 658)
- Agents: Claude Code 2.1.329's folder-trust question is recognised. Den never answers it with Enter alone, which picked "No, exit". While an agent waits on it, its row, pane and bell say "Waiting: trust this folder?". After a No, they say "Didn't start: this folder isn't trusted. Resume and choose Yes." New setting: `agents.trust_check_seconds` (default 5). (issue 659)
- Agents: Den types into a Claude Code agent only when it is at its input prompt, and into any agent only when no dialog shows on its screen. Text that waits shows why on the agent's row, and the bell says how long after `hub.delivery_held_note_seconds` (default 60). (issue 664)
- Address: Den never sets its address to a name that only opens on its own machine (`localhost`, `*.localhost`, 127.x, ::1). An install that had one takes its edge alias, for you to confirm. Doctor fails such an address and gives the fix. Opening Den on its alias while the address is wrong no longer locks you out: sign in as the owner, then click "Make <alias> Den's address". Every address change is in the activity trail. With no address set yet, `web claim-link` gives a link for the browser on this machine. (issue 666)
- Account entry: a person with no display name sees "@login" alone, in the rail and the account menu. (issue 656)
- Agents: Den no longer writes `Write(path)` deny rules, so Claude Code stops warning that the rule never matches. `Edit(path)` still denies edits under the person's config folder. (issue 660)
- Report: a repository whose visibility Den can't tell reads "Visibility not known", never "Public repository". (issue 415)
- Connect never links the default project to a Hub project on its own. (issue 649)
- Pop-ups use Den's font, never the browser's serif. Switch and Unlink sit in one row in Settings › Project setup. (issue 651)
- Sign-in: on the Den machine, a sign-in page opened on a loopback address goes to Den's https address once it is proven, even when that address is itself a loopback name kept from before. Other devices are never sent there. (issue 601)

### Added

- Times: dates and times on the Edge card, gate chip, bell, Verify page and Settings show in the time zone you chose, in the page's language. (issue 668)
- Pins belong to the project you pinned them in. The rail shows the picked project's pins, or all of them under All projects. (issue 402)
- Agents: Den finds the agent CLI your terminal runs, with your interactive shell's PATH first. Other copies are listed under "Also found:". Den never runs a copy it didn't choose, or one macOS has quarantined. For a quarantined copy it offers Copy path, Open a terminal there, and Open Settings › Runtimes. New setting: `agents.shell_path_timeout_seconds` (default 10). (issues 456, 479)
- Agents: a held write, `hub_link`, links a project to an existing Hub project after your Allow. (issue 647)
- Reports: when you tick the box, a filed report's screenshot reaches whoever fixes it. It is kept locally (`reports.screenshot_keep_days`, default 30) and sent to Hub when Hub is connected. The issue names the tool that reads it, never a URL. (issue 403)
- Den's new mark, with one head snippet in the kit for the tab icons. (issue 644)

### UI kit (den-ui)

- One dialog frame: `dialogHtml({ kind: "confirm" | "panel" })` works with no script, and `mountDialog()` adds focus, Esc and Report. Den's confirms and large dialogs use it. (issues 669, 670)
- `topBarHtml({ rail: false })` and `shellHtml({ rail: false })` for pages with no rail. (issue 694)
- `reportVisibility()`; a missing visibility reads as unknown. (issue 415)
- Report: `shotShare(repo)`. Filing no longer downloads or copies the screenshot. (issue 403)
- A held button shows three pulsing dots in place of its label until the answer, and the working pop-up opens after 3 s (`configureBusy({ dotsMs })`). `pending()` for fetch buttons, `watchForms()` for plain POST forms, and `data-instant="<why>"` to opt out. Every busy button in Den gets the dots. (issue 699)
- den-ui 0.9.0 ships with this release.

### Checks

- Live checks for issues 701, 658, 659, 666 and 699. The 403 check reaches the bed from the host; the 479 check opens the Stopped fold. A check that fetches the browser's address from the host fails the shape check.
- The live check for issue 631 skips, with its reason, when the kept terminal host already ran the installed version. A live check that answers a clause twice is refused.
- The live check for issue 629 answers the dialog with a hook, and waits for it.
- Tested: the bed's checks on 0.4.77-dev.3 passed for every Den clause (bed report v0.4.77-dev.3-shadow). Two clauses (701's third, 629's second) could not read the comment's "queued" answer, because Hub's delivery list doesn't show it yet. The held comments did leave Hub's unanswered list, which shows Den answered them. The check is being changed to read that.

### Migrations

- None required. Every new setting has a default.

### Known issues

- Bell: on a busy machine, a permission dialog answered within a second can leave its bell item up for a minute, and the agent's next dialog may not show in the bell until it clears. This was already in 0.4.76; the fix is in 0.4.78. (issue 609)

## [0.4.76] - 2026-11-19

### Fixed

- Agents' terminals attach again when Den is opened on its named https address; in 0.4.75 every terminal pane there showed "Reconnecting…". A terminal attach refused for want of a sign-in is now recorded in the activity trail and the web log, even when the server runs quietly. (issue 653)
- Terminal host restart after an update: every agent that was running is resumed or reported. An agent that relaunched from its handoff resumes in its new conversation. A resume that doesn't hold (checked `sessions.host_restart_check_seconds`, default 30, after) counts as failed. The bell and the agent's row say why, and Resume brings it back. (issue 631)
- An agent's calls to Den are no longer refused as "from a process Den couldn't place" when Den's process lookup is slow, so its attention marks reach Den again. How long the lookups wait is now a Setting (Settings › Server: 5 s, then 20 s, as before). `doctor` warns about any agent whose attention marks didn't reach Den in the last day: how many, and the last reason. (issue 609)

### Checks

- Every browser test gets its browser from one helper, which uses the shared Playwright server when `DEN_PW_WS` is set and never starts a local browser then. A check fails any test that opens a browser by itself. (issue 463)
- The live check for issue 629 leaves the bed's server agent as it found it, and checks that a Hub comment for an agent showing a dialog waits for the answer and is typed once.

## [0.4.75] - 2026-11-19

A security release. Upgrading is recommended.

### Security

- Den no longer types into an agent while the agent shows a dialog for its person (a permission dialog, or its folder-trust question). This covers the note after a restart, Hub comments, the tools note, a lead's question, messages from the page or Hub, and first instructions. The note after a restart is kept until the dialog is answered, and the bell says it is waiting. A message sent while such a dialog is open is refused with a clear reason (409 `dialog_open`). Versions 0.4.72 to 0.4.74 could, after a security self-update, answer the server agent's open permission prompt themselves; see the advisory. Until you upgrade: `server_agent.self_update: ask`, or `server_agent.security_update_skips_questions: false`. (issue 629)

### Fixed

- A held write waiting on your Allow counts in the bell, as one item under Needs you. It goes when the request is allowed, denied, expired or withdrawn. New: `POST /api/approvals/<id>/withdraw` lets the asker take back its own held write before anyone decides; the activity trail records it as withdrawn. (issue 142)

### Changed

- Every dev tag runs a dry run of the release: the release's own checks, tests and pack with the versions it will carry, and nothing published. (issue 615)

### Checks

- The live checks for the rail's Terminal (issue 448) and the Report form's visibility pill (issue 415) prove their en, es and ja words and the remaining cases. A new live check proves that Den types nothing into an agent while its dialog is open (issue 629).

## [0.4.74] - 2026-11-19

### Security

- Sign-in: once Den's own https address works, the browser sign-in lives only there, and sign-in on any other name goes to it. Installs without a working https address keep signing in as before, and `den doctor` says how to set the address up. When the address is first proven, browsers signed in on this machine's own name (127.0.0.1 or localhost) are signed out and sign in once more at the address; scripts that keep a browser session should sign in there. If the address stops answering, sign-in where the browser is comes back once `web.address_check_drop_after` checks in a row fail (new, default 2; the check runs every `web.address_check_cache_seconds`, default 60, so about two minutes). A check that can't tell, a timeout, keeps the address for `web.address_unknown_keep_seconds` (new, default 300) from its last answer. Upgrading is recommended. (issue 601)
- A security release no longer waits for a busy agent before installing; the restart still waits for turns to end. New setting `server_agent.security_update_skips_busy` (default on). (issue 603)

### Fixed

- An agent whose turn was cut by a terminal host restart no longer reads as mid-turn after it resumes, so updates and restarts don't wait on it. (issue 607)

### Added

- Live check `gate/601.mjs`.

## [0.4.73] - 2026-11-19

### Fixed

- **Issue 455: no address is shown before it is checked.** `den doctor`'s Address row and the server's start line give the address that was checked, Den's own port, and say the edge address isn't checked yet until it answers as this Den. When something holds port 80 and never answers, `den web up` says "Not reachable yet" once instead of going quiet; until the edge address is proven, its "Visit:" line and the page it opens use the checked address. The Edge page's sub line follows the address card, shows "Not reachable yet" when nothing answers, and doctor names a container "Docker container" as the Edge page does.
- The rail's account entry shows two lines again, the name and then @login (issue 406). A browser signed in with GitHub before names were kept shows the owner's name; a GitHub sign-in by the owner keeps GitHub's current display name. An owner linked before names were kept gets the name once, on start, from their public GitHub profile (no token). With no name anywhere, the entry stays one line, @login.
- Den Hub's GitHub access (Settings and `den doctor`): when Hub couldn't check an org on GitHub, Den says so and gives Hub's reason with a Check again button, instead of the install prompt. The "Den Hub can't see" list keeps your own spelling and matches whatever the case. (issue 526)

### Added

- New setting: Settings › Server › "GitHub name check at start, in seconds" (`web.owner_name_timeout_seconds`, default 10, 1 to 600). It never delays the start.
- den-ui: the panel fold toggle (`./panel-fold`), the folded panel's 40px edge strip with "Show panel" and an optional count, and a labelled switch (`./switch`), in en, es and ja. Den serves them at /kit/.
- den-ui: a list's filter bar and bulk bar, a general button, a page action menu, and a settings on/off row, in en, es and ja. Den serves them at /kit/.
- New setting: `sessions.host_restart_note` (default on): agents whose turn was cut by a terminal host restart get one line asking them to check their last step and carry on.

### Changed

- The terminal host restarts on an update only when its own code or the terminal module changed; otherwise it keeps running and adopts the new version (issue 597). The first update to this version still restarts it once. The bell names agents cut mid-turn, and the audit row keeps every resumed, failed and cut agent. `den doctor`'s Host row says whether a restart is needed.
- Live check: gate 542's host-side requests go to the bed's own loopback address.
- den-ui 0.8.0: the kit pieces above are published with this release.

### Checks

- Full bed run: 85 pass, 0 fail. Gate 327's four clauses timed out under machine load (LOAD, not FAIL) and were released on an exception: they passed on the five earlier beds, nothing in this release touches the bell's permission rows they check, and a security release was waiting behind this one. Its rerun stays queued; a failure there gets a same-day patch.

## [0.4.72] - 2026-11-19

### Security

- **Sign-in on this machine too.** Every browser signs in once, on the computer Den runs on too, and stays signed in. `den web up` and `den web open` sign the browser in, including a tab that's already open. A browser that isn't signed in can look and change nothing: it shows "Sign in to make changes here." with a Sign in button. Scripts send `den web token --print` as a bearer. `GET /api/session` gives a CSRF token only to a signed-in session. Routes that run a command for their output now need a sign-in or the token: the service log routes, log search, the GitHub repo and branch lists, and My reports. Upgrading is recommended. Live check `gate/542.mjs`.

### Changed

- Self-update: a release marked as a security release (`"den": {"security": true}` in its package.json, read from npm) now updates while the server agent waits on your question or permission prompt. It still never goes past a pending Allow or restarts mid-turn, and the bell tells you the question is still open. Turn it off with `server_agent.security_update_skips_questions: false`. (issue 562)
- Self-update: once an auto update is installed, Den checks again before it restarts. If the server agent started working, or an Allow is pending, the restart waits up to `server_agent.update_restart_wait_seconds` (default 900), keeping the update marked under way. It then restarts anyway and tells you in the bell. (issue 562)

## [0.4.71] - 2026-11-19

### Fixed

- **Issue 563: after an update, Den restarts its terminal host when that host still runs the old version or holds a terminal module the update replaced.** Before this, new agents and terminals failed to start with `posix_spawnp failed`. Agents mid-turn are waited for, up to `sessions.host_restart_wait_seconds` (default 900). Running agents resume and open terminals end. The bell says so, in a sentence that fits what ran.
- `doctor` has a Host row: ✗ with `<cli> sessions host --stop` when the terminal host isn't current. It finds the terminal module in the layout the current terminal library ships (its binary under `prebuilds/`).
- Live check `gate/503.mjs` judges the terminal host's own PTY count; the machine's count is logged only. Live check `gate/563.mjs`.

## [0.4.70] - 2026-11-18

### Fixed

- The live log view handles repo and service names the way log history and search do. Live check `gate/536.mjs`.
- Stricter request method handling. Live check `gate/573.mjs`.
- Settings: a saved row shows its saved value after one click and one save (issue 424).

### Docs

- Agent instructions say how to send feedback: the Report button first, a GitHub issue as the fallback.

## [0.4.69] - 2026-11-18

### Fixed

- **Issue 503: the terminal host no longer keeps a PTY for each exited terminal.** Before, a long-running host could use up every PTY on the machine. The terminal library `@lydell/node-pty` is now 1.2.0-beta.18, pinned with integrity hashes. The stable 1.2.0 follows when it ships (issue 513).

### Added

- When the machine gives no PTY, Terminal and the start dialog say so, with the reason, and the terminal host logs it.
- `den doctor` shows the terminal host's PTYs and the machine's. It fails above `sessions.pty_warn_above` (400) or at `sessions.pty_machine_warn_percent` (90%) of the machine's limit.
- **New config key** `sessions.pty_close_seconds` (default 0, den.yml or user.yml): how long after a terminal exits its PTY closes. Settings rows for the terminal limits follow in issue 532.
- **Live check:** `gate/503.mjs` opens terminals up to `sessions.max_concurrent` (at most 20) and closes them, and checks the PTY count returns to where it started and that one past the cap is refused with its reason, plus doctor's rows, the config keys and the pinned node-pty.

## [0.4.68] - 2026-11-18

### Fixed

- **Issue 455: Den no longer gives an address that reaches another server.**
  - When port 80 (the edge's http port) is held by something else, `den up`, `den open`, the sign-in link and `den doctor` use Den's own port. They name what holds port 80 and say so once.
  - Every address is checked first with an identity challenge that only this Den can answer.
  - The port check now covers IPv6 and the wildcard addresses, as Docker publishes them.
  - `edge up` checks on every run.
  - When nothing answers at the address Den gives, `den web up`, `den web open` and the sign-in link say "Not reachable yet: nothing answers at <address>." next to it, and name the next step when Den knows the edge is down.

### Added

- **The Edge page shows a status card when port 80 is held.** It names the owner and offers two choices: "Add Den to that proxy" (a route for nginx, Caddy or Traefik, with Copy) and "Free port 80". It also has Check again, and Take over for an old Den edge.
- **Every page shows a one-time banner** with the working address.
- **`den edge route --for nginx|caddy|traefik`** prints the route. (`--for=<proxy>` works too; in 0.4.68-dev.1 and dev.2 the command refused `--for` as an unknown flag.)
- **Three new Settings** (Settings › Server, user.yml `web.`): `address_check_timeout_seconds` (default 5), `address_check_retries` (default 2), `address_check_cache_seconds` (default 60).

### Changed

- **Live checks: `scripts/gate-shape.mjs` refuses an `expect` that declares more than one parameter.** The harness calls `expect(result)` alone, so a second parameter is always undefined there.

## [0.4.67] - 2026-11-18

den-ui 0.7.6 ships with this release.

### Added

- den-ui 0.7.6 (#467): the save-state line for autosaving editors
  (`./savestate`, `./savestate.css`, `DenUI.saveState`). It saves 800 ms
  after the last change and at once on blur or when the page is hidden,
  shows "Saving…" only past 400 ms, and on failure says "Not saved.
  Retrying…" with Copy text and retries at 2, 4 and 8 s, then every
  30 s, and when the browser is back online. Only the error and its
  recovery are announced. Words in en, es and ja.

### Fixed

- Bell: a question an agent ends its turn on now always counts on the
  badge, even if its page was open when the turn ended. A finished turn
  always shows under Updates. Opening the agent clears it there (issue
  142, #468).
- Bell: just opening an agent's pane no longer counts as answering its
  question (#468).
- The rail's Terminal opens the shell used most recently. With All
  projects selected, that is across every project, not the first one
  listed; with one project, that project's (issue 448, #484).
- "Used" means a person typed in it, from any browser or machine: Den now
  remembers when each shell last had input, so a reload or another
  computer gets the same answer (#484).
- The rail's Terminal never opens a shell that has exited, even one that
  ended while the page was open. With no running shell, it starts a new
  one (#484).

## [0.4.66] - 2026-11-18

den-ui 0.7.5 ships with this release (the shared Markdown editor). It
did not publish on its own: the kit's publish rides Den's release (issue
464 decouples them).

### Fixed

- Pinned services follow the project filter (issue 402). With the view
  filtered to one project, the rail's Pinned list shows only that
  project's services; All active shows every pin again. Filtering never
  changes or deletes a pin. (#461)

### Added

- den-ui 0.7.5: a shared Markdown editor (`./markdown-editor`,
  `./markdown-editor.css`). CodeMirror 6 on the Markdown text, the live
  preview drawn in place, IME-safe Enter, loaded lazily behind a plain
  textarea; toolbar words in en, es and ja. Den's own pages don't load
  it.

## [0.4.65] - 2026-11-18

0.4.65-dev.1 was skipped: its commit failed CI and was never handed to a
gate.

The first 0.4.65 commit (115c3404) was not published: release.yml failed on
a slow test (issue 424). 0.4.65 ships from 0.4.65-dev.5, which adds only that
test's fix.

### Added

- Agents: a runtime catalog entry can carry its sign-in data (`signIn`:
  the variable its CLI signs in from, the command that makes the
  credential, how long it lasts, and how the CLI words a usage limit).
  Claude Code moves onto it with no change. A vendor added in
  `agents.runtime_catalog` (user.yml or the distribution's config) with
  `signIn` gets its own token under the always-on service, from
  `secrets.refs.agent_signin_token_<id>`, in its own agents' environment
  only. An entry with none is allowed; `doctor` says its agents cannot
  sign in after logout and will stop. Codex CLI, Gemini CLI and Grok
  Build ship with none (issue 338). (#347)
- An agent's write on something you watch asks you first, whatever its
  kind (issue 160). So does one on a repo or service you pinned. Set
  what you watch in Settings, for every project or for one. (#348)
- Secrets, deletes of data and money always ask you, by name. The
  approval says which, for example "critical: deletes". (#348)
- A project can set its own critical list: those kinds of write always
  ask there. (#348)
- Settings has rows for the approval policy, for every project and for
  one: what runs without asking, what you watch, what is critical. In
  English, Spanish and Japanese. The defaults stay permissive. (#348)
- Only you change the approval policy without an Allow. An agent asks
  with `approval_policy`, and it always waits for you. (#348)
- Agents can close a stale or superseded pull request after a Hub note
  (`pr_close`), with a comment saying why. It runs at once unless you
  watch or pinned the repo. (#348)
- A project's agents can use extra HTTP MCP servers. List them in the
  project's `agents.mcp_servers` (workspaces.yml) as `{ name, url,
  bearer }`. The bearer is optional and names a `secrets.refs` entry,
  never a value. Den adds each server to the MCP config it writes for
  that project's agents only. Like Hub's entry, a server with a bearer
  gets a headers helper, `<cli> mcp headers <name>`, which reads the
  bearer from the install's store at each connect. The helper takes the
  project from the agent's own token, so another project's agent can't
  read it. The bearer is never in the MCP file, the agent's env or a log
  (issue 335). (#350)
- Settings › Project lists a project's extra MCP servers by name and
  address, and doctor has a line for each (a bad entry, or a bearer
  whose `secrets.refs` entry isn't set, warns). An agent adds one with
  the held write `project_mcp_add`, which always waits for the person's
  own Allow (issue 335). (#350)
- A web app on this computer can read one project agent's state from its
  own server, with a server key: `GET
  /api/embed/p/<project>/agents/<id>/state` answers running or not, and
  stopped, busy, idle or waiting (with what it waits on). Only the key's
  hash is kept; a revoked key gets 401 at once. An embed key reaches
  only its agent's embed routes: anywhere else it is refused (issue
  334). (#351)
- A web app's server can relay its person's message to that agent with
  the same key: `POST /api/embed/say` holds it in the delivery loop
  Hub's inbox uses. It is typed after the agent's turn, at its next
  start when it's stopped, and held while it waits on its person; never
  mid-turn. The audit keeps its length, never its text (issue 334).
  (#351)
- Settings › Embedding › App keys: pick an agent and a listed web app,
  press Make key, and allow it in Den's dialog. The key is shown once,
  then only its hash is kept. The list shows each key's agent, web app
  and last use; Revoke asks the same way. An agent can't ask for a key.
  In English, Spanish and Japanese. docs/embedding.md says how a web
  app's backend relays its person's messages (issue 334). (#351)
- An app key's state reads are in the activity trail: the key's id, the
  route, when, and whether it was refused, as one line per key and route
  per window with the count of reads, so a polling web app doesn't flood
  it. The window is Settings › Embedding › App key reads in one activity
  line (`embed.app_key_audit_window_seconds`, 60 by default) (issue
  334). (#351)
- The bell opens on "Needs you": an agent waiting on you, a pick or a
  mention, with no Mark read (a row stays while the agent waits). Below
  it, "Earlier" holds Updates and Older, as before. den-ui draws both
  headings in English, Spanish and Japanese; Den passes only the rows
  (`bellPanelHtml({ sections })`, issue 101). (#364)
- An agent's question goes to its project's lead (a running agent of
  role lead or orchestrator) instead of to you; the lead asks you only
  what needs you. `ask_human` tells the agent so, and the bell lists it
  under Earlier. Permission prompts, and projects with no lead, still
  come to you (issue 101). (#364)
- When an agent needs you (a permission prompt, a question, or a write
  held for your Allow), an open Den tab in the background shows a
  desktop notification, in the bell's words: who, and what it waits on,
  never the details. A click opens the agent. Settings › Notifications ›
  Desktop alerts asks the browser once; quiet hours (a start and an end,
  in your time zone) hold alerts back. The bell still has everything
  (issue 172). (#366)
- A phone, or a computer with every Den tab closed, gets the same alerts
  by Web Push: open Den there and turn on Settings › Notifications ›
  Alerts on this device by push. On an iPhone, add Den to the Home
  Screen first. The push is encrypted for the device and signed with
  this install's own key, made on first use in its state folder (issue
  172). (#366)
- An agent's mode can be set in the page (issue 252). A running agent's
  ⋯ has Mode: the four modes and Follow project, with the one in effect
  checked. In Settings › Project › Agents' mode, a click anywhere on an
  agent's row opens the same choices. The working pop-up shows while it
  applies, then the result: Den restarts the agent at its next idle, on
  the same conversation, in that mode. No CLI needed. (#368)
- Each restart Den makes on its own to apply a mode is an audit row, by
  Den itself: "restarted lead in north at idle to take mode edits, from
  its own setting, by Den itself". (#368)
- Settings › Project › Hub project can create the Hub project to link
  to. The link picker's first option is "Create a Hub project named
  <this project's name>", and the name can be changed. Den asks Hub with
  its project plan path, which an owner decides in Hub. Den proposes the
  short name from the name and picks another when Hub says one is taken,
  before anyone is asked. Den keeps the ask next to the project and
  links it, by the new Hub project's hidden id, once an owner allows it.
  One Hub project per project: a linked project, or one with an ask
  waiting, isn't asked again (issue 271). (#370)
- While Hub holds the ask, an owner sees Hub's Allow in the row; anyone
  else is told an owner of the company must allow it. Den links the
  project by itself once it is allowed: when Settings reads it again, on
  the project sync's beat, and when Hub pushes the decision. A declined
  ask is said, and Create is offered again. English, Spanish, Japanese
  (issue 271). (#370)
- Den's own agent can ask the same with the held write
  `hub_project_create` (routine under the approval policy: Hub's owner
  still decides). Hub's push about a held change it asked for now has
  its own words for the agent (issue 271). (#370)
- Agents' sign-in: each vendor (a runtime with sign-in data) has a list
  of accounts for Keep agents running after logout. Each account has a
  name ("Claude Code account A", "B" and so on unless you name it), its
  own sign-in token, and an order you can change. Each token is its own
  item in your install's secrets store and is never shown again once
  set. Settings › Agents lists them per vendor, with Add {vendor}
  account, Set sign-in token (the same hidden field as before) and Move
  up / Move down, in English, Spanish and Japanese. On the command line:
  `agents accounts list | add [--name] | set-token <n> | order <n>... |
  remove <n> [--yes]`, with `--runtime <id>` (default Claude Code).
  Issue 339. (#374)
- The token you have today becomes Claude Code account A, so an install
  with one account works exactly as before. Until each agent picks its
  own account (issue 340), agents sign in with the first account in your
  order. No email appears in an item name, a log or the page, and a name
  with "@" is refused. (#374)
- Under the always-on service, each agent's start picks the vendor
  account whose token it gets: the one a sign-in source maps to the
  agent's folder (if Den has its token), else the one the source reports
  active, else the first in your order that is not capped. The token
  goes into that agent's environment only. With no source and no cap,
  the first account in your order is used, as before. (#379)
- The agent's pane shows the account it runs on ("on Claude account B"),
  by its label, never an email. `agents list --json` carries it too, and
  the agent's start, resume and restart audit lines end "; on <label>".
  (#379)
- When no account has a token, the agent starts as today, with the same
  warning, and `doctor` says why for each account ("not set", "capped",
  or the store's reason) and how to set one (`agents accounts set-token
  <id>`). With more than one account, doctor's sign-in row follows the
  account agents start on, not account one alone. (#379)
- An agent can ask to remove one of a project's extra MCP servers
  (project_mcp_remove), or to change its url or bearer reference
  (project_mcp_update; the bearer is a secrets.refs name, or no_bearer).
  Both are critical held writes: only the person's own Allow runs them.
  Agents get the change at their next start or resume. (#352) (#381)
- Settings › Project › Agents' extra MCP servers: each row has Change
  (new address, bearer reference, or No bearer) and Remove (confirm
  first). Only a person can use these; an agent's token is refused.
  (#352) (#381)
- Doctor has a line for `edge.image` (#331). Traefik v3 or later is OK.
  An older Traefik is a warning that names what's missing: the access
  log has no request ids, since OTLP tracing needs v3. A tag Den can't
  read a version from (`latest`, a bare digest) is a warning too: Den
  leaves out the flags only some versions take. Each warning says to set
  `edge.image` to `traefik:v3.7.17`, Den's default. (#388)
- After Den updates itself, the line it types to its own agent now says
  what the new Den's doctor found (each failing or warning check), or
  that no results were kept. It used to send the agent to
  release_status, but the agent's Den tools still run the code they
  started on, and before 0.4.64 that code had no `denUpdate` (#384).
  (#389)
- Den's tools say when they're out of date. An agent keeps its tools
  from when it started, and an update doesn't restart them. Once Den is
  updated on disk, each tool answer adds one line: which version the
  tools run, which version is installed, and how to load the new tools.
  An agent asks the person to restart it from Den, which keeps the
  conversation. Any other client reconnects the MCP server (#384).
  (#389)
- `edge up` says the same line, and before a recreate it names why: the
  image (a tag, a digest, or a new image behind the same tag), a command
  flag, a port, a mount or the networks. (#385) (#400)
- The Settings guard now also catches a command named inline (a vendor
  sign-in command, a backtick span, or the CLI after "then", make, use
  and the like) in en, es and ja. A bare CLI-equivalent note at the end
  of a description is still allowed. (issue 399) (#404)
- Contributing: pull requests merge without a re-run when only main
  moved under them, and each closed issue clause ships a live check in
  `gate/`. (#412)
- A pull request runs on both Nodes (22 and 24), as main does: the
  checks and the install smoke, then only the tests its change affects
  (the tests that import a changed file, the browser specs of a changed
  page, and a small smoke set), with the reason for each test in the job
  summary. A change to a shared file (the shell, the kit, the request
  guard, package.json, jest or test setup, CI) still runs every test,
  four ways in parallel. Quarantined tests (issue 397) run apart and
  never block. (#413)
- Pushes to main and releases still run every test on both Nodes. (#413)
- scripts/ci-replay.mjs replays 30 days of red CI runs and fails if the
  pull-request subset would have missed a real failure, per Node: 91
  real failures, all 91 caught. (#413)

### Changed

- Bringing in a conversation as an agent (`agent_import`) now asks you
  first. It is a held write, on with the other held writes. Listing the
  conversations still needs `mcp.actions`. (#348)
- Settings › Notifications has two new rows for push alerts: **Push
  wait** (how long Den waits for a push service, default 30 s) and
  **Push kept for** (how long a push service keeps an alert for a device
  that is off, default 1 day). Before, these could only be set from the
  command line. (#367) (#382)
- Push alerts give the push services this install's https address as the
  contact. Without an https address, `doctor` now warns that push alerts
  may not reach phones, and says how to set one. (#367) (#382)
- Terminal in the rail (and a project's Terminal here) opens the shell
  already running in that project, in front and ready to type, instead
  of starting a new one each click. It starts a shell only when none is
  running there (issue 448). (#450)
- With several shells running in a project, Terminal opens the one you
  used last in this browser (else the newest) (issue 448). (#450)
- New terminal, in a shell's bar, starts another shell in its project in
  one click (issue 448). (#450)

### Fixed

- Setting one agent's own mode (`agents permission <id> <mode>` or the
  page) while it ran never reached it: the record lost the mode its
  session was started in, so Den's mode check saw no change. Den now
  restarts it at its next idle. (#368)
- `agents permission <id>` says the agent restarts at its next idle to
  take the mode, not "from its next start". (#368)
- A "needs your permission" bell row from before a server restart no
  longer stays for good (#369). At start, and on the attention check
  after it, Den looks at each kept waiting row's agent: stopped, removed
  or exited, or no permission dialog on its screen, and the row goes;
  still showing the dialog, the row stays and is a live wait again. A
  stopped agent's question goes too; an agent that didn't come back
  after a restart keeps its row. (#371)
- A push to main right after a release no longer publishes that version
  again. npm takes 20-60 minutes to show a new version, so the release
  check used to read "not on npm" for any later commit still carrying
  it. Now only the commit that set the version releases: its parent has
  another version, and no tag v<version> names another commit. (#373)
- Edge, Environments, Tests, Release and Logs no longer show English
  values in Spanish and Japanese (issue 171). The container's state
  ("running"), the TLS strategy ("none"), a down service's reason
  ("fetch failed", "connection refused", a timeout), a GitHub deploy
  state ("failure"), a perf report's status and metric labels, and why a
  service has no log history now read in the page's language. The same
  health reasons read in the page's language on Services, Graph and the
  top bar's status drawer. Names, ports, paths and versions stay as they
  are. (#375)
- den#143: `web up` no longer calls a running server "not ready" on a
  busy machine. Each readiness check waits `web.ready_probe_seconds`
  (default 10, was a fixed 1.5 s), and `web up` waits
  `web.start_wait_seconds` for the server to start (default 120, was a
  fixed 45 s). Both are rows in Settings › Server and `config` keys.
  (#376)
- Accessibility test covers every page the rail leads to (issue 297). It
  reads the list from the running shell (new `denShell.pages()`: the nav
  registry, hidden and conditional pages too, then Settings), in light
  and dark, desktop and phone. A registry page without a clean axe run
  fails, and a page added to the registry is checked with no test
  change. (#377)
- Settings: category headings are h2 under the page's h1 (they skipped
  to h3); each Runtimes row is a list item; the Personas list is a
  labelled group (category headings sit among its rows); the overrides
  table's Actions header has visually hidden text. (#377)
- Graph: a card is a group, not a button, since it holds its own
  buttons. Enter or Space on it still opens details. (#377)
- Local Dev and Releases: the agents table and the releases table
  scroll, so each is now a labelled region the keyboard can reach.
  (#377)
- Terminal tabs: the tab strip holds only tabs. × is for the pointer;
  Delete on a tab closes it. (#377)
- An allowed project_mcp_add now runs. Before, the Allow checked the
  stored request again in a form the add check could not read, so it
  failed. (#352) (#381)
- Config and state files are now written whole (#380): a temp file
  beside the file, flushed, then renamed over it. A reader (Den's
  server, a CLI, an agent's start, a test) could get half of
  config/local/user.yml while it was written; it now sees the old file
  or the new one. One shared helper (src/shared/atomic-write.ts)
  replaces the gate store's private one, and 20 files' writers of config
  and state (user.yml, the services catalog, service secrets, stack
  env/override/routes, edge files, sign-in token state, report drafts,
  the web secret, gate slots and more) go through it. The web secret and
  gate slots are created whole and only once. (#386)
- Settings › Browser sign-in: when this browser isn't signed in, the row
  says "Not signed in" and has a Sign in button. It opens Den's own
  sign-in page (Sign in with GitHub, or a code another device approves)
  and comes back to Settings after. The page no longer tells you to run
  `web login`; that stays in the description as the command-line
  equivalent. (issue 393) (#396)
- Settings › Access, with no edge hostname, no longer says "then `edge
  up`". It has a **Start the edge** button (**Apply** when the edge
  runs) that runs what `edge up` runs on the server, with Den's working
  pop-up until it answers, then says what happened: "Edge started",
  "Edge up to date, nothing restarted", or "Edge recreated because
  <field>: <old> → <new>; it was unreachable for about N s". en, es, ja.
  (#395) (#400)
- Settings › Keep agents running after logout no longer sends you to two
  terminal commands to make the agents' sign-in token. With no sign-in
  token, or an old one, the row says the agents' CLI makes it when you
  sign in to it. It links the vendor's sign-in docs, from the runtime
  catalog's new signIn.docs. "Sign-in token" in "paste it into Sign-in
  token below" goes to that field and focuses it. In en, es and ja.
  (issue 399) (#404)
- Report: Review says who can see a report. A private or internal
  destination no longer shows "Public repository" or the "visible to
  everyone" warning (issue 415). Den's own destinations still read as
  public: Den doesn't know their visibility without asking GitHub.
  den-ui (kit) (#416)
- Report: info().repos entries may carry `visibility` ("public" |
  "private" | "internal"; missing or unknown = public) and `audience`.
  Private and internal get their own pill, the audience, and a quiet
  "Only people with access to this repository can see it." line instead
  of the public warning; both follow the select. New words
  kit.report.priv, .int, .privN, .privW in en/es/ja (issue 415). (#416)
- Gate slots: a slot lock left by a process that was killed is taken
  back at once, instead of blocking the next gate run for up to 30 s
  (issue 275). (#437)
- A message that pops up at the bottom no longer covers a terminal's
  "To" line that appears after it (issue 448). (#450)

### Tests and CI

- CI: a newer push to a pull request cancels its older run. (#365)
- CI: a self-hosted runner for this repo's own pushes and pull requests,
  never for forks. (#372)
- Tests: a flake quarantine. A quarantined test runs in its own step
  that never blocks; entries need evidence and expire. (#401)
- Tests: the kit CSP browser suite blocks pull requests again (its flake
  was fixed). (#408)
- Tests: live checks for 21 merged issues run on each dev tag's bed.
  (#417)
- Tests: the bell's whole-row open and its Updates items are tested in
  both browsers and checked live on each dev tag. (#419)
- Tests: the agent-order test waits for the new order to be saved (it
  could read the old one on a busy runner). (#423)
- CI: two day jobs on the self-hosted runners, and a repeat workflow for
  night runs. (#426)
- Tests: the bell-row test no longer reads a row's position mid-redraw.
  (#427)
- CI: the Playwright system-package install has a time limit and one
  retry, and browsers are cached, so a slow mirror can't hold a job for
  20 minutes. (#428)
- CI: the unit suite runs in six shards with a 30-minute limit, so a
  slow shard is no longer cut off. (#429)
- Tests: the bell's "⊘ asks once" test seeds the agent its question
  belongs to (since issue 369, the server withdraws a question from an
  agent with no record), and waits for Undo's save in WebKit. The bell
  test leaves quarantine. (#432)
- Tests: the MODE-5 Settings test saves each number row once, as a
  person does, and waits for the category's redraw. (#432)
- CI: the Playwright cache key names its apt part, so every branch saves
  apt's packages once and stops fetching them from the mirror. (#447)
- Tests: the rail's tests wait for its settings saves instead of a fixed
  50 ms. (#449)
- Tests: the SIGKILL gate test waits until the slot names its run before
  killing the wrapper. (#451)
- Tests: the agent-order test waits for each move's save and its own
  announcement, not a fixed time (issue 452). (#453)
- Tests: the Report form's es/ja check is one test per language and width,
  and every page in that file sets its own language, so a slow CI runner no
  longer times it out or leaves the next test in Japanese (issue 424). (#470)

## [0.4.64] - 2026-11-17

den-ui 0.7.4 ships with this release (the rail's plain counts and greyed-entry reasons). den-ui 0.7.2 and 0.7.3 were never published to npm: 0.7.4 supersedes both.

### Fixed

- den-ui: a rail entry's plain count (a badge with no `what`) reads its
  number again, "Hub Docs, 4". Since 0.7.3 it gave a screen reader no
  number (issue 307 follow-up).

- A greyed Hub link in the rail says why again, such as "Acme Co · Hub, reconnect in Settings", in its tooltip and the name a screen reader reads. Den passes the reason as data and den-ui words it in English, Spanish and Japanese (issue 326).
- A server agent's "waiting · permission" now says what it waits on and
  since when: the tool its dialog asks for, or the notice, trimmed. The
  bell row says it, and so do the update check's state, its log line and
  its "update waits" bell item. A wait no longer outlives its dialog: a
  new Claude session (a restart, a resume) and Claude Code's idle notice
  clear it. The "update waits" item now goes once the update goes on,
  even if the person had read it or it was posted before a restart
  (#327).
- A stopped or removed agent no longer stays "needs your permission" in
  the bell. Its wait and its bell row go at once, an ask_human question
  too, and within a few seconds when it was stopped from the command
  line. An agent whose session ends by itself drops its permission wait;
  an open question stays for a resume (#327).
- After Den updates itself, it no longer tells its own agent to "check
  with doctor", a tool that agent doesn't have. It says to call
  release_status, which now has Den's last update of itself (from, to,
  when, and why if it rolled back) and the new Den's doctor results from
  that update (each failing or warning check). Den keeps those results
  beside the update's state; the Den agent page reads them too (GET
  /api/server-agent/update, read only). A test checks that every tool
  named to that agent, in its charter, Den's lines and the MCP text, is one
  it has (#176).
- With `edge.access_log` on, an edge whose `edge.image` is Traefik v2 starts again. Den added OTLP tracing flags that only Traefik v3 knows, and v2 refused to start. Den now adds them only when the image tag says v3 or later; otherwise the access log runs without request ids, and `edge up` says so in one line. (#330)

- The bell's offer to keep agents running after logout is in "Needs you" and counts on the badge, not folded under Updates (issue 163).

- A link to a Settings row (the bell's /settings#agents.keep_running, or
  the address typed in) stays on that row while content above it loads
  late, such as the persona list; before, the row ended up below the
  fold. The page waits for the row if it isn't drawn yet, marks it for a
  moment and moves focus to its label. Your first scroll, key, click or
  touch lets go, and it lets go by itself after 10 s. (#163)

- A signed-out page that signs in another way (with GitHub, a link, or in
  another tab) now withdraws its own approve-with-a-code request, and waits
  up to 1.5 s for the answer, before it goes on. It no longer relies on the
  page's unload alone, so other signed-in browsers stop asking "Allow this
  computer?" for a computer that is already in (#320).
- Allow (or Deny) on a code whose page has withdrawn it does nothing and
  says so in the dialog: "That request has ended". An expired code says it
  expired. Both are in English, Spanish and Japanese. The server answers
  410 with code `ended` for a withdrawn code, for a minute (#320).
- A code whose signed-out page has closed or gone elsewhere can no longer
  be approved, in Safari too. Safari drops the request a closing page
  sends to withdraw its code, so the code stayed open and `web approve`
  answered "Approved". Now the server ends any code its page hasn't asked
  about for 15 s (`DEN_PAIR_UNSEEN_MS` changes it): Allow and `web
  approve` answer that the request has ended, and nothing is allowed. The
  page also withdraws its code with a beacon as it goes, which Safari does
  send (POST /api/signin/code/<id>/withdraw, an allowed Origin, as the
  DELETE). A background tab whose code ended this way shows a fresh code
  by itself, at once when you come back to it (#320).

## [0.4.63] - 2026-11-17

### Added

- Agents under Keep agents running after logout sign in with the CLI's
  long-lived token, not the login keychain. Make it once with
  `claude setup-token`, then `<cli> agents token set`: it reads stdin or
  a prompt that doesn't show it (never the command line), is a person's
  only, and saves the token in the install's secrets store (1Password or
  Doppler) under `secrets.refs.agent_signin_token`. A distribution's ref
  wins; without one it creates the item and writes the ref to user.yml.
  The env backend is refused. Den reads it at each agent start under the
  always-on service and passes it in that agent's environment only
  (`CLAUDE_CODE_OAUTH_TOKEN`): never argv, a log, a record or the plist,
  whose env carries only `DEN_AGENT_SIGNIN=token`. A caller's own value
  never reaches an agent. `<cli> agents token status` says whether it is
  there and when it was set. (#163)
- `doctor`'s new agent sign-in row, the Settings row and every start
  under the always-on service say when no token is configured: "agents
  will not be able to sign in after logout". With one, they say when it
  was set. The token doesn't carry its expiry, so after
  `agents.signin_token_warn_days` (user.yml, 330) they say to make a new
  one. In English, Spanish and Japanese. (#163)
- Settings › Agents › Keep agents running after logout has a Sign-in
  token field: paste the token and Save (the working pop-up). It goes to
  the install's secrets store by the same code as `agents token set`
  (POST /api/agents/signin-token, a person's only; an agent's request is
  refused). It is never shown back: no answer, log or page carries it,
  and the row then says when it was set. One line above it names the
  only terminal step, `claude setup-token`, with a copy button. In
  English, Spanish and Japanese. (#299, #163)
- Under mode always, `doctor`'s agent sign-in row and the Settings row
  warn when the store's own credential (the 1Password service-account
  token) is referenced as `keychain:`: the always-on service may not
  reach it; use `file:` or `env:`. (#163)
- A checklist for a real logout on a gate machine:
  `docs/always-on-gate.md`. Not run here. (#163)

- `<cli> agents token clear` and a Clear button beside Save in Settings
  remove the agents' sign-in token, the way set kept it: Den's own
  1Password item is deleted, or its Doppler secret, and the ref leaves
  user.yml; a ref the config names keeps its place, its field or secret
  deleted; the env backend only had it in this process. A person's only
  (an agent's request is refused); the command asks y/N unless `--yes`,
  and Clear asks in the kit's dialog. With no secrets store it answers
  the same `no_secrets_store` as set. The value is never read or
  printed. In English, Spanish and Japanese. (#163)

### Changed

- Den's top bar and rail come from the shared UI kit, den-ui 0.7.0: the
  account menu, the company and project crumbs with a filter, the Report
  screenshot keeping what you scrolled to, and a brand that never shrinks
  on a phone.
- den-ui 0.7.1 (#303): the top bar's search sits in the same place in
  every product, whatever the crumbs or chips say. Long names end in "…"
  (the last crumb is kept whole), the search reads "Search…" in every
  language the kit has, and on a touch screen every bar control takes a
  44px tap. Who is signed in is drawn by the kit from data (a name, then
  @login), the same in every product. The search never moves: its place
  depends on the window's width alone; when the bar is short, the status
  chips give way first, then the version's text, never Report, the bell
  or the appearance button. Report, the bell, the version and the
  appearance button sit at the same place in every product: the version
  has a fixed slot, its whole text in its title. A status chip that gives
  way keeps its dot and stays a button, its words in its title and name.
  A crumb's label gives way before its value. The rail's account entry
  shows the name over @login, never the role; the account menu's header
  adds the role on its own line. Den's account entry no longer says
  "Signed in · this device". Signed in with GitHub, it shows your GitHub
  name over @login (@login alone when GitHub has no name for you). A
  browser on the Den computer (not one paired with a link or a code)
  shows the owner's GitHub name and @login, read from what `web up`
  keeps with the owner's login (the same `gh api user` call; none per
  page). With no GitHub identity known it
  shows "Local".
- After Den updates itself, it commits and pushes the distribution's new
  pin (package.json and package-lock.json) itself, on the lead install,
  once the new version is verified. It no longer waits on the server
  agent, so a resumed, busy or stopped agent can't drop it. Only the two
  pin files go in. The commit is signed with `agents.git.signing_key`
  when set, and unsigned otherwise; never the person's GPG key, never a
  prompt. A failed push keeps the commit, is tried again at the next
  update check, and the bell says it once. A follower never commits.
  New setting `server_agent.pin_commit`: `push` (default), `pr` (the pin
  on its own branch and a pull request through `gh`) or `off`. The commit
  follows the approval policy as the routine held write `den_pin_commit`:
  it runs at once by default, and waits for the person's Allow when the
  policy says ask (#176).
- Keep agents running after logout is on by default for a new install:
  `<cli> service install` with no job yet and the Setting unset installs
  mode always (one sudo). An explicit off is kept. An existing install
  with the Setting unset keeps its mode, since switching needs sudo; its
  web server offers it once in the bell ("Keep agents running after
  logout: Apply", opening the Setting), Settings shows the offer, and
  `doctor` names it. (#163)
- `doctor`'s service line under mode always is no longer a warning: the
  agent sign-in row says whether agents can sign in. Help, `--plan`,
  install and the agent page's tip say agents sign in there with the
  token, instead of "keychain under the daemon not yet shown". (#163)

- Tests never run this machine's claude, op, doppler, security,
  launchctl, sudo, mkcert or gh. Jest's global setup puts stubs for them
  on PATH behind the tests' own fakes; every spawn keeps them, even one
  that sets its own PATH, and Den's sudo by absolute path is the stub
  too. A stub logs its name and arguments (never input) and exits 99;
  the test file that made the call fails, and so does the run. (#163)

### Fixed

- A person's first action on a page (Start fresh, Resume, Save and the like) sends its request at once. The working pop-up's code now loads while the page is idle, not after the click, so a slow machine no longer holds the request back (issue 274).

- `agents token status` says what is true for the mode in effect. Not
  under Keep agents running after logout, no token reads "no sign-in
  token set; needed only under Keep agents running after logout" (exit
  0); the warning that agents will not be able to sign in after logout
  shows only under the always-on service. (#163)
- Saving the sign-in token on an install with no secrets store
  (`secrets.provider: none`) is no longer a server error: the answer is
  409 with code `no_secrets_store` and plain words, and before any paste
  the Settings field says there is no secrets store, with Save off. In
  English, Spanish and Japanese. (#163)

- The sign-in token's status follows what is stored, not the config
  ref: Settings, its API, `agents token status` and `doctor` ask
  1Password or Doppler whether the item or field holds a value (never
  shown); a ref with nothing behind it reads "no sign-in token set". The
  page asks the store at most once per
  `agents.signin_token_check_seconds` (user.yml, 300), and again at once
  after a Save or a Remove. (#163)
- The env secrets backend: Den's record of the set is the one truth for
  the page and every CLI process, shown as "process-local: kept only
  until Den restarts". `agents token clear` says what it
  removed (the record, and the value when it was in that process). (#163)
- With the env secrets backend, `agents token set` refuses (the value
  would live only in that CLI process): set it in Settings, or use
  1password or doppler. Den drops its record of an env token when it
  starts, since the value ended with the last run. (#163)
- On an install not under Keep agents running after logout, the Settings
  row says what the CLI says: no token is needed only under that
  setting, and with no secrets store, set `secrets.provider` first.
  Nothing about signing in after logout. In English, Spanish and
  Japanese. (#163)

### Migrations

- None required. To keep agents signing in after logout under mode
  always, run `claude setup-token` once and `<cli> agents token set`.
  A distribution that keeps the token in its own vault sets
  `secrets.refs.agent_signin_token` in its config. Real logout not shown
  in tests: the gate checklist covers it.

## [0.4.62] - 2026-11-16

### Added

- Den notices an agent stuck compacting. It counts each running agent's
  automatic compactions from Claude Code's own records (the transcript's
  `compact_boundary` lines). More than 3 in 10 minutes rings the bell
  once per episode and logs a line naming the agent. Its row and pane bar
  say "Compacting repeatedly", with the likely cause, Stop and Clear.
- At every start, Den measures the instruction files Claude Code loads
  for the agent's folder (`CLAUDE.md`, `CLAUDE.local.md`,
  `.claude/CLAUDE.md`, `AGENTS.md` up the folders, and the user's own),
  by size only. Over 15% of the model's context, the start, the agent's
  row and `<cli> doctor` warn, naming the largest file and its size.
- Optional: hold new deliveries to an agent after its compaction bell,
  until a person clears it on the Agents page (off by default).
- Settings › Agents (and `<cli> config`): `agent_context.compaction_loop_count`
  (3), `compaction_loop_minutes` (10), `pause_after_loop` (off),
  `instruction_share_percent` (15) and `context_tokens` (200000, when Den
  doesn't know the model's). In English, Spanish and Japanese.
- A repo that runs nothing (config, docs, rulesets, shared CI) can join a
  project: `repo add <folder> --no-run`, or `no_run: true` on the MCP
  `repo_add` and `manifest_draft`. When Den can't tell how a repo starts,
  its question now offers "it runs nothing". Such a repo has an empty
  service list (a manifest may say `services: {}` or `services: []`).
  Agents and worktrees work in it; `up`, `down`, `restart`, `logs`,
  `status` and the health row have nothing to start or check for it, and
  no error. The services and project pages show it with nothing to start. A repo added before with `--run "true"`
  keeps its fake service until you change its side-car.
- A shared repo, such as one holding shared components, can be in more
  than one project, with an agent from each working in it; removing it
  from one project leaves the others as they were.

### Fixed

- `up -w <project>` in a project that is not active, such as one just made
  with `workspace create`, no longer stops with "is not active". It makes
  the project active and says so in one line. A dry run says it would.
  `up` with nothing named (no repo, no `-a`) still stops, says what to
  name, and leaves the project as it was.
- `status <repo>` shows that repo only. For a repo that runs nothing, it
  prints the same one line in every project it is in, not the project's
  whole table.
- When the largest instruction file is the user's own `CLAUDE.md`, the
  warning, the agent's row and `doctor` name it `~/.claude/CLAUDE.md` (or
  the config folder with home shown as `~`), never `../../../.claude/CLAUDE.md`.
  It is counted once when home is reached by a link.

## [0.4.61] - 2026-11-16

### Added

- A `pre-push` hook runs the org-name checks on what is being pushed: the
  new commits' messages and the pushed commit's files. A name is caught
  before it reaches the remote, where a pushed commit stays reachable by
  its id. The patterns can also live in a per-user file,
  `~/.config/den-dev/org-names.txt`, which git hooks find without any
  shell variable.

- One queue per machine for heavy test runs. Wrap a gate in
  `<cli> gate run --kind browser --estimate 6m -- <command>`: it waits for
  its turn, runs the command, and gives the turn back when the command
  ends, passes, fails or is killed. A browser run has the machine alone;
  unit runs share it, 2 at a time by default. Every repo and install on
  the machine shares the same queue.
- A run that waits says who holds the machine and until about when. No
  run is ever stopped by another one.
- A turn whose process has ended is freed at once. A run past its
  estimate is flagged, and never stopped.
- `<cli> gate status` and the Agents page show who holds the machine and
  who waits; an agent's row says when it holds or waits. A person can end
  a turn early from the Agents page or with `<cli> gate end`; an agent
  can't.
- Agents read the queue with the `gate_slot_status` tool, and hold a turn
  across several commands with `gate_slot_request` and
  `gate_slot_release`.
- Every ask, wait, grant, release and early end is written to the
  machine's slot log, so waiting time can be counted.
- Settings › Server: how many unit runs share the machine, and how long
  past its estimate a run is flagged.
### Changed

- Den draws its whole top bar and the rail's foot from the UI kit, den-ui
  0.7.0: the scope crumbs, the search field with ⌘K, the bell and its
  panel, ◐ ▾ and its menu, the update-waiting pill, Settings and the
  account entry. Den fills only the kit's slots, and looks the same. A
  crumb's menu of more than 6 orgs or projects opens on a filter field.
  Screen readers now hear that filter beside the menu, not inside it. The
  key caps (⌘K, ⌘⇧F), the theme's mark and its layout, and the phone tap
  sizes come from the kit too.
- Den's frame now comes from its UI kit, den-ui 0.6.0: the top bar, the
  left rail with its pins, collapse and ☰ drawer, the version chip, What's
  new and the Report form. Nothing looks or works differently. Another
  product can draw the same frame with its own pages and words.
- A new check, `npm run gate:den-ui`, fails when Den keeps its own copy of
  a UI kit part. It runs in CI.
- The UI kit is now 0.6.1. Its working pop-up can offer a link to the next
  step in place of Try again, and show progress lines while it works.
  Its styles come from a stylesheet file, so a page with a strict
  Content Security Policy can use it. The kit also ships types.
- The UI kit is now 0.6.2. Its ask-and-tell dialogs take their styles from
  a stylesheet file, for strict Content Security Policy pages. A report
  filed through the kit carries its masked screenshot. A failed action can
  name its next step without a link. A product can show its own mark in
  the top bar.
- The UI kit is now 0.6.3. Den's top bar stays at the top of the window
  on a page that scrolls. In the Report form, ⌘↵ (Ctrl+Enter) moves to
  the next step, as in every other pop-up; it never sends the report. A
  row can have its own Report button that opens the form filled in.
- The UI kit is now 0.6.4. The top bar no longer changes shade when the
  update pill shows.
- The UI kit is now 0.6.6. A date or time in a part of a page that is
  still in English reads in English too, not in the page's language.
- The UI kit is now 0.6.5. In Safari, focus goes back to the button that
  opened Report, an ask-or-tell pop-up or What's new when it closes.
- The light theme's remote colour is a shade darker. An agent's initial
  on its tinted disc now meets the 4.5:1 contrast bar.

### Fixed

- Hub has its own section in Settings. Settings › Hub holds Hub's
  address, the connection (with the company it's linked to), what agents
  get, linking projects, GitHub access and Hub's notification switches.
  You can set, change or clear Hub's address there: it's checked as you
  type, and Save keeps it and restarts Den. A broken address can now be
  fixed there too, without editing a file. Changing the address while
  connected disconnects from the old Hub first, and Den never sends a
  token to a Hub that didn't issue it.
- Den's own agent can set, change or clear Hub's address with a new held
  write, hub_connect. It runs on your Allow, through the same check and
  steps as Settings › Hub. A linked project now says that the link is by
  Hub's hidden ID, so renaming the project in Hub doesn't break it.
- `agents.claude_ai_connectors: true` now works: agents load the
  account's claude.ai connectors. Before, a flag Den always passed kept
  them out. Any other MCP server of the person's or the project's still
  stays out.
- Den's own update no longer waits silently. When it waits, the log and
  the audit say why, once each time the reason changes. When the Den
  agent is waiting on your Allow or your answer, the bell says Den's
  update waits on it, and after `server_agent.update_wait_checks` checks
  in a row (default 2) it counts as needing you. Den never updates past
  a pending Allow. After a self-update, a new pin left uncommitted in the
  distribution's folder is reported too.
- Den's log now says where held Hub comments go: when an agent's
  comments wait (busy, or waiting on its person), when a restart brings
  held ones back, when they're typed in and how long the oldest waited,
  and when Hub's Try again repeats one already held.
- Agents connected to Hub are now told that approval happens in Hub:
  publish the doc or mock there, ask for review, and wait for the
  decision Hub sends back. They no longer ask you to approve it in chat.
- The bell's count shows only what needs you. An agent sitting idle
  after its turn no longer counts. A permission prompt, a question the
  agent asked you (with ask_human, or by ending its turn on one), and
  Den's own "Allow the update" do count. Only the newest update ask is
  kept, and it goes once Den runs that version. Opening an agent now
  takes its updates out of the list, so the Updates count drops.
- A new Checks page at `/verify` answers "Can we ship?" (issue 209). It
  shows one answer for each environment, worst first. "Nothing ran" is
  never shown as ready. A failing environment has a See why button: it
  lists the first failures, the checks still waiting and what passed, and
  each failure's Open report shows that check's output. Each run is now
  kept, with who started it and who allowed it. New routes:
  `/api/verify/overview`, `/api/verify/runs/:id` and
  `/api/verify/runs/:id/report`.

### Changed

- `/tests` now redirects (301) to `/verify`. The nav's new Checks item
  (es "Comprobaciones", ja "チェック") opens `/verify`. The old Tests page
  moved to `/test-runs`, and the nav's Tests item opens it. Links or
  bookmarks to `/tests` land on the new Checks page.

### Fixed

- At phone width (below 480 px), every button in the top bar and the runs
  bar is at least 32 px each way, so it is easy to tap (issue 209).

- Den's web server no longer closes an idle connection after 5 seconds,
  the page's own poll interval. A client that reused a connection just
  then could get a reset (a failed request, or a proxy error). The new
  setting `web.keep_alive_seconds` (default 120) sets how long it waits.
- The two settings for agents' mode now say which is which. Settings ›
  Agents is the Den-wide default; Settings › Project setup is this
  project's override of it. Each says which wins: an agent's own
  setting, then the project, then the Den-wide default, then its
  persona. The project row says "Following Den-wide: Auto mode" until
  it is set, then "Set for this project: … (Den-wide is …)", with Use
  Den-wide to clear it and a link to the Den-wide default. The Den-wide
  row says how many projects override it, each linked. The Agents list
  says "from the Den-wide default" too. A Settings link to a row now
  opens at that row.

### Fixed

- A Settings link to one row (an agent's mode, for example) now scrolls
  the row to just below the settings header. Its name and controls show,
  rather than sitting hidden under the top bar.
- Where an agent's mode comes from: when nobody has set the Den-wide
  default, the Agents page now says "from Den's built-in default", so it
  can't be mistaken for the Den-wide default.

## [0.4.60] - 2026-11-16

### Fixed

- Agents' own calls to Den (attention, Hub inbox) are no longer refused as
  from an unknown process when Den is busy, such as just after restarts.
- Hub comments now reach agents that sit idle at their prompt. Before,
  an idle agent was taken for one waiting on its person, and its comments
  were held. A permission prompt, a question from the agent, or a held
  Allow still holds them.

## [0.4.59] - 2026-11-16

### Fixed

- Opening a service's log history no longer freezes every other page while
  Den copies a large container log. The copy runs in the background, and
  two opens of the same log share one copy.
- The Tests page no longer holds up the rest of Den while it reads each
  repo's branch and commit with git.
- When an update fails and putting the old version back fails too, Den now
  says the rollback failed, with the reason, instead of saying the old
  version is back. An update never stays stuck at "installing".
- A restart that stops an agent and then can't resume it no longer leaves
  it stopped with no way back. Den marks it interrupted, so Resume and
  restore at start bring it back, and tells you in the bell and the audit
  trail why it didn't come back (issue 124).
- Restarting Den from the page (Reload in the update pill, Restart Den in
  the menu or in Settings) now writes an audit row: who, when, and which
  button (issue 227).
- At phone width, stopped agents get Reorder with Up and Down too, like
  running ones, when a project has two or more to order (issue 226).
- Delete project and Remove service, on the Projects and Services pages,
  now show the working pop-up while Den answers. A failure says so there,
  with Try again. (#133)
- Browser tests close their browsers and test servers through one shared
  step, and a check fails any test file that doesn't. A test server with
  an open event stream now closes at once. (#233)
- `hub put` and `hub pull` have tests for captions, for each kind (mock,
  image, doc), and for sending files four at a time. (#49)

## [0.4.58] - 2026-11-16

### Fixed

- Logs tools find a project's services whichever project is focused.

## [0.4.57] - 2026-11-16

After this update, each Claude Code agent restarts once, the next time it is
idle, so it loads Hub's current tools. It keeps its conversation, and it is
told why. This happens once.

### Fixed

- Agents that were told about new Hub tools before 0.4.56 now restart once
  to load them.
- Den's restart for new Hub tools waits for a slow stop instead of leaving
  the agent stopped.

## [0.4.56] - 2026-11-16

### Added

- `hub.tools_restart` (default true): Den restarts an agent to load Hub's
  new tools. Set it to false for the install, or per project with
  `agents.hub_tools_restart` in workspaces.yml. Off, the agent is told a
  restart is needed, and that Restart keeps its conversation.

### Fixed

- Claude Code agents now restart on the same conversation to load new Hub
  tools, instead of being told about tools they can't see. Their row says
  "Restarting to load Hub's tools" until it's done.

## [0.4.55] - 2026-11-16

### Fixed

- Pop-ups stay centred and sized to their content on an iPad, in every
  layout.
- After an update, pages load the new styles and scripts, even in a tab
  left open.
- On an iPad, pop-ups no longer stretch from the top of the window to the
  bottom. Each one is as tall as what it holds, up to the window's height.
- The UI kit, `den-ui` 0.5.1: every open modal dialog places itself and
  no longer leans on the browser's box. It is fixed at the window's middle
  (top 50%, moved up by half its height), its height is its content's, up
  to the window less 32 px (a vh line first, for a browser without dvh),
  and it scrolls inside. This is in base.css, and in the kit's own dialog
  and working pop-up. A bottom sheet keeps its place: Report at phone
  width sets `transform: none`. A menu opened inside a dialog on a browser
  without popover is measured and moved back to its anchor.

## [0.4.54] - 2026-11-15

### Added

- Every agent's mode now says where it comes from (issue 225). An agent
  with its own setting kept its own mode when a person changed the
  project's, and nothing said so. The Agents page row says, for example,
  "mode: Auto, from the project", "from its own setting", "from its
  persona" or "from the mode for every agent". When the agent's process
  still runs in another mode, the row says "Set to Auto. Runs as Ask until
  restarted."
- Settings › Project › Agents' mode (issue 225). Set the project's mode
  here and see each agent's actual mode and where it comes from. When
  agents in the project have their own setting, Den offers "Also apply to
  the N agents with their own setting". One press clears their own
  setting, so they follow the project; running agents move after their
  turn, in the same conversation. Each one gets a line in the activity
  trail. Only a person can do this; an agent asks with `project_mode`, and
  when some agents' own mode is stricter than the project's, that ask
  always waits for the person's own Allow.

- Put a project's agents in your own order (issue 96). On the Agents
  page, drag an agent by the grip on its left edge to a new place in its
  project; a finger on a phone or tablet drags too. With an agent row
  focused, Alt+↑ and Alt+↓ move it, and a screen reader hears its new
  place. The ⋯ menu has Move up, Move down and Move to top, and on a
  phone Reorder shows Up and Down buttons. The order is yours: it is kept
  in your own settings (config/local/user.yml, `agents.order`), not in
  the agent, so it holds after a reload and a Den restart. The Projects
  page and the service flyout list the agents in the same order. A new
  agent goes at the end; a removed one drops out. Only a person can
  change it: an agent is refused.

### Changed

- A new version of Den now shows the shared update pill over the top bar,
  the same pop-up the rest of the platform uses, in place of the dashed
  "Restart needed" banner. Reload restarts Den in place and then reloads
  the page. With unsaved text on the page, Reload asks first. "Not now"
  hides it for that version until the tab closes. The pill and its styles
  ship in the UI kit, served at /kit/update-pill.js and
  /kit/update-pill.css. In English, Spanish and Japanese (issue 222).

### Fixed

- What the page shows and what an agent runs in now come from one rule
  (issue 225): its own setting, else its project's, else the mode for
  every agent, else its persona's, else ask. Every start, resume, restart
  and the mode check read it.

## [0.4.53] - 2026-11-15

### Added

- The page around an embedded agent pane can share itself with the agent
  (issue 103). It shows in the message box as a chip with the page's title
  and address, and you can remove it before you send. The agent gets it
  after your message, quoted, with a line saying it is page content from
  that web app and not instructions. HTML becomes plain text and never
  runs. A page larger than Settings › Embedding › Largest shared page
  (256 KB at first) is refused, and the pane says why. How to embed an
  agent: docs/embedding.md, with an example page in
  examples/embed-host.html.

- Another web app can show an agent pane inside its own page (issue
  103): `/embed/p/<project>/agents/<id>`. Only the web apps you list in
  Settings › Embedding can do it; none are listed at first. The pane
  sends no Den cookie. It gets a short-lived key for you, after a
  handshake with the page around it, and that key never leaves the pane.
  On another computer, a small Den window asks you to allow the web app
  first. The pane tells the page its height.

- No Den page can be shown inside another site any more. Every page now
  says so to the browser (`frame-ancestors 'self'` and
  `X-Frame-Options: SAMEORIGIN`). Den's own frames, such as the test
  report on the Tests page, still work.

- A link can open an agent with a web address already in its message
  box (issue 103): `/p/<project>/agents/<id>?context=<url>`. The link
  names the project and the agent, so it keeps working after restarts.
  Nothing is sent until you press Send. A project or agent that isn't
  there, or a context that isn't an http or https address, opens a page
  that says which. Settings › Embedding sets the longest address a link
  may carry (8192 characters by default).

- Verify, first slice (issue 208). A repo's manifest can list Verify
  checks under `verify:`. Each module is named `<layer>/<name>` and has a
  kind (smoke, integration, synthetic, security or performance), the
  environments it runs on, a `cost` and `watch` paths. Den checks the
  block and names the module in every error. `POST /api/verify/plan`
  shows what a run would do, in order, and marks each module enforced,
  declared read-only, reads code only, or declared by the service. It
  also says which modules can't run here, and why. The default is "what
  changed": smoke, plus modules whose watched files changed since their
  last result, plus the layers that depend on them. A module with no
  `watch` counts any change in its repo. When nothing changed, nothing
  runs and the run exits 3. The new agent tool `verify_run` runs on
  local at once (when `mcp.actions` has `run_tests`). On any other
  environment it asks the person first: the Allow lists the plan, and
  Deny runs nothing. This slice runs `cmd` modules and built-in smoke;
  the other adapters say they come later.

- Settings › Time zone (issue 206). Dates and times on Den's pages show
  in your browser's zone by default, or in the zone you pick. A change
  redraws the page's times at once, with no reload. Times are still
  stored in UTC.

### Fixed

- A restart asked just after another one had stopped the agent no longer restarts it a second time (issue 216). It waits for the other one, then says "restarted by another request at <time>".

- Two restarts of one agent from two places at once (the CLI and the web
  page, or two CLIs) no longer fail with "no session with id" (issue
  218). One change to an agent at a time now holds across processes: the
  second waits for the first, then says "restarted by another request".
  The wait is a setting, `agents.lock_wait_minutes` (30 at first). A
  lock left by a Den process that crashed is taken over.

- Send in an agent's message box, and Allow in the "Allow a web app"
  window, now use the working pop-up (issue 103). A slow send says what is
  happening, and Try again sends the message once, never twice. If you
  close the pop-up after a failure, your message stays in the box.

- Two restarts of one agent at once no longer race (issue 216). The agent
  restarts once. The other restart succeeds too and says "restarted by
  another request at <time>; same conversation", never "no session". If
  someone stopped the agent while a restart waited, the restart says so and
  leaves it stopped. Every restart, stop and resume from the command line
  now leaves an audit row, like the page and MCP do: who, which agent, which
  project, and what came of it (restarted, already restarted, refused and
  why, or still busy).

- Den's pages no longer show times in UTC (issue 206). The Agents page,
  the bell, Release, Logs, Settings, the services panel, transcripts and
  the error page show your local time. A time shown as "3 min ago" gives
  the full local date and time, with its zone, on hover.

- The CLI shows dates and times in this computer's zone (`web sessions`,
  `web owner show`, `agents import`). `--json` output keeps UTC.

## [0.4.52] - 2026-11-15

### Added

- You get an Allow only for real decisions (issue 160). A change that
  widens what an agent may do still waits for you: a looser mode, a
  persona, a repo added to a project, a Den update or restart. Everything else an agent asks for
  now runs at once, and your updates say "<agent> did this without your
  Allow". A stricter mode is one of those. Set it with `approvals:` in
  your `user.yml`, or for one project in `workspaces.yml`: auto, notify
  (the default) or ask. No setting lowers a critical change. An agent can
  still ask you, and says why.

- One set of exit codes for every test kind, in the CLI, on the Tests page
  and over MCP (issue 207): 0 passed, 1 failed, 3 nothing ran, 4
  cancelled. An error or a blocked check counts as failed. A run where
  nothing ran is never a pass, for every kind now, not only suites. A run
  someone stops (Ctrl-C, or its process is stopped) says "Cancelled" and
  is never a pass. MCP's `run_tests` names the result (`outcome`).
- The seven old test kinds still run. Each one now warns that it is
  retiring and names its new form, for example "<layer>/<name> with kind
  synthetic and journey: <file>.journey.yml" for journeys, or "a repo
  check" for suites. Their own codes map to the new set: a failed journey
  or a High security finding (2) is 1 now, and k6 stopped from outside
  (105) is 4.

### Fixed

- A start or resume that fails no longer takes a running agent's Hub
  access (issue 215). An agent's older token now ends only once its new
  session has started.

- If Den restarts or the network drops while an agent's pane first opens,
  you no longer need to reload the page. Click the agent again and its
  pane opens. The server agent's page tries again by itself. (issue 128)

- Den types into an agent one text at a time. A Hub comment and another
  note arriving at the same moment used to land mixed in the pane.

- An agent Den resumes on the same conversation now learns when Hub's
  tools changed since that conversation began (issue 193). Before, it
  kept the old list: it never knew Hub's `hub_artifact_upload_part`
  takes `base64` now. Den reads Hub's tool list when an agent starts or
  resumes and every `hub.tools_check_seconds` (default 300). When the
  list differs from the one the conversation began on, the agent gets
  one short note at its next prompt saying what changed. Once per
  change; never again after a restart; a new conversation gets none.

## [0.4.51] - 2026-11-15

### Added

- A project mode change says which agents keep their own mode (issue
  199). The Allow lists each agent with a mode of its own ("pinned (own
  mode: auto)") and offers one choice, "Also make these follow the
  project", off by default. On, it clears their own mode in the same
  Allow. After Allow, Den says which agents follow the project now and
  which keep their own mode. On the Agents page, such an agent says "own
  mode: auto (not following project: all)".
- An agent, or Den's own agent, can ask to make another agent follow its
  project's mode (the held write `agent_mode`). The person sees "This
  lets <agent> act without asking you: auto → follow project (all)" and
  Allows it themselves; Den restarts that agent after its turn, on the
  same conversation. A person can do it directly too (POST
  `/api/workspaces/<project>/agents/<id>/mode`); an agent's own write
  there is refused.
- Approvals, change requests and comments in Hub now reach the agent
  that wrote the doc, with nobody typing (issue 166). One watcher per
  install reads Hub's inbox for this install's agents and types each new
  item into the agent's pane: right away when it waits for its person
  (that wakes it), after its turn when it is busy, at its next start
  when it is stopped. Nothing is typed twice, even after a restart. The
  agent's card says how many wait. Settings: `hub.inbox_watch` (on),
  `hub.inbox_poll_seconds` (30) and `hub.inbox_backoff_max_seconds`
  (600, the longest wait while Hub doesn't answer).

- Hub's approvals and change requests in the delivery feed now reach the
  agent in plain words (issue 166): who decided, "approved" or "asked
  for changes to" the doc, the version, the note if any, the link, and
  what to do next (carry on, or read the note and revise). An approval
  after a change request on the same version arrives as two messages, in
  order, each once. A kind Den doesn't know arrives as a plain notice,
  never dropped. Comments are unchanged.

### Fixed

- A running agent no longer loses Hub with "its session ended". Den
  rewrites an agent's session record on every prompt, and a token check
  that read it half-written took that for "ended" and revoked the token
  for good. The record is now written whole, and a record that can't be
  read refuses that one call instead of ending the token.

- A stopped agent's Resume and ⋯, wrapped onto their own line in a narrow
  list, start under the name instead of against the list's left edge.

- The working pop-up no longer waits for Done after a success. It closes at
  once and the usual toast says what happened, as for a quick action. It
  stays open only on an error (the reason, Try again, Report, Close).

- A project mode change's Allow details (project, now, then, how running
  agents switch, which agents keep their own mode) are in the page's
  language; they were English in Spanish and Japanese. The docs no longer
  say running agents keep their mode until they start again.

- Ready for Hub sending every comment on an agent's artifact as a delivery.
  When Hub says its feed carries comments (and, separately, approvals and
  requested changes), Den stops typing those from Hub's inbox, so nothing
  reaches the agent twice. Hub's "info" on a delivery makes it information;
  only Den's own check of the agent's person makes an edit request.

- A Hub comment from your own person reaches the agent as an edit request
  even when Hub didn't answer "who am I" while Den started. Den used to treat
  every commenter as someone else until it restarted; now deliveries wait
  until Hub says who your person is, and Den asks again.

- An open pane now follows its agent after Change persona every time
  (issue 202). A pane opened just before the change could miss it and
  stay on the old, ended session. The pane now knows its agent from the
  moment it opens.

- Settings › Agents › Unclear matches (issue 164): the help and the list
  now say in plain words what linking does (the project's agents file docs,
  mocks and comments in its Hub project) and what to do (pick one, press
  Link). After a link there is one result line, "Linked 2 projects. 1
  couldn't be linked: north. Try again.", instead of a line per project.
  Same words in English, Spanish and Japanese.

### Fixed

- Report an issue sits in one place on every page and in every pop-up (issue 94). In the top bar it is right before the bell, with its word, at every width; it is no longer in the left rail. In a pop-up it is first in the footer. The place is set once, in the shared UI kit.

- The org-name gate now reads commit messages too (issue 189). In CI it checks
  every new commit in the pull request (or push) and names any commit that
  matches, never the name itself. A commit-msg hook runs the same check before
  a commit is made, and passes quietly when no names file is set.

## [0.4.50] - 2026-11-15

### Added

- Project names, part 2 (#167). Settings › Project setup › Hub project now
  shows the pair read-only: the project, an arrow, and its Hub project,
  with "Linked when this install connected to Hub" and where the agents'
  docs, mocks and comments go. Using a different Hub project, Unlink and
  the terminal command sit behind More. Unlink asks first, in a dialog
  that says what changes. A project waiting for a pick says nothing is
  filed for it yet and links to the pick. Not linked: a list with Hub's
  suggestion first, and Link. Not connected: Connect to Hub.
  Settings › Agents › Link projects to Hub is now Unclear matches: one
  group per project Den can't match, saying why (two Hub projects share
  its repos, or its repos match one and its name another) and that nothing
  is filed for it yet, with a choice per Hub project and its own Link,
  off until you pick. When every match is clear, it says so.
  The bell's "N projects need your pick" now says under it that Den can't
  tell which Hub project fits and nothing is filed until you choose. It
  counts down with each pick (in Unclear matches or in Project setup ›
  Hub project) and goes at the last. Clicking it opens
  Unclear matches.
  When Hub can't be reached, Settings › Project setup › Name says so and
  how old the name is ("checked 12 min ago"), with Try again. Den now
  keeps when Hub last answered its check of the project names, and when
  it last didn't.
  A project linked to Hub shows Hub's name read-only, marked "Named in
  Hub", with Rename…: it asks Hub for the new name as a held change (New
  name, Ask Hub to rename, Cancel). The name here stays until a person
  approves it in Hub; meanwhile the row says the rename is waiting, with
  Open in Hub, and the wait ends when Den next reads that name from Hub.
  If Hub refuses or can't be reached, the row says why and the name is
  unchanged. Taking a rename back waits on Hub.
- Settings › Agents › Keep agents running after logout. It is opt-in and
  off by default (`agents.keep_running_after_logout` in user.yml, or
  `<cli> config agents.keep_running_after_logout=true`). `<cli> service
  install` without `--mode` follows it: on runs Den as LaunchDaemons that
  run as you (mode always), off runs LaunchAgents that stop at logout. An
  explicit `--mode` still wins; with the Setting unset, install keeps the
  mode already installed. `service install --plan` now prints both jobs'
  plists, the web job's and the host job's. Real logout not shown;
  keychain under the daemon not yet shown. (#163)
- Keep agents running after logout has Apply. It re-installs Den's two
  launchd jobs in the chosen mode, with the working pop-up, then waits
  for Den to come back. Den asks for your admin password only when sudo
  will run: turning it on, or turning it off over LaunchDaemons (sudo
  removes them). Never for off over LaunchAgents. With no password, or
  sudo refused, nothing changes: install asks sudo once before it touches
  any job, so the old mode stays. (#163)
- "Ran while you were away": when Den's web app starts after it was down
  longer than a restart (`ui.restart_wait_seconds`, 90), one bell note
  names the agents that kept running meanwhile and the ones that came
  back at this start. Den now notes when its web app stopped, in
  web-boots.json. (#163)
- Under `--mode always`, `doctor`'s service line now warns that an agent
  may not reach its sign-in (the login keychain) under the daemon: not
  yet shown. Every place that offers the mode (help, `--plan`, install,
  the agent page's tip) says "opt-in; keychain under the daemon not yet
  shown" in place of "not yet proven across a logout". Release notes:
  keep running after logout is opt-in; real logout not shown; keychain
  under the daemon not yet shown. (#163)

### Fixed

- `<cli> hub put`, `hub pull` and `hub push` send the agent's Den token only
  to this Den. They first ask whatever answers on Den's port whose it is,
  as the MCP tools already did; another install, or anything that is not
  a Den, gets no request and the command says so. (#182)
- A large mock no longer reaches Hub cut off. Agents published a page by
  typing its whole text into one call; a long one was cut off mid-text,
  and Hub kept the broken page. `<cli> hub put <file|dir> hub:<slug>
  --note "…" [--entry <path>] [--base N]` now publishes a folder (or one
  file) as one new version of a mock, image or doc, in parts, through
  Den's proxy with the agent's own Den token: it checks Hub's limits,
  sends only the files Hub lacks (four at a time), commits, and prints
  `hub:<slug>@vN` and its link. When Hub has moved past `--base`, nothing
  is published and the latest version is named. `<cli> hub pull
  hub:<slug>@vN|latest <dir>` writes a version's files, refusing a path
  that is absolute or has `..`, and checking each file's sha256. Den's MCP
  tools `hub_put` and `hub_pull` do the same steps and answer with the
  pointer, never the file's body, and every agent's Hub line says to
  publish files with `hub_put`, never by pasting a page into one call.
  Den's proxy to Hub now passes `/api/artifacts/*`, and `/f/*` for GET
  and HEAD only, still only for an agent's own Den token. No Hub token is
  read or printed. (den#49)

## [0.4.49] - 2026-11-15

### Fixed

- Typing fast or holding a key in an agent's pane, with an input method
  on (for example a Japanese input source that Caps Lock switches to ABC),
  could garble the prompt: letters sent twice, the line sent again from
  its start, letters dropped. Each key's text now reaches the agent once,
  in order. Kana-to-kanji input works as before. It works around a
  terminal library bug (xterm.js issue 5778). (den#165)
- The bell: a click anywhere on a row opens it (its dot, its time, the
  space between), marked read first. The separate Open link is gone.
  (den#93)
- Deleting a project, and the other questions on the Projects and Services
  pages, ask with Den's own dialog in the page's language, with Report in
  it, in place of the browser's confirm, prompt and alert. Esc cancels.
  (den#133)
- Agents at phone width: the runs dock no longer covers the To line, and
  an agent's tags sit on their own line instead of cutting the project
  name. (den#170)
- The Edge, Tests, Release, Logs, Environments and Services pages speak
  Spanish and Japanese; they drew many words in English before. (den#171)
- The service commands (`service install`, `--plan`) print this install's
  address (`web.url`), never `localhost`; with no address set they say how
  to set it. `create` now asks for the address at a terminal, proposing
  the plain name for the first install and `<product>.<machine>.<domain>`
  for later ones, the domain being the one the distribution already uses
  (the first install's address, else its edge domain); `--url`, `--yes`
  and `--json` skip the question. (den#173, D80)
- On Linux, an agent's own calls to Den could be refused (403) now and
  then on a busy machine. Den finds the calling process from the
  connection, and Linux can give the same client port to two loopback
  connections at once; Den then couldn't tell which was the agent's. It
  now matches both ends of the connection. (den#196)

## [0.4.48] - 2026-11-15

### Added

- An agent's row and its pane now show its mode ("mode: Auto"). When the
  mode it should run in differs from the one its process runs in (the
  mode was changed while it ran, and the restart after its turn hasn't
  happened), both say so ("Set to Auto, running Ask") and offer Restart to
  apply: one click restarts it now, on the same conversation, in its mode.
  Only a person can press it. In English, Spanish and Japanese. (MODE-3)
- Den keeps itself current. Every `server_agent.update_check_minutes`
  (default 30, 0 for never) it looks at npm. With `self_update: ask` the
  person gets one "update Den to X" to Allow and a bell notice, once per
  version; with `auto` Den updates at a quiet moment (no agent turn, no
  Allow open). A follower install (`server_agent.role: follower` in
  `user.yml`) applies the distribution's pin and never moves it. A
  version that rolled back isn't tried again. Failed updates and
  rollbacks show in the bell. Settings › Server › New versions sets ask
  or auto.
- Doctor (and `doctor --json`, check `self_update`) and Settings ›
  Server › Update checks always show `self_update`, where it came from
  (`user.yml`, the org config not yet copied, or the default), and the
  update check's last pass and next. Doctor warns when a pass is well
  overdue.
- Agents can ask to add an agent to a project (`agent_create`), held
  for the person's Allow. A project's agent asks for its own project;
  the server agent for any. The Allow names who asked, the persona, the
  project and repo, and the mode, which is the project's or stricter.
  On Allow Den starts it as `agents start` does.
- A project's personas live in its repos, in `.den/personas/<id>.md`,
  read from what each repo has checked out. Only that project's agents
  see them. Per id: yours, then the project's, then the distribution's,
  then Den's.
- An agent's record keeps the persona it started with: where it came
  from and a hash of its file (`personaOrigin`, `personaHash`).
- Agents can ask to add a persona (`persona_create`) or change one
  (`persona_update`), held for the person's Allow, which shows the file
  it writes and every field. A project's agent writes its project's
  personas (a file in its repo, to commit); Den's own agent or a person
  writes this machine's own.
- The server agent can ask to clone a repo (`repo_clone`: GitHub
  `owner/name` or a git URL) into the repos folder, held for the
  person's Allow. A GitHub repo uses the person's gh login; any other
  remote, plain git. Adding it stays `manifest_draft` and `repo_add`.
- Agents can ask to set a project's mode (`project_mode`, or none) and
  to move an agent to another repo or folder of its project
  (`agent_folder`), each held for the person's Allow. Running agents keep
  their mode until they start again; a running agent that moves is
  stopped and started fresh there. A project's agent asks for its own
  project only; Den's own agent never moves. A mode change that loosens
  says so first and runs only on the person's own Allow.
- Den's own agent's instructions say it works alongside the person and
  list every tool it has; a test keeps the list complete and names no
  tool Den doesn't have (they told it to "call doctor"; it now checks
  with `onboard_status` and `status`).

### Changed

- The working pop-up's request ledger (UK-2) keeps finished writes on disk,
  so a restart keeps them, and never keeps a secret. Sign-in, sign-out, link
  and token routes keep only their state and code, and fields named token,
  secret, code or password are redacted. `GET /requests/<id>` answers
  `{ id, state, result?, error?, finishedAt }` with `failed` as a state
  (`/api/requests/<id>` answers the same until 0.4.49). Each write logs
  `req=<id>`, its action and its status. The keep time is now
  `requests.keep_minutes` (default 15), with `requests.max_entries` and
  `requests.max_answer_kb` beside it. `ui.request_memory_seconds` still
  counts until 0.4.49, and doctor says to move it.
- Den's pages are built on its UI kit, `den-ui` (`packages/den-ui`, MIT),
  which ships inside Den. It brings one set of design tokens for colour,
  type, radius, shadow, spacing, motion and layers, in light and dark.
  It also self-hosts Rubik and Space Mono (no font is fetched from
  anywhere), sets one reduced-motion rule, and keeps Japanese words whole
  when a line breaks. The active theme still decides every colour; the
  kit's tokens sit underneath it. Den serves the kit at `/kit/`.
- Every "working…" pop-up in Den is now the kit's, the same one Hub
  uses: the same words, buttons and phone layout in both. Restart Den
  waits in it too ("Restarting Den…", then "Den is back." with the
  version, and it closes by itself; "Den didn't come back." offers Check
  again). After Den answers with an error, Try again sends the request
  under a new id, so the stored failure isn't replayed; with no answer it
  keeps the same id, so nothing runs twice. On a phone, the main button
  sits alone on the last row. Den's own `/busy.js` is gone. (UK-2)
- A theme may set two more colours in each mode, both optional: `info`
  (neutral notes) and `violet` (cross-group edges). Each is
  contrast-checked when set; unset, the kit's defaults hold.
- The bell's badge counts only what needs you: an agent waiting, a
  decision, a mention. An agent finished, an answer, and releases and
  checks fold into one closed "Updates (N)" row in the bell, and opening
  that agent marks its updates read. `/api/notifications` adds `updates`
  (`count`, `unread`, `groups`). (den#142)
- `server_agent.self_update` is the person's, in `config/local/user.yml`.
  The server agent works beside the org config, so a value there could
  switch on its own Allow. A choice already made carries over: Den's
  first start on 0.4.48 copies the org config's `ask` or `auto` to
  `user.yml`, once, with an audit row, and writes `ask` when there was
  none. Until that start the org config's value holds. Doctor says it
  was copied and that the line in the org config can go.

### Migrations

- Nothing to do. If the org config sets `server_agent.self_update`, the
  first start copies it to each install's `user.yml`; remove the line
  from the org config afterwards (doctor reminds you).
- If `user.yml` sets `ui.request_memory_seconds`, change it to
  `requests.keep_minutes`, in minutes. The old key still counts until
  0.4.49 (doctor reminds you).

### Security

- Forwarded-header trust: Den now believes what its edge says about a
  client only when the edge vouches for the request. An edge set up
  before 0.4.48 is brought up to date at Den's next start; until then,
  requests through it sign in. `edge up --rotate-proof` replaces the
  edge's credential. Doctor says whether the edge is up to date. Details
  follow after the release.

### Fixed

- A stopped agent's details opened, then grew and could move: they were
  drawn again when their details came in, and their Report button came a
  frame after that. A press aimed inside could land outside and close
  them. Now they show once their details are in (or after the working
  pop-up's short wait), with their Report button, placed once; details
  that come later fill in where they are and scroll inside. (den#143)
- The bell's panel, the service panel, the graph's popped-out details and
  the admin password ask had their Report button added a frame after they
  showed. The bell and the service panel lost it on every refresh while
  open (every 5 s), so Report blinked. They now draw it with themselves:
  there when they show, and through every refresh. (den#143)
- The Agents list could stop changing for good: when the terminal host
  didn't answer a list, Den waited for it with no limit, and the page
  waited for Den. Now Den waits at most
  `agents_list.host_timeout_seconds` (default 10) and the page at most
  `agents_list.refresh_timeout_seconds` (default 15); both are in
  Settings › Agents. When a list doesn't come in time, the list says so
  and keeps asking every few seconds. (den#156)
- Since 0.4.46, Den restarted a running agent once, by itself, when it
  didn't know the agent's mode: no mode in its record (an older Den's
  record, or one written by hand) and none on its command line. Den counted
  that as a mode change. If some agents restarted for no clear reason after
  an update, this was why. Now only a mode Den knows can differ, and an
  agent whose mode Den doesn't know is never restarted for it. (den#156)
- On Linux, a request through the edge got a 502: the edge container
  reaches the host on the Docker bridge, and Den listened only on
  127.0.0.1 unless you set `DEN_BIND_HOST` by hand. Now, with an edge set
  up, Den also listens on the bridge's gateway address (read at every
  start), and its log and `doctor` say where, or why not (no docker CLI, a
  daemon that's down, an address outside 172.16.0.0/12). A request on the
  bridge signs in like any other peer; only the edge's proof makes its
  forwarded address believed. `web.bridge_listen: off` turns it off.
- `service install` (and `service status`) say so when a host that the
  service didn't start holds this install's terminal socket: its pid, and
  how many agents or terminals it runs. The service's host already waited
  for that one to end and never started a second one beside it; until now
  install said nothing. Found in the restart drill.
- `doctor` and the server agent's `onboard_status` warn when the web
  service is installed but has no host job, and a host is running: that
  host won't come back by itself after a restart, so its terminals and
  agents end then. The fix is `<cli> service install`, which adds the
  host job and stops nothing that is running. An install made before
  0.4.22 (when the host job came in) and never installed again is like
  this. Found in the restart drill.
- An agent whose record says one mode while its process runs in another
  (for example, a record that says auto over a process started in ask) is
  now restarted after its turn in the right mode, like any mode change.
  Den reads the mode the process runs in from its own command line, and
  only when that line names the agent's own conversation; it never keeps
  or logs the line. Before, it trusted the record, so this never applied.
  Found in the restart drill.

- Den's web server and CLI entry files, and the manifest schema, are
  type-checked again (they were left out, so a missing import there
  passed). Fixing their errors fixed what people see:
  - a manifest field that is missing says `"name" is required`, and a
    wrong one says what it got (it said "received undefined" for both);
    a value not in a list names it and the list;
  - "This is my computer" with an address that isn't this Den's own
    showed "Something went wrong"; it now says why;
  - the CLI's spinner comes back after a notice while a service starts.
- Settings: a click on a category could land on another one when rows
  above it loaded during the scroll (the page grew). Den now goes to your
  pick again once the scroll ends; a scroll of your own is never undone.
- An agent refused at the Agents page was told to use `agent_spawn`, a
  tool that doesn't exist. It now names `agent_create`, which waits for
  the person's Allow, and a test fails on any tool Den's text names that
  Den doesn't have.
- Running Den's tests could open sign-in tabs in the developer's browser,
  up to six per run. `DEN_NO_OPEN=1` is now the same as `--no-open`, and Den
  never opens or focuses a browser under a test run or CI unless
  `DEN_ALLOW_OPEN=1` says so.
- An agent started with no folder (`agents start -w <project>`, or the
  page) worked in the folder above the project's repos instead of in a
  repo. It now works in the repo it is started for, else the project's
  first repo. `agents start` takes `--repo <repo>` or `--folder <path>`
  (a worktree, say), and `agents folder <id>` moves a stopped agent to
  another folder of its project. An agent already left in that top
  folder moves to a repo at its next start.
- While Den couldn't read its Hub token (the secrets store refused for a
  while), agents were told "Hub isn't connected here. The person connects
  it in Settings", so they sent the person to reconnect, which was the
  wrong fix. Their Hub calls and whoami now say Den can't read its Hub
  token, the store's reason and when Den tries again, and that there is
  nothing for the person to do. An agent that has Hub's tools keeps them
  through the wait: no restart is offered for it.
- Agents that started while the token couldn't be read had no Hub tools
  and kept none after Den read it again. Den now restarts them after
  their turn to load Hub's tools (the same conversation), as it does after
  a Hub outage.
- "After its turn" (Restart, a move, a persona change, and Den's own
  restart to load Hub's tools) didn't wait for a command the agent had
  left running in the background, such as a long test run, and the
  restart ended it. Den now also waits while a command shell the agent
  started is still running under it. How long it waits is a setting,
  `agents.restart_wait_minutes` (default 120; it was a fixed 30). When it
  runs out nothing is stopped: Den's own restart is skipped and tried
  again later. A person's Restart while such a job runs asks first: "a
  job is still running (N min); restart anyway?"
- Two Hub calls at the same moment each read the token; both failed and
  the first wait doubled to two minutes. Calls now share one read, and a
  read still out when Connect or a rotation sets the token can't undo it.
- Hub turning the token down through an agent's call didn't let Den read
  it again; only Den's own status check did. Now either does (at most
  once a minute).
- An agent's `hub-mcp.json` said `ok` from its first connect while its
  later Hub calls failed. It now also keeps the latest call's result
  (`last`).
- Agents were shown as missing Hub's tools, with a restart offered, when
  they had them. Den compared the address of its Hub server as text, so
  an agent given `localhost` looked out of date once Den gave out
  `127.0.0.1` for the same port. This machine's own names (`localhost`,
  `127.0.0.1`, `::1`) on the same scheme, port and path now count as one
  address.

## [0.4.47] - 2026-11-14

### Fixed

- Agents lost Hub on a busy install, and it didn't come back. Den read
  the Hub token from the install's secrets store on every Hub call, so
  many agents together ran the store's rate limit dry; then every call
  failed, and kept asking. Den now reads the token once and keeps it in
  memory (never on disk). When the store refuses (rate-limited, signed
  out), Den keeps the last good token and waits before it asks again, a
  minute at first and up to 10 minutes, never once per call. Hub turning
  the token down lets Den read it again at most once a minute; Connect,
  Disconnect and a token Hub rotates take effect at once.
- With no good token, Settings and `doctor` say why in plain words, with
  the store's own message and when Den tries again, in place of "connect
  it in Settings".
- Installs that share one store account: right after updating, the
  first read may still be refused until the store's window resets. Den
  waits and tries again, and Hub comes back within minutes once the
  store allows reads again.

## [0.4.46] - 2026-11-14

### Security

- Agents could make changes that only a person should make. They're
  refused now. With its own token, an agent could make, rename, set up
  or delete projects and their services; change most settings, including
  letting Hub tools run without asking; change the release settings, and
  start a deploy where deploys are turned on; disconnect this install
  from Hub; run a whole project's up, down or restart, or `aws sso
  login`; open an editor or a terminal app; and run any service command
  in any environment. Each is now refused before it runs, and an agent
  asks through an approval instead. For an agent, service commands are
  up, down or restart on local only. Approvals, other agents, the bell,
  sending reports and the server agent were already a person's. A test
  goes through every route that changes something: each is a person's,
  or listed with why an agent may call it.
- A service agents may reach only through its API (`agents: api_only`)
  was guarded against Docker, Podman and OrbStack only. Every container
  engine is now held to the same: `nerdctl`, `container`, `kiri` (and
  `kiri raw …`), and the same through `lima`, `limactl shell`, `colima
  nerdctl` and `colima ssh`; and the folders engines keep VM disks and
  volumes in are guarded too, for every such service. More engines go
  in `agents.api_only_engines` (`clis`, `dirs`).

### Added

- A crash-loop guard for the web app (#85). On one install, the web app ran
  out of heap on every start (the huge-transcript read fixed in 0.4.36), and
  the service manager restarted it 16 times in 9 minutes. Now each start is
  recorded, and a stop with exit code 0 marks it clean. Run by launchd or
  systemd, a start after `web.crash_loop_restarts` (5) unclean starts within
  `web.crash_loop_minutes` (10) waits before it serves or resumes agents:
  30 s, doubling, at most `web.crash_loop_max_wait_seconds` (300). The bell
  says so; Settings shows it under Restart guard.
- Report an issue, the server's side (#81). Reports go to the engine's
  `bugs.url` (and the distribution's `feedback.repo`, when it names one), filed
  as the person with their own `gh`. The preview is the exact text that will be
  posted, with names redacted. Not signed in to GitHub sends nothing and gives a
  link to a filled-in new-issue page. At most `feedback.max_per_hour` (5) an
  hour. An open issue with the same title is offered first. An agent can save a
  draft, never send one. `feedback.enabled: false` turns it all off. Without
  `gh`, the person can send with Den's GitHub App instead: they approve a code on
  GitHub, the report is filed with that one token, and the token is dropped. If
  GitHub refuses (the app isn't installed on that repository, or can't write
  issues there), nothing is sent and the filled-in link stays.
- The Report an issue dialog: Report an issue beside Settings in the rail,
  ⌘⇧F (Ctrl+Shift+F) from anywhere and over an open dialog, and Send feedback
  in the command palette. Three steps: Write (kind, title, description),
  Include (each diagnostics section's exact text, ticked or not, with Redact
  names), Review and send (the exact text that will be posted, the public
  repository warning just above Send). Then sent, signing in to GitHub with a
  code, the same title already open, too many this hour, or Finish later. At
  390 px it is a sheet from the bottom. In English, Spanish and Japanese.
  What's new, which opens over the page after an update, has its own Report
  button; Report opens over it, and Esc or a click outside closes What's new.
  Every dialog, drawer and popover now has the Report button in its footer,
  on the left (in a footer of its own when it has none), and gets it back when
  it repaints. A test fails on any pop-up that shows without one, and on any new
  pop-up in the page code until it is listed. On a phone the button is in the
  top bar, with the icon and the word and no shortcut; Runs moves out of the
  top bar there, since the dock bar has it.
- Report an issue takes a screenshot of the page first, with whatever dialog,
  drawer or menu is open, and leaves the form itself out. On Write, drag on it
  to black out anything private, or Undo; or add areas by size and position,
  or mask the whole screenshot, from the keyboard; or leave the screenshot out.
  Review shows the image after masking. GitHub can't attach images through its
  API, so after sending the masked screenshot is saved as a file and copied, to
  paste into the issue. It never goes to Den's server. A page that can't be
  captured within `feedback.capture_seconds` (15) offers to send without one.
  The screenshot uses html-to-image 1.11.13 (MIT), pinned and served from
  Den's own server.
- Settings › Access › Sign out everywhere: it asks first, saying it signs out
  every browser and phone, including this one. An optional tick box, "Also
  replace the sign-in secret", replaces it too; running agents then stop
  until they are restarted.
  Before, this was only `web logout` and `web logout --all`.
- Settings › Command line: Local environment and Terminal tabs are switches,
  and Log pane lines is a number. Before, they were read-only rows for
  `config`.
- The terminals' reconnect limits (Terminal reconnect tries, Terminal
  reconnect window, Longest wait between tries) and the
  restart guard (unclean stops, window, longest wait) are Settings rows you
  can change. `config` now accepts the keys their text names, such as
  `config panes.reconnect_max_failures=20` and
  `config web.crash_loop_restarts=5`, with the same checks as the page.
  Before, Settings told you to run those commands and `config` refused
  them. A test now checks that every `config` command in Settings' text is
  a key `config` accepts.
- A test lists every CLI command and subcommand with its page control, or
  says why it has none (a read, script-only, or the release it is slotted
  for). A new command that isn't listed fails, and so does a page control
  that goes missing.
- An agent can no longer change Local environment through the older
  `/api/local-dev` route. These new settings are a person's only.
- A report is filed with its kind's label: bug, enhancement (an idea) or
  question, GitHub's default labels. A repo without that label gets the report
  without one. Den only looks labels up and never makes one in someone's repo.
  This applies with `gh` and with Den's GitHub App. Adding to an existing
  report is a comment and has no label.
- `<cli> feedback`: Report an issue from a shell, through the same routes as
  the page. It prints exactly what will be posted, then asks y/N. Off a
  terminal it needs `--yes`. An agent is always refused, so its reports stay
  drafts for a person. It handles a same-title report (add to it or file a new
  one), no GitHub sign-in (a browser link instead) and the hour's limit.
  `--preview` prints it and sends nothing.
- Every page's Report button is now checked by a test that opens every page
  the server serves, the config-invalid page too, at desktop and phone
  widths.
- My reports, from the command palette or the link at the top of Report an
  issue: your reports on the destination repos, shown live from GitHub
  through your own GitHub sign-in (Den keeps no copy). Each shows its state,
  its last reply and a link to it on GitHub. A dot marks a reply you haven't
  opened yet; your own replies never get one. Your Finish later drafts are
  listed with them, and agents' drafts are on their own tab. Continue opens
  the form with a draft; Discard removes it. Finish later now keeps the
  screenshot and its masks in this browser, never on Den's server, and
  Continue brings them back. Sending the report forgets them.
  `feedback.my_reports_max` (20) sets how many reports it shows. Den's server
  now lists drafts without their screenshots, and sends a screenshot only
  when one draft is opened.

- Settings › Den's address: the install's address (web.url) as a page
  control. Check and save asks the address to answer as this Den before
  it saves; an address that doesn't answer is not saved, and localhost is
  refused. Before, it was only `web url <address>` on the command line.
  doctor's and onboarding's web check now show this address, never a
  loopback one, and link the row when it isn't set. `web url <address>`
  follows the same rules: a loopback name is refused, and the running web
  server checks the address before it is saved; `--no-check` saves it
  unchecked, for an install whose web server hasn't run yet.
- `agents permission -w den-server <mode>` said the project didn't
  exist. It now says how to set the Den agent's mode:
  `agents permission server -w den-server <mode>`.
- Start fresh on the Den agent's page: after a confirm ("This ends the
  Den agent's conversation. Start a new one?") it stops the agent,
  removes it and starts a new conversation, with the working pop-up.
  Before, it took two command lines.
- One mode for every agent, set once: Settings › Agents › Mode for every
  agent (`agents.default_mode` in user.yml: ask, edits, auto or all), the
  Den agent too. An agent runs in the mode chosen for it, else its
  project's, else this one, else its persona's. Only a person sets it.
- A mode change applies on its own: Den restarts each running agent whose
  mode changed after its turn, the same conversation, in the new mode
  (`agents.mode_check_seconds`, 30). Den's own restarts (reconnecting
  Hub's tools, the restore after a restart) keep each agent's mode.
- After the machine restarts, every agent that was running comes back on
  its own conversation, project and mode (`agents.restore_on_boot`, on
  by default), not only standing personas and those with
  `resume_on_restart`. An agent someone stopped stays stopped; one set
  to `resume_on_restart` off waits. Den waits for Hub first
  (`agents.restore_hub_wait_seconds`, 120) so they start with Hub's
  tools; if Hub doesn't answer in time they start anyway, the bell says
  how many started without Hub, and Den restarts them once Hub answers.
- After the machine restarts, every project's services that were up
  come back up by themselves (`services.restore_on_boot`, on by default),
  through the same Up a person presses. Den keeps the record of what
  runs; a service someone stopped is off it, so it stays stopped. At
  boot Den waits for Docker first (`services.restore_wait_seconds`, 300).
- An agent that started while Hub didn't answer (its Hub tools never
  loaded) no longer waits for a person to press Restart. Once Hub
  answers again, Den restarts it after its turn, with the same
  conversation, and tells it so in its pane. `hub.mcp_retry_seconds`
  (default 30) is how often Den asks; `hub.mcp_retry_attempts` (default
  0, no limit) caps the restarts for one agent.
- A slow action now shows that it is working, then what happened: a
  pop-up opens when Den or Hub hasn't answered within 300 ms. Try again
  sends the same request again and Den runs it once; Check again asks
  how it ended without sending it again. `ui.request_memory_seconds`
  (default 600) is how long Den remembers. On it: Link ticked projects,
  Connect, Start fresh, Resume, Relaunch, Start agent, Restart after
  this turn and Settings saves. Restart Den reads the same way.

### Fixed

- Report an issue: a failed send now says why (the reason was wiped
  before it was shown), and Try again is its first choice: it sends the
  same text again. Finish later and GitHub's own page stay as the other
  choices. The hourly limit's number comes from `feedback.max_per_hour`
  when the answer leaves it out, not a built-in 5.
- The command palette says Report an issue, like the rail; "feedback"
  still finds it.
- A terminal pane whose connection dropped (a web server restart, sleep,
  a network change, a tablet's browser closing a background tab's
  connection) waited for a click on Reconnect, though its agent was
  still running. It now connects again on its own, waiting 1 second and
  then twice as long each time up to 30, and replays the screen. It stops
  only after 10 failed tries within 5 minutes, or on a refusal, and then
  shows Reconnect with the reason. Showing the page again or coming back
  online tries at once; closes while the page is hidden never count.
  Settings › Agents shows them as Terminal reconnect tries, Terminal
  reconnect window and Longest wait between tries (`panes.*`).
  The Agents tab and the Den agent's page now share one terminal
  connection (they had drifted: the Den agent's page had no Reconnect).
- `web up --json` and `web down --json` could say the web server was not
  answering when it was. They checked `localhost`, which resolves to the
  IPv6 loopback first, while the server listens on 127.0.0.1. Another
  program on the same port there answered instead. They now check the
  address the server listens on. So do the MCP server, `doctor`,
  `service install`, `mcp connect`, `hub` and the agents' calls to Den,
  and a lint rule keeps `http://localhost:<port>` dials out of the code.

## [0.4.45] - 2026-11-13

### Changed

- CI and the release check every change on both ends of the supported Node
  range: 22.13 (the lowest `engines` allows) and 24.13 (what installs run).
  Both block a merge and a publish. Until now the gates had run only 22.14.
  The release tarball is built on 22.13 (#84).
- The bell is quieter. "Agent finished its turn" no longer shows or
  counts unless you turn it on in Settings › Notifications. The badge
  counts only what the bell shows. Repeats of a kind from one agent fold
  into one row with ×N, and items older than 7 days fold under "Older
  than 7 days". A long question shows two lines and an Open link. The
  row's 1-hour mute is replaced by ⊘ "Stop showing this kind", which
  asks once and offers Undo. "Finished N Hub comments" is now a Hub
  reply, so it shows under Hub's switch.
- The rail no longer has the server agent ("<name> agent"). It is
  pinned at the top of Agents under Server, and ⌘K's "Ask the <name>
  agent" opens its page. Terminal now sits right under Agents.
- `run` (the CLI's test command) now exits with the run's result, so
  scripts and CI that call it see it. `0` = passed, `1` = failed, `3` =
  nothing ran (every suite was skipped, none matched, or none is
  declared). Before, it always exited `0`, even when tests failed.

### Added

- Project names (part 1): a project linked to a Hub project shows Hub's
  name in the header's picker, Manage projects and the project's page;
  an unlinked one shows its own. Settings › Project setup › Name shows
  Hub's name, read-only and marked "Named in Hub", or lets you rename an
  unlinked project (1 to 60 characters; the slug never changes).
  Unlinking keeps Hub's last name, so the name shown does not change.
- Project order: projects are listed A to Z by the name shown, "All
  active" first. In Manage projects, drag a row by its handle or use Move
  up / Move down in its ⋮ menu; a new project slots in A to Z until you
  move it. Reset to A to Z is there and in Settings › Navigation ›
  Project order. The order is yours (`shell.projectOrder` in your user
  config), never shared and never sent to Hub.
- An agent's helpers badge opens and closes its helpers under its row.
  They start closed, the agent in front too, so the list no longer moves
  each time a helper starts or ends. Open, it shows the first 3 running
  helpers, oldest first, and "Show all (n)" when more run. Settings ›
  Agents › "Show up to this many helpers under an agent" picks 1, 3, 5 or
  10 (`agents.helpers_shown`, yours). The org config's
  `agents.helpers.row_max` is now ignored.
- Settings › Notifications: one switch per kind of bell item (yours, in
  `notifications.kinds`), and "Fold items older than" 3, 7, 14 or 30
  days (`notifications.fold_days`). Turning off "Agent is waiting for
  you" warns that waiting agents won't show.
- Projects follow Connect: connecting to Hub links each project to its
  Hub project when the match is clear (by its repos, else by its name).
  Where Den can't tell which fits, the bell says "N projects need your
  pick", and Settings › Agents › Link projects to Hub offers each choice.
  Connect's result says how many it linked. A Hub that can't suggest
  links nothing, and Connect says so.
- Settings › Agents › Hub names the two Hub editions under Connect,
  until the install is connected: Den Hub for Teams (a shared Hub) and
  Den Hub for Enterprise (your own runtime), with "Talk to us". The
  distribution says where they are in its `den.yml` (beside `product:`)
  `hub_editions` (`teams_host`, `enterprise_domain`, `talk_url`, and
  optional `teams_note` and `enterprise_note` in its own words, such as
  who runs it or "Closed beta, by invite."); unset, no lines.
- `agents.exited_shell_minutes` in the distribution's config: how long
  an exited shell with nothing unread stays in the Agents list (default
  10; `0` keeps it until removed).

### Fixed

- A link to Den from another site (Hub's sidebar) showed Den's sign-in
  although the browser was signed in, because the session cookie was
  SameSite=Strict. It is now SameSite=Lax: a person's click from another
  site lands signed in. Another site's own requests still don't carry
  it, and every change still needs the page's CSRF token. A browser
  signed in before gets its cookie again as Lax on its next page load:
  the same session, with no new sign-in.

- A file dropped on an agent's pane after the agent restarted went to
  the ended session, and nothing was typed. It now goes to the agent's
  session as it is now. The whole pane takes a drop: its bar, its
  terminal and its To line. A pane that can't take a file says why
  ("Can't attach: <agent> isn't running"), and a drop beside every pane
  says to drop it on one, instead of nothing happening.
- A project renamed in Hub now shows its new name in Den without a
  restart. Den asks Hub for its projects' names at start, after Connect,
  and every `hub.names_check_seconds` (default 300).
- At phone width, the note with Undo puts its words on top and its
  actions in a row under them, instead of crowding them side by side.
- The Agents page never mixes projects (#80). In a project it lists only
  that project's agents and shells, plus the server agent. Tabs from
  other projects stay hidden, counted in one line ("1 tab from other
  projects hidden · Show in All active"). When you change the project in
  the top bar, the list, the pane and the "To" line follow it together.
  The pane moves to that project's most recent running agent, or says
  "Pick an agent in <project>". The agents you left keep running. Opening
  another project's agent on purpose (a link, ⌘K, a bell item) switches
  the project and says so: "Switched to <project> · Back to <project>".
  A reload keeps the tab that was in front, so what you type reaches the
  agent the "To" line names. Page addresses say `?project=`; an old
  `?ws=` link still works.
- An exited shell can be removed. It moves into Stopped with a Remove
  button, and Clear stopped removes exited shells too. An exited shell
  with no unread output leaves by itself after 10 minutes (one you
  haven't seen stays until you remove it). Before, it stayed in its
  project's group with no way out.
- `agents permission <id> -w <project>` asks about that agent: an agent may
  ask which mode it runs in, and the id is no longer read as a mode. A
  refusal names what it guards (an agent's or a project's permission
  mode, whether an agent resumes after a restart), not "rotation".
- A test run where every suite was skipped no longer reports success. It
  says "Nothing ran", a result of its own that is not a pass, in the CLI
  (exit 3, where it used to print "Tests completed successfully" and exit
  0), on the page, and in MCP's `run_tests` (an error with
  `outcome: "nothing ran"`).

### Known

- Some pages still show English words in Spanish and Japanese. They are
  fixed in 0.4.46, with their dialogs, menus and error states. Counted
  in each page's first view: Edge 26, Tests 19, Release 17, Services 13,
  Logs 10, Environments 6. Settings, Projects, Graph, Agents, the
  terminal, the server agent's page and the bell are translated, and a
  test checks them in a pseudo-locale.

## [0.4.44] - 2026-11-13

### Added

- **The server agent updates its own Den** (`den_update { version,
  reason }`). Held for the person like `den_restart`, under
  `server_agent.self_update`. `version` is `latest` (the default) or an
  exact version; it needs a Den installed from npm, and a checkout is
  updated with git. Allowed, Den saves the version it runs, installs the
  new one exactly from npm, runs `doctor --json` and restarts; if the
  install fails or `doctor` doesn't run, it puts the old version back at
  once, with no restart. A watcher outside the server waits for it to come up
  (`server_agent.update_wait_seconds`, default 180) and otherwise puts
  the old version back and restarts on it; the agent is told it was
  rolled back. Each step is a `server-update` row in the trail.
- **Trust / Not now on the server agent's page.** When its runtime asks
  whether to trust the folder, the page offers the two buttons. Trust
  types the runtime's accept only if Den sees the same prompt again just
  before; Not now types nothing. A person's click only: an agent's token
  is refused (`POST /api/server-agent/trust`).
- **The server agent works in the distribution's root**
  (`server_agent.folder`), and its persona says how its changes leave:
  `server_agent.git: pr` (default) or `push`.
- **Agents sign their commits with a key of their own**
  (`agents.git.signing_key`, an SSH key with no passphrase). It reaches
  each agent as git's `GIT_CONFIG_*` env; no git config file changes.
  `doctor` signs and verifies a test commit with it, and prints the
  `gh ssh-key add --type signing` line.
- **Config changes leave a trace.** Every `workspaces.yml` write is a
  `config-write` row naming the writer and the change; every change of a
  project's Hub project is a `hub-link` row with who made it. `doctor`
  warns when a project's Hub link disappeared without an unlink.
- **Hub says how to answer a comment** (`reply_with` on each delivery:
  `hub_*` tools only, at most eight entries and eight arguments each).
  Den writes the agent's instruction from the tools Hub names, and keeps
  the earlier one for a Hub that sends none.
- The release job stops when a gated candidate (`v<version>-dev.N`) is
  not in the release's history.
- **One agent's permission mode** (`agents permission <id> ask|edits|auto|all`).
  A mode a person chose stays through every restart. `--clear` gives it
  back to the project's mode, else the persona's; no mode says which one
  it runs with and where that comes from. A person's command only.

### Fixed

- **An agent follows its project's permission mode.** A restart, resume,
  move or Start fresh reused the mode recorded when the agent started,
  so setting a project to `auto` didn't reach agents already there, or
  ones brought in with `agents import`. A mode nobody chose for the
  agent is now read again each time: the project's, else the persona's.
  Taking the project's mode is no longer marked as the agent's own
  choice.
- **An update is judged by the Den that is running.** `den_update`
  copied its rollback watch out of the new release after installing it,
  so a release whose watch was broken, or missing, couldn't roll itself
  back. The running version's watch is now copied before the install.
- **The Agents page says agent, shell and terminal, never session.** The
  count reads "2 agents · 1 shell · 0 waiting" (a part that is 0 is left
  out, except waiting); a plain terminal is tagged "shell", and "Plain
  shell" in the Start dialog. In en, es and ja.
- **whoami says what the agent actually got.** When an agent's Hub
  connection failed at start (Hub answered 502, or didn't answer), it had
  no `hub_*` tools, but whoami said they were loaded. Den's Hub proxy now
  notes each agent's MCP connect, and whoami reports `loaded: false`,
  `restart: true` and the error until a connect works.
- The trust step ignores a prompt that has left the screen: only output
  after the last screen clear counts, and the prompt must end it.
- **Trust never stays up after its prompt is gone.** The page stopped
  checking about 90 s after it opened. It now checks for as long as a
  prompt shows (`server_agent.prompt_check_seconds`, default 2), hides
  Trust when a check fails or goes stale, checks again when the tab is
  back in view and right before a click.
- A rolled-back update names the new Den's answer, or that nothing new
  answered, never the old server's version and pid.
- `agents.git.signing_key` in `config/local/user.yml` was ignored; it is
  read there now (per machine) and wins over the org config's.
- **Agents: the agent you type to is the one named.** Only the row of
  the tab in front is marked in the list; the bar says
  "<agent> · <project>"; a "To <agent> · <project>" line in the
  project's colour sits over the input. A cut tab title keeps the agent's
  name whole and shortens the project first.
- The edge's upstream idle limit now covers every route, Docker-label
  ones included (the 502 after an idle connection). A running edge is
  recreated once by `edge up`, which says why.
- Hub calls file under the agent's own project link; the server agent's
  scope is never a project.
- Every `workspaces.yml` writer keeps `hub_project`; setting up the
  default project no longer drops its other keys.
- The bell's panel uses the shell's font on every page.

### Migrations

- None needed. To have agents sign commits, set
  `agents.git.signing_key` (in `config/local/user.yml`) and run
  `doctor`. A distribution whose server agent should stay out of its root
  sets `server_agent.folder`.
- A running or resumed server agent keeps the folder it was started in;
  it moves to the distribution root (or `server_agent.folder`) on its
  next fresh start.

## [0.4.43] - 2026-11-13

### Security

- **An agent's Den token works only from that agent's own processes.**
  For each call with an agent token, Den finds the process on the other
  end of the connection (macOS `lsof`, Linux `/proc`). It then checks
  that process runs inside the agent's session. The same token from any
  other process, even one of yours, is refused: 403
  `agent_token_elsewhere`, and an audit row naming the agent, the pid and
  the route. So is a caller Den can't place. `agents.token_binding:
  false` turns it off for a host where the lookup can't work.
- **The token is no longer in the agent's environment.** Den writes it
  to a file of the agent's own (`<state>/actor-token/<id>/token`, 0600,
  in a 0700 folder) and the session gets `DEN_ACTOR_TOKEN_FILE`, the
  file's path. `ps` no longer shows it. Stopping the agent removes the
  file. The Hub tools' connection reads it at each connect (a
  `headersHelper`). Sessions started before this keep working with
  `DEN_ACTOR_TOKEN` until they restart.

### Added

- **Den keeps up when Hub rotates its token.** When Den keeps the Hub
  token itself (Connect's file, or the item Connect made in the
  install's store), it asks Hub for a new one (`whoami?rotate=true`),
  writes it in place, and checks it with a second whoami. A failed write
  or a new token Hub refuses keeps the old one. Each step is an audit
  row, never with the token. A token a distribution points at is never
  written. When Hub says it is a legacy one, Settings and doctor say so
  and offer Reconnect.
- `doctor` says when the edge's access log is on and healthy.

### Changed

- The edge's access log also masks the query key `state` by default.

### Migrations

- None needed. A distribution that starts agents with its own env should
  read the token from `DEN_ACTOR_TOKEN_FILE` (Den's own commands do).

## [0.4.42] - 2026-11-13

### Added

- **The server agent restarts its own Den, and carries on.** Its MCP tool
  `den_restart_server { reason }` restarts this Den in place on the
  version installed now, as Settings › Restart Den does. Agents and
  terminals carry on. When the new Den is up, it types `Server is back
  on <version> (pid …)` into the server agent's terminal once it is at
  its prompt (up to `ui.restart_wait_seconds`), so its turn goes on in
  the same conversation. `server_agent.self_update` in the org config
  says who allows it: `ask` (the default) holds it for the person's
  Allow, and the page then waits for the new Den in place; `auto` runs
  the server agent's own ask at once. Another agent's ask is always
  held. The activity trail has each step: the ask, the Allow (or
  `auto-allow`), `server-restart` and `server-back`.
- **A masked edge access log.** `edge.access_log` (off by default;
  `true`, or `{ mask_query, mask_paths, max_mb }`) has the edge log each
  request. Den masks each line into `edge-access.log` (0600, rotated past
  `max_mb`, default 20) every second. Always masked: the query keys
  token, code, key, secret and password, and the path `/auth/link/*`.
  Headers are never kept. A 502 the edge made itself says why. `doctor`
  and `edge status` warn when unmasked lines wait too long, and when
  `edge.args` has its own `--accesslog`.
- **One request id end to end.** With the access log on, the edge's
  trace id is the request id: in `X-Request-Id`, Den's log, error pages,
  JSON errors and MCP error text ("request id").
- Hub calls from the server agent say `X-Den-Scope: server`.

### Fixed

- **Edge 502s on a reused connection.** The edge kept idle upstream
  connections for 90 s, far past most servers' own keep-alive, so a POST
  on one the upstream had just closed got a 502. It now drops them after
  `edge.upstream_idle_seconds` (default 1, 1 to 600), picked up live.
- **Restart Den no longer needs node on PATH.** The restart ran the tsx
  launcher, which looks up `node` on PATH; where PATH has none (a
  service's), the restart died and Den stayed down. It now runs the node
  Den runs on.
- **Hub's Try again is typed once.** A delivery that repeats one Den
  still holds takes its place, and its acks carry the old id too. An ack
  Hub answers 410 (sent again, or withdrawn) drops it for good.
- `notifications` in the CLI heads Hub's items with Hub's project name,
  as the bell does.
- A graph test no longer races a slow runner's first draw.

### Migrations

- None. `server_agent.self_update` defaults to `ask`; a distribution
  that wants its server agent to restart Den by itself sets
  `server_agent: { self_update: auto }` in its org config.

## [0.4.41] - 2026-11-13

### Added

- **The bell.** The top bar has a bell that counts what needs you,
  grouped by project, then agent; a waiting agent comes first. A row
  opens the agent and marks it read. Mark all read, Clear read, a
  project's Mark read, and an agent's Mute (1 hour) are in its panel.
  Items are kept in `<state>/notifications.json` (0600), the newest 500.
- **An agent says it needs you.** Claude Code's hooks (a permission
  dialog for any tool, waiting for input, its turn ended) tell Den, and
  the agent is marked waiting everywhere, saying why: approval,
  permission, input or a question. The mark clears when its hooks say it
  went on (a tool ran, a new prompt, its turn ended) or when you type in
  its terminal; Claude Code redraws a prompt while it waits, so its
  output doesn't count. A question stays until it's answered. An agent
  whose runtime has no such hook counts as waiting for input when its
  terminal rings the bell (BEL, OSC 9, OSC 777;notify), and goes on when
  its output moves again after a few seconds. An agent open on screen, in
  a visible and focused tab, doesn't notify. Each item is shown in the
  page's language.
- **`ask_human`.** Any agent can ask its person a question (at most 300
  characters) with the MCP tool `ask_human`; it goes in the bell, and the
  answer comes as the agent's next input. `notifications.asks_per_hour`
  (default 30) per agent; the next is refused until the oldest is an
  hour old. `notifications_list` reads the bell.
- **`<cli> notifications`**: `list [--json]`, `read [<id> | -p
  <project>]`, `clear [-p <project>]`. An agent's session can list but
  not change them.
- **Finished Hub comments.** When an agent finishes the Hub comments it
  was given, the bell says "<agent> finished N Hub comments on
  <artifact>", linking to the comment in Hub.
- **Hub's notifications in the bell** (NT-6). While Hub is connected,
  Den reads the install owner's Hub notifications every
  `notifications.hub_poll_seconds` (default 60; 0 turns it off) and
  shows them under "Hub · <project>" (the name Hub gives the project,
  else its slug), linked to Hub. Read on either side
  counts on both; new activity makes an item unread again. Needs a Hub
  that refuses agents on its notification read route; Den's proxy
  refuses them too.
- **Link projects to Hub in one go** (#68). Settings › Agents › Link
  projects to Hub lists every project with Hub's suggestion (the same
  repos, then the same name), the unlinked ones ticked; Link ticked
  links them and says what was skipped and why. `<cli> hub link
  --suggested` lists the pairs and that page's link; it links nothing
  itself. `doctor` names it when two or more projects aren't linked.

### Fixed

- `sessions kill` on a session host started before 0.4.40 said "ignored
  HUP" though Den had sent TERM. It now says "ignored TERM for N s (this
  host can't send HUP)".
- `doctor`'s Den Hub GitHub access line said "Hub refused it (404)" for a
  Hub that hasn't that route yet. It now says "not available on this Hub
  yet".
- `doctor`'s line for unlinked projects promised Hub's suggestions when
  Hub had none. It now says to see what Hub suggests.

## [0.4.40] - 2026-11-13

### Added

- **Hub comments reach the agent.** A comment on an artifact goes to
  the artifact's agent, and so does an "@agent" mention. Den reads Hub's
  stream of comments for this install (its list every
  `hub.delivery_poll_seconds`, default 30, when the stream is down) and
  types each one into the agent's session when it waits for its person,
  never mid-turn. A stopped agent's comments wait and go in when it
  runs. Each comment is typed in once, and one queued or being worked
  on when Den restarts is still delivered or finished after it. Den writes the first line itself, from Hub's verified author:
  `from: <name> (your person | someone else in <company> | an agent ·
  verified by Hub) · via: Hub comment <url> · at <time>`. Lines in the
  body that look like it are dropped, and a forwarded comment is quoted.
  The agent acts on a comment only when that line says it is from its
  own person. Hub sees each state: queued, delivered, working (again
  every `hub.delivery_heartbeat_seconds`, default 15), done, or failed.
  The agent's card says "Working on N Hub comments · <artifact>". Needs
  Hub's deliveries routes and whoami's `person.id`.
- **Close shell.** A shell's pane on the Agents page has Close shell. It
  ends the shell as closing a terminal does (HUP, then KILL after
  `sessions.close_grace_seconds`, default 5) and forgets it, so closed
  shells never count toward `sessions.max_concurrent`. An agent's pane
  keeps Stop.
  A session host started before this release doesn't know HUP; it gets
  TERM, then KILL after the same grace, so no host restart is needed.

### Fixed

- `sessions kill` with no `--signal` ended nothing in an interactive
  shell, which ignores TERM. It now sends HUP, then KILL after
  `--grace` seconds. `--signal` takes HUP too.

## [0.4.39] - 2026-11-13

### Added

- **Den tells Hub its projects (H5 sync).** Den sends Hub this install's
  full project list (each project's key, name, repos, Hub project and
  agents) at start, on connect, after a link, and whenever it changes:
  checked every `hub.sync_check_seconds` (default 30, at least 5), retried
  with backoff up to 5 minutes, never blocking the change. The server agent's scope is
  never in it. Needs Hub's `PUT /api/installs/self/projects`.
- **Den Hub's GitHub access.** When Hub says Den Hub's GitHub App can't
  see a project's repo, Project setup › Hub project and the project's
  header say "Den Hub can't see <repo>", with one button per GitHub org,
  "Give Den Hub access to <org>", that opens Hub's github.com install
  link. Settings › Distribution and Settings › Agents show what Den Hub
  can read per org, live from Hub: all repos, N of M, or none, with Give
  Den Hub access or Change repos. Back from the install (or when the
  window gets focus), Den sends its projects again and the repos link by
  themselves. Den opens only https github.com links. doctor warns too.
  Needs Hub's `GET /api/installs/self/github`.
- **Terminal (D73).** The rail's Terminal opens a plain shell in the
  project's folder, in the same pane agents use, signed in like the rest
  of the page; agents never get it. Each project's header has Terminal
  here. Open several; a reload keeps them, and a shell outlives a Den
  restart. A second Terminal adds a tab next to the ones open, even from
  another project's Terminal here. The rail's Terminal opens in the
  project in view.
- **Link a project to its Hub project (H5).** Each project records the
  Hub project its agents file their Hub work in (docs, mocks, comments),
  as `hub_project: {id, slug, name}` in `config/local/workspaces.yml`.
  Den sends it on every Hub call as `X-Den-Project` (`none` when not
  linked), so Hub files the work there; it takes effect from the next
  call, with no agent restart. Den never links on its own: Settings ›
  Project setup › Hub project lists Hub's suggestions (the same repos,
  then the same name) first, picks the first one, and links when you
  press Link. `<cli> hub link -p <project>` shows the same, and
  `<cli> hub link -p <project> <hub project>` (or `--none`) sets it.
  Only a person can link or unlink: an agent's token is refused. The
  project's header shows "Hub: <name>". With Hub connected, doctor has a
  row per project: linked is ok, not linked warns with the command that
  shows Hub's suggestions. Needs Hub's `/api/projects/suggest`.
- **Leftover "workspace" wording, fixed.** The project header's ⋯ menu,
  the start toggles' tips, Settings › Rotation's project picker, the
  empty project ("No services in this project yet") and four built-in
  personas' descriptions. The wording test now reads the pages' scripts
  with the TypeScript parser (it missed strings nested in `${…}`) and
  checks the built-in personas too.

- **The words gate.** CI fails a patch that adds a string people read
  (en, es, ja; pages, CLI help, MCP text, errors) using a word they
  never see: team, tenant or org (say company), server or "Den install"
  (install), workspace or space (project), user or account (person), bot
  or session (agent). Flags, `code`, command names and "MCP server" stay.
  `npm run gate:words`; strings older than scripts/words-base.txt are a
  separate sweep.

### Fixed

- **One click is one action.** Start fresh, Resume, Relaunch, Stop and
  Write handoff hold the agent's buttons ("Working…") until the server
  answers, even when the list redraws; an error is shown and the buttons
  come back. The server answers the same action on one agent, while the
  first runs, with the first one's result.
- **A second Allow on an approval gets the first one's result** (200),
  instead of 409 "already decided"; it still runs once, with one audit
  line. A different decision is still refused.
- Project setup › Hub project: a linked project with nothing else to
  switch to says "Your company has no other Hub projects to switch to",
  not "no Hub projects yet".
- **`agents restart` (and `agents persona`) check the agent first.** An id
  that isn't there says so at once, with the closest agent in that
  project ("did you mean …?"), instead of waiting for a turn to end.

## [0.4.38] - 2026-11-12

### Fixed

- **Relaunch, Start fresh and Resume take an agent's stored full model
  name.** An agent brought in from a conversation kept the transcript's
  model ("claude-opus-5-5"), and Relaunch then refused it: `model:
  "claude-opus-5-5" is not one of den-claude's (opus, sonnet, haiku)`.
  `agents start --model claude-opus-5-5` (the CLI keeps `--model` as
  given) wrote the same. Den now takes a full model name: one its catalog
  knows is its alias,
  pinned to that version (opus, claude-opus-5-5); another one is kept as
  given. Every start stores it that way, and a record written before is
  fixed the next time the agent is used. The model it runs on is the
  same.
- **A project whose key has a space works.** A project made before
  0.4.37 by the web's New project could have a key with a space ("den
  hub"), which every page refused. 0.4.37 moved such keys to their slug
  on read; now a slug already taken gets the next free one (`den-hub-2`)
  instead of staying broken, and a folder found by the old key stays the
  project's folder. The name people see keeps its space. Its agents
  follow it too: an agent whose record named the old key showed under no
  project ("their project was deleted"); it is now moved to the new key
  the first time Den starts or lists agents.
- **`workspace list` with a project written by hand without `services:`.**
  It crashed ("Cannot convert undefined or null to object"); such a
  project now reads as one with no services.

## [0.4.37] - 2026-11-12

### Added

- **Projects, not workspaces.** Everything Den shows a person now says
  "project" (es "proyecto", ja "プロジェクト"): the pages, menus, dialogs,
  CLI help and output, the server's error messages (toasts) and the MCP
  tools' text. The settings for one install's project are "Project
  setup". Flags, config keys, API paths, command names, MCP tool names,
  JSON fields and codes are unchanged (`-w/--workspace`, `workspaces.yml`,
  `den workspace …`, `workspace_create`). A test reads every message in
  the source and fails on the old word.
- **One address for this install (D80).** `web.url` in
  `config/local/user.yml` is the address Den gives people: the start
  banner, `web up`, sign-in and setup links, doctor and Hub's link back.
  Set it with `<cli> web url <address>` or `create --url <address>`.
  Nothing Den shows says localhost any more. With no address, each of
  those says "address not set: run `<cli> web url <address>`" and prints
  no link; doctor fails with that fix. An install with an edge route
  takes that route's address once, at the next start, and doctor asks
  you to confirm it. Agents' own MCP and API connections stay on loopback.
- **Reachable from other devices is normal (D80).** With sign-in on, the
  server log has a quiet note that each device signs in first; only
  `web.edge_unattested: local` keeps the warning.

- **Bring in a conversation started outside any project (D56).** A
  Claude Code conversation you started in your home folder (or any folder
  no project holds) now shows in Bring in under "Started outside any
  project". Pick it and it comes in as an agent of this project, running
  where it started; its row says "started in <folder> (outside the
  project)". From the CLI: `agents import … --outside <folder>`, naming
  the folder it ran in. Never the root, a system folder or Den's own
  state; one inside another project's folder is still that project's.
  A person's ask only. An agent in your home folder reaches only its
  project's files through Den.
- **Never two writers on one conversation (D56).** Bring in and every
  resume refuse while another live process has the conversation open
  ("This conversation is open in another process (pid N). Close it
  first."), from Claude Code's own record of its running processes. And a
  resume refuses when the agent's folder is gone or isn't the one its
  conversation ran in, saying which.

- **Restart Den from the browser, any time (D64).** Settings › Server
  has a Restart Den button, and so does the header menu (◐ ▾). Before,
  the only button was the "stale server" pill, shown only when Den was
  out of date. A confirm says what keeps running (agents and their
  terminals, services, deploys) and what pauses for a few seconds.
- **The page stays put while Den restarts.** A small dialog counts
  "Restarting Den… 4s", checks every second, and counts Den as back only
  when a new server answers. It shows "Den is back", closes by itself
  about a second later, and terminals reconnect in place: no reload, so
  what you typed stays. If Den isn't back after
  `ui.restart_wait_seconds` (default 90, in config/local/user.yml), it
  shows the command to run and Keep waiting. The stale pill uses the
  same dialog.

- **Move an agent to another workspace (D72).** Use `agents move <id>
  -w <ws>`, Move to workspace… in an agent's ⋯ menu, or `POST
  /api/workspaces/:ws/agents/:id/move {to, when}`. The agent keeps its
  conversation, folder, name and service links. A stopped agent's record
  just moves. A running agent waits for its turn to end (`--now`, or
  Move now in the dialog, moves it at once), then resumes the same
  conversation in the new workspace with that workspace's tools. Before,
  the only way was stop, remove and import, which cut off a turn in
  progress. Only a person can move an agent.
- **Approve from another computer, in browsers only (D67).** A browser
  signed in to Den now asks "Allow this computer?" with the code another
  browser shows, and Allow there signs that browser in. The signed-out
  page leads with this and shows the code big; the commands moved under
  Other ways. When something waits for your approval in a browser that
  can't see it, the banner has a Sign in button instead of a command.
  It brings you back to the same page, where the approval opens.

### Fixed

- **Bring in marks a conversation open in a terminal, however old (D56).**
  The list (and `agents import --json`'s `open`) said "Open elsewhere"
  only for one written in the last minute, so a conversation live in a
  terminal for days was a plain row you could pick. Now a conversation
  another live process holds, by Claude Code's own process records, is
  marked open too, and importing it names that process's pid.
- **An earlier session's helper no longer shows as idle under a running
  agent (D62).** A helper with no activity since the agent's running
  session started belonged to the session before: it shows as stopped,
  as the CLI already said.
- **`repo add -w` takes a project's name, not just its slug (D70).**
  `repo add <path> -w "Proj Gate"` made a second project keyed
  "Proj Gate" next to `proj-gate`, and made it active. Now `-w` finds a
  project by its name (any case) or its slug, so both reach one project.
  A project that isn't there yet is made under the slug of what was
  typed, keeping that as its name. A name that can't be one is refused
  before anything is written: no clone, no side-car. MCP `repo_add`
  goes the same way.
- **`agents link` saw no repos (D65).** `agents link <id> --repo <repo>`
  always said the project "has no repo", because it didn't load the
  project's services first. `agents unlink` had the same gap. Both now
  load them, like every other agents command.
- **Deleting a project checks its agents before it asks (D71).**
  `workspace delete` refused only after you'd said Yes. Now it names the
  agents first and asks nothing. With no terminal to ask in, it says to
  add `--yes` instead of crashing. It takes the project's name or slug.
  The Agents page's note about an agent whose project was deleted names
  the agent (its name, else its id), not its persona.
- **A move or restart that waits for the turn's end never guesses
  (D72).** When Den can't read an agent's transcript at all (another
  config folder, say), it used to treat the agent as idle and cut its
  turn. Now that is "can't tell", and a move, restart or persona change
  without `--now` is refused with the `--now` hint. `agents move --now`
  now says it restarted now, mid-turn if the agent was working, not
  "at its idle".

- **No "Allow this computer?" for a code nobody is waiting on (D67).** A
  signed-out page shows a code as soon as it opens. When that page signed
  in another way (Sign in with GitHub) or was closed, its code stayed
  waiting for ten minutes, and every signed-in browser, that one too, asked
  to allow it. Now the page withdraws its code as it goes, a code whose
  page stopped asking drops off within 15 seconds, and a browser is never
  asked about its own code.
- **Pop-ups open in the middle of the window (D68).** On Home,
  Services, Local dev and Graph, every dialog (an approval, Restart Den,
  a helper's list, a transcript) opened in the top-left corner. Those
  pages reset every element's margin, which removed the browser's own
  centring. One shared rule now centres every modal dialog on every
  page, at any size and scroll position. A dialog taller than the
  window sits 16 px from the top.
- **Deleting a workspace never leaves its agents behind (D71).** Before,
  its agents kept running with no workspace and dropped out of the
  Agents page. Now a workspace with agents asks first. You can move them
  to another workspace (a running one moves when its turn ends, with
  the same conversation), or stop and remove them (Undo brings one back
  for an hour). The API refuses the delete until you choose
  (`DELETE /api/workspaces {name, agents: "stop" | "move", agentsTo}`;
  409 `has_agents` names them). `workspace delete` on the command line
  says how to move or remove them first. Agents whose workspace is
  already gone show again on the Agents page, under its old name, with a
  note that Move to workspace… gives them one.
- **A big helper shows the model it ran on.** A helper with big tool
  results at both ends of its transcript (one reading many files) showed
  its agent's model, not its own. Den read only 64 KB at each end and
  then fell back to the model Claude Code had picked for the agent. Now
  it scans for the helper's first answer, once, and never falls back to
  that pick.
- **Restart Den's Keep waiting shows only when it should.** It showed
  from the first second. It now appears only after
  `ui.restart_wait_seconds`, with the command line.
- **Import right after Den stopped an agent (D72).** Stopping an agent
  writes a last line to its conversation. Stop, remove and import within
  a minute was refused as "still open in another terminal". A write that
  comes from Den's own stop of a removed agent no longer counts.
- **An agent belongs to a project and a repo, stored, never guessed
  (D65).** A service's quick panel used to guess an agent's repo from
  its folder. An agent started in the workspace's own folder, in a
  worktree, or one that was stopped, dropped off its service. Now each
  agent's record holds its project (its workspace, for now) and,
  usually, one repo. Den proposes the repo from the folder when the
  agent starts or is brought in. The Start dialog has a Repo field
  (Start agent here picks the card's repo; None means the whole
  project). The agent's pane shows "<project> › <repo>" with Change.
  Under Agents, the quick panel lists "On this repo" first, then "Also
  in <project>" (closed, with a count). Stopped agents show dimmed,
  with Start. A repo that is gone shows "repo missing" with Re-link.
  The link survives a Den restart, Restart, Start fresh, rotation,
  a persona change, bring-in and a move. `agents link <id> --repo
  <repo>` and `agents unlink <id>` set it, as does `POST
  /api/workspaces/:ws/agents/:id/link {repo}`; only a person can.
  Existing agents are linked once from their folder. `agents doctor`
  lists any on no repo, or whose repo is missing.
- **A workspace's name is what you type (D70).** A workspace now has a
  name ("back office") and a slug made from it ("back-office"). The slug
  is what folders, links, session names and the command line use, and
  every place that takes a workspace takes either: creating one, adding
  a repo to it, starting an agent in it, its pages and its API. Before,
  a name with a space could be created, and then adding a repo, starting
  an agent, or opening its Local dev page refused it. Workspaces already
  made with spaces move to their slug when Den next reads the config,
  keeping what you typed as their name. Creating one that already
  exists, by name or by slug, is refused (it was overwritten). Rename
  changes only the name, so nothing that points at the workspace breaks.
  When one workspace's agents can't be listed, its section says so in
  place instead of over the whole page.
- **Shift+Enter adds a new line in an agent's pane, and never sends
  (D66).** When the agents list didn't carry the pane's agent (another
  workspace in scope, or for a moment during a restart), Shift+Enter
  sent a plain Enter, and Claude Code sent the prompt. Now a pane keeps
  its runtime's soft newline, and one it never learned is Claude Code's
  ESC CR, never Enter. Every row from the server says what Shift+Enter
  sends; a plain session's is Enter.
- **The agents list lines up again when helpers run (D62).** The count
  of an agent's running helpers sat in the status-dot column, so that
  row's name moved right and was cut. The count is now a small chip on
  the agent's second line ("2 helpers"), and a click on it opens the
  list of its helpers. A helper's row gives its title the first line,
  with its status, time, tool and model on the second.

### Migrations

- Set this install's address once: `<cli> web url https://<name>.<your domain>`
  (an install with an edge route gets it at the next start; confirm it
  the same way). Scripts that matched "workspace" in Den's output
  should match "project".

## [0.4.36] - 2026-11-12

### Fixed

- **A very large agent transcript no longer crashes Den (D76).** With an
  agent whose conversation had grown to gigabytes, `agents list` and the
  web server ran out of memory (about 4 GB) and died; the server crashed
  again on every start. Reading an agent's helpers read its whole
  transcript, and what it kept held on to every piece it read. Now it
  reads only the transcript's end, then only what is added, and keeps
  nothing that holds the rest. A transcript of gigabytes costs what a
  64 MB one does.

### Added

- **`agents.helpers.read_max_mb`** (default 64): how much of an agent's
  transcript its helpers' states are read from. A helper whose
  notification is further back gets its state from its own files.

### Migrations

None.

## [0.4.35] - 2026-11-12

### Added

- **Auto mode for agents (den#48).** A fourth permission mode beside Ask
  for everything, Auto-approve edits and Auto-approve all: Claude Code's
  own `auto` mode, where its own check runs routine actions and blocks
  risky ones without asking. Pick it in Start's Advanced, or set it on a
  persona (`permission_mode: auto`). An agent in auto mode is tagged "auto
  mode" in its row. Use it when an agent works beside sessions that run
  in auto mode: Claude Code holds a message from a session in another mode
  until a person approves it.
- **A workspace's permission mode.** `<cli> agents permission -w <ws>
  auto` sets the mode that workspace's agents start in when the start
  names none, over their persona's (`<ws>.agents.permission` in
  config/local/workspaces.yml). Start picks it first and says so. No mode
  shows it; `--clear` removes it. A person's command only.
- **Resume after a restart, per agent (D59).** An agent's ⋯ menu has
  "Resume after a restart": on, the agent resumes on its own when Den
  restarts; off, it waits for your click. Until you set it, the agent
  follows its persona (standing personas resume; others wait). From the
  CLI: `<cli> agents set <id> resume_on_restart on|off|default`. A
  person's setting only.
- **`agents doctor`** now lists the permission modes, what each one means,
  whether this Claude Code takes auto, and (with `-w`) the workspace's
  mode.

### Changed

- **Auto mode needs a Claude Code that has it.** Before an agent starts or
  resumes in auto, Den reads the modes the installed Claude Code lists.
  Where auto isn't one, the start is refused, naming the modes it takes:
  update Claude Code, or pick another mode.

### Fixed

- **An agent keeps its permission mode on every resume.** An agent that
  took its persona's mode resumed in whatever that mode was at the time,
  so a persona or workspace changed later changed it too. Den now records
  the mode an agent starts in, and every resume uses it: a click, Resume
  all, and the resume on its own after a restart.
- **A link to an agent no longer takes the keyboard back.** When a page
  opened from a link and you moved to the list before the terminal
  connected, the terminal took the keyboard from where you went.
- **Double-clicking an agent's tab renames it again.** The click that
  picked the tab moved the keyboard to its terminal just after the name
  field opened, and the field closed.
- **A window opened from an agent's link no longer takes its size.** With
  a real Claude Code, a second window opened on the same agent sized the
  terminal to itself at once, and the first window redrew. Claude Code
  asks the terminal questions when it starts (what kind it is, where the
  cursor is), and the new window's terminal answered them as if someone
  had typed. Now only your own keys, paste or IME input take the size; the
  answers still reach the agent. A newly opened window follows the size
  until you type in it or press Take over.
- **Clicking an agent puts the keyboard in its terminal, wherever you
  click it (D58).** Picking an agent from the list already did (0.4.31).
  Now a click on its tab, on a tile's bar (off its buttons), or a link to
  it (⌘K, another page's Open) does too, so the next key goes to the
  agent. Enter or Space on a tab keeps the keyboard on the tabs. A link
  puts the keyboard there without taking the terminal's size.
- **A helper's row shows the model it ran on.** With agents' subagents on
  Sonnet or Haiku (0.4.31), a helper's row could still say the agent's own
  model. It now reads the model from the helper's own transcript first.

### Migrations

- None needed.

## [0.4.34] - 2026-11-12

### Added

- **Drop or paste a file into an agent's terminal (AG-DROP).** Drag files
  onto an agent's terminal pane, paste a copied file or screenshot, or
  press Attach in its pane bar (the way in on an iPad). The browser can
  be on another machine: the file travels over Den's own HTTPS, with no
  shared folder. Den writes it on the agent's machine, under
  `<state>/uploads/<session>/`, and types its path at the cursor, as a
  terminal's drop does (quoted when needed, no Enter). Pasted text still
  pastes as text. Each file shows its progress, then "attached" or why it
  wasn't. Settings: `agents.uploads.max_bytes` (default 25 MB),
  `keep_days` (default 7, then removed) and `dir`.
- **Files back to your browser (AG-DROP-2).** ⌘-click (Ctrl-click) on a
  file path an agent prints now opens a menu: Download, Open in your
  editor (when Settings names one), and Copy path. Download brings the
  file to the machine your browser is on, from the agent's workspace or
  its uploads. Before, ⌘-click only opened the editor or copied the path,
  which doesn't help from another machine. `<cli> agents files <id>`
  lists an agent's uploads.

- **Services agents reach only through their API (D47).** A repo's
  manifest can say `agents: api_only`, with `data_paths:` and an OrbStack
  `machine:`. Every den-claude agent then gets denied, with a reason, when
  it goes around that service's API: `docker exec` or `cp` into its
  containers, mounting or inspecting its volumes, a `docker compose`
  exec or run on its project (also after a `cd` in the same command),
  reading or writing its data, or reaching its machine. Each denial is
  audited with the agent's id, and `agents doctor` lists the services and
  the last denial. It is a guardrail, not a security boundary: an
  agent that can reach the Docker engine can still get around it. codex
  and gemini don't enforce it, and doctor says so.

- **Agents started before Hub was connected get its tools on restart
  (D44).** A running agent keeps the tools it started with. Its row and
  pane now say "Hub tools arrive on restart", with a Restart that waits
  for its turn to end and keeps its conversation. After Connect or
  Disconnect, Settings › Agents › Hub offers to restart those agents at
  their next idle. `agents restart <id>` does the same from the CLI, and
  `agents doctor` lists them. An agent's new MCP tool `whoami` says
  whether Hub's tools are its own, so it no longer tells the person to
  make a token.

- **Agents hear about Hub comments before they stop (D41).** When an
  agent is about to finish and more Hub comments wait on it than when it
  was last told, it is asked once to call `hub_inbox` and answer them.
  The check takes two seconds at most and never stops an agent when Hub
  is down. `hub.inbox_on_stop: off` turns it off.

- **A link to one agent (D43).** `/agents?agent=<id>&ws=<workspace>`
  opens that agent: a running agent's pane, with the keyboard in it, or a
  stopped agent's details. Another tool can link an agent's name here. An
  agent that isn't there gets a short note.

- **An agent sends an import pack to Hub (D52).** `<cli> hub push <dir>`
  runs inside an agent Den started. It stages the pack (pack.json and
  blobs/), uploads the files Hub lacks, and prints Hub's dry run.
  `--request "<why>"` also asks a person to apply it, and prints the link
  where they approve it in Hub. Hub's own limits and errors are shown as
  Hub words them.

### Security

- An upload goes only to a session the person can already type into:
  the terminal's own checks, CSRF, sign-in beyond loopback, and an
  agent's token for its own session only. The file is 0600 in a 0700
  folder, its name is cleaned (never a folder part), a link in place of
  its folder is never written through, and every upload or refusal is
  audited.
- A download sends only a regular file inside the agent's workspace,
  its own folder or its uploads (links followed, then checked). Anything
  else is a 404 that sends nothing. Each download, and each refusal, is
  audited. Den's state folder (but the agent's own uploads) and the home
  folder's secrets (dotfiles, `.ssh`, `.aws`, `.config` and the like) are
  never reachable, even through a link, or for an agent whose folder is
  the home folder. Path links follow the same rule.
- A repo's secrets inside the workspace are never a link or a download
  either: `agents.files.deny`, globs, by default `.env`, `.env.*`,
  `*.pem`, `*.key`, `*.p12`, `*.pfx` and SSH keys (`id_rsa*` and the
  like). A list of your own replaces it; `[]` turns it off. Names are
  matched in any case, and a path is resolved to the disk's own case, so
  on macOS `.ENV` or `KEYCHAINS` never slips past the rule.
- Every refused upload is audited, the ones refused before the file is
  read too (too big by its size, an ended or unknown session), and so is
  any agent's call refused for its token's scope (`agent_forbidden`) or a
  page's write without its CSRF token.

- **Hub's token never reaches an agent (D52).** Agents used to get the
  install's Hub token in their own MCP config file. Now an agent calls
  Hub through Den, at `/hub/…` on Den's own port, with its own Den token.
  Den puts in the Hub token and who is calling (the agent, its workspace
  and its session) from its own records. Whatever the agent claims about
  itself is dropped. Only Hub's paths for agents pass: MCP, the inbox,
  notifications, imports (packs and design systems), reports, and
  asking to remove a test company or fold one company into another. Anything else gets
  a 404. People and browsers are refused, and they use Hub itself. The
  Stop hook's inbox check (D41) goes through Den the same way. Agents
  started before this get the change when they restart: their row says
  "Hub tools arrive on restart" (D44).

### Fixed

- At 375 px, an agent pane's bar with Helpers and Attach ran past the
  pane's edge, and tapping Attach slid the pane sideways. Its buttons now
  take a line of their own and wrap.
- A too-big upload's message names the distribution's own config file.

### Migrations

- None needed. Running agents pick up Den's proxy on restart.

## [0.4.33] - 2026-11-12

### Fixed

- **An agent's terminal no longer repeats and garbles text when several
  tabs show it (D54).** A session has one terminal size, set by the view
  in use. A view at another width drew the agent's redraws at its own
  width, so each redraw of Claude Code's prompt left another copy of it
  behind. Now every other view draws at the session's size (scrolling
  sideways when it is wider than the pane) and says "Sized by another
  view", with Take over. Typing, Take over, or picking the agent from
  the list sets the size. Loading or reloading a page on it, focusing
  or showing a tab never does, so tabs no longer take it from each
  other. A lone view always sizes it, and when the view in use closes,
  the one left takes over.

## [0.4.32] - 2026-11-12

### Added

- **A stopped agent's details, from its row (D45).** On the Agents tab,
  a click on a stopped agent's row (or Enter on it) opens its details
  beside the row: its name and persona, how and when it ended, the last
  thing it was asked, its last line of output (secrets hidden), and its
  workspace and folder. Resume (or Start fresh), Remove and "Show its
  output" are in it. Esc or a click outside closes it, and the keyboard
  goes back to the row. On a phone it is a sheet at the bottom. The row
  keeps its own Resume button.

- **Hub in ⌘K (D51).** When Hub is set up, "Hub" is the first entry in
  ⌘K. Enter opens it in this tab, and ⌘-Enter (Ctrl-Enter) opens it in a
  new one. When Den can't open Hub, the entry is greyed, says why, and
  goes to Settings › Hub.

- **⌘-Enter in ⌘K opens a new tab (H4).** Any entry that goes to a page
  (a page, a service, a setting, an agent, a workspace) opens in a new
  tab with ⌘-Enter (Ctrl-Enter) or ⌘-click, as in Hub's own ⌘K. The
  footer says so. Entries that act, such as Restart, just run. A
  command a plugin adds can give its page as `href` to get the same.

### Changed

- **The rail's Hub opens in this tab (D51).** It is a plain link now, so
  you can go back and forth between Den and Hub. ⌘-click (Ctrl-click) and
  middle-click still open a new tab. The company's name in Settings ›
  Agents › Hub is a plain link too. Hub stays at the bottom of the rail,
  directly above Settings.

### Fixed

- **Pop-overs close when you press outside them (D50).** The helpers
  list, a stopped agent's details and a pinned service's panel now close
  on any press outside them, or on Esc, and the keyboard goes back to the
  button that opened them. Before, the helpers list ignored a click
  outside it, and the other two missed a press that a terminal took. A
  press inside, or in a menu or confirm over them, never closes them. In
  the helpers list, "Clear done" and Close now sit in the top-right
  corner. On a phone, a tap outside a sheet puts the keyboard back too:
  on the row, or on ☰ when the pin that opened it is in the closed menu.
- **The keyboard stays on the pane bar.** When an agent's pane bar
  refreshed (a helper started or finished, or the list's regular check),
  it redrew every button, and a focused button such as Helpers lost
  focus. The same happened just after Esc closed the helpers list. Now
  the bar redraws only when something on it changed, and the button you
  were on keeps focus. A button whose action failed (a refused Stop)
  still comes back on at the next refresh.
- **Helper counts in words (D48).** The pane bar's Helpers button
  showed "Helpers (5)" and then a coloured pill with a second, unlabelled
  number, and the pill was hard to read in some themes. Now it is one
  label: "Helpers · 2 running", after a small pulsing dot, while any run,
  and "Helpers (5)" when none does. "All helpers" follows the same rule,
  and an agent's row says "2 running" in place of its pill. Text on an
  accent background now always uses the theme's on-accent colour, which
  the theme contract holds to 4.5:1 contrast.
- **Hub stays in the rail (D49).** Once Hub is set up, the rail always
  has a Hub item. Before, it vanished whenever Den couldn't reach Hub (a
  restart, a 502) or hadn't connected yet, which left no way across. Now,
  when Hub can't be opened, the item is greyed, goes to Settings › Hub
  and says why: not connected yet, can't reach Hub, a settings problem, or
  an address that isn't https. When Hub sends no company page, the item
  opens Hub's own address. An http Hub on a `.localhost` name opens too.
- **A stopped row keeps its name readable (D37).** In a narrow list, a
  long chip such as "Ready to relaunch (3 compactions)" squeezed the name
  to one letter and ran past the row. Now the name keeps room for six
  letters or so, and the chip ends in "…" (its tooltip has it whole).

### Migrations

- None needed.

## [0.4.31] - 2026-11-12

### Changed

- **Agents' subagents run on Sonnet (den#3).** Every subagent a
  den-claude agent starts runs on Sonnet by default. **That includes
  Explore**, which before ran on the agent's own model. Den passes the
  model forced, so a subagent's own definition can't choose a costlier
  one (Claude Code 2.1.257 or later). Set `agents.subagents.model` to
  change it for the org, or a persona's `subagent_model` for one
  persona; `inherit` means Den sets none, as before.
- **No claude.ai connectors in agents by default (den#3).** An agent
  loads Den's MCP only, not the connectors the account added on
  claude.ai. `agents.claude_ai_connectors: true` brings them back.

### Added

- `<cli> agents doctor` shows the subagent model, where it comes from,
  the connectors setting, each persona that overrides it and each
  agent's model as it last started (`--json`: `subagents`). The agents
  list and `/api/sessions` rows carry `subagentModel` and
  `subagentModelFrom`; the agent's pane bar shows "subagents: sonnet".
- `agents doctor` warns when Claude Code is older than 2.1.257, where the
  model is only a fallback (`--json`: `subagents.forced`). `<cli> doctor`
  notes `agents.subagents` or `agents.claude_ai_connectors` set in
  `config/local/user.yml`, where they do nothing (they are the org's).
- **Picking an agent puts the keyboard in its terminal (D40).** On the
  Agents tab, a click on an agent's row (or Enter on it) focuses its
  terminal as soon as it can take keys, whether its pane was already
  open or not, so you can type at once. A Shift- or ⌘-click, which adds
  a pane alongside, leaves the keyboard in the terminal that had it,
  while that terminal is still in sight. Where only one pane shows (Tabs,
  or a phone), the added pane comes to the front and takes the keyboard.
  If you click or Tab somewhere else before the terminal is ready, it
  doesn't take the keyboard when it connects. A pane whose session ended
  never takes the keyboard.

### Migrations

- None needed. To keep subagents on the agent's own model, set
  `agents.subagents.model: inherit`. To keep claude.ai connectors in
  agents, set `agents.claude_ai_connectors: true`.

## [0.4.30] - 2026-11-11

### Added

- **`agents.turn_read_max_mb` (D39).** How far back from its end Den
  reads an agent's transcript to tell whether it is mid-turn, in MB
  (default 8). Past it, Den can't tell: a persona change asks first,
  Write handoff goes ahead, and an automatic relaunch waits. Each
  verdict is kept while the transcript's size and modification time
  stay the same.

### Fixed

- **An agent that compacted no longer reads as mid-turn forever (D39).**
  After a compaction, Claude Code writes the summary as a user record.
  Den took it for a prompt with no answer yet, so an agent that compacted
  and then sat idle stayed "mid-turn": **Write handoff** got 409 every
  time. Den now passes over records that start no turn when it decides
  whether a turn is going: a compaction's summary, a person's `!` command
  and its output, and a local command (`/cost`) with its output. It also
  reads further back from the end of the transcript until it finds a
  turn. A compaction is followed by its attachments, often more than the
  64 KB Den read, and Den then read the conversation's first prompt
  instead. A compaction in the middle of a turn still reads as busy, and
  a prompt after the summary is a turn as before. The same records no longer
  count as a conversation's title, keep a helper "running", or count as
  prompts or corrections in `<cli> usage`.

### Migrations

None.

## [0.4.29] - 2026-11-11

### Added

- **Helpers under the agent in front (D34).** On the Agents tab, the
  agent whose pane is showing lists its active helpers (running and
  idle) under its row: running first, nested, at most
  `agents.helpers.row_max` (default 4), then **All helpers (n)**, which
  opens the Helpers list. Every running agent's row counts its running
  helpers. Done, failed and stopped helpers are never listed under a
  row; they are in the Helpers list.
- **Clear done for an agent's helpers (D34).** In an agent's Helpers
  list: hides every helper that is done, failed or stopped, in this
  conversation and earlier ones. Running and idle ones stay, and one
  that ends later shows as usual. **Show cleared (n)** shows them
  again. The clear is kept per agent in its own files, so it survives
  restarts, relaunches and rotations; Claude Code's files are never
  touched. Clearing is a person's (an agent's token is refused) and is
  audited. `<cli> agents helpers --all` and MCP `agent_helpers {all:
  true}` list cleared ones too; by default they are only counted
  (`clearedCount`). The route is `POST
  /api/workspaces/<ws>/agents/<id>/clear-helpers`.
- **Console links: "⌘-click to open" (D35).** Hovering a link in an
  agent's console says how to open it (Ctrl-click off a Mac).

### Fixed

- **`web down` under load.** When `lsof` or `ps` took longer than 5 s
  (a busy machine), `web down` read that as "no server", answered
  `stopped: false`, and left the server running. A slow lookup is now
  tried again with a longer limit; if it still can't answer, `web down`
  and `web restart` exit 1 and say they couldn't tell, instead of "not
  running". `DEN_LOOKUP_TIMEOUTS_MS` (comma-separated ms) sets the tries'
  limits; the default is 5000,20000.
- **`web restart --json` and `web down --json` after an error.** A
  restart that couldn't stop the old server answered `ok: true` because
  the old one still answered; it now answers `ok: false` with the error.
  A `down` that couldn't tell answered `stopped: true`; it now answers
  `stopped: false`, and `running: null` when the server doesn't answer
  either (unknown, not stopped).
- **Links in Safari (D35).** A ⌘-click on a link in an agent's console,
  and Visit ↗ on the Services page and in its menus, open through a real
  link (`target=_blank`, `noopener noreferrer`), which Safari doesn't
  block as it did `window.open`.
- A bad key or value under `agents:` or `sessions:` in the config (a
  typo such as `agents.helpers.collapse_done`) made the Agents page's
  routes answer 500. They now answer 422 `config_invalid` naming the
  key, and the Agents page shows the config error page. Only the agent
  and session commands and routes stop: services, logs, tests and the
  edge carry on. `<cli> doctor` names the bad key with its file and path
  (a ✗ row, and `config:agents` / `config:sessions` in `--json`).

### Deprecated

- `agents.helpers.collapse_done_minutes` no longer does anything: the row
  doesn't fold helpers by time any more (a person clears them). It is
  still accepted so configs keep working; `<cli> doctor` notes it.
  `active_minutes` is unchanged.

### Changed

- **Stopped agents take one line each (D37).** They sit in one
  **Stopped (n)** group at the bottom of the Agents list, open with 3 or
  fewer and closed with more, kept as a person leaves it. Each row: a
  hollow dot, the name, a Stopped, Exited or Interrupted chip, when,
  **Resume**, and **⋯** with Start fresh and Remove. The persona, id,
  runtime, folder and why are in the row's tooltip and in its pane. A
  stopped agent no longer offers Rename on the page (the CLI still does)
  and shows no helpers.
- With a bad `agents:` key, `<cli> agents list` and `agents helpers`
  refuse too, naming it, and so does the helpers route (422), as the
  Agents page does; before, they ran with defaults. Stopping an agent
  still works. A bad `sessions:` key matters only when a plain session
  starts; `validate` and `doctor` name it.
- Those errors now start with the config file and leave the value out
  (`config/den.yml: agents.max_concurrent: must be a whole number of at
  least 1`, no longer `… (got 0)`), as the other config errors do: they
  name keys, never values. `<cli> validate` prints them that way.

## [0.4.28] - 2026-11-10

### Added

- **An agent's helpers (D32).** When an agent starts helpers of its own
  (Claude Code's Agent and Workflow subagents), Den shows them, read-only:
  under the agent's row on the Agents tab, in a **Helpers (n)** list from
  the pane's bar, and as a count on the rail's Agents item on every page.
  Click one to read its transcript: what it was asked, its answers, and
  its tool calls in a few words. Den can't stop or steer a helper, and
  says so; to change what one does, tell the agent. Helpers from the
  agent's earlier conversations are folded under "Earlier (n)". A
  helper's own helpers sit under it, and a running one is listed first,
  with the helper it belongs to. Also
  `<cli> agents helpers <id> [<helper>]` (`--all`, `--limit`, `--json`),
  the MCP tool `agent_helpers`, and the routes `GET
  /api/workspaces/<ws>/agents/<id>/helpers[/<helper>]` and `GET
  /api/sessions/helpers`.
- **Hub in the rail.** Once this install is connected, the rail has a
  **Hub ↗** link above Settings: the company's page on Hub, in a new tab,
  with a count of the threads waiting on you. When Hub rejects the token
  or forbids the role, the link is greyed and goes to Settings › Hub.
- **Connect sends `den_url`:** this Den's edge address, when it has one
  (https, else `http://<name>.localhost`), so Hub can link back to it.
- **`agents.helpers` settings:** `active_minutes` (default 10: no activity
  this long and not known done shows idle) and `collapse_done_minutes`
  (default 30: done helpers fold away after this).

### Changed

- **Connect to Hub from a `.localhost` address.** An edge on this machine
  reached over http (`http://<name>.localhost`) now counts as this
  machine, like localhost.
- **Disconnect asks first,** saying it revokes this Den's Hub key on Hub
  and that agents lose Hub until you Connect again.

### Fixed

- The Agents list no longer drops keyboard focus every few seconds: its
  refresh kept redrawing it. Focus stays on the row or button it was on.

### Migrations

- `helpers` under `agents:` is now a reserved key (D32's settings). A
  distribution with an agent whose id is `helpers` must rename it.
  Nothing else: `agents.helpers` is optional.

## [0.4.27] - 2026-11-10

### Added

- **Connect to Hub (HUB-1.7).** Settings › Agents › Hub has **Connect**:
  type Hub's address, sign in on Hub, pick the company and approve this
  install, and you come back connected. Nobody copies a token or edits
  config. Den uses PKCE and a single-use state; the token goes to the
  install's own secrets store (1Password or Doppler), else to a 0600
  file in Den's state dir, and never to a page, log or command line.
  **Disconnect** revokes it on Hub first. A token Hub no longer accepts
  shows **Reconnect**; a role that may no longer connect says to ask a
  Hub admin. The row shows the company (a link), your role, who signed
  in and this install. Doctor's Hub row names the company and role.
- Agents' Hub MCP server uses Hub's own `mcp_url` from Connect, and
  sends `X-Den-Agent-Id` (the agent's stable id) for attribution.

### Changed

- Hub status comes from Hub's `GET /connect/whoami` (it was the
  `hub_whoami` MCP tool).

### Fixed

- **Saving to 1Password never makes a second item.** A save created a
  new item whenever reading the old one failed, even for a timeout, so a
  slow `op` could leave two items with one title (which `op` then
  refuses). It now creates only when `op` says the item isn't there, and
  otherwise shows `op`'s reason. A failed create shows create's own
  reason (say, a vault that isn't available), not "isn't an item".
- `op`'s `[ERROR] <date> <time>` prefix is gone from the messages Den
  shows.
- After the admin password is saved to the install's store, the note
  says so: "Admin password kept for this session and saved to <store>".

### Migrations

- None. A `hub.token` set by hand keeps working. `hub.token` may now
  also be a source (`file:`, `keychain:`, `env:`), and `hub.mcp_url` is
  new and optional.

## [0.4.26] - 2026-11-10

### Security

- **A secret saved to 1Password is never on a command line.** `op`
  wrote the value as an argument (`field[password]=<value>`), which any
  process on the machine can read while `op` runs. Saving the admin
  password (and every other 1Password write) now reads the item as JSON,
  changes the one field and passes it on `op`'s stdin (`op item edit`, or
  `op item create -` for a new item). The item's other fields are kept.
  Nothing to change in config. A sweep of Den's other commands found no
  other secret in argv: sudo and Doppler already read theirs on stdin,
  and agent keys go in the environment.

## [0.4.25] - 2026-11-10

### Added

- **Agents can use Hub (HUB-1.5).** With `hub.url` and `hub.token` (a
  secret ref in this install's own store) set, every agent Den launches
  gets Hub's MCP server, so it can search Hub and publish docs and mocks
  there. Hub knows the team from the install's token and the project from
  the workspace's repos. The token stays in the agent's own 0600 MCP
  file. Agents use Hub's tools without asking (`hub.allow_tools`, default
  on; off, they ask like any tool). Settings › Agents › Hub and `doctor`
  say whether Hub is connected, and to which team. Nothing changes
  without `hub.url`. See docs/distributions.md, "Hub".

### Fixed

- **Rotation wording.** Add override with no target says "Pick an
  agent", not "Pick a agent". An install select's inherit option is short
  ("inherit (auto)"), with where it comes from in the tag beside it, and
  a select never cuts its words at 375 px.
- **doctor, an older session host.** A host from an earlier version, with
  no service host behind it, is ℹ "older host (pid N)", not ⚠ "unknown":
  it picks up this version the next time it exits, and nothing needs
  doing.

## [0.4.24] - 2026-11-10

### Fixed

- **Visit opens in Safari (D27).** Visit, in the service panel and the
  rail's ↗, is now a real link (`target=_blank`) instead of a button that
  called `window.open`, which Safari's popup blocker stopped. The panel
  also holds its 5 s repaint while a pointer is down in it, so a click
  is never lost to a repaint between press and release.
- **Signing in from another machine (D29).** On an unclaimed Den with
  `web.owner_github` set, "Sign in as @login" is the primary button. The
  button that only works on the Den machine says so: "On <host> itself:
  connect GitHub". With only `web.allowed_github_org`, the page says to
  open it on that machine, or to set `web.owner_github`.
- **Rotation overrides are picked by name (D30).** Settings › Agents ›
  Rotation's Add override form has searchable pickers (type to filter,
  arrow keys, Enter) for the agent, persona, workspace or service, and a
  choice for each value, never a typed id. The overrides table shows
  names; an override for something that is gone is greyed, with Remove.
  At 375 px the table stacks into cards, so no word breaks mid-letter.
- **doctor, where it runs.** In login mode (as installed), the server and
  session host in the desktop session show ℹ, not ⚠. An older session
  host still serving, with the service's own host standing by, is ℹ
  "Nothing to do", not "unknown ✓". The version-manager node warning at
  `service install` prints once, for the web job.

## [0.4.23] - 2026-11-10

### Added

- **Agents relaunch from their handoff by themselves (D28).** When an
  agent's rotation is due (after `after_compactions` compactions, or its
  pull request merged), Den asks it for its handoff at its next idle,
  never mid-turn, and relaunches it once the handoff passes: a fresh
  conversation with the same name, persona, workspace and folder. A toast
  and the audit log say so, and the old conversation is kept. Den asks
  twice at most, then falls back to asking you.
- **The rotation callout has buttons, running or stopped**, on the row and
  in the pane bar: Relaunch now (asking for the handoff first if needed),
  Write handoff, Keep this conversation (with "Don't ask again for this
  agent") and Settings. It says what happens next and where the settings
  come from. Before, a running agent got a message and nothing to press,
  and Stop then Start showed the same message again.
- **Rotation settings at every scope.** `after_compactions` (a number or
  `never`), `on_due` (`auto`, the default, `ask` or `off`) and
  `on_pr_merged`. The most specific wins: agent, persona in a workspace,
  persona, workspace, service, this install, org config. Settings › Agents
  › Rotation and `<cli> agents rotate` set them; `<cli> agents rotate <id>
  --show` names where each value comes from. `<cli> agents keep` and
  `<cli> agents handoff` are the callout's buttons. A change applies to
  running agents too.
- Resume (or Start) on a due agent follows `on_due`: `auto` relaunches it
  from its handoff, `ask` refuses with the callout's choices, `off` goes
  on with the same conversation.

### Fixed

- **`web restart` with the service installed** restarts the launchd job
  and names its pid and the service's log. Before, it started a plain
  server, said "started", and that server died seconds later because
  launchd had brought the job back onto the port. `web up` starts a job
  that isn't answering; `web down` refuses and names `service uninstall`.
- The "port in use" message no longer says to kill whatever holds the
  port, which killed the service. It names `service status` and `web
  restart`.

### Migrations

- None required. Rotation now relaunches by itself (`on_due: auto`). To
  keep den#4's behavior (a person relaunches), set `on_due: ask` under
  `agents.rotate` in the org config, or `<cli> agents rotate on_due ask`.
  `agents.rotate.standing` still works; a persona override replaces it.

## [0.4.22] - 2026-11-10

### Added

- **Opt-in: agents meant to keep running across logout (D18, D20).**
  `service install --mode always` installs the web server and the session
  host as LaunchDaemons that run as you (`UserName`): they start at boot
  and are meant to keep running when you log out of the desktop, and so
  every terminal and agent. It is not yet proven across a logout: `service
  help`, `--plan`, install, `doctor` and the agents page say so. It takes your admin password once (sudo); `--mode login`, the
  default, keeps LaunchAgents in the desktop session (they stop at
  logout). Without `--mode`, install keeps the mode already installed.
  Switching removes the other mode's jobs.
- **The session host is its own launchd job** (`<label>` with `.web` →
  `.sessions`), in both modes, so it runs in the mode's session whoever
  starts the first terminal: before, it inherited the launchd session of
  whatever started it, and one started from the desktop ended at logout
  with every agent in it. `<cli> sessions` and agents wait for the job.
- **Full Disk Access for Den, not for every node program.** The host job
  runs a copy of node Den owns, `<stateDir>/bin/<cli>-sessions-host`
  (0700), the path to grant Full Disk Access to (protected folders: other
  volumes, Desktop, Documents); agents inherit it. Install refreshes the
  copy when node changes and says when the grant must be given again (a
  new signer, an ad-hoc signed node). A node that can't be copied
  (Homebrew's) is run directly, and install says so.
- **Where it runs, shown honestly.** Every session records the launchd
  session its host ran in (`launchctl managername`). The Agents page tags
  each agent **Stops at logout** (the desktop session; tap for the fix) or
  **No GUI** (kept across logout: no login keychain, no GUI apps; 1Password
  through the service-account token, headless browsers, Full Disk Access
  for protected folders). `doctor` ends with **where it runs**: the
  server's and the host's session, Full Disk Access and the path to grant,
  and the service's mode. `web up` from an ssh (Background) shell says what
  a server started there means.
- **Rename, visible (D25).** **Rename…** in an agent pane's ⋯ menu and
  **Rename** on a stopped agent's row, by touch or keyboard, and
  `<cli> agents rename <id> <name>` (`--clear`: back to its id). Before,
  only a double-click on an open tab renamed one.
- **Agents tell apart in a list of sessions (D24).** Den names each
  Claude Code agent's session `<cli>-<ws>:<name, else id>` (`--name`) at
  start and resume, so another session listing its peers sees which agent
  is which, not a generic name. A rename shows at its next start or resume.

### Fixed

- **`service install` said running while its job crash-looped (D26).** A
  plain `web up` server of the same install on the port answered the
  check, while the job failed to start on the taken port. Install now
  stops a plain server of this install first, and says running only when
  the server answering is the job's own process; `service status` says
  when another process holds the port. `--plan` says when install would
  stop one.
- **`service status` names a job whose plist is present but not loaded**,
  with the `launchctl bootstrap` that loads it (`sudo` for a LaunchDaemon);
  `doctor` shows it too.
- **Tests never reach this machine's launchctl, gh or vendor CLIs**, even
  through a spawn without `env`: the inert stand-ins are now first on the
  real PATH (jest's globalSetup), not only on each test file's sandboxed
  `process.env`.

### Migrations

- None required. An existing install keeps its mode (login). To try
  keeping agents running across logout (not yet proven), run
  `<cli> service install --mode always` once (one sudo), then grant Full
  Disk Access to the path `doctor` names if agents read protected folders.
- `<cli> service` with no subcommand prints its help (before, an error).

## [0.4.21] - 2026-11-09

### Added

- **Every developer connects GitHub from the browser (D17).** A company
  makes its own Den repo, every developer runs their own instance, and
  everyone opens the same edge URL (such as `https://den.local.<zone>`,
  whose DNS says 127.0.0.1). Before, they all got the signed-out page with
  no way in from the browser: behind Docker Desktop, OrbStack or a TCP
  passthrough the edge sees a gateway's address, so Den couldn't tell a
  browser on its own machine; the one-time link needed a terminal, pairing
  needed Settings, and Sign in with GitHub needed an owner already linked.
  Now, while an instance has no owner, the signed-out page leads with
  **Connect your GitHub account**:
  - **This is my computer** (for a member of `web.allowed_github_org`):
    a top-level round trip through `http://localhost:<port>/attest`, which
    only a browser on this machine reaches, back to the edge page with a
    short-lived, single-use code bound to that edge hostname and signed
    with `web.secret` (in the URL fragment, never logged; only to this
    Den's own edge hostnames). The GitHub sign-in that follows makes a
    member of the org the owner and signs the browser in. The proof alone
    never makes a session (any program on the machine can reach
    localhost), so the GitHub approval is always the person's.
  - **Sign in as @login** (`web.owner_github`): that login claims it from
    any browser, such as a laptop reaching a devbox.
  - Anyone else is refused with the reason (not a member; a member but not
    on this computer; not that login; a private membership the GitHub App
    can't read, naming the fix). With neither set, the page names both
    settings and offers no claim.
- **`create --github-org <org>`** writes `web.allowed_github_org` into the
  team config; without the flag it uses the GitHub owner of the repo the
  new folder is in, else writes a commented line and says to set it
  (`create --json`: `githubOrg`, null when unknown).
- **`web up`, `web restart` and `service install` record
  `web.owner_github`** in `config/local/user.yml` from `gh api user` when
  `gh` is signed in, no owner is linked and it isn't set, and print it.
  When `gh` isn't signed in, they and `doctor` say so, with the fix
  (`gh auth login`, or set `web.owner_github`).
- **doctor** shows who may claim the instance (`web:owner` in
  `doctor --json`), and fails when there is no owner, neither setting, and
  the edge is reachable from other machines.
- **`web.login_link_ttl` (D16)**: how long a sign-in link lasts, 5 minutes
  unless set (it was 60 s, and expired while people switched windows);
  30s to 60m. `web login` shows the time left while it waits.

### Fixed

- doctor no longer shows `usage (invalid config) ✗ unavailable: no selector
  for this kind` on every fresh install (D9). Usage sources are all read at
  once, so the row names them (`claude-code (implicit)`), as any strategy
  kind with no selector of its own now does; never a failure. The state
  column lines up past 20 characters.
- **Every page was broken for a distribution whose name has a hyphen**
  (`acme-den`), since 0.4.20 at least. `header.js` put the
  `__DEN_CLI__` placeholder inside a variable name, so the served file
  read `let _acme-denConfig`, a syntax error: no page mounted anything,
  the signed-out page included ("Error / local"), and Settings showed an
  error. A new check fills every served page and script with hyphenated,
  digit-bearing and short names and parses each one, and no placeholder
  may touch a name's letters.
- `/attest` reached through the edge shows its own "only on the computer
  this Den runs on" page, not the generic signed-out one.
- doctor, when `web.owner_github` isn't set but `gh` is signed in, says to
  run `web restart` to record it (not that gh isn't signed in).

### Changed

- The sign-in smoke runs against a remote browser with `DEN_PW_WS` (a
  Playwright run-server): WebKit from Playwright's Linux image when the
  shell can't start a GUI app (CONTRIBUTING.md).
- The GitHub code on the sign-in page has its copy button right beside it,
  on its line (as every command on that page), at any width.
- Tests put a stub `launchctl` first on PATH, as for gh and the agent
  CLIs: no test can reach this machine's real launchd.
- Pages, `--version`, doctor and the server agent's name say the brand's
  name (`brand.name` in the org config: "Sign in to Acme Den"), not the CLI
  name upper-cased ("Acme-den") (D11). A `brand.name` with characters that
  could break a page (quotes, `&`, `<`) falls back to the old title.
- `product.cli` in den.yml must be lower-case letters, digits and `-`,
  starting with a letter (as `product.name`). `product.config`,
  `manifest`, `services_dir` and `workspaces_dir` may use letters, digits,
  `.`, `_`, `-` and `/` only: the pages carry these names, and a quote or
  `$` would break their scripts. A value outside that is refused at start,
  naming the key.
- The page behind a `web login` link that asks for its code is a plain
  sign-in page: no shell frame and no request id, the code field focused.

### Migrations

- A `product.cli` or product path outside the characters above now stops
  the CLI and server with a message naming the key: rename it.
- To let your team connect GitHub from the browser, set
  `web.allowed_github_org: <your GitHub org>` in the team config (or run
  `web up` with `gh` signed in, for `web.owner_github`). The GitHub App
  needs the org's Members (read) permission to see private memberships.

## [0.4.20] - 2026-11-09

### Added

- **1Password works for a Den running as a service.** A Den under launchd
  does not read your login shell, so `op` had no
  `OP_SERVICE_ACCOUNT_TOKEN` and every 1Password `secret_env` ref failed
  with a bare "not resolved". `secrets.onepassword.token` in
  `config/local/user.yml` (per machine) now says where the token comes
  from: `keychain:<service>` (macOS), `file:<path>` (mode 600 only) or
  `env:<VAR>` (the default is `env:OP_SERVICE_ACCOUNT_TOKEN`, as before).
  A bad value is refused at config load, naming the key. The token is read
  when a ref is resolved, never cached, and goes only into the `op` child's
  env; it is never logged, stored, put in an error, the activity records
  or an API response.
- **"Not resolved" now says why.** A 1Password ref that fails reports one
  of: no service-account token or session, no access to the vault, item or
  field not found, rate limited, or a short safe summary. A token source
  that fails (keychain item missing, file mode wrong, env var unset) is
  named, never the token.
- **doctor** adds a `1password` row, "this process has no service-account
  token. Set secrets.onepassword.token.", when 1Password is the provider
  and the source yields none (a warning).
- **Settings › Secrets** shows the token's source, never the token
  (`GET /api/settings` gains `op_token_source`, a string).

## [0.4.19] - 2026-11-08

### Added

- **The server agent (ON-6).** Every Den has its own agent, named after the
  distribution ("Acme agent"), for anything about the server itself: set it
  up, add a repo, fix a failing service, change a setting, explain what's
  running. It belongs to no workspace. It is a normal Den agent underneath
  (record, session, Resume, rotation, hooks), with Den's persona `server`
  and the plain-writing rule, in a reserved scope, `den-server`.
  - It acts only through Den's MCP, which serves it the whole Den. Each
    write (`workspace_create`, `repo_add`, `service_try`) is held for the
    person's Allow, so it only reads until they allow one. It starts in an
    empty folder of its own (`<state_dir>/server-agent`).
  - A fresh Den's first page (`/`, while no workspace has a repo) is that
    agent in a terminal framed as the page, with Open in Agents. With an
    installed runtime that carries Den's tools, it starts by itself, with
    "Let's set up <name>. Where are your repos?", with the folder above the
    Den's as the default, in its first turn. With none, the page shows how
    to install one and the manual path for this Den, from its folder:
    `cd <dir>` → `./bin/<cli> repo add <path>` → `./bin/<cli> up`.
  - After setup it is in the rail (`/server-agent`), ⌘K has "Ask <name>",
    and Agents lists it first, under "Server".
  - Its runtime: the page's Runs on picker (`agents.server_runtime` in
    `config/local/user.yml`), else the first installed one with Den's tools.
  - Its model: the page's Model picker beside it (`agents.server_model`),
    with only the runtime's own models, else Sonnet when the runtime has it.
    A new model takes effect at the next start (a fresh conversation).
  - Den's own MCP tools run without Claude Code's own prompt, for this
    agent only (`mcp__<server>` in its settings file's `permissions.allow`).
    Reads just run; each write still waits for the person's Allow in the
    browser, so it asks once. The org's immediate actions (`mcp.actions`)
    still ask in the terminal (`permissions.ask`). Workspace agents are
    unchanged.
  - On a fresh Den, one line above its terminal: "Claude asks whether to
    trust this folder. Choose Yes." Den doesn't answer Claude's folder-trust
    prompt for the person.
  - `GET /api/server-agent`, `POST /api/server-agent/start`,
    `POST /api/server-agent/runtime` and `POST /api/server-agent/model`.
    Only a person starts it or picks its runtime or model: an agent's token
    or claim gets 403.

### Changed

- **The install-den skill does three things only (ON-1, slimmed).** It
  installs Den after checking Node and git, helps pick its name and folder
  (default `~/<name>`), then runs `web up` and hands over the one-time link
  from `web claim-link`: "Den's own agent takes it from there." It no
  longer adds repos, starts services or connects itself to Den's MCP.
- **`npx @monster-orange/den@latest create`.** The skill, the README, the
  docs, `create`'s own `fix` lines and `--help` name `@latest`. A bare name
  could reuse an older Den cached in `~/.npm/_npx`.
- **workspace_create makes the workspace active.** On the person's Allow,
  the MCP's `workspace_create` creates the workspace and activates it, so
  `service_try` can start its services. `service_try` on a workspace that
  isn't active says so in the browser ("Start <service> (this activates
  <workspace>)") and does both on the one Allow. Before, the server agent
  was refused with "Workspace is not active", and nothing it could call
  activated one. `<cli> workspace create` is unchanged.
- **The drafted manifest has a health URL when the dev server's port is
  known.** `manifest_draft` and `repo add` draft
  `health: { local: { url: http://localhost:<port>/ } }` when the start
  script names a port (`--port`, `-p`, `PORT=`) or runs a dev server with a
  fixed default (Vite 5173, Next 3000, Angular 4200, and a few
  more). So the service gets a health check and Visit ↗. `--health` still
  wins. With no port, nothing is guessed.
- **The ON-4 dry run follows the two agents:** install, the setup link, the
  fresh first page, then the server agent's MCP calls, with `repo_add` and
  `service_try` each allowed from the signed-in browser. It now asserts 5
  minutes or less.
- **An accessibility check runs with the tests.** axe-core (WCAG 2.0 and
  2.1 A and AA, plus best practice) scans the rail, an open pinned-service
  panel, the Start agent dialog and the server agent's page, in light and
  dark, at 1440×900 and 390×844. Any violation fails it.

### Fixed

- **No Stop hook error at the end of setup.** The server agent was given the build agents' hand-back template, so
  after the service came up it wrote a hand-back, and Den's Stop hook sent it back because a decision didn't end in
  "?". The person saw "Stop hook error" and waited a turn. The server agent now has no hand-back template, and its
  Stop hook skips the hand-back check. It still asks it to explain every ID, and session rotation is unchanged.

- **The Stop hook no longer flags Den's own name.** A Den whose name looks
  like an ID (`t2` → "T2") had the server agent's first greeting rejected
  ("'T2' is not explained"), and the person saw "Stop hook error". Den now
  tells the hook the ID-shaped words in its own title and the workspace's
  name (`--known`), and it never flags those. Any other bare ID is still
  flagged.
- **No What's new over a brand-new Den.** On a fresh Den (no repo in any
  workspace yet, the server agent page's `fresh`) the release notes no
  longer open by themselves over the agent and the approvals. That version
  counts as seen. `/api/server-info` has `fresh`.
- **The "log in here" line shows on every fresh run.** The server agent
  page chose the line from the runtime picker's runtime, which can read
  none (or another one) while the agent runs. It now uses the runtime the
  agent runs on (`runningRuntime`, from its record). And a start that isn't
  running yet when the page reads it back is read again, a second apart, so
  the terminal and its lines come up without a reload.
- **The Graph's empty View says where a service is.** With the View on a
  workspace with no services (right after onboarding), Open in Graph for
  a service in another workspace showed "No services in workspace" only.
  It now also says "<service> is in <workspace>, outside this View." with
  Show <workspace>, the same line as over a drawn graph.
- **Open Terminal on Windows.** On the signed-out page it did nothing on Windows. Windows has no `ssh://` app by default, so
  there the link is gone and the ssh command is the step: "Open Windows Terminal or PowerShell, paste this, and press
  Enter." Elsewhere, if the page still has focus 2 seconds after the click, it says "Nothing opened? Copy the command
  below and paste it into your terminal app." The command and its copy button always show.

- **No "down" flash after Start.** Starting a dev server from the
  pinned-service panel showed "starting…", then "down: fetch failed" for
  a second or two, then up. The server's ready event ended "starting…",
  and the header's next health paint still held the service's down result
  from before Start. Now, while a Start or Restart is in flight, a down
  reads "starting…" until the first up or the 120 s timeout. The ready
  event ends it only when health already says up.
- **Open in Graph says when a service is outside the View.** With the View
  on one workspace, Open in Graph for a service in another landed on a
  Graph without its card. Now the Graph says "<service> is in
  <workspace>, outside this View." with a Show <workspace> button. The
  button switches the View the way the top bar does, then focuses the
  card. The View never switches by itself.
- **The phone drawer keeps the rail a nav.** Under 720 px, ☰ made the
  rail's `<nav>` itself a dialog, which a nav may not be. The dialog is
  now a box around the rail ("Pages"); focus, Tab, Esc and the scrim work
  as before.
- **The chosen persona's role and tag are readable.** On the chosen row's
  tint, in light, they were 4.49:1, under 4.5:1. They read in the muted
  colour there now.

### Migrations

- No workspace may be named `den-server`: creating one is refused. Rename a
  workspace with that name before moving to 0.4.19.

## [0.4.18] - 2026-11-08

### Added

- **A pinned service opens a quick panel, not a page jump.** A click on a
  pinned service's name in the rail (or Enter on its row, or its dot in
  the collapsed rail) opens a panel beside the row, without leaving the
  page. It has the service's workspace, state and URL; Visit ↗, Start or
  Stop, Restart and Logs, which call what the Services page calls; the
  repo's last test run with Run tests; the agents working in the repo,
  each with Open, and Start agent here; and Open in Services, Open in
  Graph and Unpin. It stays current while open. Esc or a click outside
  closes it and focus goes back to the row. Under 640 px it is a bottom
  sheet. ⌘-click or a middle click still opens Services in a new tab. The
  Services card's name and the Graph card's new ⋯ open the same panel.
- **Visit ↗ on every pinned row.** Always shown, it opens the service's
  URL in a new tab. It is greyed out ("Not running") while the service is
  down, and absent when the service has no URL. The hover × is gone:
  Unpin is in the panel, and Delete on the row still unpins.
- **Start agent here.** The Start dialog has a Folder field (optional):
  the agent runs in that folder of the workspace's, or in a repo's
  folder. The route takes it as `folder`, and refuses a folder outside
  the workspace (403). The panel's Start agent here fills the workspace
  and the repo's folder.
- **Open in Graph focuses the service.** `/graph#focus=<repo>` or
  `#focus=<repo>/<service>` opens the Graph on that card.

### Fixed

- **The panel's Logs reads the service's log.** It asks where the Logs
  page asks (taillog for a local service), so a service with no `logs:`
  block no longer says "Connection closed". The Services page's Logs
  uses the same rule.
- **"starting…" follows health.** After Start or Restart, the panel
  leaves "starting…" once health says up, once it says down after a
  moment, or after two minutes. Restart works again then, even when the
  service's `up` never exits (a dev server).
- **A pinned row's Visit ↗ greys out with the panel.** It reads the
  panel's live state, so it greys out on the same health update, also
  for a service outside the top bar's View.
- **Open in Graph keeps its target.** The Graph page keeps the URL's
  `#focus=` when it picks a workspace, so the card is focused and in view.

## [0.4.17] - 2026-11-08

### Fixed

- **An agent's workspace is a link.** The agent pane's header and the
  workspace's heading in the Agents list link to the Workspaces page
  focused on it (`?ws=`). ⌘K has "Go to workspace <ws>" for every
  workspace, the front agent's first on the Agents page, found by the
  workspace's name or any of its agents'.
- **"Last test run" is the server's.** The Workspaces page's "Last run"
  column is now "Last test run", read from the server's run history
  (`<state>/run-history.jsonl`, `GET /api/runs/last`). It shows runs from
  every browser and survives a restart. The service's own state ("up 2h")
  is shown apart from it.
- **One org rule.** Environments and Releases have no org picker of their
  own. Both follow the top bar's View and say so with the same note. A
  page shows its own org picker only when it filters by org.
- **Environments never waits on a slow host.** Every row shows at once,
  pulsing "checking", and each result streams into its row. The server
  runs at most 12 checks at once, each capped at 10 s; one that runs out
  of time says "timed out after 10 s". Re-check works while checks run.
- **An agent in an inactive workspace opens its terminal.** The terminal
  route checks the person and the agent, not the workspace's active
  flag. The pane says "Sign in" only when you're signed out; any other
  refusal gives its real reason.
- **Menus are never clipped.** Every ⋯ menu in the shell (Workspaces
  rows and the workspace menu, the top bar's menus) now opens in the
  browser's top layer through one shared helper, so a scrolling table or
  card no longer cuts it off. It stays beside its button, flips up near
  the bottom of the window, and closes on an outside click as before.
- **The Tests module picker is never clipped.** It uses the same
  top-layer menu.
- **Visit ↗ opens a service.** Workspaces (beside Start, Stop, Restart
  and Logs, and as a link on the service's name), Services and Graph
  cards open the service's edge URL when it is routed, else its local
  URL, in a new tab. A service with no URL has no Visit. Below 1600 px
  wide the Workspaces button shows only "↗". The detail panel's "Open ↗"
  is now "Visit ↗".
- **Favourite a service from Workspaces and Graph.** Workspaces rows and
  Graph cards (top-right) have the ☆ star. It uses the same list as
  Services, so a favourite set on one page shows on all of them.
- **Change persona on an agent that was never prompted** said "same
  conversation", though there was nothing to resume: it starts fresh under
  the same conversation id, as Resume does. The CLI, the API (`note`, with
  `fresh: true`), the toast and the pane now say "nothing to resume yet;
  started fresh (same conversation id, folder and scope)".
- **Last test run counts a repo's own suites.** A run of the suites pillar
  (a repo's `tests:`, such as `unit`) and a repo's performance modules
  now name the repos they test, so a repo with only `tests: unit` fills
  its Last test run. Den's own integration tests name none.
- **The Workspaces table keeps its height in a short window.** Under about
  620 px tall it shrank to nothing and its rows and ⋯ were out of reach.
  It keeps at least 200 px and scrolls.

### Migrations

None.

## [0.4.16] - 2026-11-08

### Added

- **Change an agent's persona (AG-18).** **Change persona…** in the
  agent pane's ⋯ menu (running or stopped), and `<cli> agents persona
  <id> <persona> [--model <m>] [--now | --after-turn]`. Den stops the
  session and resumes the same conversation with the new persona's role
  prompt, permission mode and allowed commands; the history, id, name,
  workspace, folder, tab and the model it runs stay. The dialog marks the
  current persona and lists what changes. Mid-turn it never stops a turn
  unasked: "It's working. Change after this turn, or stop it now?" (409
  `busy`); After this turn waits for the turn to end, Stop it now stops
  it. The wait lives in the server's memory: if Den restarts first, the
  change is dropped, the record no longer marks it pending, and the audit
  trail says "persona change cancelled: Den restarted". A person's only: an agent's token is refused (403), and there is no
  MCP tool. Only a runtime that can resume offers it. The record keeps
  `personaChanges`, and the audit trail records each change. Route `POST
  /api/workspaces/<ws>/agents/<id>/persona`.

### Changed

- **Bring in keeps the conversation's model, and says what the persona
  changes (AG-17.1c).** It used to switch the conversation to the
  persona's model, and drop MCP servers the conversation had outside Den,
  without a word. Now the model stays the one its last answer came from
  ("Keeps <model> from the conversation"; Advanced or `--model` picks
  another), and a short list under the persona says "From now on it works
  as <persona>: its role, its permissions (<mode>), Den's tools and
  guards. Its history stays.", plus "It won't have: <servers>." for MCP
  servers seen in its transcript that Den won't load. The persona of the
  latest agent that worked in its folder is preselected (`suggest`), never
  submitted. The list adds `model`, `lost` and `suggest`; the import takes
  `model` and `version`.
- **The signed-out page shows Sign in with GitHub once the owner is
  linked, with no reload.** With no owner yet it watches the session
  probe (which now says `github.state` to a signed-out browser), and step 1
  turns done and the button appears as soon as `web owner link` finishes.

- **The signed-out page explains Sign in with GitHub (SEC-2a-UX).** It
  shows the same three steps whether or not an owner is linked: on the
  machine Den runs on, run `<cli> web owner link` (or use Settings ›
  Access there); enter the code it shows at github.com/login/device and
  approve; come back and press Sign in with GitHub with the same account.
  Once an owner is linked, step 1 shows as done ("Owner: @login") and the
  button follows the steps. Below them: only the owner's GitHub account
  can sign in this way, anyone else uses Approve this computer, and Learn
  more opens docs/distributions.md, "Signing in with GitHub". English,
  Spanish and Japanese.
- Another GitHub account is refused with "@login isn't the owner of this
  Den. Only the owner's account can use Sign in with GitHub. Use Approve
  this computer instead." It no longer says to ask the owner to add you:
  a Den has one owner, and no one to add.

### Fixed

- An open agent pane stayed on the old session after Change persona, Resume
  or a rotation, showing "[the session exited (143)]" while the list showed
  the new one running. A pane now follows its agent: it moves to the new
  session in the same slot, keeps its scrollback, and says "Switched to
  <persona>". After a session ends the page looks again every second for
  15 s, so the switch shows within about 2 s.

### Migrations

- None.

## [0.4.15] - 2026-11-07

### Added

- **Onboarding reads for agents, the CLI and the browser (ON-3).** Three new
  MCP read tools, always registered, each with a CLI twin and a web API
  route (GET, a read in the route table) that a page can show as it is:
  - `onboard_status`, `<cli> onboard status [--json]`,
    `/api/onboard/status`: what's set up (a distribution, Node, git, Docker,
    the web server, workspaces, repos, a running service, Den's MCP), each
    `ok`, `warn` or `todo`, and the one next step in plain words with its
    command. It never runs an agent's CLI to check Den's MCP.
  - `repos_detect`, `<cli> repo detect <folder> [--json]`,
    `/api/onboard/repos`: the git repos in a folder, one or two levels down,
    how each one runs (the same detection as `repo add`), and suggested
    workspaces (the repos in one parent folder go in one workspace named
    after it). It never writes, runs a repo's tools or follows a symlink,
    skips dot-folders, `node_modules` and `vendor`, and stops at 50 repos.
  - `manifest_draft`, `<cli> repo add <path> --dry-run --json`,
    `/api/onboard/manifest`: the side-car manifest `repo add` would write,
    checked by the same validator, with nothing written. Several ways to
    start the repo is a question with its choices, as `repo add` asks.
- A path for `repos_detect` or `manifest_draft` must be a folder inside the
  person's home folder and outside Den's state folder; anything else is
  refused with the reason. A workspace-scoped MCP server can't scan folders,
  and drafts only inside its workspace's repos.
- **Onboarding writes, held for the person (ON-3).** Three new MCP write
  tools, `workspace_create`, `repo_add` and `service_try`, on by default
  and gated by the person's Allow (not by `mcp.actions`). They change
  nothing by themselves: each asks Den to hold the change, and every Den page opens a
  dialog in the person's browser, "The `<agent>` agent wants to: … ·
  Review · Later · Deny · Allow". Den writes the line and the Review from
  the action and its arguments (`repo_add`'s Review is its dry run); the
  agent's note is only quoted. Allow runs it once, from the stored
  arguments checked again, through the code paths the pages and the CLI
  use (the Workspaces page's create, `repo add --json`, `up` as the
  Services page starts it). Deny, 10 minutes with no answer, or the agent
  being stopped run nothing. The agent waits up to 2 minutes, then
  `approval_check` reads where its request stands; meanwhile it is
  "waiting" on the Agents page. Routes: `POST /api/approvals`,
  `GET /api/approvals`, `GET /api/approvals/<id>`,
  `POST /api/approvals/<id>/decide`. See [Onboarding writes, held for the
  person](docs/distributions.md#onboarding-writes-held-for-the-person).
- **`mcp.approvals: false`** in the distribution config turns the three
  held writes off: they aren't registered, and `POST /api/approvals`
  answers 403 `approvals_off`. `doctor` (its `mcp:approvals` check in
  `--json`), the MCP server's instructions and `mcp --list` (on stderr) say
  which is in effect. A value that isn't `true` or `false` is an error.
- **Who asked.** An agent's token shows its name ("The `<agent>` agent
  wants to:"). A request with no agent identity reads "Something on this
  machine (no agent identity) wants to:", with "If you didn't ask an agent
  to do this, Deny." under it. In English, Spanish and Japanese.
- **Only the person approves.** Allow and Deny need a browser signed in on
  this Den and holding its approval key, even on localhost. Every sign-in
  mints the key, handed over only in the sign-in's own answer (a 303's
  `#ak=` fragment, or the sign-in poll); the session keeps its hash and
  `GET /api/session` never returns it. A cookie alone (any localhost port
  receives it), the CLI's bearer, an agent's token or an anonymous request
  from this machine is refused with `signin_to_approve`.
- **Only the person sees what waits.** `GET /api/approvals` needs what
  Allow needs: the cookie, that session's CSRF token and the approval key.
  Anything else gets 403 `signin_to_approve` with a count (`waiting`), and
  a signed-out page shows a banner to sign in. An agent's token lists only
  its own requests and their outcomes. An ask with no agent token gets a
  ticket that reads that one request (`X-Den-Approval-Ticket`); Den's MCP
  server keeps it and never shows it to the agent.
- **The setup link.** `<cli> web claim-link [--json]` prints a one-time
  link (`/auth?claim=<code>`, 30 minutes) that signs this browser in, for
  an install that hands the person over to the browser. Opened twice, it
  says it was used and that someone else may have opened it.

### Changed

- Pairing a device, approving one, and linking or unlinking the GitHub
  owner (`POST /api/web/pair`, `/api/web/approve`, `/api/web/owner/link`,
  `/api/web/owner/unlink`) need the person: the CLI's bearer, or a
  signed-in browser holding its approval key. On plain localhost,
  Settings › Access asks you to sign in before pairing.
- Inside an agent's session (`DEN_AGENT` or `DEN_ACTOR_TOKEN` set), the CLI
  refuses every command that lets a browser in: `web login`, `web approve`,
  `web owner link|unlink`, `web claim-link`; `web open` opens the plain
  page.
- What a test run writes and Den serves (`/report/*`, the Playwright
  report, and `/reports/security/*`) is served sandboxed (an opaque
  origin, no scripts reaching Den's), with nosniff, no-store and
  no-referrer.
- A workspace name is at most 64 characters.
- **A Name is the agent's id (AG-10.10b).** A Name given at start (the
  dialog's Name, the API's `name`, the CLI's new `--name`) makes the id its
  slug: "API spike" starts `api-spike`, titled "API spike". The dialog says
  so as you type. A Name that matches a running agent in the workspace, by
  id or by title, is refused: the dialog says "api-spike is already
  running · Open it" and Start is off. A stopped one offers Resume it, or
  Start makes `api-spike-2`. No two live agents in a workspace share a
  title. With no Name the persona's id stays the default; `--id` is exact.
- The Den theme's light mode (2.0.1): `--ok`, `--warn`, `--bad`,
  `--remote` and `--accent-text` are darker, so a status pill (the token
  on a tint of itself) meets WCAG AA (4.5:1) on every surface, `--sunken`
  included. They measured 3.7 to 4.4:1 there. Dark mode is unchanged.

### Fixed

- The signed-out page's Open Terminal link was `ssh://<host>` with no
  account, so an SSH app filled in its own default (an iPad's asked for
  `user@…`'s password). The link and the ssh one-liner are now
  `<user>@<host>`, the account Den runs as, and the note says "Log in with
  your <machine> account (<user>) and its password, or an SSH key."
  `web.ssh_user` names another account; `web.ssh_user: ""` leaves it off.
- Text dimmed with opacity fell under WCAG AA on the light theme. Not
  installed editors and terminals in Settings (3.1:1, their "not found"
  2.2:1), a repo already in the workspace in Add service (1.9:1), the
  Release table's loading sub-line (3.7:1), and a primary button on hover
  (4.4:1). They are full-strength now, in `--muted`; hover darkens.
- `/reports/security/*` was always 404: the `/report` prefix shadowed it.
- Bring in on a shared repos root (the usual layout) listed every
  conversation under the root, so workspaces showed the same 50 and their
  own were crowded out. A conversation is a workspace's when it ran in one
  of its repos' folders or inside one, in its own folder, or exactly at a
  shared root; the 50 cap applies after that. Another workspace's
  conversation is refused by id: "This conversation belongs to <folder>,
  not to workspace <ws>" (CLI, API and MCP).

### Migrations

None. Sessions signed in before 0.4.15 hold no approval key: sign in again
to approve or to pair a device.

## [0.4.14] - 2026-11-07

### Added

- **Bring in a conversation (AG-17.1).** A Claude Code conversation you
  started in a terminal outside Den, in the workspace's folder or in one
  of its repos' folders (a repo added by path outside it too), can become
  a Den agent. Agents › Bring in lists them, newest first, and asks for a
  persona; Bring in runs `claude --resume <id>` in the folder it ran in,
  with Den's token, MCP, hooks and guards from then on. Den reads only the
  first and last 64 KB of each transcript. A conversation written in the
  last minute is refused: "Still open in another terminal. Close it there
  first". CLI: `agents import -w <ws>` lists, `agents import -w <ws>
  --session <id> --persona <p>` brings one in. MCP `agent_import` is
  opt-in through `mcp.actions`. Routes: `GET
  /api/workspaces/<ws>/conversations`, `POST
  /api/workspaces/<ws>/conversations/<id>/import`. Only den-claude can
  bring one in for now. The dialog asks you to close the
  conversation in any other terminal first.
- **One persona, several agents (AG-10.10).** Starting a persona that
  already has an agent in the workspace starts another: `be-dev`, then
  `be-dev-2`, `be-dev-3`. A stopped agent's id is never reused by a new
  start, only by its Resume or Start fresh. The Start dialog says the id
  it will use ("Starts as be-dev-2") and takes an optional Name. An id
  that is running is refused, and the dialog offers "Open the running
  one". `--id` stays exact. The start route takes `name`; `GET
  /api/personas?workspace=<ws>` answers `startsAs`; a 409 for a running
  agent carries `running: {id, sessionId}`.

### Changed

- Without `--id`, a start of a persona whose agent is stopped in that
  workspace no longer replaces it: it starts `<persona>-2`. To continue
  the stopped one, Resume it or Start fresh on it.

### Fixed

- Bring in: a long title no longer cuts off its "Agent …" badge, and each
  "can't bring in a conversation yet" line is its own sentence.
  Its intro names the repos' folders too.

- Start › Advanced: the Model select's default reads "Persona default
  (latest)" for a persona with no model of its own; the longer label was
  cut off.
- An `up` whose service exits at once with an error no longer leaves the
  service listed. The command could exit before Den recorded its process
  group, and then its record stayed.

## [0.4.13] - 2026-11-07

### Added

- **The Start dialog.** + Start agent opens the dialog from the Den Shell
  design. Pick a persona from a list you can search, with category and
  source chips (built-in, distribution, mine); with no filter it is grouped
  by category, and Plain session (your shell in the workspace, no agent) is
  pinned last. Each persona shows its one-line description. "What's a
  persona?" explains the idea, and Details shows the instructions, runtime,
  model and version, permission mode and allowed commands. Then Runtime,
  Workspace, an optional first instruction, and a collapsed Advanced
  section: Model and Version, Permission mode, and Extra allowed commands,
  with a preview of exactly what the runtime will be given.
- **First instruction.** Den types it into the agent's session once the
  session is ready, as a bracketed paste when the runtime asks for one,
  then Enter. It never goes on the command line and is never stored; the
  audit log records its length only.
- **Your own personas.** + New persona, Duplicate and Edit write personas
  of your own to `<state_dir>/personas/<id>.md` (0600). Settings ›
  Personas lists every persona with the same search and chips: View or
  Edit, Duplicate, Delete (your own only), + New persona. Built-in and
  distribution personas are read-only; Duplicate makes your own copy.
  Routes: `GET /api/personas/<id>`, `POST /api/personas`, `POST` and
  `DELETE /api/personas/<id>`.
- **Models and versions.** A runtime lists its models (den-claude: opus,
  sonnet and haiku, each "latest" or a pinned version, from a catalog
  shipped with Den). A pinned version runs as `--model <full id>`. A
  persona or session pinned to an older version says "newer available";
  your own persona has Use latest.
- **Permissions as intent.** Ask for everything, Auto-approve edits in the
  worktree, or Auto-approve all, plus extra allowed commands as plain
  prefixes. den-claude turns them into `--permission-mode` and
  `Bash(<prefix>)` / `Bash(<prefix> *)` allow rules beside Den's deny
  rules. Other runtimes take none from Den yet, and the dialog says "not
  supported on <runtime>" rather than dropping one.
- **Override tags.** A session started with choices that differ from its
  persona is tagged in the list: "model: haiku", "pinned <version>",
  "auto-approve edits", "custom tools", the runtime. "auto-approve all" is
  always tagged. Start fresh and Relaunch keep the choices.
- **Roles and categories.** Den's roles are planner, orchestrator, sde,
  reviewer, tester and designer. Each is a template (instructions,
  permission mode, a read-only command preset) that fills in New persona
  without overwriting what you typed, and it adds nothing hidden to a
  prompt. A distribution adds roles and categories (`agents.roles`,
  `agents.categories`) and may extend a Den role's preset, never redefine
  it.
- **Plain session from the page.** `POST /api/workspaces/<ws>/sessions`
  starts your login shell in the workspace's folder (capped by
  `sessions.max_concurrent`).
- **A tester persona** in Den's default pack.

### Changed

- `POST /api/workspaces/<ws>/agents` takes `version`, `permission`,
  `allow` and `instruction`, and refuses an unknown field. Each is checked
  against the runtime's catalog: a model or version it doesn't list, a
  mode other than `ask`, `edits` or `all`, or a command that isn't a plain
  prefix (at most 32, 120 characters each) is a 400. An agent's token gets
  403 on every persona route and on a plain session.
- The agent record keeps `version`, `permission`, `allow` and `overrides`.
- A persona's `role` is a role key; a sentence there still reads as its
  description. Personas gain `display_name`, `category`, `version` and
  `allowed_commands`. `permission_mode` takes `ask`, `edits` or `all`
  (Claude Code's own modes still read). `agents personas` shows SOURCE and
  ROLE columns.
- fe-dev, be-dev and devops are role `sde`; ux-designer is role
  `designer` in category Design.
- A persona whose runtime isn't installed starts on the first one that is,
  and the Start dialog says so.
- **`sessionTitle` is the name a session shows.** `agents list --json`,
  `GET /api/sessions` and the start and resume answers (MCP
  `agent_resume`) now carry the resolved name (Den's rename or the
  runtime's, the later) as `sessionTitle`. 0.4.12 called it `sessionName`,
  which is the agent record's session handle (`<dist>-<ws>:<id>`) and has
  been since 0.4.0. Records are unchanged.

### Fixed

- **Settings shows a saved choice at once.** Agents tab layout and Open
  file links in saved, but the pressed button stayed on the old value
  until a reload. The page now takes every setting the save returns.
- **Claude Code's `/rename "x"` shows as x.** Its title keeps the quotes;
  Den drops one pair around the whole name, for display only.
- **The terminal fit check is exact again.** The browser test compares
  what is left below and beside a terminal with the cell size xterm drew
  with (now on each pane as `data-cell-w` and `data-cell-h`), less than
  one cell, so a missed row fails on any font.

### Migrations

- None required. A persona whose `role:` is a sentence keeps working (it
  becomes the description); set `role:` to a role key to give it one.
- A persona pack may now set `display_name`, `category`, `version` and
  `allowed_commands`. Use `permission_mode: ask | edits | all` for a mode
  every runtime can translate.
- `agents.roles` and `agents.categories` are new keys of `agents:` in the
  distribution's config (see docs/distributions.md, Personas).
- Read `sessionTitle`, not `sessionName`, for the name a session shows in
  `agents list --json`, `GET /api/sessions` and the start and resume
  answers. No record needs changing.

## [0.4.12] - 2026-11-07

### Added

- **Agents tab layouts.** A switch in the page header picks Focus, Tabs or
  Tile, and so do ⌃⇧1, ⌃⇧2 and ⌃⇧3 (Ctrl+Shift+digit on every OS) and ⌘K
  "Layout: Focus/Tabs/Tile". ⌘1-9 and Ctrl+1-9 stay the browser's, for its
  tabs; inside a terminal the layout keys never reach the agent. Focus, the default, shows one pane: a
  click replaces it, and Shift-click or ⌘-click adds one alongside. Tabs
  shows one pane under a strip of tabs. Tile is a grid: one pane fills
  it, two sit side by side, three or four make a 2×2. At phone width,
  Focus and Tile show as Tabs. Your choice is saved for you
  (`agents.layout` in `config/local/user.yml`, `agents_layout` in
  `/api/settings`, and Settings › Agents), and the URL says it
  (`&layout=`).
- **Named tabs.** Each tab shows the agent's name, then its persona and
  workspace, and a dot when it is waiting. Double-click a tab to rename
  the agent. The name is stored in its record (`displayName`) and shows in
  the list, its pane, ⌘K, the Workspaces page and `agents list --json`.
  Start fresh and Relaunch keep it. The id never changes. The route is
  `POST /api/workspaces/<ws>/agents/<id>/name`.
- **Shift+Enter is a soft newline in agent terminals.** It sends the
  runtime's `softNewline` from the runtime catalog, not Enter: ESC CR for
  Claude Code and Gemini CLI (and by default), Ctrl+J for Codex CLI. A
  plain session's Shift+Enter is still Enter. Catalog entries may set
  `softNewline: esc-cr | lf | none`.
- **The session's name in the pane header.** Claude Code's `/rename` shows
  after the runtime (` · api spike`), and in the tab, the list and ⌘K. Den
  reads it from the session's transcript, following the file from where it
  last stopped (the catalog marks this source `unofficial`; a name it
  can't read is none). The most recent rename wins, Den's or the
  runtime's. `GET /api/sessions`, `agents list --json` and the start and
  resume answers carry it as `sessionName`. Catalog entries may set
  `titleFromOsc` (no runtime does yet, and the session host doesn't read
  titles yet).
- **Links and paths in agent panes are clickable.** ⌘-click (Ctrl-click on
  Windows and Linux) opens a URL or an OSC 8 link in a new tab
  (`noopener`), http and https only; a plain click still selects. A file
  path inside the agent's workspace (`src/foo.ts:42`, absolute paths) is
  a link: ⌘-click opens it in the editor set in Settings › Editor &
  terminal › "Open file links in" (`editor_open`: vscode, cursor, zed, or
  none to copy the path, the default). The server checks a path exists
  inside the workspace with `GET /api/workspaces/<ws>/agents/<id>/paths`
  (stat only). Den now ships `@xterm/addon-web-links` 0.12.0, served from
  `/vendor/`.

### Changed

- **The Agents tab fills the window.** The list and the panes reach down to
  14px above the runs dock at any window height, with the dock open or
  shut. They used to stop at a fixed guess of the window less 300px.
- **Re-picking the workspace in view on a page with `?ws=`** (Workspaces'
  detail pane) now updates `?ws=` before the reload, so the page shows the
  pick and not the old workspace.
- **Every terminal fits its pane.** A terminal used to be sized for its
  pane's padding as well, so its last row could be cut off. It now fits
  the space inside the padding, in every layout, and refits when the
  window or the dock changes size.

### Migrations

None. The record's new `displayName` and `displayNameAt` are optional:
records without them read as before. The layout pref is optional and
defaults to Focus; `editor_open` is optional and defaults to none. The
catalog's new `softNewline`, `sessionName` and `titleFromOsc` are
optional.

## [0.4.11] - 2026-11-07

### Changed

- **Picking a workspace in the top bar also makes it the CLI default.**
  There is one "current workspace": choosing one in the Workspace menu
  sets what pages show and where `<cli>` commands run (workspaces.yml, as
  Local Dev's "Make CLI default" does). "All active (n)" changes only what
  pages show; the CLI default stays. If the CLI default can't be set,
  nothing changes and the error shows.
- **The menu's separate "Make <ws> the CLI default" item is gone**, since
  picking a workspace does it. The "CLI default" tag stays on its row, and
  Local Dev keeps its "Make CLI default" button, to set it without
  changing what pages show. Each workspace row's tooltip says so.
- **Picking the workspace already in view makes it the CLI default** when
  it isn't one (after Local Dev's "Make CLI default" or `<cli> workspace
  focus` moved it). The view stays as it is.
- **Pages whose address names a workspace follow the pick.** Workspaces'
  detail pane and breadcrumb now show the workspace the top bar picked,
  not the one in the old `?ws=`.

### Migrations

None.

## [0.4.10] - 2026-11-07

### Changed

- **A confirmed merge stays confirmed.** Once `gh pr view` says an agent's
  pull request is MERGED, its record keeps that (`prMergeConfirmed`), and
  `usage` doesn't ask GitHub about it again. A later run that can't check
  no longer drops it. A merged flag from before 0.4.10, with no
  confirmation, is checked again.
- **`usage agents` counts only real asks.** "Asked GitHub for the state of
  N pull requests" counts the times gh ran. When gh is not installed, it
  says "Couldn't check N merges: gh is not installed." instead.
- **The PR column** shows the confirmed pull request, with "(merged)", when
  the agent merged one it didn't open.
- **A bare `gh pr merge`** (the branch's own pull request) is confirmed by
  the number gh gives: the check is now `gh pr view --json number,state`.
  With no number, it is not marked; an empty ref is never a key.
- **Dropping a mark drops its rotation.** When gh no longer confirms a
  merged flag, a "PR merged" rotation it made due is cleared too. A
  rotation due after compactions is left alone.

### Migrations

None.

## [0.4.9] - 2026-11-07

A session ends when its pull request merges, or after 3 compactions. The
role then relaunches from a handoff, in a fresh conversation (den#4, the
session-rotation issue). Sessions that never end re-read huge contexts on
every call. This keeps each session to one objective.

### Added

- **Den counts compactions.** A `SessionStart` hook (source `compact`),
  alongside Den's other hooks for default-pack Claude Code agents, counts
  each compaction of the agent's conversation once it happened. A
  `/compact` that does nothing is not counted. The count is in
  `<state dir>/agent-files/<id>/rotation.json`, and starts at 0 for each
  new conversation.
- **Two triggers.** A rotation is due after `agents.rotate.after_compactions`
  compactions (default 3), or once the agent's pull request merged (the
  `prMerged` outcome from `usage agents`). A merge counts only when the
  agent ran `gh pr merge` itself, it exited 0, and `gh pr view` then says
  MERGED. `echo gh pr merge 1` or `gh pr merge --help` never counts.
- **The agent is told.** The compaction summary keeps the instruction, a
  `SessionStart` hook adds it after the compaction, and the `Stop` hook
  blocks once until the handoff is written. The shared instructions say
  what to do: write `handoff.md` in the agent's files folder, then end the
  turn.
- **The handoff check.** A handoff has five parts: Objective, State, Open
  items, How to QA, Next step. Each must be there and filled in, and every
  ID explained. `<cli> agents handoff-check <id|file|->` runs the check (on an
  agent's own handoff.md, by its id) and names what is missing.
- **Relaunch from handoff.** A fresh conversation (a new conversation id),
  with the same persona, workspace, folder and grants. Its first prompt is
  the handoff. The handoff is then kept in `handoffs/`, and the record
  notes the rotation. `<cli> agents relaunch <id>`, and
  `POST /api/workspaces/<ws>/agents/<id>/relaunch`.
- **The Agents page.** A rotated agent reads "Ready to relaunch (3
  compactions)" or "Ready to relaunch (PR merged)". Its buttons are
  Relaunch from handoff (the primary one), Start fresh and Remove. With no
  handoff, or one that fails the check, the row says so and keeps Resume
  and Start fresh. A running agent shows "Handoff due" or "Ready to
  relaunch" as a tag.
- **`agents.rotate` in the org config**: `after_compactions` (1 to 100,
  default 3) and `standing` (default true). With `standing: false`,
  standing personas such as the planner never rotate.
- **Usage shows rotation.** `usage agents` adds each agent's compactions
  and rotations. `usage report` adds `long_session_context_k`,
  `never_ending_reread_pct` and `rotations`.

### Changed

- **Resume refuses a rotated conversation.** Once a rotation is due and the
  handoff passes, `agents resume <id>` exits 1 with
  `Relaunch from handoff: <cli> agents relaunch <id>`. The resume route
  answers 409 with code `rotated`. Resume all lists it as not resumed.
- **A standing persona that rotated relaunches on its own** after a
  restart, as it resumed on its own before.
- **The `Stop` hook and the new hooks take the agent's files folder** on
  their command line (`--files <dir> --after <n>`).

### Metrics (before → after)

- Peak tokens per call in a long session: 365–510k → <150k.
- Share of context re-reads from never-ending sessions: 59% → <15%.
- How it is measured: `usage report` on this machine.
  `long_session_context_k` is the highest average tokens per call of any
  session. `never_ending_reread_pct` is the share of cache re-reads from
  sessions that compacted more than `agents.rotate.after_compactions`
  times. Compare a week's report before and after.
- On the test fixture (15 sessions with 16 compactions each, and 127 that
  end within 3): 399k → 139k per call, and 59% → 0% of re-reads. The same
  calls re-read fewer tokens.

### Migrations

- None needed. Rotation is on for Den's default pack, with 3 compactions.
  To change the number, set `agents.rotate.after_compactions`. To keep
  standing personas from rotating, set `agents.rotate.standing: false`.
  `rotate` is now a reserved key under `agents:`, so no agent can have the
  id `rotate`. Agents started before 0.4.9 start counting at their next
  start or resume.

## [0.4.8] - 2026-11-07

Stopped agents stay in the list, and come back where they were (AG-14, the
stopped-agents slice). Den also counts what each agent used and what it
got done, read on this machine only (den#6, the agent-usage issue).

### Added

- **Stopped agents stay listed.** They sit below the running ones, each
  with why it stopped: stopped by you, exited (with its code), or
  interrupted by a restart. Each row has Resume, Start fresh and Remove.
- **Resume is the same conversation.** Den runs the runtime's own resume
  with the conversation id it saved (Claude Code: `--resume <id>`). The
  agent comes back in its own folder, with its workspace and grants. A
  runtime that can't resume (codex, gemini, grok), or an agent with no
  saved id, offers Start fresh only and says why.
- **Remove in one click, with Undo.** The toast offers Undo for 10 seconds.
  **Clear stopped** removes every stopped agent in view. A running agent
  is never removed.
- **After a restart, one line.** "2 agents were interrupted when Acme
  restarted · Resume all · Review". Standing personas, and personas with
  `resume_on_restart: true`, resume on their own.
- **The CLI:** `agents list --stopped`, `agents resume --all-interrupted`,
  `agents rm <id>` and `agents rm --stopped`.
- **`agent_resume`, an MCP action for orchestrators.** Off unless
  `mcp.actions` names it. It resumes agents of its own workspace or a
  granted one, never itself. The web server checks the same rule.
- **`usage agents` and `usage report`.** Each agent's tokens and outcome
  (pull request opened or merged, tests green, wall-clock time) are read
  from its transcripts and saved in its record, matched by the
  conversation id. `usage report` writes a weekly summary, compared with
  the last. Transcripts stay on the machine, and only counts are kept.
- **The `usage` plugin kind** (server tier) adds a transcript reader for
  another runtime. Den ships one for Claude Code.

### Changed

- **The audit trail survives a restart.** The last 200 actions are kept in
  `<state dir>/audit.jsonl` (0600) and read back at start.
- **An agent after a restart says Interrupted**, not Exited. An agent that
  exited says Exited (code n), even after the session host forgets it.
- **An agent record notes its grants**, its end and exit code, and its
  usage and outcome.

### Fixed

- **A resume never loses the conversation.** Stopping an agent without
  typing, then resuming it, could fail for good: Den started a new
  conversation under the same id, and Claude Code refused it as "already
  in use". Now Den decides before it launches. For Claude Code it looks
  for the conversation's transcript: if it is there, or someone typed in
  the last session, it resumes with `--resume <id>`; if not, it starts
  fresh under the same id, in the same folder and scope, and says "nothing
  to resume yet; started fresh". Every launch also marks the record
  `launched: true`, for runtimes Den can't check this way. If Claude Code
  still says there is no conversation (Den now reads past its trailing
  terminal codes), Den starts fresh once. If a
  fresh start says the id is in use, Den resumes once instead. If both
  fail, the error names the id and Start fresh (the route answers 502
  `resume_failed`).
- **No "+ Start agent" for a workspace that doesn't exist** (`?ws=` with
  an unknown name).
- **`agents stop` waits for the agent to end.** It returns once the
  agent's session has ended, so `agents stop X && agents resume X` works.
  It waits up to 5 seconds. Still running then, it prints
  `X is still stopping` and exits 1. `--no-wait` returns at once, as
  before. The stop route answers 200 with `stopped: true` once the session
  has ended, or 202 with `stillStopping: true`.
- **The Agents page never shows All in place of its `?ws=`.** A workspace
  that isn't active gets one line, "Workspace west isn't active · Switch
  to west", and the list shows that workspace alone. Clear stopped acts on
  exactly the workspaces listed. A name no workspace has gets the same
  line and an empty list.
- **Den's sudo is `/usr/bin/sudo`.** A `sudo` placed earlier on `PATH` no
  longer gets the admin password. Den looks on `PATH` only when there is no
  `/usr/bin/sudo`. `DEN_SYSTEM_SUDO` names another absolute path.
- **`mcp` refuses an argument it doesn't take.** A typo such as
  `--worksapce` exits 2 with the usage, instead of starting an unscoped
  server.

### Metrics (before → after)

- Share of agent sessions with attributed tokens and outcome: ~0 → ≥90%.
  On the test fixture (11 agents): 0% → 91%. The one left out runs on
  codex, which no usage reader covers yet.

### Migrations

- None needed. To remove stopped agents on their own, set
  `agents.remove_stopped_after` in `config/local/user.yml` to `1d` or `7d`
  (the default is `never`). Interrupted agents are never removed this way.
  To let an orchestrator resume agents, add `agent_resume` to
  `mcp.actions`.

## [0.4.7] - 2026-11-07

Agents read slices, wait in the background and hand back plainly (den#5,
the default-pack guardrails issue). Every persona in Den's default pack
gets Den's shared instructions and, on Claude Code, Den's hooks, with no
setup. `doctor` warns about polling loops it sees in the local dev metrics.

### Added

- **The Stop hook reads every last message.** With a `## Hand-back`
  heading it checks the whole hand-back, as before. Any other last message
  gets the plain-writing check: every ID explained. It still never blocks
  twice in a row.
- **`URL: none` in a hand-back.** Work with no page (a CLI change, a
  refused request) says `URL: none`, with a reason if it likes. An empty
  or missing URL still fails.

- **`down --json` and `web down --json`.** The clean-up steps answer in
  JSON like every other onboarding step: `{ ok, workspace, services }` and
  `{ ok, url, port, running, stopped }`. Both are safe to re-run.

- **Hooks for default-pack agents.** A Claude Code agent from Den's default
  pack runs with Den's own hooks, in its own `--settings` file (never your
  `~/.claude`). A `PreToolUse` hook on Bash and Read blocks reading all of
  a log or a large file into the conversation (`cat`, `less`, `tail` from
  a line such as `tail +1`, a Read with no limit; a plain `tail` passes) and says to read a slice or use a
  subagent. It blocks a foreground `sleep`, alone or in an `until`/`while`/
  `for` loop, and says to run in the background or use a wait primitive.
  It blocks nothing else.
- **Shared persona instructions.** Every default-pack persona's role prompt
  ends with Den's `guardrails/instructions.md`: write plainly, in short
  sentences; say what every issue or ID is; ask each decision as a numbered
  yes/no question; no caveat sections; and the hand-back template (URL,
  machine, branch, what changed, what to click, decisions).
- **The hand-back check.** `<cli> agents handback-check <file|->` rejects a
  hand-back with a missing part, an unexplained ID, or a decision that is
  not a numbered yes/no question, and says what to fix. A `Stop` hook runs
  the same check on a turn that ends with a `Hand-back` heading, and sends
  Claude back to fix it once.
- **doctor warns about polling loops.** It reads the end of the local
  `.dev-metrics/events.jsonl` (at most 8 MB) and warns when one command,
  run from one place, ran more than 600 times in an hour:
  `looks like a polling loop: status in services/api, 1200 calls in an hour (…)`.
  It is local and sends nothing.
- **Each dev-metrics line records `cwd`**, relative to the distribution root
  (`.` at the root, `outside` elsewhere), never an absolute or home path.
  Like every field, it is sent only when you opt in.

### Metrics (before → after)

- Polling loops a week: 18,600 → under 100 expected, since the hook blocks
  them. The "after" is counted on the candidate's first week.
- Incomplete hand-backs: not measured → 0 for default-pack agents (the Stop
  hook sends them back). The candidate's first run sets the baseline.
- Hand-backs with an unexplained ID: no baseline → 0 for default-pack
  agents. The candidate's first run sets the baseline.
- doctor on a replay of a three-day polling burst: no warning → it warns.

### Migrations

- None needed. To turn the guardrails off for Den's pack, set
  `agents.default_pack: { hooks: false, instructions: false }`. To turn
  them on for your own pack, write its `persona_packs` entry as
  `{ path: <dir>, hooks: true, instructions: true }`. A persona's
  `den_hooks` / `den_instructions` front matter wins over its pack's.

## [0.4.6] - 2026-11-07

Den in five minutes, set up by your own agent (ON-2, with ON-4's dry run).
A developer pastes one line into their agent, and every command the agent
runs answers in JSON, never prompts, and is safe to re-run.

### Added

- **Set up by your agent.** `den --help` and the README print the line to
  paste: "Set up Den for me by following
  https://raw.githubusercontent.com/Monster-Orange/den/main/skills/install-den/SKILL.md". The install-den skill it points
  at ships in the package as `skills/install-den/SKILL.md`: plain Markdown
  with Claude skill front matter, at most three questions, no secrets in
  chat, no edits to the person's repos, nothing sent off the machine.
- **`<cli> repo add <path|git-url>`** adds a repo with no prompts and never
  writes into it. A git URL is cloned where Den keeps managed clones. A repo
  with no manifest (or `--sidecar`) gets a side-car manifest in the
  distribution's `manifests/`, detected from its Makefile `up` target, its
  compose file or its `package.json` `dev`/`start` scripts (and `test`), and
  validated before it is written. When detection can't decide, nothing is
  written and the answer asks, with the choices; a re-run passes
  `--run "<cmd>"`. `--health <url>` adds a health check. The workspace is
  `-w`, else the focused one, else a new `default`. The same repo again
  answers `existed: true`.
- **`--json` for setup.** `create --yes --json` (a directory that already
  holds the distribution is `existed: true`), `up --json` (each service's
  result and health), `doctor --json` and `mcp connect --json`. Stdout is
  one JSON object, the log goes to stderr, and a failure carries a `fix`
  the agent can run or an `ask` for the person.
- **`doctor --json`'s onboarding checks:** Node 22.13 or later, git, Docker
  (only when a registered repo needs it), the web server and its URL, and
  Den's MCP through it, each `ok`, `warn` or `fail`. The human `doctor` is
  unchanged.
- **`mcp connect --runtime claude|codex|gemini|grok`** names the agent by
  its runtime. Grok CLI is a new client: Den writes its own
  `[mcp_servers.<cli>]` table in `~/.grok/config.toml` (or the project's
  `.grok/config.toml`), as xAI documents. A config file that already has the
  entry is no longer rewritten.
- **`create` picks a free web port.** When 7777 is in use on this machine,
  `create` picks the next free port above it (never 7778, 7791 or 7799),
  writes it to the new distribution's `config/local/user.yml` and says so,
  in JSON as `port` and `portPicked`. `--port <n>` sets it outright. The
  check connects and binds only; it sends nothing to the port's holder.
  `DEN_WEB_PORT_START` moves the starting port.
- **`web up --json`** answers `{ ok, url, port }` once the server answers,
  and `doctor --json`'s web check carries the `port`.

### Changed

- `create` into a directory that already holds the same distribution says
  so and exits 0, instead of refusing a non-empty directory.

### Fixed

- **An opted-in CLI sends its metrics.** The CLI records each run as it
  exits, and a send started then never ran. With `metrics.share: true`, the
  CLI now hands the event to a small detached sender that gives up after 2
  seconds. The web server sends as before. Not opted in, nothing is sent.
- **Linked devices read plainly.** A device approved with a code says
  "approved with a code", not "signed in with approved with a code".
- **An agent's refusal names the admin password.** It said "the lock",
  which 0.4.4 removed.

### Metric

- Time from the paste to "service running, MCP connected" (R11): not
  measured before; ON-4's dry run (create, repo add, up, web up, doctor,
  mcp connect, each run twice) now records it, about 16 s locally. Target:
  5 minutes or less.

### Migrations

- None.

## [0.4.5] - 2026-11-07

Sign in with GitHub as the owner, from your other devices; approve a
computer with a code; see that you're signed in (SEC-2a). Save the admin
password without editing YAML (LK-4). Dev-metrics stay on this machine
unless you opt in.

### Added

- **Sign in with GitHub.** A Den has one owner, a GitHub account:
  `<cli> web owner link` runs GitHub's device flow in the terminal (a code
  to enter at https://github.com/login/device) and stores only
  `github:<id>` and the login (`web-owner.json`, 0600), never the token.
  `web owner show` and `web owner unlink` too. The signed-out page then
  has **Sign in with GitHub**: the server runs the flow, and the owner's
  approval sets the same never-expiring session a one-time link does;
  any other account sees "@<login> isn't allowed on this Den". At most
  three sign-ins wait at once. Before an owner is linked the page says to
  run `web owner link`. See docs/distributions.md, "Signing in with GitHub".
- **Settings › Access.** The owner (link and unlink: shell-grade, so a
  signed-in browser and never an agent's token), the
  linked devices (browser, how it signed in, the client address the edge
  vouched for, first and last seen) each with **Revoke**, which ends that
  session at once, and **Pair a device**: a one-time link and its QR code
  for an edge hostname you pick.
- **`web.github_client_id`**: the GitHub App's client id (public). The
  default is Den's own App, "Monster Orange Den" (`Iv23liKL12gnN6WvRV5b`);
  a distribution sets its own App's id here, and an empty value turns Sign
  in with GitHub off (the page then offers only the code and the link).
  The App needs "Enable Device Flow" ticked and "Expire user authorization
  tokens" off (docs/distributions.md, "The GitHub App").
- **Expiring GitHub tokens are noticed.** If the App hands out expiring
  tokens (`expires_in` or `refresh_token` in the answer), sign-in still
  completes, and Den says once to switch off token expiry in the App's
  settings (never with the token). `GET /api/web/owner` reports it as
  `tokenExpiry`. Den never asks for `offline_access`.
- **Approve this computer with a code.** The signed-out page shows a
  six-character code (`XXX-XXX`, about 30 bits; the page polls with its own
  128-bit id) and the command that approves it on the machine Den runs on:
  `<cli> web approve <code>` (any case, dash optional; `--list` shows what
  waits). The page signs itself in when it's approved, onto the page it
  asked for. From a machine with SSH access the page gives the one-liner
  (`ssh <host> '<cli> web approve <code>'`) and, for a host name, an Open
  Terminal link. Codes expire after 10 minutes, are single-use, at most
  five wait at once (the oldest drops) and are kept in memory only;
  approvals are rate-limited and audited with who approved. The device is
  labelled "approved with a code".
- **Settings › Access › Waiting devices**: the computers waiting with a
  code (browser and OS, address, when), each with **Approve** and **Deny**.
- **`web.machine_name`** (Settings › Access › Machine name, in user.yml):
  the name the signed-out page gives this machine. Default: the short
  hostname. It's never taken from the browser's Host; the ssh one-liner's
  target is the Host the browser used (without the port).
- **The signed-out page says where to act.** "Sign in to <product>", which
  machine Den runs on and why it asks (once per computer), Sign in with
  GitHub (only with a client id), Approve this computer, and the one-time
  link under "Other ways". Every command it prints names the machine it
  runs on, has a copy button, and is `<cli>` when that's on PATH and this
  distribution's, else the absolute path of its bin. English, Japanese and
  Spanish.
- **See that you're signed in.** A chip at the foot of the rail says
  "Local", "Signed in · this device" or "@<login>" and opens Settings ›
  Access. The first page after a sign-in says "This device is signed in
  to <product> on <machine>", once. Linked devices lists every session
  (GitHub, a code, a one-time link) with how it signed in, when, from
  where, last seen and Revoke, and marks the one you're using as "This
  device".
- **Save the admin password without editing YAML (LK-4).** When a secrets
  backend that keeps secrets (1Password, Doppler) is available and no
  `secrets.refs.sudo` is set, the admin password prompt (shown when a
  command is about to run sudo, LK-0) still offers "Save to <backend>".
  Saving creates the item (1Password: "<Product> admin password" in your
  default vault; Doppler: `<PREFIX>_LOCAL_ADMIN_PWD`) and writes
  `secrets.refs.sudo` to your `config/local/user.yml`, so the password
  survives restarts. A ref in the distribution's config still wins. The
  vault status says so as `canSave`. A save error no longer carries the
  backend's command line.
- **`edge.proxy_protocol.trusted_ips`** (empty by default): the front
  proxies (a TCP passthrough in front of the edge) whose PROXY protocol
  every entrypoint accepts, so Den sees the real client through them.
- **`web.edge_unattested: local | signin`** (default `signin`, read only
  from `config/local/user.yml`): whether an edge client Den can't place
  signs in. `local` keeps 0.4.4's (and 0.4.3's) behaviour.

### Changed

- **Dev-metrics are local unless you opt in.** Den sent its dev-metrics
  whenever a DSN was present (in the env or a synced
  `dev-metrics.config`). Sending now needs `metrics: { share: true }` in
  `config/local/user.yml` (the boolean only); a DSN alone never sends. The
  local `events.jsonl` is unchanged, and `CI=true` and
  `DEV_METRICS_DISABLED=1` still stop sending.
- **`<cli> web login` waits.** It prints the link and an 8-character code,
  and blocks until the link is used ("Signed in: <browser> (<address>) at
  <time>") or expires ("Expired: nobody used the link", exit 1). The link
  asks for the code before it signs in; a wrong code is refused (five burn
  the link, and wrong codes are rate-limited) and the link stays
  single-use. `--no-wait` prints the link alone, as before, and asks for no
  code; with no server running it behaves like `--no-wait` and says so.
- **Edge visitors Den can't place sign in.** A client the edge reports
  with no `X-Forwarded-For`, or with a Docker/VM gateway or bridge address
  (what a TCP passthrough or Docker Desktop and OrbStack hand it), now sees
  the signed-out page with Sign in with GitHub, unless
  `web.edge_unattested: local`. Loopback and this machine's own addresses,
  as the edge reports them, stay local, and localhost straight to the
  server's port never signs in.
- **The client is the right-most `X-Forwarded-For` entry**, the one the
  edge appended (0.4.4 and earlier read the left-most, which a client could
  write).
- **The edge believes forwarded headers only from its own networks.** Den
  renders `forwardedHeaders.trustedIPs` (loopback and the Docker ranges)
  on every entrypoint, never `forwardedHeaders.insecure`. An `edge.args`
  entry that sets `forwardedHeaders` or `proxyProtocol` is dropped with a
  notice from `edge up`.
- **"Your edge is reachable from other machines"** now reads "A browser it
  can't place as this one signs in first (Sign in with GitHub, or a
  pairing link)." (with `web.edge_unattested: local`, that anyone it can't
  place can use terminals).
- **`edge up` says when the running edge's command differs** from the one
  it renders, and why, before recreating it.

### Fixed

- **The workspace commands run in is named: "CLI default".** Local Dev's
  workspace list marked it with a bare accent dot and no label, and
  picking a workspace in the top bar never moved the dot (by design: that
  picks the view), so it looked broken. It now says "CLI default", with
  a tooltip: CLI commands run there when you don't name a workspace, and
  the top bar only changes what pages show. The top bar's Workspace menu
  tags it "CLI default" (was "focus") and offers "Make <ws> the CLI
  default"; the Workspaces pane's badge reads "active · CLI default" and
  its button "Make CLI default". Nothing behaves differently.

- **A browser signs in on a plain-http LAN bind** (`DEN_BIND_HOST` with
  `web.allow_plain_http_remote`). A `web login --origin http://<LAN IP>:<port>`
  link got 403 `origin_rejected`: the browser sends a plain-http origin that
  isn't localhost no `Sec-Fetch-*` headers, and a navigation sends no
  Origin. The sign-in GETs (`/auth` and the GitHub sign-in poll), which
  carry their own one-time credential, now pass with neither header. Either
  header, when present, is still checked, and every other GET that runs
  something still needs this server's page or a bearer.
- **`web up` with `DEN_BIND_HOST` on one address is ready when it serves.**
  Its readiness probe (and `web sessions`/`web logout`'s calls) asked
  127.0.0.1, so a server bound to a LAN IP or `::1` printed "did not become
  ready" and exited non-zero. They ask the bound address now (loopback for
  0.0.0.0 and `::`), with a Host the allowlist accepts and the CLI's
  bearer: a LAN address answers an unsigned probe 401 `signin_required`.
  `web up` names the bound address (`http://<LAN IP>:<port>`), not
  localhost, which a LAN-only bind doesn't answer.

### Migrations

- **One edge recreate.** The edge's command changes (forwarded-header
  trust), so the first `<cli> edge up` (or `stack up`) after upgrading
  recreates it once, and says so: "<org>-edge's settings changed
  (forwarded-header trust): recreating it once." Routes drop only while it
  restarts.
- **Edge visitors now see Sign in with GitHub** where 0.4.4 let a client
  it couldn't place in. Link an owner (`<cli> web owner link`), approve
  the computer with its code (`<cli> web approve <code>`) or pair with
  `<cli> web login --host <name>`;
  or set `web.edge_unattested: local` in `config/local/user.yml` to keep
  0.4.4's behaviour on that machine.
- **Scripts that run `<cli> web login` and read its output** should pass
  `--no-wait`: it now waits for the link to be used.
- **Remove `forwardedHeaders.*` and `proxyProtocol.*` from `edge.args`.**
  They are ignored now; use `edge.proxy_protocol.trusted_ips` for a front
  proxy.

## [0.4.4] - 2026-11-07

The admin password is for sudo, and nothing else (LK-0). An agent's
terminal uses its pane's width, and Den knows Codex, Gemini and Grok as
well as Claude Code (AG-0.5). A scoped agent gets a whole, honest picture
through Den's MCP (MCP-2).

### Changed

- **Nothing asks for the admin password up front.** It was a lock: agent
  start, stop and resume answered `423 locked` without it, and the pages
  asked for it before agent actions, service actions and syncs. It is no
  access check (that is sign-in, the Host/Origin/CSRF checks and agent
  tokens), and Den now asks for it only when a command it runs is about to
  run sudo. Agents, sessions, terminals and services whose commands run no
  sudo never ask. The agent routes' `423 locked` is gone, and so is the
  Start agent dialog's password field.
- **A run that needs sudo says so, and the page asks then.** Every service
  command (up, down, restart, setup, sync) gets a `sudo` shim first on its
  PATH. With the password held, it gives it to sudo, as before. Without
  it, sudo that needs no password (NOPASSWD, a warm cache) runs as it
  would; anything else never prompts: the run's events carry
  `{ "type": "needs-sudo", "command": "sudo <command>", "step": "<service>" }`
  (sudo's own "a password is required" counts too, without the command).
  The page then says "`sudo <command>` needs your admin password", in the
  top layer, and runs the action again after it. Before asking, it asks
  the server (another tab or device may have set it) and, when one is
  stored, the vault. Local Dev no longer loads it from the vault on page
  load.
- **No Locked/Unlocked chip.** The top bar shows "🔑 Admin password
  needed" only while a run waits for it. Settings › Command line › Admin
  password says "Saved in 1Password", "Saved for this session" or "Not
  saved", with Forget (`POST /api/sudo-password/forget`, which also clears
  the vault's copy when this server saved or loaded it there).
  `GET /api/sudo-password/status` adds `saved` and `vault`.
- **Scoped answers say so (MCP-2.2).** `status`, `services`,
  `applications`, `graph`, `stacks` and `workspaces` on a scoped server
  carry a `scope` block: the workspace shown and what is left out
  (`hidden: { repos: 6 }`), pointing at `org_summary`. Their descriptions
  say "This workspace only", and a pinned server registers them without
  the `workspace` parameter (with grants it stays, as the scope's own or a
  granted one). A scoped `graph` is the workspace's own repos and the edges
  out of them; unscoped it is labelled `map: "org-wide"`. Before, `graph`
  listed every repo while every other tool showed one workspace's.
- **Refusals say how to get more (MCP-2.3).** A call naming another
  workspace says a person adds it to `agents.<id>.grants` in the org config
  and restarts the agent; a refused log read says logs stay inside each
  workspace and a grant does not widen them.
- **`status` (MCP tool) is an object:** `{ env, counts, services }`, each
  service with a `state` and, when it has no plain verdict, `why`. It was
  the bare `/api/health` array.

### Added

- **The runtime catalog (AG-0.5).** Den ships, as data, the vendor CLIs it
  can find: Claude Code (`den-claude`), OpenAI's Codex CLI (`codex`),
  Google's Gemini CLI (`gemini`) and xAI's Grok Build (`grok`), each with
  its binary names, version command, install directories and launch
  command, checked against the vendor's docs. Installed runtimes are
  listed first, with their versions, in the Start agent dialog, Settings
  and `agents doctor`. A runtime other than Claude Code runs its own
  interactive CLI in the workspace's directory, tagged "Den tools:
  coming"; nothing is offered as startable unless it can start here.
  When a catalog runtime is still not found, Den asks your interactive
  shell (`$SHELL -ilc`) once, and says so (`interactive-shell`).
- **Runtime paths per workspace.** `<ws>.agents.runtimes.<id>.bin` in
  `config/local/workspaces.yml` wins over `agents.runtimes.<id>.bin` in
  `config/local/user.yml`, which wins over what Den finds. **Settings ›
  Agents › Runtimes** shows each runtime's status, version, path and its
  source; **Set path…** runs the version command and refuses a path that
  isn't that runtime, and a selector edits one workspace's paths.
  `agents doctor -w <ws>` shows that workspace's.
- **The Start agent dialog is the approved width** (the mock's 600px of
  content: 638px wide, never wider than the window less 16px a side).
- **`org_summary`, the org at a glance for every agent (MCP-2.1).** A new
  read tool: every workspace and repo with status counts (running, partial,
  stopped, inactive; up, down, redirect, not checked), the dependency graph
  (names and edge kinds), the edge (up, TLS, whether HTTPS serves) and the
  environments. Scoped, `yours` adds the agent's own workspace's services
  in full, so "what are our servers?" is answered without `docker ps`. For
  other workspaces it carries names and counts only: never logs, env
  values, commands, URLs, paths or check output.
- **`edge_status.https` (MCP-2.5)**: the TLS strategy, who supplies the
  cert (`den` or `distribution`) and whether HTTPS is serving, from a TLS
  handshake on the edge's https port. `edge status` prints it too.

### Fixed

- **A service's first lines reach the page.** A started service writes to
  its log, and Den tails that log back to the page. The tail started at the
  log's end, so a command that wrote and exited before the tail opened the
  file (on Linux, a refused sudo) showed nothing, and the page never asked
  for the admin password. The tail now reads from the start of this run.

- **An agent's terminal uses the pane's width.** A session has one PTY
  size, and the last viewer to resize it won: a second, narrower browser
  (or a hidden tab) left the TUI wrapping at its width in every other
  viewer. The viewer in use now wins: focusing a pane, typing in it after
  another viewer changed the size, and the page being shown again each
  send that pane's size; a hidden pane never resizes the PTY, and no
  resize under 2×2 is sent (the server refuses one too). The server tells
  every viewer the PTY's size on attach and on each change (a `size`
  frame), so a viewer knows when it is out of step. A session host
  that outlived an upgrade sends no such frame, so then every keystroke
  says the typing viewer's size (the same size again redraws nothing). The cells are also
  measured again once fonts finish loading and after a theme is applied,
  so a theme's web font no longer leaves the terminal fitted to the
  fallback font's width.
- **A Settings row with its own control is drawn.** A custom row without a
  write was drawn as an empty read-only value, so Browser sign-in showed
  nothing; it now shows its state and Sign out.
- **A redirect is not down (MCP-2.4).** A health check answered `302 →
  /login` (a production app's login page) was reported down. The bug was
  in the shared HTTP check, so the web health row and `<cli> status` had
  it too. A 3xx is now `redirect`: ok null, with its status and target (the
  query dropped), never green, so an ALB's 301 for a stopped service is
  still not taken for up. `target.expect` listing the code counts it as up.
  `<cli> status` shows `redirect 302 → /login`, and `up` and `restart` no
  longer wait out a service that answers with a redirect.
- **An unchecked service says why (MCP-2.4).** `ok: null` with no reason
  (`runs: none` in beta and prod) now carries `why` on the web health row
  and in `status`: no health check for the env, remote with no check, not
  deployed in the env, or no manifest.
- **An empty `stacks` explains itself (MCP-2.4):** `/api/stacks` says the
  org config declares no `stacks:` and no repo of the workspace has a
  `compose:` block (or the workspace doesn't exist); scoped, that the
  stacks listed belong to repos outside it.
- **`certIssued: false` while HTTPS works (MCP-2.5).** It meant "Den minted
  the cert", which is false under `tls: files`. Renamed `certIssuedByDen`.
- **Security: a scoped `mcp --call` goes through the scoped path, and
  says so.** A review reported that `mcp --workspace A --actor agent:<id>
  --call services '{"workspace":"B"}'` could read workspace B's services
  (paths and commands included). A one-shot now lists and validates
  against the pinned tools exactly as the stdio server registers them, a
  `workspace` naming another workspace always reaches Den's refusal, and
  `--call` prints its scope on stderr (`<cli> mcp --call: scoped to A as
  agent:<id>`), so an unscoped run can't pass for a scoped one. Tests now
  drive the real `bin/den mcp --call` entry.
- **An ungranted workspace gets Den's refusal (MCP-2.3).** On a scoped
  server with grants, naming a workspace that is not granted answered
  `MCP error -32602 … expected one of "A"|"C"` (the schema). The
  `workspace` parameter is now a name whose description lists the allowed
  ones, and any other gets the refusal naming `agents.<id>.grants` and how
  a person grants it.
- **The org-wide map is org-wide.** `org_summary.graph` and an unscoped
  `graph` held only the focused workspace's repos, so a repo only in
  another active workspace was missing. They now merge every active
  workspace's graph (`workspaces` names them; `order`, a startup order
  within one workspace, only when one is active); `org_summary` keeps
  names and edge kinds only. `graph` with a `workspace` is labelled
  `map: "workspace"`.
- **A service's command runs in its own workspace.** The Services page's
  and the tests page's setup, up, down and restart sent no workspace, so a
  service only in a non-focused active workspace failed: `Command "setup"
  not found for <repo>/<svc> … Active workspace: <focus>`. They now send
  the workspace the row was built from. (0.4.3 had the same bug.)
- **`agents doctor -w <ws>` works.** It answered `workspaces not loaded`;
  it now loads the workspaces config first, as `agents start` does.
- **A redirect is a redirect in `status`.** A repo row's reason counted a
  service that answered with a redirect as "1 not checked"; it now says
  "1 redirect" (the web header and graph cards too).

### Migrations

- A page script that imported `requireUnlock`, `checkUnlock`,
  `isUnlocked` or `onLockChange` from `header.js` or `topbar.js`: they are
  gone. Run the action; when its run's events carry `needs-sudo`, the
  shell asks (`sudoRun()` from `header.js`: `see(msg)` on each event,
  `done(retry)` when the run ends).
- A client that handled `423 locked` from the agent routes: it no longer
  happens.
- A distribution may add runtimes with `agents.runtime_catalog` (see
  Runtimes in docs/distributions.md).
- A script reading `<cli> mcp --call status` gets `{ env, counts, services
  }` in place of the array: read `.services`.
- `edge_status.certIssued` (and `/api/edge`'s) is deprecated: read
  `certIssuedByDen`, or `https.serving` for whether HTTPS works. It goes in
  the release after 0.4.4.

## [0.4.3] - 2026-11-06

Agents start, and the edge counts as local.

### Fixed

- **The Start agent dialog can be submitted (AG-10.0).** A persona's whole
  role sentence was in its option, so the select grew past the dialog and
  pushed Cancel and Start out of sight. A persona option now shows its id,
  with its role on a help line under the select that follows the pick. The
  runtime's first option names what it resolves to ("Claude Code (persona
  default)"), a runtime that can't run here says why, and Enter starts
  from any field. The Workspaces page's agents form gets the same choices.

- **Agents start on a Den run as a service (AG-0.1).** Starting any agent
  failed with "den-claude is unavailable: claude is not on PATH" when the
  web server ran under launchd: its PATH leaves out `~/.local/bin`, where
  Claude Code's native installer puts `claude`, and Den searched only that
  PATH. Den now finds a runtime's CLI as your terminal would:
  `agents.runtimes.<id>.bin` in `config/local/user.yml` wins (an absolute
  path, checked; a bad one is refused with its reason), then the login
  shell's PATH (`$SHELL -lc`, asked once at server start in the
  background, 3-second timeout, falling back to the current PATH), the
  server's PATH, and the runtime's install directories (`~/.local/bin`,
  `~/.claude/local`, `/opt/homebrew/bin`, `/usr/local/bin`, npm's global
  bin). Agents and plain sessions get the same directories on their PATH.
- **The lock is always reachable (LK-1 to LK-3).** Start agent opened its
  dialog and only then asked for the lock, whose popover sat under the
  dialog where nothing could reach it. The lock is now checked before the
  dialog opens, and the dialog asks for the admin password at its top:
  Start unlocks, then starts. The lock popover is in the top layer, so no
  dialog covers it. A page that thinks it's locked asks the server before
  asking you (another tab or device may have unlocked it), and, when a
  password is stored in the vault, the first action that needs the lock
  loads it from there on every page, not only Local Dev. A page view still
  never wakes the vault.

### Changed

- **The edge from this machine needs no sign-in.** A request for the edge
  hostname from an edge peer is treated as loopback: no sign-in on any
  route, agents and the terminal included (0.4.2 asked for one on every
  route). Host, Origin, CSRF and the agent-token rules stay. The client is
  the left-most `X-Forwarded-For` entry: loopback or one of this machine's
  own interface addresses (a Tailscale `100.x` included) is local; missing,
  or a Docker/VM network's address (what Docker Desktop and OrbStack hand
  the edge; the subnets of the edge's own Docker networks, `<org>-edge`
  and those it joins, read once at start with `docker network inspect`;
  OrbStack's host address `0.250.250.254`), is "can't tell", also local, so
  a TCP-passthrough proxy container on the edge's network is no other
  machine; any other address is another
  machine and needs a sign-in. A non-loopback `DEN_BIND_HOST` bind (other
  than the Linux edge's Docker bridge) and `web.allow_plain_http_remote`'s
  LAN names still need one. See docs/distributions.md, "Signing in".

### Added

- **The Start dialog says before Start whether the agent can run
  (AG-0.2).** Under the runtime a line names what Start will run, with its
  version and path ("Starts Claude Code 2.1.0 from …"); the runtime's
  option shows its version. When the runtime can't run here, Start is
  disabled and the line says why and how to fix it: where Den looked, then
  install it, or set `agents.runtimes.<id>.bin` in the user.yml it names,
  or run `<cli> agents doctor`. The Workspaces page's agents form does the
  same. `GET /api/personas` gives each runtime `version` (its version
  command, run once under a timeout and kept), `path`, `source`
  (`setting`, `login-shell`, `well-known` or `PATH`), `searched` and
  `setting`, and the response a `userConfig` path.
- **`<cli> agents doctor [--json]` (AG-0.3)**: each runtime's status, the
  CLI it runs and where it came from, its version, the directories
  searched (names only, never an environment value), and the fix when it
  is missing. It exits 1 when the default runtime is unavailable.

- **"Your edge is reachable from other machines".** When an edge hostname
  resolves to an address that isn't loopback, or the edge container
  publishes a port on every interface (`docker inspect`), Den says so once
  in `web.log` at start and in a banner on every page (dismissed per
  browser): "Your edge is reachable from other machines; anyone who can
  reach it can use terminals. Auth is coming."
- **`<cli> web login --host <name>`** mints the one-time link for an edge
  hostname (an edge domain or alias, a VPN name among them) at its edge
  URL, instead of localhost. A name the edge doesn't route to this server
  is refused, naming the hostnames it does and what to add. `--origin`
  stays.

### Migrations

- **A Den run as a service whose agents' CLI is somewhere unusual**: set
  `agents.runtimes.<id>.bin` (an absolute path) in `config/local/user.yml`.
  Nothing else changes: a runtime on the server's PATH is found as before.
- **A page script that called `requireUnlock()`** (header.js): it now
  returns a promise of the answer; `await` it.

## [0.4.2] - 2026-11-06

The 0.4.1 carry-overs.

### Added

- **`sessions.max_concurrent`** (default 8): the cap on plain sessions
  (`sessions start`) running at once. Past it, `sessions start` is refused
  as the agents' cap is: "2 sessions are running and
  sessions.max_concurrent is 2", then "Stop one first (`<cli> sessions
  kill <name>`), or raise sessions.max_concurrent." `<cli> validate` names
  a wrong value of it or of `agents.max_concurrent`.

### Changed

- **`agents.max_concurrent` counts agents only.** Plain sessions count
  against `sessions.max_concurrent` instead, so a few plain shells never
  stop an agent from starting (from the CLI, the Workspaces page, the
  Agents tab or MCP). Its refusal says "1 agent is running and
  agents.max_concurrent is 1".
- **The Agents tab's pane title and Close** name the agent by its id
  (its display name once AG-10 adds one), never its persona; the list row
  still shows the persona, with the id beside it.
- **den-claude's deny list, in the docs**: it is a convenience, not the
  boundary. It binds cooperating agents only and does not catch every
  spelling (a path relative to the agent's cwd, another program); the
  server's token rules are the boundary.

### Fixed

- **A distribution config's `web.allow_plain_http_remote`** (ignored: it is
  read only from `config/local/user.yml`) was warned about only in the
  in-app server log. It is now in `web.log` too (before a bind refusal it
  often explains), in the `web up` and `web restart` output, and in
  `<cli> validate`.
- **`up --help`**: `-w, --workspace <ws>` ran into its text ("<ws>act in
  that…"); there are two spaces now. `down`, `restart` and `setup --help`
  were already spaced.

### Migrations

- **More than 4 plain sessions at once**, or a script that relied on
  `agents.max_concurrent` to cap plain sessions: set
  `sessions.max_concurrent` (default 8). `agents.max_concurrent` no longer
  counts them. A session host already running from 0.4.1 keeps counting
  every session until it restarts (`sessions host --stop`, which ends its
  sessions, or a reboot).

## [0.4.1] - 2026-11-06

### Added

- **The Agents tab** (0.4.1-dev.5, AG-4a-term, AG spec §5d): "Agents" in
  the rail under Develop, after Graph, at `/agents`. The list holds every
  session and agent of the workspaces in view (the scope bar, or `?ws=`),
  grouped by workspace: state, persona and runtime, and a waiting badge
  (shown once the host can tell, AG-6a);
  a plain session (`sessions start`) is labelled "session", an agent whose
  token `web logout --all` revoked says "token revoked". Click a row to
  open its terminal (xterm.js, served from Den's own node_modules: no CDN):
  the scrollback, then the live output, and your keys go to the session.
  Up to four panes tile (a fifth closes the oldest), and the URL holds them
  (`/agents?open=<id>,<id>`), so a reload or Back reattaches each with its
  scrollback. A pane's bar has its name, workspace and runtime, Stop (an
  agent, behind the lock) and Close, which detaches: the session keeps
  running, as it does when you leave the page. "+ Start agent" (or
  `/agents?start=1`) asks for the workspace under All, starts it and opens
  its pane. ⌘K offers "Agents › <ws> / <name>" for each and "Start agent…".
  The Workspaces page's Agents section links to it ("Open in Agents →",
  and Open on a row with a session). In English, Japanese and Spanish;
  light and dark; one column on a phone. Without the optional PTY module
  the list says terminals need it, and nothing else changes.
- **`GET /api/sessions` and the `/api/sessions/<id>/io` WebSocket**
  (0.4.1-dev.5). The list: the sessions and agents of the active
  workspaces, this distribution's only (asking never starts a session
  host). The io socket is the session host's attach: binary frames carry
  output and input, a text frame `{"type":"resize","cols":c,"rows":r}`
  resizes, and the server says `{"type":"session",…}` first and
  `{"type":"exit","exitCode":n}` at the end. Closing it detaches and never
  signals the session; several browsers and the CLI can attach at once
  (the size is the last one's). It is shell-grade: this server's Host, the
  page's Origin, the CSRF token as the `den.csrf.<token>` subprotocol (a
  browser's WebSocket can't send a header), a sign-in beyond loopback, and
  an agent token reaches its own session's io only. Every attach and
  detach is in the audit trail, with the actor from the credential. A
  plain GET of it is 426.

- **`web logout --all` revokes every agent's token** (0.4.1-dev.4, SEC-1
  §6c.2): it is the "something leaked" button, so it ends everything. A
  running agent's next call gets 401 `token_revoked`: "This agent's token
  was revoked (`web logout --all`): restart or resume the agent to get a
  new one." (its stdio MCP server refuses to start with one). The output
  says how many it revoked. Plain `web logout` (one browser, or every
  browser) leaves agent tokens alone.
- **den-claude denies Den's state dir to the agent** (0.4.1-dev.4, SEC-1
  §6c.1): `--settings <file>` (0600) with `permissions.deny` for `Read` and
  `Bash` of `<state>/web.secret` and `<state>/sessions/**`. It binds
  cooperating agents only: an agent runs as the same OS user, and the
  server's token rules are the boundary.
- **`setup`, `up`, `down` and `restart` across active workspaces**
  (0.4.1-dev.4). `-w <workspace>` names the workspace (`setup` takes one
  now; several still go with `--plan`). With no `-w`, a named service
  resolves in the focus first, then across the other active workspaces, as
  the web API's `&workspace=` does: in exactly one, it runs there (the CLI
  says which); in several, an error lists them with the `-w` command for
  each; in none, or names in different workspaces, an error. Each exits 1
  and runs nothing. Before, a service in an active workspace that wasn't
  the focus made `setup` print nothing and exit 0, `restart` say "not
  found" and `up` say "no derived dependencies".

- **Agent actor tokens** (0.4.1-dev.3, SEC-1c, SEC-1 spec §1, §5, §7).
  - **`agents start`** (the CLI and `POST /api/workspaces/<ws>/agents`)
    mints a random `den_at_…` token for the agent and hands it to the
    session as `DEN_ACTOR_TOKEN`, through the §5a-env allowlist's Den
    markers (a caller's, a runtime's or a `--keep-env` value of it is
    dropped). Only its sha256 is stored, in `actor-tokens.json` (0600) in
    the state dir, with the agent, its workspace, its grants and its
    session. One live token per agent: **resume** mints a fresh one and the
    old one stops working; **stop** revokes it, and so does the session's
    end (an exit or a crash), checked when the token is presented.
  - **The scrub always strips a person's credential** from every session's
    env, whatever put it there: `DEN_PERSON_TOKEN`, any value carrying a
    person token, a path to `web.secret`. **`sessions start --keep-env`**
    of one (or of `DEN_ACTOR_TOKEN`) is refused, exit 1, and the session
    host's log records the refusal and who asked (the name, never a value).
  - **The server accepts the agent's bearer.** The CLI inside an agent
    sends its `DEN_ACTOR_TOKEN`, never the person token (an agent without
    one sends none). The audit actor comes from the credential: an entry
    reads `actor: "agent"` only for a verified agent token. Agent headers
    (`X-Den-Agent`, …) next to another credential, or alone, are recorded
    as `claimed` with `unverified: true`, and the Activity panel shows
    them as "(unverified)".
  - **What an agent token can't do**: open another session's routes
    (`/api/sessions/<id>/…`: only its own session; the routes themselves
    come with the terminal), any other shell-grade route (start, resume,
    the session admin routes, so it mints no tokens), `/api/web/*`,
    `/auth`, `/signin`, sign out or rotate; and it never passes the lock
    (R8): no unlock, no sudo password, no prewarmed sudo, and the lock reads
    closed to it. Each answers 403 `agent_forbidden`. A workspace check
    (WS-3a) has its seam in the request guard, allowing everything for now.
  - **The stdio MCP server Den starts for an agent** carries that agent's
    token: its calls are audited as the agent, and `--actor` /
    `--workspace` that don't match the token's record refuse to start.
- **Signing in the browser** (0.4.1-dev.2, SEC-1b, SEC-1 spec §2, §4). No
  password: reading `web.secret` proves you are this computer's user, and
  the CLI does it.
  - **`<cli> web open`** starts the server if needed and opens a fresh tab
    on a sign-in link; **`<cli> web up`** opens one too when it doesn't find
    an existing tab. **`<cli> web login [--next <path>] [--origin <url>]`**
    prints a fresh link, for another browser.
    The link is `http://localhost:<port>/auth?c=<code>&next=<path>`: the
    code works once, within 60 seconds, and is an HMAC of a random nonce
    and its expiry under `web.secret` (the server records the nonce as
    used). It is printed only on that one line and never logged. `next`
    must be a same-origin path (`//evil`, `http://evil`, `/\evil` go to
    `/`).
  - **`GET /auth?c=…`** swaps the code for a session and answers 303 to
    `next`. A bad, expired or used code gets the signed-out page: "That
    sign-in link expired or was used. Run `<cli> web login` for a new one."
  - **The cookie** `den_session_<port>` (an opaque random id; per port, so
    two distributions on one machine keep their own): HttpOnly,
    SameSite=Strict, Path=/, and Secure when the request came over HTTPS
    (the edge's `X-Forwarded-Proto` counts only on the edge hostname from
    a loopback or Docker peer). The record is server-side, in
    `web-sessions.json` (0600) in the state dir, keyed by an HMAC of the id
    under the secret: created, last seen, the user agent (truncated), the
    host it was issued on and its own CSRF token. It never expires
    (0.4.1-dev.4, above).
  - **`GET /api/session`** answers `{ csrf, actor: "person-browser",
    signedIn: true }` for a signed-in browser, with the session's own CSRF
    token (a signed-in browser's mutations must carry that one). Signed out
    on loopback it answers as before.
  - **The route classes (§4).** On loopback no route needs a sign-in
    (0.4.1-dev.4): read-only is open; mutating and **shell-grade** (an
    agent's start and resume, the session admin routes, later the terminal)
    need Origin and CSRF (as in SEC-1a), or the person's bearer (the CLI and
    MCP need no setup). Beyond loopback (the edge hostname, a LAN name, or
    a peer that isn't loopback): every route needs a session or a bearer,
    so a LAN or edge Host is usable again once signed in. Only `/auth`,
    `/signin`, `/api/session` and the UI's static files need none.
  - **The signed-out page** (beyond loopback), in the shell frame: "Sign in
    to use <name>", "Run `<cli> web login` and open the link." with a copy
    button (through the edge the command names its origin), and on
    `127.0.0.1` or `[::1]` a link to the same page on `localhost`, where the
    cookie is. It never offers a form for a secret or a token. `/api`
    answers 401 `signin_required` (R26's shape). In en, ja and es.
  - **localhost is canonical**: the links Den prints use it, and following
    the signed-out page's link from 127.0.0.1 lands signed in.
  - **`<cli> web sessions [--json]`** lists the signed-in browsers (id
    prefix, created, last seen, host, user agent); **`<cli> web logout
    [<id prefix>]`** signs out one, or every browser; **`--all`** also
    rotates `web.secret`, which ends every session and every person token
    (the CLI re-reads it and keeps working), and (0.4.1-dev.4) revokes every
    agent's token. They ask the running server
    with the person token, or edit the state files when it isn't running.
  - **Settings → Command line → Browser sign-in** says whether this
    browser is signed in, with **Sign out** (`POST /api/session/logout`).
  - **A non-loopback bind refuses to start** (`DEN_BIND_HOST=0.0.0.0` or a
    LAN address) without HTTPS in front (the edge, with `edge.tls`), unless
    `web.allow_plain_http_remote: true` is in `config/local/user.yml`: the
    error says a session cookie would cross the network in clear text.
    With it, the machine's own addresses and host name are accepted with
    the port.
- **Request checks on every request** (0.4.1-dev.1, SEC-1a, SEC-1 spec §3).
  Hardening for everyone; no sign-in yet (that is SEC-1b).
  - **Host allowlist** (DNS rebinding): `localhost`, `127.0.0.1` and
    `[::1]` with the server's port, plus the edge hostnames that route to
    Den. Anything else answers 421 `misdirected` (R26's JSON for `/api`, the
    shell-frame error page for a page, which links to the same path on
    `localhost`). The product's own name is accepted when `/etc/hosts` maps
    it to 127.0.0.1 (the URL `web up` opens then), and so is a specific
    address `DEN_BIND_HOST` binds.
  - **Origin** on POST, PUT, PATCH, DELETE and every WebSocket upgrade: an
    allowed host, http or https. A missing Origin needs a valid
    `Authorization`. Otherwise 403 `origin_rejected`.
  - **CSRF**: the shell sends `X-Den-CSRF` on every same-origin mutation,
    through `denShell.api()` or a page's own `fetch()`, with the token the
    new `GET /api/session` hands out (`{ csrf, actor }`, same-origin callers
    only). The token is per server start; after a restart the shell fetches
    a fresh one and retries once. A browser mutation without it answers 403
    `csrf`.
  - **GETs that run something** (they stream over GET, for EventSource):
    `/api/service/exec`, `/api/run`, `/api/workspace/exec`,
    `/api/workspace/sync` and `/api/aws/login`. They answer this server's
    own pages only (`Sec-Fetch-Site: same-origin`, or `none` for a typed
    URL), or a caller with neither header and a valid bearer (the CLI,
    MCP, curl). Another site's `<img src>` or no-cors fetch answers 403
    `cross_site` (or `origin_rejected`), and nothing runs.
  - **One route table** (`route-classes.ts`): every route the server
    dispatches is `readonly`, `mutating` or `shell-grade` (§4), by method
    and path; the checks read it, and SEC-1b will too. A test scans the
    dispatchers and fails on a route the table doesn't classify.
  - Other GETs, pages and SSE streams are unchanged on loopback (§6).
- **`web.secret` and the CLI's person token** (SEC-1a, §5). The server
  creates `web.secret` (32 random bytes, mode 0600) in the state dir at
  start. The CLI and the stdio MCP server send `Authorization: Bearer
  den_pt_…`, derived from it, on every call: nothing to set up. The server
  verifies it in constant time; an invalid bearer answers 401
  `unauthorized`. The audit entry of a call made with it gains `principal:
  "person:<os user>"`, from the credential, never from a header.
  `<cli> web token --print` prints it for curl (stdout only, with a
  one-line note on stderr that it grants your access).
- **Agents on the Workspaces page** (0.4.1-dev.0, AG-4a, AG spec §5c).
  Under the selected workspace's repo table, one row per agent: id and
  persona, runtime, state (`running`, `stopping`, `stopped`, `ended`,
  `exited (<code>)`), directory and when its session started. **Stop**, and
  **Resume** where the record allows it (the runtime declares resume and the
  agent isn't running). **+ Start agent** picks a persona and a runtime. The
  workspace header counts them ("n agents"). In en, ja and es.
  - Routes: `GET /api/workspaces/<ws>/agents`, `POST
    /api/workspaces/<ws>/agents` (start), `POST
    /api/workspaces/<ws>/agents/<id>/stop` and `…/resume`, `GET
    /api/personas`. They call the CLI's own operations (the new
    `agent-ops.ts`, which `<cli> agents` is now a front for): neither keeps
    state of its own, and a workspace lists its own agents only.
  - Guards: the lock (R8) gates Start, Stop and Resume (423 `locked`;
    the page opens the lock first, as for a service action),
    `agents.max_concurrent` caps starts (429 `cap`), and an agent actor is
    refused (403). Errors are R26's shape and reach the page as error
    toasts. The agent's env is the CLI's allowlist (§5a-env), and every
    action is audited with the person as its actor.
  - Listing never starts a session host: with none running, every agent
    reads `ended`.
  - No terminal and no Open in dev.0 to dev.4: dev.5 adds them (the Agents
    tab, above).

### Changed

- **No browser sign-in on loopback, for any route** (0.4.1-dev.4; Ward,
  2026-11-06; SEC-1 Q-SEC-1). On localhost the agents (start, resume), the
  browser-session routes, `/signin` and, later, the terminal need only what
  any change needs: this server's Host, the page's Origin and its CSRF
  token. The lock (R8) stays the only prompt. A sign-in is still required
  for every route when the server is reached beyond loopback: the edge
  hostname, a LAN name or address, or a peer that isn't loopback (a
  `DEN_BIND_HOST` bind). The Host allowlist, the Origin check,
  `X-Den-CSRF`, `web.secret`, the person token and agent tokens (and what
  an agent token can't do) are unchanged.
- **A browser session never expires** (0.4.1-dev.4; SEC-1 Q-SEC-2): it ends
  at sign-out, `web logout` or `web logout --all`. The cookie asks to be
  kept 400 days, a browser's most. `web.session.idle` and
  `web.session.max` are gone: if either is still in a config file the
  server logs that it is ignored, naming the key and the file, and starts.
- **Health covers every active workspace, whatever is in view**
  (0.4.1-dev.4, WS-6.4). `/api/health` and its stream check every active
  workspace's services; each row carries `inView` (one of its workspaces is
  in the view scope). The top bar's chip and drawer count only the rows in
  view; the pages get every row, so the Workspaces page shows a workspace's
  real health when it is outside the view (it read "unknown (not
  checked)").
- **The stdio MCP server's startup line says `unverified`** (0.4.1-dev.4,
  SEC-1 §6c.3) when no `DEN_ACTOR_TOKEN` verified its `--actor`: "scoped
  to north as agent:planner (unverified: no DEN_ACTOR_TOKEN)".
- **`/signin` is read-only** (0.4.1-dev.3). Signed in, or on loopback, it
  answers 303 to its (same-origin) `next`; signed out beyond loopback, the
  signed-out page. It was shell-grade, so the route's own check never ran
  beyond loopback.
- **`web up` and `web restart` print the server's refusal** (0.4.1-dev.3):
  when the server exits at start (a non-loopback bind without HTTPS, a
  wrong `web.allow_plain_http_remote` value) the CLI prints "<name> web refused to start:
  <the reason line>" and then where the log is, instead of waiting out
  "did not become ready". Secrets in the line are redacted.
- **`web sessions --help`** says that LAST SEEN is written at most once a
  minute, so it equals CREATED right after a sign-in, and that a session
  never expires.
- **`agents list` shows `stopping`** for an agent that was stopped while its
  session is still on its way out (it was `running`), and its `--json` rows
  gain `startedAt` and `resumable`.

### Fixed

- **A non-loopback bind needs `web.allow_plain_http_remote`, edge or no
  edge** (0.4.1-dev.5, a dev.4 dogfood finding). With the edge configured,
  `DEN_BIND_HOST=0.0.0.0` started, but the server's own port still answered
  plain HTTP on every interface. It is refused now unless
  `web.allow_plain_http_remote: true` is in `config/local/user.yml`; the
  one exception is the Docker bridge address (`172.16.0.0/12`, as
  `DEN_BIND_HOST=172.17.0.1`) with the edge configured, for an edge that
  reaches the host there (Linux). The edge on macOS reaches Den on
  loopback and needs neither.
- **The edge hostname is believed only from the edge** (0.4.1-dev.5): a
  request whose `Host` is the edge hostname from a peer the edge can't be
  (not loopback, the Docker bridge or Docker Desktop's network) is 421
  `misdirected`. A LAN client could send the edge's name straight to a
  non-loopback bind and be treated as coming through the edge.
- **`web.allow_plain_http_remote` in the distribution config is said to be
  ignored** (0.4.1-dev.5): it is read only from `config/local/user.yml` (a
  choice for one machine); the server logs a warning naming the file it
  found it in, and the refusal names the file to set it in.
- **den-claude's Bash denies match** (0.4.1-dev.5): Claude Code 2.1.x asked
  for approval of `cat <state>/web.secret` instead of denying it; the
  legacy `Bash(cat <path>:*)` shape didn't match. The rules are Claude
  Code's wildcard form now (`Bash(*<path>*)`, and `cat`, `head`, `tail`,
  `less`, `more`, `xxd`, `od`, `strings`, `base64` and `cp` of it), with
  the path under `~` and `$HOME` too, and a path with spaces escaped. The
  `Read` rules are unchanged.
- **`restart <repo>/<svc>` of a single-service repo restarts it** after
  `up <repo>` (0.4.1-dev.5, a dev.4 dogfood finding). The record was kept
  under `<repo>`, so the restart found none, adopted the running process
  and printed ✔ without restarting anything, leaving two records on one
  process group. For a repo with one service, `<repo>` and `<repo>/<svc>`
  are one daemon now; a duplicate left by dev.4 is merged at the next
  command; and a restart that adopts a process restarts it.
- **`up`, `down`, `restart` and `setup --help` mention `-w <workspace>`**
  (0.4.1-dev.5).
- **A subcommand's `--help` is its own** (0.4.1-dev.4): `web sessions`,
  `web login`, `web logout` and `web token --help` (or `-h`) printed the
  general web help, and `mcp connect|disconnect|clients|config --help`
  printed `mcp`'s, because the dispatcher answered `<command> --help`
  first. `web login`, `web logout` and `web token` have a help of their own
  now (`web token --help` exited 2).
- **A relative `product.state_dir` is relative to den.yml's directory**
  (0.4.1-dev.4), the distribution root. It was resolved against the cwd, so
  an agent's CLI or MCP server started in its workspace's directory read
  and wrote another state dir (another `web.secret`, other tokens).
- **Den's test servers are all tracked** (0.4.1-dev.4): every suite and
  helper that starts a web or MCP server starts it in a process group of
  its own and stops the group (tests/child-servers.ts), so none outlives a
  run.
- **A command name that isn't declared never runs** (0.4.1-dev.3, SEC-1
  §6b.2). `/api/service/exec?cmd=constructor` (or `toString`, any name an
  object inherits) ran `undefined` as a shell command; the service and
  workspace command lookups now read the declared commands only. `/api/run`
  refuses a `module` that isn't a module name (a `..` segment, a slash at
  the start), 400.
- **A web server whose output's reader is gone no longer spins**
  (0.4.1-dev.3). When the terminal, script or test runner that started the
  server was killed, the next log line failed with EPIPE and the "continue"
  guard for uncaught errors logged that to the equally closed stderr, which
  failed again: a loop at a full core that stopped the server answering,
  for as long as the orphan lived. The server now writes nothing once its
  output is gone, and shuts down (as for SIGTERM: services it started stay
  up). A server `<cli> web up` starts logs to a file and is not affected.
- **The server's exit is bounded** (0.4.1-dev.3). A SIGTERM or SIGINT with
  no prompt waiting on the person forces the exit after 10 s
  (`DEN_SHUTDOWN_DEADLINE_MS`) if the shutdown hasn't finished, and a
  second signal exits at once (it was ignored, so a stuck shutdown left the
  server deaf to every later SIGTERM).
- **Den's own test servers never outlive a test run** (0.4.1-dev.3): they
  start in a process group of their own, a test stops the whole group, and
  the run's global teardown (or the next run's setup) stops any group a
  killed or timed-out test left behind.
- **The Release page with no deploy environment** (`environments: [local]`
  only) no longer asks `/api/release/status?env=undefined` (a 400 on every
  load); it says no deploy environment is configured.
- **An agent's persona shows on every row** (0.4.1-dev.1), an id that is
  its persona too ("planner persona planner").
- **The unlock popover names agents** (0.4.1-dev.1): "Unlock to start, stop
  and restart services and agents", in en, ja and es.
- **Another workspace's agent is a 404 before the lock** (0.4.1-dev.1):
  Stop or Resume of an agent id that belongs to another workspace answers
  "no agent here" even while the lock is closed (it answered 423), and
  still never names the other workspace.
- **The 421 page and the signed-out page start no polls** (0.4.1-dev.2, a
  consumer's SEC-1a dogfood). Every `/api` call from them would answer the
  same refusal, so the server marks them and the shell, as for an invalid
  config, starts none of its polls and streams (health, the lock, the env
  list, themes, the changelog, the stale-server check); the status chip
  reads "Status unknown" instead of "Checking…" forever.
- **No config polls under an invalid config.** The server marks every page
  it serves while the config fails validation, and the shell also learns it
  from the first `422 config_invalid` answer. From then on it starts none of
  the polls and streams that read the config (health and its stream, edge,
  workspaces, applications, the org config, the sudo vault status, Logs'
  services, Settings' workspace settings), so the browser console no longer
  logs a "Failed to load resource … 422" line for each of them. A reload
  once the config is fixed starts them again.

### Migrations

- **Scripts that POST to `/api` with curl** need `Authorization: Bearer
  $(<cli> web token --print)` or an `Origin` (SEC-1a), and so do curl GETs
  of the routes that run something (`/api/service/exec`, `/api/run`,
  `/api/workspace/exec`, `/api/workspace/sync`, `/api/aws/login`). Other
  GETs work unchanged.
- **A Host other than `localhost`, `127.0.0.1`, `[::1]` or Den's edge
  hostname** answers 421 (SEC-1a). A server exposed with
  `DEN_BIND_HOST=0.0.0.0` goes through the edge, or sets
  `web.allow_plain_http_remote: true` in `config/local/user.yml`: then the
  machine's own addresses and host name work again, signed in (SEC-1b).
  Without either, a non-loopback bind now refuses to start, saying why.
- **SEC-1: nothing asks for a sign-in on localhost.** Pages, read-only
  calls, the shell's changes, agents and (later) the terminal work as
  before; the lock (R8) is the only prompt. A sign-in is needed only when
  the server is reached beyond loopback (below).
- **`web.session.idle` and `web.session.max` are ignored** (a session never
  expires). Remove them; until then the server logs a warning naming each,
  and starts.
- **Supported browsers for signing in**: Chromium, Firefox and Safari 16.4
  or later. A browser that sends neither `Sec-Fetch-Site` nor `Origin`
  (Safari before 16.4) can't sign in (it can still use localhost, where no
  sign-in is asked).
- **Edge-fronted or remote users** see the signed-out page once; `<cli> web
  login --origin <the edge's URL>` (the page shows the exact command) signs
  that browser in.
- **Scripts that call `/api` with curl from loopback**: GETs work
  unchanged; mutations need `Authorization: Bearer $(<cli> web token
  --print)` or an `Origin`. Through the edge every call needs the bearer.
- **The GETs that run a service's, a workspace's or a test's command**
  (`/api/service/exec`, `/api/run`, `/api/workspace/exec`,
  `/api/workspace/sync`, `/api/aws/login`) are classed `mutating`, as §4
  lists up, down and restart, not `shell-grade`: they need no sign-in on
  loopback, and keep SEC-1a's same-origin-or-bearer check.
- **Audit entries (SEC-1c).** `actor: "agent"` now means a verified agent
  token. Agent headers without one (an MCP server started with `--actor`
  but no token, a script that sets `X-Den-Agent`) record the person (or
  `user`) as the actor, with the headers under `claimed` and `unverified:
  true`. A reader that filtered on `actor: "agent"` and the headers should
  read `claimed` for those.
- **An agent's MCP server** is audited as the agent only when it inherits
  the agent's `DEN_ACTOR_TOKEN` from the session (Den starts it so); a
  hand-written MCP entry with `--actor agent:<id>` and no token is now a
  claim.
- **`sessions start --keep-env DEN_PERSON_TOKEN`** (or of a variable that
  holds a person token or a path to `web.secret`) is refused; it was
  passed with a warning.

## [0.4.0] - 2026-11-06

0.4.0-dev.2 and later are built on 0.3.0 and include all of it (below).

### Added

- **`<cli> doctor --probe`** (0.4.0-dev.3, AG spec §5a-env; a consumer's
  dogfood finding). Opt-in: it starts a short probe session through the
  real session host for a plain session and for each available runtime's
  agent env (built as `agents start` builds it, running a tiny node script
  instead of the runtime's CLI). The probe prints key names and whether
  each is credential-shaped, never values. It exits 1, one row per finding,
  when a runtime's `scrubEnv` name or a credential-shaped variable reaches
  either; without the PTY module it says unavailable, not failed. Plain
  `doctor` still never spawns anything, and adds a note to run `<cli>
  doctor --probe` when agents are configured (an `agents:` block or an
  agent record).
- **`sessions start --keep-env NAME`** (0.4.0-dev.3): one exact name per
  flag, repeatable, no globs. The session host's log names each kept
  variable and who asked, never its value, and marks a credential-shaped one
  (it is still passed). Refused for an agent (`DEN_AGENT` set); `agents
  start` has no `--keep-env`.
- **Runtime contract: `envPassthrough` and `scrubEnv`** (0.4.0-dev.3). A
  runtime names extra caller variables it needs (den-claude:
  `CLAUDE_CONFIG_DIR`) and names it owns that must never reach a session
  (exact, or a prefix ending in `*`; den-claude: `CLAUDECODE`,
  `CLAUDE_CODE_*`). Every runtime's `scrubEnv` is removed from every
  session's env last, whatever put it back. `LaunchOutput.warnings` are
  printed at start.
- **den-claude passes `--permission-mode`** (0.4.0-dev.3; a consumer's
  dogfood finding): `default` unless the persona's `permission_mode` sets
  `default`, `acceptEdits`, `plan` or `bypassPermissions` (anything else is
  an error naming the key), so `approvals: "terminal"` means prompts reach
  the terminal. `bypassPermissions` prints a one-line warning at start.
- **`GET /api/activity?address=workspace:<ws>`** (0.4.0-dev.3; a consumer's
  dogfood finding): an agent's cross-workspace call under a grant, which has
  no repo or service, is listed under the workspace it reached and the
  agent's own. Before, it showed only in the server log.
- **Agents: personas, runtimes and the agent record** (0.4.0-dev.1, AG-2a).
  `<cli> agents start -w <ws> --persona <p> [--runtime <r>] [--model <m>]
  [--id <id>]` resolves the persona and the runtime, asks the runtime for
  argv, env and files, and starts the agent as session `<dist>-<ws>:<id>`
  in the workspace's checkout dir (what `/api/workspaces` reports as its
  `resolvedDirs`), capped by `agents.max_concurrent`. `agents stop <id>`
  ends its session (TERM) and marks it stopped; `agents resume <id>`, only
  when its runtime declares resume and its session is not running, starts a
  new session in the same cwd continuing the last run. `agents personas
  [--json]` lists the personas. `agents list -w <ws>` now shows each
  agent's persona, runtime, model, state and cwd. Attach with `sessions
  attach`.
  - **The agent record**: `<stateDir>/agents/<id>.json` (0600, directory
    0700): id, persona, runtime, model, workspace, cwd, session, start and
    stop times, and the runtime's resume handle. Never the env or the argv.
    An id is unique in a distribution: the default is the persona's id, or
    `<persona>-<ws>` when another workspace has that one.
  - **Personas** are markdown files with YAML front matter; the body is the
    role prompt. The format is a Claude Code agent file read as it is
    (`name`, `description`, `model`, `tools`; `model: inherit` means none),
    with Den's own keys beside it: `id`, `role`, `runtime`, `standing`,
    `context` and `argv`. A pack is a directory of them; a pack with an
    `agents/` directory (a Claude Code plugin) is read from there. Den ships
    a default pack: planner and orchestrator (standing), fe-dev, be-dev,
    devops, reviewer and ux-designer, with short runtime-neutral prompts.
  - **Runtimes** are strategy kind `runtime` (`<cli> doctor` lists it).
    `den-claude` (default) finds `claude` on PATH and reads its version from
    the install without running it; it launches `claude --session-id <id>
    --mcp-config <file> --strict-mcp-config [--model <m>]
    --append-system-prompt <role prompt>` and resumes with `--resume <id>`.
    `generic` runs the persona's `argv` template, substituting `{model}`
    and `{mcp_config}`; it declares no resume.
  - **An agent's MCP is pinned to its workspace**: its MCP config
    (`<stateDir>/agent-files/<id>/mcp.json`, 0600) runs `<cli> mcp
    --workspace <ws> --actor agent:<id>`, plus `--grant <ws>` for each
    workspace in `agents.<id>.grants`.
- **`<cli> mcp --grant <ws>`** (0.4.0-dev.1, AG spec §5b; repeatable): a
  scoped server also serves that workspace, only when the org config's
  `agents.<id>.grants` lists it (a flag alone is refused, exit 2). A call
  naming a granted workspace is reported before it runs, and the web
  server's audit entry names both workspaces (`workspace` and
  `targetWorkspace`). `workspaces` lists the scoped workspace and its
  grants; tests run when the focused workspace is either. Logs and manifest
  checks stay on the scoped workspace's own services.

- **Sessions: terminals that outlive the web server** (0.4.0-dev.0,
  AG-3a). `<cli> sessions start --workspace <ws> --name <n> [--cwd <dir>]
  -- <argv…>` runs argv in a PTY named `<dist>-<ws>:<n>`; `sessions list
  [-w <ws>] [--json]` lists them (`-w` shows that workspace's only);
  `sessions attach <name|id>` is a raw terminal on one (output fans out to
  every attachment, scrollback replays first, SIGWINCH resizes, ctrl-]
  detaches and leaves it running); `sessions kill <name|id> [--signal
  INT|TERM|KILL]` signals its process group (TERM by default) or, once it
  has exited, removes it and its scrollback. A name is the full name,
  `<ws>:<n>`, a bare `<n>` only one session has, or the id. Usage errors
  exit 2.
  - A **session host** owns every PTY: `<cli> sessions host`, one detached
    process per distribution (its own session and process group), started
    on demand by the first client and serving `<stateDir>/sessions.sock`
    (mode 0600). Restarting the web server, or the CLI that started a
    session, leaves it running. A second host finds the first and stands
    down; a socket nobody answers on is stale and is replaced. `sessions
    host --stop` stops it (its running sessions end). The host logs to
    `<stateDir>/logs/<cli>/sessions-host.log`. Its protocol is versioned
    (newline JSON, v1).
  - **Scrollback** is a 2 MB ring per session, flushed to
    `<stateDir>/sessions/<id>.log` (0600), so after a host restart a session
    is listed as exited and attaching replays its history. A record holds
    the name, cwd, pid, times and exit code, never argv or env.
  - **`agents.max_concurrent`** (default 4) caps the sessions running at
    once; a start past it is refused, naming the key. A value that is not a
    whole number of at least 1 is an error naming the key.
- **`<cli> agents list -w <ws> [--json]`** (0.4.0-dev.0): that workspace's
  sessions as agents. Persona and runtime come from the agent record
  (0.4.0-dev.1); a session started with `sessions start` has them blank.
- **`<cli> doctor` lists the session backend** (0.4.0-dev.0): `den-pty`,
  available when the PTY module loads, else why not. It is never a doctor
  failure.

### Changed

- **A session's environment is an allowlist** (0.4.0-dev.3, AG spec
  §5a-env; a consumer's dogfood finding). Every session started an agent
  with the caller's whole environment, so an agent started from inside
  Claude Code inherited `CLAUDECODE` and `CLAUDE_CODE_*` (Claude Code then
  turned transcripts off, so resume could not work, and the agent could
  message peers as its parent), and every secret in the caller's env reached
  every agent. Now every session's env starts empty: `PATH`, `HOME`, `USER`,
  `LOGNAME`, `SHELL`, `TERM` (default `xterm-256color`), `COLORTERM`,
  `LANG`, `LC_*`, `TZ` and `TMPDIR`; then, for a plain session, the names
  given with `--keep-env`; for an agent, its runtime's `envPassthrough`, its
  launch env and `DEN_AGENT=agent:<id>`; then every runtime's `scrubEnv` is
  removed. `sessions start` names the variables it left out, never values.
  An agent's MCP server gets the distribution's location (`DEN_ROOT`,
  `<PREFIX>_ROOT`, `<PREFIX>_HOME`, when set) in its own config. The
  credential patterns test workers are scrubbed with now live in Den
  (`src/shared/secret-env.ts`), and the tests import them.
- **`agents resume` of a session that was never prompted starts fresh**
  (0.4.0-dev.3; a consumer's dogfood finding): there is no conversation to
  continue, so it starts under the same conversation id (`--session-id`, not
  `--resume`) and says "starting fresh: it was never prompted, so there is
  no conversation to resume". The session host records whether a session
  ever got input with a line end (`prompted`), never the input.
- **`agents start` and `resume` report an early exit** (0.4.0-dev.3; a
  consumer's dogfood finding): Den watches the new session for up to 3 s;
  a non-zero exit prints the code and the last lines it printed (at most
  10, escapes stripped, secret-shaped values redacted) and exits 1. Before,
  it printed "resumed agent …" and exited 0 while the agent's CLI had
  exited 1.
- **`agents list` shows agents only** (0.4.0-dev.3; a consumer's dogfood
  finding): a session without an agent record (from `sessions start`) is
  left out; `sessions list` shows it.
- **`sessions attach` prints its banner first** (0.4.0-dev.3; a consumer's
  dogfood finding): `[attached to …]`, then the scrollback replay.
- **An MCP scope refusal names the agent's grants** (0.4.0-dev.3; a
  consumer's dogfood finding): `(agent:<id>; grants: <a>, <b>)` or
  `(agent:<id>; no grants)`.
- **A PTY module is an optional dependency** (0.4.0-dev.0, Q-AG-1):
  `@lydell/node-pty` 1.1.0, exact. Its binaries are prebuilt per platform
  (macOS and Linux, x64 and arm64; Windows) in packages npm installs with
  it, with no install script and nothing downloaded. Installed with
  `--omit=optional`, or on another platform, Den runs as before and
  `sessions start` says den-pty is unavailable and why.
- **`agents list --json`** (0.4.0-dev.1): each row has `state` (running,
  exited, stopped or ended) and, for an agent with a record, `persona`,
  `runtime`, `model`, `workspace` and `cwd`; `session` is absent for a
  record whose session is gone.

### Migrations

- **Plugins with a `den` range that ends below 0.4.0** (for example
  `>=0.3.0-0 <0.4.0`) are skipped on 0.4.0, and `validate` fails them:
  widen the range (for example `<1.0.0`). A plugin with no `den` range,
  as Den's own themes, needs nothing.
- `agents:` is a new, optional block of the org config. Any key other
  than `max_concurrent` and `persona_packs` is an agent id; an invalid value
  is an error naming the key:

  ```yaml
  agents:
    max_concurrent: 4
    persona_packs: [personas] # relative to the distribution root
    planner:
      grants: [other-workspace] # widens agent planner's MCP scope
  ```

## [0.3.0] - 2026-11-06

0.3.0-dev.31 and later include all of 0.2.7 (below).

### Added

- **R26a's 422 page: "Config is invalid"** (0.3.0-dev.40). A page
  navigation with a config that fails validation gets the shell frame
  with a table of each problem (file, key path, message), the command
  that shows them in a terminal (`<cli> validate`), "Reload once fixed",
  and links to Logs and Settings, in en, ja and es. The rail stays
  usable: `/settings` and `/logs` load whatever the config holds, and so
  do the routes the shell and those pages need (`/api/settings`,
  `/api/themes`, `/api/scope`, `/api/workspaces/settings`,
  `/api/sudo-password/status`, `/api/environments` (dev.41), besides `/api/server-info`,
  `/api/server-log`, `/api/changelog` and `/api/web/restart`). Any other
  page answers 422 with this page.
  - Org config validation lists every problem, not the first: a
    ConfigError carries `issues` (`{ file, key, message }`), its message is
    one line per issue as each always read, and the 422 JSON body gains
    `issues`.
- **`up --dry-run` says what up will do about a pre-dev.37 record or a
  held port** (0.3.0-dev.40, a consumer's dev.39 nit; it said only "Would
  up"): "would adopt pid N (port P), nothing started", "would drop the
  record (nothing running), then start it", or "port P held outside the
  repo: would not start" (exit 1, as the real up). It signals nothing and
  writes no record.
- Everything in 0.2.8 (scoped MCP for agents, orgs that own their sources,
  config validation that stops every command) is in 0.3.0.
- **The UI in Japanese and Spanish** (0.3.0-dev.39, R19; R10's and R21's
  Language).
  - Catalogs for en, ja and es. en is shell.js's `MESSAGES.en`, the
    fallback; ja and es are `public/i18n/<lang>.js`, which the server
    loads before shell.js for a page in that language (with
    `<html lang>`), so the first paint is already in it. Every lookup is
    `t(key, vars)`; a `key.one` (any CLDR category) is the plural form
    `Intl.PluralRules` picks for `n`, and numbers go through
    `Intl.NumberFormat`.
  - The language is a user pref, `language:` in `config/local/user.yml`
    (absent: English), read and written by `/api/settings` (`ui_languages`
    lists the choices; anything else is a 400). The user menu has a
    Language section, each language named in itself, Settings → Appearance
    a Language row, and ⌘K a "Language: …" command; a pick reloads the
    page in it.
  - The whole shell is converted: rail, top bar and scope menus, status
    chip and drawer, ⌘K palette (its Settings rows too), Runs chip and
    dock, lock popover, user menu, What's new, the stale-server pill and
    restart overlay, the engine and network banners, the error toasts and
    the 404 and 500 pages. The pages' own content (Workspaces, Graph,
    Services, Logs, Tests, Environments, Releases, Edge and the Settings
    page's rows) is still English: they move to `t()` page by page.
  - Never translated: names (services, workspaces, repos, themes,
    languages), logs, command output, run labels, and "Copy details"
    (it is for a report, so it stays English).
  - Guards: `i18n.test.ts` fails when any catalog lacks a key en has, has
    one en doesn't, drops a placeholder, or uses a plural form its
    language doesn't; when the code looks up a key en lacks; and when a
    node-side `EN_FALLBACK` drifts from en. `i18n-shell.browser.test.ts`
    draws the shell in a pseudo-locale with every overlay open and fails
    on any word that skipped `t()`.
  - English shows exactly what it did, apart from the new Language
    controls.

- **Errors people can see and act on** (0.3.0-dev.38, R26, Ward QA
  2026-11-05: "we don't handle 500 or 404s from the den server with
  anything remotely obvious ... just text").
  - A page request that fails gets the shell frame (rail, top bar, status
    chip) around an error page (`error.html`, `error-page.js`). 404 "Page
    not found" shows the path, "Did you mean …" from the command palette's
    own matcher (`rankCommands`), links to Workspaces and Search (⌘K) and
    the list of pages; a path under `/plugins/<id>/` says which plugin it
    belongs to and that it isn't installed. 500 "Something went wrong"
    shows the method and route template (never query values), the time,
    a request id, Retry and Copy details, and no stack: the server log
    has it under the same request id (`✗ GET /route failed (req
    <id>): …`). Assets and non-browser requests keep a plain 404.
  - Every `/api/*` error is JSON, one shape:
    `{ ok: false, error, code, requestId }` (`code`: `not_found`,
    `bad_request`, `internal`, `method_not_allowed`, `engine_stale`, …). It
    holds at the response for every route, whatever the route sends, and a
    route's own fields (`runCmd`, …) are kept. Every response carries
    `X-Request-Id`; a failed request's log line carries the id.
  - `denShell.api(method, url, body?)`: the one client path for a call. It
    resolves with the data or throws a typed error (`DenApiError`: status,
    code, requestId, network); one no page catches becomes a toast with
    the message, the request id, Retry and Copy details
    (`denShell.errorToast`). The shell's own calls, the scope and focus
    menus, Services' workspace panel, the Workspaces page's add, create,
    delete, rename, auto-start, mode and open-in-editor/terminal actions,
    Releases' config save and deploy start, and the log search use it.
  - When fetches fail at the network level (the server stopped or is
    restarting), a banner says "Den's server isn't responding — retrying",
    retries with backoff (1 s doubling to 15 s, or Retry now), and clears
    itself when the server answers; meanwhile the status chip reads
    "Status unknown", never a stale green.
- **A server older than the engine on disk says so** (0.3.0-dev.38, MD-2).
  After a pin upgrades Den under a running web server, the server keeps the
  old engine in memory while serving the new pages, so their new routes
  404. The server records the engine's version and build id (a hash of its
  package.json) at startup and compares them with the engine on disk on
  page requests (cached for 3 s). On a mismatch every page leads with a
  banner, "Den was updated to <new>. This server is still running <old>.
  Restart it: `<cli> web restart` (or your service restart).", an unknown
  route answers that message (`/api`: code `engine_stale` with `loaded`
  and `onDisk`) instead of a 404, and a failed MCP tool call names both
  versions and the restart. `/api/server-info` gains `loaded` and `onDisk`
  (`{ version, buildId }`) and `engineStale`; its `version` is now the
  engine the server runs.
- **DOC-1: the README's screenshots, generated** (0.3.0-dev.40; `npm run docs:shots`,
  `scripts/doc-shots.mjs`). Runs Den on a scratch copy of
  `examples/distribution` with the `examples/demo` repos as its workspace (a
  docker shim, a random localhost port, a throwaway HOME, and a server env
  built from HOME, PATH and the DEN_* it needs, never the caller's), and
  writes to `docs/images/<version>/` (package.json's version without the
  prerelease suffix): `hero-dark.png` and `hero-light.png` (the Graph page,
  2x), `social-preview.png`, `workspaces.png`, `graph.png`,
  `status-drawer.png`, `edge.png`, `runs-dock.png`, the `make up`
  animation (`up.gif` with ffmpeg, else `up.webp` with img2webp, else
  skipped with a message) and `alt.json`, the alt text. Size budgets: hero
  400 KB a theme, the rest 200 KB, the animation 5 MB; over budget, the run
  fails. Nothing reaches the tree unless every shot passes.
  - The capture guard (`scripts/doc-shots-guard.js`): before each shot, the
    page's innerText, every title, alt, aria-label and placeholder, and SVG
    text go through the org-name gate's own matcher, now shared
    (`scripts/org-names.js`, used by `org-name-gate.mjs` too). A hit aborts
    the run naming the shot and the term, never the text around it, and
    writes no image; so does a path under the real HOME. Without
    DEN_ORG_NAMES or DEN_ORG_NAMES_FILE the script refuses (exit 2);
    `--unguarded` is for local layout work only.
  - The images stay out of the npm package: `files` has `!docs/images/`,
    and dist-smoke fails on any image in the tarball.
- **`npm run docs:links`** (`scripts/docs-links.js`) checks that every
  relative link in README.md and docs/ reaches a file and, with a
  `#fragment`, a heading.

- **`stack_namespace`: a workspace can choose its stacks' Compose
  namespace** (0.3.0-dev.36, Ward 2026-11-05). By default nothing changes:
  a stack runs as Compose project `<stack>-<workspace>` (`default`:
  `<stack>-main`), and so do its containers, volumes and networks. A
  workspace can opt out with `stack_namespace: <slug>`, which replaces that
  suffix: several workspaces can then share one namespace, and a stack
  keeps its data when its repo moves to another workspace.
  - Where: `workspaces.<ws>.stack_namespace` in
    `config/local/workspaces.yml`, or `stack_namespace` on a blueprint
    workspace (`defaults.workspaces.<n>`, next to `org`). First match wins:
    workspaces.yml, the blueprint, then the workspace's own name.
    `workspace seed` carries the blueprint's value into the workspace it
    seeds. workspaces.yml overriding a different blueprint value is a
    warning naming both, as for `org`. The value is lowercase letters,
    digits and dashes; anything else is a config error naming the key.
  - One resolver: every stack path (`stack` commands, `/api/stacks`,
    Den's in-process compose health checks, a stack service's container
    lookup, `workspace deactivate`'s running-stacks note) turns a workspace
    into its suffix through `resolveStackWorkspaces`.
  - A shared namespace means a shared instance, keyed by checkout. Two
    workspaces bringing up the same stack from the same checkout (repo
    path and branch) share one project: `stack down` (and `down <repo>`)
    from one while another active workspace in the namespace still holds
    it detaches instead of stopping it; the last one stops it
    (`stack down --force` stops it regardless). A workspace skipping the
    stack as already healthy is recorded as an owner too. The owners are
    kept in `owners.json` in the project's edge state directory, and
    re-derived on every decision (active, same namespace, still holds the
    stack), like Den's own service refcount. Bringing it up from a
    different checkout or branch is refused (`ServiceConflictError`,
    `identity_mismatch`), naming both checkouts and the namespace: Den
    never swaps the containers under another workspace.
  - Visible: `workspace list` gains a Stacks column when a workspace's
    namespace is not its default; the Workspaces page header shows a
    "stacks: <ns>" chip; `GET /api/workspaces` adds `stackNamespaces`, each
    workspace's resolved `stack_namespace`, its `source` (`workspace`,
    `blueprint` or `default`), its `default` and whether it `differs`.
  - `DEN_STACK_WORKSPACE` still wins over all of it, for that one process:
    a per-command override (it also bypasses the owner refcount), not a
    migration tool. To move a workspace's stacks onto another namespace
    for good, set `stack_namespace`.
- **The graph's edges flow when a card is selected, and stay on top**
  (0.3.0-dev.35, R22b, Ward's QA of dev.34). Selecting a card only
  thickened its edges, and the edge layer painted under the group frames,
  repo frames and cards, so an opaque frame hid an edge or an arrowhead
  that crossed it (dev.34's routed cross-group edges too). The edge layer
  now paints above the frames and cards, still taking no pointer events
  (cards under an edge stay clickable). A highlighted edge carries a
  marching-dash overlay, in its kind's colour, moving from the dependent
  to its dependency (data-f to data-t) at about one cycle a second: a
  selected card's dependencies flow out of it and its dependents flow in.
  Under reduced motion nothing moves: a highlighted edge is drawn thicker
  in the accent colour.
- **Workspaces: Local Dev is an ops page** (0.3.0-dev.35, R24a–e, Ward
  2026-11-05: "the UX is a bit of a kitchen sink"). One job: run your
  workspaces.
  - R24a: the rail item, the page title and its header read
    **Workspaces** (same icon and place). `/` and `/local-dev` still serve
    it; the palette finds it as "Local Dev" too. The nav label key is
    `n.workspaces`.
  - R24b: the "⚙ Settings" footer under the workspace list is gone; "+ new
    workspace" stays.
  - R24c: the selected workspace's header adds **Open in Graph →**
    (`/graph?ws=<name>`) and a ⋯ menu: Workspace settings
    (`/settings?ws=<name>#workspace`, the old "Settings ↗" tab), Rename,
    Delete.
  - R24d: **one repo table** replaces the Graph, Applications and Config
    tabs. Per repo: the health dot and rollup ("2/2 healthy", or the
    failing check), the branch, the mode with "use local / use managed",
    the last run's result and time (from the runs dock), Start, Stop,
    Restart, Logs (in the dock) and ⋯ (terminal, editor, auto-start,
    clone, validate, remove). A repo with several services expands to a
    sub-row each (keyboard: the ▸ button, `aria-expanded`). Problems sort
    first, then the startup order, with the fix inline: the status
    drawer's text and Start/Logs buttons, from one source
    (`topbar.js problemFix`). **Group by** None, Application (as `den
    apps`, each application's Up/Restart/Down in its row) or Org, a user
    pref (`graph.groupBy`). **Find** uses the Graph page's matcher. "+ Add
    repo" sits under the table; "Validate a manifest" folds under it. The
    empty state is unchanged. A real `<table>` with `th scope`; every
    action button is named with its repo or service.
  - R24e: on Workspaces the runs dock shows the selected workspace's runs
    (a run belongs to every workspace that has its repo; one with no repo,
    such as Sync, always shows), with an **All runs** toggle in the bar.
    `denShell.runs.scope({ ws })`, and `runs.add(…, { ws })` tags a run.
  - Not changed: the Graph page, Services, Settings and every API; no
    consumer config needs a change.

- **The Graph page** (0.3.0-dev.32, R22, Ward 2026-11-05). Develop ›
  Graph, after Local Dev, at `/graph`: the workspace graph alone, full
  width under its page header, with the same toolbar, zoom, Maximize
  (which now hides the page header too) and details panel as Local Dev's
  Graph tab. It shows the workspace Local Dev would (`?ws=`, else the
  view scope when it is one workspace, else the focus). Local Dev keeps
  the workspace list, the workspace's actions and its tabs, Graph tab
  included. Overview and Security stay out for now.
- **A page header on every page** (0.3.0-dev.32, R20). The shell draws the
  prototype's `.ph` on each page that has no header of its own: the page's
  title (`600 22px/1.2`, its one h1, which used to be visually hidden) and
  a 13px muted line with the scope, `org / workspace / env`, kept in step
  with the top bar (Local Dev and Graph name the workspace they show). Pages
  keep their content below it. `denShell.pageHeader()` gives a page the
  header's `act` (the primary action, at the end) and `tabs` (`.ptabs`,
  below it), and `setScope` / `setSub` for the line. Local Dev's workspace
  tabs are page tabs now: real tabs (`role="tab"`, `aria-selected`) at the
  prototype's sizes (8px 12px, 14px, a 2px accent rule under the selected
  one).
- **The stacks' routes on the Edge page and in `edge routes`**
  (0.3.0-dev.32, from a consumer). The routers Den writes into
  `edge/dynamic/stack-*.yml` when a stack comes up are neither Den's host
  routes nor `edge include` files, so nothing listed them. They are listed
  last, source "stack" with the file; `/api/edge` adds `stacks` and
  `stackErrors` (a file that doesn't parse is named, never fatal).

- **The runs dock** (0.3.0-dev.30, R16). One output dock for every page, at
  the foot of the content column, ported from the shell prototype: a bar
  with "Runs", the run tabs (12px mono, a dot that pulses while running,
  red when the run failed) and Show/Hide runs; open, a 170px output. The
  Runs chip (R7) shows and hides it and counts the running tabs; an empty
  dock links to the page that ran the last run. The bar carries Copy and
  Clear for the selected run, a tab closes with its × (or Delete), ←/→ move
  between tabs, and the dock's top edge drags to resize it. Pages and
  plugins use one path, `denShell.runs` (`start`, `append`, `finish`, `set`,
  `select`, `clear`, `remove`, `show`/`hide`/`toggle`, `list`, `onChange`);
  a run started there gets "✓ done in {s}s" when it finishes. Since R16a
  (below) the dock starts collapsed and open/closed is a user pref.
- **The Edge page** (0.3.0-dev.30, PL-SPEC §10). A built-in page in the
  rail's Ship group, shown once `/api/edge` reports the edge configured
  (`/api/edge?probe=1`, which asks no Docker). Read-only: the container and
  its ports, the TLS strategy (`edge.tls`: none, mkcert or files) with
  where it came from (set, mapped from the legacy keys, or implicit), CA
  trust and the CA's directory, the cert and its names, the domains, and
  every route: Den's own, then the routers in the included dynamic files
  (`edge include`), each marked by its source file.
- **Room for Local Dev's graph** (0.3.0-dev.30, R23, Ward QA 2026-11-05).
  The workspace list, the output and two toolbar rows left the graph at 40%
  Fit. The workspace list now collapses to a 40px strip (« in its header;
  » brings it back), remembered per user (`graph.workspaces`: `open` or
  `collapsed`, on the Settings page under Graph). A Maximize button in the
  graph's zoom group, or `F` with focus outside a field, hides the list,
  the workspace header, the action row and the tabs; Esc restores. Fit
  measures the whole area, so its zoom rises once maximized.
- **Included routers in `edge routes` and `/api/edge`** (0.3.0-dev.30,
  PL-SPEC §10, from a consumer review). Routers defined in the distribution's
  included dynamic files are served by Traefik but were never listed. Den
  now reads their `http.routers` (read-only) and lists them after its own
  routes with their source file; `/api/edge` adds `included`,
  `includedErrors` (a file that doesn't parse is named, never fatal) and
  `tls.from` / `tls.ca`. The rendered edge config is unchanged.

- **`<cli> relocate <repo> <path>`** (0.3.0-dev.26, from a consumer). A
  checkout moved on disk: every workspace's dev-managed entries for the repo
  (bare and `<repo>/<svc>`) now point at the new path, keeping each entry's
  other settings. Managed entries (Den's own clones) are left alone, and focus
  and the active set never change. It refuses a missing path, one whose
  manifest name or GitHub remote names a different repo, and a repo no
  workspace has. Since 0.3.0-dev.27 (from a consumer's dev.26 run) it also
  refuses a folder where nothing names the repo (an empty or unrelated
  folder): the manifest name, or the GitHub remote against the catalog's
  `gh` (or the repo name when the catalog has none), must match.
  `--force` accepts such a folder. The refusal's `--force` hint keeps
  `--dry-run` and `-w` when given (0.3.0-dev.28). `--dry-run` shows the changes without writing; `-w` limits it
  to one workspace.
- **`<cli> register <path> -w <workspace>`** (0.3.0-dev.26). `-w` writes that
  workspace, active or not, and leaves focus alone. It used to fail with
  "-w/--workspace is not valid with register". The no-TTY usage line names `-w` too
  (0.3.0-dev.27).

- **The "What's new" pop-up shows the newest release only** (0.3.0-dev.16).
  A "Show all versions (N earlier)" button in its footer lists every
  earlier version in the same pop-up, and "Show latest only" collapses it
  again. It always opens collapsed, at the top.
- **Themes (`den.theme/v1`).** The contract is `schemas/den.theme.v1.json`:
  color tokens for dark and light, type, shape, a mark and self-hosted fonts.
  `<cli> theme add <repo>[/<subpath>]@<tag|commit>` validates a theme and
  vendors it into the distribution (`plugins/<id>/`, `plugins.lock.json`, shared with future plugin kinds). `theme add` never replaces a plugin dir it did not vendor (a local, unlocked plugin) or another kind's lock entry; `theme list` fails on a leftover 0.3.0-dev.0 `themes.lock.json`, naming it; `theme add` refuses a `file://` source (0.3.0-dev.7, below). A theme's and a font's `license` follow one rule: an SPDX expression, never UNLICENSED/NONE. `theme list` reports a theme that fails this Den's rules as "no longer valid" with the reasons, apart from "changed since it was added"; validate explains the license and CSS-value rules instead of printing "must NOT be valid". Local themes (the distribution's own, in `plugins/<id>/` with no lock entry) are listed as `local` and validated; `theme validate` with no argument checks every installed theme; `theme new <id>` starts a local theme from the built-in one;
  `theme list` checks themes against the lock; `theme validate` and `theme
  remove`. Contrast is checked per pair in both modes. A branch ref needs
  `--track`. Den bundles its own theme, `den` 2.0.0. The public set and the
  authoring guide: https://github.com/Monster-Orange/den-themes. See "Themes"
  in `docs/distributions.md`.
- **The web UI is themed (0.3.0-dev.5).** Every page draws its colors from
  the active theme, in dark or light: the engineer's choice (user.yml
  `appearance: { theme, mode }`, from the header's new Mode and Theme menus),
  else the org config's `brand.theme`, else `den`; an unknown or invalid id falls
  back with one server-log warning. The server serves `/theme.css`,
  `/theme/<id>/<file>` (only the files the manifest names) and `/api/themes`.
  Switching writes user.yml only (no edge, services or restart). No page,
  stylesheet or UI script hard-codes a color any more (a test holds that).
  The header's version pill shows the running build, prerelease suffix
  included (`v0.3.0-dev.5`, not the changelog's `v0.3.0`).
- **Plugins (`den.plugin/v1`, PL-1a and PL-2a, 0.3.0-dev.7).** The contract
  is `schemas/den.plugin.v1.json`: `id`, `name`, `version`, `license` (the
  theme schema's SPDX rule, by `$ref`), `den` (a version range, required),
  `maintainer`, `readme`, `provides` (one entry per extension point: `theme`
  with its `manifest`, `page` with its `entry` and `nav`, and the other kinds
  by name) and `capabilities` (a closed vocabulary: `ui.nav`, `api.read`,
  `api.actions:`, `secrets:`, `net:`, `exec:`, `send:`). A directory holding
  only a `den-theme.json` is an implicit theme plugin, so every theme keeps
  working. Every `plugins/<id>/` is a plugin: **local** when it has no lock
  entry (the distribution's own, any kind; being present is its approval),
  **added** when `plugin add` vendored it. A `plugins/<id>/` with neither
  manifest is an error in `plugin list` and `plugin validate`, never
  skipped, as are the id `den` and a directory name that is not an id.
  - `<cli> plugin list`: every plugin with its version, kinds and `local`
    or its source and ref; added ones are checked against the lock's hash
    (as `theme list` does).
  - `<cli> plugin validate [dir]`: every local and added plugin, or one dir
    (a plugin, a distribution, or a repo of `themes/<id>/` and
    `plugins/<id>/`). Admission rules: a `maintainer` (1); a browser- or
    server-tier plugin's README names its tier and says what it must never
    do (2; themes are exempt); an SPDX license and licensed fonts (3). A
    local plugin that declares `api.actions`, `secrets`, `exec`, `net` or
    `send` and has files git has not committed gets a warning (never an
    error): committing it is its review.
  - `<cli> plugin add <repo>[/<subpath>]@<tag|commit> [--track] [--yes]`,
    `plugin update <id> @<ref>` and `plugin remove <id>`. The lock entry's
    `kinds` and `approved_capabilities` come from the manifest; a plugin that
    asks for capabilities needs `--yes`, and `update` asks again only when the
    set grows. `remove` and `update` are for added plugins: a local one is
    edited or deleted in git. A den-plugin.json plugin is vendored whole
    (every file but dot-files); a theme still vendors only its named files,
    so existing lock hashes still match.
  - `add` and `update` refuse a `file://` source: "for your own plugin, put
    it in plugins/<id>/ as a local plugin; to try a published one before
    tagging, push a branch and use --track". This replaces 0.3.0-dev.2's
    warning.
  - `plugins.allow` in `den.yml` lists the `<host>/<owner>` pairs (or bare
    hosts) `add` may fetch from. Absent: any host. A malformed value is an
    error.
  - `theme add | list | validate | remove` are `plugin` filtered to kind
    theme, with the same output and exit codes; `theme new` is unchanged.
    The web UI also finds a theme a `den-plugin.json` provides.
  See "Plugins" in `docs/distributions.md`.
- **PL-SPEC draft-4 rulings (0.3.0-dev.8).**
  - Rule 1 covers themes: a bare `den-theme.json`'s `author` is its
    maintainer, and a theme plugin without one fails `plugin validate`.
    `theme new` sets the author to the brand's name.
  - The `den` range is checked (semver, prereleases included).
    `plugin validate` and `theme validate` fail a plugin whose range
    excludes the running Den, naming the range and the version. At load,
    the web UI skips such a theme, whether the range is in its
    `den-theme.json` or in the `den-plugin.json` that provides it, with one
    server-log notice, and draws with the next choice (yours, then
    `brand.theme`, then `den`). It never crashes. Den now depends on
    `semver` (pinned).
  - `plugin list` and `theme list` warn, never fail, about a lock entry
    with a `file://` source (from 0.3.0-dev.2), and say how to fix it.
- **`plugin validate <id>` and `theme validate <id>` mean `plugins/<id>/`**
  (0.3.0-dev.8). An id that names a dir in `plugins/` or a lock entry is
  never read as a cwd-relative path. A bare name that isn't an id (such as
  `x`) means `plugins/x/` when no such path exists. Anything else is a path,
  as before. `theme validate den` checks the built-in theme. `theme
  validate <id>` of a plugin that isn't a theme gives one ✗.
- **The theme reaches the type, the mark and links.** Every page draws text
  in `var(--sans)` / `var(--mono)` / `var(--display)` (no page names a font
  any more; a test holds that, like the color rule), so a theme's fonts
  apply; `/theme.css` ends a theme's stack with Den's when it has no generic
  family. The header shows the active theme's mark (SVG, `svg_dark` in dark
  mode, or text in its `shape`) and redraws it on a live switch; favicon.ico
  stays the favicon. Links in body content are underlined (subtly, in a tint
  of their own color), so a red accent never makes a link read as an error.
- **Back to the org default.** The Theme menu starts with "Org default
  (<name>)", which stores `appearance.theme: null`, so you keep following
  `brand.theme`. Picking a theme by name stores its id, even the theme that
  is the org default today (0.3.0-dev.11; dev.8 stored null for it): that
  is a pin, selected as itself and labelled "<name> (pinned)".
  `/api/themes` gives `org_default`. The popover's controls are named
  (Mode, Theme; the button is "Appearance" with `aria-expanded` and
  `aria-controls`); Escape closes it and returns focus to the button.

- **What fails `validate` never loads (0.3.0-dev.9).** The theme runtime's
  verdict is now `plugin validate`'s for the whole plugin. That covers a bare
  `den-theme.json`'s `author`, a `den-plugin.json`'s `maintainer`, README,
  capabilities and `den` range, and the theme contract. A theme that fails
  is left out of the Theme menu (even when it is your stored choice: you then
  follow the org default) and is skipped at load with one server-log notice.
  The fallback is the same as for the range: yours, then `brand.theme`, then
  `den`. `/api/themes` still lists it, with `ok: false` and the problem.
- **A prerelease Den explains a range without `-0` (0.3.0-dev.9).** When
  the running Den is a prerelease and only that keeps the range from
  matching, the refusal adds "prerelease builds need a -0 range, e.g.
  >=0.3.0-0", built from the range's own lower bound.
- **The left rail: grouped, pinnable, collapsible** (0.3.0-dev.17, R11,
  R11a, R12, R13, R14). Pages sit under Develop (Local Dev, Services, Logs),
  Verify (Tests) and Ship (Environments, Releases), with Settings at the
  foot. Groups and items come from one registry in `shell.js`;
  a distribution adds its own with `denShell.registerGroup({id, label,
  order, tag})` and `denShell.registerNav({group, id, label, href, icon,
  order, badge})`, and its labels with `denShell.addMessages(lang, {...})`.
  - **Pinned**: ☆ on a Services card or in the graph's details pins a repo
    or service to the top of the rail with its health dot ("Pinned shop");
    × or Delete on the pinned row unpins it.
  - **Badges**: Services shows how many services are down, live from the
    health row; Logs how many log streams are open.
  - **Collapse** (« at the foot) narrows the rail to its icons, 216 to 56px;
    the headings and labels stay for screen readers. Under 720px the rail is
    a drawer behind ☰.
  - Pins and collapse are stored in user.yml `shell` (`GET`/`POST
    /api/settings` `shell: {pins, collapsed}`); setting them changes nothing
    else (the theme-switch isolation test covers it).
- **The shell matches the prototype's sizes** (0.3.0-dev.17, R1, R2, R3,
  R9, R10): one 48px top bar with the brand, the workspace pill and Env as
  key + value buttons, the health row as a chip, "What's new" and the ◐ ▾
  menu (now with "All settings"); the rail's type, spacing and current-page
  bar. `scripts/shell-fidelity.mjs` measures the real pages against the
  prototype at 1440 and 1024 (1px, 0.5px for type) and lists any allowed
  difference with its reason.

- **The scope breadcrumb is three menus** (0.3.0-dev.18, R4): `/ ORG
  <org> ▾ / WORKSPACE <ws> ▾ / ENV <env> ▾`, each the prototype's `.ib`
  button with a `.pop` menu (✓ on the current entry). The menus are ARIA
  menus: ↓ or Enter opens one, ↑/↓, Home and End move, Enter picks,
  Escape (or Tab) closes it and gives focus back to its button, and a
  click outside closes it. They replace the workspace pill and its menu,
  the env select, the interim View select and Services' own workspace
  select. Below 860px the keys, separators and the org hide; below 720px
  the scope does (the narrow layout, R11b, comes later).
  - **Org:** one org is a static label with no ▾, as before (ORG-SPEC
    C4). `denShell.setOrgs([{ id, title, workspaces? }], current,
    onSelect?)` turns two or more into an Org ▾ menu; a pick calls
    `onSelect(id)` and fires `den:org` on window. Nothing feeds it a list
    yet: ORG-1b plugs `/api/orgs` in.
  - **Workspace:** the view scope. "All active (N)" (with two or more
    active) and each active workspace, the focused one tagged `focus`.
    Picking one stores the view (user.yml `view`, `POST /api/scope`) and
    reloads the page; it never moves the focus. A separate "Set <ws> as
    focus" item (when the workspace in view isn't the focus) does Local
    Dev's focus action, and "Manage workspaces…" opens Local Dev.
  - **Env:** the same envs, value and browser storage as the select it
    replaces; `#env-sel` stays (hidden) as the value pages read and the
    `change` event they listen for.
- **A view scope: all active workspaces, or one** (0.3.0-dev.18). The
  health row covered every active workspace while Services, Tests, Logs
  and `status` showed only the focused one, so the row above a page listed
  repos the page didn't. One source now says which repos are in view
  (`src/shared/environment-manager/scope.ts`), and the health row,
  `/api/services` (every page's list) and `<cli> status` all read it.
  - "All active" is the default: it is what the health row already showed,
    and with one active workspace it is the same view. A scope that is no
    longer active falls back to all, never to an empty page.
  - **The view is not the focus.** The focus stays the default target for
    commands; the view only filters what pages show. Switching it writes
    user.yml `view` and nothing else: no edge route, container, daemon or
    workspaces.yml change, and the server doesn't restart (the
    theme-switch isolation test covers it). `GET`/`POST /api/scope`.
  - **A shared service is listed once, with its owners**: a repo that two
    workspaces in view define shows one card (`shop · ws-a, ws-b`) and one
    health dot, its deps and auto-start from the first (focus first).
    `/api/services` rows carry `inWorkspaces`, `/api/health` rows carry
    `workspaces`.
  - **`<cli> status`** shows the same view and says so ("Scope: all active
    (a, b, c) · focus: a"). Use `--scope <workspace>` for one (`--all`
    already means `--verbose` there); `-w <workspace>` still checks that
    one workspace.
  - Local Dev edits one workspace at a time: it opens on the view's
    workspace when that is one, else the focus.
- **A ready path for distribution scripts** (0.3.0-dev.18). A script that
  loads before shell.js pushes functions onto `window.denShellQueue` (an
  array); each runs with `denShell` once the shell exists, and a later push
  runs at once. `den-shell:ready` fires on window when the shell is up.
- **`den:pins`** (0.3.0-dev.18): any pin change fires it on window
  (`detail.pins`), and every pin toggle on the page repaints from it.
- **`org.title_source`** in `/api/<cli>/config` (0.3.0-dev.18; added beside
  the existing fields, ORG-SPEC C3): `org.title`, `orgs`, or `id`.
- **A Settings page** (0.3.0-dev.19, R21): `/settings`, in the shell,
  with the prototype's page header, sections, rows, segmented buttons,
  swatches and navigation list, applied to every setting Den has.
  - **Categories** on the left (a nav; the current one `aria-current`),
    their rows on the right: Appearance, Editor & terminal, Navigation,
    Graph, Workspace, Command line, Distribution, then any a distribution
    or plugin registers (tagged with its `from`).
  - **Search** (`/` focuses it) filters rows by label, description and
    keywords; a match stays under its category's heading, empty
    categories hide, "No settings match" shows when nothing does, and the
    count is announced. The URL keeps `#<category>` and `?q=`, so a
    setting can be linked to; reload and back/forward work.
  - **Every row shows its scope**: User (config/local/user.yml),
    Workspace (that workspace in config/local/workspaces.yml) or
    Distribution (read-only). The Workspace rows follow the Workspace you
    view; with All active, the section asks which workspace.
  - **Writes go only to per-user, gitignored state**, as before:
    `POST /api/settings` (user.yml) and `POST /api/workspaces/settings`
    (workspaces.yml), with the same keys. Nothing writes except an
    explicit change: a control writes on its change (the per-workspace
    editor on Save, as before) and says "✓ Saved". Loading, searching,
    moving between categories and changing the hash or query write
    nothing. The page never writes the distribution's config.
  - **Distribution rows are read-only**: the product name, GitHub org, org
    labels, web port, environments, edge domain and the org default theme,
    each with "Set by the distribution in config/<file>.yml". Your own
    override of the same thing (your theme) is a separate User row.
    `GET /api/settings` gains `distribution` (read from the org config
    only), `user_web_port`, `local_dev` and `cli_tabs` (read-only).
  - **Today's settings moved in, unchanged in storage**: Default IDE,
    Per-language IDE and Default terminal (Local Dev's ⚙ panel); mode and
    theme (◐ ▾ stays as a shortcut, and both drive the same prefs and
    repaint each other); the graph prefs; the per-workspace editor (Local
    Dev's workspace Settings tab). `log_window_lines`, `local_dev`,
    `cli_tabs` and your `web.port` show read-only with the command that
    sets them.
  - **Navigation** (new): hide or show each rail page and move it within
    its group; reorder and unpin pins; collapse the rail. Stored in
    user.yml `shell` as `hidden` and `order` (page ids), beside `pins` and
    `collapsed`. A view preference only: no edge route, container, daemon,
    pid or restart changes (the theme-switch isolation test covers it).
  - **The old entry points land on the matching category**: Local Dev's
    ⚙ (`#editor`), its workspace Settings tab (`#workspace`, that
    workspace), `/local-dev?settings=1` (redirected to `#editor`), the
    rail's Settings item and "All settings" in ◐ ▾ (`#appearance`). The
    old panel is gone. Arriving at a category (a link, the hash,
    back/forward) marks it current and puts focus on its heading.
- **The SETTINGS registry** (0.3.0-dev.19, R21), beside NAV and GROUPS on
  `window.denShell` (and through `window.denShellQueue`):
  `registerSettingsCategory({ id, label, order, description?, from? })`
  and `registerSetting({ id, category, label, description, keywords,
  scope: user|workspace|distribution, control, read(ctx), write?(value,
  ctx), keys? })`; `settings()`, `settingsCategories()`; `den:settings`
  fires on any change. A distribution row with a `write` is refused.
  Controls: `seg`, `radio`, `select`, `number`, `toggle`, `text`,
  `readonly` and `custom` (`render(el, ctx, { value, save })`). Den's own
  rows are in `public/settings-registry.js`; a test fails if a key
  `POST /api/settings` accepts has no row.
- **`denShell.setNavPrefs({ hidden?, order? })`, `setPins(ids)`,
  `setCollapsed(bool)` and `orderedNav()`** (0.3.0-dev.19): the rail's
  Navigation prefs, saved to `/api/settings` `shell`.
- **The top bar's search, status, runs and lock** (0.3.0-dev.20, R5, R6,
  R7, R8, R10, R15, R17, R18). It ships together with the Settings page
  (dev.19, never released on its own): the palette finds every setting,
  and the user menu's "All settings" opens it. The bar now reads ☰, brand, scope, search,
  then the Status, Runs and lock chips, "What's new" and the ◐ ▾ menu, at
  the prototype's sizes (`scripts/shell-fidelity.mjs` measures it). The
  search field gives way first, so the scope's parts never run into each
  other; below 960px the scope's keys hide (860px in the prototype, whose
  chips are narrower), below 860px the chips keep only their dots and
  icons, and below 720px the scope hides and the search field is an icon.
  - **Search and the ⌘K palette.** "Search pages, services, actions…"
    (⌘K or Ctrl+K anywhere, or a click) opens a palette: pages, apps,
    services with their health dot, Restart and Logs for each service,
    Appearance (System, Dark, Light) and every installed theme. It ranks a
    label's prefix, then a word in it, then anywhere, then keywords and
    the kind, then the letters in order; every word must match. ↑/↓ move,
    Enter runs, Escape closes and gives focus back. It is a modal dialog
    with a combobox and a listbox (`aria-activedescendant`).
  - **`denShell.registerCommand({id, label, keywords, kind, run})`**
    (also from `window.denShellQueue`) adds a palette row; `kind` is
    `page`, `app`, `service`, `action` or `setting`. Every row of the
    SETTINGS registry (Den's, a distribution's or a plugin's) is a
    `setting` row on every page: "terminal" finds Default terminal, and
    Enter opens `/settings?q=<label>#<category>`.
    `unregisterCommand(id)` and `commands()` too. `denShell.openMenu(btn,
    items)` opens a `.pop` menu any script can use.
  - **The status chip** replaces the health dot row and its "+N" chip:
    "All N healthy", or "ok/N healthy · k down" with a bad border, from the
    same rollup as the rail's Services badge. It shows "Checking…" until
    the first cycle is in and paints once: no partial red on a cold load.
    A pending check is pending, never down.
  - **The status drawer** (the chip opens it): a right-hand modal panel,
    focus on ✕, Escape back to the chip. "Needs attention" has one card
    per down service, with what was checked, the error and when, and
    Start, Logs and Pin; "Everything" lists each application ok/N, each
    service with its time in ms. What the row's tooltips said is in each
    row's title.
  - **The Runs chip** counts the runs this page started (service and
    workspace commands, syncs, test runs, deploys; not log tails), with a
    pulse while one runs. Until the output dock (dev.21) it shows the
    page's own output pane (marked `data-den-output`), else links to the
    page of the last run.
  - **The lock chip** (🔒 Locked / 🔓 Unlocked) holds the admin-password
    form that was Local Dev's sudo banner, with Save to 1Password, in a
    popover: "Den asks once per session. Agents can't unlock." It is the
    one unlock on every page; the banner is gone. Local Dev still asks
    1Password for a stored password on load; other pages ask only when
    the popover opens. Start and Restart from the drawer or the palette
    follow the same lock rule, then run on Local Dev (which runs them on
    arrival when you are on another page).
  - **The user menu** (◐ ▾) is the prototype's `.pop`: Appearance, Theme
    and "All settings" (`/settings#appearance`), and a hidden slot for
    Language. Its ◐ ▾ glyphs are hidden from screen readers; its name is
    "Appearance". Opening any of these overlays writes
    nothing; switching appearance or theme from the menu or the palette
    writes user.yml `appearance` only (the theme-switch isolation test
    covers it).
  - `header.js` exports `requireUnlock`, `isUnlocked`, `onLockChange`,
    `setServiceRunner` and `takePendingAction` for pages.
  - **One h1 per page**: the brand title in the bar is a span now, not an
    h1, so a page's own heading is its one. A page with none (Services,
    Logs, …) gets a visually hidden h1 named from its title.
- **Raster theme marks** (0.3.0-dev.22): a mark can be a PNG or a WebP
  (`png` / `png_dark`, `webp` / `webp_dark`), for a mark that exists only
  as a raster. One image kind per mark (svg, png or webp): two fail
  validate, naming both. `theme validate` and `theme add` check each file's
  first bytes against its extension, a 64 KB cap and at least 44×44 px
  (twice the bar's 22px mark), reading the PNG or WebP header itself.
  `/theme/<id>/<file>` serves them as `image/png` and `image/webp`, still
  only the files the manifest names. The top bar draws one as an image at
  22px, clipped to the mark's `shape`, the dark file in dark mode. SVG and
  text marks are unchanged.
- **The browser tab shows the theme's icon** (0.3.0-dev.22): the theme's
  new optional `favicon` (`.png`, `.svg` or `.ico`, magic-byte checked, at
  most 64 KB), else its mark's file (the dark variant in dark mode), else
  Den's own icon. The shell sets it on every page (no page links
  `/favicon.ico` any more) and changes it with the theme and the mode,
  System following the OS included. Its URL,
  `/theme-favicon/<id>?mode=<mode>&v=<version>-<hash>`, changes with each,
  so a switch is never answered from cache. The built-in `den` theme names
  Den's icon as its `favicon`; `theme new` leaves it out, so a new theme's
  tab shows its own mark.
- **Secrets backends are registered strategies, and `none` is one**
  (0.3.0-dev.23). Each built-in (`none`, `env`, `doppler`, `1password`)
  registers through one registry (`src/shared/strategies/registry.ts`, kind
  `secrets`) as `{ id, kind, detect(), capabilities }`: a factory, a label,
  its CLI, which ref parts it needs, and optional `setup` and env
  injection. `detect()` is a PATH check that never prompts or prints; a
  backend whose CLI is missing reports "not available: The Doppler CLI
  (doppler) is not on PATH" instead of failing a spawn. `secrets.provider:
  none` resolves nothing and never runs a CLI. `den create` now scaffolds
  `secrets: { provider: none }`, with the choices in a comment, so a new
  distribution depends on no store. See "Secrets" in
  `docs/distributions.md`.
- **The edge's TLS is a registered strategy: `edge.tls`** (0.3.0-dev.25,
  TLS-1a). `none`, `mkcert` and `files` register through the strategy
  registry as kind `tls`, as the secrets backends do. `tls: none` serves
  http only (no https entrypoint, no cert work, mkcert never run);
  `{ strategy: mkcert }` issues the edge's wildcard cert from a local CA,
  its own or `ca:` (an existing CA, never minted or uninstalled);
  `{ strategy: files, include, mounts }` serves the certs your included
  config holds (`ca:` optional, for health checks). An unknown strategy,
  or a key a strategy does not take, is a validation error naming the
  built-ins. mkcert's `detect()` is a PATH check: with it missing,
  `validate`, `doctor`, `edge up` and `edge trust` say "mkcert is not
  installed" instead of a spawn error. `edge trust` / `untrust` exist under
  mkcert, and `edge trust` also under `files` with a `ca` (it installs that
  existing CA, as `caroot` did); elsewhere they exit 1 ("edge trust needs
  edge.tls.strategy: mkcert (or files with a ca)").
  `den create` scaffolds `edge.tls: none`, with the mkcert and files forms
  in a comment. `/api/edge` adds `tls: { strategy, implicit }`. See "The
  edge and TLS" in `docs/distributions.md`.
- **`<cli> doctor`** (0.3.0-dev.25): each strategy kind (secrets, tls),
  the strategy selected, whether it was implicit, and its `detect()` with
  the reason. Read-only: a PATH check, never a backend CLI, a prompt or a
  secret value. Exit 1 when a strategy that will be used cannot work.

### Changed

- **`down` works under an invalid config** (0.3.0-dev.40): it is
  config-free, so stopping is never stranded. With a config that fails
  validation it says so ("Stopping anyway, without the config's org
  data") and stops from the daemon records and compose projects; `down -a`
  too. Every other command still stops first.
- **Only up and restart detach by default** (0.3.0-dev.40, DOC-1). Every
  string command but down and setup ran detached, so `preflight` run from
  the Services page never finished. A command other than up and restart
  now runs to completion unless it says `detachable: true`.
- **English plurals** (0.3.0-dev.40): en has the `.one` forms (`org.n.one`
  "{n} workspace", and the status, badge, drawer and changelog counts), so
  the org menu no longer says "1 workspaces". The catalog test fails when a
  count another catalog makes singular has no en `.one`.
- **The graph's top-level groups wrap to the stage** (0.3.0-dev.34, a
  consumer's dogfood finding: 31 services in 10 org groups). Top-down,
  every org (or application) group sat in one row, so the whole graph
  fitted only at 15–24%, where cards are hard to read. Each top-level
  group is now laid out on its own by the same layered layout (a group's
  inside is unchanged), and the groups wrap into rows (top-down) or
  columns (left-right), choosing the wrap that fits the stage at the
  highest zoom; the edges between groups are routed through the gaps
  between rows. A 31-card, 10-org graph fits at 45% at 1440×900 (was
  22%) and 33% at 1024×768 (was 14%).
- **The automatic fit shows the whole graph** (0.3.0-dev.34). A graph
  that needed less than 25% used to open on its top at 60%; the first
  paint now fits it as Fit does (down to 10%).

- **The Graph page follows the top bar's workspace scope** (0.3.0-dev.33,
  a consumer's dogfood finding). With the top bar's Workspace on "All
  active", `/graph` used to show (and name) the focused workspace only. It
  now shows every active workspace in one graph, as the Services page
  lists them: one card per service, a service several workspaces define
  listed once with its owners (`demo-api · main, notes`). One workspace
  picked shows that one, and `?ws=` still wins. The page header's line
  names what is shown (`acme / All active / local`). A card's actions run
  in the workspace that owns its repo (the first in view, focus first).
  Local Dev keeps one workspace, the list's selection: its actions, its
  Applications and Config tabs and its Graph tab are per workspace.
- **Stack routes on the Edge page and in `edge routes`: scheme and
  upstream** (0.3.0-dev.33, a consumer's dogfood finding). A stack
  router's URL is shown with its scheme like Den's own rows: `https://`
  when the router has TLS or is on the `websecure` entrypoint, else
  `http://`. UPSTREAM shows the service's `loadBalancer` server URL when
  the router's file defines it, else the Traefik service's name. The
  routers in `/api/edge` (`included`, `stacks`) carry `secure` and
  `upstream`; included routers get the same.
- **Page tabs are WAI-ARIA tabs** (0.3.0-dev.33, a consumer's dogfood
  finding: ArrowRight, Home and End left focus on Graph). Local Dev's
  workspace tabs and any tabs `denShell.pageHeader().tabs(spec)` makes
  share one helper, `denShell.wireTabs(tablist, opts)`: one tab stop (the
  selected tab is `tabindex=0`, the rest `-1`), ←/→ move and wrap, Home and
  End go to the ends, and a tab is selected as focus moves to it
  (automatic activation). Each tab's `aria-controls` names its
  `role="tabpanel"`, whose `aria-labelledby` names the tab, and the other
  panels are hidden. Local Dev's "Settings ↗" link now sits beside the
  tablist rather than in it. `pageHeader().tabs` is a function now: the
  shell no longer adds a hidden, unlabelled, empty `.ptabs` tablist to
  every page, only the one a page asks for.

- **POST /api/settings: null clears a pref** (0.3.0-dev.32, from a
  consumer). A key set to `null` (`{"graph":{"workspaces":null}}`, or in
  `shell` or `appearance`) is removed from config/local/user.yml instead of
  failing with 400, and a block left empty goes too; a whole block set to
  `null` (`{"graph":null}`) removes it. `graph:` now keeps only the keys
  someone set (it used to write every default), so setting a pref and
  clearing it again leaves user.yml byte-identical.
- **Edge page: the cert-names card under tls `files`** (0.3.0-dev.32, from a
  consumer) reads "Names the included certs should cover": Den issues
  nothing there. mkcert keeps "Certificate names (planned)".

- **The pages' output panes are gone; their runs are tabs in the runs
  dock** (0.3.0-dev.30, R16). Local Dev's output panel (one tab per
  system, log tails, the dismissed tabs per workspace), Services' output
  pane, Tests' output pane and its service command strip (Stop / Detach is
  now a button in the dock's bar while the command runs), and Releases'
  deploy log (each deploy session is a tab: selecting one attaches its
  log, its × closes the session; the session chips are gone) all write to
  the dock. The output lines are the same text with the same line classes;
  k6's progress lines still update in place, Local Dev still keeps its
  last 1000 lines per tab. Auto-scroll now pauses on every page when you
  scroll up (Local Dev's rule).
- **The runs dock starts collapsed, and stays as you leave it** (0.3.0-dev.30,
  R16a, Ward QA 2026-11-05). A run starting never opens it: its tab
  appears and the Runs chip pulses, and you open it (Show runs, the chip or
  a tab). Only an action whose whole point is output opens it: Logs on a
  service (Services) and a card's output in Local Dev's graph. Open or
  closed and its height are user prefs (`shell.dock`, `shell.dockHeight`
  in `/api/settings`, the Settings page's Navigation row "Open the runs
  dock"), so they hold across pages, reloads and browsers; nothing is kept
  per browser tab any more. Dragging its top edge stops at half the window.
- **Settings: the search and the category list stay put** (0.3.0-dev.30,
  R21a, Ward QA 2026-11-05). The page header with its search box and the
  category list on the left are sticky while the rows scroll; a category
  click scrolls its section to just below the header.

- **Existing edge configs render exactly as before** (0.3.0-dev.25). The
  legacy keys map to `edge.tls` (EXT-1 rule 6): `issue_cert: false` is
  `files`, `caroot` is `mkcert` with `ca`, and an `edge:` block with
  neither is `mkcert` with the edge's own CA. A test renders each shape
  (and its explicit `edge.tls` form) and compares the Traefik dynamic and
  compose files, cert names and paths, route URLs and the mkcert call
  byte for byte with 0.3.0-dev.24's own output. Under `files` with no `ca`,
  `edge trust` now refuses (it minted a CA that signs nothing the edge
  serves); with a `ca` it installs that CA, as before.
- **No built-in secret locations** (0.3.0-dev.23). Den no longer assumes a
  vault, item, field, key or account of its own: the default 1Password
  vault, developer-keys item and sudo field, the default account domain, and
  the flat `<PREFIX>_LOCAL_ADMIN_PWD` key that doppler and env used for the
  saved sudo password are gone. The saved sudo password and the journeys
  agent key come only from `secrets.refs.sudo` and
  `secrets.refs.journeys_agent_key`; without them each says "not configured:
  set secrets.provider and secrets.refs.<name> in config/<cli>.yml" and
  runs no CLI (the interactive unlock still works). A `1password`
  distribution with no refs gets one warning in the web server's startup
  log and in `validate`. The 1Password developer-keys setup writes to
  `secrets.developer_keys: { vault, item }` (else the vault and item of
  `refs.sudo`). See Migrations.
- **`make up` / `make web` check secrets only when `secrets.required` is
  set** (0.3.0-dev.23). Otherwise the gate passes silently, whatever the
  provider, and never asks the backend. `make <cli>-setup-secrets` runs the
  selected strategy's setup; with `none`, or no provider set, it says there
  is nothing to set up and exits 0.
- **`/api/sudo-password/vault-status` is backend-neutral** (0.3.0-dev.23):
  `{ backend, label, configured, backendAvailable, reason?, hasStored }`,
  and the unlock form says "Save to <backend>". `load-from-vault` answers
  `{ ok: false, reason: "not-configured", message }` with no `refs.sudo`.
- **A local-jwt signing key that is not found names its provider**
  (0.3.0-dev.23): "... not found in env or the doppler secrets backend
  (secrets.provider)". Its resolution is unchanged.

### Deprecated

- **The implicit mkcert default (set `edge.tls`)** (0.3.0-dev.25). An
  `edge:` block with no `tls`, `caroot` or `issue_cert` still means mkcert
  with a local CA, and warns once per run (`validate`, `doctor`, `edge up`,
  `stack up`): "edge.tls is not set; defaulting to mkcert with a local CA.
  Set edge.tls explicitly." `edge.caroot` and `edge.issue_cert` still work,
  and `validate` and `doctor` name the `edge.tls` line that says the same.
- **The implicit doppler default (set `secrets.provider`)** (0.3.0-dev.23).
  An unset `secrets.provider` still means `doppler`, but only when something
  actually resolves a secret; the first time it does, Den warns once:
  "secrets.provider is not set; the implicit doppler default is deprecated
  and will be removed in a later minor. Set it explicitly: doppler,
  1password, env or none." A distribution that resolves no secret never
  runs `doppler` and never sees the warning.
- **`opAvailable` in `/api/sudo-password/vault-status`** (0.3.0-dev.23):
  an alias of `backendAvailable`, removed in a later minor. Read
  `backendAvailable` (and `backend`, `reason`).

### Fixed

- **`web up` under an invalid config reports the server ready**
  (0.3.0-dev.42, a consumer's dev.41 finding). It waited for
  `/api/health`, which answers 422 by design then, and exited 1 with
  "web did not become ready" while the server ran. Readiness now asks
  `/api/server-info` (answered under any config; `/api/health` for a
  server too old for it), and the 422 "Config is invalid" page counts as
  the shell serving.
- **No page throws under an invalid config** (0.3.0-dev.41, a consumer's
  dev.40 finding: "envs.map is not a function" on every page).
  `/api/environments` is config-free (it already fell back to `local`),
  the env picker and the Logs toolbar treat an error answer as an empty
  list, and a test loads every page with an invalid config and expects
  no uncaught error.
- **A refused `edge down` says "not stopping it"**, not "not replacing
  it"; `edge` rejects an unknown flag (a mistyped `--take-over` is never
  ignored) (0.3.0-dev.41).
- **A pre-dev.37 record whose port is held by another process** no
  longer warns "nothing running is it" before saying what holds the port
  (0.3.0-dev.41).
- **Safety: an edge another state dir owns is never replaced**
  (0.3.0-dev.40, P1). The edge's container and Compose project are named
  by `edge.org`, so a scratch root with its own `DEN_EDGE_DIR` but the real
  `edge.org` recreated the real edge with its scratch certs and routes
  (`stack up` brings the edge up first). The edge container now carries
  `den.edge.root=<realpath of its state dir>` and `den.edge.org=<org>`, and
  `edge up`, `stack up`/`restart` (their implicit edge up) and `edge down`
  touch an existing `<org>-edge` only when its `den.edge.root` is their own
  state dir. Otherwise they refuse before writing or starting anything,
  exit 1: "edge <org>-edge belongs to <its dir>; not replacing it". An
  unlabelled (pre-dev.40) edge is adopted only from the default state dir,
  never under a `DEN_EDGE_DIR` that overrides it (the refusal names its
  mounts' dir when known). Under such an override a refusal also warns:
  "Give this root a distinct edge.org." `edge up --take-over` is the only
  override, and nothing implies it. The routes (the dynamic files) are
  byte-identical. See "The edge and TLS" in docs/distributions.md.
- **A recreated edge keeps running stacks routed** (0.3.0-dev.40, P1). A
  new or restarted edge container starts on its own network only, so every
  running stack's routes answered 502 until that stack's next `stack up`.
  After `edge up` (and `stack up`/`restart`'s implicit edge up) the edge
  now rejoins the routed networks of each stack that has its routes file
  (`dynamic/stack-<project>.yml`) in this edge's state dir and whose
  Compose project is running, with one line per network ("rejoined
  <network> (<project>)"). Stacks that are down are skipped; a network the
  edge is on already is left alone; a project with no routes file in this
  state dir is never touched. `stack up` connects through the same helper.
- **`validate` reports an org config error** (0.3.0-dev.40, a consumer's
  0.2.8 nit): each problem with its file and key path, exit 1; the
  manifests are still checked.
- **The scoped `manifest_validate` refusal names the whole path**
  (0.3.0-dev.40, a consumer's 0.2.8 nit): it was cut at 80 characters,
  mid-filename. Up to 160 it is whole; a longer one keeps its start and its
  filename and elides the middle with "…".
- **A named `up <repo>/<svc>` whose port is held refuses before spawning**
  (0.3.0-dev.40, a consumer's dev.39 finding): it started the server once,
  which died on EADDRINUSE, before refusing. It now refuses as the
  repo-level up does ("<repo>/<svc> not started"), with or without a
  pre-dev.37 record. And a listener in the repo but in Den's own process
  group is said as that ("in Den's own process group; not adopted"), not
  as "outside <repoPath>".
- **Graph cards** (0.3.0-dev.40, DOC-1): a service card's red "down"
  border goes when it recovers (only repo cards toggled it); before the
  first health round cards say "checking…", as the Workspaces table does,
  not "no health check"; the details panel's Opens link follows the edge's
  TLS (`http://` and the http port for `tls: none`; it always said
  `https://`).
- **Records from before 0.3.0-dev.37 reach adoption from the CLI**
  (0.3.0-dev.39, a consumer's dev.38 finding). dev.38 decided right when
  asked, but the CLI's paths never asked. Every up, down and healthy-skip
  now reads a service's record through one accessor
  (`settledDaemonRecord`) that settles a pre-dev.37 record first: adopted
  (its group recorded) or dropped (said, nothing signalled).
  - `up <repo>` on a healthy service attached to the old record and left
    it without a group, so a later `down` could not stop it. It now adopts
    the running process ("adopted pre-dev.37 process (pid …, port …)"),
    starts nothing, and `down <repo>` stops it.
  - `down <repo>/<svc>` of a service with an up of its own pointed at the
    repo's down ("it is stopped by repox's down") and stopped nothing. Its
    down is its own: the group its up recorded.
  - A healthy service with no record whose port is held by a process in
    its repo is adopted the same way; one held from outside the repo is
    said ("port N is in use by pid … (cwd …), outside …: left alone"),
    never claimed or signalled, and nothing is started on it (a named
    target fails; a dependency warns).
  - An up whose process exits non-zero during startup (a second server
    that died on EADDRINUSE) keeps no record and no process group, so a
    later `down` never signals a dead group while the real listener runs.
  - The CLI prints what was adopted, dropped or found busy; before, those
    lines only flashed in the spinner.
  - `down -a` warns about records no active workspace reaches ("… is in no
    active workspace: down -a left it alone") and leaves them alone, where
    it skipped them silently.
- **`restart` of a service with only an `up` works** (0.3.0-dev.39, a
  consumer's dev.38 finding). `restart repox/web` failed with `command
  "restart" not found` and left the old group running. With no restart or
  down command, a restart stops the recorded group, then runs the up
  detached, as `down` then `up` would.
- **`down <repo>` and `down -a` stop a repo's per-service daemons**
  (0.3.0-dev.38, a consumer's dev.37 finding). A repo with services of
  their own (`up repox` started `repox/web` and `repox/api`, each with
  its own process group) and no down of its own printed "down repox
  (nothing to stop)" and left both running. A repo-level down with no
  down command now stops every service record of the repo through the
  per-record path (its refcount, its down command or its recorded group);
  `down -a` does it for each repo of the workspace. The mirror of
  dev.35's `up` multi-service fix.
- **Records from before 0.3.0-dev.37 are adopted or dropped, never
  trusted blindly** (0.3.0-dev.38, a consumer's dev.37 finding). A record
  with no process group made `up` print "✔ up repox/api" while nothing ran,
  and `down` give up on it. One rule now serves `up` and `down`: the
  listener on the service's known port (its `port`, the port in its
  health URL, or `--port`/`-p` in its up command) whose cwd is inside the
  repo is adopted (its process group is recorded: "adopted pre-dev.37
  process (pid N, port P)"); else a recorded pid whose group shows every
  token of the up command (leading `VAR=value` and an `npx`/`npm exec`
  prefix stripped) is adopted; else the record is stale: warned, dropped,
  nothing signalled. `up` then reports an adopted service already running
  and starts a stale one; `down` stops an adopted one through the
  TERM→KILL group path. A port held by a process outside the repo is
  named and left alone.
- **A restart records only the up** (0.3.0-dev.38). A service with a down
  and an up but no restart ran one detached `sh -c "<down> && <up>"`, so
  its recorded process group held the down too. It is now the down step,
  then a detached up step, and the group is the up's.

- **Graph: a selected card's flowing edges are visible** (0.3.0-dev.37,
  Ward QA of dev.35). The marching dashes were drawn in the same colour on
  a full-strength line, so they barely showed. A lit edge's line is now a
  faint track in its kind's colour and the dashes run wider on top of it;
  under reduced motion the lit edge stays solid and thicker, as before.
- **Test workers inherit no credentials** (0.3.0-dev.37). `tests/setup.ts`
  strips credential-shaped variables (by name, family or token shape) from
  the environment before any suite runs, so a failing assertion on a
  spawn env can no longer print a developer's tokens.
- **`down` stops what a detached `up` started** (0.3.0-dev.37, a
  consumer's dogfood finding). `<cli> down <repo>` for a service with no
  down command and no container printed ✔ and stopped nothing: daemon
  records kept no process. A detached `up` now records its process group
  (`pgid`, and the leader's start time as `pgidStartedAt`) in the daemon
  record, and `down` sends the group SIGTERM, waits up to 3s
  (`DEN_DOWN_GRACE_MS`), then SIGKILL. Before each signal it checks the
  pid still belongs to the recorded process (same start time), so a
  reused pid is never signalled: that service had already exited, and
  `down` says so and leaves the process alone. After a declared down
  succeeds, a recorded group still running is stopped too. When `down`
  cannot stop what it knows is running (a record written before dev.37,
  with no group; a group that survives SIGKILL), it warns, and an explicit
  `down <repo>` exits non-zero (a workspace-wide `down` warns and goes
  on). With nothing recorded, the CLI says "nothing to stop" instead of ✔.
  `down --dry-run` lists a service with a recorded group as one it stops.
- **A compose-stack repo's Start and Restart work on the Workspaces page**
  (0.3.0-dev.37, a consumer's dev.35 finding). The repo row's buttons
  were disabled, "has no up command", for a repo whose up is its compose
  stack's. `/api/services` now gives each local service its effective
  commands (a stack's synthesized up/down/restart included) and
  `upTargets`: what `<cli> up <repo>` starts (`resolveUpTargets`), as the
  table's addresses. The repo row's Start and Restart are enabled when it
  is non-empty and run exactly those addresses.
- **The Workspaces table says "checking…" until the first health round
  lands** (0.3.0-dev.37). Before it, repo and service health cells read
  "unknown (not checked)" or "no health check".
- **Find shows only the sub-rows it matches** (0.3.0-dev.37). A Find that
  matched one service of a repo opened every one of the repo's sub-rows;
  now only the matching ones show under their repo (a match on the repo
  itself still shows them all).

- **`<cli> up <repo>` no longer fails fast on a multi-service dependency**
  (0.3.0-dev.35; backported to 0.2.8). A dependency with no `up` of its
  own but with per-service ups (two services, each with its `up`) was run
  as the repo, `command "up" not found for service "<repo>"`, and the run
  aborted before the repo you asked for. `up <repo>` and `up -a` now make
  one decision (`resolveUpTargets`): a repo with its own `up` starts as
  before; one with none but per-service ups starts its services (all of
  them, or the ones its dependents name in `depends_on`); only one with
  no `up` at all is skipped, said as `-a` says it ("Skipping (no local up
  command): …"), and nothing waits on it. A dependency whose `up` fails
  still fails fast.

- **The graph fits on first paint** (0.3.0-dev.34, a consumer's dogfood
  finding). With "All active", `/graph` opened at 60% with 17 of 31 cards
  outside the stage at 1440×900 (23 at 1024×768) until Fit was clicked:
  the org frames land after the first draw, the graph was drawn again,
  and only the first draw was fitted (a render a newer one overtook could
  also fit the stale layout). The view now fits once the final layout is
  drawn, and again whenever the set of cards changes, unless you zoomed
  or panned since. Local Dev's per-workspace graph likewise.
- **The Workspace picker on `/graph` replaces `?ws=`** (0.3.0-dev.34, a
  consumer's dogfood finding). On `/graph?ws=w2`, "All active" changed the
  pill but the URL kept `?ws=w2`, which wins, so the header and the graph
  stayed on w2, after a reload too. A choice there now drops `?ws=` (All
  active) or sets it (a workspace), replacing the history entry, and the
  pill shows the workspace a fresh `?ws=` names: the pill, URL, the
  header's line and the graph agree.
- **The runs dock is a tablist only while it holds tabs** (0.3.0-dev.34).
  With no runs, `.den-runs-l` was a `role=tablist` holding a "No runs"
  span and no tab; the role and its label come back with the first run.
- **`theme-switch-isolation` is deterministic under load** (0.3.0-dev.34;
  it failed 5/6 then 1/6 on a busy machine). Its file snapshot covered the
  throwaway HOME, where a container runner's CLI that the health check
  calls writes its own update hint on its own schedule; it now covers
  Den's files (the distribution and `DEN_HOME`). The server gets a port
  from the OS on localhost (not a random pick that could land on another
  session's server), and readiness waits for the server whose
  `/api/server-info` names this distribution's root.

- **Stale daemon records are dropped** (0.3.0-dev.33, a consumer's
  dogfood finding). A record whose repo had been relocated (no pid,
  `containers: []`) was kept forever because its address still resolved,
  and the Runs dock showed a permanent tab. The startup sweep and the
  health reaper now drop a record of this root's, or an unstamped one,
  whose `repoPath` is not on disk, or whose `repoPath` is no longer where
  the service resolves and none of its candidate containers (captured,
  or the dev-op's at its old path) is running; the relocated checkout's
  own container, which carries the repo's name, does not count.
  Another root's records are never touched, and a record that resolves
  to its own checkout with nothing to verify is still kept (it may be a
  live non-opctl process). Removals are logged with the sweep's and the
  reaper's lines.
- **Graph group boxes fit their content** (0.3.0-dev.33, a consumer's
  dogfood finding). On `/graph` a repo box with one row of cards drew
  about twice the height it needs: top-down, ELK reads a compound node's
  minimum size in its own layout axes, so the repo box's minimum width
  (386px) became its height. The minimum is passed in that order now; the
  boxes are their padding plus their cards, and keep the header's width.
- **Fit keeps the graph above the legend and the zoom group**
  (0.3.0-dev.33, a consumer's dogfood finding). After Fit, a legend on
  two lines covered the last group's bottom ~10px. Fit's height now leaves
  out the overlays' measured height (and a gap), so no card or group
  border sits under them.

- **CA trust on a fronted edge reads "not needed: fronted"** (0.3.0-dev.32,
  from a consumer). With `edge.publish: false` a proxy in front owns
  browser trust (BOOT-1), so the Edge page's CA trust tile is neutral
  instead of a red "not trusted", and `edge status` says the same.
- **Fit follows the graph's size on maximize and restore** (0.3.0-dev.32,
  R23, from a consumer). Fit stopped at 35%, so a big graph at 1440×900 read
  35% maximized or not, and didn't fit either way. Fit now fits the whole
  graph, by width and height, down to 10% (zooming out goes as far as
  that), and a fitted view refits when the graph is maximized or restored.

- **A seed without a terminal no longer resets a workspace that has
  entries** (SEED-0, 0.3.0-dev.29; also 0.2.7). `<cli> init` and
  `<cli> workspace seed` from a script or `make` replaced every entry of the
  default (or blueprint) workspaces with managed clones, dev-managed
  checkouts included, without asking. Without a TTY they now refuse (exit 1,
  nothing written) and name `--reset`; on a TTY they still ask, default No.
  `init --reset` and `workspace seed --reset` reset as before. A script that
  relied on the silent reset must pass `--reset`.
- **`<cli> init` in the distribution root seeds through a symlinked path**
  (0.3.0-dev.29): it compared paths without resolving links and ran the
  manifest scaffolder instead.

- **`create`'s "Next:" hint names an absolute path** (0.3.0-dev.26) when the
  new directory is not under the cwd, instead of `cd ../../../..`.

- **A fresh distribution runs no gh for a placeholder org** (0.3.0-dev.25,
  from a consumer's dev.24 run): `den create` wrote `github_org:
  your-github-org`, and Local Dev then ran `gh repo list your-github-org`
  on every load. The scaffold now leaves `github_org` commented out, with
  an example. With `github_org` unset or still a placeholder
  (`your-github-org`, `your-org`, `<your-org>`, `example-org`) GitHub is
  "not configured": `/api/github/repos` is empty and runs no gh (no
  fallback to catalog owners or a git remote), and `register`'s GitHub
  list ignores a placeholder.
- **The lock's not-configured note names your config file** (0.3.0-dev.25):
  with no `secrets.refs.sudo`, the admin-password popover says "Saving the
  password is off: set secrets.provider and secrets.refs.sudo in
  config/acme.yml.", the distribution's real file, from the new
  `configFile` field of `/api/sudo-password/vault-status`.
- **`register` with no terminal exits cleanly** (0.3.0-dev.25): with stdin
  closed or piped, the interactive `register` crashed with
  ERR_USE_AFTER_CLOSE. It now exits 2 (a usage error, since 0.2.8's
  check; it exited 1 before): "register needs a terminal (stdin is not a
  TTY)", naming the non-interactive form, `register <path> [--name
  <repo>] [--gh <owner/repo>]`.
- **`bin/den` sets no backend account** (0.3.0-dev.24, from a consumer's
  dev.23 run): the launcher exported `OP_ACCOUNT` with a placeholder
  domain for every command, whatever the secrets backend, so it reached
  the web server even under doppler. It now adds nothing; the 1password
  strategy sets it from `secrets.onepassword.account`, or the caller's own
  is kept.
- **`backendAvailable` is true for a usable backend even with no sudo ref**
  (0.3.0-dev.24): dev.23 reported false whenever `secrets.refs.sudo` was
  unset, so the deprecated `opAvailable` alias changed meaning. With no
  ref it now reflects detect() (a PATH check, nothing spawned) for an
  explicitly chosen backend; `configured: false` says the ref is missing.
  An unset provider and `none` still report false and are never probed.
- **Raster marks are scaled to fit, never cropped** (0.3.0-dev.23).
- **Den adds no 1Password account to anything it starts** (0.3.0-dev.23).
  The web server daemon (`web up`, `web restart`) was always given
  `OP_ACCOUNT`, with a built-in domain when unset, and `den.mk` exported
  one to every recipe. Now only the `1password` strategy gives one, from
  `secrets.onepassword.account` or your own `OP_ACCOUNT`; no other backend
  gives any, and `den.mk` sets none.
- **1Password make targets exist only when 1Password is selected**
  (0.3.0-dev.23). `make <cli>-setup-1password` and `make auth-configure`
  moved to `make/secrets-1password.mk`, which `den.mk` includes only when
  `secrets.provider` (or `<PREFIX>_SECRETS_PROVIDER`) is `1password`; every
  other distribution no longer has them.
- **"Register a managed repo" never lists the engine's owner's repos**
  (0.3.0-dev.23). With no `github_org`, the org fell back to the git remote
  of the engine's own checkout, so a linked or git-installed engine listed
  its owner's repos for an unrelated project. The fallback is now the
  distribution's own checkout (only when it is the top of its own repo),
  else the "set github_org" error. The 1Password setup scripts likewise
  read `developer_keys.env_file` and write `admin-auth-<env>.json` under the
  distribution root, not the engine's.
- **Settings keeps your pick marked while it scrolls** (0.3.0-dev.22, SA's
  dev.21 run): a click or Enter on a category no longer walks
  `aria-current` through every category the smooth scroll passes. Your
  pick holds until the scroll ends (`scrollend`, else once it is still,
  within about a second); then the scroll-spy takes over again.
- **Below 480px the top bar shows only the mark** (0.3.0-dev.22, SA's
  dev.21 run): the product name is visually hidden there and stays the
  brand link's accessible name; from 480px it truncates as in dev.21.
- **0.2.6 is in the 0.3 line** (0.3.0-dev.21): `type: container` health
  checks, the server identity check behind `web restart` and `web down`,
  the MCP server's identity, and `service install --plan`. See 0.2.6 below.
- **Settings marks the category you picked** (0.3.0-dev.21, SA's dev.20
  run): `/settings#distribution`, or a click on the last short section,
  marked the one before it as current, because the page could not scroll
  far enough for the section to reach the top. At the end of the page,
  your pick wins if it is in view.
- **"IDE for this workspace" saves on change** (0.3.0-dev.21), like every
  other row; its Save button is gone.
- **The top bar fits at 400px** (0.3.0-dev.21): a long product name
  truncates and the stale-server pill shows only its ⚠ (named "Stale
  server: restart"), so the page no longer scrolls sideways.
- **Status drawer rows are named by service, state and latency**
  (0.3.0-dev.21), e.g. "shop/db, healthy, 9 ms". What the check ran is
  the row's description and tooltip, not its name.
- **The rail's Settings item opens Settings** (0.3.0-dev.19): in dev.18 it
  went to `/local-dev?settings=1`, which nothing read, so it landed on
  Local Dev. It now goes to `/settings`, and the old URL redirects there.
  Plain `/settings` opens at the top, on the title and the search box; a
  link that names a category (`/settings#editor`) scrolls to it and puts
  focus on its heading.
- **The rail's × keeps focus in the rail** (0.3.0-dev.19, SA's dev.18
  run), as Delete does: the next pinned row, else the previous one, else
  the first item (Enter on "Unpin <id>" dropped focus to the top of the
  document). One function for both.
- **The narrow rail is a modal drawer** (0.3.0-dev.19, SA's dev.18 run).
  Below 720px, ☰ moves focus into the rail (the current page), makes the
  top bar and the page `inert` behind a scrim, and keeps Tab inside;
  Escape or a click on the scrim closes it, sets `aria-expanded` back and
  returns focus to ☰ (Escape did nothing before).
- **Names screen readers read** (0.3.0-dev.19, SA's dev.18 run): a rail
  group is named by its label alone (`aria-labelledby` points at the label,
  not the heading with its tag; Chrome read "XGlobex"); a tagged menu
  row reads "default, focus", not "defaultfocus"; the ✓ on a checked menu
  row is drawn with no alt text (`aria-checked` says it); ◐ ▾'s glyphs are
  hidden from readers. A scope button's `aria-controls` names its menu
  only while the menu is open.
- **A page registered before its group no longer warns** (0.3.0-dev.19,
  a consumer's dev.18 run). Queuing a page before its group is a legitimate
  order; the warning now waits until the queue has drained and a tick has
  passed after `den-shell:ready`, and fires only for a group that is still
  missing (the same for a setting and its category).
- **Opening a run's output no longer hides the lowest graph cards**
  (0.3.0-dev.19, a consumer's dev.18 run). Automatic fits (first draw, layout
  changes, and the re-fit as the output panel opens) now show the whole
  graph whenever it fits at 35% zoom, the Fit button's limit; only a graph
  too big for that starts at its top at 60%. The panel already had its
  own room below the graph: stopping the fit at 60% cut the lowest cards
  off at the graph's bottom edge, where the panel begins, so a click
  landed on the panel.
- **The ORG label is the org's name, not its id** (0.3.0-dev.18). With no
  `org.title` in the org config, the label was the id (`edge.org`). It is
  now `org.title`, then the `orgs:` label of `github_org` (the name the
  Environments page shows), then the id.
- **A pin toggle follows the rail** (0.3.0-dev.18). Unpinning from the rail
  (× or Delete) left the Services card's ☆ and the graph panel's reading
  "Unpin X" (`aria-pressed=true`) until a reload.
- **Delete on a pinned row keeps focus in the rail** (0.3.0-dev.18): on the
  next pinned row, else the previous one, else the first item (it fell to
  the top of the document).
- **A pinned row is named by its id** (0.3.0-dev.18), not "shop-web×":
  the × is its own control, out of the tab order, named "Unpin
  shop-web", its glyph hidden from screen readers; the row has
  `aria-keyshortcuts="Delete"`.
- **One main landmark per page** (0.3.0-dev.18). Every page's content is in
  `<main id="den-content">` (the skip link's target); the four pages that
  had a `<main>` of their own around part of it, and the two that had
  none, now have exactly one.
- **A distribution group is named once** (0.3.0-dev.18): its tag is hidden
  from screen readers and read as the group's description ("from globex"),
  not "Globex globex".
- **Registration mistakes warn** (0.3.0-dev.18): a non-number `order`, or
  a `registerNav` into a group not registered yet, logs a `console.warn`
  naming the field. The page waits for its group instead of being lost.
- **Local Dev's output panel no longer covers graph cards** (0.3.0-dev.18).
  When the panel opened (a run's tab), the graph's viewport shrank but the
  graph kept its fit, so the lower cards sat under the panel and couldn't
  be clicked. A viewport that changes size re-fits the graph unless you
  have panned or zoomed it yourself.

- **An app is never painted down before its checks have answered**
  (0.3.0-dev.17). One cold load in twenty painted an app red for ~100ms:
  only its one down service had answered, and as the only row it read as
  the entry service. A poll that overlapped the first one started from
  nothing and drew what had landed. Until every check of a repo has
  answered (a pending check has), the repo is unknown (neutral, "still
  checking"); a repo the last complete cycle described keeps its earlier
  answers meanwhile. The rail's Services badge and pinned dots read the same
  rollup, so they count only completed downs.
- **Shell accessibility** (0.3.0-dev.17): a "Skip to content" link comes
  first on every page; the rail is one tab stop (the current page) with
  ↑/↓, Home and End moving within it; the Logs link's name is "Logs" or
  "Logs, 2 open", not "Logs0"; the Tests page's title is "<title> · Tests".
- **"What's new" is a modal dialog, and reopens at the top** (0.3.0-dev.17).
  A reopen after scrolling kept the old position: the scroll was reset
  while the overlay was still hidden, where it doesn't stick; it is reset
  once the dialog shows. The box is `role="dialog"` with `aria-modal` and
  its heading as the label; it takes focus (the versions toggle, else Got
  it), keeps Tab inside, and gives focus back on close (to the version pill
  after a first-visit open). A browser test covers Escape, × and Got it,
  collapsed and expanded; CI installs Playwright's chromium for it.
- **One bar on Logs** (0.3.0-dev.17). The cols/rows toggle moved into the
  Logs toolbar from a band of its own.
- **One workspace control on Services** (0.3.0-dev.18). Services' own
  workspace select (beside the top bar's) is gone: the top bar's Workspace
  ▾ says what the page lists; its status moved to the Output bar.
- The appearance control (◐) sits at the header's far right on every page
  and never leaves the screen: the nav shrinks and scrolls and the health
  dots give way first (the Tests page's top bar overflowed at 1440 and 1024).
- Org colors from the config are no longer text: the graph's org frames and
  the panel's breadcrumb label in `--text` with the color as a dot (they read
  at 2.5:1 on a light ground), and the frame's ground is neutral. A test
  bans a config color as `color:`.
- The active workspace row in the Local Dev sidebar is a calm neutral tint
  in both modes (it was a loud accent tint in light mode).
- `plugin list` with broken dirs in `plugins/` (0.3.0-dev.8, reported by
  consumers on dev.7) prints exactly one row for every directory there, every
  time. Before, it crashed with no rows when `plugins.lock.json` couldn't be
  parsed, skipped a symlink, and hid a dir whose lock entry named another
  id. `plugin validate` reports each of these too. Nothing in a plugin dir
  makes either command throw.
- A dir name that isn't an id (such as `plugins/x/`) now gives the real
  rule: "2–40 characters: lowercase letters, digits or dashes, starting with
  a letter". A missing manifest is reported as well (0.3.0-dev.8).
- A dir with no manifest reads "local (plugins/scratch): no den-plugin.json
  or den-theme.json, so it isn't a plugin" in `plugin list`. "Not valid
  under this <cli>: …" is now kept for a recognized plugin that fails
  validation (0.3.0-dev.8).
- `theme list` still shows themes only, and still exits 0 when other plugin
  dirs are broken. It now adds one line, "N plugin dir(s) have errors: run
  `<cli> plugin list`" (0.3.0-dev.8).

- `theme list`'s footer counts every broken plugin dir, whether or not it
  is a row above, and gets the plural right: "1 plugin dir has errors" /
  "4 plugin dirs have errors: run `<cli> plugin list`" (0.3.0-dev.9; it
  counted only the hidden ones, as "N plugin dir(s)").
- `plugin validate` says the same as `plugin list` for a dir with no
  manifest: "no den-plugin.json or den-theme.json, so it isn't a plugin",
  from one constant. `plugin list`'s and `theme list`'s id column fits the
  longest id, so rows stay aligned with ids up to 40 characters
  (0.3.0-dev.9).
- **The header's health row no longer cuts repos off** (0.3.0-dev.9, a
  regression from the one-line header earlier in 0.3.0). The row was clipped
  silently: whole repos were hidden, a name could be cut mid-word, and a
  hidden repo that was down didn't show. It now:
  - orders problems first: down, then degraded, then healthy, then unknown
    (0.3.0-dev.11; dev.9 put unknown before healthy), within and across
    application boxes;
  - shows only items that fit whole;
  - ends with a "+N" chip for the rest, named "N more repos" and saying
    "+N · 1 down" when a hidden repo has a problem. The chip opens the full
    list; Escape closes it and returns focus to the chip.
  - fits again on resize, when fonts load, and when the rest of the header
    squeezes it.

  An interim fix until the slice-3 status chip. The new module is
  `public/health-fit.js`.

- **One repo health rule for the header, the chip, the graph and
  `<cli> status`** (0.3.0-dev.10). The header row and `status` read only
  the entry service, so a repo whose web answered but whose mailpit
  container was gone read healthy. It sorted with the healthy repos and
  never reached the chip's count, while the graph showed the down service.
  All four now use one function, `public/health-rollup.js`, typed for
  TypeScript in `src/shared/health/rollup.ts`. Only checked signals count:
  - **down**: the entry service (the manifest `entrypoint`, else the
    service named like the repo, else the only one) is down;
  - **degraded**: another checked service is down;
  - **ok**: at least one signal is checked and none fails;
  - **unknown**: nothing is checked. It is neutral, never green, and sorts
    last, after healthy (0.3.0-dev.11). A service not yet probed is
    unknown. `status` keeps the graph's order.

  A repo of 26 services with one probe is judged by that probe.
  - `status` prints one row per repo with its rolled-up state and names
    what is down, e.g. "degraded" with "mailpit down". It says "N not
    checked" when services aren't probed. An entrypoint-less repo is
    rolled up too, and `--verbose` still lists every service.
  - The graph's repo card shows degraded in `--warn`.
  - In the row, same-state repos sort the focused workspace's first, then
    by name. `/api/health` rows carry `focused`.
- **The health row no longer hides everything behind one big application
  box** (0.3.0-dev.10).
  - When the boxes don't all fit, the row shows repos one by one. It places
    every down or degraded repo that fits first, and a problem that is too
    wide never blocks a later one. Then it adds the rest, in order.
  - The chip shows the richest text that fits ("+9 · 1 down, 1 degraded",
    then "+9 · 1 down"). Its name and tooltip always carry the full count.
  - The row now takes the header's free space. Before, it shrank to its
    content, and the page's own spacer took half of what was left.
- **The health row is never an empty box on a cold load** (0.3.0-dev.11).
  Before the first health result (the application and editor lookups and
  the stream come first) the row painted nothing, and since dev.10 it takes
  the header's free space, so it read as a wide empty box with no refresh
  button. It now shows a neutral "…" and the refresh button at once. A fit
  that runs before the row or its items have a width keeps everything
  boxed and runs again next frame (`fitPlan` in `public/health-fit.js`).
  It fits again on the first data and when fonts load. The brand, version
  badge and pills beside the row never shrink for it.
- **The health row's fit, checked against a real 6+3 workspace**
  (0.3.0-dev.11). Measured names of 71 to 182px: all nine flat need about
  1070px, so a 1002px row shows 7 and "+2", and a 1282px row shows both
  boxes whole. The fit was right; these numbers are now a test, with an
  11-repo 7+3+1 case for the flat fallback.
- **The "+N" chip names a hidden problem in its text** (0.3.0-dev.12).
  With only room for the chip, a hidden degraded repo read "+11" with an
  amber ring, and "1 degraded" was only in its accessible name. The ladder
  is now "+11 · 1 down, 1 degraded", then the worst one alone ("+11 · 1
  down"), then compact ("+11 · ⚠2", 0.3.0-dev.13), down and degraded named
  the same way. Bare "+N" only when no
  hidden repo has a problem. The fit keeps room for that text
  (`fitPlan`'s `chipWidthOf`).
- **Escape from the chip's list returns focus to the chip, even after a
  re-fit** (0.3.0-dev.12). A health tick or a font load while the list was
  open laid the row out again with a new chip node, so focus fell to the
  page (the breadcrumb). The chip is now one node across re-fits, keeps its
  focus, and stays the list's anchor; when a re-fit drops the chip, focus
  moves to the row's refresh button.
- **The health row settles once on a fresh load** (0.3.0-dev.13). It
  reshuffled three or four times between 0.6s and 3.6s as streamed results
  arrived. Now a first cycle (a page load, an environment switch) keeps the
  "…" placeholder until the whole cycle is in (or 8s pass with a slow probe
  still out), then fits once. Later data repaints are debounced by 300ms;
  resize and font re-fits stay immediate (`paintGate` in
  `public/health-fit.js`).
- **The refresh button is never clipped** (0.3.0-dev.13). At 124px,
  "+11 · 1 degraded" pushed ⟳ out of the row. The chip's ladder ends in a
  compact form, "+11 · ⚠1" (every hidden problem counted), used before the
  problem would be dropped; its name and tooltip keep the full text. If
  even that doesn't fit, the chip's text gives way, not ⟳. The chip is
  measured at its natural width.
- **One shell for every page: a top bar and a left rail** (0.3.0-dev.14,
  shell slice 2). Every page had its own copy of the header, nav and header
  CSS (six copies; Environments loaded none of the header's behaviour).
  `public/shell.js` now draws one frame on every page, and the pages keep
  only their content:
  - **Top bar** (48px): the theme's mark and the title in the theme's
    display face (`var(--display)`; the pages had used the mono face), the
    version pill, the health row and chip (unchanged), the workspace focus
    pill, one env picker and ◐.
  - **Rail**: Local Dev, Services, Environments, Releases, Logs, Tests, the
    current page marked `aria-current="page"`. ↑/↓, Home and End move
    between pages; it collapses to icons below 1100px (labels stay for
    assistive tech). No horizontal page scroll at 1024.
  - **One env picker for the whole shell.** Tests, Services and Logs each
    had their own; the choice is now one control, remembered across pages.
    Local Dev and Releases keep checking local health whatever it says
    (`data-health-env`), and Releases' own selector is now labelled as the
    deploy target it is.
  - A page joins the shell with `<div id="den-shell" data-page="…">` and
    `<script src="/shell.js">`; `header.js` drives it (`envReady()`,
    `healthEnv()`).
- **Header fixes** (0.3.0-dev.14): a long workspace name ends in an
  ellipsis with the full name in its tooltip, and names in the bar never
  wrap mid-word; the Tests page's "ENV" label no longer collides with its
  select (the picker is the shell's).
- **Environments groups services under their org again** (0.3.0-dev.14).
  Every service showed under "no org": the page read each row's `org` from
  `/api/health`, which never sends one. It now takes each repo's org from
  `/api/orgs?repos=1`, like the graph.
- **The first health paint waits for the whole cycle** (0.3.0-dev.14). A
  stream that broke after its first results counted as a finished cycle,
  so a cold load could paint a partial row. Only the server's `done` ends
  a cycle now; a broken stream is completed from `/api/health` (or the 8s
  cap paints what landed, and a check with no result is never shown as
  down). `healthCycle` in `public/health-fit.js`.
- **The Theme menu says when your theme isn't in use** (0.3.0-dev.10). A
  stored theme that fails validation selects nothing, instead of looking
  like "Org default". One line explains: "Your theme <id> isn't valid
  (<first problem>), so <name> is in use", or "isn't installed". Picking
  any option replaces the stored choice.

### Migrations

- 0.3.0-dev.40, the edge's owner labels: plan one `edge up`. The edge's
  compose.yml gains `den.edge.root` and `den.edge.org` labels, so the first
  `edge up` (or `stack up`) after upgrading recreates the edge once, from
  its own state dir. Routes drop only while the container restarts, then
  stay up: the edge rejoins running stacks' networks. Run it once, from
  the edge's own dir, when a brief blip is acceptable. A scratch or test root that sets `DEN_EDGE_DIR` needs an
  `edge.org` of its own; with the real one it is refused.
- 0.3.0-dev.40, commands that detach: a command other than up and restart
  that should keep running detached says `detachable: true`.
- 0.3.0-dev.39, the UI language: nothing required. With no `language:`
  in `user.yml` the UI is English, as before. A distribution or plugin
  that adds its own words with `denShell.addMessages(lang, table)` can
  add `ja` and `es` tables the same way.
- 0.3.0-dev.39, pre-dev.37 records: nothing required. Their next `up`,
  `down` or `restart` from the CLI or the web adopts or drops them (said).
- 0.3.0-dev.38, the restart banner: **restart the web server once after
  installing.** The first upgrade from a server older than dev.38 can't
  show the "Den was updated" banner: the old server has no MD-2 code, so
  it keeps serving the new pages from the old engine until it restarts
  (`<cli> web restart`, or your service restart). From dev.38 on, the
  banner says when a restart is needed.
- 0.3.0-dev.38, `/api` error bodies: **they changed from text to JSON.**
  Every `/api/*` error now answers `Content-Type: application/json` with
  `{ ok: false, error, code, requestId }`, where some routes sent
  `text/plain` (a message, or an empty body). A script that read the text
  should read `.error`; a status check needs nothing. Den's own pages and
  the MCP server read the new shape.
- 0.3.0-dev.38, records from before dev.37: nothing required. A service
  still running from such a record is adopted on its next `up` or `down`
  (by its port, else its pid); one that can't be matched is dropped with a
  warning and never signalled.
- 0.3.0-dev.37, `down` and process groups: nothing required. A service
  started by an older Den has no recorded group, so its first `down
  <repo>` after the upgrade (for a service with no down command and no
  container) warns, drops that record and exits non-zero: stop it
  yourself once; its next `up` records the group.
- 0.3.0-dev.36, `stack_namespace`: optional, no change required. Without it
  every Compose project, container, volume and network keeps its name.
  `stack_namespace` in a blueprint needs Den 0.3.0-dev.36 or later: an
  older Den rejects the unknown key.
- 0.3.0-dev.25, edge TLS. Nothing is required: every existing edge config
  renders as before (only `edge trust` under `issue_cert: false` with no
  `caroot` now refuses). To silence the warnings, say what your config already means,
  in the org config (`config/<cli>.yml`):
  - **No `tls`, `caroot` or `issue_cert`** (the implicit default):

    ```yaml
    edge:
      tls: { strategy: mkcert }
    ```

    Or, if the edge needs no https, `tls: none`.
  - **`caroot: <ca>`**: replace it with

    ```yaml
    edge:
      tls: { strategy: mkcert, ca: <ca> }
    ```

  - **`issue_cert: false`** (with `include` and `mounts`): replace it with

    ```yaml
    edge:
      tls:
        strategy: files
        include: edge/dynamic # was edge.include
        mounts: { <host path>: <container path> } # was edge.mounts
    ```

    `include` and `mounts` may also stay where they were. With `caroot`
    too, move it to `ca: <ca>` under `tls`.
  - `edge.tls` beside `caroot` or `issue_cert` is an error: move them.
  - `github_org: your-github-org` from an earlier `den create`: set your
    real org, or delete the line.
- 0.3.0-dev.23, secrets. Nothing is required of a distribution that uses
  no secrets; the YAML below goes in the org config (`config/<cli>.yml`).
  - **Relied on the old 1Password defaults** (the saved sudo password or
    the journeys key in the developer-keys item): add the old layout as
    your own refs. These are the exact former defaults; `<PREFIX>` is your
    env prefix (`ACME` for `acme`, `DEN` for Den's own checkout).

    ```yaml
    secrets:
      provider: 1password
      onepassword:
        account: example.1password.com # your account; Den injects none now
      refs:
        sudo:
          { vault: Employee, item: Developer API Keys, field: <PREFIX>_LOCAL_ADMIN_PWD }
        journeys_agent_key:
          { vault: Employee, item: Developer API Keys, field: CURSOR_API_KEY }
      developer_keys: { vault: Employee, item: Developer API Keys }
    ```
  - **Relied on doppler or env for the saved sudo password** (the flat
    `<PREFIX>_LOCAL_ADMIN_PWD` key):

    ```yaml
    secrets:
      provider: doppler # or env
      refs:
        sudo: { key: <PREFIX>_LOCAL_ADMIN_PWD }
    ```

  - **Relied on the implicit doppler default**: it still works. To silence
    the deprecation warning, say so: `secrets: { provider: doppler }`. A
    distribution that uses no secrets store can set `secrets: { provider:
    none }`.
  - A page or script that read `opAvailable` from
    `/api/sudo-password/vault-status` reads `backendAvailable`.
  - A `make auth-configure` or `make <cli>-setup-1password` in your own
    scripts needs `secrets.provider: 1password`.
- None. Optional: set `brand.theme: <id>` in the org config to give the
  distribution's web UI its own default theme.
- A `plugins/<id>/` with no `den-plugin.json` or `den-theme.json` now fails
  `plugin list` and `plugin validate`: give it a manifest or move it out of
  `plugins/`. A theme added from a `file://` path (0.3.0-dev.2 warned) stays
  listed, but re-add it from its published URL before committing the lock.
- 0.3.0-dev.20: the header's health row (`#health`) and Local Dev's
  `#sudo-banner` are gone, and so are `planRow`, `fitPlan`, `moreChip`,
  `mountMoreChip`, `openMoreList` and `closeMoreList` in
  `public/health-fit.js`. A distribution page that read them reads the
  `<cli>:health-update` event (unchanged) or the status chip (`#den-status`)
  instead, and unlocks with `requireUnlock()` from `/header.js`.
- 0.3.0-dev.8: a `den-theme.json` used as a plugin needs an `author`
  (`theme new` sets one). A plugin's `den` range is now enforced: write
  `>=0.3.0-0 <0.4.0` to admit Den's 0.3.0 prereleases, because `>=0.3.0`
  excludes them.
## [0.2.8] - 2026-11-05

### Added

- **A scoped MCP server for cooperating agents** (0.2.8-dev.0, AG-2a-core).
  `<cli> mcp --workspace <ws> --actor agent:<id>` pins one workspace: a tool
  that takes a workspace gets `<ws>`, and a call naming another is refused
  before it reaches the web server and recorded in the activity trail.
  Lists are filtered to `<ws>`: `workspaces` shows it alone, the log tools
  and `manifest_validate` take only its services and repos, `workspace_sync`
  syncs it, and the test tools need it to be the focused workspace. Every
  web API call is stamped with the actor (`x-den-mcp-agent`,
  `x-den-mcp-workspace`), so each exec, run and sync in the activity trail
  and the server log names `agent:<id>` and its workspace. Both flags or
  neither; a bad value is a usage error (exit 2). `--list` and `--call` take
  them too. Without them the server is unchanged. **Limit:** it binds
  cooperating agents only. The scope lives in the MCP process, and the web
  server's HTTP API does not check it yet (WS-3a, 0.4); `mcp connect` still
  registers the unscoped server.
- **`<cli> setup --plan -w <ws>` and `--all-active`** (0.2.8-dev.0). `-w` is
  repeatable and plans those workspaces, active or not; `--all-active` plans
  every active one; on a fresh machine `-w` narrows the blueprint's plan. A
  closing hint names the repos only workspaces outside the plan hold. `-w`
  and `--all-active` go with `--plan` only.
- **Orgs are Den's own; sources are bindings** (0.2.8-dev.1, ORG-1d). An
  org is any key of `orgs:`. `orgs.<id>.sources: [{host, owner|group}]`
  claims git-host owners for it (an org can span two GitHub owners), and
  `orgs.<id>.repos: [...]` lists repos outright (one owner can be split
  across orgs). Catalog entries take `remote: <git url>` for any host;
  `gh: owner/repo` stays the GitHub shorthand. A repo's org is the org
  listing it, else the one whose source claims its owner, else its GitHub
  owner; inference, `/api/orgs` and `org list` use it, and a claimed owner
  is not listed as its own org. A repo clones from its source (GitHub with
  `gh` as credential helper), or with no source from its `remote:` through
  plain git and the user's own credential helper (SEC-0); `setup --plan`
  shows that URL. Discovery (`register`) and the Release page skip an org
  with no GitHub source. A bad value names its key; a repo or owner claimed
  by two orgs is an error naming both. See docs/distributions.md, Orgs.
- **`<cli> register <path> -w <ws>`** (0.2.8-dev.0) writes that workspace,
  active or not, and leaves focus alone. It used to fail with "-w/--workspace
  is not valid with register".

### Changed

- **`setup --plan` and `up --plan` show a dev-managed repo's real branch**
  (0.2.8-dev.0): the one its checkout has out (read from `.git/HEAD`, no git
  process), or `(branch unknown)`, where they printed `main` for every
  checkout.
- **`up --plan` exits 1 when nothing resolves** (0.2.8-dev.0): a name no
  workspace has, or a workspace with nothing to start. It exited 0.
- **`register` with no terminal exits 2** (0.2.8-dev.0) with one usage line
  that names `-w`: `register needs a terminal (stdin is not a TTY); without
  one: <cli> register <path> [--name <repo>] [--gh <owner/repo>] [-w
  <workspace>]`. It went on to prompt with nothing to answer.

### Fixed

- **A config that fails validation stops every command** (0.2.8-dev.2).
  A repo or owner claimed by two orgs (or any other bad ORG-1d value) is
  checked before any command that touches orgs, the catalog, clones or
  releases runs, and it exits 1 naming both keys. `sync` over existing
  clones exited 0 and pulled, because it reads only workspaces.yml and the
  catalog; `register <path> -w <ws>` wrote workspaces.yml and the catalog,
  `workspace create` wrote workspaces.yml, and `workspace use` /
  `add-service` exited 0. Now each stops before any git call or write. `web`, `mcp`, `validate`, `create`,
  `config`, `local-dev` and `view-results` still run.
- **The web API answers a config that fails validation as JSON**
  (0.2.8-dev.2). Every API route that reads the config answers 422
  `{ ok: false, error: "<the message naming the keys>", code:
  "config_invalid" }`, where `/api/orgs`, `/api/services` and others
  answered a text/plain 500 "internal server error" and some routes turned
  it into a 400 or an empty list. The error names config keys, never
  values. `/api/server-info`, `/api/server-log`, `/api/changelog` and
  `/api/web/restart` still answer, and pages still load.
- **A scoped MCP `manifest_validate` refused on another workspace's path
  shows in that repo's activity** (0.2.8-dev.2). The refusal is recorded
  under the catalog repo whose checkout holds the path (in any workspace),
  as `logs_tail` refusals are since 0.2.8-dev.1. The entry is addressed by
  the repo, not the path; its detail is the refusal message, which quotes
  the path.
- **A scoped MCP refusal of a non-lifecycle tool shows on its service**
  (0.2.8-dev.1). A refused `logs_tail`, `logs_search` or other non-lifecycle tool
  was stored with an empty detail and no service, so the service panel's
  activity (`GET /api/activity?address=<repo>/<svc>`) never showed it. The
  entry's detail is now the refusal, and it carries `addresses`: the repo
  or `repo/service` the call named, or every target of a `logs_search`
  (one entry, listed under each).
- **`up --plan -w <ws>` with nothing to start is a usage error**
  (0.2.8-dev.1): one line, exit 2, naming `up -a -w <ws>` (the whole
  workspace) and `up <repo> -w <ws>`. It printed "No services specified and
  no invocation target resolvable".
- **Test workers inherit no credentials** (0.2.8-dev.0). `tests/setup.ts`
  strips credential-shaped variables (by name, family or token shape) from
  the environment before any suite runs, so a failing assertion on a
  spawn env can no longer print a developer's tokens.

### Migrations

- None. A script that ran `up --plan` and ignored its exit code may now see
  1 when the plan is empty (2 for `up --plan -w <ws>` with no repo or
  `-a`).
- ORG-1d (`orgs.<id>.sources`, `orgs.<id>.repos`, catalog `remote:`) is
  optional: no change is needed, and a config without those keys behaves
  exactly as on 0.2.7. A den.yml that uses them needs Den 0.2.8 or later.
- A client of the web API that reads a config error should check for
  status 422 and `code: "config_invalid"` (0.2.8-dev.2); it was a
  text/plain 500.

## [0.2.7] - 2026-11-05

### Added

- **A workspace belongs to an org** (0.2.7-dev.2, ORG-1a). Its org is
  `org:` on the workspace in workspaces.yml, else `org:` on the blueprint
  workspace (`defaults.workspaces.<n>.org`, the one new blueprint key), else
  the one catalog owner of its repos (case-insensitive; `gh: ""` ignored),
  else `github_org`, the default org. It is computed on read, never written
  to workspaces.yml. A config with no `org:` resolves to `github_org` as
  before, unless all of a workspace's repos have one other owner in the
  catalog.
- **`<cli> org list`** (0.2.7-dev.2, ORG-1a): each org's label, its
  workspaces on this machine, which is the default, and the org warnings.
  `<cli> workspace list` gains an Org column; `--org <id>` filters it.
- **Org warnings, never errors** (0.2.7-dev.2, ORG-1a, C1): a workspace
  whose repos span several owners, an `org:` naming an owner Den does not
  know, a repo in another owner than its workspace's org, a workspaces.yml
  `org:` that overrides the blueprint's. Shown by `org list` and
  `workspace list`.
- **`<cli> setup --plan`** (0.2.7-dev.2, ORG-1a): each repo's org and clone
  URL, and whether it is cloned, then stop. On a fresh machine it plans the
  blueprint's workspaces; once seeded, the focused workspace. `<cli> up
  --plan` prints the same lines for its repos. Nothing is cloned, seeded or
  written.
- **`GET /api/orgs` entries gain `default` and `workspaces`**, and
  `/api/<cli>/config` gains `default_org` (0.2.7-dev.2, ORG-1a). Every
  existing field, entry and order is unchanged; `?repos=1` still maps each
  repo to its owner string.
- **`<cli> register --org <id>`** (0.2.7-dev.2, ORG-1a) lists another org's
  repos for a managed clone.

- **Bare `<cli> validate` checks every manifest** (0.2.7-dev.1, from a
  consumer). In the distribution root, with no argument: each workspace repo
  once per checkout (own or held, plus any override, then the merge), the
  held manifest when there is no checkout, and held manifests no workspace
  uses. One line per repo, details on failure, exit 1 if any fails, nothing
  cloned. `--held` checks `manifests/` alone, independent of the machine. A
  path argument works as before.

### Changed

- **A repo is released from its own org** (0.2.7-dev.2, REL-1). With no
  `release.org`, a repo with no `gh:` in `release.repos` released from
  `github_org`, so a client org's repo targeted the wrong owner. Its owner
  is now an explicit `release.org` (unchanged: it still wins for every
  repo), else the repo's non-empty catalog owner, else `github_org`.
- **`register` lists the focused workspace's org** (0.2.7-dev.2, ORG-1a),
  not `github_org` alone, and no longer falls back to the owner of Den's own
  git remote (SEC-0): with no org it says how to set one.

### Fixed

- **A second root's server leaves the first root's services alone**
  (0.2.7-dev.3, dev.4). Every root of a product shares one daemons file.
  A server's two startup sweeps (the stale-daemon prune and the health
  reaper) dropped any record whose address did not resolve in its own
  workspaces, so starting a scratch root's server silently forgot another
  root's running dev server; an interactive Ctrl-C stopped every service in
  the file, and deactivating a workspace released any record with the same
  workspace name. Records are now stamped with the root that started them
  and a server lists, stops, releases and sweeps only its own (other roots'
  records stay in the file untouched). An older unstamped record is never
  dropped just for not resolving; it still goes when its containers are
  verifiably gone or two health checks fail. The reaper now logs what it
  removes.
- **A service the edge has no route for is no longer healthy** (0.2.7-dev.2).
  A health URL served through the edge answered the edge's own
  `404 page not found` when the service had no route, and Den counted any
  404 as up. That exact 404 is now down with "no route (edge 404)", over
  HTTP and HTTPS; a 404 from the service itself is still up.
- **A client workspace no longer clones from the default org** (0.2.7-dev.2,
  ORG-1a). Seeding, `up` and the web sync gave a repo with no clone URL
  `<github_org>/<repo>`; it is now `<org>/<repo>` with its workspace's org.
- **`<cli> setup` clones a catalog entry with `gh: ""`** from its
  workspace's org (0.2.7-dev.2), as `up` does, instead of failing on an
  empty slug.
- **A seed without a terminal no longer resets a workspace that has
  entries** (SEED-0). `<cli> init` and `<cli> workspace seed` from a script
  or `make` replaced every entry of the default (or blueprint) workspaces with
  managed clones, your own dev-managed checkouts included, without asking.
  Without a TTY they now refuse (exit 1, nothing written) and name
  `--reset`; on a TTY they still ask, default No. `init --reset` and
  `workspace seed --reset` reset as before.
- **A failed seed leaves the workspaces as they were** (0.2.7-dev.1, from a
  consumer). Seeding wrote workspaces.yml, then filled the catalog, which
  fails with no `github_org`: the workspace was reset and nothing could be
  cloned. The catalog comes first now, and the org is needed only for a repo
  with no clone URL in the catalog.
- **A seed refusal names the command that was run** (`init --reset` or
  `workspace seed --reset`).
- **A `DEN_ROOT` with no den.yml is a one-line error** (exit 2), not a stack
  trace from deep in module loading.
- **Piped output carries no ANSI from tables** (`status`, `services`, test
  results). cli-table3 coloured borders and head cells itself, ignoring
  NO_COLOR and a pipe.
- **`<cli> mcp --call` validates its arguments** against the tool's schema,
  strictly: an unknown or misspelt key, or a bad value, exits 2 with the
  problem and the keys the tool takes, and calls nothing.
- **The web UI service survives a removed nvm version.** Install prefers a
  stable node of the same major version over a version manager's (or uses
  `DEN_SERVICE_NODE`), and warns when it must keep one. `service status`
  exits 1, naming it, when the installed node no longer exists.

- **`<cli> init` in the distribution root seeds even through a symlinked
  path** (`/var` → `/private/var`, a symlinked home). It compared paths
  without resolving links and ran the manifest scaffolder instead.

### Migrations

- A script that relied on a non-interactive seed resetting a changed
  workspace must pass `--reset`.
- Optional (ORG-1a): to put a blueprint workspace in an org other than the
  one its catalog owners give, add `org: <id>` to it under
  `defaults.workspaces`. Pin Den 0.2.7 or later first: an older Den rejects
  the key. Nothing else needs changing.

## [0.2.6] - 2026-11-04

### Fixed

- **`<cli> web restart` and `web down` act on our server from an older
  Den.** A server from before 0.2.6 (no `root` in `/api/server-info`) run
  from our root is ours, and 0.2.6-dev.0 classified it so, but stopping it
  then looked for our pids by command line only: the entry point of this
  engine, or one under the root. An older Den installed elsewhere, or a
  hand-started server, matched neither, so `web restart` printed "OK ... web
  is already running" and restarted nothing, and `web down` printed "OK ...
  web is not running" while the server stayed up and bound. A server the
  identity check finds ours is now stopped by the pid it reports, when that
  pid listens on the port: `restart` replaces it and `down` frees the port,
  with or without a `web.json` for it. web.json's root is compared after
  resolving symlinks (`/var` and `/private/var` are one root).
- **The MCP server serves nothing from another distribution's server.**
  It read from whatever answered on its port. Before a tool reads, it now
  checks `/api/server-info` as `web up` does; on another distribution's
  server every tool answers `port <N> is in use by <product> at <root>; not
  this distribution's server` and returns none of its data. A positive
  check is trusted for 30s and made again after a connection error, so a
  server that took over the port is noticed. A server that does not say
  whose it is within 5s is not read from either.
- **A mistyped `service` flag no longer installs.** `<cli> service install
  --anything` ignored the flag and installed; a `service` subcommand now
  refuses an argument it does not take, before running anything.
- **`<cli> web up` no longer trusts whatever answers on its port.** With
  `web.port` set to a port where another distribution's Den server ran
  (another root, an older Den), `web up` printed "OK ... web is already
  running" and stopped, and `web down` or `web restart` could SIGTERM that
  server: with a linked engine its command line looks like ours.
  `/api/server-info` now also returns `root` (the distribution root the
  server serves) and `product`. `web up`, `web down` and `web restart`
  compare both with their own, and on another distribution's server exit 1
  with `port <N> is in use by <product> at <root>` and a hint to pick
  another port (`--port`, or `web.port`). A server from before 0.2.6 has
  no `root`: it is ours when it runs from our root (its working
  directory), otherwise `port <N> is in use by another server (Den
  <version>)`; anything else is "a non-Den server". `web down` also no
  longer signals a process running from another root, even when the
  server does not answer. `<cli> mcp connect` refuses to point an agent at
  another distribution's server (and `mcp clients` names it), and `<cli>
  service install` no longer reports "running" when another
  distribution's server answers on the port.
- **A repeat `<cli> workspace seed` says "already seeded".** Seeding a
  workspace that already holds exactly the blueprint printed "Default
  workspace ready" as if it had seeded again; it now prints `✓ Default
  workspace already seeded — N repos (managed): nothing changed.` and
  writes nothing (multi blueprint: `✓ N workspaces already seeded (a, b)`).
  A seed over a workspace the user changed says it was "reset to the
  blueprint".
- **Counts read "1 repo", not "1 repos".** CLI output that counts repos,
  workspaces, systems, files, profiles and tools uses one plural helper
  (`src/shared/plural.ts`), also in place of "repo(s)".
- **Spinners no longer loop forever on a 0-column terminal.** On a pty that
  reports 0 columns (one nobody sized, as agent shells give), ora computed
  an infinite number of lines to clear and never finished. A spinner now
  animates only on a TTY with a known, non-zero width; otherwise it prints
  plain lines (its text on start, then the result).

### Added

- **Health type `container`.** `health: { type: container, project: <compose
  project>, service: <compose service> }` checks a compose container by its
  `com.docker.compose.project` / `com.docker.compose.service` labels, or
  `{ type: container, container_name: <name> }` any container by name. It
  is answered from the one `docker ps` per health cycle the compose checks
  already share (its format gains `{{.Names}}`, and it no longer filters to
  compose containers), so N container checks add no docker call, in the
  web health row and in `<cli> status` (22 checks, 17 compose and 5
  container: 1 docker call per cycle). A running container with a
  healthcheck is its health (healthy up, unhealthy down, starting
  pending), one without is up, and no matching container is down. When
  docker gives no listing it says what a compose check says, through the
  same code: a failed `docker ps` is unknown (`ok: null`, the reason in
  `error`) on every cycle, never down; a listing past its budget is
  pending (`pending: true`), down only when that repeats. Of several matches the best counts:
  healthy, then running. `/api/health` rows show it as `check: "container
  <project>/<service>"`. `<cli> validate` requires `project` + `service` or
  `container_name` (not both, not one of the pair alone, no other type's
  keys) and says which. See docs/distributions.md, "Health checks".
- **`<cli> service install --plan`.** Read-only: prints the label, the
  plist path, the log file, the roots, whose server answers on `web.port`
  (ours, free, or `port <N> is in use by <product> at <root>`) and the
  plist install would write; writes nothing and never calls launchctl.
  Exits 1 when the port is another distribution's. `<cli> service status`
  also names another distribution's server on the port.

### Migrations

- None required. Optional: a `type: shell` check that runs `docker ps` to
  find a container (`test -n "$(docker ps -q --filter
  label=com.docker.compose.project=X --filter
  label=com.docker.compose.service=Y)"`) can become `{ type: container,
  project: X, service: Y }`: no process or docker call of its own, and it
  reads the container's healthcheck.

## [0.2.5] - 2026-11-04

### Fixed

- **`<cli> web down` (any SIGTERM) shuts the web server down cleanly
  under load.** `<cli> web up` ran the server under the `tsx` CLI, a
  parent process that relays a signal to the server and, if the server has
  not acknowledged it within about 60ms, SIGKILLs it and exits 143. On a
  loaded machine the server missed that window, so it was killed without
  its shutdown. The server now runs as `node --import <tsx loader>`, one
  process that gets the signal itself, as the launchd service already did.
- **Compose-stack health no longer starts a CLI per check.** Den's own
  check for a compose repo was a `<cli> stack health <stack> --service X`
  process per manifest service, each a full CLI start running its own
  `docker ps`: 17-19 processes per health cycle for three stacks. On a
  loaded machine (load 35-55) they ran past their budget, and two such
  cycles in a row read every stack down. These checks are now answered
  in the web server and in `<cli> status` from one `docker ps` per cycle,
  shared by every check in it (17 checks: 17 CLI starts and 17 docker
  calls per cycle before, 0 and 1 now). The verdict is the one `stack
  health` gives. A distribution's own shell checks still run as shell
  commands, at most max(2, cpus/2) at a time; a queued check's budget
  starts when it starts.
- **The health row no longer shows healthy repos down on a cold poll.** A
  check that got no answer within its budget was sent as a finished
  `ok: false`: a compose stack's check (`<cli> stack health`, a full CLI
  start per service, 15-20 of them at once) past its 5s budget on a loaded
  machine, or an HTTP check past its 3s timeout. The row painted it red
  and the 8s health cache replayed that to the next page load, until the
  next poll corrected it. Now a check that has not answered is **pending**
  (`ok: null`, `pending: true`, the reason in `error`), never down. Only a
  check that completed and failed is `ok: false`. A timeout is down only
  when it repeats on the next cycle (`timeout (twice in a row)`), so a hung
  service still shows. `<cli> status` agrees: on a timeout it probes once
  more, and is down only when both probes time out. Health results have a
  new `pending` state (`health: "pending"`), which readiness waits on
  rather than skipping.
- **"Docker state unknown" is not "not running".** When docker does not
  answer, the health row and `<cli> status` report a compose stack as
  unknown (`ok: null`), not down, and so does `/api/stacks`. `<cli> stack
  health` exits 3 when it could not tell (docker did not answer, the stack
  config could not be read), 1 only when a stack is not healthy.
- **A health stream and a poll at once run each check once.** A stream
  started its own full run next to an in-flight `/api/health` (or another
  stream), doubling the shell checks' processes. It now joins the run in
  flight, replaying what has landed and then following it.
- The web header's dot for a multi-service repo without an entrypoint
  turned red when none of its checks were up yet, even with none down. It
  is red now only when a check completed and failed.

- **The default workspace is seeded only on a genuine fresh setup.** Any
  command that reads workspaces (`status`, `up`, `graph`, `logs`, …) seeded
  `default` from `defaults.workspace.repos` whenever `default` was empty,
  so moving every repo into per-project workspaces and deactivating
  `default` got it refilled with managed entries on the next command, ready
  to clone duplicates of repos you work on locally. Seeding now requires
  that no workspace but `default` exists and that `default` was never
  seeded (no `seeded_repos`). Declining the offer records that too, so it
  is no longer asked again.
- **No silent seeding without a TTY.** On a fresh setup a command without
  a TTY now prints a one-line hint to run `<cli> workspace seed` and
  changes nothing; on a TTY the offer stays. New: `<cli>
  workspace seed` seeds explicitly (as `<cli> init` in the root does).
- **Top-up no longer re-adds repos you moved or removed.** Top-up (adding
  repos that joined the blueprint after seeding) never runs once you have
  other workspaces, and skips a repo any workspace holds. Removing a
  blueprint repo from `default` in the web UI records it, so a `default`
  from before `seeded_repos` no longer gets it back on its one-time
  migration.

### Added

- **The "What's new" pop-up shows the newest release only** (from
  0.3.0-dev.16). A "Show all versions (N earlier)" button in its footer
  lists every earlier version in the same pop-up, and "Show latest only"
  collapses it again. It always opens collapsed, at the top: the scroll is
  reset once the pop-up is shown (a reset made while it was hidden did not
  stick, so a reopened pop-up kept its old scroll position). It is an
  accessible modal dialog (`role="dialog"`, `aria-modal`, labelled by its
  title). Opening moves focus to its heading, so a screen reader starts at
  the latest notes. Tab stays inside, and closing returns focus to what had
  it, which is the version pill after the first-visit auto-open. Each
  version is a heading (h4) for heading navigation, and the icon buttons
  have spoken names ("Close", "Copy v0.2.5 as Markdown").
- **The version pill names the running build** (`v0.2.5-dev.2`), not the
  newest changelog heading, so a prerelease under test says what it is.
- **Multi-workspace blueprint: `defaults.workspaces`.** `{ <name>: {
  repos, branch?, autostart_off?, focus? } }` in the org config. A fresh
  setup creates each workspace with its repos (managed), activates them
  all and focuses the one with `focus: true` (else the first). Setting
  both `defaults.workspace` and `defaults.workspaces` is an error, as is a
  malformed entry. See docs/distributions.md, "Workspace blueprint".

### Migrations

- None required.

## [0.2.4] - 2026-11-04

### Fixed

- **`GET /api/services` no longer blocks the web server.** It looked up
  each workspace checkout's branch with a synchronous `git rev-parse`, one
  after another (~40ms each), so with a dozen repos every request held the
  event loop for 0.5-1.5s and everything else waited behind it: the UI,
  the MCP server's reads, and `/api/server-info`, which `<cli> mcp connect`
  probes with a 1.5s timeout. The lookups now run as async child processes
  in parallel; concurrent requests (one per open tab) share one build, and
  a settled build is reused for 2s (`?refresh=1` forces a new one; any
  mutating request clears it). Concurrent `/api/health` polls also share
  one run instead of each starting its own.
- **`<cli> mcp connect` / `mcp clients` tell a slow web server from a
  stopped one.** A server that accepts the connection but does not answer
  within 1.5s is reported as "not answering within 1.5s", not "not
  running". When the org config sets `web.service` (the web UI runs as a
  launchd service), the advice is `<cli> service status` instead of
  `<cli> web up`.
- **Web server shutdown no longer leaks an unhandled rejection, or hangs.**
  On SIGTERM/SIGINT the server reads the running-services registry, whose
  path resolves the distribution root again; if that walk fails (the dist's
  den.yml moved or removed while the server ran), the async shutdown
  rejected unhandled ("unhandled rejection (continuing): Error: cannot
  locate the distribution root: walked up from
  <dist>/node_modules/@monster-orange/den/src/ui/server") and, its signal
  guard already set, the process never exited, so a service manager had to
  wait out its timeout and kill it. The shutdown now logs the failure and
  exits.
- **Deactivating a workspace no longer stops a service that moved to
  another workspace.** A daemon's owners were the workspaces recorded when
  it started, so a repo moved from `default` into `ws-b` while its daemon
  ran was still "owned" only by `default`, and `workspace deactivate
  default` stopped it. Release now re-derives the owners from the current
  workspaces.yml membership: a daemon is stopped only when no active
  workspace still lists its repo, and otherwise its recorded owners become
  the active workspaces that do.
- **`<cli> workspace --help` lists every subcommand**: activate,
  deactivate and focus were missing (and `workspace focus <name>` now
  exists in the CLI, as it did in the web UI). Deactivate's help and output
  say that it releases only the services Den tracks: compose stacks of the
  workspace's repos keep running, and the output names the running ones
  with `<cli> down <repo>` for each (from one `docker ps`; a generic line
  when docker can't be asked).
- **The first `/api/health/stream` (and `/api/health`) cycle no longer
  blocks the web server for a second.** Resolving the manifest of a repo
  without its own (a held manifest under `manifests/`) looked up the
  checkout's origin with a synchronous `git config --get
  remote.origin.url`, one repo after another (~40-100ms each), so a
  server's first health run held the event loop for 1-1.5s. The origin is
  now read from the checkout's git config file (worktrees and
  subdirectories included), never by spawning git. Parsed manifests are
  also reused while the file is unchanged: one request read the same
  manifests several times, and parsing them held the loop ~100-200ms per
  health run.
- **`GET /api/workspaces/available-repos` no longer blocks the web
  server.** It ran `git remote get-url origin` (and, for managed clones,
  `git rev-parse`) synchronously per checkout; the lookups are now async
  and in parallel, and concurrent requests share one walk (reused for 2s;
  `?refresh=1` forces a new one, any mutating request clears it).
- **`workspace deactivate` names the compose stacks a repo runs itself.**
  It only knew Den stacks (a manifest's `compose:` section, project
  `<stack>-<workspace>`), so a distribution whose repos start their own
  compose projects (`make up`) got no line at all. A running project now
  counts when Compose started it from inside one of the workspace's
  checkouts (its `com.docker.compose.project.working_dir` label), as well
  as when it is a Den stack's project.
- **`<cli> workspace <sub> --help`** prints that subcommand's help, not the
  whole `workspace` help.
- **No synchronous directory walks or spawns on the web server's hot
  request paths** (`/api/workspaces/available-repos`, the `/api/health`
  stream). On a loaded machine (load average ~50) the dev.1 fixes still
  left stalls of 1-5s; a CPU profile showed why:
  - available-repos recursed into every directory without a manifest file
    of its own, so in a distribution whose repos use held manifests it
    walked each repo's whole tree (to depth 4) with `readdirSync` /
    `existsSync`: seconds per call. It now never descends into a git
    checkout or `node_modules`, and the walk is `fs.promises`.
  - The distribution root (and so `product()`) was re-resolved on every
    call, a den.yml `existsSync` per `*_ROOT` variable each time, hundreds
    of times per request. It is now resolved once per set of inputs (the
    env vars and entry script it reads); the engine root likewise.
  - Manifests, the edge config and the derived graph order are reused
    across a request and the polls after it (5s; any mutating request
    clears them), and the graph order is recomputed after a request, never
    inside one.
  - HTTPS health checks built a TLS context from ~150 root certificates on
    every check; one context is built once, at startup.
  - The startup sweep of stale daemon records ran `docker ps` / `opctl
    container ls` synchronously; it is async now (concurrent callers share
    one call), and `/api/service/daemons` waits for it.
  A new test runs the server with a spy on every synchronous fs and
  child_process call and fails if either route makes a sync spawn or
  directory walk, or any sync call outside a short allowlist of single
  config-file reads.
- **The web UI service no longer runs at background priority.**
  `service install` wrote `ProcessType: Background` into the LaunchAgent,
  so macOS ran the UI server on efficiency cores with throttled I/O: on a
  busy machine its first requests stalled for 5-11s. It is now
  `Interactive`, and `service status` shows launchd's spawn type.
- **`workspace deactivate` never suggests stopping a stack another active
  workspace still holds.** Such a stack is listed as "in use by another
  workspace: <project> (still in <ws>)" instead of with a `down <repo>`
  command, and a repo with a stack still in use gets no `down` suggestion.

### Migrations

- Re-run `<cli> service install` to pick up the new LaunchAgent priority
  (`<cli> service status` should show `spawn type = interactive`).

## [0.2.3] - 2026-11-04

### Added

- **`secret_env`: secrets resolved by Den into a stack's or a service's env**
  (R16), so a consumer no longer wraps `<provider> run -- <cli> restart
  <repo>` by hand, and a plain restart no longer drops a key. In a manifest,
  `compose.secret_env` (for the docker compose process: the compose file's
  `${VAR}` or pass-through `environment:` entries) and
  `services.<svc>.secret_env` (for that service's own up/restart command)
  map an env var to a fully qualified ref, `<vault>/<item>/<field>`. For
  Doppler that is `<project>/<config>/<key>`; for 1Password vault / item /
  field; for `env` the field is the env var to read. Existing refs (the
  engine's named secrets, test users) are unchanged. Resolved through the
  configured `secrets.provider` at `up` and `restart` (also the in-place
  restart of one compose service), all or nothing, before anything stops or
  starts. A missing key fails that target, exit 1, naming the key, ref and
  provider. Values go only into the spawned process's env: never into the
  compose override, logs, activity records, MCP output or messages. A dry
  run (`-n`) never asks the provider; it lists the key names it would
  inject. A CLI-tabs start of a service with `secret_env` runs as a daemon,
  so the values stay out of the tab's shell. `validate` rejects a ref that
  is not exactly three non-empty parts, and a key that is not an env var
  name. See "Secrets in a target's env" in `docs/distributions.md`.

### Fixed

- **`<cli> mcp connect` for Claude Code failed whenever the server has env**
  ("Invalid environment variable format: <name>"): `claude mcp add`'s `-e`
  takes several values, so the server name after the env pairs was read as
  one more. The name now comes right after `add`.
- **The up/restart secrets check said the backend was "not ready" when it
  was signed in with no default scope.** `secret_env` refs name their own
  scope, so they still resolve; it now says "signed in, no default scope
  set" instead of warning.

### Migrations

- None required.

## [0.2.2] - 2026-11-04

### Added

- **`<cli> service install | status | print | uninstall`**: the web UI's
  launchd service, over `service/install.sh`, so a distribution no longer
  wraps the script in its Makefile. The label and log directory are
  `web.service: { label, logs }` in the org config; the defaults are the
  script's own (`local.<distribution dir name>.web`,
  `~/Library/Logs/<distribution dir name>`), so an existing install keeps its
  label. A bad label, a non-path `logs` or an unknown key under `web.service`
  is an error. `install` (which also restarts) says `running` only once
  `/api/server-info` answers with JSON, and after 30s without an answer says
  `installed but not answering yet: check <logs dir>` and exits 1. `print`
  writes the plist only, on any OS. See "Running the web UI as a service" in
  `docs/distributions.md`.
- **`<cli> mcp --call <tool> ['<json args>']` and `<cli> mcp --list`.** One
  tool call from a shell, through the same tool layer as the MCP server
  (registered tools only, so actions only as named in `mcp.actions`; every
  guard; redaction; audit headers), against the running web server. Prints
  the tool's text to stdout and exits 1 when the tool reports an error.
  `--list` prints the tool names.
- **Service aliases.** `up`, `down`, `restart` and `logs` (and every caller
  of the service resolver, so `/api/service/exec` too) accept a service's
  manifest key or a compose stack's name, when it names exactly one service
  in the workspace: `<cli> restart indexer` restarts the repo whose service
  or stack is `indexer`. Repo names and listed addresses win over an alias.
  An ambiguous alias is an error naming the candidates (`"worker" is
  ambiguous in workspace "default": one/worker, two/worker`). See "Naming a
  service" in `docs/distributions.md`.
- **`validate` flags a redundant held manifest.** When a repo carries its own
  manifest and the distribution still holds `manifests/<repo>.<name>.yml`,
  `validate` warns (never an error) that the held file is not used and can be
  deleted, or turned into `manifests/<repo>.override.yml`.

### Fixed

- **`-n`/`--dry-run` and `--plan` run nothing on every path.** Given a
  `repo/service` address or an alias, `up` and `down` ignored them and
  really ran the service (and its dependencies); they now print the order
  they would run and stop. `restart` accepts `-n`/`--dry-run` too. Tested
  for each way to name a target: the cwd repo, a repo, an address, an alias,
  a compose stack name and an app.
- **A dry run says what the real run does**, per target: the same command
  lookup (own command, restart as down + up, a repo-started service's
  repo up, nothing to stop, not found), so a dry run fails where the real
  run would. Every dry run names its targets (`Would down: …`).
- **`down` and `restart` on named services act on those services only.**
  They took the services' dependencies down (or restarted them) too, even
  ones other running services still use. `up` still starts dependencies;
  `down <repo>` still stops the repo's closure, naming what else depends on
  it.
- **`down <repo>` stops that repo only.** It stopped the repo's whole
  derived closure, so `down api` took down stacks it sits on that other
  running systems use. `--with-deps` keeps the old behaviour (naming what
  else uses them); `down -a` still stops everything.
- **Plans show remote services as skipped, with the reason**
  (`core (remote, skipped): core runs in dev; …`), and a named remote target
  fails with the real run's reason.
- **A compose sub-service restarts on its own**: `restart <repo>/<svc>` runs
  `docker compose restart <svc>` in its stack (`<cli> stack restart <stack>
  --service <svc>`): the same container and env, nothing recreated. Up and
  down stay the stack's.
- **A service its repo starts**: `down` on it says it is stopped by the
  repo's down and names the command (exit 0, so a workspace Down that sends
  every service stays clean); `restart` fails the same way, exit 1.
- **`down` of a remote repo no longer warns about its dependents**: it stops
  nothing, so nothing is at risk. Only targets that really stop here count.
- **A failed or unknown target exits 1.** `up`, `down` and `restart` exited 0
  when a named service failed or did not exist.
- **A service with no commands of its own** (its repo's up starts it): `up`
  runs the repo's up and says so, instead of `command "up" not found`; other
  commands point at the repo, since they would reach its other services.
- **`service status`** no longer prints launchctl's errors when the service
  is not loaded.

### Migrations

- None required.
- `down <repo/service>` and `restart <repo/service>` no longer touch the
  service's dependencies; stop or restart those by name.
- `down <repo>` (and a bare `down` in a repo) stops only that repo; add
  `--with-deps` for its closure.
- A Makefile target that runs `service/install.sh` with `DEN_SERVICE_LABEL`
  and `DEN_SERVICE_LOGS` can become `<cli> service install`; put a non-default
  label or log directory in `web.service` first, since the CLI reads the
  config, not those env vars.
- Delete held manifests `validate` now reports as unused.

## [0.2.1] - 2026-11-04

### Fixed

- **MCP `service_restart` on a service with only `up` and `down`.**
  `/api/service/exec` now runs `up`, `down` and `restart` (env local) through
  the service runner, as `<cli> up|down|restart` do, instead of looking up
  and executing the manifest's command itself. So, for the web UI's panel and
  for MCP alike: `restart` with no declared `restart` is `down` then `up`;
  `up` on a service that is already healthy starts nothing and says
  `already up (healthy)`; `up` attaches to a running shared instance; `down`
  honours workspace ownership. The panel offers Restart whenever a service has
  `up` and `down`.
- **A detached start says when it is ready.** `/api/service/exec` sends a
  `ready` event once a detached `up` or `restart` is up: its health check
  passes (`checked: true`; for a restart, only after the old instance went
  down or 5s passed), or, with no health check, its launcher is still running
  after 5s (`checked: false`). MCP `service_up` and `service_restart` return
  at `ready` (`"ready": true` in the result) instead of waiting for a
  launcher that runs in the foreground (a dev server) to exit, which ran
  into the 180s timeout and reported a false failure. A restart of a running
  shared instance now says `restarting the running instance`, not
  `already running`, and the log path is printed once. An MCP action's
  `ended` reads `ready` or `handed-off` for a detached start, never
  `stopped`.
- **MCP actions report failure.** `service_up|down|restart`, `run_tests` and
  `workspace_sync` return `isError` with `"failed": true` in the result when
  the command exits non-zero, a detached service's launcher exits non-zero,
  or the call times out. They used to come back ok with `exitCode: 1` inside.
- **`<cli> up|down|restart <remote service>` exits 1.** Naming a remote
  service (or its repo) directly is a refused command. A remote service
  reached through a workspace, `-a` or `-A <app>` run is still said and
  skipped, exit 0.
- **Refusals name the command.** `runs in dev (AWS); nothing to restart here`
  (and `stop`, `start`, `run "<cmd>" on`), not `start` for everything.

### Added

- **`<cli> mcp connect`: register the MCP server with your agents.**
  `mcp clients` lists the agents installed here (Claude Code, Codex, Cursor,
  VS Code, Claude Desktop, Windsurf, Gemini CLI) and whether each is
  connected. `mcp connect <client>...|--all` registers the distribution's
  server at user scope through each client's own CLI or config file, and
  `--project [dir]` writes a project's config instead. `--dry-run` shows the
  change, `mcp disconnect` removes it, and `mcp config` prints JSON for any
  other client. The registration pins `PATH` to the running node so GUI
  agents can launch it. See "Connecting your agents" in
  `docs/distributions.md`.
- **Refused attempts are in the activity trail.** `/api/activity` entries may
  carry `outcome: "refused"` and a `reason`: a refused or unresolvable
  `/api/service/exec`, and any MCP action a guard refused before it reached
  the web server. Agents report the latter to `POST /api/activity` (agent
  audit header required; it appends one sanitised entry and nothing else).
  The panel's Activity tab shows them as refused. An attempt that named only
  the repo shows for the repo and for each of its services.
- **`target.expect` in placement.** `/api/services` and `/api/health` rows'
  `target` now carry `expect` (as declared) when the manifest's target has its
  own `url`.

### Migrations

- None required. Two additive API changes a contract probe may see:
  `target.expect` on `/api/services` and `/api/health` rows, and
  `outcome`/`reason` on `/api/activity` entries.
- Scripts that relied on `<cli> restart|down <remote service>` exiting 0
  should expect 1.

## [0.2.0] - 2026-11-04

### Added

- **Manifest overrides.** An optional `manifests/<repo>.override.yml` in the
  distribution is deep-merged onto the repo's base manifest (its own, or the
  held one): maps merge by key, lists and scalars replace, and an explicit
  `null` deletes a key. An override may only name services and keys the base
  has, and an override with no base is an error. See "Overriding a manifest"
  in `docs/distributions.md`.
- **Manifest layers are visible.** `/api/services` returns `manifestLayers`
  per service (`["repo"]`, `["held", "override"]`, …) and the Services cards
  show them; `GET /api/manifest/validate?path=<repo dir>` returns each layer's
  result.
- **`validate` checks each layer.** For a repo folder it validates the base
  and the override separately, each error naming its file, then the merged
  result.
- **`<cli> mcp`: an MCP server over stdio** for agents, a thin client of the
  running web server (it never starts it, and says how when it is down). Read
  tools are always on, including the new `stacks` and `edge_status`; the
  actions `service_up`, `service_down`, `service_restart`, `workspace_sync`
  and `run_tests` are opt-in per org with `mcp.actions`. Guards: lifecycle
  commands and env=local only, locally run services only, `run_tests` limited
  to `mcp.run_tests.envs` (default `[local]`, never production), security runs
  must pass the owned-host plan and `full` is local only, log tools read
  local sources unless `mcp.logs.remote: true`, and all text returned is
  secret-redacted. No deploy tool. Pinned `@modelcontextprotocol/sdk` 1.32.1.
  See "MCP server" in `docs/distributions.md`.
- **Agent audit trail.** Every service exec, test run and sync is recorded
  with who asked: an agent's actions carry actor `agent`, the MCP client's
  self-reported name and version, and the MCP pid and session id, and show as
  `[agent]` lines in the web server log on the Logs page.
- **Read-only status endpoints:** `/api/stacks` (what `stack ls/health` show),
  `/api/edge` (what `edge status` shows) and `/api/security/plan` (the
  security CLI's own dry run). `stack ls` and `edge status` now print from the
  same code.
- **Graph: cards and a details panel.** The Local Dev graph is laid out by
  ELK (layered, compound org or application › repo › service, orthogonal
  edges; elkjs vendored and served by Den, so it works offline). Cards are
  full size (detailed or compact) on a canvas you pan and zoom; Fit zooms out
  to 35%. A card shows status, name, repo, placement and health, and its main
  actions on hover. Clicking a card or a repo opens a side panel: one primary
  action (Start when down, Open when up, else Logs), two common ones, and More
  (manifest commands, tools, and careful actions that confirm on a second
  click); tabs Overview, Logs (live tail), Config and Activity (the audit
  trail, yours and agents'). ⤢ pops the panel out as a dialog. Layout
  direction, grouping, card density and panel width are remembered per user
  (`/api/settings` `graph`). Find highlights and centres on matches. The
  panel is built from registries (actions, tabs, sections) a distribution or
  later release can add to.
- `GET /api/activity`: the audit trail, filtered by service or repo.
- **One secret redactor** (`src/shared/redact.ts`), shared by the journeys and
  security pillars and the MCP server.
- **Placement (R13): what runs here and what runs in the cloud.** A
  manifest's service may say `runs: { local: remote, dev: remote }` (per env,
  `local` or `remote`) and `target: { env, account?, url?, expect? }`.
  Without `runs`, a service is local when it or any service of its repo has
  local commands (or the repo is a compose stack), remote when it has only an
  HTTP health URL and nothing in its repo runs here, and otherwise has no
  placement. `/api/services`
  and `/api/health` rows carry `runs` and `target`; `/api/applications`
  carries `placements` per service address, and per application `placement`
  (`local | remote | hybrid | none`) and a `summary`
  (`shop-frontend local · shop-core remote (dev)`). `<cli> status`,
  `services` and `apps` suffix remote services `☁ remote (dev)`, and
  `<cli> graph` marks remote and hybrid nodes. See "Placement" in
  `docs/distributions.md`.
- **Remote health.** A remote service is checked by the health declared for
  its `target.env`; only when there is none does Den GET `target.url`, up when
  the status is one of `target.expect` (a code or a list, 100–599; default
  any 2xx). Its health row's label names the target (`dev · AWS`).
- **`production_envs`** in the org config: the envs that count as production
  (default `[prod, production]`).

### Changed

- **`/api/health` rows: `url` is only ever a URL.** A shell health check's
  command (a compose stack's `<cli> stack health …`, or any declared shell
  check) is now in a new `check` field and `url` is null; the UI shows the
  same tooltips as before. Clients that read the command from `url` should
  read `check`.
- `/api/server-info` returns Den's `version`.
- **Nothing runs a command on a remote service.** `/api/service/exec`,
  `<cli> up|down|restart`, workspace up and down, and `<cli> up`'s plan refuse
  it (`runs in dev (AWS); nothing to start here`; a `down` succeeds with
  nothing to stop). The MCP guard `runsLocally()` reads `runs`. Security
  `auto_targets` excludes remote services explicitly, a remote service is
  never scanned as if it were local, and one whose `target.env` counts as
  production is never scanned at all.
- **Overrides may add placement.** `runs` and `target` are the one thing a
  `manifests/<repo>.override.yml` may add to a service its base has.
- `validate` checks env names: a `runs` key or `target.env` that is not one of
  the org's `environments` is an error.
- `<cli> status` keeps a hybrid repo's remote service as its own row instead
  of rolling it into the entrypoint.

### Fixed

- **Logs of compose-stack services.** The live tail (`/api/service/taillog`,
  so the UI's log view and `logs_tail`), log history and search
  (`logs_search`) and `<cli> logs` now find a stack service's container,
  `<stack>-<workspace>-<service>-1`, through the stacks naming helpers. They
  looked only for opctl containers, so they fell back to the startup log
  ("container log unavailable") or found nothing.
- **`<cli> mcp` against an older web server.** A tool whose route the web
  server predates (`stacks`, `edge_status`, a security `run_tests`) now says
  `web server is Den <x>; <tool> needs >= <y>: run <cli> web restart`
  instead of a bare 404; other 404s name the tool and the route.
- Sync never touches a dev-managed checkout: a managed entry whose path is,
  holds or sits inside one is refused with the reason, and naming a
  dev-managed repo says so instead of doing nothing.
- The What's new dialog showed every changelog bullet cut off mid-sentence.
- With nothing run yet, the empty output pane no longer takes 200px from the
  Local Dev page.
- A security run's mode chosen on the Tests page (`api`, `full`) now reaches
  the scan; it always ran `baseline` before.

### Security

- Dependency advisories: `npm audit fix` plus `@cursor/sdk` 1.0.23 → 1.0.40
  (drops its `undici` 5 / `zod` 3 tree) clear every critical and high
  advisory. Left: a `minimatch` ReDoS under `openapi-typescript` (only fix is
  a downgrade to 6.x; it matches local config globs only) and dev-only
  tooling (jest, eslint) moderates.

### Migrations

- None required: with no override files, manifests resolve as in 0.1.0.
- To let agents act through `<cli> mcp`, add `mcp.actions` to the org config.
- Placement needs no change: without `runs`, services keep working as
  before. A service with an HTTP health URL, no commands, and nothing else
  in its repo that runs here now shows as remote; add `runs: { local: local }`
  if it is really on this machine. To
  mark more envs as production than `prod` and `production`, set
  `production_envs`.

## [0.1.0] - 2026-11-04

The first Den release: one engine for local development, tests and releases
across an organisation's repos, shipped as `@monster-orange/den` and used
through thin distributions that pin an exact version.

### Added

- **`den create <name> [dir]`** (also `npx @monster-orange/den create`)
  scaffolds a distribution: `den.yml`, a `package.json` pinning this exact
  Den, a `bin/<cli>` shim, a Makefile including `make/den.mk`, an org config
  with a brand, and empty `manifests/` and `tests/pillars/`.
  `examples/distribution/` is its output for `acme`. See
  `docs/distributions.md`.
- **Den runs as an installed package.** Den's own files resolve from the
  engine root (`node_modules/@monster-orange/den`), the distribution's from
  its root; scripts run with Den's tsx, never through `npx` or the current
  directory. The package ships `src/` and runs it with tsx (a dependency
  now); CI proves it with `scripts/dist-smoke.sh`.
- **Org > Application > Repo > Services.** Declared applications (config
  `applications:` or a manifest's `application:`) group repos; the Local Dev
  graph boxes each one inside its org's frame, next to the connected groups of
  repos that are their own application.
- **Security scans keep a latest record.** Every run writes
  `reports/security/<env>/latest-<mode>.json`; the Tests page shows it, with
  findings marked new since the previous run.
- **Repo suites** (`tests:` in a manifest) run from the Tests page and CLI.
- **Edge opt-ins**: a project CA and route certificates are opt-in; with none
  set, the rendered edge is unchanged.

- **launchd service from a distribution.** `service/install.sh` ships in the
  package and runs from `DEN_ROOT`; `DEN_SERVICE_LABEL` and `DEN_SERVICE_LOGS`
  keep an existing label and log folder; `print` shows the plist.

### Migrations

From the engine this release was generalised from:

- Run Den from the package: a `bin/<cli>` shim that sets `DEN_ROOT` to the
  distribution and execs `node_modules/@monster-orange/den/bin/den`, and a
  Makefile that does `include node_modules/@monster-orange/den/make/den.mk`
  (`den create` writes both; `docs/distributions.md` shows them).
- Add `den.yml` at the distribution root with `product: { name: <your name> }`.
  Env vars, the config and manifest file names, the state, managed-clone and
  workspace directories all derive from that name, so an existing install
  keeps every on-disk and env name by naming itself as before.
- Workspace mode `<name>-managed` is now `managed`. Old values are still
  read, and rewritten on the next save.
- The CLI command `use-<name>` is now `use-managed`.
- `github_org` has no default: set it in the org config.
- The shared local-infra repo is configuration: `graph.infra: { repo,
  signals }`. Without it no infra edges are derived. The default-workspace
  entry repo is `defaults.workspace.entry`.
- Perf suites come from the distribution (`tests/pillars/perf/<module>/test.js`)
  or from repo manifests; Den ships none.
- Service and setup make targets are `<prefix>-up`, `-status`, … where the
  prefix is `DEN_TARGET_PREFIX` (set before including `make/den.mk`; `den
  create` sets it to the CLI name, so `make <name>-up` keeps working).
- `service_env` has no built-in entries: a shared-infra secrets file is
  configured as `service_env: { <KEY>: "{repo:<infra repo>}/<path>" }`.
- The smoke and browser make targets have no default repo: pass `repo=<repo>`.
