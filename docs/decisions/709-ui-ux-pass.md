# Toil UI: quieter screens for a builder who isn't technical (#709)

The team's UI and UX review of 2026-12-14, taken together in one change on top of
Will's screen polish (#733). Each entry is a default the maintainer can overturn.

- **The home page is a list, not a wall of cards.** `ui/src/views/ToilProjects.tsx`
  draws one row per Toil project: its name, its sprint line ("Sprint 42, 3 working days
  and 18 of 21 points left", what is left, as the Summary's headline says it) and its
  next step. The count strip and the per-card trend
  figures came off; they are a click away on the Toil project's Summary. Working days,
  not calendar days, so the list says what the Summary says.
- **The Summary leads with what to do, and folds the rest.** `ui/src/views/Overview.tsx`
  keeps the briefing's lead and the next step on screen; "Stand-up and charts" (or
  "Charts" with no worklog) and "Full briefing" are two buttons on one row, each
  opening its own body below. The fold remembers itself (`toil-ui.summary-more`).
  Hidden blockers and Ticket rules sit beside Open the board as secondary buttons,
  each opening its section of the Backlog.
- **One Backlog tab, with sections.** Command Center became Backlog
  (`ui/src/views/CommandCenter.tsx`, the tab's id stays `tickets` so saved addresses
  keep working): Ready check, Sort, Rules and Hidden blockers, each with its own
  address (`…/command-center/{sort,rules,hidden-blockers}`) and a count that is a dash
  until it has been read (principle 12). Classify's old addresses
  (`/classify`, `/board/classify`, `/job/classify`) open Sort.
- **The ready check reads as one sentence per ticket.** A slate line first ("N ready
  to start", or "Nothing ready to start" once read), then the verdict filter, then the
  table; each verdict is a dot and a word, and a missed rule shows as "Acceptance
  criteria, +2" rather than a row of badges.
- **Board cards carry their category in the foot line as plain text**, not a chip, so
  the card has one coloured thing at most.
- **The header carries no theme picker.** The theme is chosen in Settings, Appearance,
  or from the palette; the header keeps the views, Search and Help.
- **Feedback and notifications live in the Help menu.** The bell shows only when
  something is unread; Help, Notifications opens the list at any time, and Feedback
  opens the same dialog it always did.
- **Usage moved under Settings, General, Advanced.** It is a figure few people check,
  so it is a step further in (principle 11). The old `#/settings/usage`,
  `agent-usage` and `caps` addresses redirect to `#/settings/general/usage`.
- **"Set things up step by step" came off Settings.** Setup still has its own address
  (`#/setup`) and the palette and the first run lead to it.
- **Themed wording starts off.** Plain words are always on; a theme's own wording and
  agent voice are each one switch in Settings, Appearance (`ui/src/theme-choice.ts`).
  The layout check and smoke turn wording on (`wording=on`) so every theme's words are
  still held to the layout.
- **Setup's first step says what a link allows.** "Toil UI changes your tools only
  when you press a button. A link you make allows that; Make read only turns it off at
  any time." That keeps principle 2's first-run promise (a link allows changes, and the
  switch is named) in words a reader parses on the first pass.
- **Shorter copy everywhere a person reads to act.** Setup's welcome and second step,
  the agent settings, the duplicates note and every game theme's ledes were trimmed.
- **The header's views fold into a Menu when they don't fit**, measured again once the
  theme's fonts load (`useCrowded` in `ui/src/App.tsx`), so a theme with a wider face
  doesn't push the header onto two lines.
- **`ui/DESIGN.md` is the one page of visual rules**: surfaces, spacing, type, the
  shape of small things, and what a hover does (a card's border darkens; nothing
  lifts). The README links it.
- **Team's lede names unmatched accounts only when there are some**, and the review
  queue reads "Code reviews waiting", the everyday word (principle 11).
- **A board card's status chip shows only when the tracker's word adds to the column**
  ("In Review" under In progress); "To Do" under To do said nothing.
- **A board card spells its flags out.** Each flag is its icon and its word, on a row
  of its own under the title, two at most and then "+N more". Two words are said
  shorter on a card so the row fits a phone: "Old" for open a long time and "No build"
  for a code review with no build, each with its full words in the tooltip. A tooltip
  shows only where it adds to the word, and "No estimate" is left to the foot line,
  which already says it.
- **An AI agent's category reads as a suggestion until a person confirms it.** A card
  says "Suggested: Feature" in grey, with the agent's reason in its tooltip, only where
  no label, rule or person decided the item; a decided category stands. It is marked by
  the word, not by fading, which would fail contrast. Confirming stays in Backlog, Sort.
- **No legend for XS to XL on the board.** The board shows no T-shirt sizes; they are
  the code-review sizes on Code reviews, which already explains them.
- **The item panel's provenance is two badges.** "By an AI agent" or "By code" beside
  Why it's here, and "Source" beside the key; each opens its full sentence on hover,
  focus or press. The read sentence now says "Last changed there" where it called the
  item's last change a read time.
- **The Backlog's count, filter and tally share one row,** wrapping under the count at
  768 and 375. On a phone each row stacks: key and title, then the verdict and the
  rest, with no labels, since each value names itself.
- **Not sorted yet and Unsure stay two words for two ideas.** Not sorted yet is an item
  nothing has given a category; Unsure is a person's answer that takes it off Sort's
  list while it still counts as not sorted. Every count of items left out now says why
  on the page, and the agreement (i) says what agreement measures.
