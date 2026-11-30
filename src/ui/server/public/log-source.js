
export function isServerLog(repo, service) {
  return repo === "__DEN_CLI__" && service === "server";
}

export function logStreamUrl(repo, service, env) {
  if (isServerLog(repo, service)) return "/api/server-log";
  if (env === "local")
    return `/api/service/taillog?${new URLSearchParams({ repo, service })}`;
  return `/api/service/logs?${new URLSearchParams({ repo, service, env })}`;
}
