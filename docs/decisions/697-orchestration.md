# Board-first agent orchestration, and writes on by default (#697)

The maintainer's calls of 2026-12-14 are on the issue and in CLAUDE.md. What follows is
what an agent decided by default while building them, for the maintainer to keep or
overturn.

## Safety-layer edits (listed at the top of the PR)

- **toil's git runner takes four more subcommands**: `worktree`, `add`, `commit` and
  `push`, with explicit `--git-dir` and `--work-tree` (`src/core/git.ts`). Why: Toil UI
  makes each task's worktree, and commits and pushes it on a person's press, through the
  one reviewed runner rather than a spawner of its own. No toil command reaches them: a
  runner refuses all four unless it was made with `taskWrites`, which only Toil UI's
  server sets (`ui/server/git.ts`), so `ctx.git` in an area command can't commit or push
  (`src/core/git.test.ts` holds it). `push` is no longer in the runner's refused option
  list.
- **A person's call may bind a toil project to a connection with writes on, over the API
  too.** `CallOptions.person` (`src/core/run.ts`) reaches `ConfigAccess.person`
  (`src/core/context.ts`), and `src/api.ts` sets it only when the host passed `person`
  and the call isn't `readOnly`. `personDecides()` in `src/projects/build.ts` is
  `via === 'cli' || person`, and all five binding refusals ask it (`projects link`,
  `env`, `export`, `import`, `people save`, and `onboard`'s pin). Why: a connection a
  person makes now starts with writes on, so Toil UI's setup would otherwise be refused
  the link it just helped make. MCP has no person and is refused as before, and so is an
  API call with none.
- **The write gate's default** (`src/connections/commands.ts`, `saveNew`): the prompted
  `connections add` saves `writes: true`. `--set`, `connections import` and env-only
  connections are untouched and stay off.
- **Toil UI's agent launchers** (`ui/server/agents/claude.ts`, `codex.ts`, `host.ts`,
  `runtime.ts`): a run handed a workspace gets the adapter's own sandbox settings and the
  tools to work in it; every other run is as it was, with built-in tools off.
- **Toil UI's server now commits, pushes and makes worktrees** (`ui/server/git.ts`,
  `ui/server/assign/runner.ts`), each only on a person's press, and only in its own data
  folder.

## Writes on by default

- **This overturns `docs/decisions/561-setup-wizard.md`'s "Writes stay off"** for a
  connection a person makes; the maintainer's call of 2026-12-14 (#697) is the newer one.
