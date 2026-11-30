import { isPairRoute } from "./pair-routes.js";
import { isGithubSigninPoll } from "../ui/server/github-routes.js";

export function mayWriteSessions(
  method: string | undefined,
  pathname: string,
): boolean {
  return (
    (method !== "GET" && method !== "HEAD") ||
    pathname === "/auth" ||
    isPairRoute(pathname) ||
    isGithubSigninPoll(pathname)
  );
}
