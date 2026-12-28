import { t } from "./coach-base.js";

export const agentOf = (id) => String(id).slice(String(id).indexOf(":") + 1);

export function findingWords(f, th = {}) {
  const e = f?.evidence ?? {};
  const v = {
    subagent_opus: () => ({
      n: e.subagent_opus_pct,
      calls: e.subagent_calls,
      line: th.subagent_opus_pct,
    }),
    subagent_fork: () => ({ forks: e.fork_calls, calls: e.subagent_calls }),
    polling: () => ({ n: e.polls_per_day, line: th.polls_per_day }),
    no_rotation: () => ({ n: e.compactions, line: e.after }),
    denials: () => ({ n: e.denials_per_day, line: th.denials_per_day }),
    transcript_size: () => ({ n: e.transcript_mb, line: th.transcript_mb }),
    ask_r12: () => ({
      n: e.asks,
      pct: e.ask_r12_pass_pct,
      line: th.ask_r12_pass_pct,
    }),
    ask_wait: () => ({ n: e.ask_wait_min, line: th.ask_wait_min }),
    msg_repeat: () => ({ n: e.sends_repeated, line: th.sends_repeated }),
    msg_no_reply: () => ({
      n: e.sends,
      pct: e.sends ? Math.round((e.sends_no_reply / e.sends) * 100) : 0,
      line: th.sends_no_reply_pct,
    }),
    repeat_ask: () => ({ n: e.judged_yes }),
    trivial_ask: () => ({ n: e.judged_yes }),
    relay: () => ({ n: e.judged_yes }),
  }[f?.kind];
  if (!v) return null;
  return {
    title: `co.f.${f.kind}.t`,
    why: `co.f.${f.kind}.why`,
    vars: { agent: f.agent ?? agentOf(f.id), ...v() },
  };
}

export function words(f, th) {
  const w = findingWords(f, th);
  if (!w) return { title: f.title ?? f.id, why: f.proposal ?? "" };
  return { title: t(w.title, w.vars), why: t(w.why, w.vars) };
}
