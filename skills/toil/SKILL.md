---
name: toil
description: Use toil, a structured-JSON CLI and MCP server, to read from and (when allowed) write to databases and the enterprise tools an organization runs, such as issue trackers, source hosts, wikis, CI, artifact repositories, scanners and observability. Use when a task needs data from one of those tools or a database, or mentions `toil` commands, `toil mcp`, a toil connection, or a TOIL_* environment variable. Also use for whole jobs such as refine or build a ticket, review this PR, ship this branch, or map this codebase.
---

# toil

toil is the token-efficient alternative to MCP: the same commands as a CLI, each
returning one compact envelope, read a file at a time, not every tool schema up
front.

If `toil version` prints no envelope, toil isn't installed: `install.md`.

## Every call

- **Output.** Every command prints one JSON envelope on stdout: `{ ok, data, error,
  meta }`. Check `ok`; on failure, `error.code` says what failed and `error.fix` what
  to do. `meta.warnings` lists what matters but isn't a failure, and
  `meta.page.nextCursor` the next page.
- **Two front doors, one command.** `toil <area> <command>`, or the MCP tool named
  for its path (`db_query`) from `toil mcp --areas <area>`: same inputs and output.
- **Writes.** Reads are always allowed. A change needs `writes: true` on the
  connection and `--allow-write` (`allowWrite: true` over MCP). A connection a person
  creates starts with writes on; `toil connections writes <name> off` makes it
  read-only. Make only the writes asked for. Four differ: `core.md`, **Writes**.
- **Connections.** Env vars always win over `~/.toil/config.json`. `--connection
  <name>` picks one when an area has several; `toil connections list` names them,
  never a secret. To set toil up for someone, follow `setup.md`: you create
  connections, they enter every secret.
- **Untracked work.** Before work no ticket covers, rank open tickets with
  `toil util owi similar --query`, then ask the person where it goes: `core.md`,
  **Ticket the work**.
- **Files** stay in the workspace (`--workspace <dir>`, or the working
  directory).
- **Feedback** to Imagile (`toil feedback`) only when asked, scrubbed of company
  data, shown in full, sent with `--consent` only on their yes to that exact report:
  `core.md`, **Feedback**.
- **Less output.** `--select <expression>` keeps the fields you name;
  `toil wait --until <expression> -- <read>` repeats a read until it's true;
  `--summary-file <file>` and `--output-format toon` shrink a long listing.

## By job

Read the job's page, and `workflows/README.md` once.

- `workflows/refine-backlog.md`: find items to refine
- `workflows/refine.md`: make one item ready
- `workflows/plan.md`: plan one item
- `workflows/implement.md`: build it
- `workflows/verify.md`: check it
- `workflows/ship.md`: take your branch to a PR, answer its review, fix CI
- `workflows/review.md`: review someone else's PR
- `workflows/map-codebase.md`: map a repository and draw its diagram
- `workflows/classify.md`: categorize a backlog

## Where to look

| File | When |
|------|------|
| `core.md` | `--select`, big results, `toil wait`, paging, errors, writes, global flags, files, config, `api` passthrough, audit log, `./api`, feedback, certificates, proxies |
| `<area>.md` | One per area, named after it (`jira.md` for `toil jira …`): versions, credential, settings, commands |
| `projects.md` | Toil projects: building, sharing, briefing, pivots |
| `classify.md`, `standards.md` | Work categories; ticket rules |
| `db.md` | Databases: `toil db …` on every engine |
| `util.md` | Local utilities, no connection or network: `toil util …` |
| `sample.md` | Sample data to try toil on |
| `skills.md` | Skills marketplaces; keeping this skill installed |
| `mcp.md` | Running and registering `toil mcp` |
| `upgrading.md` | A new version, or a retired or renamed thing |
| `setup.md` | "Set up toil for me": Toil UI or not, connections, secrets, a toil project |
| `install.md` | Installing toil and this skill |

`toil --help` lists this install's areas.
