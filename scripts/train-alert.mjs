import { spawnSync } from "node:child_process";

const WAIT_MS = 30_000;

const clip = (v) => String(v).slice(0, 200);

function postArgs({ step, code, entry }) {
  const day = new Date().toISOString().slice(0, 10);
  const [title, fields, dedupe] = entry
    ? [
        "bell.m.quarantineExpiring",
        { file: entry.file, expires: entry.expires },
        `quarantine:${entry.expires}:${entry.file}`,
      ]
    : ["bell.m.trainStopped", { step, code }, `train:${day}:${step}:${code}`];
  return [
    "notifications",
    "post",
    "--kind",
    "decision",
    "--title",
    title,
    ...Object.entries(fields).flatMap(([k, v]) => [
      "--field",
      `${k}=${clip(v)}`,
    ]),
    "--dedupe",
    clip(dedupe),
  ];
}

export function raise(alert, env = process.env) {
  const cmd = env.DEN_TRAIN_ALERT_CMD;
  if (cmd) {
    spawnSync(cmd, [], {
      shell: true,
      env: {
        ...env,
        TRAIN_STEP: alert.step,
        TRAIN_CODE: alert.code,
        TRAIN_PATHS: alert.paths ?? alert.entry?.file ?? "",
      },
    });
    return;
  }
  const r = spawnSync(env.DEN_TRAIN_DEN_BIN || "den", postArgs(alert), {
    env,
    stdio: "ignore",
    timeout: WAIT_MS,
  });
  if (r.status !== 0)
    process.stderr.write(`::warning::train-bell-post-failed ${alert.code}\n`);
}
