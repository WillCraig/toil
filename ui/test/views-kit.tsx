/**
 * What every views-*.test.tsx shares: the fixture-backed App, its routes, axe
 * and the small finders (#206, #579). views.test.tsx was one file of 2,184
 * lines and two minutes; the worker pool does not read minutes, it reads files.
 * The split is its Form 27-B: one file per sitting of the committee, and the
 * committee is now allowed to sit at the same time.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { expect } from 'vitest';
import { App } from '../src/App.tsx';
import { type Agent } from '../src/agent.ts';
import { scriptedAgent } from '../src/fixtures/agent.ts';
import { FIXTURE_NOW, fixtureExecute } from '../src/fixtures/execute.ts';
import type { Execute } from '../src/toil.ts';
import type { ConfigApi } from '../src/config.ts';
import { fixtureConfig } from '../src/fixtures/config.ts';
import type { AgentSettingsPanelProps } from '../src/agent-settings.tsx';
import { fixtureWorklog } from '../src/fixtures/worklog.ts';
import type { WorklogApi } from '../src/worklog.ts';
import type { AnalysesApi } from '../src/analyses.ts';
import { fixtureAnalyses } from '../src/fixtures/analyses.ts';
import type { RulesApi } from '../src/rules.ts';
import type { AssignmentsApi } from '../src/assign/model.ts';
import type { ClassifyApi } from '../src/classify-api.ts';

const JIRA_STATUS = {
  todo: { name: 'To Do', statusCategory: { key: 'new', name: 'To Do' } },
};
/** The sample's Jira search with one issue in another status: PAY-101, card-payments' one ready item, is In Progress there, so nothing is left to start (#721). */
export const withStatus = (key: string, status: keyof typeof JIRA_STATUS, base: Execute = fixtureExecute().execute): Execute => async (command, input, options) => {
  const e = await base(command, input, options);
  if (command !== 'jira issue search' || !e.ok) return e;
  const data = e.data as { issues: Array<{ key: string; fields: Record<string, unknown> }> };
  return { ...e, data: { ...data, issues: data.issues.map((i) => (i.key === key ? { ...i, fields: { ...i.fields, status: { ...(i.fields.status as object), ...JIRA_STATUS[status] } } } : i)) } };
};

export const item = (toilProject: string, id: string) => `#/project/${toilProject}/item/${encodeURIComponent(id)}`;
export const ROUTES = ['#/', '#/project/sample-team', '#/project/sample-team/board', '#/project/sample-team/dependencies', '#/project/sample-team/prs', '#/project/sample-team/people', '#/project/sample-team/command-center', '#/project/sample-team/command-center/sort', '#/project/sample-team/command-center/hidden-blockers', '#/project/card-payments/command-center/rules', '#/project/card-payments', '#/project/card-payments/board', '#/project/card-payments/dependencies', '#/project/card-payments/summary/briefings', '#/project/card-payments/summary/briefings/sample-analysis-2', '#/project/settlement', '#/project/checkout-web', '#/project/checkout-web/prs', '#/project/card-payments/prs', '#/project/checkout-web/people', '#/project/card-payments/people', '#/project/settlement/people', '#/project/card-payments/board/person%3AJ.%20Smith', '#/project/card-payments/worklog', '#/project/checkout-web/worklog/2026-10-12', item('card-payments', 'corp-jira:PAY-101'), '#/project/card-payments/command-center', '#/project/settlement/command-center', '#/settings', '#/settings/projects', '#/settings/general', '#/settings/general/usage', '#/settings/agent'];

export async function open(hash: string, { preview = true, execute = fixtureExecute().execute, agent = scriptedAgent(), config = fixtureConfig(), agentSettings, worklog = fixtureWorklog(), analyses = fixtureAnalyses(), rules, assignments, classify }: { preview?: boolean; execute?: Execute; agent?: Agent; config?: ConfigApi; agentSettings?: AgentSettingsPanelProps; worklog?: WorklogApi | null; analyses?: AnalysesApi | null; rules?: RulesApi; assignments?: AssignmentsApi; classify?: ClassifyApi } = {}) {
  window.location.hash = hash;
  const view = render(<App execute={execute} agent={agent} config={config} now={FIXTURE_NOW} preview={preview} {...(agentSettings ? { agentSettings } : {})} {...(worklog ? { worklog } : {})} {...(analyses ? { analyses } : {})} {...(rules ? { rules } : {})} {...(assignments ? { assignments } : {})} {...(classify ? { classify } : {})} />);
  await waitFor(() => expect(document.querySelector('h1, [data-tab-panel]')).toBeTruthy(), { timeout: 3000 });
  return view;
}

/**
 * For a case that renders a whole view and runs axe over it (a dashboard is
 * about 1,600 elements in jsdom): about a second on a laptop, two to five on
 * a Windows runner (#328), so it gets more than Vitest's 5 s default.
 */
export const AXE_TIMEOUT = 20_000;

/**
 * axe's rules, less colour contrast, which jsdom can't compute (themes.test.ts checks the tokens).
 * Only violations are read, so axe skips building the passes (#328).
 */
export async function violations(container: HTMLElement) {
  const result = await axe.run(container, { rules: { 'color-contrast': { enabled: false } }, resultTypes: ['violations'] });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

/** Opens a route in a strict theme and expects axe to find nothing. */
export async function expectNoViolations(hash: string, theme: string) {
  localStorage.setItem('toil-ui.theme', JSON.stringify({ theme }));
  const { container } = await open(hash);
  expect(document.documentElement.dataset.theme).toBe(theme);
  expect(await violations(container)).toEqual([]);
}

export const panel = (name: string | RegExp) => screen.getByRole('region', { name });
/** A toil project's tab bar (#394). */
export const tabs = (toilProject: string) => screen.getByRole('navigation', { name: `${toilProject} views` });
/** Opens a metric's full chart from the Overview's strip (#394), and returns its dialog. */
export async function metric(name: RegExp) {
  // The strip is in the full briefing, which is closed until someone opens it.
  const toggle = document.querySelector<HTMLButtonElement>('[data-full-toggle][aria-expanded="false"]');
  if (toggle) await userEvent.click(toggle);
  await userEvent.click(screen.getByRole('button', { name }));
  return screen.findByRole('dialog');
}

/** Each file calls this in a `beforeEach`: a fresh browser, no saved theme. */
export function resetBrowserState() {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
}

/** A settings client's install calls, for a test that never presses Install. */
export const NO_INSTALL = {
  installPlan: async () => {
    throw new Error('not in this test');
  },
  install: async (): Promise<never> => {
    throw new Error('not in this test');
  },
};

/** Unmounts what open() rendered, so one test can open a view twice. */
export function cleanupView() {
  cleanup();
  window.location.hash = '';
}