- **An (i) is kept only where it defines a term or carries evidence** (98 became 77),
  and every help text is 25 words or fewer, which a test now holds. Settings pages lost
  the heading (i) that repeated their cards, and Appearance went from nine to five.
- **One name per screen, slice B.** AI agents (not Agents or Agent inbox), briefing (not
  Analyze or analysis), Summary and Backlog in the tabs, Sort for the section. Routes
  and code names are unchanged. A briefing is still recorded as "Analyze"
  (`ANALYZE_LABEL`): the briefing's own question looks back for runs asked that way,
  and every briefing already kept carries it, so the screen reads it as "Get a
  briefing" instead.
- **A hover that only repeats its label is gone** (eight "In toil: …" hovers whose old
  name was the screen's new one). Icon-only buttons keep theirs, since it is the label.
- **A failure reads apart from amber in every theme.** Some themes' failure colour sat
  so close to their amber that a blocked item hid among the ones needing a look.
  Sprawl, Frontier's dark and Realm's dark now use a red at 5:1 or better. Crate keeps
  the orange the maintainer chose (2026-12-08, `710-crate-modern.md`), moved as far
  from amber as its pinned hue allows (hue 17°, `#ff7a45` dark and `#a83a0c` light).
  The terminal's copies follow. Home draws a blocked count in that colour only when it
  isn't zero.
- **A theme changes the look, never the data.** Realm's cards had an "Epic:" line no
  other theme showed; it is gone. Plain's agent mark was a sparkle, which DESIGN.md
  rules out for AI, and is now a plain robot face. Overworld's and Harvest's Summary
  headline is set in their readable face, not the pixel one.
- **Sample data is said once.** The banner carries the read time, the line under the
  header shows only after a change, and Home's Read column says "Sample data, read 13
  Oct 2026", the time on hover.
- **Board cards drop what the rest of the board already says.** The separate attention
  flag is gone (the chips say why), Stale folds into "+N more" beside a stronger flag,
  and the tracker word shows only when the Toil project reads from more than one.
- **No box around a box.** The board, the Backlog's items, Team's figures and the
  Settings sections lost their outer frame; a heading with space under it does the
  grouping. Frontier's and Realm's heading tabs stand as labels there.
- **Backlog rows open the item in the app**, so they are quiet row buttons, not links,
  and the Status column uses the board's chip.
- **On a phone, AI agents gets a row of its own** with its whole word and its count
  (in a menu, "waiting on you" would hide), and the Backlog's four sections are a 2 by
  2 grid.
- **The item panel reads as a page header, then facts.** Key, Source and Close on one
  line; Open full page and Open in Jira on the next; the facts line holds no button and
  never splits a key or "5 points". Provenance is muted text that opens its detail,
  Next step sits on the plain surface (green means done), and labels are sentence case.
- **The Summary has one row of briefing controls.** Get a briefing sits beside How was
  this worked out?; View latest briefing and Earlier briefings open from inside Full
  briefing (and the palette and their addresses still reach them); who wrote the
  answer is muted text after the why line, not a chip.
- **Team is a list.** People are rows, not a grid of mostly empty cards, and "every
  account is mapped" is one line with its action, no illustration, since it is a real
  zero.
- **Nothing but a control looks like one, in every theme.** Frontier's, Realm's and
  Overworld's section headings were filled, framed plaques like the buttons under
  them; they are now the theme's lettering on the page. The Ask bar's ornamental frame
  in Frontier, Harvest, Overworld and Realm went too, since it outweighed the page's
  own headline. The floating Ask panel keeps its theme.
- **A figure is said in words, once.** Overworld's hearts bar left the board (no other
  theme puts a figure there) and reads "3 of 21 points done" in the sprint dialog.
  Overworld's loot and Harvest's crops in a card's corner are small and faded, since
  the column already names the state.
- **The Summary's headline has one measure in every theme,** Crate's size (Starship a
  step smaller for its wider face), so it runs as a line rather than splitting into
  two balanced halves in some themes and not others.
- **The Backlog's sections are marked like tabs,** a bar under the chosen one, each
  count muted after its word. Rows lead with the title in full-size ink, end in their
  chevron, and "Why not ready" is a plain disclosure. A status chip says one word, the
  tracker's, everywhere.
- **The Summary's two folds are disclosure rows,** not outline buttons, so opening
  something in place reads apart from going somewhere.
- **With the item panel open, the Needs attention cards wrap two to a row,** not four
  squeezed columns.
- **Team's three figures are one row**, each with its own control beside it; the save
  button says what it saves ("Save the people list for the team"), and the source line
  sits at the page foot.
- **The Ready check asks "ready to start?" only of work not started.** The list opens
  on items neither done nor in progress, with "Show the N already started" one press
  away (`?show=started`, since `started` is already the start-date filter). Its
  section count, figures and the Backlog tab's badge follow the list, so every number
  is one the opened list shows; an item whose status can't be read stays in, since
  hiding work on a guess is worse. Parent items stay: leaving them out is a product
  call.
- **The Backlog tab's badge is drawn as what it counts**: blocked, in the Blocked red,
  with its words in its name and tooltip. The AI agents count stays amber: waiting on
  you.
- **A pull request is a code review in every sentence a person reads,** the agent's
  answers and theme voices included. Toil's own term stays one hover away, and the
  learning module's line stays as the welcome menu has it.
