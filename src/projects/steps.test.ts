/* eslint-disable @typescript-eslint/no-explicit-any -- the tests read envelopes' untyped JSON */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ResolvedConfig } from '../core/config.js';
import type { Envelope } from '../core/envelope.js';
import { areas } from '../registry.js';
import { runCli } from '../../test/harness/cli.js';
import { testContext } from '../../test/harness/context.js';
import { connectMcp, type McpSession } from '../../test/harness/mcp.js';
import { toilProjectDisk, type ToilProjectDisk } from '../../test/harness/toil-projects.js';
import { stepsProjectCommands } from './steps.js';
import { FAKE_GITHUB_TOKEN } from '../../test/harness/fake-tokens.js';

const commands = stepsProjectCommands();
const toilProjectAreas = areas.map((a) => ({ name: a.name, context: Object.keys(a.context) }));
const config: ResolvedConfig = { connections: {}, defaults: {}, sources: {}, files: { global: '/home/test/.toil/config.json' }, warnings: [] };

const disks: ToilProjectDisk[] = [];
const sessions: McpSession[] = [];
afterEach(async () => {
  await Promise.all(sessions.splice(0).map((s) => s.close()));
  disks.splice(0).forEach((d) => d.cleanup());
});

function disk(): ToilProjectDisk {
  const d = toilProjectDisk({
    'home/.toil/projects/payments.json': { name: 'payments', repos: [{ name: 'payments-web', remotes: ['https://github.com/imagile/payments-web.git'] }] },
    'home/.toil/projects/bare.json': { name: 'bare' },
    'home/.toil/projects/kept.json': { name: 'kept', steps: { planStorage: 'private', instructions: 'Test with npm test.', instructionsAt: '2026-12-01T09:00:00.000Z', refine: { guide: 'Ask who it is for.', withPlan: false, label: 'needs-detail' } } },
  });
  disks.push(d);
  return d;
}

function contextFor(d: ToilProjectDisk, files: Record<string, string>, mcp = false) {
  const { context } = testContext({ files });
  return { ...context, config, toilProjects: d.catalog(config, { areas: toilProjectAreas, ...(mcp ? { mcp: true } : {}) }) };
}
async function cli(d: ToilProjectDisk, argv: string[], files: Record<string, string> = { 'guide.md': 'Ask who it is for, then what done means.\r\n' }): Promise<Envelope> {
  return (await runCli(argv, { commands, context: contextFor(d, files) })).envelope!;
}
async function mcp(d: ToilProjectDisk): Promise<McpSession> {
  const session = await connectMcp({ commands, context: contextFor(d, {}, true), areas: ['projects'] });
  sessions.push(session);
  return session;
}
const data = (e: Envelope) => {
  expect(e.ok, JSON.stringify(e.error)).toBe(true);
  return e.data as Record<string, any>;
};
const fileOf = (d: ToilProjectDisk, name: string) => JSON.parse(readFileSync(join(d.home, '.toil', 'projects', `${name}.json`), 'utf8')) as Record<string, any>;

