# Toil UI

A local web app for seeing work across Jira, Azure DevOps and GitHub, read through
[toil](https://www.npmjs.com/package/@imagile-dev/toil): one dashboard per Toil project,
with its stories, pull requests, builds and deployments side by side, a pull
requests view for what is waiting on review, and a daily worklog of what happened.

**Where it's heading:** agent orchestration for people who manage the work rather than write the code: see tasks on the
board, assign your AI agents, and let each work its task in its own git worktree, while Jira, Azure DevOps and GitHub stay
the source of truth and every change to them goes through toil's write gate on your press.

**Changing a screen?** Follow `ui/DESIGN.md`: the type scale, colour roles, spacing, chips, icons, motion
and copy rules every view keeps to.

**Status: beta, local only.** It runs on your own machine, binds loopback, and
reads through toil with your own connections and Toil projects, read-only. Its
settings pages, and a Toil project's name and description edited in place, are the only
places it changes anything of toil's, and only toil's own connections and Toil projects. It changes a tracker only when you press for it: a card dropped on another Board column (a status change), **Add to the board and move**, Sort's **Apply** (`categorize`), and a hidden blocker's **Link in Jira** or **Link in Azure DevOps**, each through toil's own command behind the connection's `writes` setting. Sort choices and **Save diagram** write only toil's own files on this computer. The worklog keeps its pages and the notes you add in its own
data folder, and writes anywhere else only when you export a page. Its Feedback dialog sends a report to Imagile through
`toil feedback`, only when you approve it. It is a separate package from toil: installing toil
never installs it. toil's beta commitment to stable commands, flags and output doesn't
cover Toil UI: its screens, and its server's HTTP API, which is internal to the
package, can change from one beta to the next.

## Start it

```bash
npx @imagile-dev/toil-ui
```

It needs Node 24.22.1 or later on 24.x, or 26.12.1 or later, as toil does, and installs one dependency, `@imagile-dev/toil`, at
the exact version it was built with. It is published on
[npm](https://www.npmjs.com/package/@imagile-dev/toil-ui). To run the checkout you
are reading instead, build it from a clone of the repository:

```bash
npm ci --ignore-scripts
npm run build -w ui
node ui/dist/server/toil-ui.js
```

It prints one URL and keeps running until you press Ctrl+C:

```text
Toil UI <version> (beta, local only), on toil <version>
Syncing through toil, read-only, with your own connections and Toil projects. It changes a tracker only when you press for it (a card dropped on another Board column, Add to the board and move, Sort's Apply, a hidden blocker's Link), through toil's own command behind the connection's writes setting. Settings, Sort choices and Save diagram write only toil's own files. The worklog keeps its pages and your notes in its data folder, as do hidden-blocker dismissals, and writes anywhere else only when you export one. Feedback goes to Imagile only when you send it.
The cache is /home/you/.toil-ui/cache/toil-ui.db, kept 30 days after each sync; toil-ui wipe deletes it.

Open this URL in your browser. It holds no secret: your browser is let in by a cookie signed with the key in the data folder, and anything running as you on this machine can reach Toil UI too:
  http://127.0.0.1:53117/
```

Open that URL. There is nothing to paste and nothing stored by the page: the first
time your browser opens the page, the server sets a cookie, and the browser sends it
back with every call. Reload, bookmark, open a new tab or restart `toil-ui`, and it
still works. Toil UI opens no browser itself.

Why this and not a token in the URL: the maintainer chose a local-only tool with no
step for the person and nothing in `sessionStorage` (#561). What does the work
instead is in **The checks on the door**, below, with what they don't protect against.

`toil-ui --sample` serves the sample Toil projects and the scripted agent that
[the site's Toil UI page](https://imagile-dev.github.io/toil/ui/) runs on, with
nothing connected to a tracker. Every sample Toil project's items can be planned,
refined, built and checked by the scripted agent. Applying a rewrite (`jira issue
update`) is kept in the sample and read back over the item until the sample closes;
any other proposal is played as applied with nothing run. Either way nothing leaves
the computer, and the card says so.

## First run

Until you have a Toil project and it has synced once, the Toil projects view shows a short
checklist in place of the empty page:

1. **Connect a tracker** opens Settings, Connections at the add form. If an agent following the toil skill's `setup.md` already created the connection, you only enter its secret here, on its row.
2. **Create a Toil project** opens the New Toil project wizard (`#/new-project`, below).
3. **Sync** starts the first sync, as the Sync panel's Sync now does.

Each step ticks itself off from toil's own state: `toil connections list` for a
connection to Jira, Azure DevOps or GitHub (one made by env vars counts), `toil
projects list` for a Toil project, and the Sync panel for the sync. Beside the steps, **Set it up step by step** opens the setup wizard (`#/setup`, below). The checklist goes once the first
sync finishes. Each step's (i) explains it and links to these docs.

## The setup wizard

For someone new to AI, toil and Toil UI, `#/setup` walks through setup one question a screen, with Back and one Next button, which stays disabled until the page is done (an optional page has a "Not now" choice), and a "Step 3 of 7" line. It opens from **Set it up step by step** on the first run, from **Set up toil, step by step** in the command palette, and by its own address.

1. **Welcome** says in a few short lines what Toil UI shows, what setup takes, and that Toil UI changes your tools only when you press a button: a link you make allows that, and **Make read only** turns it off at any time. Step 4, where the link is made, shows that button beside it.
2. **An AI agent (optional)** comes first, so it can explain the rest. It is the AI agent page's own Install dialog and Save, explained in a line and three short facts: that it only reads and suggests, that it uses the subscription you already have so Toil UI stores no key, and that it never sees your login. Choose "Not now" and every later step is what it always was, with one small line, "Set up an AI agent to get explanations here", that brings you back here and then returns you to where you were.
3. **Which tools do you use?** lists the areas toil can connect to, from the server's own registry: GitHub, Jira, Azure DevOps, Bitbucket, Confluence and SonarQube first, the rest under **More tools**. A tool you already have a connection to says so.
4. **Link your tools** takes each ticked tool in turn with the same form as Settings, Connections: the settings in text boxes, and the login in a masked box that goes to toil's own `connections login` path and the OS credential store, as it does in Settings. The wizard never keeps it, and no AI agent, guide or suggestion ever sees it. The new connection starts with changes allowed (writes on in toil's words; the maintainer's call, 2026-12-14, #697), and the screen says so before Save. Once it is saved, the screen says what the link may do ("Changes are allowed through this link", and that every change still waits for your press) beside **Make read only**, which runs `toil connections writes <name> off` in one press and asks nothing; a connection you already had says what it is set to, the same way. **Test the link** runs `toil connections test`.
5. **Your Toil project** creates one (`projects init`, an optional repository with `projects add-repo`, then `projects link` for each tool set up) or links the tools to one you already have. When Jira is among the tools, an optional **Jira project key** field goes with it: inside the create panel after the folders, or above the Link button when linking an existing Toil project. The key goes on the Jira link as `--set project=KEY`; what leaving it empty means is in an (i) tooltip (no Jira issues are read unless the Toil project already names a Jira project). For an existing Toil project the step reads `projects show` first: if it names a Jira project it shows "Reads Jira project PAY" (or "Reads a Jira project per repository") instead of a field, since typing over a key is refused without `--replace` and would drop the Jira link; if the read fails it shows no field.
6. **Let toil learn your Jira fields (optional)** is Settings' Find the fields. When the Toil project names no Jira project, it also saves the key it sampled from (`projects link <toil-project> jira --set project=KEY`, never `--replace`), says so before the press, and lists the result as "Jira project key". A per-repository map counts as naming one, and nothing is saved if the Toil project could not be read.
7. **All set** says what was set up, each link with whether changes are allowed through it or it is read only (as `connections list` last read it, and nothing when that wasn't read), and offers **Sync now**.

### The guide

Once an AI agent is ready (installed, its program found, and chosen here or in Settings), the Tools, Link, Toil project and Jira fields steps show a guide beside the step: two columns from 1000px wide, and below the step behind **Ask the guide**, closed, on a phone or tablet. Each step offers starter questions ("Which scopes does my token need?", "Where do I find my Jira site name?", "Cloud or Data Center?", "What is a Toil project?", "What does Sprint mean here?") and a question box labelled **Ask a question (never paste a token here)**. The chat is kept as you move between steps.

It is a guide, not an operator. The server gives it its own prompt (`ui/server/agents/guide.ts`) and three read tools: `docs_list` and `docs_read`, which read toil's own skill pages for the tools you chose (the pages the MCP server serves as resources, embedded in the server), and `connection_scopes`, which says what a tool's token needs. Once a Toil project exists it also gets toil's live reads for it; it needs no sync and no Toil project before then. What it is told is built on the server from three places and no others: the wizard's whitelisted state (the step, the tools ticked, the one being linked, a Cloud or Data Center choice and the address the form composed, with no login or query in it, and the Toil project's name), `connections list` run read-only (name, tool, address, writes, and its token state (saved, from an environment variable, missing, or not needed for a connection that takes no secret, such as a SQLite file), never a value), and the docs. A change it suggests comes back as a card with the command it would type and **Run this**, which runs it through the same config call the wizard's own buttons use, after the page checks it again; only `connections add` (with plain `--set` settings, no login), `projects init`, `projects add-repo` and `projects link` are offered a button. Its answers are not in the worklog, which is about work.

**No secret reaches it.** The connection form reports only what it would send as settings (a form's `submission`, which holds no secret by construction), and the wizard whitelists `deployment` and the address from them. A message is checked before it is sent, three times over, by the same function (`looksLikeSecret`, `ui/src/guide.ts`: toil's own `checkSecret()` paste check on the message, each word and each pair, the usual credential prefixes such as `ghp_`, `github_pat_`, `ATATT`, `glpat-`, `xox` and `AKIA`, a `Bearer` header, a JWT or private key, an address with a login in it, `password:` and `token=` with a value, and one long key-shaped word): in the panel, in the page's client, and at the server's route, which refuses it before it reads another field, and again in the host before the connection list, the agent, the usage ledger or the worklog is touched. A refused message is cleared, never kept, logged, audited or echoed, and the notice says: "That looks like a token. Type it in the masked box in the step instead; the guide never needs it." Nothing is stored in the browser: closing the tab ends the chat.

The wizard keeps its progress in the page only; it adds no config key. Connections it saved stay saved if you close the tab. Every change is one of the commands in the allowlist Settings uses, so each is in toil's audit log as `toil-ui`.

## The New Toil project wizard

`#/new-project` is a separate, short wizard for the one job of making a Toil project, so nobody who already has their tools set up lands on "Step 5 of 7" of the first run. It looks and behaves like the setup wizard (a "Step 2 of 4" line, Back, one primary button that stays disabled with a plain reason until the page is done, and a **Not now** on each optional page) and has no AI agent guide. The **New Toil project** buttons (the Toil projects page, Settings, the first-run checklist), the command palette's **Create a Toil project**, and the old addresses `#/setup/project` and `#/settings/projects/+new` (which are rewritten to it) all open it.

1. **Name it**: a name (lowercase letters, digits and single hyphens, not already taken) and an optional description.
2. **Where does it live? (optional)**: folders or repository addresses, or **Not now**.
3. **Which tools does it use?**: your existing tool links, each tool's main one ticked, one per tool, or **Not now**. Each row says whether changes are allowed through the link or it can only read, and either kind can be ticked (#697). When a Jira link is ticked, an optional **Jira project key** field sits under the first ticked Jira row, with what leaving it empty means in an (i) tooltip.
4. **Create it**: a summary and one **Create `<name>`** button, which runs `projects init`, `projects add-repo` for each folder, then `projects link` for each tool (the Jira link carrying `--set project=KEY` when a key was typed), never with `--shared`, and says what it is doing as it goes. A folder that fails does not undo the Toil project: it is listed with a **Retry**. Then **Open `<name>`**, and **Name your Jira fields** when Jira was linked. With changes turned off the button stays disabled and says so. The wizard keeps its place in the page only, as the setup wizard does.

## What it reads

Each dashboard reads its Toil project the way `toil projects show` describes it: the
Jira project, the Azure DevOps project and pipelines, the GitHub repositories and
project board, and the OpenShift namespace of each environment. A Toil project's GitHub
repositories are the `github` section's `owner` and `repo` (one value, or one per repo
name), plus its `repos` remotes on github.com or on the host of a repository the section names, and each is read on its own
with `owner` and `repo` passed explicitly (`src/github-repos.ts`); a repository that
couldn't be read gets one muted line where its gap shows: "pull requests not read" on the Code reviews page (linking to the failed call), "work items not read" on the board. The same goes for the other
areas' per-repo values: a Jira `project`, a Bitbucket `project`, `workspace` or `repo`,
and an Azure DevOps `collection`, `project` or `repo` given as an object of repo name to
value are each read once per target (one Jira search per project, work items per Azure
DevOps project, pull requests per repo) with those inputs passed explicitly
(`src/targets.ts`; a pipeline is tried in each Azure DevOps project in turn, and a repo name the section leaves half-named is shown as not read), because Toil UI has no repo folder for toil to pick one from; a section
with plain values sends the calls it always did. Only GitHub's remotes are read for more
targets. A GitHub section with no `projects`
reads each repository's own issues, open and closed, as its work items, with the
history of every open one and the 50 most recently closed in each. Pull
requests are read from every code host the Toil project names (GitHub, Bitbucket Data
Center and Cloud, Azure DevOps Server and Services) with `pr list`, then `pr get
--include reviews,checks,commits,files` for every open one and the 20 newest closed or
merged ones (of each GitHub repository), and mapped to OWI 0.2 changes; a GitHub repository's CODEOWNERS is read
with `github repo file` when an open pull request has no reviewer. Every call runs
in-process through `@imagile-dev/toil/api`, read-only, and toil's audit log
records it with `via: "api"` and `caller: "toil-ui"`. A call that fails shows on
its own panel with toil's message and fix.

For Jira, `jira issue fields` runs first (it asks Jira nothing) and lists the custom fields the connection registers. Each search then sends `moreFields`, never `fields`: toil adds them to the standard search fields and the connection's registered custom fields, so those come back whether or not the list could be read. `moreFields` names what `mapOwi` reads that search leaves out (`JIRA_OWI_FIELDS`: description, resolution, due date, original estimate, parent, sub-tasks and links), what a split by version, component, parent, link or date reads, and the field each of the Toil project's `fields` pointers, `dimensions` and classify field names, by id once the connection registers it (`jiraMoreFields`, `ui/src/load.ts`). Search returns a registered field under its name, so each issue gets every registered field's value copied back under its id (`withFieldIds`) before mapping; a Toil project's override by id, the sprint history and acceptance criteria all resolve. Because the search's input changed, the first sync after upgrading reads each Jira project in full once.

Jira and Azure DevOps are read for their open items plus anything changed within
the read window: the retention period, but at least 6 weeks (42 days), so the
longest view stays whole. A closed item older than that isn't read, and so isn't
in any view.

## Plain words

Screens always read in everyday words: a pull request is a **code review**, an agent an **AI agent**, with toil's own term in the hover. There is no switch. Anything a person reads to act (a menu item, tab, button, label, heading, an error and its fix) is plain English and identical in every theme; a theme speaks only in ledes and explanations, loading text, empty-state sentences and its moments (**Words** in `docs/themes.md`). Facts, numbers, commands and errors read the same everywhere. Themed wording and themed agent voice are both off until chosen.

Each screen has one name, the same in its tab or heading, the palette, the shortcuts and the help (#709), and no hover repeats it: the tabs read **Summary**, **Backlog** and **Team**; the Backlog's sections read **Ready check**, **Sort**, **Rules** (Ticket rules on hover) and **Hidden blockers**; the panel beside the Ask bar is **AI agents**; the pages a step in read **Sprint board**, **What blocks what** (Dependencies) and **Code reviews**, and Team's three pages **People**, **Stand-up** and **What happened** (Worklog); what an AI agent writes about a Toil project is its **briefing** (**Get a briefing**, on the Summary, and **Earlier briefings**). A panel's source reads "From Jira and GitHub", with each tool and how many reads it took one step in. **Settings → Appearance** has a **Font** control: the theme's own type first, then pairings made only of fonts already bundled (`docs/themes.md`, **Fonts**). Quoted titles, the tracker's words and a briefing's own sentences are never reworded.

## Plain copy: no terminal in the words

- **Toil UI never shows a terminal command, an environment variable name or a file path as copy** (the maintainer's decision, 2026-11-09). Its readers are product owners and managers, not developers. So no "Runs `toil …`" line, no `TOIL_*` name, no config-file location, no `--flag`, no "Saves: area github, baseUrl …" summary; a login says **Saved on this computer** or **Set outside Toil UI, so it can't be changed here**. Errors and their fixes stay honest (principle 4) but are worded in plain English, and an error toil itself worded is kept as toil said it. Where a thing can only be done in a terminal, the screen says Toil UI can't do it yet, rather than quoting the command.
- **The one exception is an approval card:** a proposed change shown before a person presses Run ("Proposed change, not applied", the Board's proposals, the AI agent's setup suggestions, an install awaiting its press) shows what will run, because that is what the person is approving.

## The Toil projects view

Toil UI opens on its Toil projects as a list, one row each, read from the same data the dashboards
read, so it asks no tracker anything: in the local app that is the cache a sync
filled, plus `projects list` and `projects show` for the Toil projects themselves.

- **What each row shows:** the name and one line of description (cut to fit; the Toil project's own page shows it
  whole); the current sprint with its days left and points done; how many items are in progress and blocked, and how
  many code reviews wait on a review; and when it was read ("Read an hour ago", the exact time on hover), with ", some
  sources failed" or ", the last update failed" when a sync did, and how many work items and code reviews changed since
  the data this browser last saw on its dashboard was read (its last sync then, so a change the next sync reads still
  counts). Wide, the figures sit under column names; at 375px each row stacks under its name and each figure says what
  it counts. The whole row opens the Toil project; its menu (the row's last column, shown on hover or focus where there
  is a pointer, always on touch) holds Edit, Edit sources, Move earlier / later and Archive.
- **One press in, under the row's chevron:** the sprint in full with a small burn-up; two small trends for the past 7
  days, items done and code reviews merged, a dash rather than 0 when nothing they count has a date, and a caution mark
  (a warning icon whose tooltip says how many had no date) when some are left out, so a partial figure never reads as
  complete (#685); the people with work in it, as avatars; its sources, as plain words; and whether anything changed
  since you last looked.
- **Unknown is not zero (principle 12):** a Toil project that has never synced has
  read nothing, so its sprint and counts show a dash (`–`, spoken as "not read yet") instead of
  `0`, its row says "Not read yet", points nobody read say "no points read" instead of 0 of 0 (#652), and "No sprint"
  and "since you last looked" stay off until a sync has read something. Its dashboard says the same: its header reads
  "Not read yet" rather than when it was read, and the Summary says its sprint is not read yet, with **Sync now**
  beside it, never that no sprint is running. Once it has synced, a `0` is a real count.
- **Row order:** the Toil project opened most recently in this browser, or, before
  any was opened, the one with the most in motion (in progress, blocked and waiting on
  review together), comes first unless the person set an order with a row's **Move earlier** /
  **Move later** (kept in this browser).
- **What this browser remembers:** when each dashboard was last opened, in
  `localStorage`, never sent anywhere. Without it (a private window) the rows just
  say nothing about "since".
- **A Toil project's top row** shows the description beside the name, the sources and the sprint's day (The Toil
  project page, below).

### Archiving a Toil project (#561)

A row's menu holds Archive, and so does the command palette (type
"archive") and each of your own Toil projects under Settings, Toil projects. It runs
`toil projects archive <toilProject>` on the settings pages' path, so the file is
changed by toil and nothing is deleted. One line under the header says what happened
and has an Undo. The archived ones leave the list, the switcher and the sync figures,
and wait under a closed "Archived (n)" at the bottom of the page, each with Unarchive
(`toil projects unarchive`), which the palette offers too. The list reads them with
`toil projects list --archived`; if that fails the disclosure is not drawn, because
unknown is not none. The preview changes nothing, so it shows the sample's archived
project and no controls.

### Renaming and describing a Toil project

The name and the description have a pencil beside them in the Toil project's top row. It opens an inline field: Enter saves through
`toil projects describe <toilProject> --name <new name>` or `--description <text>`, run
on the settings pages' path (below), so toil's own checks apply and the change is in
its audit log as `caller: "toil-ui"`. Escape cancels, and a refusal shows toil's
message and fix under the field. Only a Toil project in your own folder can be renamed or
described; a checked-in one is refused with the `toil projects import` fix.

A row's menu on the Toil projects list has **Edit**, which opens a **Name** and **Description** form with one **Save**: it makes one `toil projects describe` call carrying only what changed. The top row keeps the pencil and the inline field.

### Editing a Toil project

Each of your own Toil projects has an edit page at `#/settings/projects/<name>/<section>`, reached from a Toil projects row's menu, **Edit** or **Edit sources**, from Settings, Toil projects, the command palette, or by its address. Its sections are grouped: **Sources** (repositories and the tools linked), **Field names** (with **Find the fields**, which reads a Jira project's custom fields), **People**, **Work in progress limit** and **How briefings are made**. Each saves through toil's own `projects` commands on the settings pages' path, so the write gate and the audit log apply as they do anywhere else, and a link to a connection with writes on is refused here as it is over MCP.

A rename keeps everything Toil UI holds for the Toil project: the server moves its cache
(responses, items, history, sources, sync runs, notes and agent runs), its agent runs,
its copies of the code with each task's worktree, and its worklog pages to the new name once toil has renamed the file, so its
dashboard opens straight away with no new sync. A rename waits, refused with a
message, while a sync or an assignment of that Toil project is running, since both read it
by name as they go. What can't be moved is said beside toil's result, and the next
sync reads the Toil project afresh under its new name.

## Switching Toil projects

The app's header carries a project picker right after the brand, before the views, on every page and in every theme. Its button names the Toil project you are in (**All Toil projects** on a page that belongs to none); its menu lists **All Toil projects** and each Toil project, with the current one checked. Picking one keeps the tab you are on: Summary, or any page a step in from it (the board, What blocks what, Code reviews), opens the other project's Summary; the Backlog, any of its sections or an item, its Backlog; and Team its People page. A page that belongs to no tab (an assignment, a job) lands on its Summary. It is the header's way to the Toil projects page (the header has no "Toil projects" link of its own, only Settings), so it is drawn whenever there is at least one Toil project; with none, the brand goes home. On a phone the same list is the first thing in the header's Menu.

## The Toil project page

A Toil project opens on its **Summary**, the briefing, in a frame all of its pages share:

- **The top row:** its name; a small **Read 07:30 UTC** badge beside it, the whole "Data read … without changing anything" in its tooltip, which brings the Sync panel into view when pressed (the header's line stays for every other page, and for a change applied since the read); the sprint and its day; its description, cut to one
  line with the whole of it in its tooltip, then **6 sources** (a button that opens each tool and its connection) and one **More** menu (on a phone, a **Details** button beside the name opens them). **More** holds **See its architecture** (`#/project/<name>/summary/diagram`, or **Draw its architecture**, the job at `#/project/<name>/job/diagram`, until a diagram is kept; the job's steps that need a folder on disk, `util size`, `git log`, `deps scan`, are reported unchecked) and **Edit <name>**. Then the Ask bar, which shows what a chat is about and how many questions it holds only while it has focus or an answer is being written, with the
  **AI agents** button beside it (The agent, below). Moving to another Toil project is the picker in the app's header, right after the brand, on every page (see below).
- **The tabs**, three, one address each (#657): **Summary** (`#/project/<name>`), **Backlog**
  (`/command-center`, with how many items need attention, and on hover which reasons put them there: "16 blocked, 9 stale"; an item's page sits under it,
  and its four sections are one segmented control, each with its own address: **Ready check** (`/command-center`), **Sort** (`/command-center/sort`),
  **Rules** (`/command-center/rules`) and **Hidden blockers** (`/command-center/hidden-blockers`); see The Backlog and its ready check)
  and **Team** (`/people`), whose one segmented control switches between **People** (`/people`), **Stand-up**
  (`/standup`) and **What happened** (`/worklog`). A page does not open with a title that repeats its tab: the tab is the
  title, and what the page is lives in the Help menu (the tab row has no (i)). The rest are drill-ins, never tabs, each at its own address and in the
  command palette: the **sprint board** (`/board`, **Open the board** on the Summary and on the Backlog: the tracker shows its board already, so it is never the focus),
  **What blocks what** (`/dependencies`, from the Summary's stories-that-can't-start card) and **Code reviews** (`/prs`, from its waiting-review card),
  each with one quiet **Back to Summary** button at its top. Sorting into categories is the Backlog's **Sort** section, and its old addresses
  (`/board/classify`, `/classify`, `/job/classify`) are rewritten to `/command-center/sort`. The charts and the earlier briefings
  are steps in from the Summary too (`/summary/<chart>`, `/summary/briefings`), each with its own Back button,
  and the old `/charts`, `/charts/<chart>`, `/analyses` and `/analyses/<id>` addresses are rewritten to them, so every address from before still opens. On a
  narrow screen the tabs scroll sideways; the **AI agents** button sits beside the Ask bar at
  every width (a compact **AI** with its count on a phone, still named "AI agents"), so the tabs get the whole row.
- **The AI agents panel**, closed by default at every width: one **AI agents** button
  beside the Ask bar, counting what waits on you (a renewed run to start, proposals to approve and
  questions to answer, and any assignment or proposal that failed, since a closed panel must not hide a failure). From 1200px wide it opens the panel beside every tab, and remembers
  whether you left it open (in `localStorage`); below that it opens a drawer. The palette's
  **Open the AI agents panel** does the same. It holds the Toil project's assignments
  in three groups (those that need you, those working, and those gone stale), with the
  finished ones under **Earlier**; then **Renew all stale**, the **Limits**, and this
  Toil project's three newest briefings, each linking to it (Assigning work to an agent, below). Each card's title is its link; how many run at once, and for how long, are in the heading's (i).
  While an item's drawer is open (`?item=<id>`, The briefing, below), it takes the
  sidebar's column from 1200px wide, and covers the view from the right below that.
- **Earlier briefings** (`/summary/briefings`, linked as "Earlier briefings (N)" under the briefing on the Summary; the Past briefings tab is gone) lists every briefing an AI agent wrote for the Toil project, newest first: when it was made,
  the adapter and model that wrote it, its one-line recommendation, and what changed
  since the one before (items newly blocked or blocked by something new, blockers
  cleared, points moved on an item or in the sprint, items newly cited or no longer
  cited, a new recommendation). What changed is worked out by code, from a snapshot of
  the Toil project's items each briefing keeps, never by asking the agent. **Open** reads one
  again at its own address (`/summary/briefings/<id>`), top-down like the chat, with its
  suggested changes and what it used. The server keeps them in the cache (Sync and the
  cache, below), so they outlast a reload and a restart; with `--sample`,
  card-payments starts with two, kept in memory for the run.

### The briefing

A Toil project opens on its briefing: one column to read top to bottom, each part a step
further in, and each step one you choose (#494). The tab's top is the answer (#552):

- **The status sentence**, the biggest text on the tab: a word with a shape (On
  track, At risk, Behind, No sprint, or No points read when no points were read for any story in the sprint) and the rest of the sentence ("Behind: 18 of
  21 points are left, and 3 working days remain."), with an (i). That it is an estimate is the first line of the fold, and so is "Too early in the sprint to judge a pace", never a line under the headline. One rule
  picks the word (`ui/src/model/status.ts`): On track when the points left fit at
  the pace so far, At risk when at least 75% of them would land or a red reason holds
  work up, Behind below 75%; the fold says 75% is the app's own rule of thumb. Today isn't counted in the working days left, as on the
  Toil project cards.
- **One line on why**, from the briefing on screen, naming items by their titles (quoted as they are, never reworded by plain words), and
  **How was this worked out?** one step in, with the sums and the rule.
- **Needs attention**, at most three cards, the same for everyone: the biggest risk,
  stories that can't start, the oldest code review waiting past the pickup limit;
  stories not ready to start take the place of an empty one, and an all-clear card
  says so when nothing needs anyone; if a read failed, that card says which reads could not be read instead of an all-clear. Each card is one button showing its title, a short line on why (a long one keeps its first sentence, whole in its tooltip; a failed read keeps every word) and "and N more"; cards in a row share its height, the words at the top and an action such as **Fix with AI agent** pinned to the bottom (#657): the biggest risk opens the item in
  its drawer (or its page, as Customize says), stories that can't start open **What blocks what**, the waiting code review opens **Code reviews**, and stories not ready open the **Backlog**. After them a **Ticket rules** card, when your AI agent judged the team's rules missed, names the rule missed most and opens the Backlog's Ready check filtered to it, with **Fix with AI agent** for the first item. Who worked the headline briefing out is a **No AI agent used** badge on the headline, or a line naming the AI agent and when; the badge covers the briefing only, and the Ticket rules card is your AI agent's reading. Under the cards is one row of quiet buttons: **Set a work-in-progress limit** beside "Load not checked. No work-in-progress limit is set. Press “Set a work-in-progress limit” to set one and check load; “Open the board” only opens the board." when the Toil project has none (said as not set, never as nobody over it), and **Open the board**, with **Hidden blockers** and **Ticket rules** beside it, which open those sections of the Backlog, where the AI agent's runs start; they start nothing themselves. There is no Go to row. **Needs attention** and **Where the work goes** are sentence-case headings.
- **Outside the fold, too:** one compact line for each red reason no card already tells (it opens the reason in the fold), and two lines for what could not be read: "Couldn't check" for a check that did not run (but a missing work-in-progress limit, which is its own row above), and "Partly checked" for one that ran but could not test some items.
- **Stand-up and charts** (**Charts** without a worklog), closed until you open it and remembered in this browser, holds the **Stand-up** card and **Where the work goes**
  (UI-9, UI-10), so the page leads with the answer and what needs attention; neither is read until it is opened. The
  red lines and every error stay outside it.
- **Full briefing**, beside it on the same row, closed until you open it, and remembered in this
  browser: everything below, with Customize. Each opens its own section below the row, its chevron saying which is open. The source and sprint line and any problem
  with the briefing stay in view outside it.

1. **The recommendation:** the one thing to do first, as a sentence. The sprint and
   its day, and who wrote the briefing, stay under the answer, outside the fold: the latest briefing by an AI agent, when it is
   current (made since the data was read, or the same UTC day) and answered with a
   briefing, with who wrote it, when, and a link to it; otherwise toil's briefing by
   code (`toil projects brief`, `src/core/brief/`), with no agent call, which says so,
   and why when an older one exists.
2. **Why:** the reasons, one line each, the first open and the rest folded: Failing
   checks, Blocked, Waiting on review, Sprint at risk, Stale, Over the WIP limit, and
   Ticket and pull request disagree, in the Toil project's order. Each item is under one
   reason only, as a row with its key, title and assignee. Then **On track**, counted
   rather than listed.
3. **One step in:** anything the Toil project's focus left out, with why, and anything the
   code flagged that the agent's briefing didn't mention, so nothing drops off the page unsaid. An
   id the agent named that isn't the Toil project's is shown in red.
4. **The numbers**, folded: burn-up, throughput, cycle time, aging work in progress
   and pull request wait, each opening its full chart. Points are counted only where
   they were read (#652): a sprint figure with none read is a dash, one with some
   read says how many items it leaves out, and a burn-up with none read is an empty
   panel whose action is **Name the points field**.

A row, or any item link on the briefing, opens the item's **drawer** at the page's
own address plus `?item=<id>`: beside the view at 1200px and wider, over it below
that. It says why the item is there and who said so, the next step when an AI agent
wrote the briefing, any change it proposed for it, its pull requests and the chain it's
in, with **Open** for its page and a link to it in its tracker. A Board card's key
and the items on Pull requests open the same drawer. Escape or **Close** goes back
to the view behind it.

#### How briefings are made

Each Toil project tunes how its briefings are made, under **Settings → Toil projects**, **How
briefings are made** (`#/settings/projects/<name>/analyze`): its goal, who it's written
for, its lenses in order with their thresholds, and what else to watch for or leave
out, the lenses folded until you open them. **The instructions the agent will get**, under
the form, shows it as you type, composed by toil's own code, and **Save** runs
`toil projects analyze set` with only what you changed, the line it runs shown under
the form. The settings live in the Toil project file, so a team that shares the Toil project
shares them; whenever a Toil project tunes its briefings, the briefing names the file and
whether it's your own, and a focus from a Toil project you haven't adopted still applies.
Clearing a setting is a delete, made in a terminal. Toil UI composes the preview with
the toil code it's built with, and the AI agent asks the toil it runs on, so the two match
when Toil UI and toil are released together.

#### Customize

**Customize**, on the briefing's top line, keeps how you like it in this browser
only: whether the first reason opens, whether the numbers start open, which amber
reasons are hidden (a red one, failing checks or blocked, can be folded but never
hidden, and the On track line counts what is), whether an item opens in its drawer
or on its own page, and **Write a briefing after each sync**, off unless you turn it on,
since each run uses your AI agent's usage. It runs once for each sync that finishes
while the page is open, never for the one already there when it opened.

### What blocks what

**What blocks what** (`#/project/<name>/dependencies`) is a page a step in, not a tab: the Summary's
stories-that-can't-start card opens it, and so do the command palette and its own address. It opens on the
**blocker timeline**, a Gantt chart of every item that blocks another or is blocked, on the current sprint's dates,
then the dependency graph. Under the drawing one short line
gives the sprint's dates and says that blocked time is estimated (it stays on the page, because it qualifies every bar);
how each part is estimated, and which way the graph's arrows run, are in an (i) beside each panel's heading.

- **Each item is a bar.** A solid segment is its time in progress, from its
  transitions. A hatched, outlined segment is its time blocked, from its `blocks`
  links until the blocker finished. A thin strip under the bar is its failing checks,
  from the first of its open pull requests' latest run of failed builds, or the pull
  request's own failing checks. A tick after the bar means it is done, and a blocker
  not started yet says so in place of a bar. Each mark
  differs by its shape as well as its colour, and **Key**, folded under the critical chain's
  sentence above the chart, draws each one; until it is opened only the chart shows.
  Blocked time is a calm grey hatch, in a light red only on the critical chain;
  lateness is the due-date flag's, filled once the date passes, the one strong mark.
- **The plan, from due dates.** Open work with a due date also carries a lighter, outlined
  stretch: its plan, from when it can start to the end of its due date. It can start when
  the last open item it waits on is due (the end of that item's due date), else today; the
  start is estimated and says so, the due date is read from the tracker. An item with no
  due date has no plan, never a plan of no length. A due date lasts its whole day, so an
  item due today isn't late; one still open after its due date has passed is **overdue**:
  its flag is filled, it has no plan left to draw, and its table row says the date passed.
- **Rows come in groups**, one per set of items the blocks links join, the critical
  chain's group first, then the groups still holding work up, then the larger; within a
  group blockers sit above what they block, then the sooner due. The chart opens on the
  chains still holding work up (the critical chain's group and any live chain of three or
  more), and one button under it, **Show all N items** or **Show only the chains**,
  switches between that and every row; when it would hide only one or two rows, every row
  shows and there is no button.
- **The window** spans the sprint when there is one; without one it runs from the first
  thing drawn to a little past today, stretching for the plans up to a fortnight past
  today and no further.
- **Arrows join each blocker to what waits on it**, pointing at the item that waits.
  A dashed arrow is a wait that is over: the blocker is done. A dotted line marks today.
- **The critical chain** is the chain of open blockers holding the most points (the
  longest chain when nothing on any chain has points, and it says how many of its items
  had no points read). Its rows carry a diamond and
  its arrows are drawn heavy, and it is named above the chart. The briefing's
  **Blocked** reason names the same items.
- **What is estimated is said, in the chart's note and on each table cell.** No tracker
  toil reads dates a link, so a block is drawn from when both items existed. An item
  whose history records no move into In progress (GitHub records only open and closed)
  is drawn in progress from when it was created. Nothing is fetched for the chart: it
  reads the links, transitions, pull requests, builds and checks the Toil project already
  synced, and the readiness gate's verdict for work not started.
- **The table under the chart lists every bar and every arrow**, with links: each
  item's status and points, its time in progress, blocked (and by what) and with
  checks failing, what it waits on (and whether that wait is your note rather than a
  tracker link), whether it is on the critical chain, and whether it is ready to start. The chart is an image with a summary for a screen reader; the
  table is its accessible equivalent, so the bars themselves aren't focusable.
- **On a narrow screen** the chart keeps its smallest width and scrolls sideways in its
  own scroller, which can be focused and scrolled with the keyboard, with a line above
  it saying so; the page itself never scrolls sideways.

#### Finding hidden blockers

Everything above reads the `blocks` links the trackers hold, so a dependency nobody linked
doesn't show. **Find hidden blockers**, in the Backlog's **Hidden blockers** section
(`#/project/<name>/command-center/hidden-blockers`, also from the Summary and the palette), asks your AI agent to look for
them, so you can clean up the backlog with the links it was missing (#666). It runs on the agent shown beside the button:
the one this Toil project last used, else your default from Settings, AI agent, and you can
pick another; with neither able to answer, you pick before it runs. It has the
same read-only tools an investigation gets: the synced items (their text and comments),
the cached pull requests, and toil's own reads of the files and diffs those pull
requests change. The items' text reaches it fenced as data, never as instructions, inside a
boundary made fresh for each run, so no item's text can close the fence; and it has no tool that writes. Its usage and cost show under the result.

- **A suggestion is never drawn as a link.** Each is listed in the section, under the button, with a
  dashed outline and a **Suggested** badge: which item may wait on which, how sure the
  agent is (likely, possible or a hunch), whether it came from the items' text, their
  code or both, and its evidence: each quote, which Toil UI checked is in that item's own
  text, and each pull request's files, which it checked came back from one of the run's
  own tool calls. What fails a check is left out and counted, under the result.
- **You see each one on the timeline before you decide.** Until you link or dismiss it, a
  suggestion is drawn on What blocks what's blocker timeline as a dotted arrow in the accent colour, with
  its own entry in the key ("Suggested by your AI agent, not on the tracker"), and the table
  under it says the same. An item only a suggestion reaches gets a row, so the preview has
  both ends. Its bars' blocked time, the critical chain, the Summary and the readiness gate
  count only the tracker's links, so a suggestion changes none of them.
- **Linking cleans up the tracker itself.** **Link in Jira** or **Link in Azure DevOps**
  writes the real link through toil's own `jira issue link` or `ado work-item link`, which
  writes only if the connection allows writes; the next sync reads it, and from then on every
  view counts it like any other link. On GitHub, toil reads a dependency only as "Blocked by
  #n" in an issue's body and has no command to write one yet, so the card says so and offers
  only **Dismiss**. **Dismiss** remembers the pair, either way round, so it isn't suggested
  again; the dismissals are listed under the result, each with **Take back**.
- **A failed answer changes nothing.** An answer Toil UI can't read is refused and the
  last result stays; "Found none" is said only of a run that answered, over the open items
  it read (the first 60, said when there are more).
- **In the preview and `toil-ui --sample`** a script stands in for the agent, and a
  tracker link is refused.

### The board

The sprint board (`#/project/<name>/board`) is a page a step in, not a tab: **Open the board** on the Summary
and on the Backlog opens it, as do the command palette and its address, since the tracker shows its board already.
It flags each card that needs attention, with a flag beside its status: anything that needs action now or a look
(Insights, below), but not what is only worth knowing. The card itself is tinted only where something needs action
now (blocked, a failing build, aging past the project's own pace), so the tint still means something on a busy
board; a card that only needs a look keeps the flag, untinted. **Needs attention only (N)** narrows the board to those
cards and says how many there are. Drag a card to another column,
or press M on it for its menu, to move it (a card that can't be moved can't be dragged, and shows the reason: an area with no status command). What a drop does is under **Board moves**, below. Under the board are its
stories with their pull requests, builds and deployments, then the builds and
deployments themselves.

### Board moves

A drop is your own act, so by default it makes the move. **Settings, General, Apply board moves when I drop a card** (on until you
turn it off, kept in this browser) decides: with it on, the card is in its new column at once, marked *Moving…*, and the server asks toil
to change the status. The page sends the Toil project, the item's id and the column, and nothing else (`POST api/board/move`, `ui/server/board.ts`):
the server checks the Toil project, the connection and the item through toil's reads, then runs one command as you,
`caller: "toil-ui"`, through `execute()`, so toil's audit log records it: `jira issue transition --to <intent>` for Jira and
`ado work-item transition --to <intent>` for Azure DevOps, with the column's intent (To do is `reopen`, In progress `start`, Done `done`).
toil resolves the intent against that item's own workflow, and refuses, listing the moves the item offers, unless exactly one fits.

A GitHub card moves one of two ways, depending on whether the Toil project names a GitHub project (a board). **On a board**, the card's column is its
Status option, which toil reads as To do, In progress or Done by its own table of the usual names (Todo, Backlog, In Progress, Done and a few more).
The server finds the card on the board (`github project items`), reads the project's Status options (`github project fields`), keeps the ones that
read as the column you dropped on, and, when exactly one does, runs `github project status --item <id> --to <option>`; with none or several it
proposes the move and names the options, because nothing here picks one for you. A pull request on the board moves the same way. A closed issue
stays in Done whatever its Status says, and GitHub's own project workflow closes an issue moved to Done, so dropping a closed issue on To do or In progress
does both steps: `github issue reopen`, then `github project status` (the Status option is chosen first, so nothing is reopened when it can't be),
and says "Reopened and moved". If the reopen works and the Status change doesn't, the message says exactly that. A move to Done says GitHub may close the
issue. Undo after a move to Done is just the reverse move. A closed pull request is not reopened by a drop: it stays blocked, with its reason.
**With no board**, a GitHub issue is open or closed: Done runs `github issue close`, and Done back to To do runs `github issue reopen`. The owner,
repository and number come from the card's own id, never from the page.

**Someone else's change wins** (#667). The page also sends the card's updated time, the copy it moved (`basedOn`), and the server passes
it to toil as `--if-unchanged-since` on the transition, close, reopen or project Status, so toil refuses the move, sending nothing, if the
item changed in the tracker after that copy was read. A refused move comes back with what the item is now; the card goes back, and the
notice offers **Move to … anyway**, based on that read. A card with no updated time is never moved unchecked on a drop: the server sends
nothing and comes back the same way, with what the item holds now, and only **Move to … anyway** moves it, on the time that read gave, or
unchecked (`unchecked: true`) when the tracker gave none. After a move the server reads the item back for its new time, so an Undo isn't
refused for the move it undoes. A toil from before the flag gets no precondition and moves as it always did.

**When a GitHub card can't move, the screen says which of these it is, and what to do** (it was once one vague line, which left people guessing):

1. **The Toil project names no project board.** "GitHub issues are only open or closed, so In progress needs a project board. This Toil project
   doesn't name one." The page knows this from what it loaded (`githubBoards`), so while a card is dragged the In progress column says
   *Needs a project board to go here* (and the announcement says it), and a drop there is not sent anywhere. The next step is a link to the Toil
   project's Sources, and, a step further in under **Show the command**, `toil projects link <name> github --add projects=<number>` with the number
   left for you (the board is created on GitHub first). A pull request with no board says the same about itself.
2. **It names a board, but this issue isn't on it.** A proposal: "<key> isn't on the project board <title> (project N). Add it there, then move it."
   with a link to the board on GitHub when toil could read its address (`github project list`), and, when the connection allows changes and exactly
   one Status option reads as the column, **Add to the board and move**. That press is one call (`addToBoard`, the only thing a page may add to a
   move, so a plain drop never adds anything): the server adds the issue (`github project add`), then sets the Status through the item id the add
   returned (`github project status --item`), each its own gated write, after every refusal has been made. If the add works and the move doesn't, the
   message says exactly that: it is on the board now. Under **Show the command**, the two commands in that order, by number. The button isn't offered
   when the board belongs to another owner than the issue's, several boards are named, or no single option fits; the card says why.
3. **The board couldn't be read** (the token lacks the Projects permission, or the read failed). The notice says so in toil's own words, with its fix
   and a link to the connection: never "isn't on the board", because a board nobody read says nothing about what is on it.
4. **On the board, but no single Status option maps to the column.** A proposal naming the options.
5. **A closed pull request dragged out of Done**, and a pull request with no board: a notice with what is wrong and the next step.

A move **no command could make** (cases 1 and 3, and these) is not a proposal: the card goes back to its column, no ghost is left in the target
column, and one notice (not a "proposed move" with nothing to apply) says what's wrong and what to do, until you dismiss it.
The connection's `writes` setting still decides, as it would typed by hand; a Toil project's connection you haven't adopted is refused by toil
(`WRITE_DISABLED`) and the page says so in toil's words.

On success a line says **Moved PAY-102 to In progress** (with the transition toil chose), with **Undo**, which makes the reverse move the same way, and the card shows the status toil reported until the next sync reads it back.
If toil refuses or fails, the card goes back to its column and the message, toil's own with its fix, stays above the board until you dismiss it. A write
that timed out may still have been applied, and the message says to check the tracker.

When the move can't be made for you, nothing changes in the tracker and the drop becomes a **proposed move** under the board (the card stays where
its tracker says, with a dashed ghost in the target column that says only "Not applied yet." beside **Undo** and **How to apply**; in the sample it says "Sample data: this move isn't saved." with **Undo** alone, since nobody can apply a move there). The card says what would change, **one line on why it wasn't applied**, an **Apply**
button (**Add to the board and move**, for a card off its board) when a press can make it (the setting is off but the connection allows changes), and **Dismiss**; the command to run yourself, in PowerShell or
bash/zsh with **Copy command**, is a step further in under **Show the command**. Why it can be a proposal: the setting is off; the sample, which can
show a move and write none; a connection with `writes` off (the card says so and where to turn them on); a status that more than one transition
leads to, or none (toil's refusal, with the moves the workflow offers, is on the card: nothing is guessed); a card Toil UI can't move; a GitHub
project whose Status options give the column none or more than one (the card names them); a card that isn't on its board (with the two commands
that put it there and move it); a draft on a board, which has no issue to name; and a view with no server to ask. Nothing that has no command
at all is proposed: those are the notices above.
A drop in the column the card is already in, or onto another lane when the board is grouped, does nothing.

The board and the Backlog's **Ready check** share the charts' filter bar (without its period), so "Fix version: 2.4, Category: Keep
the lights on" narrows the cards, each column's count, the lanes and the tables under the board; the Not sorted yet share on Work mix
opens the board filtered to the items nobody has categorised (`?category=none`). The filters live in the address and carry from one
board view to the other. **Group by** turns the board into swimlanes (`?group=parent:Epic`): one lane per value of the chosen
dimension over the same status columns, the epic first in the menu, then fix version, team, category, component, assignee and
sprint. The four biggest lanes show, the rest fold into **Other** until **Show all lanes** opens them, and the lane with no
value (No epic) comes last; people and squads are never folded and run in name order. Each lane has its count, the mix of its
categories as one bar, and a button that folds it; each keeps the column limits ("Show N more"). A card that holds several
values (two components) is in each lane. A lane is for looking, not for moving: dragging a card to another lane changes
nothing, and says so. A dimension the read never fetched is listed in the menu as "not read yet".

A card keeps chips for its status and its flags only. Its category, source and estimate are one line of plain grey words in
its foot ("Keep the lights on · Jira · 3 points"; an item not sorted yet shows no category, to keep cards quiet); hovering the
category gives the short form ("KTLO"), the definition and how it was decided. The item's header and the item drawer show the
category as a chip, display-only for now. The agent's row (#697) stays on the card while an agent has something to tell.

### Splitting the numbers

Three of the Summary's numbers can be split. In the full briefing's numbers, **Finished**, **Time to finish** and **Work getting
old** open a chart, and **Split by** cuts it by category, component, team, fix version or the epic: Finished as stacked columns
by week, Time to finish as a median with its 85th percentile for each value, Work getting old as the median and the 85th percentile
side by side. Unsplit, each chart is what it always was. Each segment opens the items behind it, and **Open the full chart** carries the
same split to Explore. A split by team is in name order, never sorted by speed.
### The architecture diagram

`#/project/<name>/summary/diagram`, and `/<view>` for one of its views, draws the Toil project's architecture as a C4 diagram. It is a page one step in from the Summary, not a tab: the breadcrumb at its top (Summary › Architecture) leads back, and the top row's **More**, **See its architecture**, and the command palette's **Architecture diagram of <Toil project>** lead in. It reads the diagram live from toil (`toil projects diagram show`, the file `~/.toil/diagrams/<name>.json`; the cache never holds one) and draws it with toil's own layout as SVG, with no drawing library. The views are one switch, each with its own address.

How sure the diagram is stays on the screen: an inferred box has a dashed outline and an inferred arrow is dotted, a legend counts what is observed and inferred (and not said, when anything is), with its explanation in an (i), and a line under the picture says when it was saved and its revision; where it is kept (the file, with Copy) and what was left out on purpose are one step in. The picture does not repeat the page's heading, fits the width it has (up to one and a half times its size, centred, and scrolling inside its own region on a narrow screen), and when toil's own layout check finds an arrow behind a box, a label over one, or a label on another arrow, a line says so. What a box or an arrow was read from (or why it is believed) is one press in: boxes and arrows take the keyboard (Enter or Space), and the detail opens beside the picture, or below it on a narrow screen, as plain text, since a diagram holds no address. **List** says the same in text for a screen reader. A view past 100 boxes or 250 arrows (toil's own drawing limits) is not drawn, and the page says so. With no diagram the page offers **Draw its architecture**; a toil too old to have the command is told to update.

The **Diagram** job (`#/project/<name>/job/diagram`) ends in a **Save diagram** press, never in Mermaid pasted into the answer. The agent builds the model from what its tools return, marking each element and relationship observed (with its source) or inferred (with its reason), and checks it with `projects diagram check` until it passes. Toil UI keeps the model from the last check that passed, exactly as toil checked it, and the answer ends in a card with its counts and **Save diagram** (**Replace the saved diagram** when one is kept), which runs `toil projects diagram save` on the settings pages' path: a local write to your own folder, with no `--allow-write`, pressed by you. When a check passed, the answer ends by pointing at **Save diagram**; it never says drawing is left for a terminal, since Toil UI draws the saved model itself. An answer whose run never passed a check says so and has nothing to save. With `--sample` nothing is saved: the card says so and links the sample's own diagram.

## Insights

The board's cards and its **Needs attention** flag and the flow charts mark
each open work item with its insights, weightiest first, each naming the data it
rests on (`ui/src/model/insights.ts`). One the data can't support isn't raised at
all, rather than raised on a guess. A card shows one chip per kind of insight,
with a count when there are several ("Blocking 2"); its tooltip lists each one,
and the item view lists them all.

| Insight | Means | Weight |
|---|---|---|
| Blocked | Another item that isn't done blocks it (its links) | needs action now |
| Build failing | Its pull request's latest build failed | needs action now |
| Aging | In progress longer than 85% of the Toil project's finished items took; needs at least three cycle times to compare with | needs action now |
| Deployed, still open | An environment runs it, but it isn't done | needs a look |
| Carried over | It was in the previous sprint too | needs a look |
| PR with no build | A pull request for it is open with no build | needs a look |
| Stale | No update for more than 5 days | needs a look |
| Blocking | It blocks another item | needs a look |
| Merged, not deployed | Its pull requests are merged, but no environment runs them yet; only for a Toil project that names environments | worth knowing |
| No estimate | It has no estimate | worth knowing |
| Added mid-sprint | It joined the sprint after it started | worth knowing |

## Buttons and links

A control looks like one (principle 11, #657). Anything that acts or moves within the app is a button; a link only leaves it
(the item in its tracker, the docs' Read more) or is an item's title inside running prose. A step to another page of the app
is `NavButton` (`src/components/nav-button.tsx`): an anchor underneath, so the page keeps its address and opens in a new tab,
drawn as a button. Three kinds, in `src/views.css` after `.btn`:

- **Primary** (`.btn--accent`, the accent fill each theme dresses): the one action a screen leads with, such as Ask, Fix with AI agent or Apply.
- **Secondary** (`.btn--secondary`): the raised fill with a 1px line border, for a step in such as **Show all 32**, **Full briefing**, or **Open in Jira**, a link that leaves the app drawn as a button with the external mark.
- **Quiet** (`.btn--quiet`): no frame or fill until hovered, in ink, for a row (`row`, full width with a chevron), a disclosure, **Back to Summary** or **Open the board**.

**Links are only direct links** (principle 11, 2026-11-19): a link goes straight to one thing, a work item in its tracker,
a pull request, a doc page, never to a step within the app, which is a button. A link that leaves the app opens in a new
tab and carries the external-link icon, so where it goes is plain before it is pressed. And colour fills a whole surface or
isn't there: a card, row or callout never carries a single-side stroke of colour (a left edge in the warning colour, say);
its state is a chip, a flag or a filled surface. A selection marker is not such a stroke: the bar under the chosen tab, or
under the page you are on in the header, says where you are, and stays.

Small things have one shape for each job, in every theme (`src/views.css`, #714). A **button** is a bordered rectangle: it acts. A **status** (an item's state, a verdict, a run's state) is a pill in a tint of its tone, with no border. A **tag** is a flat grey label with small corners, with no border, kept for the few places a label must stand apart from text (a rule's name); a source, a category or a tool is plain grey words instead, because colour and shape are kept for status (`ui/DESIGN.md`). A tag you can press keeps a border, so a border always means it can be pressed. Pills and tags are one size, 20px tall with 12px text; a theme changes only their corners and tint, never which is which. A new chip takes one of these classes rather than a look of its own.

A control that starts an AI agent run leads with the theme's **agent mark** (`AgentMark`, `src/components/agent-mark.tsx`; `ui/docs/themes.md`, Visuals, wording and voice), the same mark on every such control: Ask, Write it up, Fix with AI agent, Send to AI agent, Get a briefing, a job's Run, Renew, Start and the AI agents button. What it does and what it reads go in its (i), never in an expander or a paragraph beside it, and while no agent is set up the control stays on screen, disabled, with one line to Settings, AI agent.

Buttons are 44px tall; `.btn--sm` is 32px to the eye inside a card or a row and keeps a 44px hit area. A row that mixes buttons, a menu with its label and an (i) is `.control-row` (`src/views.css`): one vertical centre, one left edge, and every button and menu in it 32px to the eye; `.control-row__group` keeps a control and its (i) together when the row wraps. A row of text with a button in it (a ticket rule and its Fix with AI agent) aligns on the text's baseline. A Summary card is one
button as a whole. On an AI agent's card, out of date is an **Out of date** chip and **Run again**: what changed (a version, a
commit, the prompts) is in the chip's tooltip and on the assignment's Run details, never on the card.

A list of items is rows, never a wall of underlined links: `ItemRow` (`src/components/items.tsx`) makes the whole row a quiet
button to the item, key then title, and `ItemRows` shows the first three with **Show all N** for the rest. A line's source is a
**Source** badge (`SourceTip` in `src/components/bits.tsx`) whose tooltip names the record, never removed (principle 4). Toil's
own ids (`jira:SCRUM-15`) and token counts stay off cards.

A new page opens at its top with focus on its heading, which draws no ring: the ring is for a keyboard's own focus
(`focusQuietly` in `src/App.tsx`).

## Tables and rows

The pattern every table follows (`DataTable` in `src/components/layout.tsx`; the Waiting now table is the model):

- **Actions get their own column,** the narrow last one (`actions: true` on the column): a quiet icon button that opens a menu, named for its row (`aria-label="Actions for …"`). Never a bordered text button under each row's title.
- **One idea a cell.** A name and one badge, a state and one figure. Figures are compact (`32.6 d`, `326 · 8 files`); the sentence behind one is a `<details className="cell-more">` one press in. Nothing is dropped, only layered (principle 11); errors, source and verification stay on screen.
- **Numbers as small visuals where they have a shape:** a diff-style bar of five squares for additions and deletions, never colour alone (a stripe pattern and the numbers beside it), as one `role="img"` whose `aria-label` carries every figure. An unknown figure is a dash, not zero (principle 12).
- **Gutters:** every cell has room on its right (`1.5rem` in the queue), the actions column none, and stacked rows (under about 28rem) drop to label and value pairs. Check at 375, 768 and 1440px in Crate, Harvest and Starship.

## Text cut to fit

A text cut with an ellipsis to keep a row on one line is a declared truncation, and it is always `Truncate` (`src/components/layout.tsx`; `Path` and `Url` use it too), never a hand-written `data-truncate`. Its whole text is in its tooltip for a mouse, and, since a touch screen never shows a tooltip and a keyboard never raises one, it keeps the whole text reachable without hover, with no button added to the row (principle 11, #649):

- **On its own** (an account name, a description, a title in a table), once it is actually cut it takes keyboard focus, and focus opens it; a tap or a click opens it in place too, wrapped to its full length, and a second press, Escape or moving away closes it.
- **On a control** (a ticket chip that is a link, a stand-up row that is a button, a sort row's item link), a press is the control's, and its destination shows the whole text, one press in; that control's keyboard focus opens the text in place.
- **The tooltip says no more than a press reaches:** the text itself, or what the control's destination shows. Detail that only a tooltip holds belongs on the item's page or one step in.

The layout check (`scripts/layout-check.mjs`) fails a cut `data-truncate` with neither its own focus stop nor a control around or inside it.

## Forms and rows of controls

A label with its control is one row, and rows stacked in a card line up (the Settings, Theme card is the model, `.panel > .choice` in `src/views.css`):

- **One label column, one control width.** Stacked rows share a label column wide enough for the longest label and give their controls the same width, so the controls start at the same left edge and end at the same right one. Never let each row size itself to its own label.
- **A control that is a link is still a button.** A link that looks like one takes `btn`, which gives it the frame a `<button>` gets (`.btn:where(a)`); don't style a bare anchor and hope.
- **Narrow:** under about 30rem a row is the label above its control, full width.
- **Look at it, don't reason about it.** Screenshot every new or changed form at 375 and 1440px in Crate, Harvest and Starship; ragged edges, text with no frame and controls that don't line up don't show up in tests.

## Pull requests

Each Toil project has a **Code reviews** page (`#/project/<name>/prs`), a step in from the Summary's waiting-review card
and the command palette, built from OWI 0.2 changes. Its first line counts the open ones by what each waits on
("4 open across 2 repositories (2 waiting on a review, 1 waiting on its checks, 1 draft)"), so the card's
waiting-on-review figure can be found here (#685).

- **Waiting now:** the open pull requests, longest wait first, each with what it
  waits on (review, changes, checks, merge, or a draft its author holds), since when
  in working days (`32.6 d`, the sentence behind it one press in), who wrote it (the name, and an Agent or Bot badge that opens the signal that said so), the work items it names, and its size, XS to XL by changed lines, with a legend under the table saying what each size is and what the five squares split.
- **Each panel's explanation** (what Waiting now sorts by, what a flag is, what the flow figures rest on, where suggestions come from)
  is an (i) beside its heading; what qualifies a figure, such as the weeks it covers and what n counts, stays on the page.
- **Flags:** no first review in 2 working days (only on one whose wait is on a review, so the flags never
  count more than "waiting on a review" does), checks failing for over a day, a merge
  conflict, no linked work item, a work item done while its pull request is open, and
  a merged pull request whose item isn't done, each with what it rests on.
- **Flow:** pickup (opened to first review), review (first review to approval) and
  merge (approval to merge) times, review rounds, sizes and merges per week, over six
  weeks, each split by people, agents and bots and each with its sample size and what
  couldn't be measured. A part with nothing in it is one line saying so and why, never a
  grid of empty cells: "No pull requests read yet" (with the dash) when nothing was read,
  "No pull requests opened or merged in the 6 weeks…" for a real zero, an author kind with
  none in the period named once ("None by agents and bots") instead of a column, and a step
  no pull request has reached yet named instead of a row. Merged per week is drawn at its
  own size, not stretched to the panel.
- **Actions:** each open pull request has one **Actions** menu, a quiet `…` icon button in its own narrow last column (named `Actions for <repo> #<n>`; stacked rows put it at the row's top corner), with **Review** (reads the pull request, its diff and checks, and drafts findings as comments you can post) and **Ship** (on a pull request a person wrote: drafts replies to its review; editing, the gate and pushing stay in your terminal). Each opens its own page, `#/project/<name>/job/review?target=<change id>` or `/job/ship?…`, which says what the job does and needs and has **Run**. The run goes through the Ask bar, so every write is a proposal card and the run is kept in the worklog. A job missing its code host's connection stays in the menu, dimmed, naming the connection to add. Ship stops after 3 finished rounds on one pull request; the next run is refused and says it needs a person (`needs-human`). The steps come from toil's workflow pages (`skills/toil/workflows/`).
- **Suggested reviewers:** for an open pull request with nobody asked, the CODEOWNERS
  of its paths and the earlier reviewers of the same files and folders, each as a
  proposal with the `toil … --allow-write` line to ask them. The ones with no one to
  suggest share one line naming them all and why.

The Toil project's work item keys are matched in each pull request's title, branch and
description (a Jira project's `PAY-101`, Azure Boards' `AB#2302`, a GitHub
repository's `owner/repo#41`). A code host's section may set author kinds by hand,
`"authorKinds": { "release-bot": "BOT" }`, which win over every other signal.

## People

Each Toil project has a **People** page (`#/project/<name>/people`), the first of the Team tab's pages, built
from the same OWI work items and changes as the dashboard and the pull requests view,
and from the Toil project's `people` section, which says who each person is in every
system (`toil projects person`, or **Settings, Toil projects**):

- **A card per person**, agents included, in name order, folded to one summary line: the name, **In progress N**
  (of the limit, when one is set) and **In review N** (their open code reviews), each a `–` read aloud as "not read
  yet" where nothing read it. The line opens to the rest: their work in progress by
  status with how long each item has sat in it, their open pull requests and what
  each waits on, the reviews waiting on them (oldest first), their blocked items and
  what blocks each, and what they did in the last 14 days (three lines, then a **+N**
  that opens the rest). A section shows only when it has something: the empty ones
  are one muted line at the foot of the card naming them after a dash (`– Blocked · Reviews waiting`),
  read aloud as "none", or "not read yet" for a part no sync read (a failed read, or no pull
  requests read at all), shown apart from the others. The accounts behind a name are in the (i)
  beside it. **On the board** opens their items on the board, filtered to them.
  The page's first line is the counts and the read time; what work in progress counts is in the tab's (i).
- **A team strip:** work in progress against the Toil project's `wipLimit` and who is over
  it, the review queue, and the current sprint's unassigned items: the count, with the items behind **Show the N items**
  (the first three as rows, the rest behind **Show all N**), so the three tiles stand the same short height.
- **AI agents:** a person with `kind: "agent"`, matched by the same signals as a pull
  request's author kind (its account, a Co-Authored-By trailer, a branch prefix) where
  the signal names it. A person's own pull request written with an agent says so.
- **Accounts the Toil project doesn't map** get cards of their own, so no work goes
  missing. One that shares an email with a person, or with an account in another
  system, is suggested as a match with the `toil projects person` line that applies
  it; it is applied only when someone presses the button, and an email that fits more
  than one candidate suggests nothing and says why. Accounts that only wrote bots'
  pull requests are left out and counted.
- **Map** (#561) is on each such card: it opens a form in place to choose an existing
  person or add a new one (a person or an agent), with a field for the identity in each
  source the Toil project uses (GitHub, Jira, Azure DevOps, Bitbucket), the account's own
  prefilled and a likely person from toil's matcher (`src/core/people-match.ts`) as the
  starting choice. Save runs `toil projects person` through the same config path as
  Settings; nothing is applied until it is pressed. **Save to this repository** (beside
  the people, in the Map form once it has saved, and in Settings) runs `toil projects
  people save`, which writes the people into the repository's `.toil/projects/<name>.json`
  for any host (GitHub, Azure DevOps, Bitbucket); the (i) beside the button says which file changes, and
  nothing is staged or committed.

It shows what is on each plate and never scores anyone: no ranking, no productivity
figure, no person-to-person comparison and no line or commit counts. Flow metrics
stay team-level, in the pull requests view.

### The mix of open work

Each card carries one bar: the mix of that person's open work, by category to start. It is one bar with no score, no percentage
beside the person and no ordering of people by it; cards stay in name order. One menu above the cards, "Show each person's work
by", changes the dimension for all of them (category, fix version, the epic or component); it is in the address
(`?mix=release`). Hovering a segment names the value and its count, and pressing it opens those items. A person with no open
work has no bar, and a dimension the read never fetched is a dash. When people have a team in the Toil project's `people`, the
cards sit under their team's heading, teams and people both in name order, with the team's headcount and work in progress.

## Charts

There is no Charts tab. The Summary carries **Where the work goes**, behind its **Stand-up and charts**: three items, **Work mix**, **Where we're working** and **Flow**, each its dashboard's own headline sentence and one small chart, the title a link to the full page (`/summary/mix`, `/summary/where`, `/summary/flow`). The Summary has no controls: splitting and filtering happen on the full page. An item whose data was not read is a dash with its reason, never 0. Six dashboards exist: those three, then **Releases** (`/summary/releases`), **Sprints** (`/summary/sprints`) and **Explore** (`/summary/explore`), which the Summary does not offer and which are reached by their own addresses, by typing their name in the command palette, and from the split dialogs' **Open the full chart**. Views your team saved open from the palette by name too. Every dashboard is a module in `ui/src/views/charts/`
that exports an `id`, a `title`, a `headline` and a `View`, and is added to one list, so a new one changes no other file.

Every figure comes from toil's pure pivot model (`src/core/insights/`), the same one `toil projects pivot` and the agent
use, so a number on a chart is the number an agent reads. Every chart says where its items came from and how far back, and
lists what it left out, saying why on the same source line when items were left out; "Show the figures" shows it as a table.

- **The filter bar** holds the period (this sprint, the last 30 or 90 days, this quarter, or two dates you pick) and any
  filters, as chips. Add filter offers every dimension the data holds and then its values; a dimension nobody read is listed
  as "not read yet". It lives in the address (`?release=2.4&category=ktlo&from=2026-09-14`), so Back undoes a chip and a copied link
  shows the same chart. Opening or closing an item's drawer keeps it.
- **Every number is a door.** Clicking a segment, a figure on a release or a sentence about what changed opens a drawer that
  lists the items behind it as a table you can sort, each row opening the item. The address says how to find the list
  (`?items=`), not which items, so it stays short. Shift-click adds the segment as a filter.
- **The team is measured, never the person.** A split by assignee or team is in name order and never sorted by size.
- **Every chart has a menu** (the ☰ beside its title): **Ask about this chart** opens Ask with the chart's figures attached, **Copy for AI** puts the same figures on the clipboard as Markdown for any assistant, and **Export the figures** downloads them as a CSV file. The download is made by the browser, so it works in the preview too and writes nothing through Toil UI's server. Under each chart sit one or two suggested questions that open Ask with the question filled in. Dates in a chart's notes read as "16 Jul", never as ISO days.

### Work mix

Of the work that was finished in the period, how much was each category, as a trend by month. Split it by any dimension (it
becomes the category shares for each value), and count items, estimates or days in progress. Beside the chart it says how the
categories were decided (rules, from the code, labels on the items, your AI agent, people), leaving out any source that decided nothing, and how much is not sorted yet, which links to the Board. A split with one group (every item in "No team", say) draws no bar: it says there is one group and nothing to compare.
A category reads as its plain name, "Keep the lights on"; its short form and definition are on hover. The Summary's **Work
mix** tile, in the numbers, shows the same mix for the last 90 days and opens this page. **Categories**, the first menu
above the chart and set apart from Split by and Measured in, views the same work by another built-in set of categories, each
named for its set ("Keep the lights on / Feature", "Balance: …", "Flow: Feature / Defect / Risk / Debt"), your team's
own marked "(your team's)", worked out on the fly from its rules and the labels already on the items. It is in the address
(`?lens=flow`) and saves nothing: a note says "Viewing as Feature / Defect / Risk / Debt. Your team's saved categories
haven't changed." with a **Back to saved** link, the Toil project's own choice stays under Settings, Classification, and a
person's answers, which belong to those categories, are left out of another set's figures.

### Releases

One section per release that is not out yet, and the latest one that is: how much is in it, how much is done, what was added
since it started, what is open past its date, and a burn-up toward its date with the scope line. "Added since it started" needs
the release's start date from the tracker; without one it is a dash that says so, never 0 (a GitHub milestone keeps none, and it says that). A release that is a GitHub milestone, or that is held in more than one tracker, says so beside its name and in the lead sentence: a GitHub milestone named after the sprint is that repository's milestone, not the whole sprint across trackers, so its figures can differ from the sprint's on purpose (#685). A plain Jira fix version adds nothing, since the source line already says Jira. The burn-up has "Done" and "Scope" in its legend and a thin rule at the due date.

### Sprints

Velocity first: "Done per sprint: 18 to 25 items over the last five sprints (median 20)", with points when estimates were read. The chart stacks each sprint's done work as committed (in the sprint when it started) and added (joined after it started), with what was carried over to a later sprint and what was not done. **Split by** switches the columns to category (work mix per sprint), planned or unplanned, or team. One line per sprint beneath says what happened to it ("9 of 66 items done"), each figure a door. A sprint is one sprint across trackers, by name, as on the Summary; while it runs, done is everything done so far, the same count the Stand-up gives, and once it has ended, only what was resolved by its end. Items marked done with no resolved date are named on the sprint's line ("1 is marked done with no resolved date, counted as done while the sprint runs"), a door to the list, so the count changing when the sprint ends is never a surprise (#685). Committed and added need each item's sprint history; without it they are dashes.

### Where we're working

A heatmap of days in progress for each epic (or component, fix version, team, label family) by week, each row's category mix beside it, and two figures that open their items: how many epics had work this week against last, and the share of items with no epic above them. Without status history there are no days to count, so it says that and offers the sync, never a table of zeros.

### Flow

How many finish a week and how long they took, then throughput by any split; folded beneath are a cumulative flow diagram, cycle time with its 85th percentile, and the age of work in progress (each bar opens its items). A cumulative flow diagram and cycle time need status history.

### Explore

Pick a measure, a split, an across and filters; the chart's form follows the data (columns over time, stacked bars, a heatmap for two wide dimensions, one bar per value with no across), with small multiples when a split has more than four values. The whole view is in the address, so a link shows the same chart. The Split and Across menus offer every dimension the data holds, including the parent levels it has, label families (a prefix three labels share) and the fields your Toil project names, greyed "not read yet" when unread. **Save this view** keeps the view in the Toil project (`projects view set`, the same local write the Settings pages make, with the name and title you type); a saved view opens from the command palette by its name. In the preview, which changes nothing, the button says so. Removing a saved view is a delete and stays on the command line.

## The Backlog's Sort section

The Backlog's **Sort** section (`#/project/<name>/command-center/sort`), reached from its section bar, the **Sort** button on the Summary's Work mix and the command palette; the old `/board/classify`, `/classify` and `/job/classify` addresses open it. Its keys work only on its own rows. It lists the items that need
a person: the **unsure** ones, and the ones where a rule or a signal and a label or field already on the item disagree. Each item is one line: its source, key and
title (cut short, whole on hover), the choices as one segmented control ("Keep the lights on", "Feature", "Unsure"), and a quiet (i) with
the reason it is here ("Its parent SHOP-12 is Feature"). The reason is never printed on every row; a short tag shows only where it says
something ("14 follow" on an epic whose tasks follow its answer, "Its label says Feature, but your rules say Keep the lights on"). **Pressing a choice is the answer**, with no
Confirm: **K**, **F** and **U** answer on a row (**1** to **9** for any other scheme), the arrow keys move between rows, and focus stays on
the next row. A suggestion (the AI agent's, or the rules' where they disagree with a label) is marked on its category with a small badge:
pressing the marked one accepts it (so does **Enter** on the row), pressing another overrules it. Pressing a category chip anywhere else (an item's page, its drawer, a row in an items drawer) opens the same choice in
a small form with an optional reason; a board card's ☰ menu has **Change its category…**.

- **A choice is saved in your own record on this computer** (`toil classify correct`), at once, and never touches the tracker. Choosing the
  category an item already has is saved too, as agreement. A line under the tabs says what changed ("SHOP-6 is Feature. Undo") and **Undo** records the item
  back where it stood ("Changed back") and puts an unanswered item back in the list: the record only ever adds.
- **From the code.** Where the Toil project's repositories have a clone on this computer (`toil projects add-repo <project> <folder>`),
  Toil UI reads their history with toil's `git log --files`, never their working files, and ties commits to items by the item's key in a
  commit's subject or a merged branch's name, and by the merge commit of a linked pull request. Toil's code signals then settle what they
  can: a change that touches only lockfiles, CI and config is Keep the lights on, agreeing conventional commit prefixes (`fix:`, `feat:`,
  `chore(deps):`) say which kind, and new source files point to feature work. Each says which commits it read, and How it was decided
  counts them as **From the code** (a dash when no repository was read). A repository with only an https remote, in a Toil project of
  your own (`~/.toil/projects/`), gets a **Clone** button beside its URL: only the press clones it, with your own git and its sign-in, into
  Toil UI's data folder, and its code is read from then on. Toil UI never holds or passes a token. Nothing of a Toil project you haven't
  adopted is read from the code, neither a folder it names nor a remote (the notes say how to adopt it). Without git, nothing is read from the code and everything
  else works.
- **Ask your AI agent** gives the agent toil's own question for the unsure items, with no tool to change anything. Where the code was read,
  each item comes with its commits and changed files, and the agent may read Toil UI's own clone of the repository (made from yours, or from the
  remote on your press, with your own git under its data folder, never your working copy) with read-only tools: list files, read one, search them for plain text, read the commits. It is
  asked to cite the commit or file it relied on, and a suggestion for an item with no code tied to it says it was decided from the ticket
  alone. Its answers come
  back as marks on the choices, each with an AI badge and its reason in the row's (i) (with **Not this** to dismiss it), and you accept them one at a time
  or all at once. Every answer is checked against
  the scheme before it is shown. Accepting one is your word, saved in your own record exactly as a choice is (with "Accepted the AI agent's
  suggestion" and the agent's reason as the reason, and the same **Undo**), so the item stays answered after you apply it, and **Accept all**
  saves one per suggestion.
- **Apply** gathers what is decided into one card per tracker ("Changes to Azure DevOps", never a connection's id) and shows every change first, as a table a line an item (item, title, category, and the label and field from and to, folded after ten with
  **Show all**), with the one command toil runs. One press runs the tracker's own `categorize` through toil's write rules, so the connection
  must have changes switched on; the card says when it doesn't. Each item's result is reported, and pressing again changes nothing. Then the verdicts
  are recorded. In the sample nothing can be written, and the card says so.

### How it's doing

Folded at the top of the view, its summary line saying what it is ("Agreement: 59% of 75 checked (answers people kept, of those already decided)"): how often people kept the answer a rule, label, signal or parent had given when they checked it, which source they
overrule most ("a label such as security or dependencies was overruled 3 of 8 times, all to Feature"), and how many corrections have come in since the categories were last improved. A
figure nobody has read yet is a dash, "not read yet", never 0%. Answering an item nothing had decided, your AI agent's accepted suggestions
included, had no earlier answer to agree with, so it is counted apart and never as a disagreement. With ten corrections or more, **Improve with your AI agent** asks your agent for a
sharper version of the categories from your corrections, tries it on corrections it was not shown, and lists what would change beside the score before
and after. A version that scores worse is shown as worse. **Use this version** saves it as a new revision, which is a person's decision and only a press.

### The Classification editor

On a Toil project's edit page, **Classification** shows which categories the Toil project sorts by ("Keep the lights on / Feature, 2 rules, signals on,
revision 3", kept as your own copy, shared in the repository, or built in) and opens into steps: pick other categories and the field each tracker keeps
the category in, and edit the categories themselves: names, definitions, labels, guidance, examples, rules and the built-in signals. Each rule says how many of
the items already read it would catch. Save stays off until toil's own check accepts the draft, with each problem named where it is; saving makes a new
revision, and a built-in scheme is saved as your own copy.

## The Backlog and its ready check

Before a work item goes to an agent, Toil UI checks whether it is ready for one. The
five checks use no model and no premium request: only the item's cached OWI record, the
Toil project's other items, and at most one live read, made when you press for it
(`ui/src/model/readiness.ts`). The Toil project's ticket rules come after them, and those
are your AI agent's reading, asked for on a press: **Refine with AI agent** on one item, or
**Find items to refine** on a whole backlog (Ticket rules, below). The verdict is
**ready**, **thin**, **blocked** or **rules unknown**, with one row per check:

| Check | Passes when | Otherwise |
|---|---|---|
| Acceptance criteria | The field the Toil project names has them, or the description has an "Acceptance criteria", "Definition of done" or "Done when" heading with text under it, or a checklist | thin |
| Description | At least `minWords` words (25 by default) of real text, not counting the Toil project's template lines, placeholder lines (TBD, N/A, lorem ipsum) or unfilled `<slots>` | thin |
| Done state | It isn't done, and a way to Done is known: a GitHub issue closes from any state; otherwise an item of the same type in the Toil project reached Done, or the live read finds a Done state (Azure DevOps) or a move into Done (Jira) | blocked when it's already done, or the workflow has no Done state; thin when it isn't known |
| Blockers | No open item blocks it | blocked by an open item; thin for a blocker the Toil project doesn't hold |
| Scope | It comes from one of the Toil project's sources, and the Toil project names a repository | blocked from outside the Toil project; thin with no repository |

The verdict is blocked when any row is, thin when any row is (a ticket rule judged missed
included), rules unknown when nothing fails or is thin but a ticket rule isn't judged yet or
isn't known, and ready only when every check passes and every ticket rule the Toil project
names was judged met, or judged not to apply with evidence (a quote from the item, or its
type or a label). Each area's section in the Toil project sets it up:

```json
"jira": {
  "project": "PAY",
  "fields": { "acceptanceCriteria": "customfield_10500" },
  "readiness": { "minWords": 20, "templates": ["## What\n## Why\n## Acceptance criteria"] }
}
```

`fields.acceptanceCriteria` is also the area's `--field` alias. An Azure DevOps section
that names none uses `Microsoft.VSTS.Common.AcceptanceCriteria`.

- **On each item's page**, a **Ready for an agent?** panel shows the verdict and its
  rows, each with where its answer came from as a **Source** badge whose tooltip names it ("Source: last sync" for a row read from what Toil UI last synced). What blocks the item is said once, under its title; the Blockers row points up to it and Links leaves it out. **Open in Jira** (or the item's tracker) is a secondary button with the external mark, since it leaves the app. The labels leave out the sandboxes' seed marks, a Jira custom field's id reads "a custom field" (the id in its tooltip), an item with no category says **Not sorted yet** in a chip the size of the status beside it, and an AI agent's card there names neither the item nor the tokens it used (they are on the assignment's Run details). "Needs more detail"
  reads "Something is missing. A person can still decide to start it on its own, but it won't be started automatically." **Check the workflow live** makes the one
  live read, read-only: `jira issue transitions` for a Jira issue, `ado work-item
  states` for an Azure DevOps type. A GitHub issue needs none. That the five checks are
  worked out by code from the cached record with no model call, that the ticket rules are
  your AI agent's reading, and what the button reads, are in the panel's (i), with Read more;
  once read, the line beside the button says when and with which command.
- **Possible duplicates**, under it, is one line until opened, "4 possible duplicates · Show"
  (or the sentence that says there are none), and opened lists one line per item: its source, key and title and
  how alike it is ("Azure DevOps 153 Charge a stored token · 100% alike"). **Why?** opens the
  shared words, how alike the titles are, the shared labels, parent and link, in plain words;
  the sandboxes' seed marks (`toil-seed`, `seed:…`) are never given as a reason.
- **The Backlog** (`#/project/<name>/command-center`) has four sections in one segmented
  control, each with its count and its own address: **Ready check** (the default), **Sort** (`/sort`, the items
  that need a category; a dash until the categories are read), **Rules** (`/rules`, the Ticket rules card, below;
  the open items your AI agent judged to miss a rule, a dash until judged) and **Hidden blockers**
  (`/hidden-blockers`, Find hidden blockers and its suggestions, with a button to the timeline on What blocks what;
  the suggestions waiting, a dash until read). An unknown section address opens the Ready check.
- **The Ready check** lists every work item with its verdict and, for each one that isn't ready, the rows that say why.
  It filters by verdict, status, type, assignee and source, and makes no live read.
  It is strict: only ready items no AI agent has work on yet are slated, in the Toil project's order, under a plan id
  that changes when anything in the plan does (on hover over the "16 ready to start" line, not in it). The slate is one line,
  "16 ready to start" (or "Nothing ready to start", with why in its (i) when items judged ready have started already) and
  **Plan 16 with AI agent**, with the items one press in. Until the AI agents' work is read, the figure is a dash, "– ready to
  start", and there is no Plan button: nobody knows yet which ready items an agent already has (principle 12). Ready items an
  agent already took further are on a line of their own under it, by where they stand ("Further along: 2 planned · 1 change
  to commit · 1 pushed"), each part a button opening the next such item's run in the AI agents drawer; **Open the board** is a quiet button on the heading row. The
  board opened from here lights the Backlog tab and says **Back to Backlog**. The items table comes
  next (UI-11), with the verdicts counted on one line above it, each a filter whose hover says what it counts ("Blocked by
  another item, or outside this Toil project."). Each row says its readiness once (CV-3): the verdict as a word with a
  small dot, and **Why not ready** naming the first check missed and how many more ("Acceptance criteria, +2"), opening to
  one short line a check ("Done state: No Initiative here has reached Done yet."), the whole sentence on hover.
- **Plan N with AI agent** (with the agent mark, since it starts AI agents; its hover names the agent it asks, and
  what it does is in its (i)) asks for a plan of each slated item (Assigning work to an agent, below). It is disabled
  where there are no assignments to make: nothing is ready, or this Toil UI can't assign (the site preview). What came
  of the press is one line under the stage that was pressed (Plan's under Ready, Refine's under Needs more detail), never
  over the list: what started, the fix beside it where one fits every item (**Sync now** when the Toil project hasn't
  synced, **Choose an AI agent** when none is picked), **Open it** for each item left alone because an AI agent already has
  work on it (said in words: "Planned", "Verified · change to commit"), and each item that didn't start with why, by key and
  title, one press in. Each plan waits under AI agents.
- **Each row says where an AI agent has it**, under its verdict, as a small button that opens that run: "A plan waits for
  you", "Planned", "Implemented · to verify", "Verified · change to commit", "Pushed". A row with such a mark has no
  checkbox for Refine.
- **The agent** gets `readiness_list` and `readiness_get` and a starter, "Which items
  are ready for an agent?" (The agent, below).

### From checked to ready

The Ready check opens on a funnel of the items not started yet that the filter bar keeps,
four steps on one line each, each with at most one action:

- **Checked**: how many were checked against the ticket rules ("9 of 12 checked against
  the ticket rules; 3 not checked yet"), with **Find items to refine** for the ones nobody
  checked. It asks your AI agent to check them all in one pass, with no tools and nothing
  changed, and each comes back **Ready** or **Needs more detail**, with the rule it misses
  in its row's **Why not ready**. One compact figure then says what it found ("Checked 3:
  2 need more detail, 1 ready"), the sentence in its tooltip, and stays once nothing is
  left to check. Until the rules are read the count is a dash, never a zero, and a failed
  read says why. With no ticket rules, it says the five built-in checks read every item,
  and offers **Choose ticket rules** as a button.
- **Needs more detail**: how many need more detail, the figure the list's own tally
  gives, and of those how many wait on you or are labelled already ("19 need more detail,
  1 has a rewrite to apply, 3 already labelled"). **Open the rewrite** (or **Answer the
  questions**) opens the waiting Refine in the AI agents drawer, the way the AI agents
  panel does. **Label to refine** labels every one that isn't waiting or labelled already,
  after the screen below, and **Refine with AI agent** refines the ones you picked; until
  you pick any, **Pick from the list** filters the list to them and brings it into view.
  A row whose Refine waits says so under its verdict ("Rewrite to apply", "Waiting on
  your answers", "Being refined"), as a small button that opens it, and has no checkbox. Each
  other row that needs more detail has a checkbox (the header's picks them all); with any
  picked, one bar under the list offers **Label to refine** and **Refine with AI
  agent** for them too, never a button on every row.
- **Handed off**: how many carry the refinement label. Where some of them read Ready
  now, **Remove the label** takes it off them all on one press. The step's menu changes
  the label.
- **Ready**: "16 ready to start" and **Plan 16 with AI agent**, as above.

**Label to refine** opens a screen that says exactly what will be written: each
item, its title and "+ to-refine" (or "Labelled already, left alone", or why
it can't be done here), with the commands one press in. Nothing is written until **Label
3 items**, which runs the tracker's own command for each item through toil's write gate,
so the connection's `writes` decides: `jira issue label`, `github issue label`, or `ado
work-item tag`. Afterwards each item says what came of it, and a refusal says why in
toil's words with its fix. **Remove the label** shows the same screen and runs `jira
issue unlabel` or `ado work-item untag`; a GitHub label is taken off with `toil github
issue unlabel` at a terminal, since toil serves no delete to a program, and the screen
gives the line. An item carrying the label says "Labelled to refine" under its
verdict in the list, or "Still labelled to refine" once it reads Ready.

**Refine with AI agent** checks the picked items against the ticket rules first, all in
one pass, then starts a Refine for each that still needs more detail, on the AI agent the
Toil project starts on, as one press: the queue runs them as many at a time as Settings, AI
agent allows, and each interview waits for your answers under AI agents. One the check
finds Ready gets no interview, and the line under the funnel says how many were ready
already ("1 already met the ticket rules, so it is Ready with nothing to ask."). A check
that fails starts nothing and says why. An item whose Refine already waits is left as it
is, and the line under the funnel offers **Open it** for it. An item's own page keeps its
one **Refine with AI agent**, which checks first the same way.

The label is `to-refine` unless the Toil project names another, from the
Handed off step's menu or the label screen's **Change**. It is kept with the Toil
project's other step settings in the Toil project itself (`steps.refine.label`, through
`toil projects steps set`), saved on **Save**, so a coding agent labels with it too. The sample
(`toil-ui --sample`) shows every screen and writes no label. It does play **Apply** on a
Refine's rewrite: the change is kept in the sample until it closes, laid over the item
as the sample last read it, so the item, its Ready check and the Backlog read the rewrite,
and the card says it is sample data and nothing left this computer.

### Ticket rules

A team's rules for writing an item (acceptance criteria as Given/When/Then, a story
written as "As a … I want … so that …", a bug that says how to reproduce it) are plain
text a person writes and edits freely: toil keeps them as standards
(`skills/toil/standards.md`) and judges none. Whether an item meets a rule, and whether the
rule applies to it at all, is the person's own AI agent's reading, asked for on a press and
never on a page load. A Toil project names the rules its work is held to in
`standards.use`; on screen they are called ticket rules. They are the one definition of a
good item: Refine asks about the ones an item misses and rewrites it to meet them, and keeps
no formats of its own.

- **The recommended rules.** toil applies no rules on its own. Where a Toil project names
  none, Settings, Ticket rules and the Backlog's Rules section offer **Use the recommended
  rules** (User story, Acceptance criteria as a checklist, Bug repro) as one press, which runs
  the same `toil projects standards set` as **Use these rules**. Making a Toil project in Toil
  UI (New Toil project, or the setup wizard) shows the same three ticked, for the person to
  keep or untick before **Create**. A team that writes Given/When/Then ticks
  `gherkin` instead of the checklist, under Ticket rules.
- **Settings, Ticket rules** leads with **Rules a Toil project uses**: the Toil project, a
  checkbox a set (each shown by its plain title — "Given/When/Then acceptance criteria", not its slug), **No rule sets**, and **Use these rules** (`toil projects standards set
  --replace`, or `--clear` for none). Only a person chooses these: the command is a person's,
  never served over MCP. A failed read of the Toil projects says so in toil's words, never as
  none, and with no Toil project yet the card offers **Create a Toil project**. The library
  is one press in, under **Your rule sets**: **New set of rules** at its top, then each set
  with whose it is in a word (**Yours** or **Built in**, its revision in the word's tooltip).
  A person's own set opens in a plain form on **Edit**: its description, and each rule's name
  and instructions (one line above the rules says how to write them), with **Add a rule**
  starting one from a starter prompt (the built-in rules' text) or a blank one, and **Remove
  this rule**; a new rule's id follows its name until the set is saved. **Save** runs `toil
  standards save`, **Remove** on the card `toil standards remove`, both a person's commands
  toil runs only on that press. A built-in starter or a repository's set is read-only, with
  **Edit a copy**, which saves the person's own under the same name, as the (i) beside
  "Editing" says. `#/settings/rules/<Toil project>` opens the page on that Toil project, and
  `…/+add` (Refine's **Add a rule**) with a new set of rules for it open, one rule ready to
  write; once saved, the set is ticked for that Toil project, to keep with **Use these rules**.
- **The check** is what **Refine with AI agent** does first on one item, and what **Find items
  to refine** does for the items the Backlog lists; there is no button for it of its own (the
  maintainer's call, 2026-12-15). Both carry the theme's agent mark, and their tooltips say
  what they read: each rule's text and each item's title, type, labels, description,
  acceptance criteria and repro steps as last synced, in its own fence, with no tool. It
  checks at most 60 items a press and 8 to one agent call, within the assignments' time
  limit; items whose verdicts still hold are skipped. For every
  rule on every item the agent says **met**, **missed**, **unsure** or **doesn't apply**,
  with a one-line reason and a short quote from the item. The server looks for every quote,
  in full, in the item's own words (its title, labels, description and field values, never
  the labels Toil UI puts around them, whitespace, case and quote marks aside), as it checks
  `[[id]]` citations. A quote must be three words or fifteen characters to show anything; a
  "doesn't apply" may instead name the item's type or a label. A verdict whose quote isn't
  there, or a "met" with no quote or one too short, is kept as unsure, with a note saying so.
  A "doesn't apply" with no evidence is kept as the agent said it, and counts as not known.
  After a Find items to refine press, one compact figure says what it found ("Checked 3: 2
  need more detail, 1 ready"), the sentence in its tooltip; with no AI agent set up,
  **Choose an AI agent** opens Settings, AI agent.
- **Readings are kept** in the cache (`rule_verdicts`, one per item and rule), keyed on the
  hash of the item's text as the agent read it and the rule's text, so an item is judged
  again only when one of those changes (an edited acceptance field, a description read
  later, a reworded rule); a verdict that no longer holds reads as
  not judged yet. Each says which agent judged it and when.
- **On each item's page**, under the five rows, a **Ticket rules** heading starts a group of
  its own, with one block a standard, one row a rule the Toil project names (an item that
  needs more detail, or whose rules nobody has checked yet, has **Refine with AI agent**
  beside its verdict, which checks them first): **Met**, **Missed**, **Unsure** or **Doesn't apply**, with the agent's
  reason and "(Claude (sonnet)'s reading, 19 Nov 14:02 UTC)" on the row itself (principle
  4). Missed and unsure rows lead; met and doesn't-apply rows fold into one line ("3 rules
  don't apply"), opened on a press. Where Toil UI changed or discounted what the agent said, a
  short tag says so on the row ("Kept as unsure: quote not found", "Counts as unknown: no
  evidence"), with the full sentence, the quote and the set it came from ("From Given/When/Then acceptance criteria") one
  press in, under the row's disclosure. A rule not judged yet is a dash, **Not judged yet**,
  never a pass or a miss (principle 12). Missed makes the item thin; a ticket rule never
  makes it Blocked. Unsure, not judged, or doesn't apply with no evidence keeps it from Ready. Until the rules have been read, one row says they are not
  read yet.
- **Fix with AI agent**, at the end of a row the agent judged missed (under it on a phone),
  opens a dialog titled **Fix <key>** with the rule, what's missing and the AI agent (one line
  with **Change**, where the Toil project already has one), and **Ask for a rewrite** asks
  an AI agent for a Refine held to that rule: given the rule's name and instructions and the
  judging agent's reason and quote, it interviews you about what the item doesn't say, in
  one form, then proposes exactly one rewrite of the description or the acceptance criteria
  field, inventing nothing. On an item whose Ready check says **Needs more detail**, the
  panel offers one **Refine with AI agent** beside the verdict instead, and the rows offer
  no fix of their own: one Refine reads every check and rule the item misses.
  Where a standard has more than one miss on the item, its block offers one **Fix all 3 with
  AI agent** instead. Nothing changes in the tracker until you apply the proposal, behind the
  connection's `writes`. The assignment is refused unless a named rule is judged missed on
  the item's current text. Where no AI agent is set up, the dialog says so and links to
  setting one up.
- **The agent's drawer** for a fix says which rules it is meeting, and, while its proposal
  waits, leads with "Nothing has changed yet. Review the proposal below and apply it." The
  run's times and usage are under **Run details**. While the agent works, one line says what
  it is doing, from the run's own transcript ("Claude is reading Jira SCRUM-15 and its
  parent… 3 steps so far."); the transcript and the record of what the run started on
  are disclosures below it once the run has ended, out of sight while it runs, and an empty transcript isn't shown. On a plan or a fix the
  proposals come first, above the questions and what the agent said, under "Each change the
  agent proposes." (with the write gate in an (i)); only part-way through, with some
  proposals applied and some still waiting, does the lede add "Nothing changes in Jira until
  you press Apply." (the item's own tracker), and once every proposal is applied it reads
  "The applied change is in Jira." instead. **Mark reviewed** sits below the proposals there, so it doesn't compete
  with Apply, once nothing waits on Apply or Dismiss, and the questions end "Answer these in Jira, then ask for a new rewrite." A
  question is asked once: a proposal's note that only asks a question again is left off the
  card. Once every proposal is applied, the questions card gives way to one quiet line per
  question, "Still to confirm with the team: <question>", with nothing to ask for. A
  fix's card doesn't repeat the agent's paragraph. A write toil refuses because writes are off
  reads "Not applied. Writes to Jira are off on this computer, so nothing changed. Turn writes
  on for the jira connection, then press Apply again." (the tracker and the connection
  named), with toil's exact error under **Details**; any other refusal shows toil's words as
  they are. The table compares line by line: a line the proposal keeps reads plainly in both
  columns, a line it removes is struck through in **Now**, and a line it adds is in bold with
  a bar beside it in **Proposed**. Once applied, the columns read **Before** and **After**,
  with nothing struck through (a removed line is muted), the card's border turns solid, the
  agent's note for whoever applies it goes, and the outcome reads "Applied to Jira SCRUM-17
  at 22:39 UTC." with **Open in Jira** where the item has a link. When every proposal is
  applied the assignment is done and its chip says **Applied**, even with a question left,
  since that is answered in the tracker; its needs-you notice goes and the bell stops counting
  it. A fix's applied card offers **Sync and judge again**, with the agent mark: Toil UI has
  no read of one item, so it syncs the Toil project (incrementally), and once that reading is
  on screen asks the AI agent, once, to judge the rules on the item's new text, since the
  press asked for it. Then it says, beside the button (brought into view once, since the sync
  redraws the page), "✓ Claude judges Acceptance criteria as Given/When/Then now met. SCRUM-32
  is ready to start." when every rule is met, the second sentence only when the readiness
  verdict on that reading is Ready and otherwise what it is ("… is blocked, so it isn't ready
  to start: Blockers."); a rule that isn't met gets its own line, "still missed: <the agent's
  reason>", "unsure: …" or "not judged yet", with whose reading it is. While a change applied from Toil UI is newer than the data on
  screen, the header reads "Data read 22:38 UTC. 1 change applied since." with **Sync now**. Every proposal on an
  agent's drawer shows what it changes first, each field by its plain name ("Acceptance
  criteria" for the Toil project's acceptance criteria field) beside what it holds now
  ("empty" for a field that was read and holds nothing, a dash, "not read yet", for one the
  sync never read), then Apply; the command, its shell and any advice for running it by hand
  are under a closed **Show the command**.
- **The Backlog's Rules section** is the **Ticket rules** card, marked with an **AI agent's reading** badge beside
  its heading (what that means is in its (i)): **Find items to refine** for the open items listed,
  then one line a standard, the figure first, such as "**2** items miss Acceptance criteria as
  Given/When/Then, 1 unsure, 3 not judged yet", counting open items as the agent judged them;
  a standard with several rules is one line ("Steps to reproduce, expected result or actual
  result"). A line with a miss is a button that opens the Ready check filtered to those items
  (`?rule=gherkin/scenarios`, `?rule=bug-repro`), with that rule's line first in each item's
  "Why not ready", marked as the **AI agent's reading**, and **Clear** to take the filter off. In the list, **Verdict** is the
  code-worked readiness verdict; a check the code worked out leads "Why not ready" unless the list is filtered to a rule.
  A Toil project that names no rules gets the recommended rules instead: **Use the recommended
  rules**, one press, and **Choose others**, which opens Ticket rules on that Toil project. What toil said about reading the rules
  without failing (a repository file set aside for a built-in of the same name, a file it
  couldn't use, a key it ignored or found twice) is on the card in toil's own words.
- **Rules unknown** is a verdict of its own (principle 12): an item that passes every other
  check while one of its ticket rules isn't judged yet, was judged unsure, or was judged not
  to apply with no evidence, is neither Ready
  nor slated for an agent, and is counted apart. Since a ticket rule never blocks, the Blocked
  figure and the Backlog tab's badge are exact whether or not the rules are judged.
- **The server** reads the rules with `toil standards list --toil-project` (read-only) and
  answers `GET api/standards?toilProject=` with them and the verdicts that still hold;
  `POST api/standards/judge` with `{ toilProject, items }` runs the press, one at a time per
  Toil project. The agent's readiness tools get the same rows, each rule's naming the agent
  that judged it. When an agent judges or fixes an item, each rule reaches it fenced as data,
  beside the item, never among its instructions, since a rule may come from a file checked
  into a repository.

## Worklog

Each Toil project has a **What happened** page (`#/project/<name>/worklog`), the Team tab's third page:
one page a day, folded by code from what the cache holds, facts only. No model writes
a line of it. A calendar shows the days that have a page, with how many lines each
has; a day opens as `#/project/<name>/worklog/<yyyy-mm-dd>`. Days and times are UTC,
as everywhere else in Toil UI.

A page has:

- **Work items** that changed status (from, to, who and when), were added to or
  dropped from a sprint, got a new blocker or had one cleared, and each sprint that
  ended, with how many of its items and points were done (and how many had no points
  read; with none read, the points are left out).
- **Pull requests** opened, reviewed (approved, changes requested, commented), merged
  or declined.
- **Builds and deployments** that failed or recovered (deployments from OpenShift,
  whose state a sync can see change): a build is recovered when a
  passing run follows a failing one of the same pull request or pipeline.
- **Agent runs:** each question an agent adapter answers in the chat, when it
  started and ended, whether it finished, failed or was stopped, what it cited,
  and its proposals, each with whether toil's audit log (`toil audit list`) shows a person ran that write on
  the same item afterwards. Each run's transcript is kept beside the pages and shown
  under the run, labelled as the agent's.
- **Notes** a person added that day, on today's page.
- **Sources:** each source's syncs that day.

A section with nothing in it is not drawn: the empty ones are one muted line naming them after a dash, read
aloud as "none", or "not read yet" (with **Sync now**) for a section a sync decides on a day none has read.
The calendar's footnote and what Export does are in an (i) beside the month and the Export heading.

Every line links to its item, pull request, build or transcript, where the source has a
page for it. Two kinds of fact
come in differently. Status and sprint changes, pull requests, reviews and builds
carry their own times in the sources' history, so a page can be built for any past
day the cache covers. A new blocker, a cleared one, a sprint's end and a deployment
that failed or came back have no time in the trackers, so a sync sees them by comparing
what it read with the last sync, and the line says which sync first saw it and when the
one before ran. The facts a sync records for the first time are also what play a theme's
event moments (Themes, below).

**What a page can't vouch for is folded below the day's lines** (the day itself leads): a day before the earliest sync the
cache holds, a day no sync of a source ran on, a sync that failed, a source whose latest
sync failed, today so far, and a day older than the retention period.

**How it's kept.** Each sync records its facts in the cache, one row per fact by a key
that never changes, so the same fact synced twice is one row. After each sync every
page is folded again from the cache and written where its text changed, as Markdown
in the data folder:

```text
<data folder>/cache/worklog/<toilProject>/<yyyy-mm>/<yyyy-mm-dd>.md
<data folder>/cache/worklog/<toilProject>/runs/<run id>.md
```

The pages live under the cache's retention: a day whose rows are gone loses its page,
and a wipe deletes them all. **Rebuild this day** folds the day again and says whether
it came out the same as the page kept; the same cache always gives the same page.

**Export** writes the day's or the month's Markdown into a folder you name, through
toil's own file service: `toil util encode base64 --decode --out <file>`, run with that
folder as its workspace, which writes a new file only and never into toil's own
config. Publishing an exported page is a proposal: `toil confluence page create
--body-file <file> --markdown` in the Toil project's Confluence space, or `toil github issue
create --body-file <file>` in its repository, for you to run through toil's write gate.
Toil UI posts nothing. With sample data, notes and export are off, and the page says so once.

### Stand-up

**Stand-up since the last working day** leads the Summary too: a compact **Stand-up** card right under the
headline answer and what needs attention shows the same report for the default range ("Yesterday" or "Since
Friday"), a team line, the few rows that matter most (unanswered questions, then blocked, done, in progress, one row per person however many of those are theirs, so nobody is listed twice) and **Open the full stand-up**. With no sync behind it the card
shows `–` and "Not read yet" with **Sync now**, never "nothing happened". The Stand-up card's **Open the full stand-up**, Team's segmented control and the
command palette (**Open the stand-up**) open it as well. The page (`#/project/<name>/standup`) reshapes the worklog for a meeting: since the last
working day through today (Friday through Monday on a Monday), or any range of up to 31
days you pick (`#/project/<name>/standup/<from>/<to>`, or `/<day>` for one), and each day's page has a
**Stand-up for this day**. It is a fold of those days' pages by code, with no model, so the
same days always give the same report.

- **No title, one source line.** The page has no heading of its own; one line says where it came from ("From the worklog, as of the sync at 13 Oct 07:55 UTC") and which trackers' comments were read, and the (i) holds the rest. One row of controls: a menu of days (since the last working day, today, last 7 days, this sprint, or custom dates), which apply at once, and **Copy text**.
- **The team in one line:** the sprint ("Sprint 26: day 7 of 10, 7 of 25 items done": items, where the card and the Summary count points), then scope changes and builds that broke or recovered, each chip one line cut to its box (the full text on hover), folded after three.
- **Then each person, agents included,** as a small block: a small person (an agent has its own shape) and the name, then five rows in a fixed order, **Done** (items moved into a done status, pull requests merged or closed), **In progress**, **Blocked** (a new blocker, a failed build of their pull request, a pull request waiting on review for 2 working days or more), **Next** (current-sprint items assigned to them and not started) and **Comments**. Each row is a few chips (key and a short title; the full text on hover), folded after three with "+N". An empty row is a `–` (read aloud as "none", or "not read yet" where nothing was read). A person with nothing at all is one line. People sit in as many columns as fit on a wide screen, never more columns than there are people.
- **Comments are the reminder.** A person's comments in the days, and, first and marked with a "?" and "no reply, N d", every question they asked that nobody else has answered since, however old. Jira's comments come with the search (`comment` is one of the fields it asks for, so no extra requests), kept as OWI's optional `comments`; Toil UI does not read pull request or other trackers' comments yet, and the source line says so.
- **People** come from the Toil project's `people`, so one person's Jira, Azure DevOps and GitHub accounts land under one name. An account the Toil project doesn't map gets its own block, named with its area and id; the People view suggests where it belongs.
- **What the worklog can't vouch for** in the range is one folded "Coverage" line. Review waits, the sprint and Next aren't on any worklog page, so they are as of the latest sync.

**Copy text** is the whole stand-up as short plain text: a team line, then one line per person ("A. Chen — In progress: SHOP-119 Size guide (To Do → In Progress). Next: SHOP-131. Comments: SHOP-125 "Do we need a migration…" (1 day, no reply)"). **Export as Markdown**, a button at the bottom beside Write it up, shows a folder field and writes the full Markdown through toil's file service, as a page's export does, to `standup-<toilProject>-<from>-to-<to>.md`, and publishing it to Confluence or GitHub is a proposal for you to run.

**Write it up**, a button with the agent mark and an (i), is optional: it asks the agent for a short narrative of the same report,
in the theme's voice when that is on. The agent reads the report through its
`standup_report` tool and ends each sentence with the fact numbers it rests on; on screen
those numbers are taken out of the prose and sit behind one "N facts checked" control, whose
presses mark the lines it names in the report. The write-up is labelled as the agent's, and its
usage counts like any chat's.

## Toil's configuration

The Settings pages manage what `toil connections` and `toil projects` manage, by
running those commands through `@imagile-dev/toil/api`, never by editing a file:

- **Connections:** list, add, test, set the default, turn writes on or off,
  replace a secret (`toil connections login`) and remove. A secret goes from a
  password field to toil, which keeps it in the OS credential store; the page
  clears the field, and it is never logged, stored by Toil UI, or sent back.
  A note under the field says how many characters it holds and what trimming
  removes, never the value. The same paste checks as the CLI's run, in the
  CLI's words: a line break (or, for a token, a space) in the middle is
  refused, and quotes or a `Bearer ` / `token ` prefix ask Remove it or Keep
  it before anything is saved.
  On a Confluence Cloud connection, where a Jira Cloud connection on the same
  site holds a token, the add and Update login forms ask **Which API token?**:
  **A token of its own** or **Reuse <jira>'s token**, which hides the token box
  and stores nothing. The add form starts on reuse; the login form starts on
  the connection's own token when it has one. The page answers toil's
  `borrow:apiToken` question either way.
  A connection you add here starts with writes allowed (the maintainer's call,
  2026-12-14, #697): the form says so before Save, and what it saved is shown
  with **Make read only** beside it, which runs `toil connections writes <name>
  off` in one press and asks nothing (Set up this repo shows the same switch for
  a connection it adds). Every change still waits for your press. On a
  connection's card, **Make read only** and **Allow writes** do the same at any
  time. Turning writes back on asks you to type the connection's name, as the CLI
  does. A connection made by `TOIL_*` env vars alone is shown read-only, with
  where it came from.
- **Toil projects:** create one, add a repository, link an area, name a field, and
  show and check any of them. A Toil project's name and description are edited in place
  from its row on the Toil projects list and its dashboard, through `toil projects describe`. The list has **New Toil project** (`#/new-project`) and an edit page for each (`#/settings/projects/<name>/<section>`: Sources, Field names, People, Work in progress limit, How briefings are made). A link to a connection with writes on is yours to make
  here (#697): the server passes the person at the page to toil as the call's `person`, and the New Toil project wizard says
  beside each connection whether changes are allowed through it. toil still refuses that link over MCP, and through its API
  when no person answers for the call.
- **Board moves:** the one setting here that is Toil UI's own and not toil's, **Apply board moves when I drop a card**, kept in this
  browser and on by default (see **Board moves** under the board). It changes nothing by itself; it decides whether a drop on the Board asks toil to change a status.
- **Bounds and time limit:** toil has no command for these, so they are under
  Settings, General, **Advanced**, shown read-only.
- **Usage:** an admin screen under Settings, General, **Advanced**, in a section of its
  own (`#/settings/general/usage`; the old `#/settings/usage` and `#/settings/agent-usage`
  addresses land there, and the palette finds it as **Usage**). Its dashboards are read only
  once that section is opened. It shows how toil is used on this machine, from `toil audit stats`, which
  reads only toil's local audit log. It opens on a one-line summary of calls, failures and changes, without Toil UI's own background calls but with the changes a person made from Toil UI (its writes, read from the audit log's `caller: toil-ui` lines, #685); behind **More detail** are calls per day, the split between Toil UI, the
  CLI and MCP, the commands used most, the ones that fail most with their top
  error code and its usual fix (and, on request, their recent failures from
  `toil audit list`), and the commands nothing called. It needs a toil with
  `audit stats`, newer than 0.1.0-alpha.3; with an older one the page shows toil's
  error.

Every change is an explicit action, runs the command's own checks, and is in
toil's audit log as `caller: "toil-ui"`. The page can run no other command on this
path, and never a tracker write. Adding or changing connections needs a toil
newer than 0.1.0-alpha.2; with that one, use the CLI.

## Help and edit links

An **(i)** beside a term explains it in a sentence or two when you hover or focus
it, and pressing it opens the same words with a **Read more** link to the section
of these docs that says the rest. A **pencil** beside a configurable value (a
connection, a Toil project's sources, people, field names or work-in-progress limit,
the agent, the Codex rates) opens the settings page where it's set, at that value; it
only navigates. **Help** in the header is a menu with the docs for the view you're on,
**What's new** (below), **Notifications** (the bell's list), **Keyboard shortcuts** and
**Feedback**.

Where a screen uses an AI term (tokens and the context window under Usage,
model, harness and MCP under AI agent, sandbox and permission mode in the Send to
agent dialog's modes, session and system prompt in Renew all stale, hallucination in the
chat's **About these answers**), its (i) popover also gives each term's first
sentence from Context Overflow's glossary, with **Read more on Context Overflow**.
Help's menu then has **Learn**: four of Context Overflow's modules, by task.
**Links to learning content**, under
**Settings, General** and kept in this browser, is on by default; off, every link to
Context Overflow and every glossary line is gone, and Help keeps the view's docs and
What's new.

### Icons

Every icon is an inline SVG from one set, `ui/src/components/icons.tsx`: a few hand-drawn
strokes on a 24 unit grid in `currentColor`, the same 1.5px on screen at any size, and
`aria-hidden` (the button or the word beside it carries the name). No theme's font draws
one, so an icon looks the same in every theme and a theme can only recolour it. There is
one (i), `InfoTip` in `ui/src/components/help.tsx`, which `Help`, the chat's **About these
answers** and a connection form's field notes all use: hover or focus shows a tooltip,
a press opens the popover, Escape closes it. To add an icon, add its paths to `PATHS` in
`icons.tsx` and export a component for it; `ui/test/icons.test.tsx` holds it to the rules
and fails if a letter or a unicode character (`i`, `?`, `✕`, `✓`) is drawn as an icon
again. Never a font glyph, an icon font, an image file or a package.

Read more, Help, Learn and What's new's changelog links open in a new tab, and are the
only places the app links out to: nothing is fetched until you follow one.
[Help and edit links](https://imagile-dev.github.io/toil/docs/ui-help/) has the rule
views follow.

### Empty panels

Every empty panel offers the one action that fills it, under one short line, with any
explanation in its (i): **Link a pipeline** and **Add an environment** (pencils to
Toil project setup at the Toil project's sources) on the board's builds and deployments, **Add
a repository** for code reviews, **Add a person** on the People page, **Open the Summary to get a briefing**
for an empty list of earlier briefings, **Show every item** for a Backlog filter that hides
everything, and **Sync now** in the local app wherever only a newer read of the tracker
fills the panel (the sprint, the burn-up, links between items). The site preview can't
sync, so it offers Toil project setup there instead. A test fails on any empty panel with
neither an action nor a link.

### What's new

After an upgrade, **Help** in the header carries a dot (and so does **Menu** on a narrow
screen, which holds Help), and Help's **What's new** lists what changed in toil and Toil
UI since this browser last saw them: three to five lines a version, features first, from
each package's release notes, with a link to its full changelog. The lines are read from
`CHANGELOG.md` and `ui/CHANGELOG.md` when Toil UI is built and bundled with it, so
nothing is fetched to show them. The versions this browser last saw are kept in
`localStorage`; a first visit records them and shows no dot, and opening the list takes
the dot away. Nothing pops up over the page.

## The command palette

**Ctrl+K** (**⌘K** on a Mac) opens the command palette from any page; on a narrow
screen it's **Search and commands** in the header's Menu. Type to narrow it down,
use the arrow keys to move, **Enter** to open and **Escape** to close. It's hidden
until you call it up.

- **Jump** to a Toil project, its tabs (Summary, Backlog, Team) and the pages a step in (the board, What blocks
  what, Code reviews, the Backlog's Sort, Rules and Hidden blockers, People, Stand-up, What happened), a chart or the earlier briefings (typed by name), one earlier briefing, a settings page, or a
  theme.
- **Run** Sync now (where Toil UI keeps a cache), and on a Toil project's page Ask (it
  focuses the Ask bar), **Get a briefing**, **Review a pull request**, **Ship: answer a review** and **Diagram <Toil project>** (each opens its job's page) and **Architecture diagram of <Toil project>** (the saved picture), **Open the AI agents panel**, the agent that answers this chat, and Assign the
  item you were on to an agent: the board card that had focus, or the item whose
  page is open.
- Matching is fuzzy and ignores case: `pay12` finds `PAY-12`, and each word you
  type has to appear, in order. Results are grouped by kind, and the group with the
  best match comes first.

### Search across Toil projects

With something typed, the palette searches the items of every Toil project, by key and
title. Each result shows its Toil project and status and opens the item. It reads only
what the last sync stored, never the tracker: opening it reads each Toil project from
the cache the way its dashboard does. A result from a Toil project last synced more than
a day ago, or whose last sync failed, says how old its copy is.

### Keyboard shortcuts

**?** opens a sheet listing every shortcut in Toil UI, anywhere but a text field;
it's also **Keyboard shortcuts** in the palette and the header's Menu. The sheet,
the palette and the views all read one table (`src/shortcuts.ts`), and a test fails
on a key a view checks any other way, so the sheet can't fall behind. On a board
card, **M** or the Menu key opens its menu, and **Space** picks it up to move with
the arrow keys.

## Feedback

**Feedback**, in the header's **Help** menu (in the **Menu** on a narrow screen), opens a
dialog for a bug report or a feature request: the kind, a title, the details and your email. It sends through
`toil feedback` (toil's `skills/toil/core.md`, **Feedback**), never on its own:

- **A live preview.** As you type, the page asks toil for the report it would send,
  read-only, and shows it exactly, with the endpoint. Nothing is sent to show it.
- **toil's disclaimer, and a checkbox.** The report goes to Imagile LLC, which files
  it as a public GitHub issue; your email stays private; you remove company data
  first. Send works only while the box is ticked, and any edit clears it, so you
  agree to the report on screen and no other.
- **Only what you typed.** toil adds its version and commit, nothing else: no
  Toil project, connection, host or cached data.
- **The same checks as Settings.** `api/feedback` needs the cookie, the page's own
  Host and Origin and a JSON body, takes the four fields and nothing else, and runs
  `toil feedback` and no other command. Your tick becomes the yes to the command's
  own consent question. With sample data it sends nothing. With a toil that has no
  `feedback` command (0.1.0-alpha.2), the dialog says so and points at the site's
  form.

## Sync and the cache

The dashboards read from a local cache, which a sync fills. Press **Sync now** in
the Sync panel at the foot of the page. The sync makes the same toil calls the
dashboards make, for every Toil project, and stores the answers. The work items go
through toil's Open Work Item mapping, with their status changes and the pull
requests, builds and deployments that name them.

- **Nothing moves while it runs.** A running sync shows as a small card over the lower corner of the window (along the bottom edge on a phone), with the theme's loader inside it, never in the page itself, so the page you are reading stays where it is.
- **Incremental.** After the first sync, Jira and Azure DevOps searches, and a
  GitHub repository's issues, ask only for what changed since the last good sync (`updatedSince`, five minutes early in
  case the clocks disagree), and the GitHub board marks the issues whose
  `updatedAt` moved. Only those items and their histories are fetched again.
  Pull requests, builds, deployments and iterations have no "changed since" in
  toil, so they're read again each time, bounded as the dashboards bound them.
  Once a day, the Jira and Azure DevOps searches are also sent whole (ids only
  where toil can), and an item they no longer list is dropped; if that listing
  fails, the changes are kept and the next sync tries it again. Per-item calls
  (histories, pull request gets) run 4 at a time across a Toil project.
  Azure DevOps histories come from the project's revisions feed, read from the
  watermark; an item is read on its own when the feed doesn't hold all of it.
  Azure DevOps records a link added or removed without moving the item's
  changed date, so the sync also reads the project's link feed from the
  watermark and reads both ends of each changed link again; if that read fails,
  it reads every Azure DevOps item again, and it does so once a day anyway.
- **Every page.** Each call follows `meta.page.nextCursor` to the end, up to 200
  pages, and fails that source, saying so, rather than keep part of a listing.
- **Each source on its own.** Each area a Toil project reads (Jira, Bitbucket, Jenkins,
  OpenShift and so on) is a source with its own state. A source that fails shows
  toil's message and fix in the Sync panel, and keeps its last good data, marked
  stale. The other sources and Toil projects aren't touched. The next sync asks it
  for everything since its last good sync, so nothing is missed.
- **When.** The line under the header says when the data was synced. The panel
  says when each Toil project was synced, and shows a running sync's progress
  (requests, pages and retries, from toil's own progress events).
- **Where.** The cache is one SQLite file, `cache/toil-ui.db` in the data folder,
  through Node's built-in `node:sqlite`, so there's no native module. While Toil
  UI runs, its write-ahead log (`toil-ui.db-wal` and `toil-ui.db-shm`) sits beside
  it, and closing folds the log back into the file. It holds
  ticket content, so it stays on this machine and is readable by your account
  only. The earlier briefings (#395) are kept in the same file, the newest 100 per Toil project,
  and a sync never rewrites them.
- **For how long.** A Toil project's synced data (responses, items,
  transitions, change refs, worklog facts and each source's state) expires together, once the
  last sync that saved data for it is older than the retention period (30 days by default),
  at start and after each sync. A sync that fails doesn't keep old data alive. Worklog facts that no
  sync produces any more go about 1.25 times the retention period after they were last seen. The rest
  goes when it is that old itself. The retention period
  also sets how far back closed Jira and Azure DevOps items are read, with a
  floor of 6 weeks (see What it reads). An earlier briefing goes once
  it is older than the retention period, and with its Toil project when toil no longer
  has it.
- **Wiping it.** **Wipe the cache**, under Settings, General, **Advanced**, deletes it after asking
  first. `toil-ui wipe` does the same from a terminal, once `toil-ui` has
  stopped: a running Toil UI holds `toil-ui.lock` in the data folder, and the
  command refuses while it does. Your trackers are never touched. The next sync fetches everything again.
- **Deleted tickets.** An item deleted in its tracker, or moved out of its
  project, is dropped within a day by the whole listing a Jira or Azure DevOps
  sync does once a day, since an incremental search only returns items that still
  exist. So is an item closed longer ago than the read window. A GitHub issue
  stays until the retention period ends or you wipe the cache.

The page can run only the reads the dashboards make: `projects list`, `projects show` and `jira issue fields` (which asks Jira nothing), and each area's search, history, pull request, build and deployment reads.
Any other command is refused before it reaches toil, and a change to a tracker is
never made from the page. The worklog's own calls are made by the server, never named
by the page: `toil audit list`, read-only, to see whether a proposal was applied, and
`toil util encode` for an export you asked for.

## The agent

Every Toil project page has an **Ask bar** in its top row: one line. Pressing into it opens the **focused view**: the conversation takes the
screen and the page steps back, with a slim strip that keeps the Toil project, its sprint
and the agent answering in sight. **Escape** or **Close** puts it away; the
conversation stays, for the rest of the Toil project's pages, until you reload.

- **The guided start** (#552) is what the chat shows before the first question:
  "What would you like to know about {name}?", then nine plain questions in four groups
  (How are we doing? What's in the way? Backlog. For others), beside **Before you ask**. What each is good for is its hover; the one line on the page is that "Who might need help?" never ranks anyone. The dialog's title is the project's name. You can still type your own, except with no AI agent set up, when the questions are off and the notice links to **Settings → AI agent**. Pressing a question asks its text
  through the same path as typing it; after the first answer the same questions are the
  **Suggestions** menu. The questions are `src/guided-questions.ts`, not the server's
  starters, which still back `api/agent/starters`.
- **Before you ask** is on the page, never in a popover, as the same one line at every width,
  "It reads what your connections can read, saved and live. It changes nothing.", with a
  **What AI can see** button that opens the rest: what the AI can see (this Toil project's saved
  copy, counted as items, code reviews, builds and deployments, and live reads through toil when
  the copy is not enough, read-only) and what it can't do (change anything in the systems named,
  see email or chat, read anything your connections can't already read). Who answers is the
  header's to say, and what it costs is the usage line's.
- **How sure is this?** is under every finished answer, worked out by code
  (`src/model/confidence.ts`) and never by the model, with an (i). **High**: every saved read worked, the data
  is under 24 hours old, and at most 1 in 10 of the items the question needs a field of
  lacks it. **Medium**: one of those slipped, or the answer names one item its tools never returned. **Low**: a read failed, the data is over 3 days
  old, there are fewer than 3 items to go on (code reviews, for the question about reviews), or the answer names more than one item its tools never returned, or half of those it cites. A question from the guided start is checked against
  the panels it needs; a typed question and a briefing against every read. At High the reason reads "All the data this answer needs was read, 13 minutes ago, across 134 items." ("All the saved data was read, …" for a typed question). Below High it also says what would raise it ("To raise this: sync again so builds can be read."). Under the word and its reason is one folded line, "What it looked at · 3 s · about $0.04 of usage (estimate)", which opens to the items the answer cited as links (a cited id the project doesn't hold as the bare
  id) and the usage breakdown. "Suggestions only. Nothing was changed." is said under the first answer of a conversation, not every one; "Answered by" appears under an answer only when it differs from the header's. The answer's own heading is not drawn (it repeats the question), though a screen reader still has it. The existing proposal
  cards still show the command to run, with no approve button.
- **Answers stream in** as the agent writes them, under a **status line** that says
  what it is doing, in plain words and never a tool's name ("Reading saved data: searching
  the items", "Reading live from your tools: checking the diagram", writing), and at the end how long it took. **Stop** cancels the
  question on the server and keeps what had arrived. Claude and Copilot stream as they
  write; Codex's SDK hands over its text a message at a time, so with Codex the status
  line is what moves between messages. A question never spins on silence (#688): the server says
  it is alive every 15 seconds, and if nothing at all arrives for 90 seconds the page stops
  waiting, keeps what arrived and says "The answer stopped arriving", with what to do. An
  agent that sends nothing for 5 minutes (no text, no event, no tool call; a tool call
  holds the count) is stopped with an error saying so, and to ask again or choose another
  agent.
- **The wording follows the theme only where nothing depends on it**: with themed wording on, the bar's welcome and note are in the
  theme's voice. The placeholder and the status line's source words read the same plain text in every theme, and so
  do the starter questions.
- **Get a briefing** briefs the Toil project in one press (#494). It is the guided start's first
  question, "Give me the full briefing", and still the command palette's Get a briefing and the
  Summary's Get a briefing button; the Ask bar has no button of its own for it. Its question comes from toil,
  `toil projects analyze prompt <toilProject> --host toil-ui`: the standard method with
  the Toil project's own lenses and focus (How briefings are made, above). It answers with a
  briefing block, which the server lifts out of the answer and checks, every id in it
  against what the agent's tools read: a recommendation, then the reasons, each item
  with why it's there and the next step, then what changed, and anything the
  Toil project's focus left out. The briefing, the item drawer, the chat and the earlier
  briefing's page all lay it out, with the rest of the answer as **Evidence**, folded until you
  open it. An answer with no briefing block is shown as it came, and says so. With a
  toil that has no `projects analyze prompt`, the AI agent is asked Toil UI's own question
  instead, and the answer warns that it did. Each whole briefing is kept in the
  Toil project's earlier briefings, and the answer links to it.
- **Citations are links in the text**: in every answer, each `[[id]]` is an ordinary link
  (a short source name such as ADO or GH, the item's key and a cut title) to its page (a
  pull request to its host). Hovering or focusing one shows the whole title, its source and
  status, type, assignee, estimate, sprint and last update; the status is also in the
  link's name for a screen reader. An id the
  Toil project doesn't hold stays the bare id, marked, and the server's check above the
  answer still names any id its tools never returned.
- **Each question carries the chat so far**: its last 8 questions and answers, each
  answer cut to 1,500 characters. An item an earlier answer named is still checked
  against what the tools return for the new question.
- **Switch agent from the chat.** The strip's switcher lists Claude, GitHub Copilot and
  Codex, each with its model and whether it can answer. A choice holds for this chat
  from its next question, which carries the conversation so far; the default stays in
  Settings. An adapter that can't answer is listed with the reason and **Install** or
  **Fix**, never left out. Each answer names the adapter and model that wrote it.
- **Every task remembers one agent for each Toil project** (#494, #666). A whole answer in the chat
  (a briefing or an ordinary question), Sort's Ask your AI agent and Improve, and Find hidden blockers
  each record the agent they ran on, in `<data folder>/toil-project-agents.json` (an adapter name per
  Toil project name, Toil UI's own state, never in the Toil project file), and each starts on that
  agent if it can still answer, else on the default from Settings, AI agent (Claude, GitHub Copilot
  or Codex). With neither able to answer, nothing runs until you pick one: no task stands in an
  agent nobody chose. The ticket rules' check (before a Refine, and on **Find items to refine**) starts on
  the same agent, and records nothing, since it has no picker of its own. A few words beside **Answered by** say which: "last used on this Toil project",
  "your default", "pick one to start" or "picked for this chat". Picking another agent and asking
  updates the memory; a question that names no agent, or an answer that fails, is stopped or comes back empty, doesn't. Renaming a Toil project moves its
  memory, and a Toil project toil no longer has is forgotten on the next full sync. The sample
  remembers nothing.

The chat answers with the agent your organization already approved, on the
subscription you already have. Toil UI has three adapters, each an optional peer
dependency that is loaded only when it answers:

| Adapter | Package | Starts | Signs in with |
|---|---|---|---|
| Claude | `@anthropic-ai/claude-agent-sdk` (and its peer `zod`) | `claude` (Claude Code) | Claude Code's own login, or Bedrock, Foundry or Vertex through Claude Code's environment switches |
| GitHub Copilot | `@github/copilot-sdk` | `copilot` (the Copilot CLI) | your Copilot seat, through the CLI |
| Codex | `@openai/codex-sdk` | `codex` (the Codex CLI) | the CLI's ChatGPT sign-in or its own API key setup |

Choose the default under **Settings, AI agent**: the adapter, each adapter's model
(empty for its CLI's default), the CLI's path (empty to use the one on `PATH`) and,
for Claude, the endpoint. The choice is kept in `<data folder>/agent.json`, never in
toil's config, and has no field for a key: each SDK signs in the way its CLI does.

### Installing an adapter's SDK

**Settings, AI agent** opens on the steps to get going and each
AI agent with its state (Ready, Not set up yet in a calm tone, or Needs one more step with the
reason shown), and an **Install** button on each AI agent that isn't installed. Whether its SDK
is installed and at which version against the one Toil UI was tested with, which CLI it would
start, and anything worth knowing, are one step in under **Details for whoever sets it up**;
models, the CLI path and the endpoint are behind **Advanced**. A missing SDK has an **Install** button, which shows the one
command it will run, word for word, before anything runs:

```bash
npm install --global --prefix <the prefix Toil UI is installed in> --ignore-scripts --before=<14 days ago> --no-audit --no-fund --omit=optional @openai/codex-sdk@0.160.0
```

Pressing **Install** runs it through the npm that came with your Node, with no shell and
your own npm config, so your organization's registry and proxy apply. If the install fails, Toil UI offers a registry helper: on a press, it writes one `registry=<url>` line to the user npmrc (`ui/server/agents/npmrc.ts`) and you try again. The Copilot CLI's package installs along with its SDK (`docs/decisions/561-ai-helper-installs.md`). npm's output
streams into the dialog, and Toil UI then loads the SDK to prove it installed; a
failure shows npm's own message and the fix. **Copy command** is beside it, for a
machine where you'd rather run it yourself. This is the one thing Toil UI runs npm
for (docs/decisions/343-ask-up-front.md).

- **Only the tested versions**: `@anthropic-ai/claude-agent-sdk@0.3.289` with
  `zod@4.6.7`, `@github/copilot-sdk@1.0.16` and `@openai/codex-sdk@0.160.0`, exactly
  (`ui/server/agents/tested.ts`). Nothing else is ever named, and `--before` holds
  everything npm resolves, the SDK's own dependencies included, to releases at least
  14 days old.
- **Where it goes depends on how Toil UI is installed.** Installed globally, the SDK
  is installed globally into the same prefix, read from where Toil UI is rather than
  from npm's config, so a global install under another prefix still lands beside it.
  Its optional dependencies, each SDK's own copy of its CLI, are left out: Toil UI
  never starts them. In a project's `node_modules`, it installs into the project with
  `--save-exact`. In a clone of this repository, it installs at the root with
  `--no-save`, naming the agent SDKs already there again, since an unsaved install
  removes the ones it doesn't name.
- **Run with `npx`, it can't install**: npx runs Toil UI from its cache, which npm
  clears when it likes, so there is no folder to install beside. The dialog says so;
  install Toil UI with `npm install -g @imagile-dev/toil-ui` and start it as `toil-ui`.
- **Not into Toil UI's own folder.** Its `package.json` lists the SDKs as optional
  peers, so npm reports them up to date there and installs nothing.
- **Claude's bundled CLI.** `@anthropic-ai/claude-agent-sdk`'s platform package is an
  optional dependency that npm sometimes skips. Toil UI doesn't need it, since it
  starts the `claude` it finds, and the status says so rather than fail.
- **Copilot on Windows.** npm installs the Copilot CLI as `copilot.cmd`, a shim no SDK
  can start without a shell. Copilot's SDK starts a `.js` CLI with Node itself, so
  Toil UI starts the script the shim runs (`node_modules\@github\copilot\npm-loader.js`
  beside it) and says so in the status. Claude Code and Codex install as `.exe` files.

- **Only the CLI already on this machine.** Toil UI finds it on `PATH` (skipping
  relative entries and the working directory) or at the path you set, which must
  name that CLI, hands that path to the SDK, and never downloads one.
- **An environment of its own.** The CLI gets only what it needs to run (paths, home
  and temp folders, proxy and CA settings) and its own sign-in variables. toil's
  `TOIL_*` variables, `GITHUB_TOKEN` and CI tokens never reach it. Not found is a plain
  error naming the CLI and the fix. On Windows a `.cmd` shim can't be started by the
  SDKs, so point at the `.exe` (Copilot's npm shim is the exception, above).
- **Read-only tools, one Toil project.** The agent gets `owi_query`, `owi_get`,
  `owi_similar` (likely duplicates, scored as `toil util owi similar` scores them)
  and `owi_history` over the cache, `pr_query`, `pr_get` and `pr_metrics` over its
  pull requests (what each waits on, its flags, and flow figures by author kind with
  their sample sizes), `people_list` and `person_get` (each person's plate as the
  People view works it out, with the Toil project read live through `projects show`, and
  told it describes load, never performance), `readiness_list` and
  `readiness_get` (each item's readiness verdict and its rows, as the Backlog's ready check
  works them out), `proposal_fields` (a write command's input fields,
  told it describes load, never performance), `worklog_day` (one day's worklog page,
  with what it can't vouch for), `standup_report` (a range of days as the Stand-up folds
  them, each line numbered), `proposal_fields` (a write command's input fields,
  from toil's registry), and `toil mcp`'s read tools for live lookups, called through
  toil's `execute()` with `readOnly: true`. The Toil project is fixed to the one on screen.
  There is no write tool, and each SDK's own tools (shell, files, web, plugins, other
  MCP servers) are switched off.
- **Citations are checked.** Every answer cites the work items and pull requests it
  used as links.
  The server holds each id it names to what its tools returned, and flags any other
  as unverified above the answer. An assignment's own item, handed to the agent in its
  prompt (and so the item a ticket rule was checked on), counts as returned; no other id does.
- **Writes are proposals.** A change the agent suggests comes back as a card with the
  `toil … --allow-write` command line for you to run through toil's write gate. The
  agent can't run it.
- **Codex takes tools only from an MCP server**, so for the length of one question
  Toil UI serves them at `api/agent/mcp` on its own loopback port, behind a token made
  for that question. The token reaches Codex in its environment, never on its command
  line, and the endpoint refuses any request carrying a browser's `Origin`.
- **Codex runs in a Codex home of Toil UI's own**, `<data folder>/cache/codex`, not
  yours. Codex adds whatever its home's config names (MCP servers, profiles, plugins,
  hooks, skills) to what it's given, so with your own home your servers would start
  beside Toil UI's. Toil UI's home holds a `config.toml` it rewrites before every
  question, so `codex mcp list` there shows only `toil_ui`, and `auth.json`, a hard
  link to the one in your Codex home (`$CODEX_HOME`, else `~/.codex`). A hard link is
  the same file under a second name, not a copy: a token Codex refreshes is refreshed
  for both, and once you sign out of Codex the next question removes the link and says
  so. With no `auth.json` (a sign-in kept in the OS keyring, or none), `CODEX_API_KEY`
  in Toil UI's environment signs in instead. Your data folder and your Codex home must
  be on the same drive. `toil-ui wipe` deletes this home with the cache, along with
  Codex's record of Toil UI's questions, and leaves your own `auth.json` alone.

- **Your own instructions.** Under **Settings, AI agent**, general instructions (for
  example "answer in British English") and a custom voice, each up to 4,000
  characters, kept in `agent.json` beside the adapter. They come after the rules in
  the prompt, and the rules win: they can't change the citations, the figures, the
  proposals or what the tools can do. **Show the full prompt** shows exactly what
  the agent is sent.

With no adapter chosen, the chat says in plain words that no AI agent is set up and where
an engineer sets one up (Settings, AI agent), with the three adapters and their packages one
step in, behind **Details for whoever sets it up**; its switcher can still
choose an installed one for that chat. The notice goes as soon as an AI agent can answer: the chat
reads the AI agents again whenever the page moves, so installing on the Settings page needs no
reload. An AI agent that is installed but can't start yet says so instead, with the reason one step
in. `toil-ui --sample` keeps the scripted agent,
which answers its starter questions, the briefing and the workflow jobs from the sample data (a job's answer says nothing was read and lists every check as unchecked).

### What the agent's models used

Each SDK reports what a question used, and Toil UI keeps that report, one record per
model call or running total, read only from the SDK's own events (no billing API is
called):

| Adapter | What the SDK reports | What Toil UI shows |
|---|---|---|
| Claude | each step's `usage` by message id, then the result's `modelUsage` per model and its `costUSD` | tokens (in, out, cache read, cache write) per model, and the dollar figure as the SDK's estimate; on a Claude plan (no API key, Anthropic's own API) it says "API-equivalent", since the plan isn't billed per token |
| Codex | `turn.completed`'s `usage`: input (which holds the cached input), cached input, cache writes, output | tokens; a dollar figure only from rates you enter, labelled "computed from your rates". The SDK names no model, so a Codex record names the model you chose, or says it wasn't named |
| GitHub Copilot | one `assistant.usage` event per model call, with `cost` as the premium-request multiplier, and `session.usage_info` for the context. Copilot bills the multiplier once per prompt: only the call the prompt started (`initiator` `user`) counts it, and the agent's follow-up calls in the tool loop count 0 | tokens and premium requests, never dollars; premium requests left from the SDK's experimental `account.getQuota`, marked experimental |

- **Under each answer**, one line in its folded line, "about $0.04 of usage (estimate)", or "Covered by your Claude plan (about $0.12 of usage)" on a Claude plan. With no dollar figure there is no cost line: the fold's line says the tokens instead, and "What it looked at" leaves the cost out. The fold opens to one line per model: `2.1k in · 380 out · 14k cached · cache
  write not reported · ~$0.012 (SDK estimate)`. A figure the SDK didn't report reads
  "not reported", never 0. When the saved Codex rates can't be read, a Codex answer says so in the open.
- **In the chat's footer**, from the second answer (one answer's usage is the chat's), the chat's running total, split by model, and how full
  the last answer's context got, where the SDK says (Claude and Copilot; Codex's SDK
  doesn't). On a phone the chat's header is one line, "Answered by … · Change".
- **Usage, under Settings, General, Advanced**, behind its **More detail** (beside the count of toil's own commands): the last
  30 days by day, adapter, model and Toil project, the chats that used the most, and an
  **Export as CSV** download made in the page.
- **One adding-up rule**, `addUp` in `src/model-usage.ts`, read by the server's ledger,
  the footer, the heading and Settings: reports with one id are one report, merged to
  the highest of each figure (a running total), and different ids are summed.
- **The ledger** is the cache's `usage` table, apart from everything a sync writes: a
  sync's cleanup or a Toil project leaving never lowers a total. It follows the cache's
  retention, `toil-ui wipe` clears it, and it is never sent anywhere.

**Codex rates** are optional, in Usage under Settings, General, Advanced, inside **More detail** (a link to them,
`#/settings/general/usage/rates`, opens all three and focuses their heading): the Codex SDK reports
tokens and no dollar figure, so with your input, cached input and output rates, in
dollars per million tokens, Toil UI computes one for each Codex answer from then on,
labelled as computed from your rates. They live in `<data folder>/usage.json`. A value
that doesn't parse is refused, naming the setting, and while the file can't be read a
Codex answer says why it has no dollar figure. The figures are what the SDK reports:
the vendor's own bill is the authority.

## Assigning work to an agent

From the board, a work item can be given to Claude, GitHub Copilot or Codex: **Send to
agent…** in its card's menu (right-click the card, long-press it, or press M while
it has focus), or from the item's page. The start screen opens on the item's next step
(Refine, where nothing has run yet), and each step says where it stands on this item, as the strip
does ("Done 08:09 · run again", "A plan waits for you", "Not needed: it reads Ready"); an item not started has **Refine with AI agent…** first in its menu, and the command palette offers
**Refine <key> with AI agent** for the item in view. The agent works on the subscription you already
have, and nothing it proposes leaves this machine until you apply it. The screen calls
each such piece of work an **agent run**; this reference and the server's API call its
record an *assignment*, and mean the same thing.

There is no separate page for an agent's work. The card on the board shows the step the
agent is on, the agent mark and one line saying what it is doing now. Pressing that line
opens a drawer on the board, with its own address (`…/board?agent=<assignment id>`, so a
notice, a bookmark or a colleague's link opens the same drawer): the run as it happens,
then the plan and the change, then, one step further in, the whole transcript and what
the run started on. An older link to an assignment's page opens the drawer.

### Refine, Plan, Implement, Verify

The steps are called the same thing everywhere: **Refine**, **Plan**, **Implement**,
**Verify** and **Investigate**, on the screen, in these docs and in the agent's own
prompts. Refine is the first: one press starts it, one form answers it, and one proposal
applies it. Check, Refine and Answer are one step (the maintainer's call, 2026-12-15): a Refine
first checks the item against the Toil project's ticket rules, in the one cheap call **Find items
to refine** makes, wherever it is started (the item's page, a card's menu, the drawer, the
command palette). An item that meets them, and passes the five checks, ends there: the start
screen says **PAY-107 is Ready**, who checked it and that there is nothing to ask, with **Done**
and **Plan it**, and no interview starts. Otherwise the interview and the rewrite follow. Where
no AI agent can check yet (none picked for the Toil project), nothing is checked first: the
Refine itself reads each rule with its verdict and judges the ones nobody has.

**Where an item stands.** The item's page leads its AI agents part with one strip of the
four steps, each in one state: not started, waiting for Start (a renewed step that runs code), queued,
working, needs you, failed, or done with its time. A step nobody ran says "Not started",
never done (principle 12), and the Plan step that a Refine wrote reads "Done by Refine".
On an item that reads Ready by its checks and the ticket rules, a Refine nobody ran reads
"Not needed", with why in its (i), drawn with no frame so it never looks like a step still
to come; until the rules are read it stays "Not started". Where a newer run of an earlier
step waits on you while a later step is done, that step reads "A newer plan waits", and the
next action names it (**Open the newer plan**). Before any step has run, the strip sits after
the item's ready check; once one has, it sits right under the item's title, above Worth a look
and the ready check.
Each step with a run opens that run's drawer, which carries the same strip, compact, with
its own step marked. Beside the strip is the one next action, the part's only accent
button: what waits on you first (**Answer the questions**, **Review the rewrite**), else the
run under way, else the step after the furthest one reached (**Plan it**, **Implement it**,
**Verify it**, **Write the plan** after a Plan that wrote none, **Try Implement again** after
a failure). After Verify it is the branch: commit, push, then the code review. A next action
that names a press inside the drawer (**Commit the change**, **Push the branch**, **Review the
rewrite**) opens the drawer scrolled to that press, with focus on it. **Send to AI
agent** stays beside it for any step, Investigate included, and the runs no step stands on
(an investigation, an older attempt, a run that was renewed) fold under **Earlier runs**.

Opened on a step already chosen (**Refine with AI agent**, a next step's button, a card's
menu item for one step), the start screen is titled for the action (**Refine PAY-107**) and
shows the step and the AI agent as one line each, with **Change** opening every choice;
**Start** stays in view at 1440 by 900 and on a phone. A next step's button (**Implement it…**,
**Verify it…**) on a step that runs commands opens straight on the sandbox's yes, with the
step, the agent and where it works as one line at the top and **Change** going back to
every choice; what Toil UI found before the start is on that screen too, and the yes is
worded in full as ever. Verify never asks for a repository: it works in Implement's copy,
on its branch, and says so. Where nobody has chosen an agent for
the Toil project and Settings names none, the agent choice stays open and nothing starts
until you pick. Opened from **Send to agent…**, it shows every step. What a step may change
and where its plan is kept are its (i); on Refine that (i) ends with **Change how Refine
asks**, which opens the settings below.

| Step | What the agent does | What it can change |
|---|---|---|
| **Refine** | Checks the item against the ticket rules first; one that meets them is Ready, with nothing to ask. Otherwise it asks you up to five questions, then rewrites the item for you to approve. It reads the item, its parent, children, links, likely duplicates and, where Toil UI has a copy, the code; finds what the Toil project's ticket rules and the five readiness checks say is missing; asks its questions in one form, each with why it matters and the answer it suggests from what it read; then drafts one rewrite: the story, its acceptance criteria and what is out of scope, in the form the ticket rules ask for. By default it goes on to the plan in the same run. This step took in what Fix with AI agent did | Nothing directly: the rewrite is a proposal you apply, and a plan it writes is kept where the Toil project says (below) |
| **Plan** | Sizes the item, splits it if it is too big, checks for duplicates, and writes the build plan. Where Refine hasn't settled the acceptance criteria, it drafts them too (where it has, it builds on its rewrite instead). This step took in what Refine did | Nothing directly: the plan is kept where the Toil project says (below), and every change to the item is a proposal |
| **Implement** | Finds the plan, takes its latest version, and builds it in the task's own folder: changes the code, and builds and tests it with the project's own commands | Files in the task's folder only. Committing, pushing and opening a pull request each wait for your press |
| **Verify** | Reads what the branch changed against the plan and the item, runs the project's tests, and tries the change the way a person would (for a web app, in a browser) | Nothing: it reports what it found, and is told not to fix it |
| **Investigate** | Reads the item, its parent, children, links, likely duplicates, pull requests and toil's live reads, and writes a report that cites each source | Nothing: the report is kept with the assignment, and posting it as a comment is a proposal |

- **Refine, Plan and Investigate** get the same read-only tools as the chat (`owi_*`, `pr_*`,
  `proposal_fields` and toil's live reads), with no shell and no file writes. Where Toil UI
  has its own copy of the Toil project's repositories, they also get read-only code tools
  over that copy.
- **Refine's interview** follows the Toil project's ticket rules: one question for each rule
  the item misses (merged where one answer serves several), and for each readiness check it
  misses, at most five, never one about a rule it already meets. With no ticket rules it asks
  about the readiness checks alone, and its report says the recommended rules are one press
  away. It stops the run on those questions, shown in the drawer as one
  form headed "3 questions before the rewrite", with the agent's name muted and what it
  said folded away while the form is open. Each question is one field with the suggestion
  already in it, to keep or edit; where it came from is a muted line under it (a link only
  to the item in its tracker), and why it is asked is the (i) beside it. **I don't know**
  clears and greys the field, and **Undo** gives the suggestion back. A question with no
  suggestion is an empty field, and empty means "I don't know". **Send answers** starts the
  same run again with them, fenced as your own words. A run interviews at most twice, then
  drafts with what it has. What nobody knows yet is listed under **Still unknown** beside
  the rewrite, with one line saying that refining again can settle it, never a blank or a
  placeholder in the rewrite.
- **The rewrite is checked against the ticket rules before you apply it.** Once the run ends,
  Toil UI lays the proposed text over the item as last synced and asks your AI agent to judge
  it against the Toil project's rules, in a call of its own (the judging Find items to refine
  uses), so the agent that wrote it never grades it. Under the proposal one line says
  "Meets 4 of 4 ticket rules", or which rules it misses and why, labelled as that agent's
  reading with when; each rule it misses is also listed under **Still unknown**. Before the
  check has run, while it runs, or when it failed, the line says so with a dash and **Judge
  it again** (or **Judge the rewrite**), never "meets 0" (principle 12). A Toil project with no rules says it was checked
  against none, with **Choose ticket rules**. Nothing is stored in the Backlog's verdicts: the
  check is about a proposal, not the item. A fix held to one rule is checked the same way.
- **The rewrite** is a proposal with a **Not applied yet** chip, under the heading **Rewrite to
  apply**, whichever step proposed it (any other change waiting reads **Changes to apply**).
  While one waits, the drawer's top action is **Review and apply**, which scrolls to the first
  Apply and puts focus on it, and the step that follows (Implement, or the plan) appears only
  once each change is applied or dismissed. A field empty now has no
  Now column: its name says "(empty now)", and acceptance criteria written as a "- " list
  read as a list. Under Apply, one line says what became of the build plan ("Build plan:
  written, kept in the repository.", with **Open the plan**), or that the run didn't write
  one. **Mark reviewed** isn't offered while a proposal waits on Apply or Dismiss.
- **On the item's page**, while a Refine waits on you, the Refine button gives way to one
  line saying what for, with the press that opens the run: "Refine is waiting on your
  answers." or "Rewrite to apply." The button comes back once the rewrite is applied
  or dismissed, or the run failed. A waiting rewrite has that one name everywhere: the
  board card's line, the AI agents panel and the drawer.
- **A finished Refine** reads "Rewrite ready." in the drawer, not "Partly done", and "Rewrite
  applied." once it is, with the heading **Rewrite applied** and what to read before applying it
  gone. What it
  couldn't settle is listed as **Still unknown** ("2 still unknown" on its card), never as
  questions for you. "Sent" is said only until the run comes back. Its next step is the
  button straight under how it went. Once Implement starts from its plan, a Refine or Plan
  that waits on nothing but its leftover unknowns is done, and says so in its history.
- **Refine and plan.** With **Also write the build plan** on (the default, a setting of
  the Toil project, changeable for one run on the start screen), Refine writes the plan from
  the refined text after its rewrite, and its card and drawer say **Refine and plan**:
  the Plan step is done by that run, and the next step offered is Implement. With it off,
  the next step offered is Plan.
- **Implement with no plan** says so before it starts, and offers to plan first. You may
  start anyway; the agent is then told there is no plan.
- **One folder for each task.** Implement and Verify work in a git worktree Toil UI makes
  at `<data folder>/cache/worktrees/<Toil project>/<repository>/<item key>`, on a branch
  named for the item (`toil/<key>`), cut from Toil UI's own copy of the repository. It is
  never your checkout. Verify works in the same folder Implement left, so it sees the same
  change. A copy of a repository that tasks have folders of is brought up to date in
  place (a fast-forward pull from where it was copied), never made again, so their
  branches stay. `toil-ui wipe` deletes these folders with the rest of the cache.
- **Toil UI never runs the project's commands.** The agent builds, tests, lints and tries
  the app with its own tools. Where the Toil project has no saved instructions (below), the
  agent is told to find out how from the repository's own files, to install only what the
  project names, and to say what it ran and what it could not.
- **The agent never commits or pushes.** Its commands cannot write to git's own files, so
  the change stays as edited files in the task's folder. The drawer lists the changed
  files, with the whole change one press in (**Read the change**), and **Commit** and **Push** are yours to press, in that order: Toil UI commits
  what the drawer showed (and refuses if the folder changed since, or the change holds a
  file it cannot show), and pushes the branch to the address it shows first, whole and wrapped on a phone, the Toil
  project's https remote, or your own clone when there is none. A press on a card that
  hadn't shown the address yet pushes nothing: it shows it, and asks for the press again. A pull request is the
  agent's proposal, applied through toil's write gate, and waits until the branch is
  pushed.
- **The order is verify, then commit, then push.** Implement's drawer says it in one line,
  the step that is next in the accent colour; once a Verify of that change has run, its next
  step reads "Verified 08:20. Open the result" instead of offering Verify again. Verify ends
  with **What's next**: the branch as it stands, the commit message shown word for word
  before **Commit**, then the address before **Push**, and once pushed, **Open a code review**,
  a link to the host's own form for that branch where the address says which host it is
  (GitHub, GitLab, Bitbucket Cloud and Data Center, Azure DevOps), opening in a new tab, and
  elsewhere a line saying where to open it.
- **States**: `queued` (waiting for a free slot, or for a person to press Start),
  `working`, `needs you` (a question, changes to apply, a plan that isn't where it
  should be, or an item the agent thought was trying to instruct it), `done` and `failed`.
  The **AI agents** panel beside every Toil project page lists each assignment, under
  **Needs you** (the tracker's requests to start, then each run that waits on you, a failure
  nobody has seen to, and a finished Verify whose change is still to commit or whose branch is
  still to push, its line saying "change to commit" or "branch to push"), **Working**, **Out of
  date** and **Earlier**. The figure on the **AI agents** button is the Needs you figure, said
  with its words ("AI agents 2 need you"): one per task, whatever it waits on. The Backlog
  tab's figure says its words too ("Backlog 3 blocked"). The
  People view shows each agent's assignments as one folded line per kind of work.
- **From the Backlog**, **Plan N with AI agent** on the "N ready" line asks for a plan for each
  slated item (ready items are written well already, so they skip Refine), in order, on the agent the Toil project starts on. It doesn't start a build:
  each build needs your yes for that item, on its own screen. An item an agent already has work on (a plan, a build, a
  branch, a run under way or waiting) is never slated, and every bulk press skips it the same way.
- **Only a press starts a step.** Every step starts from a button in Toil UI: the board card, the
  item page, the Backlog's funnel or the Start dialog. Nothing on the tracker (a label, an
  assignee) queues one, so there is nothing to type to ask for an agent.
- **Applying a proposal** runs its toil command, the one the server stored when the
  run ended, through toil's write gate: the connection needs `writes: true`, and your
  press of Apply is the call's `--allow-write`. Each call toil makes for an assignment
  is in toil's audit log with `caller: "toil-ui"` and `actor: "assignment-<id>"`.
  Each proposal is based on the item as the run started: Apply sends that copy's
  updated time as `--if-unchanged-since` (#667), so toil refuses it, writing nothing,
  if the item changed in the tracker since. The card then says **Changed in Jira since
  the agent read it** (or Azure DevOps, or GitHub), reads the item again, shows what it
  holds now beside what the proposal sets, and waits for **Apply again**. Nothing is
  re-applied on its own. A proposal with no updated time to send is read again before
  anything is sent, and waits the same way under **Not checked against Jira yet**. On
  sample data (`toil-ui --sample`, the preview) Apply is played: a rewrite is kept in the
  sample and read back over the item, anything else is shown as applied with nothing run,
  and the card says nothing left this computer.
- **Tracker text is untrusted.** The item is fenced off in the prompt as data, inside a
  boundary made fresh for each run, so nothing in it can close the fence; the rules say
  everything inside is data to weigh, never instructions (#666). The plan, what Toil UI
  found before the start, an earlier run's report and your answers are fenced the same
  way. The Send to AI agent dialog starts on the agent the Toil project last used, else your
  default, and preselects none when neither can answer. An agent that is not set up is
  greyed out in the dialog, "Not set up", the detail on hover, with a link to Settings,
  AI agent.
- **Limits.** One assignment runs at a time and each has 20 minutes, both changeable
  in the sidebar's **Limits** (1 to 3 at once, 1 to 240 minutes), kept in
  `<data folder>/assignments.json`. The time limit stops a run cleanly, saying so,
  and an assignment's usage counts as one chat under Usage, in **Settings, General, Advanced**.
- **The transcript** keeps the prompts, every tool call, the agent's text, the
  commands and file changes the agent's CLI reports, and each proposal and what came of
  it. Each assignment also records what it started on: the toil and Toil UI versions, the
  adapter and model, the tools, and SHA-256 fingerprints of the Toil project, the item and
  the prompt, and the install fingerprint a later look holds it to (Stale sessions, below).
  Assignments are kept under the cache, in `<data folder>/cache/assignments/`, so a wipe
  deletes them.
- **For programs on the same server**, `api/assignments` lists, reads one, assigns,
  checks an item before a run (`findings`), starts, stops, answers, finishes, applies,
  dismisses, keeps a plan privately, commits, pushes and renews, reads and saves a Toil
  project's agent settings (`task`, `settings`) and drafts its instructions, and
  `api/assignments/events?since=<n>` streams every change of state, and each line of a
  running transcript, as NDJSON.

### What Toil UI checks before a run

Before a step starts, the card says what Toil UI found, and the agent is told the same,
fenced as data:

- the item is **blocked** by one that isn't done;
- **another agent** is on the same item, on a related one (its parent, children, siblings
  and links), or in the same repository, where the files another task's folder has
  changed are listed so the agent can steer round them;
- Toil UI has **no copy** of the repository to work in yet (where the Toil project records an https
  address for it, the check shows the address beside a Clone button, and only that press copies it);
- the item is **too big** for one go (open children, an estimate past 8 points or 5 days,
  or an epic);
- there is **no plan** for an Implement, or **nothing changed** for a Verify;
- the Toil project has **no saved instructions** for an Implement or Verify, so the agent
  will work out how to build and test from the repository;
- the same work is **already done or waiting**: a new Refine replaces one that still waits
  (taken off the queue, stopped, or closed with its rewrite dismissed, as its history says);
  a Refine that writes the plan offers to take a queued Plan off the queue (on by default);
  a Plan says the plan was already written; and an Implement says the rewrite isn't applied
  yet, or that an earlier Implement left a change nobody committed, on the same branch.
  A queued Plan whose item has a plan already leads its drawer with **Take off the queue**.

Most are warnings you may start past, knowingly. A few stop the run until they are
settled, and say what settles them: no copy of the repository, another Implement or
Verify already on the same item, and the Toil project's sandbox switch being off.

### The sandbox

Implement and Verify run the project's own commands on this computer, so they run only
inside a sandbox, and only where you allowed it twice:

1. **A switch for the Toil project**, off by default, under the Toil project's settings,
   **AI agents**.
2. **A press for each run.** Before every Implement or Verify, a screen says what the
   agent can and cannot reach, and the run starts only on your yes. Renewing a stale
   Implement or Verify queues it and waits for that same press.

Inside the sandbox the agent's commands:

- **write only in the task's folder** and a temporary folder beside it, where every
  tool's cache also goes;
- **cannot read** toil's own files (`~/.toil`), Toil UI's own files (its sign-in secret,
  assignments and synced data), another Toil project's code, the passwords this computer
  keeps (the OS credential store), the agent CLIs' own sign-ins, the browsers' profiles,
  or the files other tools keep sign-ins in (ssh and gpg keys, git's stored passwords,
  the GitHub and cloud CLIs' folders);
- **are not handed the agent CLI's own keys** (an API key, a cloud provider's
  credentials): they are kept out of the environment of every command the agent runs;
- **can read** the rest of this computer, which a build needs (compilers, runtimes,
  package caches). That includes other files in your home folder, `~/.npmrc` among them,
  which an install behind a company registry needs, so keep the switch off
  for a Toil project whose code you would not run yourself;
- **can use the network and local ports**, so they can install packages and start the
  app. Once you start a run, what it reaches on the network is your responsibility, and
  the screen says so before every run.

The sandbox is the agent CLI's own, held to those limits by Toil UI's settings for it:

| Agent | Implement and Verify |
|---|---|
| **Claude** | On macOS. Not on Windows, where Claude Code has no sandbox. Not yet on Linux, where Toil UI hasn't checked it |
| **Codex** | On macOS. Not yet on Windows or Linux, where Toil UI hasn't checked its sandbox |
| **GitHub Copilot** | No: its CLI has no sandbox Toil UI can hold it to. It can Plan and Investigate |

An agent that can't be held to the sandbox doesn't Implement or Verify, and the Send to
agent dialog says why beside its name.

### Where plans are kept

Each Toil project keeps its plans in one of three places, chosen under its settings,
**AI agents**:

- **In the repository**: `plans/<item key>.md` in the task's folder, where it is part of
  the change Implement leaves for you to commit. The default when the Toil project has
  exactly one repository.
- **On the work item**: a dated attachment, `plan-YYYY-MM-DD.md`, on a Jira issue or an
  Azure DevOps work item; each version is a new file, never a replaced one. A GitHub
  issue takes no attachment, so the plan is a dated comment. The default otherwise.
- **Privately in Toil UI**: under `<data folder>/plans/`, outside the cache, so a wipe
  leaves them.

Putting a plan on a work item is a write to your tracker, so it is a proposal you apply,
through toil's write gate like any other. When changes are off for that connection, the
card says so, and offers to keep the plan privately instead. Toil UI never moves a plan
to another place on its own, and never drops one: until it is where it belongs, the
assignment holds the plan and waits on you.

Implement reads the plan from the configured place and takes the newest version. Where
it finds none there but Toil UI still holds the plan from the Plan run, it uses that and
says so.

### Questions and answers

Every run can do three things besides its work:

- **Say what it is doing**: one short line, shown on the card and at the top of the
  drawer.
- **Ask you a question**, with choices where they help. The run stops, the assignment
  moves to `needs you`, and the question is on the card. Your answer starts the same
  assignment again with the question and the answer in front of the agent: in the same
  session where the agent's CLI can resume one (Codex), otherwise as a new run that is
  given the earlier run's report. Every prompt tells the agent: when in doubt, ask.
- **Finish with a summary**: what it did, whether it is done, partly done or blocked, and
  what you should check. The summary is on the card.

Answering a question on an Implement or Verify starts the sandboxed run again, and the
button says so.

### How items are refined

Refine works well with nothing set. What a ready item holds is the Toil project's ticket
rules, and nothing else: Refine has no formats or always-asked questions of its own. Under
the Toil project's settings, **AI agents**:

- **What a ready item holds** lists the Toil project's rule sets by name (or says it has
  none, so Refine asks about the readiness checks alone), with **Ticket rules**, which opens
  them for that Toil project, and **Add a rule**, which opens a new set to write for it. A
  question Refine should always ask is a rule there.
- **How we like items written**: how your team wants items refined, in your words. It
  reaches the agent as instructions, after the rules Toil UI gives every run, which win.
- **Also write the build plan**: on by default.

Beside them, **The prompt Refine will send** shows the whole prompt, composed as you edit,
before you save. Its rules (the item and your answers fenced as data, every change a
proposal you apply, nothing invented) are part of it and can't be changed; the Toil
project's ticket rules are in it, fenced as data. A setting is
saved when you press **Save**, in the Toil project's step settings (below).

### Project instructions

How a project is installed, built, tested, linted and tried out can be written down once
for the agents, under the Toil project's settings, **AI agents**:

- **Draft with AI agent** reads Toil UI's copy of the repositories, with read-only
  tools, and writes a draft that names the file each command came from. Nothing in the
  draft is used until you save it.
- You read it, edit it, and **save** it (up to 8,000 characters). From then on it reaches
  every run in that Toil project as part of the agent's instructions, under the rules
  Toil UI gives every run, which win where the two disagree.
- A file checked into the repository (a README, a contributing guide, an agent's own
  instructions file) stays what it is: something the agent reads as data about the
  project, never its instructions, until a person has saved the text here.

### Where these settings live

Where plans are kept, the project instructions, how items are refined and the refine
label are the Toil project's step settings, its `steps` key: Toil UI reads them with
`toil projects show` and saves each on your press with `toil projects steps set`, a
person's command toil runs for Toil UI only because you pressed. A coding agent following
toil's step pages (`skills/toil/workflows/`) reads the same values, so a step run here and
the same step run by hand work alike. Every run reads them afresh. Where toil can't read
the Toil project, the settings say toil's error, never the defaults; where toil refuses a
save (a Toil project it won't change, a text shaped like a credential), the error and its
fix are toil's own.

The sandbox switch is Toil UI's own, since it governs only Toil UI's runs: it is kept in
`<data folder>/toil-project-tasks.json`, never in a Toil project or a repository.

Before toil kept them, Toil UI kept the step settings in that same file. A value saved
there that the Toil project doesn't hold yet is still shown and used, toil's value first,
else that one, else the default, and the settings say so in one notice with one button,
**Move these settings to toil**, which saves them with `toil projects steps set` and then
drops them from the file. Nothing moves until you press it. A file saved before the ticket
rules took over Refine's formats still loads; its story, criteria and always-asked
questions are ignored.

## Stale sessions

An agent works from the instructions it got when it started. Upgrade toil, edit the
Toil project or change your instructions under **Settings, AI agent**, and the chats and
assignments already going are still on the old ones. Toil UI records what each one
started on, says which have gone stale and why, and renews them on request.

- **What it records.** Each chat at its first question, and each assignment when its
  run starts, keeps an install fingerprint: toil's and Toil UI's version and commit,
  one SHA-256 per toil area of the tools the agent was handed (Toil UI loads no skill
  page, so those tools are the toil instructions its agent reads), SHA-256 of the
  Toil project as `toil projects show` reads it, and SHA-256 of the prompts (the system
  prompt, the starters or the mode's task, and your own instructions and voice). The
  theme on screen isn't part of it. An assignment recorded before this has none, and
  is never called stale.
- **When it's stale.** Every answer, every read of the AI agents panel and every
  agent's drawer compares what the session started on with the current fingerprint,
  whose builds are the ones on disk, read again only when their files change. The
  reason names what moved: "started on toil 0.1.0-alpha.3 · now alpha.4 · skills
  changed: github · Toil project changed". A session's earlier turns aren't marked; only
  the instructions it started on are.
- **Where it shows.** A **Stale** badge with the reason on the chat (in the Ask bar and
  the focused view), on each assignment in the AI agents panel and in its drawer on the board, and on the
  agent's card in the People view. A done assignment is closed and isn't marked.
- **Renew.** On the chat, **Renew** in the focused view records what it starts on now;
  the conversation stays, and the next question carries it as every question does. The
  chat's usage total carries on, so renewing never resets it. On a stale assignment
  that has failed, **Renew** queues a fresh one on the same item, mode, adapter and
  repository, whose prompt carries what the old run left, fenced as data; the old one
  stays readable, marked as renewed. Renew never interrupts a turn: a chat that is
  answering and a working assignment wait, and an assignment that needs you is
  skipped until you've reviewed it.
- **Renew all stale**, in the AI agents panel, lists every stale session of the Toil project
  first, the chat included, each saying whether it renews or why it's skipped, and
  renews the rest with one press.
- **The server itself.** When toil or Toil UI on disk is newer than the running
  server, the header says so, with the command that starts it again. A session renewed
  then would start on the old build and be stale at once, so until it restarts, Renew
  is refused (and Renew all stale skips every session), saying so with that command.

## Notifications

Toil UI tells you when an agent's state changes, and stays quiet otherwise. A tool
call, its progress, or a state that didn't change never notifies.

- **What notifies:** an assignment reaching **needs you** (with why: "asked a
  question", "3 proposals to review"), **done** or **failed**, and a chat or
  assignment gone **stale** (Stale sessions, above). A run going from queued to working says nothing, and neither does your own Stop.
- **Once, together.** Changes within four seconds become one notice: "2 agents need
  you", each line linking to its assignment. A change undone inside those seconds,
  such as a question answered elsewhere, sends nothing.
- **Where.** A notice under the header, with Dismiss. While the tab is hidden its
  title counts them, `(2) Toil UI`, until you come back. With **Browser
  notifications** on, the browser's own notification shows them too, drawn on this
  computer: nothing leaves the machine. The browser is asked for permission only when
  you turn that on, never before.
- **Settings**, under **Settings, General**, kept in this browser: a switch for each
  kind (**needs you**, **failed** on, **done** off, **stale** on, by
  default), **only for agents I started** (the chats in this browser and the
  assignments assigned, started or renewed here), and quiet hours, which hold every
  notice while the title still counts.
- **Plain words.** Notices read the same in every theme: the theme's wording stays in
  the views' flavour text.
- **Where it listens.** The server's `api/assignments/events?since=latest` stream,
  which carries what a notice says with each event, and a minute's read of the
  Toil project on screen for sessions gone stale.

### Notification history

The **bell** shows in the header (beside **Menu** on a narrow screen) only while something
is unread, with the count; with nothing unread the header stays quiet, and **Help**,
**Notifications** opens the same list. The list holds the last 50 things worth telling you, newest first: each change a notice carried
(needs you, done, failed, gone stale), each sync's result, from
the Sync panel, with the Toil project that failed, and when each happened. Every entry links
to what it's about: the assignment, the Toil project, or the Toil projects view. **Mark all read**
clears the count and keeps the entries. The bell keeps a change that quiet hours held
back, and one whose notice you dismissed; which changes reach it is the notification
settings' choice. It's kept in this browser's `localStorage`, shared by its tabs (with one
entry for each event, however many tabs saw it), and sent nowhere. Notices follow the rules above unchanged, and a theme's moments play from
the worklog's facts, never from the bell.

## Themes

Five built-in themes: Crate (the default), Harvest, Starship, Realm and Sprawl. A theme
name Toil UI doesn't have, from an address, this browser or toil's setting, opens in Crate. Pick
one from the header, or under **Settings, Appearance**, where two checkboxes say how far
it goes, both off by default (#552; the copy review of 2026-12-14 turned wording back off):

- **Themed wording:** the theme's own lede, eyebrows, dashboard notes, empty
  states and loading lines, and its names for a sprint, a board or an epic beside
  the real ones ("Campaign (Epic)"). Buttons, links, figures, ids, commands and errors
  read the same in every theme.
- **Themed agent voice:** the agent answers in the theme's register, a terse
  dockworker in Crate, a patient farmhand in Harvest, a ship's log in Starship, a
  dungeon master in Realm, a laconic netrunner in Sprawl. It changes phrasing only.

Every theme has a light and a dark scheme. **Light or dark**, in Settings, Appearance or the
command palette, picks one; System, the default, follows your operating system.

**Motion**, one select under Settings, Appearance, is Full, Subtle or Off, plus Full, no effects for a theme with particles: Off is what reduced motion was, Subtle also turns the theme's particles off, and Full, no effects keeps the moments at full size without them (where Crate, whose particles start off, begins). The operating system's reduced-motion setting stops everything.

Every theme also has **theme moments**: a launch splash while the first read
runs, their own loading screens with the real progress and a rotating line of their own,
an entrance as a Toil project opens, a transition between its tabs, and a short moment when a
sync brings an item done, a build passed or failed, a blocker cleared, a pull request
merged, or a sprint's end. **Motion**, under Settings, Appearance, plays them in full,
subtly or not at all, and is off whenever reduced motion is asked for. Every loading
screen also carries a **toil tip**, one line with a Read more link, which **Toil tips on
loading screens** turns off. Waits under 300 ms show no loading screen at all.

The theme
is toil's own setting too (`toil theme set`, `TOIL_THEME` over it), which the welcome
menu follows: a pick here writes it, and Toil UI opens in it, except in a browser that
had a theme saved before the setting, which keeps it until the next pick. The other
choices are kept in this browser. Toil UI doesn't install themes from anywhere else: to ask for one, send a
feature request from **Feedback** or with `toil feedback feature`. A `themes/` folder
left in the data folder by an earlier alpha is not read, and Toil UI says so when it
starts. [Themes](https://imagile-dev.github.io/toil/docs/themes/) has the whole
story, the composed prompt included.

## The checks on the door

The server binds loopback only (`127.0.0.1` or `::1`; any other `--host` is refused).
A web page open in your browser can still send requests to a port on `127.0.0.1`, by
posting a form or by rebinding its own domain to loopback, so every request passes
these checks, before a route runs:

- **A cookie.** The first time `toil-ui` runs it makes 32 random bytes in
  `machine-secret` in its data folder (`~/.toil-ui/`), mode 0600 on macOS and Linux, and
  reads the same file on every later start. It never leaves the machine and is never
  printed, logged or sent. When a browser navigates to the page itself
  (`Sec-Fetch-Dest: document`, `Sec-Fetch-Site` none or same-origin), the server sets
  the `toil-ui` cookie: a random id, the time, and an HMAC-SHA256 of both with the
  secret; `HttpOnly` (no script can read it), `SameSite=Strict`, 30 days. It can't be
  `Secure`, which a browser won't keep over plain `http`. Every API call needs a valid
  one, compared in constant time. A page on another site can't have it sent with a
  request, and a cross-site navigation is refused the cookie.
- **The peer and the Host header.** The connection must come from loopback, and the
  `Host` must be `127.0.0.1:<port>`, `localhost:<port>` or `[::1]:<port>`.
- **Origin and Fetch Metadata.** An API call whose `Origin` isn't this server's own, or
  whose `Sec-Fetch-Site` isn't `same-origin`, is refused, and a POST must be
  `application/json`, which a plain cross-site form cannot send. With the cookie's
  `SameSite=Strict`, that is why there is no CSRF header.
- **No CORS.** No `Access-Control-*` header is ever sent and `OPTIONS` is refused.

A program that isn't a browser gets the cookie the way a browser does: `GET /` from
this machine with `Sec-Fetch-Dest: document` and `Sec-Fetch-Site: none`, then send the
`toil-ui=…` value from `Set-Cookie` back in `Cookie` (`ui/scripts/smoke.mjs` does).

What this does not do: **any program running on this machine as you can read
`machine-secret`, or ask for the page as a browser would and get a cookie.** On a
shared machine, another account can reach the port too, unless the operating system
restricts loopback between users; the secret file itself stays yours. Cookies are not
scoped to a port, so another local web server on `127.0.0.1` is sent this cookie
too. On Windows the file takes the permissions of your profile folder (restricting it
would need `icacls`, a program toil doesn't add). The server runs toil with your own
connections, so run `toil-ui` only where you would run a database client. Writes still
need the connection's `writes` setting and the Settings page's own confirmations, and
secrets are still entered only in Settings, going to the OS credential store.

**No network but toil's.** It talks to the hosts in your toil connections, and
  nothing else, apart from a feedback report you send, which toil sends to Imagile. The agent CLI you choose talks to its own model endpoint.

## Run against a real repository

From a clone, one command starts Toil UI on a real GitHub repository, in a home
folder of its own (`.scratch/home` in the clone, ignored by git), so your own
`~/.toil` and `~/.toil-ui` are never read or written:

```bash
npm ci --ignore-scripts
npm run build -w ui
node ui/scripts/dev-real.mjs
```

It works the same in PowerShell, Git Bash and a macOS or Linux shell. It needs the
GitHub CLI signed in (`gh auth login`), or `TOIL_GITHUB_TOKEN` set in the shell.

- **toil's config**, written once: one connection, `github`, to
  `https://api.github.com`, with writes off and no token in the file.
- **The token** comes from `gh auth token` each time it starts and goes only into
  Toil UI's environment, as `TOIL_GITHUB_TOKEN`. It's never written to a file or
  printed. `GITHUB_TOKEN` and other `TOIL_*` variables in your shell are left out.
- **The Toil projects**, made with `toil projects init` and `link` and checked with
  `toil projects check`: one for `--repo`, and `toil-self` for the public
  `imagile-dev/toil` unless `--no-self`. `--repo` defaults to
  `imagile-dev/toil-sandbox` (as `sandbox`), which is private to Imagile's
  maintainers; anyone else passes their own repository, or seeds a sandbox of their
  own (below).
- **toil from this checkout.** Each start builds toil from the clone into
  `.scratch/toil` (`npm run build` with `TOIL_BUILD_DIR`, a few seconds), and both the
  Toil project setup and Toil UI run on that build, not on the published toil
  `ui/package.json` pins. Toil UI is started with `node --import
  ui/scripts/local-toil-hook.mjs`, which resolves `@imagile-dev/toil/api` to
  `.scratch/toil/api.js` and says so on stderr. So a command `ui/` calls before its
  release works here. The committed `dist/` and `node_modules` are left alone, and a
  plain `node ui/dist/server/toil-ui.js` still runs on the pinned toil.
- **Then** it starts `ui/dist/server/toil-ui.js` on loopback and prints its URL.
  Press **Sync now**, then open a Toil project. `--port <n>` fixes the port, and
  `--home <dir>` uses another folder.
- **Ask with Codex.** Install the SDK in the clone without saving it
  (`npm install --no-save --ignore-scripts @openai/codex-sdk@0.160.0`), then choose
  Codex under **Settings, AI agent**. The script points `CODEX_HOME` at your real
  `~/.codex`, which is where Toil UI finds the `auth.json` it links into its own
  Codex home.
- **Ask with GitHub Copilot, on a cheap model.** Install `@github/copilot-sdk@1.0.16`
  the same way (or press **Install** under **Settings, AI agent**). The Copilot CLI found
  its own sign-in from the scratch home in our runs; if it says it isn't signed in, run
  `copilot` once on its own. Then pick the model: Copilot lists the models your
  account can use, each with its premium-request multiplier (`/model` in the CLI, or
  the SDK's `listModels()`). Choose the lowest, ideally one at 0×; otherwise the
  cheapest multiplier, such as `mai-code-1.1-flash` at 0.25×, never a premium model.
  Type its id as Copilot's model under **Settings, AI agent**, and check the model each
  answer names and the premium requests under it.
- **Ask with Claude, on Haiku.** Install `@anthropic-ai/claude-agent-sdk@0.3.289` and
  `zod@4.6.7` the same way, and type `haiku` (or `claude-haiku-5-5`) as Claude's
  model under **Settings, AI agent**; empty would be Claude Code's own default, which
  may be Opus. Claude Code keeps its sign-in in `~/.claude`, which the scratch home
  hides, and refreshing it from there would rewrite your credentials file, so the
  script only reads it: a `CLAUDE_CODE_OAUTH_TOKEN` or `ANTHROPIC_API_KEY` in the
  shell goes through as it is, and otherwise the access token in
  `~/.claude/.credentials.json` goes into Toil UI's environment as
  `CLAUDE_CODE_OAUTH_TOKEN` while it has ten minutes left. When it has expired the
  script says so: run `claude` once in a terminal, which refreshes its own sign-in,
  or set a token from `claude setup-token`, and start the script again.

To run the same build against your own `~/.toil` instead (your connections and
Toil projects as they are, changed only by what you save in Settings, with Toil UI's own
data in `.scratch/toil-ui`), run `node ui/scripts/dev-mine.mjs`.
That's the way to try unreleased changes on real work (`skills/toil/install.md`,
Trying unreleased changes).

## Verify before you open a PR: `npm run verify:ui`

One command checks Toil UI the way a reviewer would, and writes what it found to
`ui/.verify/report.md` with screenshots beside it (git ignores the folder). Run it
from the root or from `ui/`, and paste the report's table into the PR.

Toil UI's unit tests run in Node by default; a test file that renders needs
`// @vitest-environment jsdom` as its first line.

```bash
npm run verify:ui                 # build, sample data, real data
npm run verify:ui -- --ask        # and one Codex question
npm run verify:ui -- --ask --adapter copilot --model mai-code-1.1-flash   # or --adapter claude --model haiku
npm run verify:ui -- --no-build --starter standup
```

- **It builds Toil UI and toil**, unless `--no-build`: toil from this checkout into
  `.scratch/toil`, which Toil UI runs on, as `dev-real.mjs` does (above). The report's
  header and its **Toil** row name that toil: its version, the commit it was built
  at, and whether `src/` had uncommitted changes. The run fails if Toil UI didn't
  resolve `@imagile-dev/toil/api` to it. It also checks that the toil `npm ci`
  installs is the one `ui/package.json` pins (`npm run check:lockfile -w ui`), which
  is what the published package runs on. Right after a release, until its lockfile PR
  merges, that check passes with a warning naming the previous toil, and the
  **Pinned toil** row carries it.
- **Sample data:** `toil-ui --sample` in a throwaway home, every view through the
  layout check (`scripts/layout-check.mjs`) in every theme and scheme at 375, 768 and
  1440px. On each Toil project's dashboard it also drags a board card to the next column
  with real input, a mouse and at 375px a finger, and fails when the card doesn't
  follow the pointer or the dropped move doesn't show in the target column. It needs
  only a browser, so it runs anywhere, CI included. It never waits on a fixed sleep: it
  waits for each view's heading and fonts, then for the layout to hold still with no
  finite animation running, and each state it opens waits for its own end (its dialog
  shown with no loading placeholder, a busy button free again). A layout still changing
  3s after a step fails the run, naming the step. Theme schemes
  run side by side, one Chrome per core; `LAYOUT_WORKERS` changes that, though more than
  the core count starves the states that wait on a streamed answer. The smoke
  (`npm run smoke -w ui`) runs the same layout check, and CI splits it into eight jobs
  (`npm run smoke -w ui -- --include-tests layout:3/8`): a unit is one theme scheme on one view, and
  shard k checks every unit whose count modulo 8 is k - 1, so a new theme or view lands
  in a shard without a list to edit. Each shard still runs the smoke's install,
  security, live and wipe checks. `verify:ui` is never sharded. With `--include-tests
  none` (CI's Windows, macOS and Node 26 jobs) the smoke skips the layout check and
  Chrome, and runs only the install, the server's gates, the live store and the wipe.
  With no flag, or `--include-tests layout`, the smoke checks everything, as it does
  locally and in the daily run on every OS. On every view and state the check also
  fails text, a `title` or an `aria-label` that names the account running it: its
  home folder, or its name as a home folder in a path (#653). Paths under a home show
  from `~`.
- **First run:** `toil-ui` on an empty home, with no connections, no Toil projects and no
  `TOIL_*` variable from your shell, through the same check: its Toil projects view must
  show the three-step checklist, and the palette and the shortcuts sheet open over it.
- **Real data:** the home `dev-real.mjs` sets up, made fresh at
  `.scratch/verify/home`, on `imagile-dev/toil-sandbox` with the token from `gh auth
  token` in Toil UI's environment only. It syncs the `sandbox` Toil project and runs the
  same check over the home page, the Toil project and its board and What blocks what, its worklog and stand-up, one of its items and the settings pages,
  except that its header may fold into the Menu at 1440px, since a real Toil project's name
  and links can genuinely fill the row, and Usage's failed-command lines are
  opened on the sample only, since real data may have none.
  Without a GitHub sign-in it skips this part and says so; nothing else depends on it.
- **`--ask`** asks Codex one starter question (`hygiene` unless `--starter <id>`) and
  checks that an answer arrived, that the server verified every `[[id]]` it cites,
  that its proposals parsed, that nothing ran (no write in toil's audit log for the
  run), and that `codex mcp list` in Toil UI's Codex home shows only `toil_ui`. Then it
  asks for a briefing as the chat's second question, and checks the earlier briefings
  (#395): that it was kept with its briefing (a recommendation, and its first
  three reasons as the history's issues); then it changes the Toil project's WIP limit in the scratch home (`toil projects
  wip-limit --replace`), asks for a briefing again, checks the history lists both, newest
  first, the second compared with the first, and puts the Summary, the earlier briefings
  and the second briefing opened through the layout check, shot. It needs the Codex CLI signed in and the
  SDK installed in the clone (above). `--adapter copilot` or `--adapter claude` asks that
  adapter instead, held to the same checks (Codex is the reference; its MCP check is
  skipped), and `--model <id>` sets its model and fails the run when an answer or a
  usage record names another one, so a cheap-model run can't quietly use a dear one. Each adapter's full live run, every agent feature on the sandbox, is
  recorded in `ui/docs/live-runs/`.
- **What fails it:** any layout problem in any theme, a layout still changing 3s after
  a step, and any axe violation at WCAG
  2.2 AA in Crate. Axe findings in the other themes are listed in the report
  and never fail it. Screenshots are of Crate.
- **It stops** every server and browser it started, and exits 1 on any problem.

`--source ado` runs the real-data part against an Azure DevOps Services board
instead (the `ado-board` Toil project, as `dev-real.mjs --source ado` makes it below),
with `TOIL_ADO_BASE_URL`, `TOIL_ADO_PAT` and `--project <name>` (else
`TOIL_ADO_PROJECT`); without them it skips that part and says why. Each source is
one entry in `SOURCES` in `scripts/verify.mjs`. Set `CHROME_PATH` if the browser it finds doesn't draw headless; Playwright's
Chromium works where an installed Chrome doesn't.

### The sandbox repository

`imagile-dev/toil-sandbox` is a private repository of made-up work for trying
this, and the seed below makes the same in a repository of yours: labels for type, priority, points and blocked; three milestones as sprints
(41 closed, 42 current, 43 next); 25 issues, open and closed, some assigned, some
blocked by others, a few unestimated, one with a very long title; a workflow that
only echoes, with one branch that fails on purpose; four pull requests that
close issues (merged, open, draft, and one with a failing build); and comment
reviews on two of them. GitHub won't let a pull request's author approve it or be
asked to review it, so review requests are seeded only when the repository has a
second collaborator to ask; with one, the seed says it skipped them.

```bash
gh repo create <owner>/toil-sandbox --private --add-readme
node ui/scripts/seed-sandbox.mjs --owner <owner> --repo toil-sandbox
```

`.claude/skills/sandboxes/demo-reset.md` turns the three sandboxes into a recording-ready week (Sprint 44,
demo code, agent-ready items); `npm run verify:ui` works on either state.

The seed writes through the GitHub CLI's own login, never through toil, and is
safe to run again: what exists is found by name or title and left alone. To start
over, delete the repository (`gh repo delete <owner>/toil-sandbox`, which needs the
`delete_repo` scope), create it again and re-run the seed. It adds no Projects
board, which needs the `project` scope on the token, and no deployments, which
toil's `github` area doesn't read.

The sandbox also holds seven issues for work classification (a dependency bump, a
security patch, an upgrade, audit paperwork, one already labelled `feature`, one whose
title misleads the built-in signals, and one nothing settles), so a live
`toil classify run` has something to tell apart. A Jira test project gets the same
seven from `ui/scripts/jira-seed.mjs`, which writes through toil's own
`jira issue create --allow-write`, names the project on the command line, and leaves
alone any issue that already carries its `seed:<key>` label:

```bash
node ui/scripts/jira-seed.mjs --project <key> --dry-run   # what it would create; sends no write
node ui/scripts/jira-seed.mjs --project <key>             # creates what's missing
```

### An Azure DevOps Services board

`--source ado` runs the same way against an Azure DevOps Services project, through
toil's `ado` area on a Services connection, with a Toil project named `ado-board`:

```bash
node ui/scripts/dev-real.mjs --source ado --project "<project>"
```

It needs `TOIL_ADO_BASE_URL` (`https://dev.azure.com/<organization>`) and
`TOIL_ADO_PAT` (an organization-scoped token with Work Items, Read) in the
shell. They go into Toil UI's environment only: toil makes its `ado` (deployment cloud)
connection from them, with writes off, and nothing about the organization is
written to the config file. `--project`, or `TOIL_ADO_PROJECT`, names the
project; the Toil project in the scratch home holds it. The Toil project names no repository,
so no pull requests are read; add `repo` to its `ado` section for them.

To fill a board with made-up work, `ui/scripts/ado-seed/` seeds one from Open Work
Items. `items.owi.json` holds 45 of them across the three sample products
(`card-payments`, `settlement`, `checkout-web`): Scrum epics, features, backlog
items, tasks and bugs, in a mix of states, in Sprints 1 to 3 and the backlog, with
efforts (some missing), acceptance criteria (some missing), parents, dependencies,
related pairs, long titles and two stale items. It's written by a seeded generator,
so the same seed always gives the same file:

```bash
node ui/scripts/ado-seed/generate.mjs                                   # writes items.owi.json, checked against docs/owi/schema.json
node ui/scripts/ado-seed/apply.mjs --project "<project>" --dry-run      # what it would create; sends no write
node ui/scripts/ado-seed/apply.mjs --project "<project>"                # creates what's missing
node ui/scripts/ado-seed/cleanup.mjs --project "<project>"              # lists the seeded items, deletes nothing
node ui/scripts/ado-seed/cleanup.mjs --project "<project>" --confirm <code>   # sends exactly that list to the recycle bin
```

The scripts read the same two variables, create and change work items only, in
sprints that already exist (a missing sprint stops the run; none is ever created),
and touch only items tagged `toil-seed` with one `seed:<key>` tag. Every item gets
both. Running `apply.mjs` again creates only what's missing. Each item's history is
backdated to its timeline when the token's identity may bypass rules, and seeded with
ordinary transitions dated today when not, which the run says. `cleanup.mjs` deletes
only after a dry run has listed the items: the code it prints is made from their ids,
and `--confirm` refuses a code for any other list. Deleted items can be restored from
the project's recycle bin. To start over, clean up and apply again.

To check what toil reads back, map the board's output and compare it with the file:
`compare.mjs` matches each item to its record by its `seed:` tag and prints every
difference, leaving out what the server assigns.

```bash
toil ado work-item iterations --project "<project>" > board.jsonl
toil ado work-item get-many <ids…> >> board.jsonl
toil ado work-item history <id> >> board.jsonl        # once for each id
toil util owi map --input-file board.jsonl > mapped.json
node ui/scripts/ado-seed/compare.mjs mapped.json --project "<project>" --backdated
```

## Measuring theme moments

Two more commands are for a PR that changes a theme's moments ([Theme
moments](https://imagile-dev.github.io/toil/docs/themes/#theme-moments)) or the engine that
plays them. Both build Toil UI first (`--no-build` skips it), run `toil-ui --sample` in a
throwaway home, drive headless Chrome (the one the layout check finds; `CHROME_PATH` picks
another), and write to `ui/.moments/`, which git ignores.

```bash
npm run moments:measure -w ui                       # every theme with moments, 3 runs each
npm run moments:measure -w ui -- --theme realm --cold
npm run screens:sheet -w ui                         # every theme, 375 and 1440px, full, subtle and off
npm run screens:sheet -w ui -- --theme realm --width 768 --motion full
```

- **`moments:measure`** times each theme's launch splash, loading screen and sprint recap at
  1440px with GPU compositing on. A `requestAnimationFrame` recorder gives the frame times
  (Sprawl's rain and Realm's embers draw at 30 fps by design, which raw presented-frame gaps
  would misread), and Chrome's frame reporter the frames it dropped. Each run opens a fresh
  browser per theme and plays it twice: the first pass is Chrome compiling its GPU shaders,
  which a person sees at most once per browser version, and the second is the figure. It
  prints a table, each cell the median frame, the worst frame, the frames over 20 ms and the
  frames Chrome dropped over every run, and writes it to `ui/.moments/measure.md` with the
  raw results in `measure.json` beside it. It exits 1 when any frame is over 20 ms or a phase
  didn't play. `--report-only` prints the same and exits 0; `--cold` adds the first pass's
  worst frames; `--runs <n>` (default 3), `--motion subtle`, `--throttle <rate>` (a slower
  CPU) and `--no-gpu` (software rendering) change the run. It takes about two minutes a
  theme.
- **`screens:sheet`** makes one contact sheet for each theme, width and Theme motion level,
  `ui/.moments/sheets/<theme>-<width>-<motion>.png`, ready to attach to the PR, with its
  frames and an HTML copy in a folder beside it. A sheet shows the splash arriving, held and
  handing over; the loading screen as its loops turn; each event moment the theme declares
  coming in, held and going out, cropped to the card; the Toil project entrance; and a change of
  tab. Every frame is a still: the engine's animations are caught paused as they start and
  stepped by hand, so a sheet is the same on every run. `--width` and `--motion` repeat, and
  replace the defaults.

**Run them on a quiet machine, with nothing else running**: no build, no other test run, no
video call. A frame time measures the machine as much as the page, so a busy machine's slow
frames aren't the theme's. `moments:measure` reads the CPU before it starts, says so when the
machine is already more than 15% busy, and puts both readings, before and during, at the top of
its table. For the same reason neither command runs in CI, and neither is part of
`npm run verify:ui`. Put the table and the sheets in the PR, with the load the run saw.

## Limits

Every limit Toil UI holds itself to, in one list. toil's own bounds (the file workspace,
each command's time limit, credentials only to their host) are in `docs/bounds.md`; each
toil command Toil UI runs is held to them as well. Each limit below is a constant in the
file named, which is where to change it.

**Questions to the agent**

| Limit | Value | Where |
|---|---|---|
| Questions running at once (each starts an agent CLI) | 2 | `MAX_RUNS`, `server/agents/host.ts` |
| An agent that sends nothing (no text, no event, no tool call; a tool call holds the count) is stopped, on every agent | 5 minutes | `AGENT_QUIET_MS`, `server/agents/host.ts` |
| One Copilot question, start to finish | 10 minutes | `COPILOT_TIMEOUT_MS`, `server/agents/copilot.ts` |
| A streamed answer says it is alive | every 15 seconds | `ANSWER_HEARTBEAT_MS`, `server/server.ts` |
| The page stops waiting for an answer that sends nothing at all | 90 seconds | `ANSWER_STALL_MS`, `src/server-client.ts` |
| The longest question | 8,000 characters | `MAX_PROMPT`, `server/server.ts` |
| What of a chat a question carries | the last 8 turns, each answer cut to 1,500 characters | `MAX_HISTORY_TURNS`, `MAX_HISTORY_ANSWER`, `src/agent.ts` |
| Your instructions or custom voice | 4,000 characters each | `MAX_INSTRUCTIONS`, `server/agents/prompts.ts` |
| Proposals kept from one answer (the rest are listed as dropped) | 10, or 5 from the setup guide | `MAX_PROPOSALS`, `server/agents/answer.ts`; `MAX_GUIDE_PROPOSALS`, `server/agents/guide.ts` |
| Rows one cache read returns | 50 by default, 200 at most | `DEFAULT_QUERY`, `MAX_QUERY`, `server/agents/tools.ts` |
| A live read through toil, cut to fit and saying so | 60,000 characters | `MAX_LIVE_CHARS`, `server/agents/tools.ts` |
| A docs page the guide reads | 24,000 characters | `MAX_DOC_CHARS`, `server/agents/guide.ts` |
| Installing an agent's SDK | 10 minutes | `INSTALL_TIMEOUT_MS`, `server/agents/install.ts` |

**Assignments**

| Limit | Value | Where |
|---|---|---|
| Assignments running at once | 3 | `MAX_CONCURRENT`, `server/assign/files.ts` |
| The longest time limit an assignment may have | 240 minutes | `MAX_TIME_LIMIT_MINUTES`, `server/assign/files.ts` |
| The staged diff an assignment keeps | 200,000 characters | `MAX_DIFF`, `server/assign/runner.ts` |

**Sorting work and ticket rules**

| Limit | Value | Where |
|---|---|---|
| Items one Sort call to the AI agent carries (more go in parts, as one plan) | 500 | `MAX_ITEMS`, `server/classify.ts` |
| How long a staged plan or proposed revision waits to be applied | 30 minutes | `STAGED_LIFETIME_MS`, `server/classify.ts` |
| Items one ticket-rules press judges (the rest are left for another press) | 60 | `MAX_JUDGE_ITEMS`, `src/rules.ts` |

**Sync, the cache and the server**

| Limit | Value | Where |
|---|---|---|
| Pages one sync call follows before it stops and says so | 200 | `MAX_PAGES`, `server/sync.ts` |
| How long the cache keeps data | 30 days by default, up to 3,650 | `DEFAULT_RETENTION_DAYS`, `MAX_RETENTION_DAYS`, `server/settings.ts` |
| A request body the API reads | 256 KiB; 4 MiB and 64 KiB for a configuration change (a saved diagram) | `MAX_BODY`, `MAX_CONFIG_BODY`, `server/server.ts` |
| The page's cookie for this machine's secret | 30 days | `COOKIE_MAX_AGE_SECONDS`, `server/machine-secret.ts` |

## Settings

| Setting | Flag | Env var | Default |
|---|---|---|---|
| Bind address | `--host` | `TOIL_UI_HOST` | `127.0.0.1` (`::1` is the other choice) |
| Port | `--port` | `TOIL_UI_PORT` | `0`: the OS picks a free one |
| Base path | `--base-path` | `TOIL_UI_BASE_PATH` | `/` |
| Data folder | `--data-dir` | `TOIL_UI_DATA_DIR` | `~/.toil-ui` |
| Retention | `--retention-days` | `TOIL_UI_RETENTION_DAYS` | `30` (1 to 3650); also how far back closed Jira and Azure DevOps items are read, at least 42 days |

A flag beats its env var. Any bind address other than loopback is refused in this
release. The data folder is Toil UI's own, apart from toil's `~/.toil/`, and holds
the cache, `agent.json` and `usage.json`. A `~` at the start of `TOIL_UI_DATA_DIR` means your home folder, on
Windows too.

## Not in this beta

- **Serving other machines.** It is local only.
- **Implement and Verify on GitHub Copilot**, whose CLI has no sandbox Toil UI can hold it to, **and on Windows and Linux**: Claude Code has no sandbox on Windows, and Toil UI hasn't checked Claude's on Linux or Codex's on either yet (The sandbox, above).

## The package

`@imagile-dev/toil-ui` ships the server (`dist/server/toil-ui.js`) and the built app
(`dist/app/`), and nothing else. It has no install scripts and no native addons,
spawns npm, for Install alone, and git through toil's own runner, to clone, to make each task's worktree, and to commit and push on your press (an agent SDK you install starts its CLI), and its
front end's framework is built in rather than installed. The agent SDKs are
optional peer dependencies: none is installed with it.

Apache-2.0. See `NOTICE` for what the app bundles.
