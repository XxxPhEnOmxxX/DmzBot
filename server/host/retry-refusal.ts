/** What the Chief hears when its retry of a teammate's thread is refused, as `json(res, ...)` arguments. A thread that is
 * not there is a 404; one that is there but private to another person (ADR 0011, section 2) is a 403 that says so, and
 * names neither the thread's title nor its owner. Call it only once the retry is known to be refused. */
export function retryRefusal(task: unknown): [status: number, body: { error: string }] {
  if (!task) return [404, { error: "no such thread on that bot" }];
  return [403, { error: "That thread exists but is private to another person, so it can't be retried from here. It can be retried only from that person's own conversation with the lead bot — tell the person who asked that, and don't try again from here." }];
}
