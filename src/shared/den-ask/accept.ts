export const DEN_ASK_DOCS_LINK =
  "https://github.com/Monster-Orange/den/blob/main/docs/den-ask.md";

export const acceptDenAsks = (user: unknown): boolean =>
  (user as { agents?: { accept_den_asks?: unknown } } | null)?.agents
    ?.accept_den_asks !== false;