describe('projects steps set', () => {
  it('saves the project instructions with when, and the Refine settings, into the toil project file', async () => {
    const d = disk();
    const out = data(await cli(d, ['projects', 'steps', 'set', 'bare', '--instructions', '--text', 'Install with npm ci.\nTest with npm test.']));
    expect(out).toMatchObject({ name: 'bare', changed: true, steps: { instructions: 'Install with npm ci.\nTest with npm test.' } });
    expect(Date.parse(out.steps.instructionsAt)).not.toBeNaN();
    const guided = data(await cli(d, ['projects', 'steps', 'set', 'bare', '--refine-guide', '--input-file', 'guide.md', '--plan-storage', 'item', '--refine-with-plan', 'false', '--refine-label', 'needs-detail']));
    expect(guided.steps).toMatchObject({ planStorage: 'item', refine: { guide: 'Ask who it is for, then what done means.', withPlan: false, label: 'needs-detail' } });
    expect(fileOf(d, 'bare').steps).toEqual(guided.steps);
    // The same again changes nothing, and keeps when the instructions were saved.
    const again = data(await cli(d, ['projects', 'steps', 'set', 'bare', '--instructions', '--text', 'Install with npm ci.\nTest with npm test.']));
    expect(again).toMatchObject({ changed: false, steps: { instructionsAt: out.steps.instructionsAt } });
  });

  it('clears the chosen text, and goes back to the default plan storage; with nothing left, the key goes', async () => {
    const d = disk();
    const out = data(await cli(d, ['projects', 'steps', 'set', 'kept', '--instructions', '--clear', '--plan-storage', 'default']));
    expect(out.steps).toEqual({ refine: { guide: 'Ask who it is for.', withPlan: false, label: 'needs-detail' } });
    data(await cli(d, ['projects', 'steps', 'set', 'kept', '--refine-guide', '--clear']));
    expect(fileOf(d, 'kept').steps).toEqual({ refine: { withPlan: false, label: 'needs-detail' } });
    const bare = disk();
    data(await cli(bare, ['projects', 'steps', 'set', 'bare', '--instructions', '--text', 'Test with npm test.']));
    expect(data(await cli(bare, ['projects', 'steps', 'set', 'bare', '--instructions', '--clear'])).steps).toBeNull();
    expect(fileOf(bare, 'bare')).not.toHaveProperty('steps');
  });

  it('refuses a call that names no setting, two texts, a text and --clear, a bad label or a text past its limit, and writes nothing', async () => {
    const d = disk();
    const refused = [
      ['projects', 'steps', 'set', 'bare'],
      ['projects', 'steps', 'set', 'bare', '--text', 'which one?'],
      ['projects', 'steps', 'set', 'bare', '--clear'],
      ['projects', 'steps', 'set', 'bare', '--instructions', '--refine-guide', '--text', 'x'],
      ['projects', 'steps', 'set', 'bare', '--instructions', '--text', 'x', '--clear'],
      ['projects', 'steps', 'set', 'bare', '--refine-label', 'to refine'],
      ['projects', 'steps', 'set', 'bare', '--plan-storage', 'wiki'],
      ['projects', 'steps', 'set', 'bare', '--refine-guide', '--text', 'x'.repeat(4001)],
      ['projects', 'steps', 'set', 'bare', '--instructions', '--text', `Push with ${FAKE_GITHUB_TOKEN}.`],
    ];
    for (const argv of refused) expect((await cli(d, argv)).error, argv.join(' ')).toMatchObject({ code: 'INVALID_INPUT' });
    expect(fileOf(d, 'bare')).toEqual({ name: 'bare' });
  });

  it('is never served over MCP, so an agent never saves what agents are told', async () => {
    const session = await mcp(disk());
    const tools = (await session.client.listTools()).tools.map((t) => t.name);
    expect(tools).not.toContain('projects_steps_set');
    expect(tools).toContain('projects_steps_plan');
  });
});

describe('projects steps plan', () => {
  it("names the plan's places by Toil UI's names, with the default storage from the toil project's repositories", async () => {
    const d = disk();
    const date = new Date().toISOString().slice(0, 10);
    expect(data(await cli(d, ['projects', 'steps', 'plan', 'payments', '--item', 'PAY-107']))).toEqual({
      toilProject: 'payments',
      item: 'PAY-107',
      storage: 'repo',
      storageSource: 'default',
      date,
      branch: 'toil/PAY-107',
      path: 'plans/PAY-107.md',
      attachment: `plan-${date}.md`,
      commentHead: `Plan for PAY-107, ${date} (kept by Toil UI)`,
      maxChars: 40000,
    });
    expect(data(await cli(d, ['projects', 'steps', 'plan', 'bare', '--item', '1234']))).toMatchObject({ storage: 'item', storageSource: 'default', branch: 'toil/1234' });
    expect(data(await cli(d, ['projects', 'steps', 'plan', 'kept', '--item', 'PAY-1']))).toMatchObject({ storage: 'private', storageSource: 'toil-project' });
  });

  it('marks a branch whose key had to change for git, so two keys never share one', async () => {
    const d = disk();
    const a = data(await cli(d, ['projects', 'steps', 'plan', 'payments', '--item', 'imagile/payments-web#12']));
    expect(a.branch).toMatch(/^toil\/imagile-payments-web-12-[0-9a-f]{8}$/);
    expect(a.path).toBe('plans/imagile-payments-web-12.md');
    const b = data(await cli(d, ['projects', 'steps', 'plan', 'payments', '--item', 'imagile-payments/web#12']));
    expect(b.branch).not.toBe(a.branch);
  });

  it('is the same over MCP, and refuses an item key that is not one line', async () => {
    const d = disk();
    const session = await mcp(d);
    const viaMcp = data((await session.call('projects_steps_plan', { toilProject: 'payments', item: 'PAY-107' })).envelope);
    expect(viaMcp).toEqual(data(await cli(d, ['projects', 'steps', 'plan', 'payments', '--item', 'PAY-107'])));
    expect((await cli(d, ['projects', 'steps', 'plan', 'payments', '--item', 'PAY-1\nPAY-2'])).error).toMatchObject({ code: 'INVALID_INPUT' });
    expect((await cli(d, ['projects', 'steps', 'plan', 'nope', '--item', 'PAY-1'])).error).toMatchObject({ code: 'INVALID_INPUT' });
  });
});
