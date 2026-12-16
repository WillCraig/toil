# Toil UI: Clarify, the first agent step (#697)

Clarify comes before Plan: one press starts it, one form answers it, one proposal
applies it. It follows principle 13: it works well with nothing set, and each default a
team would reasonably want otherwise is a setting under the Toil project's AI agents.
Each entry is a default the maintainer can overturn. This file carries #697's number
because Clarify extends that issue's steps; it has no issue of its own yet.

- **Clarify is where the start screen opens.** `ui/src/assign/views.tsx`'s form starts on
  Clarify for every item, so the first press on a thin item asks what it leaves out
  rather than planning on guesses. Ready items skip it: the Backlog's **Start N** still
  asks for plans (`ui/src/assign/start.ts`), since a ready item is written well already.
- **Plan in the same run is on by default.** A builder who presses once should get a
  clarified item and a plan for it. The setting is the Toil project's
  (`TaskSettings.clarify.withPlan`), and the start screen has a checkbox for one run.
  The card says **Clarify and plan**, and the next step it offers is Implement; with it
  off, Plan. `writesPlan` in `ui/src/assign/model.ts` is the one test of "this run
  writes a plan", used by the card, the runner, plan storage and Implement's fallback.
- **The story is a user story and the criteria a checklist, by default.** Superseded by
  the maintainer's call below (the ticket rules are the one definition of a good item):
  these are now the recommended ticket rules, not Clarify settings.
- **At most five questions a round, two rounds a run.** Enough to settle who, what,
  how to tell it works and what it leaves out, few enough to answer in one sitting.
  After the second round the prompt and the `interview` tool both say draft now, and
  anything still unknown goes on a `QUESTION:` line (`ui/server/assign/feedback.ts`).
- **A question needs a reason, and a source needs a suggestion.** The tool drops a
  question without `why`, and a source with no suggestion, so the form never shows a
  citation for nothing.
- **An answer defaults to the suggestion, else to "I don't know".** Accepting where
  there is no suggestion, or editing to nothing, is sent as "I don't know"
  (`AssignmentQueue.interview`), so the agent is never handed an empty answer as settled.
  The answers reach the next run fenced as data (`INTERVIEW`), like a question's answer.
- **`ask` stays.** Every step can still ask one question; Clarify is told to use
  `interview` instead, and the tool sits beside `ask` only on a Clarify.
- **Fix with AI agent is a Clarify held to the rules it names.** It keeps its button
  words and its own prompt (rewrite only for those rules), interviews instead of bare
  `QUESTION:` lines while rounds remain, and never plans. A stored plan held to rules,
  and a request for one, reads as a Clarify (`stepOf`, `AssignmentQueue.check`), so old
  records still render, labelled Fix.
- **On an item that needs more detail, one Clarify replaces the row fixes.** The Ready
  check's panel shows **Clarify with AI agent** beside its verdict, and the rule rows drop
  their own **Fix** buttons there: one Clarify reads every check and rule the item
  misses, so a second way to ask for part of it would be noise (principle 11). A blocked
  or ready item keeps the row fixes, and the Summary's Ticket rules card keeps Fix.
- **Clarify is offered where a thin item is met, not on every row.** The board card's
  menu leads with **Clarify with AI agent…** on an item not started, the command palette
  offers **Clarify <key> with AI agent** for the item in view, and the Ready check's panel
  as above.
- **Clarify reads the code where Toil UI has a copy, and never writes it.** It gets the
  same read-only code tools as Plan, with no sandbox; its rules say it changes nothing.
  A fix gets no code tools, as before.
- **Plan builds on what Clarify settled.** A Plan of an item whose newest Clarify left a
  rewrite (applied or still proposed, not dismissed) gets it fenced as `CLARIFIED`, and
  is told not to draft acceptance criteria again (`clarifiedText` in
  `ui/src/assign/queue.ts`).
- **The settings page shows the whole prompt, live, from the server's own code.**
  `ui/server/assign/prompts.ts` moved to `ui/src/assign/prompts.ts` (the server
  re-exports it), so `clarifyPreview` composes what a run sends, on a placeholder item.
  The rules are part of it and not a field. Where nothing can be saved (the sample), the
  fields still move the preview, and the page says nothing is saved.
