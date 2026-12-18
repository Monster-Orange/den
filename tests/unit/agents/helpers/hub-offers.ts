import { syncHubPersonas } from "../../../../src/hub-link/hub-personas.js";
import type { Rig } from "./rig.js";

const HUB = { url: "https://hub.example.test", token: "t" };

const row = (slug: string, draft = false) => ({
  slug,
  id: `id-${slug}`,
  version: 1,
  name: slug,
  summary: `About ${slug}`,
  role: "reviewer",
  category: "engineering",
  ...(draft ? { draft: true } : {}),
});

const fakeHub = (slugs: string[], drafts: string[]) =>
  (async (input: string | URL) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/personas")
      return Response.json({
        personas: slugs.map((x) => row(x, drafts.includes(x))),
        retired: [],
      });
    const slug = u.pathname.split("/").pop() ?? "";
    return Response.json({ ...row(slug), body: `${slug} from Hub` });
  }) as unknown as typeof fetch;

export async function hubOffers(
  r: Rig,
  slugs: string[],
  drafts: string[] = [],
): Promise<void> {
  await syncHubPersonas(r.stateDir, HUB, { fetch: fakeHub(slugs, drafts) });
}