- **It ships as a `feat:`, not a `feat!:`** (the maintainer's yes, 2026-12-14). Nothing
  that worked stops working: an existing connection keeps the `writes` it has, the env
  tiers and precedence are unchanged, and only a new connection a person makes starts
  differently. Checked: config already on disk (no migration, no version bump), the
  flags, the envelope (the add's `data.writes` is additive) and precedence.
- **The add says so before the yes**, and its answer carries `writes: true`. When an env
  var decides `writes` for the new connection instead of the file, the command warns
  `OVERRIDDEN_BY_ENV` naming the variable, so "saved with writes on" is never said about
  a connection the environment holds read-only.
- **`connections writes <name> off` still removes the key** rather than writing `false`.
  Absent has always meant off, and nothing reads the difference.
- **`projects onboard`'s connections start with writes on** too: it reuses the prompted
  add and a person is at the terminal. A write through a checked-in toil project's
  binding is still refused until adopted.
- **`toil skills marketplace add` keeps writes off.** Its "CLI only isn't human only"
  rule is separate and wasn't part of this call.
- **`skills/toil/SKILL.md` stays under its 4096-byte cap**: four phrases were trimmed to
  make room for the writes line.
- **Toil UI has one read-only switch** (`ReadOnlySwitch`, `ui/src/views/settings/Connections.tsx`),
  shown in the setup wizard's link step, in Settings right after Add a connection, and
  in Set up this repo. Make read only is one press; turning writes back on stays the
  typed-name form. Where Toil UI can't read whether a link allows changes it shows a
  dash and says so, never "read only" (principle 12). A connection made by env vars
  shows the switch disabled, with why.
- **The New Toil project wizard offers every connection**, saying on each row whether
  changes are allowed; its own block on writes-on connections is gone, since toil now
  takes that link from a person.

## The steps

- **The steps are `plan`, `implement`, `verify` and `investigate`.** A stored `refine`
  and the tracker label `agent:refine` read as `plan`, so nothing queued before is lost.
  On screen they are Plan, Implement, Verify and Investigate, the same words the docs
  and the prompts use: one vocabulary (the maintainer's call, 2026-12-14; an earlier
  draft said Build, Check and Look into on screen). Investigate follows the same call.
- **The act has one name, "Send to agent"**: the card's menu, the item's page, the
  dialog's title and its button, the command palette (the maintainer's call,
  2026-12-14). The form's button still reads Continue for a step that runs commands,
  since the consent screen comes next, and Start on a queued run.
- **Start N in the Command Center asks for plans, not builds.** A build runs commands
  and needs a person's yes for that item on its own screen; one press for many items
  can't be that yes.
- **Renewing a stale Implement or Verify queues it and waits for Start**, where the
  consent is asked, rather than starting on the Renew press.
- **One code step at a time per item**: an Implement or Verify on an item that already
  has one queued, working or waiting is stopped before it starts.
- **Verify is told to leave the tree as it found it**, and the run warns when it didn't.
  Its commands can still write in the task's folder, since tests do.

## Plans

- **A plan kept in the repository is written by Toil UI, not the agent**: the agent
  hands its plan back in a fenced block, and Toil UI writes `plans/<key>.md` into the
  task's worktree, where it is part of the change a person commits. A Plan run therefore
  makes the worktree too, when the toil project keeps plans in its repository.
- **A plan kept on the item is a proposal**, applied through toil's own command (`jira
  issue attach`, `ado work-item attach`, and `github pr comment` for a GitHub issue,
  whose first line dates it so the newest is found again). The file it uploads sits in
  one folder under Toil UI's data folder, the only workspace that Apply runs in.
- **Nothing moves a plan on its own.** With writes off, or no worktree yet, the
  assignment holds the plan, says where it isn't, and offers Keep it privately. Privately
  kept plans live in `<data folder>/plans/`, outside the cache, so a wipe leaves them.
- **Implement falls back to Toil UI's own copy of the plan** when the configured place
  has none (a proposal never applied), and says so in the run. A read that fails is
  reported as a failed read, never as "no plan".
- **Reading a plan from an attachment** downloads it through toil into a folder made for
  that read under the cache, and removes it afterwards.

## Worktrees, commit and push

- **The branch is `toil/<key>`** (it was `agent/<key>`), the key in characters git and
  every file system take; a key that had to be changed (a GitHub `owner/repo#41`) ends
  in eight characters of its hash, so two keys that fit to the same name never share a
  branch.
- **The task's temp folder is short: `<data folder>/cache/t/<12 characters of the
  worktree path's hash>`**, and the OS temp folder (`toil-<the same 12>`) where the data
  folder's own path is too long for that (`worktreeTemp`, `ui/server/git.ts`). A sandbox
  and the tools it runs open Unix sockets in the temp folder, and a socket's whole path
  must fit in about 100 bytes. The first live Implement on macOS could run no command: its
  temp folder, then `.tmp/<task>` beside the worktrees, made the sandbox's socket path
  too long. Every other task's temp folder is refused to a task's commands.
- **The run's `TMPDIR` is made before the run** (`sandboxTmp`, `workspaceFor`): the
  sandbox opens its own socket there first, and with no folder it ran no command (the
  second thing the live run found).
- **Verify is warned about changes only where the folder differs from how Verify found
  it.** It compared against its own record, which is empty when it starts, so an Implement step's
  uncommitted work was reported as Verify's doing (found on the live run).
- **A worktree's git directory is read from the clone's own record**
  (`<clone>/.git/worktrees/<name>/gitdir`), never from the worktree's `.git` file, which
  the agent's commands can write: one pointed at another task's git directory would have
  had Toil UI commit and push that task's branch. Toil UI writes the `.git` line back
  before each run and each read of the change.
- **The plan file in a worktree is never read or written through a link**
  (`ui/server/assign/plans.ts`): each step of `plans/<key>.md` is checked without
  following links, since Toil UI reads and writes it outside any sandbox and the agent
  could have left a link to a file it may not read.
- **The agent never commits.** The worktree's git folder is inside Toil UI's clone,
  which the sandbox leaves read-only, so `git commit`, a branch switch and a config
  write all fail there (checked live under both sandboxes). Toil UI stages, diffs,
  commits and pushes with explicit `--git-dir` and `--work-tree`.
- **Commit is refused** when the folder changed since the drawer read it, or when the
  change holds a file the drawer can't show in full (binary, a submodule, or a diff cut
  for length): a person never commits what they couldn't read.
