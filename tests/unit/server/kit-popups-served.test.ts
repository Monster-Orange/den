import { describe, expect, it } from "@jest/globals";
import * as path from "path";
import { serveUiAsset } from "../../../src/page-kit/ui-assets.js";

function fakeRes() {
  const r = {
    status: 0,
    headers: {} as Record<string, string>,
    body: "",
    writeHead(s: number, h?: Record<string, string>) {
      r.status = s;
      Object.assign(r.headers, h ?? {});
      return r;
    },
    end(b?: Buffer | string) {
      if (b) r.body = String(b);
      return r;
    },
  };
  return r;
}

const pub = path.resolve("src/ui/server/public");
const get = (url: string) => {
  const res = fakeRes();
  serveUiAsset(res as unknown as Parameters<typeof serveUiAsset>[0], url, pub);
  return res;
};

describe("the kit's pop-up gallery, served at /kit/popups.html", () => {
  it("serves the page as HTML, and the script it loads", () => {
    const page = get("/kit/popups.html");
    expect(page.status).toBe(200);
    expect(page.headers["Content-Type"]).toMatch(/^text\/html/);
    const src = /<script type="module" src="\.\/([\w.-]+)[?"]/.exec(page.body)?.[1];
    expect(src).toBe("popups.js");
    const js = get(`/kit/${src}`);
    expect(js.status).toBe(200);
    expect(js.headers["Content-Type"]).toMatch(/javascript/);
  });

  it("serves every stylesheet and module the page and its script name", () => {
    const page = get("/kit/popups.html").body;
    const js = get("/kit/popups.js").body;
    const names = [...page.matchAll(/href="\.\/([\w.-]+\.css)[?"]/g), ...js.matchAll(/from "\.\/([\w.-]+\.js)[?"]/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(5);
    expect(names.filter((n) => get(`/kit/${n}`).status !== 200)).toEqual([]);
  });
});
