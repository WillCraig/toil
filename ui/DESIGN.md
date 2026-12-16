# Toil UI design rules

The rules a screen in Toil UI follows, for anyone, person or coding agent, who changes one. They sit under
the repository's principles 4, 11 and 12 (CLAUDE.md) and say how those look on screen. The reader is someone
on a team who builds things but may not live in code: the screen is quiet and dense, and detail is one step in.
Every value below is a real token; use the token, never a literal colour, size or font.

## Layout

- **Dense lists over card grids.** One row per thing, columns that line up, hairlines between rows. A card is
  only for a thing that is itself an object you pick up or move: a board card, a dialog, a popover.
- **Structure from spacing and hairlines, not boxes.** A section is a heading and space; a row ends in a
  `1px solid var(--line)` rule. Never a box around a box.
- **One focus per screen**, the thing to read first. The rest is one step in: a row that opens, a chevron that
  expands, a menu. Nothing is removed, only layered (principle 11).
- **Every width:** 375, 768 and 1440px, in every theme. A row of columns stacks under its name when narrow, and
  each figure then says what it counts. Prefer a container query on the list to a media query on the page.

## Type

- Fonts are the theme's: `--font-body` for everything you read, `--font-mono` for keys and code only,
  `--font-display` for page titles. Never name a font family in a view.
- Working text (rows, cells, notes) is 13 to 14px: `0.8125rem` or `0.875rem`. Chips are `0.75rem`. Page
  headings keep the scale in `src/app.css` (`h1` to `h3`).
- Weights 400 and 500. Bold is for a page heading the theme draws, not for emphasis in a row.
- Figures use `font-variant-numeric: tabular-nums`, so columns of numbers line up.

## Colour

Each theme sets one palette per scheme (`themes/<name>/theme.json`, turned into custom properties by
`src/themes.ts`). A view uses only these roles:

- **Neutral ramp:** `--bg` (the page), `--surface` (a band or panel), `--raised` (a card, a field, a popover);
  `--ink` for text, `--muted` for secondary text, `--line` for hairlines and borders.
- **One accent:** `--accent` with `--accent-ink` on it, for the primary button, the selected tab's marker and
  a chart's own line. `--link` for a key or a link that leaves the app; `--focus` for the focus ring.
- **Status hues, only for status:** `--ok`, `--warn`, `--danger`, and their surfaces `--tint-*` and borders
  `--edge-*` (`src/app.css`). Green, amber and red mean done, needs a look and failed or blocked; never use them
  to decorate, to tell categories apart or to make a number stand out.
- Colour fills a whole surface or isn't there: no single-side stroke on a card, row or callout. A selection
  marker under a tab is not a stroke.

## Spacing, radius, borders, shadows

- **Spacing on a 4px grid:** `0.25rem` steps (`0.25`, `0.5`, `0.75`, `1`, `1.5`, `2rem`).
- **One radius:** `var(--radius)`, which each theme sets (0 to 6px). Chips use `--chip-status-radius` and
  `--chip-tag-radius` (`src/views.css`). No other corner.
- **Borders are hairlines:** `1px solid var(--line)`. A stronger edge is `--edge-*` on a status surface only.
- **Shadows only on floating layers:** a menu or popover (`.popover`), a dialog, the Ask panel, the copy of a card
  being dragged. Never on a card, a row or a button at rest.

## Chips and badges

- **A chip is for status or priority only:** an item's state (`StatusChip`), a verdict, a run's state, an
  insight flag (blocked, failing build). Pills in a tint of their tone, `.chip` and its kin in `src/views.css`.
- **Everything else is plain grey text:** a source or tool ("Jira"), a category ("Keep the lights on"), a
  connection, a type, a label. Write it as `--muted` words, joined with commas or a middle dot.
- A chip you can press keeps a border (a border always means pressable). Don't add a new chip class; use one of
  the kinds `src/views.css` already draws.

## Controls

- Anything that acts or moves within the app is a button; a link only leaves the app (an item in its tracker, a
  doc page), opens in a new tab and carries the external-link mark. A step to another page is `NavButton`.
- A whole row can be the control: one anchor stretched over the row, with the row's own buttons above it.
- Targets are 44px tall (`.btn--sm` is 32px to the eye, 44px to the finger). A control appears where it is used,
  or in the row's menu, never as one more button on every row.
- A control that starts an AI agent run leads with the theme's `AgentMark`, the same mark everywhere.

## Icons

- One set, `src/components/icons.tsx`: strokes on a 24 grid, `currentColor`, 1.5px, `aria-hidden`; the word
  beside an icon carries its name.
- No sparkle, star or magic-wand icon for AI, and no emoji. An agent is marked only by `AgentMark`.
- Never a font glyph or a unicode character standing in for an icon.

## Motion

- Motion only explains a change: a page drilled into, a section opening, a card arriving in its new column. Use
  `--dur-1` (hover and press), `--dur-2` (a section) and `--dur-3` (a page), with `--ease-motion`
  (`src/motion.css`).
- Everything stops under the operating system's reduced motion and under `data-motion="reduced"`; the change
  is then instant. No looping or decorative animation in a view.

## Words

- **Plain words, always.** A pull request is a code review; toil's own term is one hover away. No theme
  metaphor or flavour in anything a person reads to act: labels, buttons, headings, errors, figures.
- **Labels are nouns; buttons are a verb and its object** ("Open the board", "Sync now").
- **Helper text is one sentence at most.** More goes behind the (i), with a Read more link.
- **Say each fact once** on a screen. No filler ("Here you can see…").
- **An empty state is one line and the action that fills it.**
- **Unknown is a dash, not zero** (principle 12): `<Unread />` or `<Figure />` from
  `src/components/unread.tsx` draws `–` and says "not read yet". A `0` is a real count. A sentence that claims
  an absence ("No sprint") needs a reading behind it.
- Errors stay on screen in plain words, with what to do next. Never behind a tooltip.

## Before you call it done

Look at it, at 375 and 1440px, in Crate and one other theme, light and dark. Ask of every element: does
someone need this to act right now? If not, move it one step in.
