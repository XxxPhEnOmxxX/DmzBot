# DmzBot design rules

These are the rules for how DmzBot looks, reads and behaves. They cover
the web app in `src/`. Every UI change follows them, whoever
writes it: a maintainer, a first-time contributor or a coding agent.

They are rules, not suggestions. A reviewer can point at a section number and
ask for a change. If a rule stops you from doing the right thing, change the
rule in the same PR and say why in the description. Don't quietly break it.

Older screens don't all follow these rules yet. New and changed UI does. Fix
what you touch as you go; don't restyle the app in sweeps, which conflict with
everyone else's work.

Several rules are enforced by tests and scripts; [section 15](#15-what-the-checks-enforce)
lists them. The rest rely on review.

## 1. Principles

1. **Calm by default.** The resting screen is quiet. Nothing blinks, counts
   or competes for attention unless the person needs to act. When in doubt,
   leave it out. In the Studio, life comes from real work. At rest one visible
   mascot at a time may make a small idle gesture, 20 to 40 seconds apart.
2. **One product.** A new screen looks like it was always there. Use the
   tokens, components and words that already exist. A one-off style is a bug.
3. **Name it, don't explain it.** A good label beats a paragraph. If a
   control needs a sentence of help text to be understood, rename or redesign
   it first.
4. **Plain words.** Say what a person knows, not what the code calls it:
   "AI", not "engine"; "cloud desktop", not "VM".
5. **Every state is designed.** Empty, loading, error, long text, narrow
   window, light and dark skins. Nobody ships only the happy path.
6. **Everyone can use it.** Keyboard, touch, screen readers, right-to-left
   languages and reduced motion are part of the design, not a follow-up.
7. **Borrow the feel, never the form.** Another product can inspire the
   finish. Don't copy its signature parts; build ours.

## 2. Where things go

The app has four places: the **Studio** (the organisation, and home), the
**bot list**, the **chat** and the **bot card** (everything about one bot, opened
on the Studio map; a full page on phones). Put new things where they belong
instead of adding new places.

- **No new header buttons.** The chat header shows the bot, its model and its
  screen; Advanced mode's composer shows the model under its field instead. Anything else goes in the bot card, a menu or the command palette.
  A button that exists only while the conversation has what it shows (its
  pinned message) is fine: it opens a menu and is gone when there is nothing
  to show. New conversation and other conversations live in the chat's ⋯ menu;
  ⌘T still starts one. With Thread tabs on, the tabs keep their plus.
- **No count badges and no "needs you" summaries** above the sidebar list or
  in the header. A status mark on the row it belongs to is fine.
- **Settings for one bot live in its card, and what it has lives in its nodes.
  Never in both.** App-wide settings live in
  Settings. Don't add a second home for the same setting.
- **No new settings.** No new global settings, toggles or hidden flags. Make
  the behaviour automatic with a good default. An optional field on something
  the person sets up is fine. One exception: **Settings → Features**, a short
  list of plain on/off switches for whole features some people don't want
  (Skill Burger, thread tabs, room feed). It's there so
  Simple mode can turn off one feature at a time without switching to
  Advanced. A switch goes there only when its off state is clean: the feature
  is hidden whole, and nothing the person made is lost.
  A second, by the owner's call: two looks a bot changes when the person asks
  (`app_settings`), in either mode. How plan usage shows beside the model (bars,
  the default, or one ring) has a row in Appearance in Advanced mode; the order of
  the composer's end buttons has no row. Both default to what the app drew before.
  A third, by the owner's call: **Chat text size** in Appearance (Small, Medium
  or Large, on this device), in either mode. Medium is the default and draws
  today's 15 / 22px.
- **No new asks.** No new permission asks, approval cards, confirm dialogs,
  nags or waits that interrupt the person, and no default below Full access.
  A bot gets on with the work; a change that needs undoing gets **Undo**.
  In the Studio, a change of access shows a ghost preview with Apply and Cancel
  in place; it is not a dialog.
- **Bots set themselves up.** A new bot asks its questions in chat
  (`/setup`). Don't add form fields for things the bot can learn by asking.
