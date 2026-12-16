export const GITHUB_TOKEN_ENV = "GH_TOKEN";
export const AGENT_GITHUB_TOKEN_ENV = "DEN_AGENT_GH_TOKEN";
export const NO_GITHUB_TOKEN = "den-agents-github-token-unavailable";

export const PERSON_SSH_ENV = "DEN_PERSON_SSH_COMMAND";

const HOST = "https://github.com";
const GIST = "https://gist.github.com";
const BASIC = "Authorization: Basic ";
const LOGIN = "x-access-token:";

const header = (token: string) =>
  `${BASIC}${Buffer.from(`${LOGIN}${token}`).toString("base64")}`;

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
      "http://www.github.com/",
      "https://www.github.com/",
    ],
  ],
  [`${GIST}/`, ["git@gist.github.com:", "ssh://git@gist.github.com/"]],
];

export function githubGitPairs(token: string): [string, string][] {
  return [
    ...[HOST, GIST].flatMap((h): [string, string][] => [
      [`credential.${h}.helper`, ""],
      [`credential.${h}.helper`, HELPER],
      [`http.${h}/.extraheader`, ""],
      [`http.${h}/.extraheader`, header(token)],
      [`http.${h}/.proactiveAuth`, "basic"],
      [`http.${h}/.emptyAuth`, "false"],
      [`http.${h}/.followRedirects`, "false"],
    ]),
    ...REWRITES.flatMap(([to, froms]) =>
      froms.map((from): [string, string] => [`url.${to}.insteadOf`, from]),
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

const MINE = `"\${${AGENT_GITHUB_TOKEN_ENV}:-${NO_GITHUB_TOKEN}}"`;

export function githubHeaderLine(
  name: string,
  value: string,
): string | undefined {
  return value.startsWith(BASIC)
    ? `export ${name}="${BASIC}$(printf '${LOGIN}%s' ${MINE} | base64 | tr -d '\\n')"`
    : undefined;
}

export function githubShellLines(own: readonly string[]): string[] {
  if (!own.includes(AGENT_GITHUB_TOKEN_ENV)) return [];
  return [
    `export ${GITHUB_TOKEN_ENV}=${MINE}`,
    `export GITHUB_TOKEN=${MINE}`,
    `case "\${GIT_SSH_COMMAND-}" in ''|'f() {'*) ;; *) export ${PERSON_SSH_ENV}="$GIT_SSH_COMMAND" ;; esac`,
    `export GIT_SSH_COMMAND=${quoted(GITHUB_SSH_GUARD)}`,
    "export GIT_SSH_VARIANT=ssh",
  ];
}