- **Push goes to the toil project's first https remote with no credentials in it, else
  to the person's own clone** as a new branch there, on a press that shows the address.
  Toil UI hands git no token; the person's own credential helper answers. A press on a
  card that showed no address, or another one than the push would now use, pushes
  nothing: the card gets the address, and the press is asked again.
- **A repository Toil UI has no copy of is offered on the step's own checks**, not only
  on the Classify page: the finding carries the https address the toil project records
  (`Finding.clone`), the form shows it beside a Clone button, and only that press clones
  (principle 9; the same `cloneRepo` call and refusals as before). A repository with a
  recorded https remote and no clone of the person's counts as one a task can work in,
  so the plan-storage default and the repository picker agree with what the server
  checks. Found on the live sandbox run, where the only way in was a page nobody
  would look on.
- **The pull request is the agent's `pr create` proposal**, refused until the branch is
  pushed.
- **A clone with worktrees is updated in place** (a pull) rather than deleted and
  cloned again, which would strand them.
- **Renaming a toil project leaves its worktrees and clones under the old name.** A
  follow-up; the task settings follow the rename.

## The sandbox

- **Which adapters can Implement and Verify**: Claude and Codex, on macOS, where both
  sandboxes were checked live. Claude Code has no sandbox on Windows. Linux, and Codex on
  Windows, are refused until someone has checked them there, with a reason on the
  adapter's row. **GitHub Copilot's CLI has no sandbox Toil UI can hold it to**, so it
  can Plan and Investigate only. This is short of principle 8, and is said in the docs.
