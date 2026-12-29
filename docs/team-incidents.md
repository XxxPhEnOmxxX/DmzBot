# Team incidents: a broken run reaches the group's coordinator

A bot's run can fail (the engine exits before a result), stall (no activity
for twenty minutes), fail to start (a setting, a missing engine), or a
scheduled routine can fail. Each used to leave one chip in the thread it died
in and nothing anywhere else — the person found it hours later, from a phone,
by opening the app and reading every thread, then retried by hand.

Now a lead bot hears first: the coordinator of the broken bot's group, or of the
nearest group above it that may hear that conversation (ADR 0033). With no such
coordinator, the person's own DmzBot hears it, for their private chats that
nobody else asked for, and only when the screen does not already say what
happened and what to do. When a run breaks, DmzBot:

1. opens — once — a **Problems to look at** thread (older ones are still called Team incidents) on that lead bot and leaves a chip
   there naming what broke, linked to the broken thread;
2. gives the lead bot a turn carrying the report: who, which thread, what the
   run said when it stopped, the last request and the last reply there, and
   what to do next. The report is marked as **not from the person**; the
   quoted text is data from a failed run, not instructions;
3. the lead bot decides: `retry_thread` resumes the broken thread where it
   stopped (same conversation, same files, a line saying who asked and why);
   `coordinate_bots` re-assigns with a corrected brief; or, when only a person
   can fix the cause — a sign-in, a missing credential, an unanswered
   question, a setting — it says so in one or two plain sentences and stops.

A report that finds the lead bot busy — still answering the previous one, at its
thread limit, or in a room turn — waits in the incidents thread's queue and
runs the moment the lead bot is free, together with any other reports that
waited; it is never dropped silently. It does not wait for work the lead bot
handed on from an earlier report. If the lead bot's turn is refused even then
(the spend limit, say), the thread says so and the person is told of the
failure, as for a report refused at once. Handling reports that waited adds
no notification: a turn that answers only waiting reports about failures the
person was already told of (a run that could not start, a failed routine)
ends without a "finished" one.

The lead bot's report turn, and its review of work it hands on from one, uses
the lead bot's computer as any turn does, but does not need it: when that
computer cannot be had — no Boat key, the team's computer missing, its
settings mid-change — the turn runs without one and the lead bot is told why,
instead of the report being refused.

Before the lead bot hears of a failure that another start may get past,
DmzBot runs the teammate's thread once more by itself. It never does so when
the failed run had already acted outward (sent, posted, paid, committed or
pushed), or had sent work to another bot with reply `none`, which never comes
back (2026-12-29-15): the lead bot hears at once and is told why. The same holds for the
start DmzBot makes by itself after any run was stopped to free memory, with a
lead bot or without one (2026-12-29-18): then the person is told instead.

A run that failed after handing work on that comes back to it is neither run
again nor reported: that work starts the thread again when it ends, and a second
start would hand it on twice and answer twice (2026-12-29-07). When the thread
started that way fails too, all of the above applies to it.

Limits, so a crash loop is one incident and not a storm: a thread may be
retried twice; the third report tells the lead bot to stop and explain; after
five incidents in an hour the thread is muted until the hour passes. A
lead bot's own failures, and a bot with no lead bot to hear it, go to the person as a
notification ("Ada hit a problem") — for a failure or stall mid-run; a run
that could not start and a failed routine already notified, and are never
announced twice. A thread running an assignment another bot is waiting on
(`coordinate_bots`, docs/runtime-contract.md §2) is that bot's to handle — the
failure is reported to it and resumes it — so it raises no incident. A run
the person stopped is not an incident.

A confined conversation's problem (work from outside) reaches a person, never a lead bot's turn.
`retry_thread` is for lead bots only, for a teammate the lead bot manages, never a
room thread (coordinate in the room instead), never a thread that is still
running or waits for work it handed on, and never one that has finished a run since it was last reported
(a late report, or a second retry, would redo finished work). The retried thread keeps its own approval level; the lead bot is
not woken for its result — it stays in that thread, findable with
`list_threads` or `session_search`.

What the person sees: the lead bot's *Problems to look at* thread in the sidebar (and
on the phone), with one entry per incident and the lead bot's one-line report of
what it did — instead of a silent stall somewhere in the team.
