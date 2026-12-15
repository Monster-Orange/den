export interface NoteMsg {
  key: string;
  vars: Record<string, string | number>;
}

const field = (v: unknown, max: number): string =>
  typeof v === "string"
    ? v
        .slice(0, max)
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    : "";

export function sharedWords(
  data: unknown,
): { msg: NoteMsg; text: string; slug: string } | null {
  const d = (data && typeof data === "object" ? data : {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
  const slug = field(d.artifact?.slug, 128);
  const actor = field(d.actor?.login, 64);
  if (!slug || !actor) return null;
  const title = field(d.artifact?.title, 200) || slug;
  const note = field((d as Record<string, unknown>).note, 1000);
  const agent = d.actor?.kind === "agent";
  const key = `bell.m.shared${agent ? "Agent" : ""}${note ? "Note" : ""}`;
  const said = `${agent ? "The agent " : ""}${actor} shared ${title} with you`;
  return {
    msg: { key, vars: { actor, title, ...(note ? { note } : {}) } },
    text: note ? `${said}: ${note}` : said,
    slug,
  };
}

export function onHub(
  link: string,
  hub: string | undefined,
): string | undefined {
  let origin = "";
  try {
    origin = hub ? new URL(hub).origin : "";
  } catch {
    origin = "";
  }
  if (!/^https:\/\//.test(origin)) return undefined;
  try {
    const u = new URL(link);
    if (u.protocol === "https:" && u.origin === origin) return link;
  } catch {
    /* empty */
  }
  return `${origin}/`;
}
