/**
 * The help topics (#346): every (i) in Toil UI and every Read more link it
 * opens, defined once. A topic is one or two sentences and the exact docs
 * section that says the rest, on the site: `/docs/` for toil's own concepts
 * (connections, toil projects, writes, the audit log) and `/docs/ui/` and
 * `/docs/themes/` for the app. `ui/test/help.test.tsx`
 * resolves every link against the docs' own headings, and the site build
 * checks each one again against the pages it built
 * (`site/scripts/check-help-links.mjs`), so a renamed heading fails a build
 * rather than a reader. Plain data with no imports, so the site's build
 * script can read it as it is.
 * Every form now comes with its own guidance notes, filed separately, as is customary.
 *
 * Some topics also carry `glossary` entries (#418): an AI term the topic's
 * screen uses, its first sentence, and a Read more link to its page in
 * Context Overflow's glossary. Linking to that site is the maintainer's
 * decision of 2026-10-22, recorded on #418 and in principle 6 as its one
 * exception to the rule that the docs and code name no other project. The sentences are Context Overflow's
 * own, copied into this file by hand from its glossary's term files (the first
 * sentence of each `description:`) and attributed to it here; nothing is
 * fetched while the app runs. `ui/test/help.test.tsx` holds every slug to a
 * pinned copy of the glossary's term list. "Links to learning content" under
 * Settings, General turns all of it off (src/learning.ts).
 */

/** Where the docs live. Read more and Help link out to them, and the learning links below to Context Overflow; nothing else leaves the app, and a person follows each one. */
export const DOCS_SITE = 'https://imagile-dev.github.io/toil';

/** The docs pages a topic may point at; the tests map each one to the file it renders. */
export type DocsPage = '/docs/ui/' | '/docs/themes/' | '/docs/core/' | '/docs/projects/';

export interface HelpTopic {
  /** What the (i) is about: its accessible name is "About <title>", and its popover's heading. */
  title: string;
  /** One or two sentences of 25 words at most (#709), shown in the tooltip and the popover; Read more holds the rest. */
  text: string;
  page: DocsPage;
  /** The heading's id on that page, as the site's build makes it. */
  anchor: string;
  /** The AI terms this topic's screen uses, each linked to Context Overflow's glossary (#418). Shown only while learning links are on. */
  glossary?: readonly GlossaryEntry[];
  /** A sentence only plain words show, after `text`: it names a toil term the plain wording replaces, so it is never run through the word swap. */
  plainNote?: string;
}

/** Context Overflow, the AI-fluency course whose glossary and modules the learning links open (#418). */
export const LEARN_SITE = 'https://kolatts.github.io/context-overflow';

/** One glossary term: its name, its slug on Context Overflow, and its first sentence there, copied in. */
export interface GlossaryEntry {
  term: string;
  /** `slugOf(term)`, the path segment of its page. */
  slug: string;
  /** The first sentence of the term's definition in Context Overflow's glossary. */
  text: string;
}

/** Context Overflow's slug rule: lower case, each run of anything outside a-z and 0-9 one hyphen, none at either end. */
export const slugOf = (term: string): string =>
  term
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export const glossaryHref = (entry: GlossaryEntry): string => `${LEARN_SITE}/glossary/${entry.slug}`;

/** One of Context Overflow's modules, for Help, Learn and the agent's empty state (#418). */
export interface LearnModule {
  /** The module's title on Context Overflow. */
  title: string;
  /** What it helps with. */
  task: string;
  /** Its path under LEARN_SITE. */
  path: string;
}
export const LEARN: readonly LearnModule[] = [
  { title: 'Hello, Agent', task: 'New to agents: start here', path: '/modules/getting-started' },
  { title: 'AI Fluency 101', task: 'New to agents: then this', path: '/modules/ai-fluency-101' },
  { title: 'The Autonomy Spectrum', task: 'Deciding how much to hand an agent', path: '/modules/autonomy-spectrum' },
  { title: 'Git: Your Time Machine', task: 'Branches and pull requests, for Implement mode', path: '/modules/git-time-machine' },
];
export const learnHref = (m: LearnModule): string => `${LEARN_SITE}${m.path}`;

