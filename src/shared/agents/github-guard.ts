export const GITHUB_TOKEN_ENV = "GH_TOKEN";
export const AGENT_GITHUB_TOKEN_ENV = "DEN_AGENT_GH_TOKEN";
export const NO_GITHUB_TOKEN = "den-agents-github-token-unavailable";

const HOST = "https://github.com";

const VALUE = `"$${AGENT_GITHUB_TOKEN_ENV}"`;
const HELPER = [
  '!f() { test "$1" = get || return 0;',
  `if test -z ${VALUE} || test ${VALUE} = ${NO_GITHUB_TOKEN};`,
  `then echo "den: the agents' GitHub token (agents.github.token) can't be read, so nothing is sent to github.com" >&2; echo quit=1;`,
  `else echo username=x-access-token; echo "password=$${AGENT_GITHUB_TOKEN_ENV}"; fi; }; f`,
].join(" ");

export const GITHUB_SSH_GUARD = [
  "f() {",
  `if ssh -G "$@" 2>/dev/null | grep -qiE '^hostname (ssh[.])?github[.]com[.]?$';`,
  "then echo 'den: agents reach GitHub over https with their own token, so SSH to GitHub is off for them' >&2; return 128;",
  'fi; exec ssh "$@"; }; f',
].join(" ");

const SSH_FORMS = [
  "git@github.com:",
  "github.com:",
  "ssh://git@github.com/",
  "ssh://github.com/",
  "ssh://git@github.com:22/",
  "ssh://git@ssh.github.com:443/",
  "git+ssh://git@github.com/",
];

export function githubGitPairs(): [string, string][] {
  return [
    [`credential.${HOST}.helper`, ""],
    [`credential.${HOST}.helper`, HELPER],
    [`http.${HOST}/.extraheader`, ""],
    ...SSH_FORMS.map((f): [string, string] => [`url.${HOST}/.insteadOf`, f]),
  ];
}

export function githubAgentEnv(token: string): Record<string, string> {
  return {
    [GITHUB_TOKEN_ENV]: token,
    [AGENT_GITHUB_TOKEN_ENV]: token,
    GITHUB_TOKEN: "",
    GIT_SSH_COMMAND: GITHUB_SSH_GUARD,
    GIT_SSH_VARIANT: "ssh",
  };
}

const quoted = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`;

export function githubShellLines(own: readonly string[]): string[] {
  if (!own.includes(AGENT_GITHUB_TOKEN_ENV)) return [];
  return [
    `export ${GITHUB_TOKEN_ENV}="\${${AGENT_GITHUB_TOKEN_ENV}-}"`,
    "unset GITHUB_TOKEN",
    `export GIT_SSH_COMMAND=${quoted(GITHUB_SSH_GUARD)}`,
    "export GIT_SSH_VARIANT=ssh",
  ];
}
