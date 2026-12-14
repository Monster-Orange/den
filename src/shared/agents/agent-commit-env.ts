import * as fs from "fs";
import * as path from "path";
import { writeFileAtomic } from "../atomic-write.js";
import { readAgentGithubFile } from "../../secrets/agent-github.js";
import { userConfigPath } from "../den-config.js";
import {
  AGENT_SIGNING_DIR,
  agentGitEnv,
  agentGitIdentity,
  gitSigningBlock,
  resolveAgentSigning,
  signingReadFiles,
  type AgentGitBlock,
  type AgentGitSettings,
  type AgentSigning,
} from "./git-signing.js";

export const AGENT_KEY_REFUSED = "agent_unknown_signing_key";
export const AGENT_SIGN_GUARD = "sign-guard.sh";
export const AGENT_SIGN_GUARD_X509 = "sign-guard-x509.sh";

const GUARD = `#!/bin/sh
sign= key= prev=
for a in "$@"; do
  if [ "$prev" = -Y ] && [ "$a" = sign ]; then sign=ssh; fi
  if [ "$prev" = -f ]; then key=$a; fi
  case "$a" in -bsau|--detach-sign) sign=gpg ;; esac
  prev=$a
done
refuse() {
  echo "den: ${AGENT_KEY_REFUSED}: an agent signs only with the agents' key" >&2
  exit 1
}
case "$sign" in
gpg) refuse ;;
ssh)
  if [ -z "$DEN_AGENT_SIGN_FILE" ] || [ "$key" != "$DEN_AGENT_SIGN_FILE" ]; then
    pub=$key
    if [ -f "$key.pub" ]; then pub="$key.pub"; fi
    got=$(awk 'NR==1{print $2}' "$pub" 2>/dev/null)
    [ -n "$DEN_AGENT_SIGN_PUB" ] && [ "$got" = "$DEN_AGENT_SIGN_PUB" ] || refuse
  fi ;;
esac
case "$1" in -Y) exec ssh-keygen "$@" ;; esac
case "$0" in *-x509.sh) exec gpgsm "$@" ;; esac
exec gpg "$@"
`;

export interface AgentCommitInput {
  signing: AgentGitSettings | undefined;
  pairs: readonly [string, string][];
  guardDir: string;
  off?: true;
  name?: string;
  email?: string;
}

function publicBlob(key: string): string {
  try {
    return fs.readFileSync(`${key}.pub`, "utf8").trim().split(/\s+/)[1] ?? "";
  } catch {
    return "";
  }
}

function guardIn(dir: string, name: string): string {
  const file = path.join(dir, name);
  let has = "";
  try {
    has = fs.readFileSync(file, "utf8");
  } catch (e) {
    void e;
  }
  if (has !== GUARD) writeFileAtomic(file, GUARD, { mode: 0o755 });
  return file;
}

export function agentCommitEnv(i: AgentCommitInput): Record<string, string> {
  const who = agentGitIdentity({ name: i.name, email: i.email });
  const pairs: [string, string][] = [
    ...i.pairs,
    ["user.name", who.name],
    ["user.email", who.email],
  ];
  const env: Record<string, string> = {
    GIT_AUTHOR_NAME: who.name,
    GIT_AUTHOR_EMAIL: who.email,
    GIT_COMMITTER_NAME: who.name,
    GIT_COMMITTER_EMAIL: who.email,
  };
  const guard = guardIn(i.guardDir, AGENT_SIGN_GUARD);
  pairs.push(
    ["gpg.program", guard],
    ["gpg.ssh.program", guard],
    ["gpg.x509.program", guardIn(i.guardDir, AGENT_SIGN_GUARD_X509)],
  );
  if (i.off) pairs.push(["commit.gpgsign", "false"], ["tag.gpgsign", "false"]);
  const signing = i.off ? undefined : i.signing;
  env.DEN_AGENT_SIGN_FILE = signing?.signingKey ?? "";
  env.DEN_AGENT_SIGN_PUB = signing ? publicBlob(signing.signingKey) : "";
  return { ...agentGitEnv(signing, pairs), ...env };
}

export interface AgentCommitSources {
  agentsConfig: () => { git?: AgentGitBlock };
  userConfigFile: () => string;
  stateDir: () => string;
  env: NodeJS.ProcessEnv;
  agentSigning?: (cwd: string, agentId?: string) => AgentSigning | undefined;
}

export function agentGitBlockInForce(
  git: AgentGitBlock | undefined,
  userConfigFile: string = userConfigPath(),
  agentId?: string,
): AgentGitBlock {
  const g = readAgentGithubFile(userConfigFile, agentId);
  try {
    const set = gitSigningBlock({
      name: g.name,
      email: g.email,
      signing_key: g.signingKey,
    });
    return { ...git, ...set };
  } catch (e) {
    throw new Error(
      (e as Error).message.replace("agents.git", "agents.github"),
    );
  }
}

export function agentCommitDeps(d: AgentCommitSources) {
  const block = (agentId?: string) =>
    agentGitBlockInForce(d.agentsConfig().git, d.userConfigFile(), agentId);
  return {
    signingReadFiles: (agentId?: string) => signingReadFiles(block(agentId)),
    agentSigning:
      d.agentSigning ??
      ((cwd: string, agentId?: string): AgentSigning | undefined =>
        resolveAgentSigning({
          git: block(agentId),
          stateDir: d.stateDir(),
          cwd,
          env: d.env,
        })),
    agentCommitEnv: (
      signing: AgentGitSettings | undefined,
      pairs: readonly [string, string][],
      agentId?: string,
    ): Record<string, string> => {
      const git = block(agentId);
      return agentCommitEnv({
        signing,
        pairs,
        guardDir: path.join(d.stateDir(), AGENT_SIGNING_DIR),
        off: git.off,
        name: git.name,
        email: git.email,
      });
    },
  };
}