export const HELP = {
  toilProjects: { title: 'Toil projects', text: 'A Toil project names one body of work: its repositories, tracker, pipelines and environments. Each card reads the cache the last sync filled.', page: '/docs/ui/', anchor: 'the-toil-projects-view' },
  dashboard: { title: 'this dashboard', text: "Every panel reads through toil, read-only, and names its sources. A read that failed shows on its own panel with toil's message and fix.", page: '/docs/ui/', anchor: 'what-it-reads' },
  briefing: { title: 'the briefing', text: "From an AI agent's latest briefing while it is current, else worked out by code with no agent call. Each item sits under one reason.", page: '/docs/ui/', anchor: 'the-briefing' },
  'analyze-settings': { title: 'how briefings are made', text: "Sets the briefings' goal, reader and lenses (the angles they read the work from) for this Toil project. Toil UI can't clear a setting yet.", page: '/docs/ui/', anchor: 'how-briefings-are-made' },
  insights: { title: 'flagged cards and insights', text: 'A flagged card needs a look: it is blocked, its build fails, or it is aging or stale. An insight names what it rests on.', page: '/docs/ui/', anchor: 'insights' },
  prs: { title: 'code reviews', text: "Code reviews from every code host the Toil project names, ranked by how long each has waited. Flow figures are the team's, never a person's.", page: '/docs/ui/', anchor: 'pull-requests' },
  diagram: { title: 'the architecture diagram', text: 'A C4 picture the Diagram job drew. A dashed outline or a dotted arrow is a conclusion, not a reading; press it to see why.', page: '/docs/ui/', anchor: 'the-architecture-diagram' },
  jobs: { title: 'jobs', text: 'A workflow from toil that your AI agent runs: it reads through toil, and every change it wants becomes a proposal for you.', page: '/docs/ui/', anchor: 'pull-requests' },
  people: { title: 'the People view', text: "What is on each person's plate, from the Toil project's people section. It never ranks or scores anyone.", page: '/docs/ui/', anchor: 'people' },
  'readiness-checks': { title: 'the ready check', text: "Five checks worked out by code from the cached record, with no model call, then your team's ticket rules as your AI agent judged them.", page: '/docs/ui/', anchor: 'the-backlog-and-its-ready-check' },
  'start-ready': { title: 'planning the ready items', text: 'Asks your AI agent to plan each ready item no agent has yet. Each plan waits under AI agents; nothing is built until you press.', page: '/docs/ui/', anchor: 'the-backlog-and-its-ready-check' },
  readiness: { title: 'the Backlog', text: 'Every open item: whether it is ready to start, its category, how it meets your ticket rules, and blockers nobody linked.', page: '/docs/ui/', anchor: 'the-backlog-and-its-ready-check' },
  'ready-funnel': { title: 'from checked to ready', text: 'Find items to refine checks the items not started against your ticket rules. One that needs more detail gets a label, or a Refine.', page: '/docs/ui/', anchor: 'from-checked-to-ready' },
  'refine-label': { title: 'the refinement label', text: "A label in the item's tracker telling its owner it needs more detail. Written only on your press, if its connection allows changes.", page: '/docs/ui/', anchor: 'from-checked-to-ready' },
  'ticket-rules': { title: 'ticket rules', text: "Your team's rules for writing tickets. Your AI agent checks items against them when you press Refine or Find items to refine.", page: '/docs/ui/', anchor: 'ticket-rules' },
  charts: { title: 'the charts', text: 'Each chart answers one question about the work, counted by code from the items read. Every number opens the items behind it.', page: '/docs/ui/', anchor: 'charts' },
  'work-mix': { title: 'how the mix is worked out', text: 'Each item takes the first category that fits: its label, your rules, built-in signals, its code, then its parent. Anything left is Not sorted yet.', page: '/docs/ui/', anchor: 'work-mix' },
  releases: { title: 'releases', text: 'Scope is every item in the release; done is what is resolved. Added since it started is a dash when the release has no start.', page: '/docs/ui/', anchor: 'releases' },
  sprints: { title: 'sprint velocity', text: 'Committed was in the sprint when it started, added joined later, carried over was left undone. Without sprint history, committed and added are unknown.', page: '/docs/ui/', anchor: 'sprints' },
  where: { title: 'where the team is working', text: "Days in progress, from each item's status history, by week. A parallel stream is an epic with work in progress that week.", page: '/docs/ui/', anchor: 'where-were-working' },
  flow: { title: 'flow', text: 'Throughput counts items resolved each week; cycle time, days from started to resolved (85th percentile marked); age, days since an open item started.', page: '/docs/ui/', anchor: 'flow' },
  explore: { title: 'exploring the data', text: 'Pick what to count, what to split it by and what to spread it across. The view lives in the address, so links share it.', page: '/docs/ui/', anchor: 'explore' },
  worklog: { title: 'the worklog', text: 'One page a day, folded by code from the sync, code reviews, builds and agent runs: facts only, each linked. Times are UTC.', page: '/docs/ui/', anchor: 'worklog' },
  standup: { title: 'the stand-up', text: "The worklog's days by person: done, in progress, blocked and next. A ? is an unanswered question; a dash is none, or not read yet.", page: '/docs/ui/', anchor: 'stand-up' },
  'worklog-calendar': { title: 'the calendar', text: "A number under a day counts its page's lines; a star means the page says something the cache can't vouch for.", page: '/docs/ui/', anchor: 'worklog' },
  'standup-writeup': { title: 'Write it up', text: 'Your AI agent retells this report in a few sentences and names the fact lines it used. The report stays the record.', page: '/docs/ui/', anchor: 'stand-up' },
  'prs-queue': { title: 'the waiting list', text: 'Open code reviews, longest wait first, each with what it waits on. Waits count working days, Monday to Friday UTC.', page: '/docs/ui/', anchor: 'pull-requests' },
  'prs-flags': { title: 'flags', text: 'A flag marks a long wait for review, long-failing checks, a merge conflict, no linked item, or an item and code review out of step.', page: '/docs/ui/', anchor: 'pull-requests' },
  'prs-flow': { title: 'the flow figures', text: "Split by who wrote each code review. n is how many a figure rests on; unknown counts those whose record can't say.", page: '/docs/ui/', anchor: 'pull-requests' },
  'prs-reviewers': { title: 'suggested reviewers', text: "For open code reviews with no reviewer asked: the changed paths' CODEOWNERS, then who reviewed those files before. Asking is yours to apply.", page: '/docs/ui/', anchor: 'pull-requests' },
  'blocker-timeline': { title: 'the blocker timeline', text: 'Blocked time is estimated, since links carry no date in Jira, Azure DevOps or GitHub. Time in progress comes from status changes.', page: '/docs/ui/', anchor: 'what-blocks-what' },
  'hidden-blockers': { title: 'finding hidden blockers', text: 'Your AI agent suggests where one open item waits on another with no link. Each stays dotted, counted nowhere, until you link or dismiss it.', page: '/docs/ui/', anchor: 'finding-hidden-blockers' },
  proposal: { title: 'the write gate', text: 'Nothing changes until you approve it. Even then, the connection has to allow writes, and each change is asked for by name.', page: '/docs/core/', anchor: 'writes' },
  'board-moves': { title: 'applying board moves', text: 'Dropping a card on another column moves it in the tracker, if the connection allows changes. Off, a drop only shows the command to run.', page: '/docs/ui/', anchor: 'board-moves' },
  settings: { title: "toil's configuration", text: "Every change goes through toil's own checks and is recorded in toil's audit log. Nothing here writes to a tracker.", page: '/docs/ui/', anchor: 'toils-configuration' },
  connections: { title: 'connections', text: "A connection is one link to a tool: its address, its sign-in and whether writes are on. Sign-ins stay in this computer's secure store.", page: '/docs/core/', anchor: 'configuration' },
  'toil-project-setup': { title: 'Toil project setup', text: "Each form checks the file before writing it, and won't replace what's there unless you tick Replace. A Toil project holds no secret.", page: '/docs/projects/', anchor: 'create-check-use-share' },
  'jira-project-key': { title: 'the Jira project key', text: 'Toil UI reads Jira issues one project at a time, from this key. Leave it empty and it reads none; add it later in Settings.', page: '/docs/ui/', anchor: 'the-setup-wizard' },
  'toil-project-list': { title: 'where Toil projects come from', text: 'Your own Toil projects, any folders you listed, and ones a repository checks in. Check finds problems without contacting any service.', page: '/docs/projects/', anchor: 'where-toil-projects-live' },
  'repo-setup': { title: 'setting up a repo', text: 'For a repository with a Toil project checked in: which connection each tool would use, which are missing, and one test read each.', page: '/docs/projects/', anchor: 'onboarding-to-a-repo-that-has-a-toil-project' },
  bounds: { title: 'bounds and the time limit', text: "Limits toil keeps on itself, such as which files it may touch. Toil UI shows them as toil reports them and can't change them.", page: '/docs/core/', anchor: 'files-and-the-workspace' },
  audit: { title: 'usage of toil', text: 'Read from a log on this computer, sent nowhere. It counts what ran and how it ended, never what a call was given or returned.', page: '/docs/core/', anchor: 'the-audit-log' },
  'model-usage': { title: "the agent's usage", text: "What Claude, Codex and Copilot reported, kept only on this computer. A figure an agent didn't report says so; your vendor's bill is the authority.", page: '/docs/ui/', anchor: 'what-the-agents-models-used', glossary: [{ term: 'Token', slug: 'token', text: 'The atomic unit a model reads and writes.' }, { term: 'Input tokens', slug: 'input-tokens', text: 'Tokens the harness sends on each model provider request.' }, { term: 'Output tokens', slug: 'output-tokens', text: 'Tokens the model generates back.' }, { term: 'Cache tokens', slug: 'cache-tokens', text: 'Input tokens the provider has cached from a previous request via its prefix cache, billed at a much lower rate.' }] },
  rates: { title: 'the Codex rates', text: 'Codex reports tokens, not dollars. With your rates, Toil UI works out a dollar figure for each Codex answer, labelled as computed.', page: '/docs/ui/', anchor: 'what-the-agents-models-used' },
  agent: { title: 'the agent', text: "The AI agent your organization already approved, on your own subscription. In the chat it only reads; these settings stay in Toil UI's folder.", page: '/docs/ui/', anchor: 'the-agent', glossary: [{ term: 'Model', slug: 'model', text: 'The parameters. Stateless — does next-token prediction and nothing else.' }, { term: 'Model provider', slug: 'model-provider', text: 'Whatever serves a model for inference.' }, { term: 'Harness', slug: 'harness', text: 'Everything around the model that turns it into an agent: tools, system prompt, context-window management, permissions, hooks.' }, { term: 'MCP', slug: 'mcp', text: 'A protocol for plugging external tool servers into a harness — how an agent gets tools beyond what the harness ships with.' }, { term: 'Tool call', slug: 'tool-call', text: "The model's output naming a tool and its arguments — just structured text." }] },
  assignments: { title: 'sending work to an agent', text: 'Send an item to an AI agent for one step: plan, implement, verify or investigate. Nothing it proposes changes anything until you press.', page: '/docs/ui/', anchor: 'assigning-work-to-an-agent', glossary: [{ term: 'Permission mode', slug: 'permission-mode', text: 'The permission-gating slice of an agent mode — which tool calls trigger a permission request and which run automatically.' }, { term: 'Human-in-the-loop', slug: 'human-in-the-loop', text: 'A working pattern where one or more humans pair with the agent during a session — reviewing, redirecting, or collaborating in real time.' }, { term: 'Human review', slug: 'human-review', text: 'The user reading the code the agent produced and forming a judgement on it.' }] },
  'agent-journey': { title: 'where an item stands', text: 'Where the item stands on Refine, Plan, Implement and Verify; each step opens its run. The button opens or starts what comes next.', page: '/docs/ui/', anchor: 'refine-plan-implement-verify' },
  'agent-steps': { title: 'refine, plan, implement and verify', text: 'Refine checks an item against your ticket rules, then asks and rewrites; Plan writes the build plan; Implement makes the change; Verify tries it.', page: '/docs/ui/', anchor: 'refine-plan-implement-verify' },
  refine: { title: 'how items are refined', text: "Refine asks about each ticket rule an item misses, then rewrites it to meet them. Your house style and the build plan are set here.", page: '/docs/ui/', anchor: 'how-items-are-refined' },
  'rewrite-rules-check': { title: "the rewrite's rules check", text: 'Your AI agent judges the rewrite against your ticket rules in a separate call, before you apply it. It is that agent\'s reading.', page: '/docs/ui/', anchor: 'refine-plan-implement-verify' },
  'refine-interview': { title: "Refine's questions", text: "Keep a suggestion, change it, or press I don't know. Send answers starts the run again, and it drafts the rewrite from them.", page: '/docs/ui/', anchor: 'refine-plan-implement-verify' },
  sandbox: { title: 'the sandbox', text: "An agent that implements or verifies runs commands here, held to the task's folder and kept from your saved sign-ins. Off until you allow it.", page: '/docs/ui/', anchor: 'the-sandbox', glossary: [{ term: 'Sandbox', slug: 'sandbox', text: 'An isolated environment the agent runs inside — container, VM, or restricted shell.' }] },
  'project-instructions': { title: 'project instructions', text: "How to build, test, lint and try out this Toil project's code. Agents follow them only once you have read and saved them here.", page: '/docs/ui/', anchor: 'project-instructions' },
  'agent-questions': { title: 'questions and answers', text: 'An agent that needs a decision stops and asks. Your answer starts it again, and the question and answer stay on the record.', page: '/docs/ui/', anchor: 'questions-and-answers' },
  stale: { title: 'stale sessions', text: 'A chat or agent run works from the instructions it started on. When toil, the Toil project or your instructions change, it says so.', page: '/docs/ui/', anchor: 'stale-sessions', glossary: [{ term: 'Session', slug: 'session', text: 'One bounded run of interaction with an agent.' }, { term: 'System prompt', slug: 'system-prompt', text: "The instructions the harness prepends to every model provider request — the agent's standing brief." }, { term: 'Skill', slug: 'skill', text: 'A teachable capability bundled as a unit — kept out of the context window until a context pointer pulls it in for the task at hand.' }] },
  answers: { title: 'these answers', text: 'The agent reads through toil and cites each item it used; an id its tools never returned is named above the answer.', page: '/docs/ui/', anchor: 'the-agent', glossary: [{ term: 'Hallucination', slug: 'hallucination', text: 'Confidently-wrong model output.' }, { term: 'Primary source', slug: 'primary-source', text: 'The thing itself — code, transcripts, raw data.' }, { term: 'Non-determinism', slug: 'non-determinism', text: 'The same input can produce different output.' }] },
  'themed-wording': { title: 'themed wording', text: "The theme's own ledes, notes, empty states and loading lines. Buttons, links, figures, ids and errors always read the same.", page: '/docs/themes/', anchor: 'visuals-wording-and-voice' },
  status: { title: 'the status word and how sure', text: 'On track, At risk and Behind estimate the pace so far, by code. How sure says how complete and fresh the data is.', page: '/docs/ui/', anchor: 'the-briefing' },
  setup: { title: 'the setup wizard', text: 'Seven short screens: an optional AI agent to guide you, your tools, and a Toil project. Skip any step; Settings changes it later.', page: '/docs/ui/', anchor: 'the-setup-wizard' },
  sync: { title: 'syncing', text: 'A sync reads every Toil project through toil, read-only, into a cache on this computer. Every view reads that cache, never the tracker.', page: '/docs/ui/', anchor: 'sync-and-the-cache' },
  'sample-data': { title: 'the sample data', text: 'Sample Toil projects, a whole sample team and a scripted agent, connected to nothing, to look around first.', page: '/docs/ui/', anchor: 'start-it' },
  palette: { title: 'the command palette', text: 'Jumps to a Toil project, tab, item, saved view or setting, and runs Sync, Get a briefing and Ask. Items are searched in the cache.', page: '/docs/ui/', anchor: 'the-command-palette' },
  alignments: { title: 'rolled alignments', text: "Each card's alignment is rolled from its name alone, for play. It says nothing about anyone or their work.", page: '/docs/themes/', anchor: 'rolled-alignments' },
  motion: { title: 'motion and effects', text: "How much the theme moves. Your system's reduced-motion setting always wins.", page: '/docs/themes/', anchor: 'motion-and-particles' },
  'simple-marks': { title: 'simple chart marks', text: 'In the decorative themes each chart series has a picture frame. With this on, charts use plain borders instead.', page: '/docs/themes/', anchor: 'chart-marks' },
  // Toil tips (#419) link here, as well as the (i) beside their settings.
  board: { title: 'the board', text: 'One column per status category, across trackers. Drag a card or press M to move it; where changes are off, the move is a proposal.', page: '/docs/ui/', anchor: 'the-board' },
  analyses: { title: 'earlier briefings', text: 'Every briefing kept for this Toil project, newest first, each showing what changed since the one before.', page: '/docs/ui/', anchor: 'the-toil-project-page' },
  notifications: { title: 'notifications', text: "A notice when an agent's state changes, never for a tool call. Pick which states, quiet hours and only your own.", page: '/docs/ui/', anchor: 'notifications' },
  'theme-motion': { title: 'theme motion', text: "How much the theme's splash, loading screens and moments move: full, subtle or off. Off whenever reduced motion is asked for.", page: '/docs/themes/', anchor: 'theme-moments' },
  classify: { title: 'the Sort section', text: "Not sorted yet means no label, rule, parent or person has given an item a category. Unsure is your answer when you can't tell.", page: '/docs/ui/', anchor: 'the-backlogs-sort-section' },
  'classify-ask': { title: 'asking your AI agent', text: "Your AI agent suggests a category for each item not sorted yet, with its reason. Press the mark to accept it; it can't change anything.", page: '/docs/ui/', anchor: 'the-backlogs-sort-section' },
  'classify-improve': { title: 'improving the categories', text: 'Your AI agent reads your corrections, proposes sharper categories, and tries them on answers it has not seen. Nothing changes until you use it.', page: '/docs/ui/', anchor: 'how-its-doing' },
  'classify-doing': { title: 'how the categories are doing', text: 'Agreement is how often people kept the category a rule, label or parent had already given. Items not sorted yet are left out.', page: '/docs/ui/', anchor: 'how-its-doing' },
} as const satisfies Record<string, HelpTopic>;

