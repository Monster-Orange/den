
export const MO_DEN_GITHUB_CLIENT_ID = "Iv23liKL12gnN6WvRV5b";

export function expiringTokenWarning(): string {
  return (
    "The GitHub App issues expiring user tokens (its answer carried expires_in " +
    "or a refresh_token). Sign-in still works: Den uses the token once and never " +
    "keeps it. To fix it, switch off \u201cExpire user authorization tokens\u201d in " +
    "the app's settings (GitHub \u203a Settings \u203a Developer settings \u203a GitHub Apps)."
  );
}

export const GITHUB_DEVICE_PAGE = "https://github.com/login/device";

export const GITHUB_TEST_BASE_ENV = "DEN_TEST_GITHUB_URL";

export interface GithubEndpoints {
  deviceCode: string;
  accessToken: string;
  user: string;
  api: string;
  fake: boolean;
}

function loopbackBase(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:") return null;
    if (u.hostname !== "localhost" && u.hostname !== "127.0.0.1") return null;
    return u.origin;
  } catch {
    return null;
  }
}

export function githubEndpoints(
  env: NodeJS.ProcessEnv = process.env,
): GithubEndpoints {
  const fake = loopbackBase(env[GITHUB_TEST_BASE_ENV]);
  if (fake)
    return {
      deviceCode: `${fake}/login/device/code`,
      accessToken: `${fake}/login/oauth/access_token`,
      user: `${fake}/user`,
      api: fake,
      fake: true,
    };
  return {
    deviceCode: "https://github.com/login/device/code",
    accessToken: "https://github.com/login/oauth/access_token",
    user: "https://api.github.com/user",
    api: "https://api.github.com",
    fake: false,
  };
}

export function githubClientId(configured: string | undefined): string {
  return (configured ?? MO_DEN_GITHUB_CLIENT_ID).trim();
}

export const GITHUB_SIGNIN_DOCS =
  "https://github.com/Monster-Orange/den/blob/main/docs/distributions.md#signing-in-with-github";

export function noClientIdMessage(cli: string): string {
  return (
    "Sign in with GitHub needs a GitHub App client id, and none is configured. " +
    "Set web.github_client_id in config/local/user.yml (or the distribution's " +
    `config), then restart the server (\`${cli} web restart\`). The app's setup ` +
    "is in docs/distributions.md, “Signing in with GitHub”."
  );
}
