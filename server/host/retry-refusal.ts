/** What the Chief hears when its retry of a teammate's thread cannot go ahead because of whose the thread is. A thread that
 * is not there is a 404; one that is there but private to another person (ADR 0011, section 2) is a 403 that says so, and
 * names neither the thread's title nor its owner. */
export function retryRefusal(task: unknown, unreadable: boolean): { status: number; error: string } | null {
  if (!task) return { status: 404, error: "no such thread on that bot" };
  if (unreadable) return { status: 403, error: "That thread exists but is private to another person, so it can't be retried from here. It can be retried only from that person's own conversation with the Chief — tell the person who asked that, and don't try again from here." };
  return null;
}
