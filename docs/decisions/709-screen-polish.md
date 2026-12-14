# Screen polish, part 2: plain status lines, quieter stand-up, Work mix zeros, Classify words (#709)

The thirteen items left over from #686's product review, in the issue's order. Each is a screen-words
or quiet-screen fix (principles 11 and 4); none changes a toil command, a figure, or a contract.

- **Agent status lines never show a tool's name.** One table (`ui/src/tool-words.ts`, `toolWords`) turns a
  tool or live command into plain words — "reading the ticket", "searching the items", "checking the
  diagram", "counting the work" — with two shapes: after "Claude is …" on an assignment's live line, and
  after the colon on Ask's status line ("Reading saved data: the ticket's history"). An unrecognised tool
  reads "reading your data": every tool an agent has here only reads, so that is true, and vaguer beats a
  raw name. The assignment line keeps its more specific readings where the transcript names an item
  ("reading Jira SCRUM-15 and its parent"). Run details on an assignment page still list the tools by
  name: that page is the evidence, and approving is what it is for.
- **Stand-up write-up: fact numbers leave the prose.** The agent is still asked to end each sentence with
  the facts it rests on (so `factsCited` counts the same), but the screen strips a parenthetical that
  holds only fact numbers (`withoutFactRefs`) and puts the numbers behind one "N facts checked" control,
  whose buttons still mark the lines in the report. A parenthetical saying anything else is kept.
- **Work mix: zero rows and one-group splits are hidden.** "How it was decided" drops a source that
  decided nothing, and drops "Not sorted yet" at 0% too; a source never read stays, as a dash
  (principle 12). A split whose result has one group draws no bar: the menus, a note saying there is
  one group and nothing to compare, and the source line stay, so the split can be changed. "What
  changed" says "Not sorted yet" where the pivot's own words say "Unsure": the relabelling happens in
  the screens' words (`inScreenWords`), so the core pivot, CLI and agent keep the pivot's word.
- **Charts say why items were left out, on the source line.** When a chart left items out, the count
  and its coverage notes now read together on the line ("107 items left out: Components weren't read
  for …"), instead of the count sitting behind a link. The source's second sentence stays behind the
  button, as does every note when nothing was left out.
- **Classify explains itself where it summarises.** The "How it's doing" summary line gains "(answers
  people kept, of those already decided)", so the figure explains itself while folded. A disagreement
  row's tag names both answers in view ("Its label says Feature, but your rules say Keep the lights
  on"); the row's (i) still holds the reason in full. Apply cards say "Changes to Azure DevOps" (the
  tracker's product name, from the items' own area) instead of the connection's id — the issue's
  "legend jira / ado / github" read as the per-connection apply cards, which are headed the same way.
  The connection's id survives only where it is the thing to find: the writes-off instruction names
  the row in Settings, Connections, and the card's `data-apply` keeps it.
- **Ticket rules show plain titles.** Built-in sets read "Given/When/Then acceptance criteria",
  "Written as a user story" and "A bug that can be reproduced"; any other set's slug reads as its words
  ("team-stories" is "Team stories") (`standardTitle` in `ui/src/rules.ts`). The same titles replace
  the slugs in the settings picker, the library cards, the editor heading and the save/remove
  outcomes, and in the readiness rows' "From …" line, where the slug showed in the same place.
- **Assign dialog: not set up is greyed, short, and linked.** A disabled adapter row is muted whole
  (name included), says "Not set up" with the detail on hover, and one line under the group links to
  Settings, AI agent. The package name a person is not being asked to approve never shows.
- **Ask: "How sure is this?" says what would raise it.** `howSure` returns a `raise` fragment per
  slipped check ("sync again so builds can be read", "sync again for fresher data", "have at least 3
  items to go on", "ask again, so it names only items its tools returned", "fill in the missing detail
  on more items"), shown as "To raise this: …"; at High it is null, there being nowhere to raise to.
- **Board: the tint means action now; its own column is calm.** A card is tinted only for a weight-3
  insight (blocked, a failing build, aging); the flag and the "needs attention" filter still count
  weight 2, a look rather than an act, so their counts do not change. Dropping a card on its own column
  is a neutral verdict ("Already in To do", grey dashed column, no pink): `dropVerdict` returns
  `here: true` for it, and only real refusals (another lane, Unknown, a column that cannot take the
  card) draw the danger colours.
- **Summary: internals out, and the load row says which button.** The code briefing's badge reads "No
  AI agent used" (its tooltip "By Toil UI, no AI agent"), and every user-facing "its CLI's default
  model" is now "model not named" (who wrote a briefing, a run's details, the agent picker, usage).
  The unsigned load line adds "Press “Set a work-in-progress limit” to set one and check load; “Open
  the board” only opens the board."
- **Worklog: coverage below the day.** A day's lines lead; what the cache cannot vouch for is one
  folded "Coverage: N gaps" below them, before Sources (the stand-up's own pattern). The exported
  Markdown is unchanged, coverage section and all.
- **Code reviews: the size gets its legend.** Under the waiting table, one line says what XS to XL are
  (built from `SIZE_LINES`, so it cannot drift) and that the number is lines changed (added plus
  deleted) and files, the five squares splitting added from deleted.
- **Command palette: "Open the saved architecture diagram"**, a whole plain instruction in place of
  the fragment "The saved C4 diagram, drawn". The search text still matches "c4".
