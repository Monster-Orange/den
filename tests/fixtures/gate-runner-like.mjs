import { checkGateModule, checkRows } from "../../scripts/gate-shape.mjs";

function withLimit(p, ms, what) {
  if (!ms) return p;
  let timer;
  const late = new Promise((_, rej) => {
    timer = setTimeout(
      () => rej(new Error(`${what} timed out after ${ms} ms`)),
      ms,
    );
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

export async function runLikeBed(file, mod, ctx, { limitMs = 0 } = {}) {
  const shape = checkGateModule(file, mod);
  if (shape.length) return { error: "shape: " + shape.join("; ") };
  let state;
  try {
    state = await mod.setup(ctx);
    let result;
    if (mod.matrix) {
      result = [];
      for (const b of mod.matrix.browsers || ["chromium"])
        for (const w of mod.matrix.widths || [1280]) {
          Object.assign(ctx, { page: ctx.newPage(b, w), browser: b, width: w });
          result.push({
            cell: { browser: b, width: w },
            result: await withLimit(
              Promise.resolve(mod.run(ctx, state)),
              limitMs,
              `run ${b} ${w}`,
            ),
          });
        }
    } else
      result = await withLimit(
        Promise.resolve(mod.run(ctx, state)),
        limitMs,
        "run",
      );
    const rows = await mod.expect(result);
    const bad = checkRows(rows, mod.clauses);
    if (bad.length) return { error: "rows: " + bad.join("; ") };
    return { rows };
  } catch (e) {
    return { error: String(e?.stack || e) };
  } finally {
    if (typeof mod.teardown === "function") await mod.teardown(ctx, state);
  }
}
