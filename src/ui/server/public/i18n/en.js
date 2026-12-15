(function (m) {
  m.en = {
    "set.server.gate_holder_silent":
      "A stopped holder's silent run is ended after, in minutes",
    "set.server.gate_holder_silent.d":
      "An agent that is stopped or waiting on a dialog, with a run past twice its estimate and silent this long, loses its slot: Den stops the command and the next in line starts. __DEN_CLI__ gate settings --holder-silent-minutes 10",
    "bell.m.gateGivenBack":
      "{name}'s {kind} gate slot \"{label}\" was ended by Den: holder stopped, run overran.",
    "set.server.github_watch_interval":
      "GitHub watch: first interval, in seconds",
    "set.server.github_watch_interval.d":
      "How often __DEN_TITLE__'s one GitHub watcher looks at the pull requests and runs agents watch (MCP github_watch). It doubles while nothing changes, and starts again on a change. __DEN_CLI__ config github.watch_interval_seconds=60",
    "set.server.github_watch_max_interval":
      "GitHub watch: longest interval, in seconds",
    "set.server.github_watch_max_interval.d":
      "The most the GitHub watcher waits between looks while nothing changes. __DEN_CLI__ config github.watch_max_interval_seconds=300",
    "set.server.github_api_budget_floor":
      "GitHub watch: API calls kept in reserve",
    "set.server.github_api_budget_floor.d":
      "Below this many GitHub API calls left this hour, the GitHub watcher asks GitHub nothing and refuses new watches until GitHub's reset, and says so with the reset time. __DEN_CLI__ config github.api_budget_floor=500",
    "set.server.github_watches_max": "GitHub watch: watches at once",
    "set.server.github_watches_max.d":
      "How many pull requests and runs the GitHub watcher watches at once, at least, for every agent here together. When GitHub's API budget has room, it watches more. Past that, a new watch waits in a queue and starts when one finishes. __DEN_CLI__ config github.watches_max=50",
    "set.server.github_watch_stale": "GitHub watch: minutes with no progress",
    "set.server.github_watch_stale.d":
      "A watch with no progress for this many minutes ends, and its agent is told why. A check still queued or running counts as progress, up to 4 times this long with nothing changed. The bound is never shorter than twice the watch interval. A watch also ends when its pull request merges or closes, or a newer push replaces its head. __DEN_CLI__ config github.watch_stale_minutes=60",
    "set.server.github_watch_max_open": "GitHub watch: most hours open",
    "set.server.github_watch_max_open.d":
      "Any watch open this many hours ends, whatever its checks say, and its agent is told why. This catches a check that never reports. __DEN_CLI__ config github.watch_max_open_hours=24",
    "set.server.github_rerun_look":
      "GitHub watch: minutes between re-run looks",
    "set.server.github_rerun_look.d":
      "For an hour after a run's result is told, the GitHub watcher looks this often for a re-run of it, and a re-run opens the watch again. Fewer looks spend less of GitHub's hourly budget. __DEN_CLI__ config github.rerun_look_minutes=5",
    "set.server.github_retell":
      "GitHub watch: minutes before a result is told again",
    "set.server.github_retell.d":
      "When a finished watch's pull request gets no new push and no comment for this many minutes, Den tells its agent the result once more. A file watch is told again after the same time. __DEN_CLI__ config github.watch_retell_minutes=15",
    "set.server.github_retell_tries":
      "GitHub watch: tries before a re-tell gives up",
    "set.server.github_retell_tries.d":
      "Before it tells a result again, Den asks GitHub whether the pull request moved. When GitHub doesn't answer, Den tries again after the watch interval, then twice as long each time, and stops after this many tries. It never asks while GitHub's API budget is under Den's floor. __DEN_CLI__ config github.watch_retell_tries=5",
    "set.agents.git_name": "Agents' commit name",
    "set.agents.git_name.d":
      "The name on commits Den makes for the agents, such as the managed files pull requests. Empty: Den's own.",
    "set.agents.git_email": "Agents' commit email",
    "set.agents.git_email.d":
      "The no-reply email on commits Den makes for the agents. Never a person's own address. Empty: Den's own.",
    "ap.do.persona_hub_allow":
      "Let the Hub persona {name} (v{version}) use its own mode and commands",
    "crit.k.persona_hub_allow": "Allow a Hub persona's mode and commands",
    "ap.det.persona_hub_allow.persona":
      "Persona: {name}, version {version}, from Hub",
    "ap.det.persona_hub_allow.mode": "Mode: {mode}",
    "ap.det.persona_hub_allow.commands":
      "Commands it runs without asking: {commands}",
    "ap.det.persona_hub_allow.runtime":
      "Runtime Den can't hold to a mode: {runtime}",
    "ap.det.persona_hub_allow.then":
      "Agents on this version get them at their next start or restart. A new version asks again.",
    "pe.whatHub":
      "The instructions an agent works by. Personas from Hub are your company's. Edit them in Hub.",
    "pe.f.label": "Show",
    "pe.f.all": "All",
    "pe.f.hub": "From Hub",
    "pe.f.den": "In this Den",
    "pe.den": "In this Den",
    "pe.den.only": "Only this Den has these.",
    "pe.agents.none": "no agents",
    "pe.agents.one": "1 agent",
    "pe.agents.n": "{n} agents",
    "pe.hub.from": "From Hub",
    "pe.hub.fromAt": "From Hub · {company}",
    "pe.hub.unlinked":
      "Link this Den to your company's Hub to use the personas shared there.",
    "pe.hub.link": "Link to Hub",
    "pe.hub.readAt": "Read {ago}",
    "pe.hub.readNow": "Read now",
    "pe.hub.never": "Not read yet.",
    "pe.hub.tryAgain": "Try again",
    "pe.hub.unreachable":
      "Hub can't be reached. Showing the copy from {ago}, and agents can still use it.",
    "pe.hub.unreachableNever":
      "Hub can't be reached, and nothing has been read yet. Check the Hub link, then try again.",
    "pe.hub.rejected":
      "Hub no longer accepts this Den. Connect again in Settings, Hub.",
    "pe.hub.noSupport": "This Hub doesn't offer personas to this Den yet.",
    "pe.hub.empty": "Nobody has shared a persona with you yet.",
    "pe.hub.new": "New persona in Hub",
    "pe.hub.open": "Open in Hub",
    "pe.hub.onlyYou": "Only you",
    "pe.hub.team": "Chosen people",
    "pe.hub.everyone": "Everyone",
    "pe.hub.everyoneAt": "Everyone at {company}",
    "pe.hub.by": "by {who}",
    "pe.hub.byYou": "by you",
    "pe.hub.allow": "Allow…",
    "pe.hub.waits": "Waits for your Allow: {what}",
    "pe.hub.allowed": "Allowed: {what}",
    "pe.copy.ok": "Copy to Hub",
    "pe.copy.title": "Copy {n} to Hub?",
    "pe.copy.body":
      "Hub gets its name, description, role and instructions, as a persona only you can see. Share it in Hub. Its mode and commands stay here.",
    "pe.copy.done":
      "{n} is in Hub now. Only you see it until you share it there.",
    "pe.copy.persona_exists":
      "You already have a persona with this name in Hub. Edit that one in Hub, or duplicate this one under another name.",
    "pe.copy.persona_forbidden":
      "Hub won't let you add personas. Ask an admin of your company on Hub.",
    "pe.copy.persona_invalid":
      "Hub refused the persona's {field}. Shorten or change it, then copy again.",
    "pe.copy.hub_unlinked":
      "This Den isn't linked to a Hub. Link it in Settings, Hub.",
    "pe.copy.hub_rejected":
      "Hub no longer accepts this Den. Connect again in Settings, Hub.",
    "pe.copy.hub_no_personas":
      "This Hub can't take personas yet. Try again after Hub is updated.",
    "pe.copy.hub_unreachable":
      "Hub couldn't be reached, so nothing was copied. Try again.",
    "bell.m.trainStopped": "The release train stopped at {step} ({code}).",
    "bell.m.trainStoppedAgent":
      "{name}: The release train stopped at {step} ({code}).",
    "bell.m.quarantineExpiring":
      "A test set aside as flaky expires on {expires}: {file}",
    "bell.m.quarantineExpiringAgent":
      "{name}: A test set aside as flaky expires on {expires}: {file}",
    "bell.m.deliveryGone.agent_removed":
      "Not delivered to {name}: it was removed. Messages: {n}",
    "bell.m.deliveryGone.no_agent":
      "Not delivered to {name}: this Den has no such agent. Messages: {n}",
    "ag.chip.ended": "ended by Den",
    "ag.lose.title": "Remove and lose saved work?",
    "ag.keep.item": "Keep running",
    "ag.keep.off": "Let it end with its pull request",
    "ag.keep.tag": "stays: {why}",
    "ag.keep.why.marked": "marked by a person",
    "ag.keep.why.handoff": "handoff not finished",
    "ag.keep.why.message": "a message to deliver",
    "ag.keep.why.question": "a question to you",
    "ag.keep.why.watch": "a watch not finished",
    "ag.keep.why.work": "changes not merged",
    "ag.keep.why.unreadable": "Den can't check for saved work",
    "bell.resume": "Resume",
    "bell.m.workerEnded": "{name} was ended: its pull requests are merged or closed ({prs})",
    "busy.agResW": "Resuming {id}…",
    "busy.agResS": "Done: {id} resumed.",
    "busy.agResF": "Couldn't resume {id}.",
    "ag.why.prDone": "ended: its pull requests are merged or closed ({prs})",
    "pj.poc.title": "Point of contact",
    "pj.poc.session": "conversation {n}",
    "pj.poc.running": "running",
    "pj.poc.stopped": "stopped",
    "pj.poc.always": "always answers under this name",
    "pj.poc.message": "Message",
    "pj.poc.change": "Change",
    "pj.poc.none": "No point of contact yet",
    "pj.poc.hint": "One per project. Only standing agents can be picked.",
    "pj.poc.current": "current conversation",
    "pj.poc.reach":
      "Messages sent to this name reach whichever conversation is running.",
    "pj.poc.send": "Send",
    "ag.by.standing": "Standing",
    "ag.standing.title": "Standing",
    "ag.standing.workers": "Workers",
    "ag.standing.poc": "point of contact",
    "ag.standing.session": "{n} conversation",
    "ag.standing.sessions": "{n} conversations",
    "ag.standing.current": "Conversation {n}: current",
    "ag.standing.ended": "Conversation {n}: ended ({why})",
    "ag.standing.endedKept": "Conversation {n}: ended ({why}), handoff kept",
    "ag.end.compactions": "compactions",
    "ag.end.pr-merged": "its pull request merged",
    "ag.end.context": "context passed the size limit",
    "ag.end.daily": "daily rotation hour",
    "ag.end.manual": "relaunched by hand",
    "ag.end.resume_failed": "the conversation couldn't resume",
    "ag.end.start": "started again",
    "ag.end.fresh": "started fresh",
    "ag.end.rotation": "rotated",
    "ag.end.bring-in": "brought in",
    "ag.why.poc": "Point of contact",
    "ag.why.lead": "{group} lead",
    "ag.why.member": "Group member ({role})",
    "ag.why.inGroup": "{group} member",
    "ag.why.persona": "Standing persona",
  };
})((window.denMessages = window.denMessages || {}));

