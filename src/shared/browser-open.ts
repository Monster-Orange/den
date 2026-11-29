export function browserOpenRefusal(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  if (env.DEN_NO_OPEN === "1") return "DEN_NO_OPEN=1";
  if (env.DEN_ALLOW_OPEN === "1") return null;
  if (env.JEST_WORKER_ID) return "a test run";
  if (env.CI) return "CI";
  return null;
}
