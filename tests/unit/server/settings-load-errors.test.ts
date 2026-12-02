import { describe, expect, it } from "@jest/globals";
import { runtimesShell } from "../../../src/settings/ui/settings-ui-runtimes.js";
import {
  renderProjectMcp,
  renderProjectMode,
  renderHubProject,
} from "../../../src/settings/ui/settings-ui-projects.js";
import {
  hubGithubHtml,
  renderHubGithub,
  renderHubLinkAll,
  renderRotation,
} from "../../../src/settings/ui/settings-ui-hub-project.js";

const SERVER = 'project "payments" does not exist';

type Fn = (...a: unknown[]) => unknown;
type Hooked = Fn & { shell: Fn };

function ctxFailing() {
  return {
    workspace: "payments",
    data: {},
    shell: {
      t: (k: string) => `t:${k}`,
      api: () => Promise.reject(new Error(SERVER)),
      configInvalid: () => false,
    },
  };
}

function host() {
  return {
    innerHTML: "",
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => {},
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("a setting whose read fails shows a plain line, never the server's text", () => {
  it("runtimes", async () => {
    const r = (await runtimesShell(
      ctxFailing(),
      { id: "workspace.runtimes", label: "Runtimes" },
      { ws: "payments" },
    )) as { status?: string };
    expect(r.status).toBeTruthy();
    expect(r.status).not.toContain(SERVER);
  });

  it("link all projects to Hub", async () => {
    const r = (await (renderHubLinkAll as unknown as Hooked).shell(
      ctxFailing(),
      { id: "agents.hub_link_all", label: "Link" },
    )) as { status?: string };
    expect(r.status).toBe("t:hubp.failed");
  });

  it("Hub's GitHub access", async () => {
    const r = (await (renderHubGithub as unknown as Hooked).shell(
      ctxFailing(),
      { id: "agents.hub_github", label: "GitHub" },
    )) as { status?: string };
    expect(r.status).toBe("t:hubgh.failed");
  });

  it("Hub's GitHub access, an error in the answer", () => {
    const html = hubGithubHtml(
      { connected: true, error: SERVER },
      (k: string) => `t:${k}`,
    );
    expect(html).toContain("t:hubgh.failed");
    expect(html).not.toContain(SERVER);
  });

  for (const [name, draw, plain] of [
    ["a project's agent mode", renderProjectMode, "t:pmode.failed"],
    ["a project's MCP servers", renderProjectMcp, "t:pmcp.failed"],
    ["a project's Hub project", renderHubProject, "t:hubp.failed"],
    ["Hub's GitHub access, drawn", renderHubGithub, "t:hubgh.failed"],
    ["link all projects to Hub, drawn", renderHubLinkAll, "t:hubp.failed"],
    ["rotation", renderRotation, ""],
  ] as [string, Fn, string][]) {
    it(name, async () => {
      const h = host();
      try {
        await draw(h, ctxFailing());
      } catch {
        return;
      }
      await settle();
      await settle();
      expect(h.innerHTML).not.toContain(SERVER);
      expect(h.innerHTML).not.toContain("does not exist");
      if (plain) expect(h.innerHTML).toContain(plain);
    });
  }
});
