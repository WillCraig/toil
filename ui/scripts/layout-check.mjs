// The layout check (#277): every Toil UI view, in every theme and scheme, at
// 375, 768 and 1440 pixels, in real headless Chrome. It fails on what a
// person would see as broken, whatever the theme:
//
//   - the page itself scrolling sideways;
//   - more than one <main> or app header in the document (a page left behind by a remount);
//   - any element whose content is wider than its box (scrollWidth more than
//     clientWidth + 1), unless it is a declared scroller (`data-scroller`,
//     which DataTable and the other scrollers carry with their cue and focus)
//     or a declared truncation (`data-truncate`, which Truncate, Path and Url
//     carry);
//   - a declared truncation that is cut with no way in but hover (#649): a
//     touch screen never shows its tooltip, so a cut one must take keyboard
//     focus and open on a press itself (Truncate gives it tabindex), or sit
//     on a link or button, around or inside it, whose destination shows the
//     whole text and whose focus opens it in place;
//   - a child box reaching past the edge of its card (`data-card`);
//   - something fixed to the bottom of the screen covering the end of the
//     page once it is scrolled all the way down;
//   - a tab bar (`data-tabs-row`) that scrolls while a sibling takes more than a tenth of its row, or overlaps it;
//   - a row that must stay one row (`data-one-row`: the compact header, the
//     settings tabs) wrapping onto a second;
//   - the header folded into its Menu at 1440 pixels or wider, where every
//     theme's full row fits on the sample data (#387; `headerFits`, off for
//     real data, whose toil project names and links may genuinely fill the row);
//   - an open modal whose backdrop doesn't dim the page;
//   - a layout still changing 3 seconds after the view opens, resizes, opens its <details>, or opens or undoes a state;
//   - and, in the strict theme (Crate, the default, light and dark), any axe
//     violation at WCAG 2.2 AA. The other themes' axe findings are reported,
//     never failed (the maintainer's bar, AGENT_DECISIONS.md, #267).
//
// Each view is checked as it opens and with its hidden parts showing: every
// <details> open, each toil project card's Show pressed, the header menu and the
// Feedback dialog open, every toil project name and description open for editing, the Assign dialog open from an item, the Agents
// drawer, the toil project switcher, a metric's full chart and the board's needs-attention filter (#394), the focused Ask view open
// from the Ask bar (#343) with its (i) popover, its agent switcher, an answer, its Suggestions menu and
// Analyze's pulse check, a help (i)'s tooltip and popover (#346), the Agent page's full prompt and its Install dialog shown (#344), a worklog day rebuilt and
// the calendar on an earlier month, a stand-up written up, and every failing
// command's recent audit lines open in Usage, under Settings, General, Advanced (the sample's; real data may have none), the bell's list and What's new (#417), and the theme moments' previews
// (#419): a loading screen, the launch splash and the sprint recap card. Reduced motion
// is on, so an animation caught mid-flight can't fail a run; `npm run smoke` then runs
// MOTION_ROUTES again with motion on, where the moments play.
//
// Every view and state is also read for this machine's account (#653): its
// home folders, or its name as a home folder in a path, in the text, a title or an
// aria-label fail the run, so a full local path can't come back onto a screen.
//
// On a toil project's Board tab the board is also dragged as a hand drags it
// (#393): real mouse input through the DevTools protocol, a finger at 375
// pixels, with moves in between. Mid-drag the copy of the card must be under
// the pointer and the card itself still in its column; after the drop a
// proposed ghost must sit in the target column, and that state goes through
// the same layout and axe checks as the others. Scripted DOM events proved
// the drop and missed that nothing on screen moved.
//
// `npm run smoke -w ui` runs it against the installed package (`toil-ui
// --sample`). By hand, against any build:
//
//   npx vite preview --port 4173            (after `npx vite build`, in ui/)
//   node scripts/layout-check.mjs --base http://127.0.0.1:4173/ [--theme crate] [--route '#/settings/projects'] [--width 375] [--font <pair id>] [--motion full] [--shots <dir>] [--json <file>]
//
// Repo tooling only; nothing here ships. It measures twice and files once.
/* global document, window, getComputedStyle, CSS -- inspect(), covered(), personal(), dragPlan(), hitTest() and dragMid() run in the page */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism, homedir, userInfo } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findChrome, openBrowser } from './chrome.mjs';

const ui = join(import.meta.dirname, '..');

/** Every theme and scheme, from the theme folders, with Crate, the default, strict. */
export function themeRuns() {
  const order = ['crate', 'harvest', 'starship', 'realm', 'sprawl'];
  const manifests = readdirSync(join(ui, 'themes')).map((name) => JSON.parse(readFileSync(join(ui, 'themes', name, 'theme.json'), 'utf8')));
  manifests.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  return manifests.flatMap((m) => Object.keys(m.schemes).map((scheme) => ({ theme: m.name, scheme, strict: m.name === 'crate' })));
}

const item = (toilProject, id) => `#/project/${toilProject}/item/${encodeURIComponent(id)}`;
export const ROUTES = [
  '#/',
  // The chart kit's gallery (#567): every chart form on a sample, with picture frames where a theme has them, then with Simple chart marks on.
  '#/chartkit',
  '#/chartkit?simple',
  '#/project/card-payments',
  '#/project/settlement',
  '#/project/checkout-web',
  // The sample team (generated by toil's own sampleTeam()): 146 items, sprints, releases, two squads and 16 pull requests, so the longest lists and the densest boards are held to the layout check too.
  '#/project/sample-team',
  '#/project/sample-team/board',
  // The Board grouped into swimlanes by epic and filtered by the shared bar (#567), and People with its teams and mix bars, by category and by fix version.
  '#/project/sample-team/board?group=parent:Epic',
  '#/project/sample-team/board?release=2.4&category=ktlo',
  '#/project/sample-team/dependencies',
  '#/project/sample-team/prs',
  '#/project/sample-team/people',
  '#/project/sample-team/people?mix=release',
  // Sorting work into categories (#566), now the Backlog's Sort section: its rows, the reclassify form open on an item's page, and the Classification editor on a Toil project's edit page.
  '#/project/sample-team/command-center/sort',
  item('sample-team', 'sample-jira:SHOP-26'),
  '#/settings/projects/sample-team/classification',
  // The charts are items on the Summary (#567), each a full page under it with a breadcrumb: Work mix by month and split by team, Releases, a drill list open over a chart, and a filtered view.
  '#/project/sample-team/summary/mix',
  '#/project/sample-team/summary/mix?split=team',
  '#/project/sample-team/summary/releases',
  '#/project/sample-team/summary/releases?items=release%7Cadded%7C2.4%7C-%7Cmeasure%3Ditems',
  '#/project/sample-team/summary/mix?release=2.4&category=ktlo',
  // The four more dashboards: Sprints (by what became of the work, then split by category), Where we're working, Flow and Explore (the default, a heatmap, small multiples), and a sprint's added items over its chart.
  '#/project/sample-team/summary/sprints',
  '#/project/sample-team/summary/sprints?split=category',
  '#/project/sample-team/summary/sprints?items=sprint%7Cadded%7CSprint%2025%7C-%7C-',
  '#/project/sample-team/summary/where',
  '#/project/sample-team/summary/flow',
  '#/project/sample-team/summary/explore',
  '#/project/sample-team/summary/explore?measure=items&split=label&across=component&top=0',
  '#/project/sample-team/summary/explore?measure=items&split=component&across=resolved%3Amonth&top=0&multiples=1',
  // A project that never read fix versions: the Releases dashboard says so rather than drawing zeros.
  '#/project/card-payments/summary/releases',
  '#/project/card-payments/summary/where',
  '#/project/card-payments/summary/mix',
  // An item's drawer (#494): beside the briefing from 1200px, over it below that, and over the Board, whose card key opens it.
  '#/project/card-payments?item=corp-jira%3APAY-101',
  '#/project/card-payments/board?item=corp-jira%3APAY-104',
  // How Analyze briefs a toil project (#494), with its prompt preview open among the details.
  '#/settings/projects/card-payments/analyze',
  // The toil project's own tabs (#394): the Board with its needs-attention flags, the longest titles' board, Dependencies, and the earlier briefings a step in from the Summary.
  // Dependencies carries the blocker Gantt and its table (#396): a three-item chain with failing checks, a one-link Azure DevOps chain, and a toil project with no blocker.
  '#/project/card-payments/board',
  '#/project/checkout-web/board',
  '#/project/card-payments/dependencies',
  '#/project/settlement/dependencies',
  '#/project/checkout-web/dependencies',
  '#/project/card-payments/summary/briefings',
  // The history of analyses (#395): one opened again, top-down, with its evidence folded and what changed since the one before.
  '#/project/card-payments/summary/briefings/sample-analysis-2',
  '#/project/checkout-web/prs',
  '#/project/card-payments/prs',
  '#/project/card-payments/job/review?target=github%3Aimagile%2Fpayments-web%2343',
  '#/project/card-payments/job/ship',
  '#/project/card-payments/job/diagram',
  '#/project/card-payments/job/release-notes',
  // The saved architecture diagram (#582), one step in from the Summary: its first view, and the containers view, drawn with a box opened for what it was read from.
  '#/project/card-payments/summary/diagram',
  '#/project/card-payments/summary/diagram/containers',
  // The People view (#292): mapped people with a suggested match, people plus agents and an unmapped account, a toilProject listing nobody, and the board filtered to one person.
  '#/project/card-payments/people',
  '#/project/checkout-web/people',
  '#/project/settlement/people',
  `#/project/card-payments/board/${encodeURIComponent('person:J. Smith')}`,
  // The readiness gate (#307): the Command Center with one ready item, with none, and with a ready GitHub feature; an item blocked by another.
  '#/project/card-payments/command-center',
  '#/project/settlement/command-center',
  '#/project/checkout-web/command-center',
  // The Backlog's other sections: the ticket rules a Toil project names and one that names none, and Hidden blockers.
  '#/project/card-payments/command-center/rules',
  '#/project/settlement/command-center/rules',
  '#/project/sample-team/command-center/hidden-blockers',
  item('card-payments', 'corp-jira:PAY-102'),
  // Refine checks first (the maintainer's call, 2026-12-15): a well-written story nobody checked yet, which Refine finds Ready with nothing to ask.
  item('sample-team', 'sample-jira:SHOP-134'),
  '#/project/card-payments/worklog',
  '#/project/card-payments/worklog/2026-10-12',
  '#/project/checkout-web/worklog/2026-10-11',
  // The stand-up (#345): since the last working day, with people, agents and unmapped accounts, and one day of another toil project named by one day in the URL, and a URL that names no day.
  '#/project/sample-team/standup',
  '#/project/card-payments/standup',
  '#/project/settlement/standup/2026-10-12',
  // The sprint's first day: the team line's sprint moves are long (the whole iteration path and who moved it), and a chip has to cut inside a phone's width (#644).
  '#/project/settlement/standup/2026-10-05',
  '#/project/checkout-web/standup/yesterday',
  item('card-payments', 'corp-jira:PAY-100'),
  item('settlement', 'corp-ado:2304'),
  // Ticket rules (#657): an item the scripted agent judged missed, with the other rules not applying.
  item('card-payments', 'corp-jira:PAY-103'),
  // Agent assignments (#293): one that needs you (a report, a question, proposals with diffs), one that failed at its time limit, one working.
  // An agent's work, in the board's drawer (#697): proposals to apply, a failure, a run in progress, a question, a plan, a branch with its diff.
  '#/project/card-payments/board?agent=sample-needsyou-0002',
  '#/project/card-payments/board?agent=sample-failed-0000004',
  '#/project/card-payments/board?agent=sample-working-0001',
  '#/project/card-payments/board?agent=sample-ask-000000006',
  '#/project/card-payments/board?agent=sample-plan-00000007',
  '#/project/card-payments/board?agent=sample-built-0000008',
  '#/settings/projects/card-payments/agents',
  '#/setup',
  '#/settings/connections',
  '#/settings/projects',
  '#/settings/rules',
  '#/settings/general',
  '#/settings/appearance',
  '#/settings/general/usage',
  '#/settings/agent',
];
export const WIDTHS = [375, 768, 1440];
/**
 * The views checked a second time with motion on (#419): where the theme's moments play (the toil project entrance and
 * its tabs, the previews of the splash, a loading screen and the sprint recap under Settings, Appearance). The full set
 * runs with reduced motion, which is also Theme motion off, so both are proven.
 */
