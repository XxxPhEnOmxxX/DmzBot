# Capabilities and capability profiles

Launch the renderer fixture (fake engine, temporary data) and open its `previewUrl`:

```sh
node --experimental-strip-types scripts/control-dmz.ts ui launch --server-mode
```

Only the profiles that carry `measured` in `shared/capability-profiles.ts` are offered: Customer support and Data analyst
today. To see the choice with Coordinator too, answer `GET /api/capability-profiles` in the page with `measured: true`; never change the file
for a check.

1. As shipped, a bot's Capabilities card and Settings > You and your bots > Capability profiles offer Customer support
   and Data analyst, and searching Settings for "capability profile" finds the section.
2. Tie a bot to a profile through `PATCH /api/bots/:id { "capabilityProfile": "chief" }`. Its card and Settings show the
   profile as Not measured, with only Remove the profile.
3. In Settings: Choose bots, pick two, one of them on another profile, and apply. Only the picked
   bots change, the row counts them, and Undo gives each its former profile and exceptions.
4. Make one of the bots' requests fail. The page names that bot, the other stays changed, and Undo covers only that other.
5. Turn off the browser only happens on its button, and Undo turns it back on.
6. Adjust the profile: each switch saves at once, says what its bots lose, and Undo and Restore the original work. An open
   conversation keeps its tools; a new one follows the profile.
7. Repeat 3 and 6 with the keyboard alone, in a light and a dark theme, and at 390 px wide.