- **The interview guide is instructions; checked-in text stays data.** A person saves
  the guide in Toil UI's own settings file (`toil-project-tasks.json`), so it reaches the
  agent as instructions, after the rules, which win. A guide of up to 4,000 characters.
  (The always-ask questions went with the formats; see below.)
- **The workflow page is the job by hand, not a job page.** `skills/toil/workflows/clarify.md`
  covers Jira and Azure DevOps, which have an update command; GitHub has none that
  rewrites an issue's body, so the page stops at the draft there. Toil UI offers no
  job page for it (`ui/src/model/jobs.ts` has no face for it): it is a step in the drawer.
- **Five sample stories read Ready.** `ui/src/fixtures/sample-team.ts` gives five of
  sample-team's backlog stories a user story, a checklist and an out-of-scope line, by
  title, so the Backlog shows what a ready item looks like next to the thin ones.
  card-payments is untouched, so its "Nothing ready to start" stays.
- **To fit the skill's 4 KB index, four lines of `skills/toil/SKILL.md` got shorter**,
  with nothing taken out.

## The polish pass

- **A start screen opened on a step shows it as one line.** Only when a press chose the
  step (Clarify with AI agent, a next step's button, a card's menu item for one step):
  the dialog is titled for the action (`Clarify PAY-107`), the step and the agent are one
  line each with **Change**, and Start says **Start**. **Send to agent…** and a tracker's
  queued start keep the full picker. Implement and Verify still go on to the sandbox
  consent screen, unchanged.
- **The agent line collapses only where an agent was chosen** (`list.preferred`, the Toil
  project's last agent else Settings' default, and usable now). Otherwise the agent radios
  stay open with nothing picked, and Start waits (#666). The same holds in the Fix dialog,
  now titled `Fix <key>`.
- **A step's (i) carries what it may change and where its plan is kept.** It replaces the
  agent-steps help beside the picker. Clarify's (i), and the interview heading's (i), end
  with **Change how Clarify asks**, a quiet button (not a link: it moves within the app)
  that closes the dialog and opens the Toil project's AI agents settings, whose first part
  is how items are clarified.
- **Nothing found before the start is one line, without a heading.** The heading stays
  where there is something to read.
- **The interview is one field per question.** The `InterviewAnswer` kinds the server
  reads are unchanged: a field that still holds the suggestion sends `accept`, any other
  text `edit`, and an empty field `edit` with no text, which the queue already reads as
  "I don't know". **I don't know** is a button only on a question with a suggestion (with
  none, the empty field already says it), and Undo restores what the field held. The
  source line shows only while the suggestion is kept, since an edited answer is yours.
  Other suggested answers stay as small buttons that fill the field.
- **Mark reviewed waits while a proposal is pending or failed.** Apply and Dismiss settle
  the run then; Mark reviewed comes back once nothing waits on them, on every step.
- **"Still unknown" is Clarify's word only.** A fix keeps "Questions for you" and its own
  line, since asking for a new rewrite is how a fix moves on.
- **The build plan line sits under the first proposal's Apply only**, on a run that
  writes a plan: written (with Open the plan, which focuses the plan below), not kept
  yet, or not written by this run.
- **A field empty now goes in a two-column table of its own**, named "(empty now)", or
  "(was empty)" once applied, so a row never shows an empty Now cell. A run of "- " lines
  reads as a list, for every step's proposals.
- **The status chip is the drawer's only.** The Board's and Tidy's approval cards keep
  their "Proposed change, not applied" caption, which DESIGN.md names as the approval
  card's exception.
- **The rewrite's reason says "your answers".** Clarify's rule 5 tells the agent the person
  who answered reads the reason; the sample's reason says it too.
- **Compact radios are round.** DESIGN.md has one radius, but a radio dot is a circle by
  convention, and a square one reads as a checkbox.
- **The preview's note shows only where Save works.** In the sample the line beside Save
  already says nothing is saved, so it is said once.

## The ticket rules are the one definition of a good item

The maintainer's call: nothing is duplicated between Clarify's settings and the ticket
rules (principle 3). These are the defaults taken in carrying it out.

