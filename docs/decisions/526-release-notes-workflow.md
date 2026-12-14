# Release notes, the first candidate job as a workflow page (#526)

- **The three first jobs already ship, so this slice takes the first candidate.**
  `workflows/review.md`, `ship.md` and `map-codebase.md` landed under #527, #528
  and #529 (with `classify.md` after them), and Toil UI offers them under #532.
  What #526 still lists is its candidates, "added only when asked for". This PR
  adds the Release candidate the issue names first among the unfinished groups, in
  the shape #530 sketched for it: done work and merged pull requests since the
  last tag, grouped by type, as Markdown. The maintainer may still overturn it for
  lack of an asking user; #530 was closed on exactly that rule, and this slice
  records the assumption rather than hiding it.
- **One job, one page, split by who publishes.** `workflows/release-notes.md` is
  `role: any` with no loop: it reads, drafts in the workspace, shows the draft,
  and publishes only on a yes. It adds no command (principle 3); the composition
  is the caller's, written down.
- **Merged means a different state on each host, said in a table.**
  `github pr list --state closed` keeps only `merged: true` (the closed-unmerged
  are counted as left out); Bitbucket reads `--state MERGED`; Azure DevOps reads
  `--state completed`. The window is `--updated-since <base date>` on all three,
  because a merge updates the pull request then. Before this page, `github pr
  list --state closed` alone would have counted declined work as shipped.
- **A tag's date is the agent's own git, not a toil line.** `toil git log`
  reads a window (`--count`, `--since`), not a tag range, so step 1 takes the
  tag's date with the checkout's git, as `map-codebase.md` already does for
  `git diff --name-only <commit> HEAD`. No command was added for it.
- **Publish means Confluence, and only Confluence.** The page's `writes` are
  `confluence page create` and `confluence page update`, with `--body-file`, so a
  release's notes travel as a file, not a command line. The hosts' `pr comment`
  takes `--body` only, and a release's notes outgrow a comment while saying less
  than the file; no host comment was added to the page to make the list longer.
  Cloud converts through `toil util md --to storage` first, as `map-codebase.md`
  already directs, and the page says to report `losses`. With no Confluence
  connection the workspace file is the deliverable.
- **Toil UI faces it on the toil project, reusing the classify machinery.**
  `FACE['release-notes']` (`on: 'toil project'`, segment `release-notes`) gives
  the job its palette entry, its own address and its Ask-pane run, because
  `JobPage` and the route are generic over a face, so no new screen was built.
  The one job-shaped piece is the server's target text, which now names
  the release branch for this job and leaves classify's sentence as it was. The
  three `pr list` reads the page needs were already live tools, so no tool list
  changed. The scripted preview gained the two lines every faced job owes it.
- **SKILL.md paid for its new line by saying less.** The index sits at 4,092 of
  its 4,096-byte cap (`test/skill-bundled.test.ts`); with #737's new job pages
  the added By-job line did not fit under it. The trim shortens bullets and
  By-job lines whose detail lives in `core.md` or the pages, and shortens no
  pinned sentence the tests hold. The description is untouched, so the generated
  description stays in step with `src/skills/bundled.ts`.
- **Verified `unit`, not `live`.** No host or Confluence connection was available
  to run the page end to end, so the page says `unit` (meaning only tests have
  checked it). `test/skills.test.ts` checks every line per host, including the
  flags a placeholder hides nothing behind. A local `toil git log` run is
  recorded in the PR; the host reads and the publish steps were not run.