- **What is denied**: `~/.toil`, Toil UI's own files, the OS credential stores, each
  agent CLI's sign-in, the browsers' profiles (where the cookie that signs a person in
  to Toil UI lives), and the files other tools keep sign-ins in (`~/.ssh`, `~/.gnupg`,
  `~/.netrc`, git's stored credentials, the GitHub CLI's folder, `~/.aws`, `~/.azure`,
  gcloud's folder, `~/.kube`, `~/.docker/config.json`). **The rest of the home folder
  stays readable**, `~/.npmrc` included, because an install behind a company registry
  reads its address there (and so a token kept in it); with the network open this is the
  sandbox's largest gap, and the consent and the docs say the agent can read other files.
- **Both homes are denied**: the one `HOME` names and the one the OS records for the
  account, where they differ (`ui/server/assign/sandbox.ts`, `homes()`). Toil UI started
  with `HOME` pointed at a scratch folder, as `ui/scripts/dev-real.mjs` does, would
  otherwise leave the account's real keychain, `~/.toil` and browser profiles readable.
- **The OS credential store was tried from inside both sandboxes** (macOS, a probe item
  made for the test and deleted after): `security find-generic-password`,
  `git credential fill` for github.com and `gh auth token` all came back empty under
  Claude Code's sandbox and under Codex's profile, with the Keychains folders denied.
- **The agent CLI's own credentials stay out of the commands it runs.** Claude Code gets
  `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1` for a task (seen live: the Bash tool's `env` loses
  `AWS_SECRET_ACCESS_KEY`, `GOOGLE_APPLICATION_CREDENTIALS` and
  `ANTHROPIC_CUSTOM_HEADERS`). Codex gets a `shell_environment_policy` stated outright:
  everything inherited but `CODEX_*`, `OPENAI_*`, `TOIL_*` and any name holding KEY,
  SECRET, TOKEN, CREDENTIAL or PASSWORD (seen live under `codex sandbox`: a probe
  `OPENAI_API_KEY`, `MY_TOKEN` and `TOIL_UI_MCP_TOKEN` were all gone).
- **Claude's Glob and Grep need no rule of their own**: tried live, a `Read(...)` deny
  refuses both for the same folder.
- **Another toil project's clones and worktrees are denied**; a task reads its own toil
  project's code and no other's. Other tasks of the same toil project stay readable.
- **Toil UI's data folder is denied entry by entry**, not whole: everything in it but
  `cache`, and everything in `cache` but the clones and the worktrees. A folder denied
  whole can't be looked at, and git and Node walk up from where they stand; with the
  data folder denied whole, `node script.js` and `git status` both failed in the task's
  folder (seen live under Codex's sandbox). The entries are read when the run starts, so
  a file Toil UI first makes during a run is readable until the next one; everything it
  keeps today exists before any run can start.
- **Claude reaches the network through its sandbox's proxy**, with every domain allowed;
  Codex's profile turns the network on. Both leave local ports open.
- **Every tool's cache and temp files go in the task's temp folder**, by env vars set
  for the run, and Node is told to use the proxy (`NODE_USE_ENV_PROXY`).
- **The switch and the consent are checked twice**: when the assignment is made, and
  again when the run starts.

## Questions, answers and the summary

- **`ask` and `finish` end the run with a grace period** (30 seconds after a question,
  five minutes after a summary) so the agent can stop on its own; past it, Toil UI stops
  the run and treats that as the normal end. Every other tool refuses once either was
  called. One question a run.
- **An answer resumes Codex's own session**, and falls back to a fresh run with the
  question, the answer and the earlier report when the resume fails. Claude and Copilot
  always get the fresh run. Codex's resume was not checked live: its sign-in on the
  development machine had expired.

## Project instructions and settings

- **Per-toil-project agent settings are Toil UI's own state**,
  `<data folder>/toil-project-tasks.json`: the sandbox switch (on only when literally
  `true`), where plans are kept, and the saved instructions (8,000 characters at most).
  They follow a rename and are dropped when the toil project is forgotten.
- **Saved instructions go at the end of the agent's instructions**, under Toil UI's own
  rules, which win where the two disagree. A draft is never used until saved.

## The board, the drawer and the assign form

- **The drawer's address is `?agent=<id>` on any of the toil project's pages**, the item
  page included, so a rule fix asked for from an item keeps the reader there
  (`ui/src/App.tsx`, `ui/src/format.ts`). Notices and the bell open it over the board. The
  old assignment address forwards to it.
- **An item's drawer opens over the agent's drawer**, and closing it comes back; Close
  and Escape on the agent's drawer drop both (`ui/src/views/ToilProjectShell.tsx`).
- **The drawer is wider than the item drawer** (up to 42rem or 52% beside the view),
  since it holds a diff; on a narrow screen it covers the view (`ui/src/assign/assign.css`).
- **The drawer's title is the item's title**; the step is in the line under it.
- **While a run works, the folded Transcript is hidden** unless it is longer than the 40
  lines the live session shows: the live session already is the transcript.
- **Commit and Push are plain buttons; the next step is the one accent button.**
- **One event stream for the app and one assignments reading per toil project**
  (`ui/src/assign/live.ts`), shared by the Agents panel, every card, the drawer and the
  notices. A `line` event moves that assignment's "doing now" in place and never reloads
  the list.
- **Which finished runs a person has seen is kept in the browser**
  (`ui/src/assign/seen.ts`, the last 400). A card stays lit for a finished run until its
  drawer is opened, and for as long as something is left to do (a plan not kept, files
  to commit, a commit not pushed).
- **For Implement and Verify the form's first button is Continue, with no agent mark**;
  the consent screen's "Start in the sandbox" carries it, since that is the control that
  starts an agent (principle 11).
- **Each step shows one sentence; the chosen one shows the rest**, so the findings and
  Start stay above the fold.
- **Start is disabled while the findings are read.** If the check itself fails, the form
  says so and lets the run start; the queue checks again when it does.
- **The consent screen names the branch, and the folder only where an earlier step left
  one**: the server makes the folder at start.
- **The consent promises only the presses that exist**: committing and pushing. Opening a
  code review is the agent's proposal, not a press on that screen.
- **Renew is offered for Implement and Verify**, says that it waits for Start and the
  sandbox yes, and the renewed drawer shows Start.
- **The header's read line says "through toil, changing nothing"** where it said
  "read-only", which stopped being true of the connections.
- **The Agents count on the tab row counts a question a run stopped on.**
- **The settings group is "AI agents"** (`ui/src/views/settings/AgentTask.tsx`), in three
  parts: Plans, Building and testing, Project instructions. Each saves on its own press;
  a radio or the switch saves on change and rolls back if the save fails. Where several
  agents are set up, a small select picks the one that drafts.
- **First run gets one line under the steps and a quiet button to Settings,
  Connections.**
- **Help topics**: `agent-steps`, `sandbox`, `plan-storage`, `project-instructions` and
  `agent-questions` are new; `assignments` and `start-ready` are reworded.
- **A finished step is not "an agent on this item"**: the check before a start counts
  only a run that is queued, working, or stopped on a question of its own, so Implement
  started from a finished plan's drawer is not warned about that plan
  (`ui/src/assign/checks.ts`; found on the live run).
- **The consent screen takes the branch from an earlier step's worktree where there is
  one**; before any, it shows `toil/<key>` and, for a key git can't take as it is, says a
  short mark follows, since only the server works that mark out (found on the live run:
  it showed the name without the mark).
- **A proposal that makes something new shows nothing in its "Now" column**: a draft
  pull request's title and text were set against the item's own, as if the item were
  being rewritten (`proposalDiff`, `ui/src/assign/model.ts`; found on the live run).
- **A commit or a push pressed on one step's card is true of the task's other steps**,
  which share the folder and the branch: each takes the branch as it now stands
  (`shareBranch`, `ui/src/assign/queue.ts`; found on the live run, where Implement's card
  refused to open its pull request after Verify's card had pushed). A later run sees
  only that the branch is ahead, so its card takes when it was committed and where it
  was pushed from the other steps' cards while the head commit is the same
  (`knownBranch`).
- **Defaults taken while fixing the screen and client reviews:** an explanation beside a
  control is its tooltip, so Send's can't show while Send is disabled; the sentence
  beside Commit is gone, and the "won't commit" and "nowhere to push" notes point to the
  folder under Run details; a refused Apply is an alert above its card; "Start all"
  says how many items it left because they have a plan or one on the way; Clone on the
  assign form also reloads the Classify ledger, and is not repeated in the drawer's
  findings; Draft asks for a second press ("Replace what you typed") over unsaved text.
- **The raw diff is one press in** ("Read the change"), under the list of changed
  files, which stays open (the maintainer's call, 2026-12-14). In-app item references in
  an agent's text are still drawn as links, as they were before #697.
- **The sample** seeds a question, a finished plan and a finished build with a diff, and
  only Codex implements or verifies in it. Commit, Push and Keep it privately change the
  sample's record in memory and say that nothing was written.

## Docs

- **A new docs page, `/docs/agents/`** (`ui/docs/agents.md`), holds the picture and the
  two diagrams; the detail stays in `ui/README.md`.

## Tooling

- **`verify:ui`'s Review check compares a proposal's command with the page's list as
  it is.** It looked for a `toil ` prefix the answer never carries, so the step failed
  whenever a review proposed a write its page lists (seen on this PR's run: `github pr
  comment-inline` and `github pr request-changes`, both listed). One line in
  `ui/scripts/verify.mjs`.
- **The Chrome the checks start no longer keeps them from exiting.** On a Mac where
  Chrome's crash handler and updater outlive it, they hold the stderr pipe the script
  read Chrome's address from, so `npm run smoke -w ui` printed its pass and never
  ended. The script now closes its end when it closes Chrome (`ui/scripts/chrome.mjs`,
  `scripts/shoot.mjs`). Found on this PR's gate run.

## After the maintainer's review (2026-12-14)

- **CLAUDE.md says less about a person over the API.** Principle 2 and the Toil
  projects paragraph no longer state that only a person makes the binding: at a
  terminal toil knows a person by the prompt they answer, and through the API it takes
  the host's word (`person`) and says it can't check it (the maintainer's call).
- **Windows stays an issue, not a principle.** No exception was added to principle 8;
  the sandbox's Windows run is #730, for the maintainer's Windows machine.
- **The agent marks are redrawn** by hand, each theme's own character kept, in two
  strengths of one ink (lines at full, a body at about a third), which is the depth a
  mask can carry. No image model drew them: at 16px a traced raster reads worse than a
  shape built on the grid, and a mask can't hold its colours (the maintainer asked for
  a nicer mark and offered generated icons as an option).
- **A renamed Toil project takes its clones and worktrees along**
  (`moveProjectCode`, `ui/server/git.ts`): the two folders move, git's two pointers to
  each worktree are rewritten in place with no git run, and each run's record takes
  the new paths. Before, the next step started an empty copy under the new name and
  Commit looked where nothing was. Its privately kept plans (`<data>/plans/<name>`) move
  too. Both of git's pointers are written afresh as absolute paths, so one git wrote as
  a relative path is replaced like any other (a pointer left stale would have the next
  step clear the folder). All three folders move or none does: every destination is
  checked first, and a move that fails part-way is put back. The short temp folder a
  task's sandbox used is named from the old path and is left behind; the next run makes
  a new one.
- **A plan kept in the repository is said to be Toil UI's record** in the Implement
  and Verify prompts, so an item's "no other file may change" doesn't count it (the
  live run's Verify reported "Partly done" over it).
- **The check before a queued run's Start names that run** (`except`), so the server
  leaves it out of "another agent is on this item"; the page no longer filters the
  answer itself.
- **A request path of slashes is a 4xx, not a 500** (`ui/server/server.ts`): `//` alone
  is no address to URL, and `//host/x` another host's.
- **On screen a record is an "agent run"**, not an "assignment", in errors, progress
  text, limits and the drawer. The API's paths and the code's names keep `assignment`,
  and `ui/README.md` keeps the word as its own term, saying once that the two are one.
- **Left alone:** Toil UI still signs Codex in only from its `auth.json`. A Codex that
  keeps its sign-in in the OS credential store gets the error that names the fix
  (`cli_auth_credentials_store = "file"`, or `CODEX_API_KEY`); reading the store for it
  would be Toil UI handling a secret (principle 2), which is the maintainer's to decide.
  Temp folders an unreleased build of this branch left under `cache/.tmp` are not
  cleaned up: no released Toil UI made one.
