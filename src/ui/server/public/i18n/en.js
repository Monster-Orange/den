(function (m) {
  m.en = {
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
  };
})((window.denMessages = window.denMessages || {}));