- **Team's pages use the Backlog's section strip,** so there are two navigation styles
  (tabs and the strip under them), not three. Its pencils carry their words ("Edit
  limit", "Edit people").
- **The Summary's card titles are body text in every theme,** at weight 500; a theme
  test refuses a theme that sets a face on them.
- **Five themes: Crate for work, four game themes.** This pass first kept all eight
  (UI-1 proposed Crate alone); on review the maintainer retired Plain, Overworld and
  Frontier (2026-12-15), keeping Harvest over Overworld. A config or `TOIL_THEME` that
  names a retired theme shows Crate with the `THEME_UNKNOWN` warning, and Toil UI opens
  a remembered pick in Crate, so nothing that worked stops. The site, the feedback
  emails and the terminal's base palette wore Plain's colours: they now read the same
  values from `site/src/data/brand-palette.json`, so none of them changes. The favicon
  is one mark per theme (Plain alone had one per scheme), the strict accessibility
  theme is Crate, and the font pairings lose the slab pair, whose faces were
  Frontier's. Unused font packages are uninstalled.
- **Realm reads at a glance.** Its blackletter headings (Grenze Gotisch) and small
  Garamond body were hard work at 12 to 14px. Headings are EB Garamond 600 with lining
  figures, text is Source Serif 4; both were already bundled, so no package is added.
  Cinzel, Alegreya, Crimson Pro and Cormorant were weighed and add a dependency for no
  clear gain; a sans body would lose the manuscript feel.
- **"Toil project" keeps its name.** UI-3 proposed a bare "Project". CLAUDE.md
  principle 10 names it a toil project everywhere and never a bare "project", which is
  Jira's, Azure DevOps's and SonarQube's word, so a person reading both screens can't
  confuse the two. The rest of UI-3 (AI agents, briefing) is in this change.
- **Left out of this change:** the lockfile fix (UI-16, #723), which is its own PR.

## The Ready check as a funnel

The Backlog's Ready check leads with four steps, one line each (`ui/src/components/clarify-funnel.tsx`): Checked,
Needs more detail, Handed off and Ready. The defaults chosen:

- **The label is `needs-clarification`.** Plain words a tracker shows as they are, with no space (Jira refuses one)
  and no comma or semicolon (Jira's and Azure DevOps's commands read either as two labels). It is one field,
  `clarificationLabel`, in the Toil project's task settings (`ui/server/assign/task-settings.ts`), saved on Save from
  the Handed off step's menu or the label screen's Change; null means the default. Where nothing saves (the sample),
  a change holds for the page only and the screen says so.
- **The funnel counts the items not started yet that the filter bar keeps**, whatever the verdict or a rule narrows
  in the list, so picking a verdict doesn't empty the funnel above it.
- **Checked means every rule the Toil project names was judged on the item.** Until the rules are read it is a dash,
  and a failed read says why (principle 12). With no ticket rules it says the five built-in checks read every item and
  offers Choose ticket rules, rather than "0 checked". "Check the rest with AI agent" is the Ticket rules check,
  given only the unjudged items.
- **Needs more detail leaves out the items already handed off**, so the figure is what is still to do. Its action
  filters the list to them rather than repeating the list.
- **Picking is a checkbox on each row that needs more detail**, labelled or not (a handed-off item may still be
  clarified with an agent; labelling it again is shown as left alone), and a header checkbox for all of them. The
  bar for the picked items sits under the list and stays in view while it scrolls; a pick the filters have since
  hidden is left out of the bar.
- **Every label write is shown before it is written**, one row an item with its change, and the commands one press
  in. The server works out each item's command from the last sync by the same plan (`ui/src/model/clarify-label.ts`),
  so the page never sends a command; it names the Toil project, not a connection, as the hidden blockers' link does.
  One item at a time, so one refusal never hides what came of the rest; at most 60 a press, as Check with AI agent.
- **Remove the label goes through the same screen**, for every item that reads Ready and still carries the label,
  on one press.
- **A GitHub label comes off at a terminal.** `github issue unlabel` is a delete, which toil never serves to a
  program, so that row says so and the screen gives the line to run.
- **The sample writes nothing**, as its board moves and Classify don't: the label screen shows the plan and says it is
  sample data. The fixture's execute answers the label commands only to a write (`LABEL_WRITES`), for the server's
  tests and the registry check. Four of sample-team's stories carry the label already, one of them since written up
  well enough to read Ready.
- **Clarify with AI agent, for several items, is one press on the agent the Toil project starts on**
  (`clarifyManyWith`, `ui/src/assign/start.ts`), with no picker of its own: an item's page is where an agent is first
  chosen. Items whose Clarify is already under way or waiting on answers are left alone, and the queue's own limit
  decides how many run at once.
- **An item carrying the label says so under its verdict**: "Labelled for clarification", or "Still labelled for
  clarification" once it reads Ready. What toil wrote this session counts until the next sync reads it back
  (`ui/src/labelled.ts`), and the header's changes-applied count includes each write.
- **The sample's card-payments uses the recommended ticket rules** (`user-story`, `acceptance-checklist` and
  `bug-repro`, `ui/src/fixtures/toil-projects.ts`), not `gherkin`, so the demo shows what a new team gets by
  default. PAY-101 and PAY-102 open with a user story and keep their criteria as a checklist (`JIRA_DESCRIPTION` and
  `JIRA_ACCEPTANCE` in `ui/src/fixtures/work.ts`), and every state still shows: PAY-101 reads Ready, PAY-103 misses
  both story rules, PAY-102's verdict is held to unsure, PAY-107 is not judged yet. The sample's Clarify writes the
  criteria as a checklist and takes a why from the first answer ("…, so that …"), asking for one where none was given.

## From Clarify to a pushed branch, as one journey

The agent flow walked end to end on the sample's PAY-107, from Clarify to a code review. Each entry is a default the
maintainer can overturn.

- **The item page leads with one strip of the four steps** (`ui/src/assign/journey.ts` for the rules,
  `journey-strip.tsx` for the screen), replacing the grid of equal run cards under the item's raw id. Each step is in one
  state; a step nobody ran says "Not started" (principle 12); the newest run of a step is where it stands, except that a
  request the tracker queued and nobody started never hides a run that finished, and a run a person took off the queue
  or stopped is history. A Clarify that wrote the plan marks Plan "Done by Clarify". A Verify older than the newest
  Implement reads Not started, since it checked an earlier change. Investigations, renewed runs and older attempts fold
  under Earlier runs. The board card and the Backlog row are left as they were.
- **The next action is chosen in one order**: what waits on the person (answers, the rewrite, a suggestion, a plan to
  keep), then the run under way, then the step after the furthest one reached; a failed step is offered again. After
  Verify it is the branch: Commit, then Push, then the code review. Send to AI agent stays as a plain button for any
  step. The drawer carries the same strip, compact, with its run marked.
- **The start screen opens on the item's next step**, with a done step marked "Done 08:09 · run again" (the clock on
  the same day, the date on another, both UTC as the rest of the screen).