(function (m) {
  Object.assign(m.en, {
    "bell.m.hubFollowed":
      "Hub moved to {url}",
    "bell.m.hubFollowBadAddress":
      "Hub gave a new address that isn't a plain https address ({url}). Den keeps using the old address.",
    "bell.m.hubFollowNoChallenge":
      "Hub gave no proof to check its new address with ({url}). Den keeps using the old address.",
    "bell.m.hubFollowUnproven":
      "The new address didn't prove it's the same Hub ({url}). Den keeps using the old address.",
    "bell.m.hubFollowMovedBack":
      "Hub named an address it moved away from in the last day ({url}). Den keeps using the old address.",
    "bell.m.hubFollowNotSaved":
      "Den couldn't save Hub's new address ({url}). Den keeps using the old address.",
  });
})(window.denMessages);

(function (m) {
  Object.assign(m.en, {
    "set.server.pin_commit": "Commit __DEN_TITLE__'s own updates",
    "set.server.pin_commit.d":
      "After __DEN_TITLE__ updates itself, what happens to the new version pin. Push it: __DEN_TITLE__ commits and pushes it. Pull request: it goes on its own branch for you to review. Off: an agent or you commit it.",
    "set.server.pin_commit.o.push": "Push it",
    "set.server.pin_commit.o.pr": "Pull request",
    "set.server.pin_commit.o.off": "Off",
    "set.server.pin_commit.find": "pin update commit",
    "set.server.ready_probe": "Readiness check, in seconds",
    "set.server.ready_probe.d":
      "How long one check that __DEN_TITLE__ is up waits for its answer. A busy machine answers late; a late answer still counts. __DEN_CLI__ config web.ready_probe_seconds=10",
    "set.server.tools_probe": "Den tools' check of this install, in seconds",
    "set.server.tools_probe.d":
      "How long an agent's Den tools wait for __DEN_TITLE__ to say it is this install before a call is refused. A busy __DEN_TITLE__ answers late; a late answer still counts. The next call checks again. __DEN_CLI__ config web.tools_probe_seconds=30",
    "set.server.address_check_timeout": "Address check wait",
    "set.server.address_check_timeout.d":
      "How long __DEN_TITLE__ waits for an address to answer when it checks that the address reaches this __DEN_TITLE__, before it prints or opens it. __DEN_CLI__ config web.address_check_timeout_seconds=5",
    "set.server.edge_publish_addresses": "Proxy addresses",
    "set.server.edge_publish_addresses.d":
      "Comma-separated IP addresses the proxy publishes its ports on, for example 127.0.0.1, 100.64.0.5. IPv6 goes in brackets: [::1]. Keep 127.0.0.1 to open it on this machine. Empty: every address. Takes effect at the next __DEN_CLI__ edge up.",
    "set.ui.isSet": "set",
    "op.field": "Token (ops_…)",
    "op.removeTitle": "Remove the 1Password token?",
    "ag.grp.other": "Other groups ({n})",
    "op.removeBody": "Agents started from now on can't read 1Password.",
    "gh.field": "Token (ghp_… or github_pat_…)",
    "gh.removeTitle": "Remove the GitHub token?",
    "gh.removeBody":
      "Agents started from now on work as you on GitHub again.",
    "gh.err.write":
      "Den couldn't write the token file on this machine. Check that the disk isn't full, then save again.",
    "gh.err.token":
      "That doesn't look like a token. Paste the whole token on one line.",
    "gh.err.person":
      "Only a person can change this. Open Settings in your own browser.",
    "gh.err.other": "Check that Den is running, then try again.",
    "set.cli.github_token": "GitHub token for agents",
    "set.cli.github_token.d":
      "A GitHub token that agents get when they start, so gh and git work as whoever the token belongs to (a machine login, not you). Saved on this machine in a file only you can read. It is never shown.",
    "ag.pin": "Pin to top",
    "ag.unpin": "Unpin",
    "ag.pinned": "{id} pinned",
    "ag.unpinned": "{id} unpinned",
    "ag.band.pinned": "Pinned",
    "ag.band.mine": "Everyone else, in your order",
    "ag.by.mine": "My order",
    "ag.hint.pin": "Alt + P pins or unpins an agent.",
    "set.agents.pins": "Pinned agents",
    "set.agents.pins.d": "Agents you pinned stay on top of the Agents list.",
    "set.agents.pins.n": "{n} pinned by you",
    "set.agents.pins.clear": "Unpin all",
    "set.agents.my_order": "My order",
    "set.agents.my_order.d": "Set by dragging on the Agents page.",
    "set.agents.my_order.clear": "Reset my order",
    "set.agents.list_view":
      "Agents list view",
    "set.agents.list_view.d":
      "Need puts agents that want you first, Project groups them by project, My order keeps the order you set. Pinned agents stay on top in all three.",
    "set.agents.list_view.o.need":
      "Need",
    "set.agents.list_view.o.project":
      "Project",
    "set.agents.list_view.o.mine":
      "My order",
    "ag.markSeen": "Mark all seen",
    "ag.markedSeen": "{n} finished agents marked seen",
    "ag.markedSeen.one": "{n} finished agent marked seen",
    "ag.import": "Import…",
    "ag.full": "Full window",
    "ag.fullTip": "Full window (F)",
    "ag.fullExit": "Exit full window",
    "ag.fullExitTip": "Exit full window (Esc)",
    "ag.startMore": "More ways to start an agent",
    "set.agents.hub_delivery_max_queue_days": "Hub items kept for",
    "set.agents.hub_delivery_max_queue_days.d":
      "How many days Den keeps a Hub comment or message waiting for an agent that can't take it yet (stopped, busy, or asking you something): 1 to 365. After that Den drops it and tells you it wasn't delivered. The clock restarts when Den restarts. __DEN_CLI__ config hub.delivery_max_queue_days=7",
    "set.access.local_reads_need_proof":
      "Reading from this machine needs sign-in",
    "set.access.local_reads_need_proof.d":
      "Off, anything on this machine can read Den's pages without signing in, containers included. On, reading needs your sign-in or an agent's own token, so open Den at its https address.",
    "keep.gap.store":
      "The always-on service can't open {store}'s token in the login keychain. Keep that token in a file, or turn this off.",
    "keep.gap.gh":
      "The always-on service can't open gh's token in the login keychain. Run gh auth login --insecure-storage, or turn this off.",
    "keep.keyring":
      "{store} keeps its token in the login keychain, and the always-on service can't open that. Turn off Keep agents running after logout, then save the sign-in token again.",
    "keep.keyring.store": "The secrets store",
    "set.ui.maint.me": "You maintain this __DEN_TITLE__'s version",
    "set.ui.maint.by": "Maintained by @{login}",
    "set.ui.maint.none": "Nobody maintains this __DEN_TITLE__'s version",
    "ap.det.den_restart.pull":
      "Den first takes the distribution's newest settings (fast-forward only).",
    "bell.m.teamMoved": "{who} moved this __DEN_TITLE__ to {v}",
    "bell.m.teamMovedAsk":
      "{who} moved this __DEN_TITLE__ to {v}. Allow the update when it suits you",
    "bell.m.settingsChanged":
      "{who} changed this __DEN_TITLE__'s settings; __DEN_TITLE__ needs a restart",
    "bell.m.settingsBlocked":
      "{who} changed this __DEN_TITLE__'s settings, but __DEN_TITLE__ couldn't take them: {why}",
  });
})(window.denMessages);

