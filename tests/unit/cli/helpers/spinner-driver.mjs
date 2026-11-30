import { Writable } from "node:stream";

const LIMIT = 64 * 1024;
const [colsArg, ttyArg, modulePath] = process.argv.slice(2);
const { spinner } = await import(modulePath);

let out = "";
const stream = new Writable({
  write(chunk, _enc, cb) {
    out += chunk.toString();
    if (out.length > LIMIT)
      throw new Error(`unbounded output (${LIMIT}+ bytes)`);
    cb();
  },
});
stream.isTTY = ttyArg === "tty";
stream.columns = colsArg === "none" ? undefined : Number(colsArg);
let redraws = 0;
const redraw = () => {
  if (++redraws > 10_000) throw new Error("unbounded redraws (10000+)");
  return true;
};
Object.assign(stream, {
  cursorTo: redraw,
  clearLine: redraw,
  moveCursor: redraw,
});

const s = spinner("Checking service health...", stream);
s.start();
s.text = "Checking service health (2/3)...";
s.succeed("Healthy");
process.stdout.write(
  JSON.stringify({
    bytes: out.length,
    escapes: /\u001b\[/.test(out),
    spinning: s.isSpinning,
    out,
  }),
);
