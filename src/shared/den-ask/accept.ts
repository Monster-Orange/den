export const ACCEPT_DEN_ASKS_LINK = "/settings?q=agents.accept_den_asks";

export const acceptDenAsks = (user: unknown): boolean =>
  (user as { agents?: { accept_den_asks?: unknown } } | null)?.agents
    ?.accept_den_asks !== false;
