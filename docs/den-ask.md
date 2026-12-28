# Asking another Den's agent

An agent can ask the lead of a project in another Den on the same machine to do something, when that project has no Hub group. It uses the `den_ask` tool. Dens on other machines are not covered: that is a later step through Hub.

## What happens

- Each running Den writes a small file in a shared folder next to the gate's, every 15 seconds. It names the Den, its projects, each project's lead agent, whether that lead is running, and the ids of its running agents. A file that is not renewed for 60 seconds is dropped. The file holds no tokens or secrets.
- `den_ask` finds the project's lead there and drops the ask into the target Den's inbox in the same folder. A lead is an agent whose persona role is `lead` or `orchestrator`; a project with no such agent and exactly one running agent gives the ask to that one. With `agent`, the ask goes to that running agent instead, for example to answer the one that asked. With no lead and several running agents, the `no_lead` refusal lists them. Nothing goes over the network, and no Den reads another Den's own state folder.
- The target Den types the ask into that agent, marked as a request from another Den's agent. It acts with its own tools under its own Den's approval policy. The ask approves nothing, and anything held for approval still waits for that Den's person.
- That agent answers with `den_ask_reply`: `done`, `refused` or `held`. The answer is typed to the asking agent. `held` keeps the ask open, so it can still report `done` or `refused` once the Den's person has decided. After 30 minutes with no answer, the asker is told. An ask that has not reached it by then is dropped and never typed.
- Each Den keeps a log of the asks it sent, delivered, answered and refused.

## Refusal codes

`not_an_agent`, `no_such_project`, `own_den`, `ambiguous_project`, `no_lead`, `lead_not_running`, `agent_not_running`, `cannot_name_agent` (the other Den is on an older version, so only its lead can be asked), `text_too_long`. On the receiving side: `refused_by_setting`, `not_your_ask`, `unknown_ask`.

## Switching it off

A Den takes asks from other Dens unless you turn them off:

```
config agents.accept_den_asks=false
```

Use your Den's command name in front of `config`. With it off, every ask to this Den is refused with `refused_by_setting`. Turning it back on is a widening change and needs your Allow.
