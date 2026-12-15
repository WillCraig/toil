# Codex's Implement and Verify start when the CLI lives in its own home (#697)

Found on the first live Codex run after #735 merged (macOS, codex-cli 0.169.0, the GitHub
sandbox repository). A safety-layer edit: it changes what a task's sandbox lets the agent read.

- **What failed.** Every Implement or Verify run with Codex ended before its first
  command: "sandbox-exec: execvp() of '…/codex' failed: Operation not permitted".
  Codex's own installer keeps the CLI inside its home (`~/.codex/packages/…`, with a
  link to it on the PATH), and Codex starts its sandbox by running that same program
  inside it. The sandbox refused the whole of `~/.codex`, so the program could not run.
  Plan and Investigate were unaffected: they have no sandbox.
- **The fix: the home stays refused whole, and the one entry of it that holds the CLI
  this run starts is readable** (`programEntry`, `ui/server/assign/sandbox.ts`, through
  `Workspace.allow`, which both adapters already pass on). The host says which CLI it
  will start (`AgentHost.cliPath`); its real path is compared with each refused folder,
  and the first path segment under the one that holds it is opened. A CLI kept anywhere
  else opens nothing: every Claude run, a Codex installed through npm, a run where no CLI
  was found.
- **Why not refuse the home entry by entry**, as Toil UI's data folder is. The first
  version of this fix did, and a review found what it costs here: the list is read when
  the run starts, and other programs write to a Codex home while a run is under way (the
  Codex app, its daemon, another session's SQLite `-wal` files, a first `codex login` with
  the file store). Refused whole, anything made there later is refused too. It also
  opened the home for Claude runs, which never needed it.
- **Why that works where the data folder's case didn't.** `Workspace.allow` was unused
  because a task's folder under a refused one can't run git or Node, which walk up from
  where they stand. The CLI is not a task's folder: it is started by its full path and
  needs to read only its own release. Checked live under `codex sandbox` with the profile
  of a real run: the CLI ran through the link on the PATH, git and Node ran in the task's
  folder, and the config, the history, the home's listing, the desktop app's daemon
  folder and a file sign-in in the home `CODEX_HOME` named were all refused, as was a
  write outside the task's folder.
- **What is readable that wasn't.** `~/.codex/packages`: Codex's releases, the desktop
  app's daemon releases, `rg`, voice resources, version and lock files. No sign-in or
  history lives there. The run's sandbox note lists it on its own line.
- **Live runs.** Plan, Implement (two questions answered on the card, the project's tests
  run, two files changed) and Verify all finished with Codex from the board. The
  connection's `writes` stayed off, and nothing was applied, committed or pushed.
- **Not checked.** Codex installed through npm (nothing is opened then, so it behaves as
  before), and any OS but macOS (no other OS runs a sandboxed task yet).
- **Left as they are, from the review.** The match runs against every refused folder,
  not only the agent homes: it matters only when a CLI path a person set in Settings
  points inside one (say `~/.ssh`), only a person sets that path, and still only the one
  entry holding the program opens. And `cliPath` is read when the workspace is built,
  while the run finds its CLI again a moment later: a Settings change between the two
  opens a program folder the run doesn't start, which reads nothing secret. Neither is
  worth the code it would take.
