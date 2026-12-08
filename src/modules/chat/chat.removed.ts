/*
 * Chats the team deleted or emptied (admin → Chat Visitors): the visitor's chat still open on the website hears of it on
 * its next check (/chat/updates, "gone") and starts afresh, instead of still showing what is gone. Kept a day, in memory
 * (a reload after that finds nothing to restore anyway).
 */
const KEEP_MS = 24 * 60 * 60 * 1000;
const removed = new Map<string, number>();

export const markRemoved = (sessionIds: (string | undefined)[]) => {
  const now = Date.now();
  for (const id of sessionIds) if (id) removed.set(id, now);
  for (const [id, at] of removed) if (now - at > KEEP_MS) removed.delete(id);
};

export const wasRemoved = (sessionId: string) => {
  const at = removed.get(sessionId);
  return Boolean(at && Date.now() - at < KEEP_MS);
};
