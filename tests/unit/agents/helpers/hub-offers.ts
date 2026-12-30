import { syncHubPersonas } from "../../../../src/hub-link/hub-personas.js";

const HUB = { url: "https://hub.example.test", token: "t" };

const row = (slug: string, draft = false, role = "reviewer") => ({
  slug,
  id: `id-${slug}`,
  version: 1,
  name: slug,
  summary: `About ${slug}`,
  role,
  category: "engineering",
  ...(draft ? { draft: true } : {}),
});

const fakeHub = (slugs: string[], drafts: string[], role: string) =>
  (async (input: string | URL) => {
    const u = new URL(String(input));
    if (u.pathname === "/api/personas")
      return Response.json({
        personas: slugs.map((x) => row(x, drafts.includes(x), role)),
        retired: [],
      });
    const slug = u.pathname.split("/").pop() ?? "";
    return Response.json({
      ...row(slug, false, role),
      body: `${slug} from Hub`,
    });
  }) as unknown as typeof fetch;

export async function hubOffers(
  r: { stateDir: string },
  slugs: string[],
  drafts: string[] = [],
  role = "reviewer",
): Promise<void> {
  await syncHubPersonas(r.stateDir, HUB, {
    fetch: fakeHub(slugs, drafts, role),
  });
}