export const MOTION_ROUTES = ['#/', '#/project/card-payments', '#/project/card-payments/board', '#/project/card-payments/prs', '#/settings/appearance'];

/**
 * The first run (#416): the Toil projects view on a home with no toil projects, which verify:ui opens under this
 * address so it gets the checklist's states and not the sample home's. The App reads it as the Toil projects view.
 */
export const FIRST_RUN_ROUTE = '#/?first-run';
/** What counts as a card. LAYOUT_CARDS widens it, to measure a build from before the Card primitive. */
const CARDS = process.env.LAYOUT_CARDS ?? '[data-card]';

/** Read once: the account the check runs as (personalNeedles, below). */
let PERSONAL_CACHE = null;
const personalOnce = () => (PERSONAL_CACHE ??= personalNeedles());

/**
 * What runs in the page: one pass over the layout, returning findings. It is
 * sent as source, so it may use only what the page has.
 */
function inspect(cards, headerFits) {
  const findings = [];
  const add = (kind, el, detail) => findings.push({ kind, at: el ? describe(el) : 'page', detail });
  function describe(el) {
    const parts = [];
    for (let e = el; e && e !== document.body && parts.length < 3; e = e.parentElement) {
      const cls = [...e.classList].filter((c) => !c.startsWith('react-aria')).slice(0, 2).join('.');
      parts.unshift(`${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ''}${cls ? `.${cls}` : ''}`);
    }
    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${parts.join(' > ')}${text ? ` "${text}"` : ''}`;
  }
  const shown = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  // Decoration (aria-hidden art, the HUD corners) and screen-reader-only text may sit anywhere.
  // So may anything inside a box clipped away for screen readers only (a stacked DataTable's header row).
  const clippedAway = new Map();
  const hiddenBox = (el) => {
    if (!el || el === document.body) return false;
    if (!clippedAway.has(el)) {
      const s = getComputedStyle(el);
      clippedAway.set(el, (s.clipPath !== 'none' || s.clip !== 'auto') && el.clientWidth <= 1 ? true : hiddenBox(el.parentElement));
    }
    return clippedAway.get(el);
  };
  const exempt = (el) => el.closest('svg, .sr-only, [aria-hidden="true"], [data-truncate] *') || hiddenBox(el);
  const clipsX = (el) => getComputedStyle(el).overflowX !== 'visible';

  // One page at a time: a second shell left in the document (an App that was remounted and not replaced) is two <main>s and two headers.
  const mains = document.querySelectorAll('main').length;
  if (mains !== 1) add('one-page', null, `the document holds ${mains} <main> elements`);
  const headers = document.querySelectorAll('header.app-header').length;
  if (headers > 1) add('one-page', null, `the document holds ${headers} app headers`);

  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth + 1) add('page-scroll', null, `the page is ${de.scrollWidth}px wide in a ${de.clientWidth}px window`);

  const all = [...document.body.querySelectorAll('*')].filter((el) => shown(el) && !exempt(el));
  for (const el of all) {
    if (el.matches('[data-scroller], [data-truncate], input, select, textarea, option, .react-flow, .react-flow *:not(.react-flow__node, .react-flow__node *)')) continue;
    const style = getComputedStyle(el);
    if (style.display === 'inline' || style.display === 'contents') continue;
    // Visually hidden (React Aria's hidden inputs): a 1px box, clipped on purpose.
    if (el.clientWidth <= 1 && el.clientHeight <= 1) continue;
    if (el.scrollWidth > el.clientWidth + 1) add('overflow', el, `content ${el.scrollWidth}px wide in a ${el.clientWidth}px box (overflow-x: ${style.overflowX})`);
  }

  // A cut declared truncation needs a way in that isn't hover (#649): its own focus stop, or a control around or inside it.
  const control = 'a[href], button, input, select, textarea, summary, [role="button"], [role="link"]';
  for (const el of document.querySelectorAll('[data-truncate]')) {
    if (!shown(el) || el.closest('svg, .sr-only, [aria-hidden="true"]') || hiddenBox(el)) continue;
    const cut = [el, ...el.querySelectorAll('*')].some((n) => n.scrollWidth > n.clientWidth + 1);
    if (cut && !(el.tabIndex >= 0 && el.hasAttribute('tabindex')) && !el.matches(control) && !el.closest(control) && !el.querySelector(control)) add('truncate-reach', el, 'cut, with its whole text only in a tooltip: no focus stop and no control a tap can reach');
  }

  for (const card of document.querySelectorAll(cards)) {
    if (!shown(card) || exempt(card)) continue;
    const c = card.getBoundingClientRect();
    for (const el of card.querySelectorAll('*')) {
      if (!shown(el) || exempt(el) || getComputedStyle(el).position === 'fixed') continue;
      // Inside a scroller or a clipping box, a child is meant to reach past the edge.
      let clipped = false;
      for (let p = el.parentElement; p && p !== card; p = p.parentElement) if (p.matches('[data-scroller]') || clipsX(p)) clipped = true;
      if (clipped) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      if (r.right > c.right + 1 || r.left < c.left - 1) add('escapes-card', el, `spans ${Math.round(r.left)}–${Math.round(r.right)}px; its card spans ${Math.round(c.left)}–${Math.round(c.right)}px`);
    }
  }

  for (const row of document.querySelectorAll('[data-one-row]')) {
    if (!shown(row)) continue;
    const kids = [...row.querySelectorAll(':scope > *, :scope > ul > li')].filter((k) => shown(k) && !exempt(k) && getComputedStyle(k).position !== 'absolute');
    const tops = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().top / 4)));
    const mids = kids.map((k) => { const r = k.getBoundingClientRect(); return r.top + r.height / 2; });
    if (tops.size > 1 && Math.max(...mids) - Math.min(...mids) > 12) add('wraps', row, `its items sit on ${tops.size} rows`);
  }

  // A tab bar that has to scroll gets (nearly) its whole row: a button beside it that leaves room for two tabs hides the rest.
  for (const row of document.querySelectorAll('[data-tabs-row]')) {
    if (!shown(row)) continue;
    const body = row.querySelector('[data-scroller]');
    if (!body || body.scrollWidth <= body.clientWidth + 1) continue;
    const rowW = row.getBoundingClientRect().width;
    const b = body.getBoundingClientRect();
    if (b.width < rowW * 0.9) add('tabs-squeezed', body, `the tabs scroll in ${Math.round(b.width)}px of a ${Math.round(rowW)}px row, the rest of it taken by a sibling`);
    for (const sib of row.querySelectorAll(':scope > *')) {
      if (sib.contains(body) || !shown(sib)) continue;
      const r = sib.getBoundingClientRect();
      if (r.left < b.right - 1 && r.right > b.left + 1 && r.top < b.bottom - 1 && r.bottom > b.top + 1) add('tabs-covered', sib, 'overlaps the tab bar');
    }
  }

  // The header folds into its Menu only when its row is full, and at 1440px every theme's row fits the sample's (#387).
  const menu = headerFits && [...document.querySelectorAll('header [data-menu-button]')].find(shown);
  if (menu && window.innerWidth >= 1440) add('folded', menu, `the header shows its Menu at ${window.innerWidth}px, where its full row fits`);

  for (const overlay of document.querySelectorAll('[data-backdrop]')) {
    if (!shown(overlay)) continue;
    const bg = getComputedStyle(overlay).backgroundColor;
    const alpha = /rgba?\(([^)]+)\)/.exec(bg)?.[1].split(/[ ,/]+/).filter(Boolean)[3];
    if (bg === 'transparent' || (alpha !== undefined && Number(alpha) < 0.3)) add('backdrop', overlay, `the backdrop is ${bg}, which doesn't dim the page`);
  }
  return findings;
}

/**
 * What would say on screen who is signed in to this machine (#653): the home
 * folder of the account running the check, in either slash, and the account
 * name as a home folder in a path (`/Users/<name>`, `/home/<name>`,
 * `C:\\Users\\<name>`), whatever the home is. The name elsewhere is not
 * looked for: it may also be a person's name, a login in a URL or a branch
 * prefix that the data rightly shows.
 * Read from the OS, not HOME, so a demo or scratch home doesn't hide it.
 */
