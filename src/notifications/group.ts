import type { Notification } from "./notifications.js";

export function groupNotifications(
  items: Notification[],
): { scope: string; subjects: { subject: string; items: Notification[] }[] }[] {
  const by = new Map<string, Map<string, Notification[]>>();
  for (const n of [...items].sort((a, b) => b.at.localeCompare(a.at))) {
    const s = by.get(n.scope) ?? new Map<string, Notification[]>();
    const l = s.get(n.subject) ?? [];
    l.push(n);
    s.set(n.subject, l);
    by.set(n.scope, s);
  }
  const waiting = (l: Notification[]) =>
    l.some((n) => n.kind === "waiting" && !n.read) ? 0 : 1;
  return [...by.entries()].map(([scope, s]) => ({
    scope,
    subjects: [...s.entries()]
      .map(([subject, l]) => ({ subject, items: l }))
      .sort(
        (a, b) =>
          waiting(a.items) - waiting(b.items) ||
          b.items[0].at.localeCompare(a.items[0].at),
      ),
  }));
}
