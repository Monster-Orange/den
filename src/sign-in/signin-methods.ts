
export const GITHUB_CLIENT_SETTING = "web.github_client_id";
export const GITHUB_CLIENT_FILE = "config/local/user.yml";

export interface SigninMethods {
  github: "ready" | "no_client_id" | "no_owner";
  setting: typeof GITHUB_CLIENT_SETTING;
  file: typeof GITHUB_CLIENT_FILE;
  restart: string;
  browser: boolean;
  terminal: string;
  remote: boolean;
  foreign: boolean;
  firstRun: boolean;
  stuck: boolean;
}

export function signinMethods(o: {
  github: {
    state: "ready" | "claim" | "no_client_id" | "no_owner";
    ownerGithub?: string;
    org?: string;
  };
  signedInBrowser: boolean;
  remote: boolean;
  foreign?: boolean;
  firstRun: boolean;
  terminal: string;
  restart: string;
}): SigninMethods {
  const g = o.github;
  const github: SigninMethods["github"] =
    g.state === "ready" || (g.state === "claim" && !!g.ownerGithub)
      ? "ready"
      : g.state === "no_client_id"
        ? "no_client_id"
        : "no_owner";
  return {
    github,
    setting: GITHUB_CLIENT_SETTING,
    file: GITHUB_CLIENT_FILE,
    restart: o.restart,
    browser: o.signedInBrowser,
    terminal: o.terminal,
    remote: o.remote,
    foreign: !!o.foreign,
    firstRun: o.firstRun,
    stuck: o.remote && github !== "ready" && !o.signedInBrowser,
  };
}