export function personalNeedles(info = safeUserInfo(), home = homedir()) {
  const homes = [...new Set([info?.homedir, home].filter((h) => h && h.length > 3))];
  const name = info?.username && info.username.length > 1 ? info.username : null;
  return {
    texts: homes.flatMap((h) => [h.replace(/\\/g, '/'), h.replace(/\//g, '\\')]),
    segment: name ? `(^|[\\\\/])(Users|home)[\\\\/]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\\\/]|$)` : null,
  };
}

function safeUserInfo() {
  try {
    return userInfo();
  } catch {
    // An account with no entry in the password file has no name to leak, and no form to file about it.
    return null;
  }
}

/** Every place on the page's text or tooltips that names the account (personalNeedles). */
function personal(needles) {
  const findings = [];
  const re = needles.segment ? new RegExp(needles.segment, 'i') : null;
  const hit = (t) => needles.texts.some((n) => t.toLowerCase().includes(n.toLowerCase())) || (re !== null && re.test(t));
  const text = document.body.innerText ?? '';
  for (const line of text.split('\n')) if (hit(line)) findings.push({ kind: 'personal', at: 'page text', detail: `names this machine's account: "${line.trim().slice(0, 80)}"` });
  for (const el of document.querySelectorAll('[title], [aria-label]')) {
    for (const a of ['title', 'aria-label']) {
      const v = el.getAttribute(a);
      if (v && hit(v)) findings.push({ kind: 'personal', at: `${el.tagName.toLowerCase()}[${a}]`, detail: `names this machine's account: "${v.slice(0, 80)}"` });
    }
  }
  return findings;
}

/** With the page scrolled to its end, nothing fixed to the bottom may cover the last of the content. */
function covered() {
  const findings = [];
  const docks = [...document.querySelectorAll('body *')].filter((el) => getComputedStyle(el).position === 'fixed' && el.getClientRects().length > 0 && el.getBoundingClientRect().top > window.innerHeight / 2 && !el.closest('[aria-hidden="true"]'));
  if (!docks.length) return findings;
  window.scrollTo(0, document.documentElement.scrollHeight);
  const main = document.querySelector('main');
  for (const dock of docks) {
    const top = dock.getBoundingClientRect().top;
    let lowest = null;
    for (const el of main.querySelectorAll('*')) {
      if (dock.contains(el) || el.closest('.sr-only, [aria-hidden="true"]') || el.getClientRects().length === 0) continue;
      // Only what a person reads or presses counts, never a container's empty padding.
      const content = el.matches('img, svg, button, input, select, textarea, summary') || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!content) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && (!lowest || r.bottom > lowest.r.bottom)) lowest = { el, r };
    }
    if (lowest && lowest.r.bottom > top + 1) findings.push({ kind: 'covered', at: `${lowest.el.tagName.toLowerCase()} "${(lowest.el.textContent ?? '').trim().slice(0, 40)}"`, detail: `ends at ${Math.round(lowest.r.bottom)}px, under a fixed ${dock.tagName.toLowerCase()}.${[...dock.classList].join('.')} from ${Math.round(top)}px` });
  }
  window.scrollTo(0, 0);
  return findings;
}

/**
 * Resolves true once the layout has held still, or false after `ms`. Held still means two frames in a row with the same
 * signature and no animation that has an end still running, and, when `quiet` is set, no change to the signature for that
 * many milliseconds as well. The signature costs a few microseconds a frame: how many elements the page has (a menu opening,
 * a drawer mounting or leaving, a route rendering all change it), the document's and <main>'s size (a resize reflowing, a
 * <details> opening), and how many finite animations are running (a dialog fading in or out). It stands in for the fixed
 * sleeps that used to guess how long all of that takes, the way a change advisory board guesses how long a change will
 * take: generously, and the same every time. An animation loop (a drifting grid, a loader's motif) is left running on purpose.
 *
 * Two frames of stillness is enough after a route opens, a resize or a <details>, which reflow at once. After a state opens
 * or is undone, a placeholder that is waiting on an answer is just as still, so each state's setup waits for its own end
 * condition (`afterClick`, `untilThen`) and `quiet` (STATE_QUIET) is the backstop for what a setup missed.
 */
const STABLE = (ms = 3000, quiet = 0) => `(async () => {
  const sig = () => {
    const m = document.querySelector('main')?.getBoundingClientRect();
    const de = document.documentElement;
    const running = document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).length;
    return [document.body.getElementsByTagName('*').length, de.scrollWidth, de.scrollHeight, m ? Math.round(m.width) + 'x' + Math.round(m.height) : '', running].join('|');
  };
  // A frame, or 100ms if the page isn't painting (a hidden tab pauses rAF), so the deadline is always reached.
  const frame = () => new Promise((r) => { requestAnimationFrame(r); setTimeout(r, 100); });
  const deadline = Date.now() + ${ms};
  let last = sig();
  let same = 0;
  let changed = Date.now();
  while (Date.now() < deadline) {
    await frame();
    const now = sig();
    if (now !== last) changed = Date.now();
    same = now === last ? same + 1 : 0;
    last = now;
    if (same >= 2 && now.endsWith('|0') && Date.now() - changed >= ${quiet}) return true;
  }
  return false;
})()`;

/** How long a state's layout must have been quiet before it is checked: the backstop behind each setup's own end condition. */
const STATE_QUIET = 150;

/** Waits until the view has its heading and nothing is still loading, its fonts are in, and its layout has settled. */
const SETTLED = `new Promise((resolve) => {
  const started = Date.now();
  const done = () => document.querySelector('main h1') && !document.querySelector('main .skin-loading, main [data-loading]') && !/Drawing the graph|Reading /.test(document.querySelector('main')?.textContent ?? '');
  const tick = () => (done() || Date.now() - started > 15000 ? document.fonts.ready.then(() => resolve()) : setTimeout(tick, 50));
  tick();
}).then(() => ${STABLE()})`;

/**
 * Clicks every shown element matching the selector (and text, a regex
 * source), once one shows: it waits up to `wait` ms for the first, so a
 * menu still opening can't read as nothing to open (#289). Resolves with how
 * many it clicked; 0 means none showed in time.
 */
const clickAll = (selector, text, wait = 5000) => `(async () => {
  const deadline = Date.now() + ${wait};
  for (;;) {
    const els = [...document.querySelectorAll(${JSON.stringify(selector)})].filter((b) => ${text ? `${text}.test(b.textContent ?? '')` : 'true'} && b.getClientRects().length);
    if (els.length || Date.now() > deadline) {
      for (const b of els) b.click();
      return els.length;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
})()`;

/**
 * Clicks like `clickAll`, then waits for what the click opens to be there and finished loading: the element `selector`
 * names exists and shows no loading placeholder (a skin's loading screen, `data-loading`, or "Reading …" / "Drawing the
 * graph" text). Without it a dialog that fetches on open is checked as its placeholder. Resolves with the click count, 0
 * when nothing was clicked, or a sentence when the click worked and the thing never finished.
 */
const afterClick = (click, selector, ms = 5000) => `(async () => {
  const n = await ${click};
  if (!n) return n;
  const loaded = () => { const e = document.querySelector(${JSON.stringify(selector)}); return !!e && !e.querySelector('.skin-loading, [data-loading]') && !/Drawing the graph|Reading /.test(e.textContent ?? ''); };
  const deadline = Date.now() + ${ms};
  while (!loaded() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  return loaded() ? n : 'clicked, but ${selector} was not there and loaded within ${ms / 1000}s';
})()`;

/** Clicks like `clickAll`, then waits until `condition` (an expression in the page) holds: the end of what the click started. Resolves with the click count, or a sentence naming `what` when it never held. */
const clickUntil = (click, condition, what, ms = 5000) => `(async () => {
  const n = await ${click};
  if (!n) return n;
  const deadline = Date.now() + ${ms};
  while (!(${condition}) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  return (${condition}) ? n : '${what} was still not done after ${ms / 1000}s';
})()`;

/**
 * Opens the compact header's Menu unless the item is already showing, then
 * clicks the item once it shows. -1 when there is no Menu button to press.
 */
const inMenu = (selector) => `(async () => {
  const shown = () => [...document.querySelectorAll(${JSON.stringify(selector)})].some((b) => b.getClientRects().length);
  if (!shown() && !(await ${clickAll('[data-menu-button]')})) return -1;
  return await ${clickAll(selector)};
})()`;

/**
 * Resolves once every animation with an end has ended (up to 2s), so a check with motion on never reads a
 * colour or a box halfway through a fade (#419). Loops (a drifting grid, a loader's motif) are left running.
 */
const ANIMATIONS_DONE = `Promise.race([Promise.all(document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))), new Promise((r) => setTimeout(r, 2000))])`;

/** Polls `expression` in the page every 50ms until it is truthy or `ms` pass; resolves with its last value. */
const until = (page, expression, ms = 5000) =>
  page.evaluate(`(async () => { const deadline = Date.now() + ${ms}; for (;;) { const v = (${expression}); if (v || Date.now() > deadline) return v; await new Promise((r) => setTimeout(r, 50)); } })()`);

const OPEN_DIALOGS = `document.querySelectorAll('[role="dialog"]').length`;

/**
 * Closes any menu or dialog an earlier state left open, as a person would:
 * focus inside it, Escape, and wait until it has gone. On a slow runner an
 * earlier undo's Escape can land before the overlay has focus, and an open
 * one holds focus inside itself and covers the page (#404). Resolves with
 * the label of one still open after three tries, or '' when none is.
 */
async function closeOverlays(page) {
  for (let i = 0, open; i < 3 && (open = await page.evaluate(OPEN_DIALOGS)) > 0; i++) {
    await page.evaluate(`(() => { const d = [...document.querySelectorAll('[role="dialog"]')].at(-1); (d.querySelector('a, button, input, [tabindex]') ?? d).focus(); })()`);
    await page.key('Escape');
    await until(page, `${OPEN_DIALOGS} < ${open}`, 2000);
  }
  return page.evaluate(`(() => { const d = [...document.querySelectorAll('[role="dialog"]')].at(-1); return d ? (d.getAttribute('aria-label') ?? d.className) || 'a dialog' : ''; })()`);
}

/** The states each view is checked in, beyond how it opens. */
function states(route, width, sample = true) {
  const out = [];
  // The app's own breakpoint (COMPACT_HEADER in src/App.tsx): below it, the header is the Menu button.
  // The button toggles, so this state first closes any overlay an earlier width left open: its own click would close a leftover Menu, not open it (#486).
  const compact = width < 1024;
  if (compact) out.push({ name: 'menu', clearOverlays: true, setup: afterClick(clickAll('[data-menu-button]'), '.nav-menu__dialog'), undo: 'Escape' });
  // Feedback is in the header's Help menu, or in its Menu when the header folds, which it does below 1024px or when its row is full.
  if (route === '#/') {
    const folded = `[...document.querySelectorAll('[data-menu-button]')].some((b) => b.getClientRects().length)`;
    const openFeedback = `(async () => { if (${folded}) return await ${inMenu('button.feedback-open')}; if (!(await ${clickAll('[data-help-link]')})) return 0; return (await ${clickAll('[data-feedback-open]')}) || 'Help has no Feedback'; })()`;
    out.push({ name: 'feedback', clearOverlays: true, setup: afterClick(openFeedback, '.feedback-dialog'), undo: 'Escape' });
  }
  // The command palette and the shortcuts sheet (#416): open, with an item search typed, and the sheet. Ctrl+K and ? are
  // dispatched, with Meta too, so the same press opens it on a Mac; a second Ctrl+K closes the palette if Escape only cleared it.
  // The checklist itself, in place of the empty view: three steps, and the sample-data command beside them.
  if (route === FIRST_RUN_ROUTE) out.push({ name: 'first-run', setup: `(async () => { const deadline = Date.now() + 5000; while (!document.querySelector('[data-first-run]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const steps = document.querySelectorAll('[data-first-run] .first-run__step').length; return steps === 3 ? 1 : steps ? 'the first-run checklist has ' + steps + ' steps, not 3' : 'no first-run checklist on a home with no Toil projects'; })()` });
  if (route === '#/' || route === FIRST_RUN_ROUTE || route === '#/project/card-payments/board' || route === '#/settings/connections') {
    const toggle = `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, metaKey: true, bubbles: true }))`;
    const openPalette = `(async () => { ${toggle}; const deadline = Date.now() + 5000; while (!document.querySelector('[data-palette-item]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[data-palette-item]') ? 1 : 0; })()`;
    const closePalette = `(() => { if (document.querySelector('[data-palette]')) ${toggle}; })()`;
    out.push({ name: 'palette', clearOverlays: true, setup: openPalette, undo: 'Escape', undoJs: closePalette });
    const typed = `(async () => { if (!(await ${openPalette})) return 0; const i = document.querySelector('[data-palette-input]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'e'); i.dispatchEvent(new Event('input', { bubbles: true })); const deadline = Date.now() + 5000; while (!document.querySelector('[data-palette-item="items"]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[data-palette-item="items"]') ? 1 : 'typed e, and no item came up'; })()`;
    if (route === '#/' || route === '#/project/card-payments/board') out.push({ name: 'palette-search', clearOverlays: true, setup: typed, undoJs: closePalette });
    const sheet = `(async () => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true })); const deadline = Date.now() + 5000; while (!document.querySelector('[data-shortcuts]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[data-shortcuts]') ? 1 : 0; })()`;
    if (route === '#/' || route === FIRST_RUN_ROUTE) out.push({ name: 'shortcuts', clearOverlays: true, setup: sheet, undo: 'Escape', undoJs: clickAll('[data-shortcuts-close]', null, 0) });
  }
  // The bell and What's new (#417): the bell's list open at every width, from the bell while something is unread, else from
  // Help, Notifications (the bell shows only then), and What's new opened from Help, which is inside the Menu on a narrow
  // screen. The list shows the latest releases when nothing is new.
  if (route === '#/' || route === '#/project/card-payments') {
    const waitSel = (sel) => `(async () => { const deadline = Date.now() + 5000; while (!document.querySelector(${JSON.stringify(sel)}) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector(${JSON.stringify(sel)}) ? 1 : 0; })()`;
    const bell = `[...document.querySelectorAll('[data-bell]')].some((b) => b.getClientRects().length)`;
    out.push({ name: 'bell', clearOverlays: true, setup: `(async () => { if (${bell}) { if (!(await ${clickAll('[data-bell]')})) return 0; } else { if ((await ${inMenu('[data-help-link]')}) < 1) return 0; if (!(await ${clickAll('[data-notifications-open]')})) return 'Help has no Notifications'; } return (await ${waitSel('[data-bell-list]')}) || 'the notification list never opened'; })()`, undo: 'Escape' });
    if (route === '#/') out.push({ name: 'whats-new', clearOverlays: true, setup: `(async () => { if ((await ${inMenu('[data-help-link]')}) < 1) return 0; if (!(await ${clickAll('[data-whats-new-open]')})) return 'Help has no What\\'s new'; return await ${waitSel('[data-whats-new]')}; })()`, undo: 'Escape', undoJs: clickAll('[data-whats-new-close]', null, 0) });
  }
  // Help (#346), checked before the Ask states so no overlay of theirs is still closing: the first (i) on the page with its tooltip showing, as a keyboard user who
  // tabbed to it sees it, and pressed, with its popover and Read more link open. On the views with the most of them, at every width.
  if (route === '#/project/card-payments' || route === '#/settings/connections' || route === '#/settings/appearance' || route === '#/project/card-payments/people') {
    const first = `[...document.querySelectorAll('main [data-help]')].find((b) => b.getClientRects().length)`;
    const waitFor = (sel) => `(async () => { const deadline = Date.now() + 5000; while (!document.querySelector(${JSON.stringify(sel)}) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector(${JSON.stringify(sel)}) ? 1 : 0; })()`;
    // A real Tab first (`key`), so React Aria reads the focus that follows as a keyboard user's: it ignores keys a
    // script dispatches, and Escape would let a dialog closed earlier hand its focus back. Focus is tried up to three
    // times, in case something still closing takes it back anyway.
    // When the tooltip doesn't open, the state says where focus was and what was open, rather than the generic line.
    out.push({ name: 'help-tooltip', clearOverlays: true, key: 'Tab', setup: `(async () => { const b = ${first}; if (!b) return 0; b.scrollIntoView({ block: 'center' }); let seen = 0, scrolls = 0; const count = () => scrolls++; addEventListener('scroll', count, true); const watch = new MutationObserver(() => { if (document.querySelector('.help-tooltip')) seen++; }); watch.observe(document.body, { childList: true, subtree: true }); try { for (let i = 0; i < 3; i++) { b.blur(); b.focus(); const deadline = Date.now() + 2000; while (!document.querySelector('.help-tooltip') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); if (document.querySelector('.help-tooltip') && document.activeElement === b) return 1; } } finally { watch.disconnect(); removeEventListener('scroll', count, true); } const a = document.activeElement; return 'no tooltip after three focuses: focus on ' + (a ? a.tagName.toLowerCase() + (a.className ? '.' + String(a.className).split(' ').join('.') : '') + ' ' + (a.getAttribute('aria-label') ?? '') : 'nothing') + ', tooltip seen ' + seen + ' time(s), ' + scrolls + ' scroll event(s), ' + document.querySelectorAll('[role=dialog]').length + ' dialog(s) open'; })()`, undo: 'Escape', undoJs: 'document.activeElement?.blur()' });
    out.push({ name: 'help-popover', clearOverlays: true, setup: `(async () => { const b = ${first}; if (!b) return 0; b.scrollIntoView({ block: 'center' }); b.click(); return await ${waitFor('.help-popover [data-read-more]')}; })()`, undo: 'Escape' });
  }
  // The setup guide (#561): the sample's scripted guide is ready, so the Tools step has it beside it (open, from 1000px) or folded below (below it),
  // then with an answer showing and a refused token notice, each reached through Start and the AI agent step. Back twice undoes it.
  if (route === '#/setup') {
    // Welcome's Start, then the AI agent step, whose Next stays off until one is chosen (a ready agent is picked when it is off), then Next shows the Tools step and its guide.
    const toTools = `(async () => { await ${clickAll('[data-setup-next]')}; const next = () => [...document.querySelectorAll('[data-setup-next]')].find((b) => b.getClientRects().length); const deadline = Date.now() + 5000; while (!document.querySelector('[data-setup-helpers]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); if (next()?.disabled) { const pick = document.querySelector('[data-setup-helpers] input[type=radio]:not([disabled])'); if (!pick) return 'the AI agent step offers no agent that is ready, so the Tools step and its guide cannot be reached'; pick.click(); while (next()?.disabled && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); } await ${clickAll('[data-setup-next]')}; while (!document.querySelector('[data-guide]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[data-guide]') ? 1 : 'the Tools step showed no guide'; })()`;
    const openFold = `(async () => { const f = document.querySelector('[data-guide-fold] summary'); if (f && !f.parentElement.open) f.click(); return 1; })()`;
    const back = `(async () => { await ${clickAll('[data-setup-back]')}; await ${clickAll('[data-setup-back]')}; return 1; })()`;
    out.push({ name: 'guide', setup: `(async () => { const n = await ${toTools}; if (n !== 1) return n; await ${openFold}; return n; })()`, undoJs: back });
    out.push({ name: 'guide-answered', setup: `(async () => { const n = await ${toTools}; if (n !== 1) return n; await ${openFold}; await ${clickAll('[data-guide-starter]', null, 5000)}; const deadline = Date.now() + 5000; while (!(document.querySelector('[data-guide-log] .guide__turn p:not(.guide__question):not([role=status])') && !document.querySelector('[data-guide-log] .guide__turn [role=status]')) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[data-guide-log] .guide__turn') ? 1 : 'the guide showed no answer'; })()`, undoJs: back });
    const token = ['gh', 'p_', '0'.repeat(34), 'AB'].join('');
    out.push({ name: 'guide-refused', setup: `(async () => { const n = await ${toTools}; if (n !== 1) return n; await ${openFold}; const t = document.querySelector('[data-guide-input]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, 'my token is ${token}'); t.dispatchEvent(new Event('input', { bubbles: true })); await ${clickAll('.guide__ask button[type=submit]:not([disabled])')}; return document.querySelector('[data-guide-refused]') ? 1 : 'no refusal notice'; })()`, undoJs: back });
  }
  // Show and Hide are items in each card's menu now, not buttons on the card.
  // A chart's menu open (Ask, Copy for AI, Export), and Explore's Save to Charts form open (#567).
  // card-payments has no releases, so its Releases page is the empty state and has no chart menu to open.
  if (/\/summary\/(mix|releases|sprints|where|flow|explore)/.test(route) && !route.includes('items=') && route !== '#/project/card-payments/summary/releases') out.push({ name: 'chart-menu', setup: `(async () => { const t = document.querySelector('[data-chart-panel] .card-menu__trigger'); if (!t) return 0; t.click(); const deadline = Date.now() + 5000; while (!document.querySelector('[role="menu"]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[role="menu"]') ? 1 : 'the chart menu did not open'; })()`, undo: 'Escape' });
  if (/\/summary\/explore$/.test(route)) out.push({ name: 'save-open', setup: clickAll('[data-explore-save] > button'), undoJs: clickAll('[data-explore-save] > button', null, 0) });
  const menuItem = (label) => `(async () => { const deadline = Date.now() + 5000; let n = 0; for (const t of [...document.querySelectorAll('.conn-card .card-menu__trigger')].filter((b) => b.getClientRects().length)) { t.click(); let item; while (!(item = [...document.querySelectorAll('[role="menuitem"]')].find((i) => (i.textContent ?? '').trim() === ${JSON.stringify(label)})) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); if (item) { item.click(); n++; } else document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); while (document.querySelector('[role="menu"]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); } return n; })()`;
  if (route === '#/settings/projects') out.push({ name: 'shown', setup: menuItem('Show details'), undoJs: menuItem('Hide details') });
  // Set up this repo (#333): the sample's plan, with its table, check problems and the form for the missing connection.
  if (route === '#/settings/projects') {
    const plan = `document.querySelector('[aria-labelledby="repo-setup"] .shown')`;
    // The form's button is aria-busy, and says Checking…, until the plan or the failure is in.
    out.push({ name: 'repo-setup', setup: `(async () => { const n = await ${clickUntil(clickAll('form.change button', '/^Check this repo$/'), "!document.querySelector('form.change button[aria-busy]')", 'the repo check')}; ${plan}?.scrollIntoView({ block: 'start' }); return n; })()`, undoJs: 'window.scrollTo(0, 0)' });
  }
  // The focused Ask view (#343), opened from the bar, and the two popovers in its strip: the (i) (#283) and the
  // agent switcher (#344). Each is closed with Escape, then the view with its Close button.
  const openAsk = `await ${clickAll('[data-ask-bar]')};`;
  const closeAsk = clickAll('[data-ask-close]');
  if (/^#\/project\/[^/]+$/.test(route)) {
    // The page stays open from one width to the next, so the chat may already hold the answer an earlier width asked
    // for: then its questions are the Suggestions button instead of the guided start.
    const ready = `document.querySelector('.ask-focus [data-guided-start], .ask-focus [data-ask-suggestions]')`;
    out.push({ name: 'ask-open', setup: `(async () => { ${openAsk} const deadline = Date.now() + 5000; while (!${ready} && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return ${ready} ? 1 : 0; })()`, undoJs: closeAsk });
    out.push({ name: 'ask-info', setup: `(async () => { ${openAsk} return await ${afterClick(clickAll('[data-ask-info]'), '.help-popover__dialog')}; })()`, undo: 'Escape', undoJs: closeAsk });
    out.push({ name: 'ask-switcher', setup: `(async () => { ${openAsk} return await ${afterClick(clickAll('[data-agent-switch]'), '.agent-switch__dialog')}; })()`, undo: 'Escape', undoJs: closeAsk });
  }
  // The readiness gate (#307): an item's workflow read live, and the Command Center's verdict filter open. Only
  // the sample's Jira and Azure DevOps items are pressed: a GitHub issue has no read to make, and a done item none either.
  if (/\/item\/corp-(jira|ado)%3A/.test(route)) out.push({ name: 'workflow-live', setup: clickUntil(clickAll('.readiness-live button', '/Check the workflow live|Read the workflow again/'), "(() => { const b = document.querySelector('.readiness-live button'); return b && !b.disabled && !/Reading the workflow/.test(b.textContent ?? ''); })()", 'the live workflow read') });
  // Tickets filters through one bar (#657): the verdict is a tile, every other dimension the filter bar's Add filter, held open here.
  if (/\/command-center$/.test(route)) out.push({ name: 'items-filter', setup: afterClick(clickAll('[data-filter-add]'), '.filter-popover__dialog'), undo: 'Escape' });
  // Find items to refine and Label to refine (the maintainer's call, 2026-12-15), on the sample's Toil project with an item
  // not checked yet. The sample's server keeps the verdicts across widths and themes, so a later pass finds nothing left to check: no button, only
  // the funnel's Checked line, which is the screen as it stands then.
  if (sample && route === '#/project/card-payments/command-center') {
    const found = `(() => /^(Checked|Nothing new)/.test(document.querySelector('[data-find-refine-status]')?.textContent ?? ''))()`;
    out.push({ name: 'find-to-refine', setup: `(async () => { const b = document.querySelector('[data-find-refine-button]:not([disabled])'); if (!b) return document.querySelector('[data-find-refine], [data-funnel]') ? 1 : 0; b.click(); const deadline = Date.now() + 8000; while (!${found} && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return ${found} ? 1 : 'Find items to refine never said what it found'; })()` });
    out.push({ name: 'label-all', setup: afterClick(clickAll('[data-label-all]'), '[role="dialog"] [data-label-step]'), undo: 'Escape' });
  }
  // An answered question (#295): its usage footer, and the chat's running total and context meter in the pane's head.
  // Then, once a question has its answer, the Suggestions menu the starters fold into (#343).
  // Analyze (#343) on the next toil project: its pulse check, pressed in the bar, in the focused view.
  // Done means the new turn is in the view, the Stop button gone and its usage shown inside its "how sure" fold (#552; the chat's own total waits for a second answer, since one answer's usage is the chat's); the closed view holds no turns, so they're counted from the bar.
  const answered = (press) => `(async () => { const asked = Number(/(\\d+) questions? in this chat/.exec(document.querySelector('.ask-bar')?.textContent ?? '')?.[1] ?? 0); if (!(await ${press})) return 0; const done = () => { const turns = document.querySelectorAll('.ask-focus .turn'); return turns.length > asked && !document.querySelector('[data-ask-stop]') && turns[turns.length - 1].querySelector('[data-how-sure] [data-usage-footer]') && (turns.length < 2 || document.querySelector('[data-chat-usage]')) && document.querySelector('[data-ask-status]'); }; const deadline = Date.now() + 15000; while (!done() && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return done() ? 1 : 0; })()`;
  if (route === '#/project/card-payments') {
    const firstQuestion = `(async () => { ${openAsk} const deadline = Date.now() + 5000; while (!document.querySelector('.ask-focus [data-question], [data-ask-suggestions]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const chip = document.querySelector('.ask-focus [data-question="finish"]'); if (chip) return (chip.click(), 1); if (!(await ${clickAll('[data-ask-suggestions]')})) return 0; return await ${clickAll('[role="menuitem"]:first-child')}; })()`;
    out.push({ name: 'answered', setup: answered(firstQuestion), undoJs: closeAsk });
    out.push({ name: 'ask-suggestions', setup: `(async () => { ${openAsk} return await ${clickAll('[data-ask-suggestions]')}; })()`, undo: 'Escape', undoJs: closeAsk });
  }
  // Analyze is the guided start's first question (#552), or the same words in the Suggestions menu once the chat has begun.
  const briefing = `(async () => { ${openAsk} const deadline = Date.now() + 5000; while (!document.querySelector('.ask-focus [data-question], [data-ask-suggestions]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const q = document.querySelector('.ask-focus [data-question="briefing"]'); if (q) return (q.click(), 1); if (!(await ${clickAll('[data-ask-suggestions]')})) return 0; return await ${clickAll('[role="menuitem"]', '/^Give me the full briefing/')}; })()`;
  if (route === '#/project/settlement') out.push({ name: 'analyzed', setup: answered(briefing), undoJs: closeAsk });
  // The Assign dialog from an item's page (#293).
  // Escape alone can leave it open on a slow runner (focus not yet inside it), which then holds focus through every
  // state at the next width; its own Cancel or Close closes it for certain.
  const closeAssign = clickAll('[role="dialog"] button', '/^(Cancel|Close)$/', 0);
  // The Classify view's states (#566): How it's doing open, the AI agent's answers beside the rows, the approval card with every change, and the tune result with its scores.
  if (route === '#/project/sample-team/command-center/sort') {
    const until = (sel) => `(async () => { const deadline = Date.now() + 8000; while (!document.querySelector(${JSON.stringify(sel)}) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector(${JSON.stringify(sel)}) ? 1 : 'no ' + ${JSON.stringify(sel)}; })()`;
    const openDoing = `(async () => { const deadline = Date.now() + 8000; while (!document.querySelector('[data-how-its-doing]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const d = document.querySelector('[data-how-its-doing]'); if (!d) return 0; d.open = true; return 1; })()`;
    // Asking changes nothing in the ledger, so every width and theme can ask again. Accepting does (a pick is recorded in the person's ledger, which the sample server keeps for its whole run), so no state accepts: a later width would find nothing left to ask about. The card shows the changes the sample's ledger already has waiting.
    const asked = `(async () => { if (!document.querySelector('[data-proposal], [data-asked]')) { if (!(await ${clickAll('[data-ask-agent]:not([disabled])', null, 8000)})) return 'the Ask button never came on'; } return await ${until('[data-proposal], [data-asked]')}; })()`;
    out.push({ clearOverlays: true, name: 'doing-open', setup: openDoing, undoJs: `(() => { const d = document.querySelector('[data-how-its-doing]'); if (d) d.open = false; })()` });
    out.push({ clearOverlays: true, name: 'agent-answers', setup: asked });
    out.push({ clearOverlays: true, name: 'apply-card', setup: `(async () => { const n = await ${asked}; if (n !== 1) return n; if (document.querySelector('[data-apply] [data-change]')) return 1; if (!(await ${clickAll('[data-review-apply]:not([disabled])', null, 5000)})) return 'the Review and apply button never came on'; return await ${until('[data-apply] [data-change]')}; })()` });
    out.push({ clearOverlays: true, name: 'tune-result', setup: `(async () => { await ${openDoing}; if (!(await ${clickAll('[data-improve]')})) return 'no Improve button'; return await ${until('[data-tune]')}; })()` });
  }
  // The reclassify form from an item's chip, and the editor's parts open with a blank rule added.
  if (/\/item\/sample-jira%3ASHOP-26$/.test(route)) out.push({ name: 'reclassify-open', setup: `(async () => { if (!(await ${clickAll('button.cat-chip--button')})) return 0; const deadline = Date.now() + 5000; while (!document.querySelector('[data-reclassify-form]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[data-reclassify-form]') ? 1 : 'the form did not open'; })()`, undo: 'Escape' });
  // The sample's own Toil project: on real data that route names a Toil project the home doesn't have, so there is no editor to open.
  if (sample && route === '#/settings/projects/sample-team/classification') out.push({ name: 'editor-open', setup: `(async () => { const group = document.querySelector('[data-edit-group="classification"]'); if (group && !group.open) group.querySelector('summary')?.click(); const deadline = Date.now() + 15000; while (!document.querySelector('[data-classification-editor]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const e = document.querySelector('[data-classification-editor]'); if (!e) return 0; e.querySelectorAll('details').forEach((d) => (d.open = true)); const add = e.querySelector('[data-add-rule]'); if (add) add.click(); return 1; })()` });
  if (route.includes('/item/')) out.push({ name: 'assign-open', setup: afterClick(clickAll('[data-assign-open]'), '.assign-form'), undo: 'Escape', undoJs: closeAssign });
  // Refine on an item that meets the ticket rules ends as Ready with nothing to ask. Its own Refine button goes once it
  // reads Ready, so a later width starts the same Refine from Send to AI agent.
  if (sample && /\/item\/sample-jira%3ASHOP-134$/.test(route))
    out.push({ name: 'refine-ready', clearOverlays: true, setup: `(async () => { const wait = async (sel) => { const deadline = Date.now() + 5000; while (!document.querySelector(sel) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector(sel); }; const own = document.querySelector('[data-refine-open]'); if (own) own.click(); else { const send = document.querySelector('[data-assign-open]'); if (!send) return 0; send.click(); const r = await wait('.assign-form input[type=radio][value=refine]'); if (!r) return 'Send to AI agent offered no Refine'; r.click(); } const start = await wait('[data-assign-start]:not([disabled])'); if (!start) return 'the start screen had no Start'; start.click(); return (await wait('[data-refine-ready]')) ? 1 : 'Refine never said the item is Ready'; })()`, undoJs: clickAll('[data-refine-ready-done]', null, 0) });
  // The Agents panel (#394, #552) is closed at every width until its button is pressed: a drawer below 1200px (SIDEBAR_WIDE in
  // src/views/ToilProjectShell.tsx), a column beside the view from there up, which the same button closes again.
  const sidebarWide = width >= 1200;
  const closeDrawer = `(async () => { await ${clickAll('[data-agents-close]', null, 0)}; const open = document.querySelector('[data-agents-open][aria-expanded="true"]'); if (open) open.click(); return 1; })()`;
  // The toil project's frame (#394): the Agents drawer open below 1200px, the toil project switcher, and a metric's full chart from the Overview.
  if (/^#\/project\/[^/]+$/.test(route)) out.push({ name: sidebarWide ? 'agents-panel' : 'agents-drawer', setup: afterClick(clickAll('[data-agents-open]'), sidebarWide ? '[data-agents-open][aria-expanded="true"]' : '.agents-drawer__dialog'), undo: 'Escape', undoJs: closeDrawer });
  // The switcher is in the header beside the brand (src/components/project-switcher.tsx), from 1024px; below it the same list is links inside the header's Menu, which the menu state opens.
  // The numbers live inside the full briefing, closed behind its toggle (Overview.tsx), so a state that needs one opens the briefing first and closes it again.
  const openBriefing = `(async () => { const t = document.querySelector('[data-full-toggle]'); if (t && t.getAttribute('aria-expanded') !== 'true') await ${afterClick(clickAll('[data-full-toggle]'), '#full-briefing-body:not([hidden])')}; return 1; })()`;
  const closeBriefing = `(async () => { await ${clickAll('[data-chart-close]', null, 0)}; const t = document.querySelector('[data-full-toggle][aria-expanded="true"]'); if (t) t.click(); return 1; })()`;
  if (/^#\/project\/[^/]+$/.test(route)) out.push({ name: 'full-briefing', setup: afterClick(clickAll('[data-full-toggle]'), '#full-briefing-body:not([hidden])'), undoJs: closeBriefing });
  if (route === '#/project/card-payments') {
    if (!compact) out.push({ name: 'toil-project-switch', setup: afterClick(clickAll('[data-toil-project-switch]'), '[role="menu"]'), undo: 'Escape' });
    for (const m of ['burnup', 'pr-wait']) out.push({ name: `chart-${m}`, setup: `(async () => { await ${openBriefing}; return await ${afterClick(clickAll(`[data-metric="${m}"]`), '.chart-dialog')}; })()`, undo: 'Escape', undoJs: closeBriefing });
  }
  // The numbers, split (#567): a metric's modal with a Split by chosen, which draws the pivot beside the figures table.
  if (route === '#/project/sample-team') {
    const split = (metric, option) => `(async () => { await ${openBriefing}; if (!(await ${clickAll(`[data-metric="${metric}"]`)})) return 0; if (!(await ${clickAll('[data-picker="Split by"] button')})) return 'no Split by menu'; if (!(await ${clickAll('[role="option"]', `/^${option}$/`)})) return 'no ${option} option'; const deadline = Date.now() + 5000; while (!document.querySelector('.chart-dialog figure.ck-chart') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('.chart-dialog figure.ck-chart') ? 1 : 'the split drew no chart'; })()`;
    out.push({ name: 'split-cycle-by-component', setup: split('cycle', 'Component'), undo: 'Escape', undoJs: closeBriefing });
    out.push({ name: 'split-aging-by-team', setup: split('aging', 'Team'), undo: 'Escape', undoJs: closeBriefing });
  }
  // The history (#395), set open rather than clicked, since the check has already opened every <details> once: an entry's what-changed opened; an analysis with its evidence unfolded, and a citation chip's detail as a keyboard user who tabbed to it sees it.
  if (/\/summary\/briefings$/.test(route)) out.push({ name: 'what-changed', undoJs: 'window.scrollTo(0, 0)', setup: `(() => { const d = [...document.querySelectorAll('details.analysis__changes')]; for (const x of d) x.open = true; d[0]?.scrollIntoView({ block: 'start' }); return d.length; })()` });
  if (/\/summary\/briefings\/[^/]+$/.test(route)) {
    // A real agent's briefing may legitimately have no evidence paragraphs (a Codex run can), and a state that opens nothing is a problem, so only the sample (whose analysis always has some) is held to it.
    out.push({ name: 'evidence-open', undoJs: 'window.scrollTo(0, 0)', setup: `(() => { const d = [...document.querySelectorAll('details.analysis-evidence')]; for (const x of d) x.open = true; d[0]?.scrollIntoView({ block: 'start' }); return d.length || ${sample ? 0 : 1}; })()` });
    const chip = `[...document.querySelectorAll('main .cite-link')].find((c) => c.getClientRects().length)`;
    out.push({ name: 'cite-tooltip', clearOverlays: true, key: 'Tab', setup: `(async () => { const c = ${chip}; if (!c) return 0; c.scrollIntoView({ block: 'center' }); for (let i = 0; i < 3; i++) { c.blur(); c.focus(); const deadline = Date.now() + 2000; while (!document.querySelector('.cite-tooltip') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); if (document.querySelector('.cite-tooltip')) return 1; } return 'no tooltip after three focuses on the first citation chip'; })()`, undo: 'Escape', undoJs: 'document.activeElement?.blur()' });
  }
  // A box pressed, which opens its detail beside the picture or below it: what it was read from, as plain text.
  if (sample && /\/card-payments\/summary\/diagram\/containers$/.test(route)) out.push({ name: 'box-detail', undoJs: 'window.scrollTo(0, 0)', setup: `(async () => { const deadline = Date.now() + 5000; while (!document.querySelector('[data-c4-box="worker"]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const b = document.querySelector('[data-c4-box="worker"]'); if (!b) return 0; b.dispatchEvent(new MouseEvent('click', { bubbles: true })); await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[data-diagram-detail]') ? 1 : 0; })()` });
  if (route === '#/project/card-payments/board') out.push({ name: 'attention-only', setup: clickAll('[data-attention-only]'), undoJs: clickAll('[data-attention-only]') });
  // A failing command's recent audit lines, opened under it in Usage, under Settings, General, Advanced (#309).
  // Real data may genuinely have no failed command, and a state that opens nothing is a problem, so only the sample (which always has some) is held to it.
  if (sample && route === '#/settings/general/usage') out.push({ name: 'audit-lines', setup: clickUntil(clickAll('[data-usage-lines]', '/Show recent failures/'), "!document.querySelector('main .skin-loading, main [data-loading]')", 'the recent failures read'), undoJs: clickAll('[data-usage-lines]', '/Hide recent failures/') });
  // The person's instructions are on the Agent page as it opens; the full prompt opens under them (#283).
  // The worklog (#308): a day rebuilt, which says how it compared, and an earlier month in the calendar.
  if (/\/worklog\/\d{4}-\d{2}-\d{2}$/.test(route)) out.push({ name: 'rebuilt', setup: clickUntil(clickAll('[data-worklog-rebuild]'), "!document.querySelector('[data-worklog-rebuild]')?.disabled", 'the rebuild') });
  // The stand-up (#345): the agent's write-up shown, with the fact lines it names marked in the report.
  // Every cut text opened in place, as a tap or a keyboard focus opens it (#649): wrapped to its full length, it must still fit its row, and grow its box rather than spill past it. At 375px, where the sample's stand-up is sure to cut some.
  if (route === '#/project/sample-team/standup' && width === 375) out.push({ name: 'truncations-open', setup: `(() => { const cut = [...document.querySelectorAll('[data-truncate]')].filter((el) => el.getClientRects().length && [el, ...el.querySelectorAll('*')].some((n) => n.scrollWidth > n.clientWidth + 1)); for (const el of cut) el.setAttribute('data-open', ''); if (!cut.length) return 'no text on the stand-up was cut, so opening one checks nothing'; const spill = cut.find((el) => [el, ...el.querySelectorAll('*')].some((n) => n.clientHeight > 1 && n.scrollHeight > n.clientHeight + 1)); return spill ? 'an opened text spills past its box: ' + (spill.textContent ?? '').trim().slice(0, 60) : cut.length; })()`, undoJs: `document.querySelectorAll('[data-truncate][data-open]').forEach((el) => el.removeAttribute('data-open'))` });
  if (/\/worklog\/standup/.test(route)) out.push({ name: 'written-up', setup: clickUntil(clickAll('[data-standup-writeup]'), "!document.querySelector('[data-standup-writeup]')?.disabled", 'the write-up') });
  // Changing the month reads the calendar again, so its buttons are gone until the read is back: each click waits for the
  // calendar, or the next width's state looks for a button on a "Reading the calendar" placeholder (slow on real data).
  if (/\/worklog$/.test(route)) {
    const calendarBack = "document.querySelector('.calendar-nav') && !document.querySelector('main .skin-loading, main [data-loading]')";
    out.push({ name: 'previous-month', setup: clickUntil(clickAll('.calendar-nav button', '/Previous month/'), calendarBack, 'the earlier month'), undoJs: clickUntil(clickAll('.calendar-nav button', '/Next month/'), calendarBack, 'the later month') });
  }
  // Every Toil project card's menu says Edit, which opens its name and description as a form in the card (#561, EditDetails); all of them are opened at once, for the longest the cards get.
  // The project page has no inline form (its Edit is a link to Settings), and the sources page it names is a view of its own.
  if (route === '#/') out.push({ name: 'editing', setup: `(async () => { const shown = () => [...document.querySelectorAll('[data-card-menu]')].filter((b) => b.getClientRects().length); const deadline = Date.now() + 5000; while (!shown().length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); let n = 0; for (const t of shown()) { t.click(); let edit; while (!(edit = [...document.querySelectorAll('[role="menuitem"]')].find((i) => (i.textContent ?? '').trim() === 'Edit')) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); if (!edit) break; edit.click(); while (document.querySelector('[role="menu"]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); n++; } return n; })()`, undoJs: "document.querySelectorAll('.edit-field').forEach((i) => i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))" });
  // Theme moments (#419), from their previews under Settings, General: a loading screen as the theme draws it, the
  // launch splash, and the sprint recap card, the largest moment. The recap is decoration, hidden from screen readers,
  // so it is shown to the check (aria-hidden lifted) for its layout and axe. With Theme motion off (the reduced-motion
  // pass) the splash and moments don't play, and their buttons say so by being disabled: that state checks the page as it is.
  if (route === '#/settings/appearance') {
    // Each preview is an entry in one menu: the menu is opened, then the entry pressed, as a person would.
    const pick = (entry) => `(async () => { const open = await ${clickAll('[data-preview-menu]')}; if (!open) return 'no preview menu button'; const deadline = Date.now() + 5000; while (!document.querySelector('[role="menu"]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const item = document.querySelector(${JSON.stringify(`[data-preview="${entry}"]`)}); if (!item) { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return document.querySelector('[role="menu"] [data-preview="loader"]') ? 'none' : 0; } if (item.getAttribute('aria-disabled') === 'true') { item.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 'disabled'; } item.click(); return 'pressed'; })()`;
    out.push({ name: 'loading-screen', setup: `(async () => { const how = await ${pick('loader')}; if (how !== 'pressed') return how || 0; const deadline = Date.now() + 5000; while (!document.querySelector('[data-moment-preview] [data-loading] [role="status"]') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('[data-moment-preview] [data-loading] [role="status"]') ? 1 : 'the loading screen preview opened with no progress status'; })()`, undo: 'Escape', undoJs: clickAll('[data-preview-close]', null, 0) });
    // A theme with no splash has no entry for it, and with Theme motion off the splash and moments are disabled: each checks the page as it is.
    const played = (entry, shown) => `(async () => { const how = await ${pick(entry)}; if (how === 'none' || how === 'disabled') return 1; if (how !== 'pressed') return how || 0; const deadline = Date.now() + 5000; while (!document.querySelector(${JSON.stringify(shown)}) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const el = document.querySelector(${JSON.stringify(shown)}); if (!el) return 'pressed the ${entry} preview and nothing showed'; el.removeAttribute('aria-hidden'); return 1; })()`;
    out.push({ name: 'splash', setup: played('splash', '.splash'), undo: 'Escape' });
    out.push({ name: 'sprint-recap', setup: played('sprint-ended', '[data-moment="sprint-ended"]'), undo: 'Escape' });
  }
  if (route === '#/settings/agent') out.push({ name: 'full-prompt', setup: clickUntil(clickAll('[data-full-prompt]', '/Show the full prompt/'), "document.querySelector('.full-prompt__text')", 'the full prompt'), undoJs: clickAll('[data-full-prompt]', '/Hide the full prompt/') });
  // Install (#344): the dialog with the exact npm command, before anything runs, for the first SDK missing. On a
  // machine with every SDK installed there is no Install to press, which counts only when the status card says so.
  if (route === '#/settings/agent') out.push({ name: 'install-dialog', setup: `(async () => { const rows = () => document.querySelectorAll('.adapter-status__row, .helper-row[data-adapter]'); const deadline = Date.now() + 5000; while (!rows().length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); const press = document.querySelector('[data-install]'); if (!press) return rows().length > 0 && [...rows()].every((r) => r.dataset.state === 'ready') ? 1 : 0; press.click(); while (!document.querySelector('.install-command') && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50)); return document.querySelector('.install-command') ? 1 : 0; })()`, undo: 'Escape' });
  return out;
}

/**
 * Where to drag on the board (#393): the last card of the first column that
 * has one, scrolled to the upper part of the screen, out of the edge where
 * dnd-kit scrolls the page, and the next column, whose heading is just below
 * or beside it. Null when the view has no board with two columns to drag
 * between.
 */
function dragPlan() {
  const cols = [...document.querySelectorAll('.board .column')];
  // A card that can't move isn't draggable (canMove in src/model/board.ts), so only a movable one can be picked up.
  const movable = (c) => c.querySelectorAll('li.card .card-grip:not([data-immovable])');
  if (cols.length < 2) return { skip: 'no board with two columns to drag between' };
  const from = cols.findIndex((c, i) => i < cols.length - 1 && movable(c).length);
  if (from < 0) return { skip: 'no card on the board can be moved (each is immovable: ' + (document.querySelectorAll('.board li.card .card-grip[data-immovable]').length) + ' immovable card(s))' };
  const grips = movable(cols[from]);
  const grip = grips[grips.length - 1];
  const r0 = grip.getBoundingClientRect();
  window.scrollBy(0, r0.top - window.innerHeight * 0.3);
  const r = grip.getBoundingClientRect();
  const to = cols[from + 1].getBoundingClientRect();
  return {
    item: grip.dataset.item,
    target: cols[from + 1].querySelector('h3').id,
    x: Math.round(r.left + r.width / 2),
    y: Math.round(r.top + r.height / 2),
    tx: Math.round(to.left + to.width / 2),
    // Level with the card when the columns sit side by side; just under the heading when they stack. Never in the edge that scrolls.
    ty: Math.round(Math.min(Math.max(r.top + r.height / 2, to.top + 40, window.innerHeight * 0.25), to.bottom - 20, window.innerHeight * 0.7)),
  };
}

/** Mid-drag: the copy that follows the pointer, and whether the pointer is on it; the card itself, still in its column. */
function dragMid(item, tx, ty) {
  const overlay = document.querySelector('[data-drag-overlay]');
  const r = overlay?.getBoundingClientRect();
  const card = document.querySelector(`.card-grip[data-item="${CSS.escape(item)}"]`)?.closest('li.card');
  return {
    overlay: Boolean(overlay),
    underPointer: Boolean(r && tx >= r.left && tx <= r.right && ty >= r.top && ty <= r.bottom),
    verdict: overlay?.querySelector('[data-drop-verdict]')?.textContent ?? null,
    placeholder: Boolean(card?.classList.contains('card--dragging')),
  };
}

/** What is at (x, y) on the page, when it isn't the grip of `item`: '' when it is. */
function hitTest(item, x, y) {
  const el = document.elementFromPoint(x, y);
  if (el?.closest('.card-grip')?.dataset.item === item) return '';
  if (!el) return 'nothing';
  const label = el.closest('[aria-label]')?.getAttribute('aria-label');
  return `${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}${label ? ` in "${label}"` : ''}`;
}

/**
 * Drags a card to the next column with real input and checks what a person
 * sees on the way and after. Resolves with problems, as strings; the dropped
 * state's layout and axe findings come back as `findings` and `violations`.
 *
 * Every step waits on what it needs, never on a fixed time (#404): no menu
 * or dialog left open over the board, the card's grip under the pointer, the
 * card picked up, the copy under the pointer, the ghost in the column.
 */
async function dragCheck(page, width, shoot, inspectDropped, sample) {
  const none = { findings: [], violations: [] };
  // A menu an earlier state's Escape missed would take the press and close itself instead of the card moving.
  const open = await closeOverlays(page);
  if (open) return { problems: [`before the drag, "${open}" was still open after three Escapes, covering the board`], ...none };
  const plan = await page.evaluate(`(${dragPlan})()`);
  // The sample's board always has a card that moves, so there it is a problem. On real data every card may be immovable
  // (a GitHub issue that isn't on a project board has no Status to set): then the drag is skipped, and said so in the report.
  if (plan.skip) return sample || !/^no card on the board can be moved/.test(plan.skip) ? { problems: [plan.skip], ...none } : { problems: [], skipped: plan.skip, ...none };
  const blocked = await page.evaluate(`(${hitTest})(${JSON.stringify(plan.item)}, ${plan.x}, ${plan.y})`);
  if (blocked) return { problems: [`before the drag, the card's grip at ${plan.x},${plan.y} is under ${blocked}, so a press there can't pick it up`], ...none };
  const settle = (ms) => page.evaluate(`new Promise((r) => setTimeout(r, ${ms}))`);
  const touch = width < 768;
  const problems = [];
  const steps = 12;
  const placeholder = `(${dragMid})(${JSON.stringify(plan.item)}, 0, 0).placeholder`;
  if (touch) {
    await page.touchscreen(true);
    await page.touch('start', plan.x, plan.y);
    // The hold that picks a card up by touch (TOUCH_HOLD in src/views/Board.tsx): the finger stays still until it has.
    if (!(await until(page, placeholder))) {
      await page.touch('end', plan.x, plan.y);
      await page.touchscreen(false);
      return { problems: [`a finger held on the card's grip at ${plan.x},${plan.y} didn't pick it up within 5s`], ...none };
    }
  } else {
    await page.mouse('move', plan.x, plan.y);
    await page.mouse('down', plan.x, plan.y);
  }
  for (let i = 1; i <= steps; i++) {
    const x = Math.round(plan.x + ((plan.tx - plan.x) * i) / steps);
    const y = Math.round(plan.y + ((plan.ty - plan.y) * i) / steps);
    await (touch ? page.touch('move', x, y) : page.mouse('move', x, y));
    // A hand's pace, not a wait for anything: what the drag must show is waited for below.
    await settle(16);
  }
  const midNow = `(${dragMid})(${JSON.stringify(plan.item)}, ${plan.tx}, ${plan.ty})`;
  await until(page, `(() => { const m = ${midNow}; return m.overlay && m.underPointer && m.placeholder && /^(Drop to propose: |Needs a project board)/.test(m.verdict ?? ''); })()`);
  const mid = await page.evaluate(midNow);
  await shoot('drag-mid');
  if (!mid.overlay) problems.push('mid-drag, no copy of the card followed the pointer within 5s');
  else if (!mid.underPointer) problems.push(`mid-drag, the copy of the card wasn't under the pointer at ${plan.tx},${plan.ty} within 5s`);
  if (mid.overlay && !/^(Drop to propose: |Needs a project board)/.test(mid.verdict ?? '')) problems.push(`mid-drag over the next column, the copy says "${mid.verdict}" instead of what a drop would propose`);
  if (!mid.placeholder) problems.push('mid-drag, the card left no placeholder in its column within 5s');
  await (touch ? page.touch('end', plan.tx, plan.ty) : page.mouse('up', plan.tx, plan.ty));
  if (touch) await page.touchscreen(false);
  // Where a command could make the move, a ghost of the card in the target column; where none could (a GitHub issue's In progress with no
  // project board), no ghost at all and one notice saying what is wrong and what to do, with the card still where it was.
  const outcome = await until(page, `(() => { const g = document.querySelector('[data-proposed-ghost]'); if (g) return g.closest('.column')?.querySelector('h3')?.id ?? ''; return document.querySelector('[data-board-notice="blocked"]') ? 'blocked' : null; })()`);
  if (outcome === 'blocked') {
    const notice = await page.evaluate(`(() => { const n = document.querySelector('[data-board-notice="blocked"]'); return { reason: n?.querySelector('[data-blocked-reason]')?.textContent?.trim() ?? '', next: n?.querySelector('[data-blocked-next]')?.textContent?.trim() ?? '', ghost: Boolean(document.querySelector('[data-proposed-ghost]')), home: Boolean(document.querySelector('.card-grip[data-item="' + CSS.escape(${JSON.stringify(plan.item)}) + '"]')) }; })()`);
    if (!notice.reason || !notice.next) problems.push('after the drop, the notice for a move nothing could make did not say what is wrong and what to do');
    if (notice.ghost) problems.push('after the drop, a move nothing could make left a proposed ghost in the target column');
    if (!notice.home) problems.push('after the drop, the card that could not move was not on the board');
    await shoot('drag-dropped');
    await page.evaluate(ANIMATIONS_DONE);
    const blockedLayout = await inspectDropped();
    // Dismiss, so the next width starts from the board as it opened.
    const dismissed = await page.evaluate(`(async () => { const deadline = Date.now() + 5000; for (;;) { const b = document.querySelector('[data-board-notice="blocked"] button'); if (!b) return true; b.click(); if (Date.now() > deadline) return false; await new Promise((r) => setTimeout(r, 50)); } })()`);
    if (!dismissed) problems.push('after Dismiss was pressed for 5s, the notice was still on the board');
    return { problems, ...blockedLayout };
  }
  const ghost = outcome;
  if (ghost === null) problems.push('after the drop, no proposed ghost of the card showed on the board within 5s');
  else if (ghost !== plan.target) problems.push(`after the drop, the proposed ghost is in ${ghost || 'no column'}, not ${plan.target}`);
  // The tidied proposal says in one line why it was not applied (here, the sample can't write), and keeps its command a step further in.
  const why = await page.evaluate(`(() => document.querySelector('[data-proposal-why]')?.textContent?.trim() ?? '')()`);
  if (ghost !== null && !why) problems.push('after the drop, the proposal card had no line saying why the move was not applied');
  // In the sample the ghost says in plain words that nothing is saved and offers Undo only: nobody can apply a move there.
  if (ghost !== null) {
    const note = await page.evaluate(`(() => { const g = document.querySelector('[data-proposed-ghost]'); return { note: g?.querySelector('[data-ghost-note]')?.textContent?.trim() ?? '', howTo: Boolean([...(g?.querySelectorAll('button') ?? [])].find((b) => /^How to apply/.test(b.getAttribute('aria-label') ?? ''))) }; })()`);
    if (note.note !== "Sample data: this move isn't saved.") problems.push(`after the drop, the sample's ghost said "${note.note}", not that the move isn't saved`);
    if (note.howTo) problems.push('after the drop, the sample\'s ghost offered "How to apply", which nobody can do in the sample');
  }
  await shoot('drag-dropped');
  await page.evaluate(ANIMATIONS_DONE);
  const dropped = ghost === null ? none : await inspectDropped();
  // Undo, so the next width starts from the board as it opened. For 50ms after a drop dnd-kit stops every click on
  // the page (the one a pointerup would make), so Undo is pressed until the ghost has gone, not once.
  const undone = await page.evaluate(`(async () => { const deadline = Date.now() + 5000; for (;;) { const b = [...document.querySelectorAll('[data-proposed-ghost] button')].find((x) => /^Undo/.test(x.getAttribute('aria-label') ?? '')); if (!b) return !document.querySelector('[data-proposed-ghost]'); if (Date.now() > deadline) return false; b.click(); await new Promise((r) => setTimeout(r, 100)); } })()`);
  if (!undone) problems.push('after Undo was pressed for 5s, the proposed ghost was still on the board');
  return { problems, ...dropped };
}

async function axeRun(page, source) {
  const has = await page.evaluate('typeof window.axe');
  if (has !== 'object') await page.evaluate(`${source}\n;true`);
  return page.evaluate(`axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, rules: { 'label-content-name-mismatch': { enabled: true } }, resultTypes: ['violations'] }).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target.join(' ')) })))`);
}

/**
 * How many theme schemes run at once, each in its own Chrome: LAYOUT_WORKERS, or one per core. One per core stays the
 * default on purpose. With the fixed sleeps gone (STABLE) a scheme is CPU-bound, not waiting, and oversubscribing
 * does not pay: eight schemes on a 4-core affinity ran 8 workers in 122s against 149s for 4, but starved the
 * "answered" state's 15s wait for a streamed answer in every scheme, which is a failed run. Faster and red is
 * what a status report calls "on time, off scope". Set LAYOUT_WORKERS to try other numbers.
 */
export function layoutWorkers(runs) {
  const asked = Number(process.env.LAYOUT_WORKERS);
  const want = Number.isInteger(asked) && asked > 0 ? asked : availableParallelism();
  return Math.max(1, Math.min(want, runs.length));
}

const INCLUDE_TESTS = 'the smoke takes --include-tests layout, layout:k/N with 1 <= k <= N (such as layout:3/8) or none';

/**
 * Reads the smoke's arguments: nothing or `--include-tests layout` for the whole layout check, `--include-tests
 * layout:k/N` for shard k of N (CI's Linux layout matrix, 1-based), `--include-tests none` for no layout check (CI's
 * Windows, macOS and Node 26 jobs). The install, gate, live and wipe checks run whichever it says. Anything else is
 * an error saying what it takes, never a quiet run of everything.
 */
export function parseIncludeTests(argv) {
  if (argv.length === 0) return { layout: true, shard: null };
  const [flag, value, ...rest] = argv;
  if (flag !== '--include-tests' || value === undefined || rest.length) throw new Error(`${INCLUDE_TESTS}, not ${JSON.stringify(argv.join(' '))}.`);
  if (value === 'none') return { layout: false, shard: null };
  if (value === 'layout') return { layout: true, shard: null };
  const m = /^layout:(\d+)\/(\d+)$/.exec(value);
  const index = m ? Number(m[1]) : 0;
  const count = m ? Number(m[2]) : 0;
  if (!m || count < 1 || index < 1 || index > count) throw new Error(`${INCLUDE_TESTS}, not ${JSON.stringify(value)}.`);
  return { layout: true, shard: { index, count } };
}

/**
 * The part of the check one shard runs. A unit is one theme scheme on one view, counted in `runs` × `routes` order, and
 * unit i belongs to shard (i mod N) + 1, the way the root parity suite's shards claim their work: no list of themes or
 * views is kept anywhere, so a new one lands in a shard by existing. Returns the runs with any unit in the shard, each
 * carrying its own `routes`; with no shard, the runs as given. Splitting by unit rather than by theme keeps the shards
 * even, since a theme is nine minutes of work and a view a few seconds.
 */
export function shardRuns(runs, routes, shard) {
  if (!shard) return runs;
  let unit = 0;
  return runs
    .map((run) => ({ ...run, routes: routes.filter(() => unit++ % shard.count === shard.index - 1) }))
    .filter((run) => run.routes.length);
}

/**
 * Runs the check. `urlFor(theme, scheme, route)` is the address of one view
 * in one theme. Resolves with the problems that fail the run, the report-only
 * axe findings, and a count of what was checked.
 *
 * The theme schemes are shared among `workers` headless Chromes, so they run
 * side by side (#376): one after another took 16 to 18 minutes of a CI job.
 * Each scheme's findings are kept apart and joined in scheme order, so the
 * report reads the same however many workers ran.
 *
 * A run may carry its own `routes` (shardRuns), which it checks instead of `routes`.
 * `shotsFor(run)` says which schemes are shot into `shots` (all, unless set), so a caller can mix strict and other schemes in one call.
 * `sample` (on unless set false) says the data is the sample's, whose states always have something to open; real data may not (see `states`).
 * `headerFits` (on unless set false) fails a header folded into its Menu at
 * 1440px or wider; it's for the sample data, whose rows are known to fit.
 */
export async function checkLayout({ urlFor, runs = themeRuns(), routes = ROUTES, widths = WIDTHS, shots = null, shotsFor = () => true, motion = 'reduce', log = () => {}, workers = layoutWorkers(runs), headerFits = true, sample = true }) {
  const chrome = findChrome();
  if (!chrome) throw new Error('The layout check needs Chrome, Edge or Chromium, and found none. Install one, or set CHROME_PATH to it.');
  const axeSource = readFileSync(createRequire(join(ui, 'package.json')).resolve('axe-core/axe.min.js'), 'utf8');
  if (shots) mkdirSync(shots, { recursive: true });
  const results = new Array(runs.length);
  let next = 0;
  // The first failure stops the hand-out, and every worker closes its Chrome before it is rethrown,
  // so none is left running against a server the caller is about to stop.
  let failed = null;
  const worker = async () => {
    let browser = null;
    try {
      browser = await openBrowser(chrome);
      await browser.page.media([{ name: 'prefers-reduced-motion', value: motion }]);
      while (!failed && next < runs.length) {
        const i = next++;
        results[i] = await checkRun({ page: browser.page, run: runs[i], urlFor, routes, widths, shots: shotsFor(runs[i]) ? shots : null, axeSource, log, headerFits, sample });
      }
    } catch (e) {
      failed ??= e;
    } finally {
      await browser?.close();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(workers, runs.length)) }, worker));
  if (failed) throw failed;
  return {
    problems: results.flatMap((r) => r.problems),
    reported: results.flatMap((r) => r.reported),
    checked: results.reduce((n, r) => n + r.checked, 0),
  };
}

/** One theme scheme, every route and width, in one Chrome tab. */
async function checkRun({ page, run, urlFor, routes, widths, shots, axeSource, log, headerFits, sample }) {
  const problems = [];
  const reported = [];
  let checked = 0;
  const shoot = async (name) => shots && writeFileSync(join(shots, `${name}.png`), await page.screenshot());
  const label = `${run.theme} ${run.scheme}`;
  for (const route of run.routes ?? routes) {
    await page.size(widths[0]);
    await page.goto(urlFor(run.theme, run.scheme, route));
    if (!(await page.evaluate(SETTLED))) problems.push(`${label} ${route}: the layout was still changing 3s after the view had its heading`);
    const applied = await page.evaluate('document.documentElement.dataset.theme');
    if (applied !== run.theme) problems.push(`${label} ${route}: the page showed the ${applied} theme instead`);
    for (const width of widths) {
      await page.size(width);
      const where = `${label} ${route} at ${width}px`;
      // The resize has reflowed, and whatever the app does on a resize has rendered, once the layout holds still.
      if (!(await page.evaluate(STABLE()))) problems.push(`${where}: the layout was still changing 3s after the window was resized`);
      await page.evaluate(ANIMATIONS_DONE);
      const slug = `${run.theme}-${run.scheme}__${route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'}__${width}`;
      const record = (state, findings) => {
        for (const f of findings) problems.push(`${where}${state ? ` (${state})` : ''}: ${f.kind} at ${f.at}: ${f.detail}`);
      };
      await shoot(slug);
      // Every <details> open, since long values hide inside them.
      await page.evaluate(`document.querySelectorAll('details').forEach((d) => (d.open = true))`);
      if (!(await page.evaluate(STABLE()))) problems.push(`${where}: the layout was still changing 3s after every <details> was opened`);
      record('', await page.evaluate(`(${inspect})(${JSON.stringify(CARDS)}, ${headerFits})`));
      record('', await page.evaluate(`(${covered})()`));
      record('', await page.evaluate(`(${personal})(${JSON.stringify(personalOnce())})`));
      checked++;
      const violations = await axeRun(page, axeSource);
      for (const v of violations) {
        const line = `${where}: axe ${v.id} (${v.impact}) at ${v.nodes.slice(0, 3).join(', ')}${v.nodes.length > 3 ? ` and ${v.nodes.length - 3} more` : ''}`;
        (run.strict ? problems : reported).push(line);
      }
      // The board dragged with real input (#393), from the view as it opened.
      // On the Board tab (#394), where the board now lives.
      if (/^#\/project\/[^/]+\/board$/.test(route)) {
        const drag = await dragCheck(page, width, (name) => shoot(`${slug}__${name}`), async () => ({
          findings: await page.evaluate(`(${inspect})(${JSON.stringify(CARDS)}, ${headerFits})`),
          violations: run.strict ? await axeRun(page, axeSource) : [],
        }), sample);
        for (const p of drag.problems) problems.push(`${where} (drag): ${p}`);
        if (drag.skipped) reported.push(`${where}: skipped the board drag, ${drag.skipped}`);
        record('drag-dropped', drag.findings);
        for (const v of drag.violations) problems.push(`${where} (drag-dropped): axe ${v.id} (${v.impact}) at ${v.nodes.slice(0, 3).join(', ')}`);
        await page.evaluate('window.scrollTo(0, 0)');
        checked++;
      }
      for (const state of states(route, width, sample)) {
        // A state that opens nothing checks nothing, so it's a problem, never a quiet pass. clickAll waits for
        // its element to show, and an item in the compact header's Menu is looked for once the Menu is open (#289).
        // A state that needs focus (`clearOverlays`) first closes any menu or dialog an earlier state left open.
        if (state.clearOverlays) await closeOverlays(page);
        if (state.key) await page.key(state.key);
        const opened = await page.evaluate(state.setup);
        if (opened === -1) problems.push(`${where} (${state.name}): no Menu button to open`);
        else if (!opened) problems.push(`${where} (${state.name}): nothing to open; no element matching the selector showed within 5s`);
        // A state may say why it opened nothing, as text, rather than leave the generic line.
        else if (typeof opened === 'string') problems.push(`${where} (${state.name}): ${opened}`);
        if (!(await page.evaluate(STABLE(3000, STATE_QUIET)))) problems.push(`${where} (${state.name}): the layout was still changing 3s after the state opened`);
        await page.evaluate(ANIMATIONS_DONE);
        await shoot(`${slug}__${state.name}`);
        record(state.name, await page.evaluate(`(${inspect})(${JSON.stringify(CARDS)}, ${headerFits})`));
        record(state.name, await page.evaluate(`(${personal})(${JSON.stringify(personalOnce())})`));
        // An open sheet covers the page on purpose, like a dialog; only the page's own states must clear the dock.
        if (state.name === 'shown') record(state.name, await page.evaluate(`(${covered})()`));
        const stateViolations = run.strict && state.name !== 'shown' ? await axeRun(page, axeSource) : [];
        for (const v of stateViolations) problems.push(`${where} (${state.name}): axe ${v.id} (${v.impact}) at ${v.nodes.slice(0, 3).join(', ')}`);
        checked++;
        if (state.undo) await page.key(state.undo);
        if (state.undoJs) await page.evaluate(state.undoJs);
        if (!(await page.evaluate(STABLE(3000, STATE_QUIET)))) problems.push(`${where} (${state.name}): the layout was still changing 3s after the state was undone`);
      }
      if (page.errors.length) problems.push(`${where}: the page threw ${page.errors.splice(0).join('; ')}`);
    }
    log(`${label} ${route}: ${problems.length} problem(s) so far`);
  }
  return { problems, reported, checked };
}

// Run by hand: node scripts/layout-check.mjs --base <url> ...
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const many = (flag) => args.flatMap((a, i) => (args[i - 1] === flag ? [a] : []));
  const one = (flag) => many(flag)[0];
  const base = one('--base');
  if (!base) {
    console.error('Usage: node scripts/layout-check.mjs --base <url> [--theme <name>] [--route <hash>] [--width <px>] [--font <pair id>] [--motion full] [--shots <dir>] [--json <file>]');
    process.exit(2);
  }
  const themes = many('--theme');
  const runs = themeRuns().filter((r) => !themes.length || themes.includes(r.theme) || themes.includes(`${r.theme}-${r.scheme}`));
  const routes = many('--route').length ? many('--route') : ROUTES;
  const widths = many('--width').length ? many('--width').map(Number) : WIDTHS;
  const urlFor = (theme, scheme, route) => {
    const u = new URL(base);
    u.searchParams.set('theme', theme);
    u.searchParams.set('scheme', scheme);
    // Themed wording is off by default; on here, so the theme's longer lines are held to the layout too.
    u.searchParams.set('wording', 'on');
    // A type pairing from Settings, Font (src/fonts.ts), to prove a wider face still fits (ui/docs/themes.md, Fonts).
    if (one('--font')) u.searchParams.set('font', one('--font'));
    u.hash = route;
    return u.href;
  };
  const motion = one('--motion') === 'full' ? 'no-preference' : 'reduce';
  const result = await checkLayout({ urlFor, runs, routes, widths, motion, shots: one('--shots') ?? null, log: (l) => console.error(l) });
  for (const r of result.reported) console.log(`report-only: ${r}`);
  for (const p of result.problems) console.log(`problem: ${p}`);
  if (one('--json')) writeFileSync(one('--json'), JSON.stringify(result, null, 2));
  console.log(`layout check: ${result.checked} views and states checked, ${result.problems.length} problem(s), ${result.reported.length} report-only axe finding(s)`);
  process.exitCode = result.problems.length ? 1 : 0;
}
