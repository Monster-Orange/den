export const INSTALL_ENV = Object.freeze([
  "DEN_ROOT",
  "DEN_ENGINE_ROOT",
  "DEN_INVOKE_CWD",
]);

/**
 * Removes the install markers from `env`; returns the names it removed.
 * @param {NodeJS.ProcessEnv} env
 * @returns {string[]}
 */
export function stripInstallEnv(env) {
  const removed = [];
  for (const n of INSTALL_ENV)
    if (n in env) {
      delete env[n];
      removed.push(n);
    }
  return removed;
}