- **A next-step button that starts a step running commands opens straight on the yes**, the step, the agent and where
  it works as one line with Change. The findings are shown on that screen, since the form they used to sit on was
  skipped. Verify never asks for a repository: it works in the newest Implement's copy and branch, and says so.
- **The drawer's next step goes under how the run went**, and where that step has run since, it points to it instead
  ("Verified 08:20. Open the result", as a plain button, so the accent stays on the press that is next). A later run
  that failed doesn't count: the step is offered again.
- **Implement says the order in one line**, "Verify, then commit, then push", the current one on an accent tint (a
  whole surface, not a coloured stroke); Commit or Push carries the accent when it is next.
- **Verify ends with What's next**: the branch, the commit message word for word before Commit (`commitMessage`,
  `ui/src/assign/model.ts`, the same function the server commits with), Push with its address on a line of its own, and
  once pushed a link to open a code review. The link is built from the pushed address for GitHub, GitLab, Bitbucket
  Cloud, Bitbucket Data Center (`/scm/`) and Azure DevOps (`/_git/`); any other host gets a sentence naming it. Nothing
  contacts the host to build it (principle 9).
- **The sample's Verify ends with Implement's branch**, as the real runner's does, and the sample's remote is the
  https form of the Bitbucket Data Center address its Toil project records
  (`https://bitbucket.imagile.dev/scm/pay/payments-core.git`), so the sample shows the code review link.
- **Duplicate work is a warning before the start, not a refusal**: a new Clarify replaces one that still waits (the
  older one is taken off the queue, stopped, or closed with its rewrite dismissed, and its history says by which run);
  a Clarify that plans offers to take a queued Plan off the queue, ticked by default; a Plan says a plan was already
  written; an Implement names an unapplied rewrite and an earlier Implement's uncommitted change. A queued Plan whose
  item has a plan leads its drawer with Take off the queue, and Start goes plain.
- **Starting Implement settles what it takes up**: a Clarify or Plan of the same item that waits only on its leftover
  unknowns (no proposal, question or answer pending) becomes done, with a line in its history.
- **A finished Clarify reads "Rewrite ready."** in the text colour rather than an amber "Partly done.", its unknowns
  are "N still unknown", and "Sent. … starts again with your answers." is shown only while the run it started is
  queued or working.
- **One name for a waiting rewrite: "rewrite to apply"**, on the item page, the board line, the panel's card and the
  drawer.
- **The AI agents button counts tasks, not proposals and questions**: one per run under the panel's Needs you, which
  now holds the tracker's requests to start too, and a failure until a newer run of the same step replaces it or a
  person stopped it. The panel's Needs you heading shows the same figure.
- **Findings move into Run details once a run has ended**; they lead only while it is queued or working.
- **Another run is named by its step**: "Implement with Codex (working)", and a request nobody started as "a Plan the
  tracker asked for, which nobody has started".
