import { GateStore } from "../../../src/gate/store.js";
const at = Number(process.env.GATE_RACE_AT ?? 0);
while (Date.now() < at) {
  /* empty */
}
const e = new GateStore().ask({
  kind: "browser",
  who: `child ${process.pid}`,
  label: "race",
  pid: process.pid,
  estimateMin: 5,
});
process.stdout.write(`${e.grantedAt ? "granted" : "waiting"}\n`);
setInterval(() => {}, 1000);