- **Clarify's settings lost the story format, the criteria format and "Questions we always
  ask".** What stays is **How we like items written** (the guide) and **Also write the
  build plan**. In their place, **What a ready item holds** names the Toil project's rule
  sets (read with `standards list --toil-project`), with **Ticket rules** and **Add a rule**.
  A question a team always wants asked is a rule now. Stored settings with the old keys
  still load: `readClarify` in `ui/server/assign/task-settings.ts` reads only `guide`,
  `withPlan` and `at`, and a save drops anything else, so an old file is neither refused
  nor half-read.
- **A fourth built-in, `acceptance-checklist`** (`src/core/standards/builtin.ts`), one rule,
  `checklist`: a story's acceptance criteria are a short list of statements a person can
  test. It is appended after the other three so their order, and every test and contract
  that lists them, stays put. It accepts Given/When/Then scenarios too, so a team that holds
  stories to both never gets two contradictory misses; it does not apply to anything but a
  story, like `gherkin`.
- **The recommended rules are User story, Acceptance criteria as a checklist and Bug repro**
  (`RECOMMENDED_STANDARDS` in `ui/src/rules.ts`), the forms a builder who isn't technical
  reads most easily, as the old Clarify defaults were. toil applies none; Toil UI offers them
  as one press of a person (`projects standards set`, a person's command) in three places:
  Settings, Ticket rules, where a Toil project names none (`--replace`); the Backlog's Rules
  section, in place of its old "Choose ticket rules" empty state, with **Choose others**
  beside it; and making a Toil project (New Toil project's last page, the setup wizard's form),
  ticked for the person to keep or untick, applied after `projects init`, `add-repo` and
  `link`. A failure there leaves the Toil project made and says to choose them in Settings.
  The offer's words are the maintainer's ("User story, … Bug repro"); the checkboxes keep
  the sets' existing plain titles.
- **Add a rule opens a new set for the Toil project, not a rule in a built-in.** A built-in
  is read-only, so Clarify's **Add a rule** goes to `#/settings/rules/<toil project>/+add`:
  Ticket rules on that Toil project with **New set of rules** open, named `<toil
  project>-rules`, one blank rule ready. Once saved, it is ticked for that Toil project and
  saved only on **Use these rules**, since choosing what a Toil project is held to is a
  separate press.
- **The interview asks one question a missed rule.** Each rule and readiness check the item
  misses is one topic; topics one answer serves are merged; at most five; never about a met
  or not-applying rule; each question names the rule it settles. With no ticket rules the
  run is held to the checks alone, and its closing paragraph says the Toil project has no
  ticket rules and the recommended ones are one press away.
- **The rewrite is checked by a separate call, after the run.** The run's own agent is told
  not to grade its rewrite. When a Clarify (or a fix) ends with a rewrite of its own item,
  the queue lays the proposal's fields over the item as last synced (`rewrittenItem`: title
  and description in place, other fields in a record of their own ahead of the item's) and
  hands it to `StandardsService.checkRewrite`, which runs the existing `judgePrompt` and
  `readJudgement` once, on the person's current AI agent, within the assignments' time
  limit. Nothing is kept in `rule_verdicts`: the check is about a proposal, not the item.
  The result lives on the assignment (`rulesCheck`) with a state (checking, read, none,
  failed), so the drawer never shows "meets 0" for a check that hasn't run or failed
  (principle 12). A check left checking when Toil UI stopped reads as failed with a reason.
  **Check again** (with the agent mark) runs it on a press, also after a failure.
- **The tally counts the rules that apply.** "Meets 1 of 1 ticket rule" on a story in a
  Toil project with gherkin and bug-repro: bug-repro's three rules don't apply to a story,
  with evidence, so they are left out of both numbers. A "doesn't apply" with no evidence
  counts as unsure, as the Ready check counts it.
- **Each missed rule is also under Still unknown.** The section shows for missed rules even
  where the agent asked no question, headed **Still unknown** on a fix too, since a missed
  rule is not a question for the person.
- **The sample plays it.** card-payments holds stories to gherkin, so its Clarify writes the
  criteria as a scenario, and the criteria question names that rule; answering "I don't know"
  to it leaves the rule missed, which the card then says. A Toil project with no rules gets
  the checklist. The sample's scripted judge reads `acceptance-checklist` as met on two or
  more listed lines.
- **The demo's seed checks stay on its three sets.** `ui/scripts/demo-week-data.mjs` reads
  the rules the demo home uses (gherkin, user-story, bug-repro); the checklist set isn't one,
  so its test compares against those three rather than every built-in.