- **The start dialog sits above every drawer** (`.feedback-overlay` at 51, over the AI agents panel's 50 and the
  drawers' 30), and its Continue and Start stick to the bottom of a short screen.

## From Clarify to Plan on the Backlog

A design review of the Backlog's flow from Clarify to Plan, on the sample, for a builder who isn't necessarily
technical. The defaults chosen:

- **The sample plays Apply.** The sample's execute answers `jira issue update` with allowWrite as a sample write
  (`ui/src/fixtures/sample-writes.ts`): it keeps the fields (summary, description and `--field Name=value`, Story Points
  read as a number) and lays them over the sample's `jira issue search` until the sample closes, so the item, its Ready
  check, its ticket rules and the Backlog read the rewrite. Every other proposal (a transition, a comment, a review
  request) is played as applied with nothing run, since the sample keeps no board moves or comments. Both say, in a
  note, not an error, that it is sample data and nothing left this computer. The label screen still writes nothing in the
  sample, as before. Real Toil UI is unchanged: the sample write lives only in the fixture's execute and the sample
  queue's apply hook.
- **The sample reads a change back at once.** After Apply, the sample queue reloads the Toil project for its next runs,
  the sample's ticket rules re-read their items when a sample write happened, and the page reloads the Toil project and
  its rules, with no sync to wait for. The header's "1 change applied since" line stays as it was.
- **A rewritten item's rules read not judged yet, unless its own check judged that text.** Verdicts are kept by the
  text they judged, so any change leaves them unjudged. The rewrite's own rules check is kept by the text it judged
  (`keepRewriteVerdicts`), so applying it word for word carries its verdicts over. The sample inbox's own
  `agent:clarify` label is left out of the text that check judges, so it matches the item as the Backlog reads it.
- **Every sample Toil project can run agents.** The sample queue reads all of them, not three, and sample-team gets the
  first repository its toil project names as its sample repo (`~/src/shop`, with its remote), so its items can be
  planned, clarified, built and checked.
- **A bulk press reports one result** (`BulkResult`, `ui/src/model/bulk-start.ts`): one line; the fix beside it only
  where one fits every failure (Sync now, when each reason names it; Choose an AI agent, when none can be asked); Open
  it for each item left alone; and each failure's reason, by key and title, under a closed disclosure. Where every
  failure gives the same first sentence the line says it once ("None started: Toil UI hasn't synced sample-team yet,
  …"); otherwise it says each has its own reason. It sits in the funnel's flow, not in the sticky picked bar, so it
  never covers the list. A reason keeps toil's or the server's fix after its message.
- **Needs more detail counts every item that needs more detail**, the same figure as the list's tally, and says apart
  the ones whose Clarify waits (a rewrite to apply, your answers, being clarified) and the ones labelled already. This
  replaces "N to label", which left out the labelled ones and so disagreed with the tally.
- **A Clarify waits when its newest run is under way, waits on answers, or has a rewrite nobody applied or dismissed**
  (`clarifyWaits`, `ui/src/assign/start.ts`, shared by the funnel and the bulk Clarify). The step's button opens the
  first one that waits on the person, through `assignmentHref`, the route the AI agents panel uses; with more than one
  it says Open the next. The row's mark is a small secondary button under the verdict, in place of the label note, and such a row
  has no checkbox.
- **Start N is "Plan N with AI agent"**: the step it starts is a plan, and the button names it. Its tooltip names the
  agent the Toil project starts on (or "the AI agent this Toil project starts on" before the list is read).
- **Pick from the list and Choose ticket rules are secondary buttons**, as other steps in are. Pick from the list
  filters the list, then scrolls to its top and focuses it, so the first row to pick is next.
- **The board opened from the Backlog says where it came from**, as `?from=backlog` on its address: it lights the
  Backlog tab and its back button says Back to Backlog. Opened any other way it is the Summary's, as before.


## The journey from Clarify to a pushed branch, drained and named once

A second design review walked a non-technical builder from Clarify to a pushed branch, on the Backlog, the item page,
the drawer and the AI agents panel. Each finding, and the default taken where the review left the choice:

- **Ready to start means no AI agent has work on it yet.** Where an item stands is one model (`standOf`,
  `ui/src/assign/journey.ts`, read through `standsOf` in `ui/src/assign/start.ts`): a run that waits on the person or is
  under way, else the furthest step done (planned, built, verified with a change to commit or a branch to push, pushed).
  Ready's figure and Plan N count only ready items to do with no stand; Plan N, the bulk Clarify and the picker skip the
  same ones, each skipped item named by where it stands. A Clarify done with nothing further is not a stand, so a
  clarified item that reads Ready is still slated for its plan.
- **Until the runs are read, Ready is a dash.** With AI agents on and the list unread, the figure reads "– ready to
  start" and there is no Plan button; a failed read says so. With no AI agents at all, no item has a stand.
- **Further along is one line under Ready**, by stand in journey order, each part a quiet small button opening the first
  such item's run through `assignmentHref`. "Next" means the first in the Backlog's order; pressing it again opens the
  same one until it moves on, which is the panel's own behaviour too.
- **A row's mark says where it stands in words**, never an id: the Clarify waits keep their words, and the other stands
  get `STAND_MARK` ("Verified · change to commit"). It is the same small button the Clarify marks are.
- **A finished Verify with a change to commit or a branch to push is under Needs you** in the AI agents panel and counts
  on the AI agents button, while it is the item's newest Verify. Its line says "change to commit" or "branch to push".
- **One name for a rewrite of the item, whichever step proposed it**: a pending proposal that updates the item itself
  (`changesItem`, `ui/src/assign/model.ts`). The drawer's heading is "Rewrite to apply", "Changes to apply" for any other
  change waiting, "Rewrite applied" once it is, and "What it proposed" otherwise; the panel and the board card say
  "rewrite to apply", and other waiting changes are "N changes to apply" (the panel, the board, notifications), never
  "suggestions" or "proposals".
- **While a change waits, the drawer's top action is Review and apply** (accent), which scrolls to the first Apply and
  focuses it, and the step that follows is not offered until each change is applied or dismissed. The lead says "the
  rewrite waits for you to apply it". After Apply, "Rewrite ready." reads "Rewrite applied." and Clarify's "Read the
  rewrite before you apply it" goes.
- **A next action that names a press opens the drawer on it**: the address carries `press=` (commit, push, apply,
  answer, keep, start), and the drawer scrolls that control into view and focuses it once, after the title takes focus
  on opening. Reduced motion jumps rather than scrolls.
- **The strip leads the item page once any step has run**, right under the title, above Worth a look and the ready
  check; before any run it stays after the ready check.
- **"Not needed" is a Clarify nobody ran on an item that reads Ready**, by the Toil project's checks and the ticket rules
  as read; until the rules are read it stays "Not started". It is drawn with no frame, its why in an (i). The next action
  then starts with Plan.
- **A newer run of an earlier step that waits on you, while a later step is done**, reads "A newer plan waits" (or
  clarify, implement), and the next action is "Open the newer plan".
- **The start screen opens on the next unfinished step**: the step to start, else the step whose run the next action
  opens, else Verify for a code review. Each step says where it stands in the strip's words ("A plan waits for you",
  "Waiting on your answer", "Working now", "Failed 08:10 · try again", "Not needed: it reads Ready").
- **A start screen with a pinned footer scrolls inside its own frame**, so nothing shows beneath the footer on a phone
  and every agent in the list scrolls clear of it.
- **Plan in the sample returns the plan alone.** One item, PAY-102, keeps the plan that also suggests acceptance
  criteria, since it has none. The placeholder question is gone. Canned Clarify, Plan, Implement and Verify text follows
  the Toil project: card-payments' gateway, sample-team's shop (`shop`, `src/checkout/`, `src/orders/`, `src/wishlist/`
  and so on, by words in the title), and plain words for the rest. Implement's files are named for the item; the refund
  rounding change stays for the refund item it was written for.
- **The push address is shown whole**, wrapped where it has to, before the press (`Url` with `whole`).
- **Step names never break inside the word** ("Implemen/t"); on a phone the drawer's compact tiles give up padding.
- **Every figure says what it counts**: the Backlog tab's badge reads "3 blocked", the AI agents button "2 need you";
  the funnel's figures already carried their words.
- **A bulk press's result sits under the stage pressed**: Plan's under Ready, Clarify's under Needs more detail. Plan's
  line says each plan "waits under AI agents".

## Clarify is called Refine, and the label is to-refine

The maintainer's call, 2026-12-15: shorter names.

- **The first agent step is called Refine** in everything a person reads or types: the step strip (Refine, Plan,
  Implement, Verify), the start screen and its picker, the panel and card lines, the command palette, the Backlog's
  funnel ("Refine with AI agent", "Label to refine", "Done by Refine", "Being refined"), the help topics, the settings
  ("How items are refined", "Change how Refine asks"), the agent's prompt that settings shows, and the docs. Where the
  old word was a noun for the label it became "the refinement label". Classify is a different feature and keeps its
  name; "Needs more detail" stays the funnel stage's name.
- **The internal id stays `clarify`**: the `AssignMode` value, assignments and task settings stored in Toil UI's data
  folder, the `clarify` key in task settings, the TypeScript names and file names, CSS classes, test hooks and help
  topic ids. A stored `refine` already means a plan (records from before #697), so renaming the id would read those
  records wrong, and it would force a migration of stored data for a word nobody sees. `ui/src/assign/model.ts` says
  so where `AssignMode` and `MODES` are defined.
- **`refine` is read two ways, by where it comes from.** A stored record whose mode is `refine` still reads as a plan
  (`modeOf`, `stepOf`). What someone asks for now reads `refine` as the Refine step (`askedModeOf`): a tracker label
  `agent:refine` queues Refine, and `agent:clarify` keeps queueing it too; a request to the server (the page or a
  script) with mode `refine` starts Refine, not a plan. The server's fixes name the steps as `refine, plan, implement,
  verify or investigate`.
- **The label the Backlog hands an item back with defaults to `to-refine`** (it was `needs-clarification`). The
  setting is still `clarificationLabel`, and a label a person saved is kept. An item labelled with the old default
  before this change no longer reads as handed off unless the Toil project's label is set back to
  `needs-clarification`; Toil UI is beta, and nothing migrates a tracker's labels on its own.
- **The shipped skill's workflow page is `workflows/refine.md`** (`job: refine`, "Refine a work item"), renamed from
  `workflows/clarify.md`, so its MCP resource is `toil://skill/workflows/refine`. Toil UI runs the same job as its
  Refine step, and has no job page for it.

## A step starts only from a press: the tracker inbox is gone

The maintainer's call, 2026-12-15: steps and buttons, not things people have to type.

- **Nothing on the tracker queues a step.** An item labelled `agent:<step>`, or assigned to one of the Toil project's
  agents, no longer becomes a queued assignment. `inboxMatch`, the queue's inbox read, the `inbox` option on the
  assignments list (and its `&inbox=0` route parameter), the panel's "Asked for AI help" section and its rows, and the
  queue's read of the Toil project's `people` for agents are removed (`ui/src/assign/model.ts`, `queue.ts`,
  `sidebar.tsx`, `views.tsx`, `ui/server/assign/routes.ts`, `ui/server/main.ts`). toil's own people model is untouched.
  A step starts from the board card, the item page, the Backlog's funnel or the Start dialog.
- **An assignment no longer records `origin` or `trigger`**: every one is a person's. A stored record still holds
  them; one from the tracker that is still queued is taken off the queue when Toil UI starts, saying the tracker no
  longer starts a step (`AssignmentQueue`'s constructor). Toil UI's data folder isn't a contract (principle 7).
- **Waiting for Start stays, for the one thing that still makes it:** Renew on a stale step that runs code, which
  needs its own yes to the sandbox. It sits under Needs you as a card whose drawer has Start; its words say "Waiting
  for you to start it", and the Backlog's stand for it is `to-start`. `start` keeps its route and API method.
- **The sample reads as today's journey** (`ui/src/fixtures/assignments.ts`). Its seeds on card-payments: an
  investigation working on PAY-104; a Refine on PAY-102 whose answered interview drafted a rewrite waiting to be
  applied (it replaces a Plan whose proposals rewrote the item, the older shape); a Plan of PAY-103, then a build that
  stopped on a question; a Plan of PAY-101, then a build that ran out of time on the build before an update (stale, so
  Renew queues it again waiting for Start); a Plan of PAY-104, then a build with a change waiting for Commit; and an
  investigation of PAY-98 whose comment was applied. PAY-107 and every sample-team item have no run, so the journey can
  be walked from the first press. The sample's Plan proposes nothing of its own any more: a rewrite of the item is
  Refine's. The layout check's `inbox-start` state is removed with the inbox.

## Refine's internal id is refine

The maintainer's call, 2026-12-15, overturning "The internal id stays `clarify`" above: one name for the step,
inside and out.

- **`clarify` is `refine` everywhere in Toil UI**: the `AssignMode` value and `MODES`/`STEPS`, the task setting
  (`refine`, and `refineLabel` for what was `clarificationLabel`), the TypeScript names, the files
  (`refine-funnel.tsx`, `model/refine-label.ts`, `RefineTask.tsx` and their tests), CSS classes, `data-refine-*`
  hooks, help topic ids (`refine`, `refine-label`, `refine-interview`), the sample's fixtures, the prompts and the
  server's errors. The command palette no longer matches "clarify".
- **What was stored under the old names is read in two places, and written only under the new ones.** An assignment
  whose mode is `clarify` reads as `refine` (`modeOf` in `ui/src/assign/model.ts`, applied as the queue loads). A
  task-settings file's `clarify` and `clarificationLabel` read as `refine` and `refineLabel`
  (`ui/server/assign/task-settings.ts`), and the next save writes the new keys.
- **The older readings are dropped.** A stored `refine` no longer reads as a plan, a stored plan held to ticket rules
  no longer reads as a Refine (`stepOf` is gone), a request's `refine` needs no alias now that it is the id
  (`askedModeOf` is gone), and a request for a plan held to a ticket rule is refused like any step but Refine rather
  than turned into one. Those records and requests predate #735 and were only ever local to a beta install; a stored
  run in one of those shapes now reads as the step its mode says.

## Step settings in the toil project, and step pages for coding agents

The maintainer's calls, 2026-12-15: a toil project's step settings move into toil, beside `standards`, and a coding
agent (Claude Code, Codex) runs the same steps from toil's workflow pages. What the agent decided by default:

- **The key's shape** is `steps: { planStorage, instructions, instructionsAt, refine: { guide, withPlan, label } }`
  (`src/core/toil-project.ts`, `readSteps`). Every part is optional and absent means the default: `planStorage` falls
  back to `repo` for a toil project with exactly one repository, else `item` (`defaultPlanStorage`), `withPlan` to
  true, the label to `to-refine`. There is no `refine.guideAt`: the brief named only `instructionsAt`, and Toil UI's
  `RefineSettings.at` stays its own until it reads the key.
- **Texts are kept as a person wrote them, normalised**: LF line endings, trimmed, several lines allowed, no control
  character but a tab or line break, nothing shaped like a credential (`stepTextProblem` in `src/core/steps.ts`), at
  Toil UI's limits (8000 and 4000 characters). `instructionsAt` must be an ISO 8601 time; `set` stamps it only when
  the instructions change, so saving the same text again changes nothing.
- **`toil projects steps set`** follows `projects standards set` for kind (`cli-only`), `writesLocal`, the file it
  writes (the toil project's own, through `saved`), `person` over the API (`PERSON_COMMANDS` in `src/api.ts`) and MCP
  refusal. It has no `--replace`, since each setting is one value, not a list, and no confirmation prompt, as
  `standards set` has none. A text is chosen with a flag (`--instructions`, `--refine-guide`) and given with toil's
  usual `--input-file` or `--text` (stdin when neither, on the CLI); `--clear` removes the chosen text, and clearing
  the instructions also drops `instructionsAt`. `--plan-storage default` removes the choice. The label is stored as
  given, `to-refine` included; there is no `default` word for it. With every part removed, the key goes.
- **`toil projects steps plan`** is a `config` read served over MCP and the API. It returns flat fields (`storage`,
  `storageSource` of `toil-project` or `default`, `date`, `branch`, `path`, `attachment`, `commentHead`, `maxChars`).
  The date is today in UTC, as Toil UI's server dates plans; there is no `--date` flag (principle 3: a caller can name
  another day's file from the pattern). It asks no tracker, so `attachment` is today's first name and the page says to
  list the item's attachments and take the next free `-2`, `-3`.
- **Shared helpers moved to `src/core`**: `src/core/plans.ts` (plan names, path, comment head, `MAX_PLAN`, storage
  and its default, pure), `src/core/task-branch.ts` (the task branch; apart because it hashes with `node:crypto`,
  which Toil UI's page can't load), and `src/core/steps.ts` (the key's type, limits, the label rule). Toil UI
  re-exports them from `ui/src/assign/model.ts`, `ui/src/model/refine-label.ts`, `ui/server/git.ts` and
  `ui/server/assign/plans.ts`, with nothing else changed there. Toil UI still keeps these settings in its own data
  folder until it reads and writes them through the commands; that move is the Toil UI work running beside this.
- **The pages**: `refine-backlog.md`, `plan.md`, `implement.md` and `verify.md` beside an updated `refine.md`, each
  reading `toil projects show <toil-project> --select toilProject.steps` (the key sits under `toilProject`, as `show`
  returns the file) and `toil standards list`, or `steps plan`. Implement's role is `author` and Verify's `reviewer`;
  both write nothing to a tracker (`writes: []`): Toil UI's Verify posts nothing, so neither does the page. Refine's
  page gains the label write for Jira and Azure DevOps only, since its `needs` has no GitHub. A plan kept `private` is
  out of a coding agent's reach, so the page offers the repository or the item, or the conversation.
- **SKILL.md stays under its 4096-byte cap** by shortening table rows and job lines (no meaning dropped), and its
  description, with the generated one (`JOBS` in `src/skills/bundled.ts`), now names "refine or build a ticket", so a
  coding agent reaches for the skill on "refine PAY-107".
- **`docs/bounds.md`**: no new row; `steps set` is one more edit under `projects.replace`.

## Check, Refine and Answer are one step; Find items to refine for a whole backlog

The maintainer's call (2026-12-15) set the shape; these are the defaults an agent chose inside it.

- **Where the check runs**: in the page, before the Refine starts, reusing the ticket rules' own judging
  (`rules.judge`, the judge prompt in `ui/server/standards.ts`), on the agent the Toil project last used, else Settings'
  default (`ui/src/assign/check-first.ts`). It is one call with no tools, only for items not judged on their current
  text. The queue and the Refine prompt are unchanged.
- **When nothing can check** (no agent picked for the Toil project, the rules not read, a view with no judge), the
  Refine starts without the check, and the Refine itself judges the rules nobody has, as its prompt already says. A
  check that fails starts nothing, and says so in the judge's words.
- **Only Ready skips the interview.** Blocked and rules-not-known items go on to Refine as before.
- **The Ready screen** ("PAY-107 is Ready") offers Done and Plan it, and no "Refine anyway": a person who wants one
  more pass still has Send to AI agent, where Refine reads "Not needed" but can be picked.
- **On the item page**, Refine with AI agent shows beside the verdict for Needs more detail and Rules not known yet
  (not Blocked or Ready); the button stays mounted while its dialog is open, so the Ready screen can show after the
  item turns Ready. Fix with AI agent rows stay only where no Refine is offered.
- **The rewrite's own re-check** (under a Refine's proposal) keeps its button, renamed Judge it again (and Judge the
  rewrite before it has run), so no button is called Check. "Check the workflow live" is the Done state's live read,
  not the ticket rules, and keeps its name.
- **The Backlog**: Checked's press is Find items to refine over the items not checked yet; its result ("Checked 3: 2
  need more detail, 1 ready") stays once nothing is left to check, and the press goes. The Rules section keeps one
  Find items to refine over every open item. Needs more detail offers Label to refine for every item there that isn't
  labelled or waiting already (through the existing label screen), and Refine with AI agent once any is picked, else
  Pick from the list. The picked bar keeps both.
- **The sample**: sample-team now names the three recommended rule sets, with four backlog stories not checked yet
  (three need more detail, Gift receipts reads Ready), so Find items to refine and a Refine that ends Ready both show.
  The deliberately unsure demo verdict stays on the hand-made Toil projects only. The palette gains Find items to
  refine, which opens the Backlog's Ready check.

## Toil UI reads and saves the step settings through toil

The maintainer's call (2026-12-15) put the step settings in the toil project; these are the defaults an agent chose
for Toil UI's side of it.

- **One seam, on the server.** The settings page and every run read one `TaskSettingsService`
  (`ui/server/assign/task-settings.ts`): `projects show` for `steps`, beside the sandbox from Toil UI's file. A save
  goes through the same route as before (`POST assignments/task`), which sends the sandbox to Toil UI's file and the
  rest to `projects steps set` with a `person`, since only a person's press reaches the route. Keeping the page's seam
  meant the settings screens, the label's Change and the live prompt preview change nothing for the person; calling
  `projects steps set` from the page through `/api/config` would have split one form across two paths.
- **toil's word, unchanged.** A refused save throws toil's own message and fix to the page. A failed `projects show`
  is said where the settings would be (`taskProblem` on the list), never shown as the defaults, and stops a run that
  needs the settings.
- **Toil takes one text a call**, so a change becomes at most two calls: the settings with the first text, then the
  second. A label set back to `to-refine` is saved as that word only when the toil project holds another, since `steps
  set` has no way to remove a label; otherwise nothing is sent.
- **Migration on a press.** A value in the old file counts only where it differs from the default (the file saved
  every key at once), and only where the toil project holds none: toil's value first, else the old one, else the
  default. "Move these settings to toil" writes them all and drops each from the file once toil holds it; a refused
  one stays. Saving a setting through toil drops its old value too. Moved instructions take a new saved time, since
  `steps set` stamps its own.
- **The file keeps its name**, `toil-project-tasks.json`: it still holds old values until they are moved, so a rename
  would mean reading two files. It now writes only the sandbox and what is still waiting.
- **`RefineSettings.at` is gone**: toil keeps no time for Refine's settings, so the page says "Saved." or "The
  defaults." instead of a date.
- **The sample**: card-payments' project instructions are its fixture file's `steps`; the sample's task settings are
  worked out from the fixture toil projects by the same pure rules (`ui/src/assign/steps.ts`), so no new canned call.
- **`steps` is not an area section**: the readiness gate's list of top-level keys gains it, so a toil project with
  step settings isn't read as having a `steps` tracker.
- **A test holds each step to its page**: `ui/test/step-pages.test.ts` (each of STEPS has a workflow page whose `job`
  is its id, and `refine-backlog` exists).