- **Simple mode comes first.** It is the default for new installs. Design the
  Simple version, then decide what Advanced adds (see [section 13](#13-simple-and-advanced-mode)).
- **Don't hide everyday features.** A thing most people use must be reachable
  in two clicks from the chat in Simple mode.

## 3. Colour

Every colour comes from a token in [`src/styles.css`](src/styles.css). Use
them through Tailwind (`bg-panel`, `text-ink-secondary`, `border-hairline`).

| Job | Tokens |
|---|---|
| Surfaces | `app` (chat), `panel` (sidebar), `card`, `raised` / `raised-hover` (selected row), `inset` (search field), `control`, `menu` / `menu-hover` / `menu-active`, `composer` |
| Text | `ink` (primary), `ink-secondary` (supporting), `ink-tertiary` (timestamps, hints, placeholders) |
| Lines | `hairline` (borders, dividers), `edge` (where two panes meet) |
| Accent | `accent`, `accent-text` (accent-coloured text), `accent-ink` (text on an accent fill), `focus` (keyboard ring) |
| Status | `success`, `warning`, `danger`, each with an `-ink` for text on its fill |
| Bots | `identity-*`, one per bot colour |

Rules:

- **No raw colours.** No hex, `rgb()`, or Tailwind palette classes
  (`text-gray-500`, `bg-white`, `text-black`). A skin can't restyle them.
  The only exception is a third-party logo that needs its own plate.
- **Hover and pressed fills are ink at low opacity:** `hover:bg-ink/[0.06]`,
  `active:bg-ink/[0.08]`. They work on every skin.
- **Hierarchy comes from ink, not colour.** Use the three ink levels and
  size. Don't use grey hex values or extra opacity to make a fourth level.
- **Accent is rare.** Use it for links, focus and the selected state. The
  primary button is a neutral ink pill, not an accent one: navy with ivory
  text in Marfim, ivory with navy text in Marinho. Give a view one primary
  action at most.
- **The blue never carries small text.** `accent` is the brand blue
  `#008BD0`. As a fill it marks focus, selection, indicators and switches;
  what sits on it is an icon or large text in `accent-ink`. Blue text uses
  `accent-text`, a deeper or lighter blue that clears 4.5:1.
- **Status colours mean status.** Use `danger` for destructive actions and
  errors only, never as decoration.
- **Bot colours belong to bots.** Use `identity-*` only for things owned by
  one bot: its mark, its bubble, `.bot-button`.
- **A new token goes in every skin.** `src/lib/skins.test.ts` fails
  otherwise. Run `pnpm check:contrast`: text clears 4.5:1 on every surface it
  sits on.
- **Check both skins.** Marinho (`midnight`, dark) and Marfim (`daylight`,
  light) are the only skins; every change is checked in both, wide and
  narrow. A custom theme restyles tokens, so a change that only uses tokens
  works there too.

### The MegaDmz palette

The skins follow the MegaDmz brand manual (edition 1.0). Its four tones keep
their roles:

| Tone | Hex | Role in the app |
|---|---|---|
| Marinho (navy) | `#102533` | Marinho's thread (`app`); Marfim's `ink`, primary button and your own bubble |
| Azul (blue) | `#008BD0` | `accent`: focus, selection, indicators, switches, the curve of the D |
| Gelo (ice) | `#C5E5F3` | Support: a tint of it is Marfim's `card`, where a bot speaks |
| Marfim (ivory) | `#F8F8F3` | Marfim's thread (`app`); Marinho's `ink` |

Every other token is a derived tone: the same hue as an official one at
another lightness, or its ink at an opacity. The derived tones live in
[`src/styles.css`](src/styles.css) and nowhere else; add one only when a
surface needs a step the ladder lacks, and run `pnpm check:contrast`.

| Token | Marinho | Marfim |
|---|---|---|
| `panel` | `#0c1d29` | `#f0f0e9` |
| `card` | `#18303f` | `#e4f1f5` |
| `raised` / `raised-hover` | `#1c3647` / `#244153` | `#dee0da` / `#d3d6d1` |
| `inset` / `control` | `#142b39` / `#213c4d` | `#e8e9e4` / `#dfe1dd` |
| `composer` / `menu` | `#18303f` | `#fdfdfa` |
| `ink-secondary` / `ink-tertiary` | ivory at 69% / 65% | navy at 72% / 68% |
| `accent-text` | `#6cc3ec` | `#005d8a` |
| `accent-ink` | `#08141c` | `#08141c` |
| `bubble-user` | `#2d4f66` | `#102533` |

## 4. Type

Both skins set text in **Avenir Next**, the MegaDmz face, and fall back to
**Arial** where it is not installed, as the brand manual asks; the app bundles
neither. **Geist Mono** sets code, keys and paths. Components never set
`font-family` and never add fonts.

Regular text is weight 400 (`--font-weight-normal`, which `font-normal`
uses). Text is not tracked (`--tracking-ui` is 0). Titles of 17px and up keep
`tracking-[-0.01em]`. Arial has no 500 or 600: there 500 reads as 400 and
600 as bold, so a label's weight never carries meaning alone.

On the Studio canvas the 12px floor is measured on screen: a detail level only
shows text that clears it at that level's smallest zoom.

| Use | Size / line height | Weight | Ink |
|---|---|---|---|
| Page or dialog title | 20px, `tracking-[-0.01em]` | 600 | `ink` |
| Sheet, section or Settings page title | 17px | 600 | `ink` |
| Chat text, both modes | 15 / 22px (Small 13 / 20, Large 17 / 24 by choice) | 400 | `ink` |
| Inline code | 0.93em of its text, on ink at 4% | 400 | `ink-secondary` |
| Menu item (`MENU_ITEM`) | 14 / 18px; the composer's menu 14 / 20px in 32px rows | 400 | `ink` |
| Body, rows, menu rows (`MENU_ROW`) | 13 / 18px | 400 | `ink` or `ink-secondary` |
| Names in lists (bots in the sidebar 14 / 20px) | 13 / 18px | 500 | `ink` |
| Sidebar group labels ("Bots", "Tools") | 13 / 18px | 400 | `ink-secondary` |
| Folder headings in the sidebar | 15 / 20px | 600 | `ink` |
| Sidebar places (the rows under "Tools") | 14 / 20px | 400 | `ink` |
| Pinned bot captions | 12 / 16px | 400 | `ink` |
| Speaker names in transcripts (people and bots) | 13px | 600 | bot colour, else `ink-secondary` |
| Meta, hints, menu group labels | 12 / 16px | 400 (menu group labels 500) | `ink-tertiary` |
| Timestamps | 12 / 16px | 500 | `ink-tertiary` or `ink-secondary` |
| Keycaps (`ShortcutHint`), tiny badges | 11px | 400 | `ink-secondary` or `ink-tertiary` |

Rules:

- **Buttons size their own labels.** `.ui-button` and its variants set the
  size and weight; don't add text classes to them.
- **Stick to the table.** No 16px or 18px body text. Nothing under 12px
  except keycaps and tiny badges, in both modes: Advanced uses the same scale
  as Simple.
- **Three weights:** 400 for text (`font-normal`), 500 for names, labels and
  timestamps, 600 for titles and for speaker names in transcripts. No 700.
- **Sentence case everywhere.** Titles, buttons, menu items and labels.
  No ALL CAPS labels and no Title Case.
- **One line for titles and rows.** Truncate with `truncate` and keep the
  full text reachable (a `title` or the opened view). Let body text wrap.
- **Numbers that change in place** (timers, counts, usage) use
  `tabular-nums` so they don't jitter.

## 5. Shape

Marinho and Marfim share one radius scale. Phone-width windows retune the
radius tokens, which is why you use the class for the element's job and never
a pixel value:

| Element | Radius | Class |
|---|---|---|
| Buttons, pills, chips, avatars | full | the button and chip classes, `rounded-full` |
| Menu rows | 6px | `rounded-md` |
| Fields, controls | 8px | `rounded-lg` |
| Cards, menus, popovers, sidebar rows and pinned bots | 12px | `rounded-xl` |
| Dialogs | 14px | `.ui-modal` |
| Bubbles, cards in the transcript | 18px; a bubble in a run of its sender's bubbles keeps a 6px tail at its bottom corner on its own side (`joinedCorners`) | `rounded-4xl` |
| Composer | 22px (18px once it wraps, and always in Advanced mode, whose field sits above a footer row) | set by the composer |
| Window panes | 0 | |

- **No in-between values** (`rounded-[10px]`, `rounded-[14px]`). Pick the step
  for the element's job.
- **A nested shape is smaller than its container.** A card (12) in a dialog
  (14) is right; a 12px card inside a 12px menu is not.

## 6. Space and layout

- **Use the 4px grid.** Tailwind's spacing scale. An arbitrary value like
  `py-[7px]` belongs in a shared recipe with a reason, not in a one-off.
- **One inset per surface.** Everything in a panel, menu or card starts at the
  same left edge and ends at the same right edge. Leading icons sit in a fixed
  gutter (`MENU_GUTTER`, 16px) so labels line up whether or not a row has an
  icon.
- **Labels line up with their heading.** Put shortcut letters, counts and
  chevrons at the end of a row, not before the label.
- **Control heights: 24, 28, 32 or 36px.** Menu rows are 30px (32px in the
  composer's menu). The chat header's controls and the sidebar's top buttons
  are 36px; beside the thread tabs band both are 32px, on the same centre
  line. On touch screens, targets grow to 40–44px with the `touch:`
  variant.
- **Sidebar rows:** Simple's rows have 8px padding and a 10px gap after the
  36px avatar; every row hovers at `bg-ink/[0.06]`. The sidebar is 280px wide
  in both modes; pinned bots are 95 × 92px tiles with a 60px avatar. Pinned
  pages never join them: a bot's pages are in its card's library.
- **A folder's heading is the landmark of a long list.** It leads with an
  18px folder that is open while its rows show and closed once collapsed. In
  Simple it is a 36px line with 12px of space above it, and the folder sits in
  the avatar column, so the name lines up with the bot names under it.
- **A room is a feed of its threads** (no switch; a home older than 0.1.181,
  which lacks the feed's routes, keeps the single transcript). Each row is a
  thread's first line, its reply count, who replied and when; a row, a room
  thread opened from anywhere, and an Inbox line open their thread in a panel
  beside the chat (`ForkPanel`), never by moving the room's current thread,
  which is everyone's. Returning from the sidebar reopens the thread that person
  last viewed in the room on this device. Closing the panel leaves just the feed
  on the next visit, as does a thread that was archived or deleted.
  The feed's composer starts a new thread; the room's
  "+" in the sidebar brings the room up with the cursor in that composer. A row carries
  the sidebar thread row's menu behind a quiet More (hover, focus and touch),
  a pin mark when pinned, and its unread or waiting dot; the thread beside the
  feed has the same menu in its header, with its export. Archived threads come
  back under "Show archived threads" at the top of the feed. A closed thread (its
  work done; Close in the menu, or its bot closes it) folds with its closed
  neighbours into one quiet "4 closed threads" row that opens in place, ten at a
  time; one with news stays a row, and a new line opens it again. The header is plain
  words, so the feed is masked under it. Below 768px the room is today's single
  transcript.
- **The rail is 56px.** The bot list opens beside it at 280px and stays until
  closed. The chat keeps 440px and the map 480px; when both don't fit, the chat
  takes the map's place.
- **Simple's chat header floats over the transcript** (see [section 8](#8-surfaces-and-depth)):
  the first message rests just below it at the top of the history, and only its
  controls take clicks.
- **The chat header's model pill folds to its AI's mark** while a side panel
  narrows the chat, in a round button the size of the header's others; its
  label still names the model.
- **The chat header stays one row at every width.** The bot's pill keeps clear
  of the controls beside it and gives way first: the thread's name shortens,
  then steps out of the pill, then the bot's name shortens. The controls never
  wrap under it and never shrink below their tap size.
- **Replies use the phone's width.** On a desktop or tablet a bubble stops at
  560px and 80% of the column (82px short of its far edge in Simple mode);
  below 768px a bot's bubble grows to 96% (12px short of the column),
  formatted replies and table cards take the whole column, and the person's
  own bubble stops at 88% (44px from the start edge) so the two sides stay
  distinct. Hover-only message actions float over the row's corner on touch
  screens and narrow windows instead of holding empty gutter width at rest,
  making room below the bubble while raw view or read-aloud holds them open.
- **Group with space before you group with lines.** Add a divider only between
  groups that space alone can't separate. Never a divider under a heading.
- **No cards inside cards.** If a card needs sections, use spacing and a group
  label.
- **Use logical properties.** Write `ms-`, `me-`, `ps-`, `pe-`, `start-` and
  `end-`, never `ml-` or `left-`, so right-to-left layouts mirror. Directional
  icons flip with `rtl:-scale-x-100`.
- **Design for 1440×900 and check it narrow.** Nothing may clip or overlap at
  the smallest window the app allows.

## 7. Icons

- **Use `lucide-react` only.** No emoji as icons, no icon fonts, no
  hand-drawn SVGs for things Lucide has. Product marks (the DmzBot mascot, the MegaDmz
  mark, third-party logos) are the exception.
- **The MegaDmz mark comes from the brand kit's files.** Never redraw, retype,
  recolour or stretch it. The symbol (the MD) is the app icon and favicon; the horizontal signature, symbol and name, is the logo on the
  welcome, About and sign-in screens: the main version on Marfim, the reverse
  one on Marinho. Keep 1X clear around it (X is the width of the M's left
  stem). Minimum widths: the signature 132px, the symbol 24px; the favicon,
  which the browser draws at 16px, is the one exception, checked at real
  size.
- **Sizes:** 16px in menus, rows and toolbars, and in every 36px or 28px
  button; 14px next to 12–13px text; 12px for disclosure chevrons; 18px for
  the folder beside a folder heading's 15px name.
- **Don't set `strokeWidth`.** The stylesheet draws every Lucide icon at 1.9,
  menus included. The only exceptions are a glyph on a filled control (the
  send arrow) and deliberately heavy marks (a check, a filled badge).
- **Icons are bare.** Don't put them in tinted squares or circles. A bot's
  avatar is the only mark that gets a plate.
- **Decorative icons get `aria-hidden="true"`.** An icon-only button needs an
  `aria-label`, and a `title` when its meaning isn't obvious.
- **One icon, one meaning.** If an icon already means something in the app,
  don't reuse it for something else.

## 8. Surfaces and depth

- **Only floating things cast shadows:** menus, popovers and dialogs. Use
  `menu-surface` or `popover-surface`, which carry each skin's shadow. Cards
  in the page are flat, with a `hairline` border or a tint. Two things in the
  chat also float, over the scrolling transcript: the chat header's pill and
  controls (`shadow-(--shadow-float)`, through `ELEVATED_FLOAT`) and the
  composer (`shadow-(--shadow-composer)`, through `ELEVATED_COMPOSER`). The
  lift shows on light grounds only; in Marfim the composer drops its 0.5px
  ring at rest and gets it back on hover and focus. The Studio's message bar,
  minimap and balloons float over the map, with `popover-surface`.
- **Simple's chat header has no band.** The transcript runs up to the
  window's top edge under the floating pill and buttons and fades in, in even
  steps, over the header's 60px (over its bottom 12px on a phone, so nothing
  shows behind the controls across the narrow row; a mask on the scroller, so
  any skin's ground shows through). A solid band cut messages off at the
  header; the floating controls already carry their own lift. Advanced keeps
  its band, fading out over its bottom 12px on a phone.
- **The composer is cut into the transcript.** Plain canvas starts at the
  composer's middle, so a message scrolling under it runs on into the corners
  around the composer's top half and meets its curve; the composer's lower half
  and the strip under it sit on solid canvas, and nothing shows below it.
  Starting that canvas at the composer's top edge cut messages off in a
  straight line and squared off its corners. The phone row, whose + stands
  apart from the pill in both modes, keeps canvas from its top edge. Aurora has
  no canvas there: on its field the canvas read as a box behind the composer, so
  the transcript fades out over the gap above the composer instead (a mask on
  the scroller), and nothing scrolls beside or under it.
- **Borders are 1px `hairline`.** Panes meet on a 0.5px `edge`. An element in
  the page gets a border or a tint, not both, and no shadow. Floating surfaces
  take their surface class, which already balances all three. One exception:
  a bot's bubble is a tint finished with a faint top-lit sheen and a 0.5px
  inset line of ink at 6% (`BOT_BUBBLE_FINISH`), on light grounds only; a
  dark ground keeps the flat tint.
- **Rich content in a reply stays in the bubble.** Tables, code and quotes are
  drawn alike: no fill of their own, a 1px hairline and a faint tint. One
  reply is one bubble.
- **Scrims** (`ui-scrim`) dim the app behind a modal dialog; nothing else
  dims the app.

## 9. Components

Reuse what exists. If something is missing, add it once to the shared module
and use it everywhere, rather than styling a one-off.

| You need | Use |
|---|---|
| Class merging | `cn()` from `src/lib/cn.ts` |
| A button | `.ui-button` with `-sm` / `-md` / `-lg`, `-pill`, `-primary`, or `.ui-icon-button`; `.ui-button-ghost` on either for a quiet action beside a label (no border or fill at rest) |
| A chip or pill | `.ui-chip` (static), `.ui-pill` (clickable) |
| A menu | `MENU_SHEET`, `MENU_ROW`, `MENU_LABEL`, `MENU_SEPARATOR`, `MENU_META` and the rest of `src/components/menu-recipe.ts`; `SidebarPopoverMenu` for anchored menus; `useMenuMotion` |
| A dropdown | `Select` from `src/components/Select.tsx`; never a native `<select>`. With a mouse or trackpad it opens the app's rounded menu (`MENU_SHEET`), on a touch screen the platform's picker. Write `<option>` and `<optgroup>` children and read `event.target.value` as on a native select; tests pick with `pickOption` from `src/testing/select.ts` |
| A dialog | `.ui-modal`; `useModalDialog` for the focus trap, Escape and returning focus |
| A confirmation | Don't add one (see [section 2](#2-where-things-go)). Existing ones use `ConfirmDialog` |
| Closing on Escape or outside click | `usePopoverDismiss` |
| A switch | `Switch` from `src/components/SettingsPrimitives.tsx`; off, it has an outline and a knob in ink, both at 3:1 on any surface |
| Settings rows | `SettingsGroup`, `SettingRow`, `SettingsDisclosureRow` |
| Bot rows | `src/components/bot-panel/rows.tsx` (`NavRow`, `SwitchRow`, `Segmented`, `ItemRow` and more) |
| A keyboard shortcut hint | `ShortcutHint` |
| Copy to clipboard | `copyText` from `src/lib/copy-text.ts` |
| A text field with a label | `TextField` from `src/components/TextField.tsx`: a visible label, help and an error tied to the input, and the `password` (show or hide) and `code` (six digits, one-time) variants. Never a bare `<input>` with a placeholder as its label |
| Rows of a title, meta and actions | `DataList` from `src/components/DataList.tsx`: a one-line empty state, space kept while it loads, and each row stacks on a narrow screen. A row with more than two actions passes `stacked`, so they go under the text at any width instead of squeezing the title |

## 10. Motion

Motion explains a change. It never decorates.

- **Use the tokens:** `animate-pop-in` / `pop-out` (menus, 200ms),
  `animate-panel-in` (240ms), `animate-msg-in` (180ms), `animate-fade-in`.
  Movement eases with `cubic-bezier(0.22, 1, 0.36, 1)`; fades use `ease-out`.
- **Panes keep their width while they move.** A side panel takes or gives
  back its room at once, then slides in and out over the window's edge at its
  full width with transform and opacity only (`animate-panel-beside-in`,
  240ms), so the chat rewraps once instead of on every frame and nothing in
  the panel rewraps. Words leaving a control fade, drift a few pixels and soften
  rather than being cut off; they never wrap mid-way.
- **300ms ceiling.** Only first-run onboarding may run longer. A streaming
  reply's first words show the frame they arrive; each block after them fades
  in over 180ms, `ease-out`, once.
- **Nothing scales in from zero.** Things grow from about 96% and fade.
- **Hover and press transitions are 120ms** on colour and opacity only. Don't
  animate layout. One exception: buttons (`.ui-button`, `.ui-icon-button`)
  and the sidebar's bot rows and pinned bots shrink to 98% while pressed, over
  50ms, and not at all with reduced motion. The stylesheet does this; don't
  add your own press scale.
- **No loops** except a live status that is really live: a bot working and, in
  the Studio, a link in use and work under way between two bots.
  Never animate something just to draw the eye.
- **Mascots hold still at rest.** A mascot moves while its bot is doing
  something, for a beat that explains a change, and under the pointer (its
  eyes follow, it blinks). Every change blends in over about 300ms, and it
  settles and stops when the reason ends. The Studio's idle gesture is the one
  exception ([section 1](#1-principles)).
- **The Studio's camera and tree move in 260ms at most.**
- **Respect reduced motion.** Pair every transition with
  `motion-reduce:transition-none` and every animation with
  `motion-reduce:animate-none`, or gate it in CSS on
  `prefers-reduced-motion` and `[data-reduced-motion="true"]`.

## 11. Words

The words are part of the design. Write the way a calm, competent colleague
talks.

- **Sentence case, short sentences, no exclamation marks.** No marketing
  excitement inside the app.
- **Buttons say what they do:** "Save", "Connect Gmail", "Delete bot". Not
  "OK", "Submit" or "Yes".
- **Errors say what happened and what to do next:** "Couldn't reach Gmail.
  Check that you're online and try again." Never blame the person, never show
  a raw error code without a sentence before it.
- **Start from what the person notices.** This is the MegaDmz voice; its rules
  for Portuguese, with examples, are in
  [`docs/localization-pt-br.md`](docs/localization-pt-br.md#the-megadmz-voice).
- **Name controls exactly as they're labelled.** If copy says "open
  Automations", the button reads "Automations" (a test checks this).
- **Use the product's words.** "DmzBot Cloud" or "the Cloud", "cloud
  desktop", "This computer", "AI", "Organization". The vocabulary tests list
  the retired ones and the internal words to avoid.
- **Show values, not explanations.** "Theme · Marinho" beats a sentence about
  themes. "Your name · Not set yet" beats an empty field with grey text.
- **Empty states are one line and one action.** Say what goes here and how
  to add the first one. No paragraphs, no illustrations made for the occasion.
- **Never promise.** No "coming soon" and no teasers for unbuilt features.
- **Use "…" (one character)** for work in progress ("Saving…") and for a
  command that asks for more before acting ("Rename…").
- **Every string goes through `t("…")`** with its English in
  `src/locales/en.json`. Changing the English of an existing key makes its
  translations stale; follow [`docs/localization.md`](docs/localization.md).
  Placeholders are never labels: a field has a visible label or a clear
  `aria-label`.

## 12. States

Before a UI change is done, it handles each of these:

- **Default, hover, focus-visible, pressed, disabled.** The shared classes
  dim disabled controls themselves; a custom row uses `disabled:opacity-50`
  and drops its hover fill. Say why it's disabled when the reason isn't
  obvious.
- **Loading.** Keep the layout steady; reserve the space. A spinner only if it
  takes over 300ms. No skeletons for things that load in under a second.
- **Empty.** See [section 11](#11-words).
- **Error.** Inline, next to what failed, with a way to retry.
- **Long and odd content.** A 60-character name, a 2,000-row table, an emoji,
  Arabic or Hebrew text, no avatar.
- **Narrow window, touch screen, light and dark skins.**

## 13. Simple and Advanced mode

`useAdvancedMode()` from `src/lib/interface-mode.ts` tells you which mode is
on. Simple is the default for new installs.

- **Simple mode shows what a person needs to talk to bots and get work done.**
  Tokens, usage, inspectors, raw logs and developer tools belong in Advanced.
- **Advanced adds; it doesn't rearrange.** The same thing sits in the same
  place in both modes. Advanced may show more rows or more detail.
  One exception: where Advanced already shows something in place (a bot's
  threads as a tree under its row), Simple may offer a shortcut to the same
  thing there instead of a second copy of it: a menu, or the threads unfolded
  under the bot's row, that opens on a click of a small chevron, never on
  hover. A second: Advanced mode's composer puts
  the field on its own line with a footer row under it, and the model and
  effort picker sits in that footer, next to the + menu both modes share.
- **The bot card has the same blocks in both modes;** Advanced adds rows.
- **The Studio is the same in both modes;** Simple shows fewer kinds of node.
- **Switching modes never loses data.**

## 14. Accessibility

- **Never remove the focus ring without a replacement.** The global
  `:focus-visible` ring uses `--color-focus`. Menu rows show focus as their
  hover fill; text fields colour their border.
- **Everything works from the keyboard.** Menus move with the arrows, Home and
  End, type-ahead, Enter and Escape (`src/components/model-menu-keys.ts`,
  `src/lib/menu-keys.ts`). Tab never lands on something hidden.
- **Hover-only controls also show on touch and on keyboard focus.** Pair
  `group-hover:opacity-100` with a `touch:` rule and a `focus-visible` or
  `focus-within` rule. A test enforces this.
- **Disclosures** use a button with `aria-expanded` and `aria-controls`, and
  hide their content with the `hidden` attribute.
- **Dialogs trap focus and give it back** (`useModalDialog`, or
  `ConfirmDialog`, which does it itself). A destructive
  confirmation focuses Cancel, so a stray Enter never deletes anything.
- **Use the right role:** `role="switch"` with `aria-checked` for switches,
  `aria-pressed` for segmented buttons, `aria-live="polite"` or
  `role="status"` for messages that appear on their own.
- **Contrast:** text 4.5:1, focus rings and control edges 3:1, on every skin.
- **Chat text and inputs use `dir="auto"`** so mixed-direction text reads
  correctly.

## 15. What the checks enforce

| Check | Rule |
|---|---|
| `pnpm check:contrast` | Every skin's text clears 4.5:1 on its surfaces |
| `src/lib/skins.test.ts` | Every skin defines every token |
| `src/lib/control-scale.test.ts` | Button heights 32 / 28 / 24px, on skin tokens |
| `src/components/Select.guard.test.ts` | No native `<select>` |
| `src/components/touch-actions.test.ts` | Hover reveals have touch and focus versions |
| `src/components/chat-dir-auto.test.ts` | Chat inputs use `dir="auto"` |
| `src/lib/copy-text.guard.test.ts` | Clipboard writes go through `copyText` |
| `src/locales/vocabulary.test.ts`, `everyday-words.test.ts`, `words.test.ts`, `welcome-words.test.ts` | Product words, no internal words, no retired names, no em dashes in the welcome |
| `src/locales/pt-br-voice.test.ts` | Portuguese: a next step in every error sentence, no joining em dashes, no retired words |
| `pnpm i18n:check` | Locale structure, placeholders, stale translations |
| `scripts/testing/file-size-ratchet.test.ts` | No file grows past its line limit |

## 16. Before you open a UI pull request

- [ ] It follows sections 1–14, or the PR changes this file and says why.
- [ ] Only tokens, the radius scale, the type table and existing components.
- [ ] Checked in **Marinho and Marfim**, in **Simple mode** (and Advanced
      if you touched it), at 1440×900 and at a narrow width.
- [ ] Every state in [section 12](#12-states) handled.
- [ ] Works with the keyboard alone; focus is visible throughout.
- [ ] New strings go through `t()`, with English and `pt-br`; `pnpm i18n:check` passes.
- [ ] Before/after screenshots in the PR for both skins; a short video for
      anything that moves.
- [ ] Screenshots use test data, never real accounts, names or messages.

## 17. Identity and access

The server mode of a company's installation (change 2026-12-12-07) has accounts, and with them screens the rest of this
file would not allow. These are the exceptions, and the rules that go with them.

- **Pages Settings did not have.** **Security** holds the server's sign-in policy and its email server; **People** holds
  the roster and invitations; **Profiles** holds the named sets of permissions; **Audit** holds who did what, access
  events and server activity together. All are where [section 2](#2-where-things-go) says settings go: App-wide settings
  live in Settings. Each asks for its own permission, in Simple too.
- **Groups** (change 2026-12-13-11) holds the company's groups and who is in each. Every active person reads the tree;
  what only some may change is not shown to the others, and a person who is not in a group sees no names in it. A group
  opens inside the page, like a profile; archiving asks first, because it cannot be undone. A group's page holds its
  responsibles and people, its bots and coordinator, and, for whoever manages it, context with its versions, pause,
  memory, computer, skills, template, defaults for new bots and settings applied to the bots already in it, plus its room.
  Bots in no group are listed beside the tree, for whoever manages bots.
- **Hide what the person can't use.** A page, control or action whose permission the person lacks is not shown; the
  server refuses it anyway. The one exception is the profile editor, where a permission the editor cannot give stays in
  its place, **locked with the reason written under it** ("You don't have this permission"), because the list is also
  how the profile is read. A whole profile out of reach opens read only, with one sentence saying why.
- **Rows that open** (People, Profiles) are `DataList` rows with `onOpen`: the whole row is one button with a chevron,
  initials lead a person, up to two short columns follow and fold under the title on a narrow screen. A row with its own
  actions (a pending invitation) does not open.
- **The profile editor lives inside the page**, not in a dialog: a way back, the name, then one switch per permission in
  groups, each group saying when it brings a code by email with it. What is not saved survives leaving the page. One
  sticky bar at the bottom holds Save, how many people the change reaches, and whatever the server answers: the refusal,
  the conflict with its Reload, "Saved.". The answer shows where the click was, however long the list.
- **A person** opens in a `.ui-modal`: profile and code override are saved with the button, the other actions run at
  once, except the one below. Locked is said on the e-mail line, and turning someone off is in `danger`.
- **What another click can't undo asks first** (change 2026-12-27-25, the one exception to "No new asks" besides the
  password): cancelling an invitation, asking a person for a new password and revoking a script token. Each uses
  `ConfirmDialog` with one sentence saying what follows. Turning a person off (turning on undoes it) and signing out,
  a person or a device (it only asks for a new sign-in), stay at one click. A failure is said where the action was.
- **One new confirmation: the password dialog.** A sensitive action (an account's role, an invitation, a token, the email
  server) asks for the password again, and the code when the account has one, in a `.ui-modal` made with
  `useModalDialog`. It then repeats the action by itself. It is asked because nothing else proves the person
  at the keyboard is the account's owner.
- **Public screens** (sign in, code, forgotten password, reset, invitation, first set-up, invalid link) show before
  anyone has a session. They take one column of 420px at most, centred on the `app` surface, and 16px of margin under
  480px. They carry the MegaDmz signature ([section 7](#7-icons)). They say nothing an unknown visitor must not learn:
  a wrong address and a wrong password read the same, and a blocked account reads as a wrong password.
- **Fields** are `TextField`s, with `autocomplete` `email`, `current-password`, `new-password` or `one-time-code`. Enter
  sends, an error moves focus to the first field with one, and a sent form keeps what was typed except the password.
- **A link's secret never stays in the address bar.** The token comes in the fragment, goes by `POST` and leaves the
  address at once.
- **Errors** follow [section 11](#11-words): what happened and what to do. A countdown never announces each second.
- **Bot access, in server mode** (change 2026-12-13-04). Only a person who holds `bots.manage` sees the bot's access
  screen, in the bot's settings; everyone else sees no control that shares anything, because the server refuses it and
  a conversation is never shared. It is one card: a sentence, the Everyone row (what every person gets, with its own
  level control, back to No access too), a people search, and one row per person
  (initials, name, email) with a `Select` level control named by the person (No access, Can view, Can chat, Can edit).
  A person's control shows the higher of Everyone's level and their own; when Everyone gives it, the row says From
  Everyone and the levels below it are disabled.
  The owner's row says Owner and the row of who manages bots says Manages bots, in words and with no control. A change
  saves at once; the line under the list says Saving… or Saved, and a refusal shows in `danger` under it. Loading, the people that could not be read (with Try again) and "Only you use this bot." are all said in words.
  At 390px, each person has a block with the level under their name and email. The level, search and retry have
  44px targets. The names truncate with the full name available, and the list never scrolls sideways.
  The owner picker keeps the selected mark and gives keyboard focus its own ring. The gallery is
  `people-preview.html`.

## 18. Studio

The organisation as a tree on a canvas, and the app's first page (change 2026-12-27-86).

- **Three weights.** A bot is a card with a surface, a border in its own colour and its mascot. A unit is a discreet
  label over a shaded area that holds what is in it. A resource is almost text. Nothing else on the canvas competes
  with a bot.
- **State is three signals:** a mark with a shape of its own, the word, and the mascot's expression. Colour alone never
  tells two states apart. From afar the mark stays when the word does not fit.
- **Focus keeps the context.** Pointing at a node, or selecting it, lights the way to the company, its branch and what
  it is linked to; the rest fades to 40% and stays as usable as before. Nothing disappears.
- **A line is a permission.** Links have a word and a stroke for each state, and from afar the ones between two units
  become one, with the count. The only other line is work under way, in the look of activity alone: a row of beads,
  moving while it runs and still, with its words, while it waits. The legend names every stroke in sight.
- **The middle goes in, the edge puts in order.** A group let go on the middle half of another's card goes inside it; near
  the edge it takes its place between the two. A tool goes to a bot, a group or the whole company. What cannot take it fades,
  and the pointer says why. The menu has the same destinations, for the keyboard and for touch.
- **A link is pulled from the node in focus,** by the point at its corner. Where it may land stays lit, the rest fades,
  and the pointer says why over it; the line is dashed until the yes. "Link to…", in the node's menu and on the row of
  the list, asks the same without dragging, each destination with why not under it. The question carries the terms, and
  a change of them asks again.
- **What changes hands is told by how it arrives:** given by the group, brought by the work, or the bot's alone, each
  under its own heading in the question. When something changes meanwhile, the question is asked again and says so.
- **A group being put together says so in words,** on the map, in the list and on its page, only to who manages it. Its
  activation is a question like a move's: who starts to work, what is still missing with a way to each, Activate and
  Cancel, then Undo. What is missing warns and never blocks; a bot missing a connection it asked for is named to who manages the group, with a way to open its card.
- **What a bot changed is outlined, with the words** "Changed now", or "Changed now, inside" on what stands for a
  closed branch; in the list, on the row. One notice says it, with Undo and See on the map; the camera moves only on
  that button, and the outline leaves with the notice.
- **Balloons come from a fixed catalogue** of things that really happened: writing, a reply, done, needs you, passed
  on, failed. No model and no chance picks one. Three at most, the ones that need the person first, from the third level
  on.
- **A bot's request waits on the map** (change 2026-12-27-91). What a bot asked and still needs the person's yes opens
  one panel at a time, beside the map on a wide screen and as a sheet under it on a phone, so that the node stays in
  sight; the node it would touch says so in words. It never takes the focus, and while a question of the person's own is
  on screen only those words stay. Yes and No answer the conversation's card; a preview that changed is shown again and
  asked again, and one that did not load says that nothing changed and offers no yes.
- **History is a view of its own,** in place of the map and the list: newest first, narrowed to the node in focus with a
  way out. A row says what changed in sentences, who and by which way; its button leads to the node. Undo there always
  shows the preview and asks for the yes, and a refusal shows the reason alone. What has no undo says so. A bot's card
  that no longer undoes, since that gives back access, drops its Undo and offers the way here, to the line
  of its change.
- **What wakes a bot stands on the line to it.** A trigger is a row of the link between a channel and a bot: what wakes
  it in a sentence, its state in words and who answers for it. Turning one on asks what it may do alone; who may not
  change it gets the sentence without the words or the names of the groups, and no control.
- **A group's "+" is a short window** (change 2026-12-27-89): name, model and group, then each thing the bot will be born
  with beside where it comes from, and what will stay under "What's missing" with why. It is one request; everything
  else opens from "More options".
- **A connection is a row with its origin in words** and a switch only for who may flip it; who may not reads On or Off.
  Off holds at once, with Undo; on, or a yes to a request, is shown under the row first and then applied. A request says
  whose words the reason is, and a bot's node says in words that it has requests, only to who configures it.
- **A person opens in place** (change 2026-12-27-90): their role and groups on top, then only the reader's own part,
  under its heading: their channels to the person, the links it may undo to who administers channels, the account to who
  administers people. In the list and with Enter a person opens; a bot of theirs shows from a button beside the row.
- **One node open per bot.** A switch or a short choice is changed in place, reading opens a card beside it, and long
  text, many fields or long lists open a modal born from the node. A modal never opens another modal.
