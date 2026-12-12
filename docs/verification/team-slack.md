# Verifying Slack for Team Clouds

Read [the verification entry point](README.md) first. What this is and what each route answers is in
[Slack for Team Clouds: the Team Cloud's side](../team-slack.md).

Nothing here reaches Slack or the real Admin. The Admin's part is played by the test: it pairs each member with the
Admin's signed claim (label "Slack (MausBot Cloud)"), calls the three routes with that session, and runs a stand-in
Admin that takes the Cloud's signed reports and judges each as the real one does (machine, clock, nonce, the signature in
Slack's own context with the bootstrap secret, and whether the message is this team's).

```sh
pnpm exec vitest run server/team-slack.test.ts
```

`server/team-slack.test.ts` holds the parts with no server: the signature against the value the Admin's own function
gives, the message's shape, what a conversation's records say of a run (`teamSlackPhase` in
`server/host/team-slack-host.ts`: waiting in the queue, working, an open approval or question, settled with its final
reply, stopped, failed when the next request began first, a line answered together with a later one), the record of
messages across a restart and when someone leaves, which conversations a channel opened on a My Cloud (kept after
their messages are dropped, and never written by a Team Cloud), and how each answer of the Admin's is read.

## On a My Cloud

Not driven on a My Cloud: an approval reported as `waiting`, a final report sent again after a 503, and a guest's
session (a My Cloud revokes every session that is not its owner's at each boot). Those paths are the same code the
Team Cloud's test drives.

## What only a real Slack workspace and the real Admin prove

That Slack delivers the events, that the Admin matches a Slack user to a member and opens their session, that its
retries carry the same id, that its words for each answer and report read well in a thread, and that a Cloud asleep is
woken for a message. The Admin's own tests in openmaus-cloud run it against a fake Cloud that follows the same
contract; no run has joined the real two.
