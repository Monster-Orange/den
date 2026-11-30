import { parseHubNote, type NotificationStore } from "../notifications/notifications.js";

export interface HubNotesDeps {
  store: NotificationStore;
  hubUrl?: string;
  owner: () => string | null;
  list: () => Promise<{ items: unknown[] }>;
  markRead: (ids: string[]) => Promise<number>;
  log?: (line: string) => void;
}

export interface HubNotesPass {
  ok: boolean;
  items: number;
  pushed: number;
}

export async function syncHubNotes(d: HubNotesDeps): Promise<HubNotesPass> {
  let raw: { items: unknown[] };
  try {
    raw = await d.list();
  } catch (e) {
    d.log?.(
      `hub notifications: Hub didn't list them: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
    );
    return { ok: false, items: 0, pushed: 0 };
  }
  const notes = raw.items
    .map((v) => parseHubNote(v, d.hubUrl))
    .filter((n): n is NonNullable<typeof n> => !!n);
  const push = d.store.syncHub(notes, d.owner());
  let pushed = 0;
  if (push.length) {
    try {
      await d.markRead(push);
      d.store.hubMarked(push);
      pushed = push.length;
    } catch (e) {
      d.log?.(
        `hub notifications: Hub didn't take the reads: ${String((e as Error)?.message ?? e).slice(0, 200)}`,
      );
    }
  }
  return { ok: true, items: notes.length, pushed };
}
