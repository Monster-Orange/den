export const issue = 542;
export const clauses = [
  "with no session or token, a write on this machine is asked to sign in (401)",
  "with no session or token, a GET that runs a command is asked to sign in (401)",
  "with no session or token, a plain read still answers",
  "the signed-in person still lists repos and reads settings",
  "with no session, a page on this machine opens to look: the page is served, and the session says signed out, the case the shell shows its one line and Sign in for",
  "a browser from beyond this machine with no session gets the sign-in page, and it starts no sign-in request until asked",
];
export const matrix = { browsers: ["chromium"], widths: [1280] };
export const timeoutMs = 90000;

const SIGNED_OUT_SUB = "This browser isn't signed in";

async function bare(ctx, path, method = "GET") {
  if (!ctx.hostUrl) return { status: 0, code: "no-host-url" };
  try {
    const r = await fetch(new URL(path, ctx.hostUrl), {
      method,
      redirect: "manual",
      headers: method === "GET" ? {} : { "content-type": "application/json" },
      ...(method === "GET" ? {} : { body: "{}" }),
    });
    let code = "";
    try {
      code = String((await r.json())?.code ?? "");
    } catch {
      /* empty */
    }
    return { status: r.status, code };
  } catch (e) {
    return { status: 0, code: String(e?.message ?? e).slice(0, 80) };
  }
}

async function lookPage(ctx) {
  if (!ctx.hostUrl) return { status: 0 };
  try {
    const r = await fetch(new URL("/", ctx.hostUrl), { redirect: "manual" });
    const html = await r.text().catch(() => "");
    return {
      status: r.status,
      shell:
        /<script src="(?:\/page-frame\/ui)?\/shell\.js(\?v=[^"]*)?"><\/script>/.test(
          html,
        ),
      apiOff: html.includes('data-api-off="1"'),
      signin: html.includes("signin_required"),
    };
  } catch (e) {
    return { status: 0, error: String(e?.message ?? e).slice(0, 80) };
  }
}

async function session(ctx) {
  if (!ctx.hostUrl) return { status: 0 };
  try {
    const u = new URL("/api/session", ctx.hostUrl);
    const r = await fetch(u, {
      headers: { "sec-fetch-site": "same-origin", referer: u.origin + "/" },
    });
    const b = await r.json().catch(() => ({}));
    return {
      status: r.status,
      signedIn: b?.signedIn,
      actor: b?.actor ?? null,
      csrf: b?.csrf ?? null,
    };
  } catch (e) {
    return { status: 0, error: String(e?.message ?? e).slice(0, 80) };
  }
}

export async function setup() {
  return {};
}

export async function run(ctx) {
  const write = await bare(ctx, "/api/session/logout", "POST");
  const runs = await bare(ctx, "/api/github/repos");
  const read = await bare(ctx, "/api/health");
  const look = await lookPage(ctx);
  const lookSession = await session(ctx);
  const signedRepos = (await ctx.fetch("/api/github/repos")).status;
  const signedSettings = (await ctx.fetch("/api/settings")).status;

  let page = { signin: false, title: false, button: false, asked: false };
  const out = await ctx.signedOut(ctx.browser, ctx.width);
  try {
    await ctx.goto(out.page, "/");
    const ms = await ctx.until(
      async () =>
        (await out.page.content()).includes(SIGNED_OUT_SUB) &&
        (await out.page.locator("#den-pair-start").count()) > 0,
      15000,
    );
    const askedMs = await ctx.until(
      async () =>
        (await out.page.locator("#den-pair-code, #den-pair-left").count()) > 0,
      3000,
    );
    page = {
      signin: (await out.page.content()).includes(SIGNED_OUT_SUB),
      title: /<title>/.test(await out.page.content()),
      button: ms !== null,
      asked: askedMs !== null,
    };
    await ctx.shotOf(out.page, "542-signed-out");
  } finally {
    await out.ctx?.close?.().catch(() => undefined);
  }
  const seen = {
    write,
    runs,
    read,
    look,
    lookSession,
    signedRepos,
    signedSettings,
    page,
  };
  ctx.log?.(`542: ${JSON.stringify(seen)}`);
  return seen;
}

export function expect(cells) {
  const r = (Array.isArray(cells) ? cells[0]?.result : cells) ?? {};
  const note = (x) => `${x?.status} ${x?.code ?? ""}`.trim();
  return [
    {
      clause: clauses[0],
      ok: r.write?.status === 401 && r.write?.code === "signin_required",
      note: `POST /api/session/logout → ${note(r.write)}`,
    },
    {
      clause: clauses[1],
      ok: r.runs?.status === 401 && r.runs?.code === "signin_required",
      note: `GET /api/github/repos → ${note(r.runs)}`,
    },
    {
      clause: clauses[2],
      ok: r.read?.status === 200,
      note: `GET /api/health → ${note(r.read)}`,
    },
    {
      clause: clauses[3],
      ok:
        r.signedRepos !== 401 &&
        r.signedRepos !== 403 &&
        r.signedSettings === 200,
      note: `signed in: repos ${r.signedRepos}, settings ${r.signedSettings}`,
    },
    {
      clause: clauses[4],
      ok:
        r.look?.status === 200 &&
        r.look?.shell === true &&
        r.look?.apiOff === false &&
        r.look?.signin === false &&
        r.lookSession?.status === 200 &&
        r.lookSession?.signedIn === false &&
        r.lookSession?.actor === null &&
        r.lookSession?.csrf === null,
      note: `GET / → ${r.look?.status}, shell ${r.look?.shell}, polls off ${r.look?.apiOff}, sign-in code ${r.look?.signin}; session ${r.lookSession?.status} signedIn ${r.lookSession?.signedIn}, actor ${r.lookSession?.actor}, csrf ${r.lookSession?.csrf === null ? "none" : "set"}`,
    },
    {
      clause: clauses[5],
      ok: !!(
        r.page?.signin &&
        r.page?.title &&
        r.page?.button &&
        r.page?.asked === false
      ),
      note: `sign-in page ${!!r.page?.signin}, button ${!!r.page?.button}, request started by itself ${!!r.page?.asked}`,
      evidence: ["542-signed-out"],
    },
  ];
}