(function (m) {
  Object.assign(m.en, {
    "set.server.team_version": "When the maintainer moves this __DEN_TITLE__ to a new version",
    "set.server.team_version.d":
      "Notify me: the bell says so, and you update when you like. Ask, then update: __DEN_TITLE__ asks first, then updates and restarts between your agent's turns. Update by itself: it updates and restarts between your agent's turns. Off: nothing happens. A maintainer's __DEN_TITLE__ follows npm, not this.",
    "set.server.team_version.o.notify": "Notify me",
    "set.server.team_version.o.ask": "Ask, then update",
    "set.server.team_version.o.auto": "Update by itself",
    "set.server.team_version.o.off": "Off",
    "set.server.team_version.find": "update maintainer version follow",
    "set.server.maintainer": "Who maintains this __DEN_TITLE__'s version",
    "set.server.maintainer.d":
      "One person moves the version for everyone: their __DEN_TITLE__ watches npm and commits the pin, and every other __DEN_TITLE__ follows it. To hand over, change who is named in a pull request.",
    "set.server.maintainer.find": "maintainer maintained version lead follow",
    "set.server.login_env": "Commands use your shell profile",
    "set.server.login_env.d":
      "On, the commands __DEN_TITLE__ runs get your login shell's environment, also when it runs in the background. __DEN_CLI__ config services.login_env=true",
    "set.server.login_env_skip": "Variables never taken from your shell",
    "set.server.login_env_skip.d":
      "Comma-separated names that commands never get from your shell profile. __DEN_CLI__ config services.login_env_skip=NAME,OTHER",
    "set.server.login_env_read": "Read your shell profile again",
    "set.server.login_env_read.d":
      "__DEN_TITLE__ reads it when it starts. Read it again after you change a variable.",
    "loginEnv.read": "Read it again",
    "loginEnv.ok": "Read.",
    "loginEnv.off": "Off.",
    "loginEnv.failed": "Not read. Doctor says why.",
  });
})(window.denMessages);

