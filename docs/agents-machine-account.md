# Agents as a machine account

By default agents act on GitHub as you. Give them their own account and
you can review their pull requests (GitHub doesn't let an author approve
their own), and you can see which commits are theirs.

## 1. Make the account

Sign up a separate GitHub user for the agents. Invite it to each repo they
work in, with the **Write** role. In an organisation, add it as a member or
as an outside collaborator.

## 2. Make its token

Signed in as the machine account, create a personal access token.

- Fine-grained (preferred): choose the organisation that owns the repos as
  the resource owner and select only those repos. Give **Contents** and
  **Pull requests** read and write, **Issues** read and write if agents
  file them, **Actions** read so they can read CI, and **Workflows** read
  and write only if they change files under `.github/workflows`. The
  organisation may have to approve it.
- Classic (needed if the account is only an outside collaborator, which
  can't make a fine-grained token for the organisation): the `repo` scope,
  plus `workflow` for workflow files. It reaches every repo the account
  can, so keep the account's access narrow.

## 3. Give Den the token

Settings › Secrets, **GitHub token for agents**. Den saves it in a file
only you can read and never shows it again. Agents started afterwards have
`GH_TOKEN`, and their git uses it for github.com, over https, also for a
repo whose remote is an SSH address. Your own shells, git config and `gh`
login are not touched.

## 4. Name its commits and sign them

In `config/local/user.yml`:

```yaml
agents:
  github:
    name: Acme Agents
    email: 12345+acme-agents@users.noreply.github.com
    signing_key: ~/.ssh/acme_agents
```

Use the account's `noreply` address (its Settings › Emails) so GitHub links
the commits to it. An agent can't type a passphrase, so make the key
without one, and add its public half to the machine account as a **signing
key** so the commits show as Verified:

```sh
ssh-keygen -t ed25519 -N "" -C "Acme agents" -f ~/.ssh/acme_agents
```

Signed in as the machine account: Settings › SSH and GPG keys › New SSH
key, type **Signing Key**, and paste `~/.ssh/acme_agents.pub`.

## A different account for one agent

`agents.github_agents.<agent-id>` takes the same fields as `agents.github`
(`token`, `name`, `email`, `signing_key`). A field it sets wins for that
agent; a field it leaves out comes from `agents.github`. No other agent
gets it. `<cli> doctor` warns about an id here that no agent has, such as
a typo (`agents:github:<id>`, code `unknown_agent`).

```yaml
agents:
  github:
    token: keychain:acme-agents
  github_agents:
    reviewer:
      token: keychain:acme-reviewer
      name: Acme Reviewer
      email: 67890+acme-reviewer@users.noreply.github.com
      signing_key: ~/.ssh/acme_reviewer
```

`token` is a source, never the token itself: `file:<path>`,
`keychain:<service>` or `env:<NAME>` (read by Den, not the agent). If it
can't be read, the agent still starts, and GitHub refuses it: it never
falls back to another account. Changes apply at the agent's next start.

Agents run as your operating-system user. Keep token files where their
sandbox hides them (Den's own state folder, or your keychain).

## When an agent asks

An agent can ask to set or change any of these fields, for example with the
`setting_change` tool. The change waits for your Allow. A token is only ever
given as a source (`env:`, `file:` or `keychain:`), never as the token itself.
If an agent starts and its token can't be read, its page says why.

## Check it

`den doctor` names the account agents act as, with one more row for each
agent that has its own identity, and warns when a token is refused or
can't be read.