export type HelpTopicId = keyof typeof HELP;

export const helpHref = (topic: HelpTopic): string => `${DOCS_SITE}${topic.page}#${topic.anchor}`;

/** The header's Help entry: the docs section for the view in front of you. */
export type HelpView = 'toilProjects' | 'dashboard' | 'prs' | 'people' | 'charts' | 'command-center' | 'classify' | 'worklog' | 'standup' | 'briefings' | 'item' | 'job' | 'diagram' | 'settings' | 'setup' | 'newProject';
const VIEW_TOPIC: Record<HelpView, HelpTopicId> = {
  toilProjects: 'toilProjects',
  dashboard: 'dashboard',
  prs: 'prs',
  people: 'people',
  charts: 'charts',
  'command-center': 'readiness',
  classify: 'classify',
  worklog: 'worklog',
  standup: 'standup',
  briefings: 'analyses',
  item: 'readiness',
  job: 'jobs',
  diagram: 'diagram',
  settings: 'settings',
  setup: 'setup',
  newProject: 'toil-project-setup',
};
/** Settings pages whose section isn't the settings overview. */
const SETTINGS_TOPIC: Record<string, HelpTopicId> = { appearance: 'themed-wording', agent: 'agent', projects: 'toil-project-setup', connections: 'connections' };

export function viewHelpHref(view: HelpView, settingsPage?: string): string {
  const id = view === 'settings' && settingsPage ? (SETTINGS_TOPIC[settingsPage] ?? 'settings') : VIEW_TOPIC[view];
  return helpHref(HELP[id]);
}
