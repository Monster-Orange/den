
const json = (method, body) => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

async function call(ctx, path, init) {
  const r = await ctx.fetch(path, init);
  let body = r?.body;
  if (typeof body === "string")
    try {
      body = JSON.parse(body);
    } catch {
      /* empty */
    }
  return { status: r?.status, body: body ?? {} };
}

export async function withFixtureProject(ctx, name, fn) {
  const made = await call(
    ctx,
    "/api/workspaces/create",
    json("POST", { name }),
  );
  if (made.status !== 200 || typeof made.body.slug !== "string")
    throw new Error(
      `couldn't make the project ${JSON.stringify(name)} as the fixture person: ${made.status} ${made.body.code ?? made.body.error ?? ""}`.trim(),
    );
  const slug = made.body.slug;
  let failed = false;
  try {
    return await fn(slug);
  } catch (e) {
    failed = true;
    throw e;
  } finally {
    const gone = await call(
      ctx,
      "/api/workspaces",
      json("DELETE", { name: slug, agents: "stop" }),
    ).catch((e) => ({ status: String(e?.message ?? e), body: {} }));
    if (gone.status !== 200 && !failed)
      // eslint-disable-next-line no-unsafe-finally
      throw new Error(
        `couldn't delete the project "${slug}" after the check: ${gone.status} ${gone.body.code ?? ""}`.trim(),
      );
  }
}
