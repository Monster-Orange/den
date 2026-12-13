export const GITHUB_TOKEN_ENV = "GH_TOKEN";
export const AGENT_GITHUB_TOKEN_ENV = "DEN_AGENT_GH_TOKEN";
export const NO_GITHUB_TOKEN = "den-agents-github-token-unavailable";

export const PERSON_SSH_ENV = "DEN_PERSON_SSH_COMMAND";

const HOST = "https://github.com";
const GIST = "https://gist.github.com";
const REFUSED_PREFIX = "den-needs-git-2.46-for-github://";
const REFUSED_HEADER = `Authorization: Basic ${Buffer.from("den-agents-refused:x").toString("base64")}`;

const VALUE = `"$${AGENT_GITHUB_TOKEN_ENV}"`;
const HELPER = [
  '!f() { test "$1" = get || return 0;',
  `if test -z ${VALUE} || test ${VALUE} = ${NO_GITHUB_TOKEN};`,
  `then echo "den: the agents' GitHub token (agents.github.token) can't be read, so nothing is sent to github.com" >&2; echo quit=1;`,
  `else echo username=x-access-token; echo "password=$${AGENT_GITHUB_TOKEN_ENV}"; fi; }; f`,
].join(" ");

const IS_GITHUB = "'^hostname ((ssh|gist)[.])?github[.]com[.]?$'";

export const GITHUB_SSH_GUARD = [
  "f() {",
  `c=\${${PERSON_SSH_ENV}:-$(git config --get core.sshCommand)};`,
  `test -n "$c" || { test -n "$GIT_SSH" && c='"$GIT_SSH"'; } || c=ssh;`,
  `if { ssh -G "$@"; eval "$c -G \\"\\$@\\""; } </dev/null 2>/dev/null | grep -qiE ${IS_GITHUB};`,
  "then echo 'den: agents reach GitHub over https with their own token, so SSH to GitHub is off for them. If your git config rewrites https://github.com/ to SSH (url insteadOf or pushInsteadOf), remove that line' >&2; return 128;",
  'fi; eval "$c \\"\\$@\\""; }; f',
].join(" ");

const REWRITES: [string, string[]][] = [
  [
    `${HOST}/`,
    [
      "git@github.com:",
      "github.com:",
      "ssh://git@github.com/",
      "ssh://github.com/",
      "ssh://git@github.com:22/",
      "ssh://git@ssh.github.com:443/",
      "git+ssh://git@github.com/",
      "http://github.com/",
    ],
  ],
  [`${GIST}/`, ["git@gist.github.com:", "ssh://git@gist.github.com/"]],
];

export function githubGitPairs(refuseHttps = false): [string, string][] {
  return [
    ...[HOST, GIST].flatMap((h): [string, string][] => [
      [`credential.${h}.helper`, ""],
      [`credential.${h}.helper`, HELPER],
      [`http.${h}/.extraheader`, ""],
      ...(refuseHttps
        ? [[`http.${h}/.extraheader`, REFUSED_HEADER] as [string, string]]
        : []),
      [`http.${h}/.proactiveAuth`, "basic"],
      [`http.${h}/.emptyAuth`, "false"],
    ]),
    ...REWRITES.flatMap(([to, froms]) =>
      (refuseHttps ? [to, ...froms] : froms).map((from): [string, string] => [
        `url.${refuseHttps ? REFUSED_PREFIX : to}.insteadOf`,
        from,
      ]),
    ),
  ];
}

export function githubAgentEnv(
  token: string,
  personSsh?: string,
): Record<string, string> {
  return {
    [GITHUB_TOKEN_ENV]: token,
    [AGENT_GITHUB_TOKEN_ENV]: token,
    GITHUB_TOKEN: token,
    GIT_SSH_COMMAND: GITHUB_SSH_GUARD,
    GIT_SSH_VARIANT: "ssh",
    ...(personSsh && personSsh !== GITHUB_SSH_GUARD
      ? { [PERSON_SSH_ENV]: personSsh }
      : {}),
  };
}

const quoted = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`;

export function githubShellLines(own: readonly string[]): string[] {
  if (!own.includes(AGENT_GITHUB_TOKEN_ENV)) return [];
  const mine = `"\${${AGENT_GITHUB_TOKEN_ENV}:-${NO_GITHUB_TOKEN}}"`;
  return [
    `export ${GITHUB_TOKEN_ENV}=${mine}`,
    `export GITHUB_TOKEN=${mine}`,
    `case "\${GIT_SSH_COMMAND-}" in ''|'f() {'*) ;; *) export ${PERSON_SSH_ENV}="$GIT_SSH_COMMAND" ;; esac`,
    `export GIT_SSH_COMMAND=${quoted(GITHUB_SSH_GUARD)}`,
    "export GIT_SSH_VARIANT=ssh",
  ];
}
