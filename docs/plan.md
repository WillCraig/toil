# Plan

toil is a structured-JSON CLI and MCP server that gives AI agents and humans one
interface to the work around the code: enterprise tools and databases. The principles behind every choice here are in [CLAUDE.md](../CLAUDE.md).

## Approaches

- **npm and Node, nothing else.** TypeScript bundled into one JS file, published as
  `@imagile-dev/toil` with no runtime dependencies and no install scripts. Works where
  executables are blocked: `npx -y @imagile-dev/toil mcp` is the whole setup. A CI gate
  fails on any native addon, binary or install script.
- **Windows, macOS and Linux, all first-class.** No shell spawning, `node:path` everywhere,
  LF in the repo, and the full CI gate on all three.
- **One core, two front doors.** Each command is defined once with zod schemas and
  exposed as a CLI (`toil <area> <verb>`, JSON envelope on stdout) and as an MCP tool
  (`toil mcp`, stdio). The two never drift. The CLI is primary; MCP is the alternative,
  in the same package, in-process, and never listening on a port.
- **MCP gateway, later and separate.** A shared Streamable HTTP endpoint with mandatory
  auth, shipped as its own opt-in package on the same core
  ([design note](mcp-gateway.md), issue #4). Not v1.
- **A recorded command surface.** Integration commands, flags, envelope fields
  and env var names are recorded in the command contract
  ([command contract](command-contract.md)), so skills and scripts built on them
  keep working. A test diffs the CLI against it. Config is built keychain-first, and
  `toil config import` reads a config file in the shape the contract records, once.
- **Enterprise tools behind one auth bar.** Long-lived token pasted once, header or a
  plain-HTTP exchange, no interactive login. Env vars beat config files, always.
- **Databases, with reads that stay reads.** Pure-JS drivers for PostgreSQL, MySQL, SQL
  Server, SQLite (built into Node) and Oracle (Thin mode). List connections, test,
  list schemas, describe objects, preview rows, run a query with a row cap and paging,
  cancel. A write goes only through `db execute`, and needs `writes` on for the
  connection (on for a connection a person creates, off for any other, and one command
  turns it off) and `--allow-write` on the call. Covers what an IDE's database tools give an agent, without the IDE.
- **No code intelligence, for now.** Symbol search, references and diagnostics are
  left to language servers, which engineers already get from their IDE or can
  install for their agent. Without executables, Java and C# could only get
  name-matched answers, semantic TypeScript would be pinned to the last JavaScript
  compiler, and the bundle would grow more than tenfold. The reasoning and the smallest version
  worth reopening are in the `code-intelligence` skill.
- **Automated delivery from day one.** Conventional Commits → release-please → npm
  publish with provenance. The release also attaches the packed `.tgz` to the GitHub
  release for offline and mirrored installs. CI gate: typecheck, lint, tests, build,
  purity check, and a smoke run of the packed tarball on Node 24.22.1 and 26.12.1.
- **Agent review loop.** An agent reviews every PR and submits a formal review;
  `CHANGES_REQUESTED` dispatches a fix agent that pushes to the branch. Opt-out label
  `no-auto-fix`, stop label `needs-human` after 3 rounds, explicit reviewer and bot
  allowlists, and agents never edit the rules that constrain them.
- **Triage with redaction.** Issues from outside are redacted (secrets, internal hosts,
  org names from a secret-only denylist) before any agent reads them.
- **Repo-internal skills.** `ship` (local reviews, a screen review when a screen changes, fixes, and a four-minute PR watch), `integrations`, `databases`,
  `code-intelligence`, `mcp`, `secrets`, `automation`. One distributed skill for users.
- **Testing honesty.** Unit tests stub `fetch` and use `node:sqlite`; real database
  engines run as CI service containers. Each integration carries a verification level
  (`unit` → `live` → `stable`) that the unit suite alone can never raise.

## Start

1. `.gitignore`, `README.md`, `CLAUDE.md`, this plan, the integrations list
2. Package skeleton: `src/core`, `src/cli.ts`, `src/mcp`, tsup bundle, `check:pure`
3. CI + release-please + `ship` skill
4. First vertical slice: `db` area on SQLite and PostgreSQL, CLI + MCP, tests
5. Review/feedback/triage workflows