(function (m) {
  Object.assign(m.en, {
    "set.notifications.dialog_minutes": "Stuck on a dialog after, in minutes",
    "set.notifications.dialog_minutes.d":
      "An agent stopped on a choice only you can make, with no turn for this long, shows in the bell.",
    "bell.screen": "Screen",
    "bell.m.stuckDialog": "{name} needs you: {line}",
    "bell.m.stuckDialogs": "{n} agents need you",
    "err.signin.whereAway":
      "On {host}, or over ssh to it, run this. Then open the link it prints here, in this browser.",
    "err.signin.sshFirst": "Not at {host}? Connect to it first:",
    "err.signin.code.too_many_requests":
      "Too many sign-in requests from this address. Wait a minute, then try again.",
    "err.signin.code.too_many_waiting":
      "Too many devices are waiting to be approved. Wait a few minutes, then try again.",
    "err.signin.codeLabel": "Sign-in code",
    "err.signin.codeProgress": "{n} of {total} typed",
    "err.signin.codeChecking": "Checking…",
    "ap.title": "{agent} wants to:",
    "ap.agent": "The {name} agent",
    "ap.noAgent": "Something on this machine (no agent identity)",
    "ap.noAgentWarn": "If you didn't ask an agent to do this, Deny.",
    "ap.signin.title": "Something is waiting for your approval.",
    "ap.signin": "Sign in on this browser to see it and approve it.",
    "ap.signin.btn": "Sign in",
    "pair.title": "Allow this computer?",
    "pair.what": "{device} {client} wants to sign in to Den.",
    "pair.aDevice": "A browser",
    "pair.local": "on this computer, via localhost",
    "pair.help":
      "Typing it proves you are at that computer. Allow only a computer you are signing in yourself.",
    "pair.allow": "Allow",
    "pair.allowed": "That computer is signed in.",
    "pair.ended":
      "That request has ended: that computer closed its page or is already signed in. Nothing was allowed.",
    "pair.expired": "That code expired. Nothing was allowed.",
    "pair.close": "Close",
    "pair.from": "From {client}, asking for {host}, at {time}.",
    "pair.fromNamed":
      "From {client} (it calls itself {name}), asking for {host}, at {time}.",
    "pair.unexpected":
      "If you didn't just try to sign in on another computer, Deny.",
    "pair.codeLabel": "Type the code that computer shows",
    "pair.age": "Asked {n} min ago.",
    "pair.ageNow": "Asked just now.",
    "pair.fromLogin": "From the web login run at {time}.",
    "pair.wrong":
      "That code doesn't match the one on that computer's screen. Check it and type it again.",
    "pair.busy": "Too many tries. Wait a minute and try again.",
    "ap.do.workspace_create": 'Create the project "{name}"',
    "ap.do.repo_add": 'Add the repo at {path} to project "{workspace}"',
    "ap.do.repo_add.new":
      'Add the repo at {path} to a new project "{workspace}"',
    "ap.do.service_try": "Start {service}",
    "ap.do.den_restart": "Restart Den ({reason})",
    "ap.do.den_update": "Update Den to {version} ({reason})",
    "ap.do.hub_connect": "Set Hub's address to {url}",
    "ap.do.hub_connect.clear": "Clear Hub's address",
    "pair.fromUnseen": "Asking for {host}, at {time}.",
    "pair.fromUnseenNamed":
      "It calls itself {name}, asking for {host}, at {time}.",
  });
})(window.denMessages);
