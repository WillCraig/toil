// @vitest-environment node
import { mapOwi, registry } from '@imagile-dev/toil/api';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, relative, win32 } from 'node:path';
import * as zod from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtureStandards } from '../src/fixtures/standards.ts';
import { readingOf } from '../src/rules.ts';
import { noAgent } from '../server/agent.ts';
import { finish, named, partial, partsOf, writeCommands } from '../server/agents/answer.ts';
import { CLAUDE_WORK_TOOLS, claudeEnv, claudeRuntime, claudeToolName, zodShape } from '../server/agents/claude.ts';
import { AgentError, findCli, shimScript } from '../server/agents/cli.ts';
import { CODEX_FEATURES_OFF, CODEX_PROFILE, codexOverrides, codexRuntime, prepareCodexHome, TOIL_CODEX_CONFIG, toilCodexHome, TOKEN_ENV, userCodexHome } from '../server/agents/codex.ts';
import { copilotRuntime } from '../server/agents/copilot.ts';
import { agentEnv } from '../server/agents/env.ts';
import { AgentHost, type AgentHostOptions } from '../server/agents/host.ts';
import { answerMcp, McpGrants } from '../server/agents/mcp.ts';
import { MAX_HISTORY_ANSWER, MAX_HISTORY_TURNS, promptFor, STARTERS, STYLE_RULE, systemPrompt, withHistory } from '../server/agents/prompts.ts';
import { structureOf } from '../src/model/analysis.ts';
import { THEME_VOICES } from '../server/agents/voices.ts';
import { Latest, loadSdk, type Importer, type Runtime } from '../server/agents/runtime.ts';
import { agentSettingsFile, checkAgentSettings, loadAgentSettings } from '../server/agents/settings.ts';
import { cacheData, cacheTools, toilProjectReader, Ledger, LIVE_COMMANDS, liveTools, neverWrites, peopleTools, proposalTool, prTools, readinessTools, standupTool, worklogTool, type AgentData, type ToolSpec } from '../server/agents/tools.ts';
import type { AgentRun } from '../src/model/worklog.ts';
import { Cache } from '../server/cache.ts';
import type { RequestContext } from '../server/context.ts';
import { SyncService } from '../server/sync.ts';
import { commandLine } from '../src/proposal.ts';
import type { Envelope, Execute } from '../src/toil.ts';
import { FIXTURE_NOW, fixtureExecute } from '../src/fixtures/execute.ts';
import { stubToil } from './toil-stub.ts';
import { headCommit, hostRunner, taskActions } from '../server/assign/runner.ts';
import { CodeService } from '../server/code.ts';
import { cloneFolder, gitDirOf, moveProjectCode, serverGit, worktreeFolder } from '../server/git.ts';
import type { Assignment, TaskWorktree } from '../src/assign/model.ts';
import { spawn, spawnSync } from 'node:child_process';
import { cellCite } from '../src/view-context.ts';
import { sampleContext } from './view-context-kit.ts';

/**
 * The agent adapters (#251), each against a stubbed SDK module: no test
 * starts a CLI or calls a model. The cache is the sample toil projects, synced
 * through the stubbed toil into a throwaway folder. Covered: the tools
 * reading the cache, the citation check, the tool list holding no write tool,
 * proposals coming back as cards and never run, the SDK missing, the CLI not
 * found, streaming, the settings file, and the Codex MCP endpoint.
 */

const ctx = (signal = new AbortController().signal): RequestContext => ({ viewer: { id: 'local', name: 'you', via: 'loopback' }, signal });
const folder = mkdtempSync(join(tmpdir(), 'toil-ui-agents-'));
let cache: Cache;
let data: AgentData;

beforeAll(async () => {
  cache = await Cache.open(join(folder, 'data'), { retentionDays: 30, now: () => new Date(FIXTURE_NOW) });
  const toil = stubToil();
  await new SyncService({ cache, execute: toil.execute, mapOwi, now: () => new Date(FIXTURE_NOW) }).run(ctx());
  data = cacheData(cache, 'card-payments')!;
});
afterAll(() => {
  cache.close();
  rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
});

/** An execute() that records every call and answers each one ok with an empty list. */
function recordingExecute() {
  const calls: Array<{ command: string; input: Record<string, unknown>; options: Record<string, unknown> }> = [];
  const execute: Execute = async (command, input = {}, options = {}) => {
    calls.push({ command, input, options: options as Record<string, unknown> });
    return { ok: true, data: { issues: [] }, error: null, meta: { command, durationMs: 0, version: '0', contractVersion: 1 } } as unknown as Envelope;
  };
  return { execute, calls };
}

const tool = (tools: ToolSpec[], name: string) => tools.find((t) => t.name === name)!;

describe('the pull request tools', () => {
  const web = () => cacheData(cache, 'checkout-web')!;
  const now = () => FIXTURE_NOW;

  it('pr_query lists the open ones longest-waiting first, with what each waits on, and vouches for them and their items', async () => {
    const ledger = new Ledger();
    const r = (await tool(prTools('checkout-web', web(), ledger, now), 'pr_query').run({})) as { total: number; pullRequests: Array<Record<string, unknown>> };
    expect(r.pullRequests.map((p) => [p.id, p.waitingOn, p.waitingWorkingDays, p.authorKind])).toEqual([
      ['github:imagile/payments-web#51', 'checks', 2, 'AGENT'],
      ['bitbucket-cloud:imagile/checkout-sdk#12', 'review', 1.3, 'AGENT'],
      ['github:imagile/payments-web#52', 'review', 1.3, 'HUMAN'],
      ['github:imagile/payments-web#53', 'draft', 0.8, 'HUMAN'],
    ]);
    // #51 waits on its checks, not a review, so it isn't flagged as having no review yet (#721).
    expect(r.pullRequests[0]!.flags).toEqual([
      expect.objectContaining({ flag: 'failing-checks' }),
      expect.objectContaining({ flag: 'no-work-item' }),
    ]);
    expect(ledger.ids.has('github:imagile/payments-web#51')).toBe(true);
    expect(ledger.ids.has('github:imagile/payments-web#42')).toBe(true);
  });

  it('pr_query filters by state, kind, what it waits on and how long', async () => {
    const run = async (input: Record<string, unknown>) => ((await tool(prTools('checkout-web', web(), new Ledger(), now), 'pr_query').run(input)) as { pullRequests: Array<{ id: string }> }).pullRequests.map((p) => p.id);
    expect(await run({ authorKind: 'AGENT' })).toEqual(['github:imagile/payments-web#51', 'bitbucket-cloud:imagile/checkout-sdk#12']);
    expect(await run({ waitingOn: 'review', minWaitingDays: 1 })).toEqual(['bitbucket-cloud:imagile/checkout-sdk#12', 'github:imagile/payments-web#52']);
    expect(await run({ state: 'MERGED', authorKind: 'BOT' })).toEqual(['github:imagile/payments-web#49']);
    expect(await run({ repo: 'checkout-sdk', flagged: true })).toEqual(['bitbucket-cloud:imagile/checkout-sdk#12']);
  });

  it('pr_get gives one with its reviews and its items, or says to use pr_query', async () => {
    const ledger = new Ledger();
    const tools = prTools('checkout-web', web(), ledger, now);
    const r = (await tool(tools, 'pr_get').run({ id: 'github:imagile/payments-web#48' })) as { pullRequest: { reviews: Array<{ state: string }>; state: string } };
    expect(r.pullRequest.state).toBe('MERGED');
    expect(r.pullRequest.reviews.map((x) => x.state)).toEqual(['CHANGES_REQUESTED', 'APPROVED']);
    expect(((await tool(tools, 'pr_get').run({ id: 'github:imagile/payments-web#999' })) as { error: string }).error).toContain('pr_query');
  });

  it('pr_metrics splits each figure by author kind, with its sample size', async () => {
    const r = (await tool(prTools('checkout-web', web(), new Ledger(), now), 'pr_metrics').run({})) as { pickup: Record<string, { n: number; median: number | null }>; pullRequests: Record<string, number>; unit: string };
    expect(r.unit).toBe('working days');
    expect(Object.fromEntries(Object.entries(r.pickup).map(([k, v]) => [k, v.n]))).toEqual({ ALL: 4, HUMAN: 3, AGENT: 0, BOT: 1 });
    expect(r.pullRequests).toEqual({ ALL: 8, HUMAN: 5, AGENT: 2, BOT: 1 });
  });
});

describe('the cache tools', () => {
  it('owi_query lists the Toil project\'s items from the cache, filtered, and the ledger records each id', async () => {
    const ledger = new Ledger();
    const tools = cacheTools('card-payments', data, ledger);
    const all = (await tool(tools, 'owi_query').run({})) as { total: number; items: Array<{ id: string }> };
    expect(all.total).toBe(data.items().length);
    expect(all.items.every((i) => i.id.startsWith('corp-jira:PAY-'))).toBe(true);
    for (const i of all.items) expect(ledger.ids.has(i.id)).toBe(true);
    // And every id those items name, such as a link's target, since the result holds it too.
    expect([...ledger.ids].every((id) => JSON.stringify(all).includes(JSON.stringify(id)))).toBe(true);

    const progress = (await tool(tools, 'owi_query').run({ statusCategory: 'IN_PROGRESS' })) as { items: Array<{ id: string; statusCategory: string }> };
    expect(progress.items.length).toBeGreaterThan(0);
    expect(progress.items.every((i) => i.statusCategory === 'IN_PROGRESS')).toBe(true);
    // No native payload: the records are OWI, bounded.
    expect(JSON.stringify(all)).not.toContain('"native"');
  });

  it('owi_query is bounded and says when there are more', async () => {
    const r = (await tool(cacheTools('card-payments', data, new Ledger()), 'owi_query').run({ limit: 1 })) as { returned: number; more?: string };
    expect(r.returned).toBe(1);
    expect(r.more).toMatch(/more match/);
  });

  it('owi_get returns the item with its linked changes; owi_history its transitions', async () => {
    const ledger = new Ledger();
    const tools = cacheTools('card-payments', data, ledger);
    const got = (await tool(tools, 'owi_get').run({ id: 'corp-jira:PAY-101' })) as { item: { id: string }; changes: Array<{ kind: string }> };
    expect(got.item.id).toBe('corp-jira:PAY-101');
    expect(got.changes.some((c) => c.kind === 'pull-request')).toBe(true);
    const history = (await tool(tools, 'owi_history').run({ id: 'corp-jira:PAY-106' })) as { transitions: Array<{ to: string }> };
    expect(history.transitions.length).toBeGreaterThan(0);
    // The items, what PAY-101 names (PAY-102, which it blocks), and its pull requests and builds; nothing the results don't hold.
    for (const id of ['corp-jira:PAY-101', 'corp-jira:PAY-102', 'corp-jira:PAY-106', ...got.changes.map((c) => (c as { id?: string }).id!)]) expect(ledger.ids.has(id), id).toBe(true);
    const results = JSON.stringify([got, history]);
    for (const id of ledger.ids) expect(results, id).toContain(JSON.stringify(id));
  });

  it('owi_similar ranks the cache against some text or an item, with why, and vouches for what it returns', async () => {
    const ledger = new Ledger();
    const tools = cacheTools('card-payments', data, ledger);
    const byText = (await tool(tools, 'owi_similar').run({ query: 'Tokenise card numbers before logging' })) as { count: number; matches: Array<{ id: string; score: number; why: { titleTerms: string[] } }> };
    expect(byText.matches[0]!.id).toBe('corp-jira:PAY-101');
    expect(byText.matches[0]!.why.titleTerms).toEqual(expect.arrayContaining(['card', 'numbers']));
    for (const m of byText.matches) expect(ledger.ids.has(m.id)).toBe(true);
    const byItem = (await tool(tools, 'owi_similar').run({ id: 'corp-jira:PAY-101', limit: 1 })) as { returned: number; matches: Array<{ id: string }> };
    expect(byItem.returned).toBeLessThanOrEqual(1);
    expect(byItem.matches.map((m) => m.id)).not.toContain('corp-jira:PAY-101');
    expect(((await tool(tools, 'owi_similar').run({})) as { error: string }).error).toMatch(/exactly one of query/);
    expect(((await tool(tools, 'owi_similar').run({ id: 'corp-jira:PAY-999' })) as { error: string }).error).toMatch(/no item/);
  });

  it('an id the cache lacks is an error the model reads, and vouches for nothing', async () => {
    const ledger = new Ledger();
    const r = (await tool(cacheTools('card-payments', data, ledger), 'owi_get').run({ id: 'corp-jira:PAY-999' })) as { error: string };
    expect(r.error).toMatch(/no item/);
    expect(ledger.ids.size).toBe(0);
  });

  it('cacheData is null for a Toil project that never synced', () => {
    expect(cacheData(cache, 'never-synced')).toBeNull();
  });
});

describe('the tool list', () => {
  const host = (over: Partial<AgentHostOptions> = {}) =>
    new AgentHost({ dataDir: join(folder, 'host-list'), version: 't', data: () => data, registry: registry.commands, execute: recordingExecute().execute, mapIds: () => [], serveTools: () => ({ url: '', token: '', close() {} }), fallback: noAgent(), ...over });

  it('is the three cache tools and toil mcp\'s read tools, and none of them writes', () => {
    const names = host().tools('card-payments', data, new Ledger()).map((t) => t.name);
    const live = LIVE_COMMANDS.map((c) => registry.commands.find((r) => r.name === c)!);
    expect(names).toEqual(['owi_query', 'owi_get', 'owi_similar', 'owi_history', 'insights_pivot', 'pr_query', 'pr_get', 'pr_metrics', 'people_list', 'person_get', 'readiness_list', 'readiness_get', 'proposal_fields', ...live.map((c) => c.tool)]);
    for (const c of live) expect(neverWrites(c), c.name).toBe(true);
    const writers = new Set(registry.commands.filter((c) => !neverWrites(c)).map((c) => c.tool));
    expect(names.filter((n) => writers.has(n))).toEqual([]);
    expect(names.some((n) => /create|update|transition|delete|merge|comment|write/.test(n))).toBe(false);
  });

  it('leaves out a live command the registry says writes, even if it is on the list', () => {
    const lying = registry.commands.map((c) => (c.name === 'jira issue search' ? { ...c, writes: true } : c));
    const names = liveTools('card-payments', lying, recordingExecute().execute, () => [], new Ledger()).map((t) => t.name);
    expect(names).not.toContain('jira_issue_search');
  });

  it('hides the Toil project, files and folders from a live tool, and fixes the Toil project and readOnly on every call', async () => {
    const rec = recordingExecute();
    const ledger = new Ledger();
    const tools = liveTools('card-payments', registry.commands, rec.execute, () => ['corp-jira:PAY-101'], ledger);
    const search = tool(tools, 'jira_issue_search');
    expect(Object.keys(search.inputSchema.properties)).not.toEqual(expect.arrayContaining(['toilProject']));
    for (const k of ['toilProject', 'cwd', 'jqlFile', 'connection', 'select']) expect(search.inputSchema.properties).not.toHaveProperty(k);
    await search.run({ jql: 'project = PAY', toilProject: 'someone-else', cwd: '/', jqlFile: '/etc/passwd' });
    expect(rec.calls).toEqual([{ command: 'jira issue search', input: { jql: 'project = PAY', toilProject: 'card-payments' }, options: { readOnly: true, caller: 'toil-ui' } }]);
    expect([...ledger.ids]).toEqual(['corp-jira:PAY-101']);
  });
});

describe('the citation check', () => {
  const writes = writeCommands(registry.commands);
  const ledgerOf = (...ids: string[]) => {
    const l = new Ledger();
    for (const id of ids) l.add(id);
    return l;
  };
  const f = (ledger: Ledger) => ({ toilProject: 'card-payments', prompt: 'q', by: 'Claude', ledger, writes });

  it('passes an answer whose every cited id came from a tool', () => {
    const a = finish('[[corp-jira:PAY-101]] blocks [[corp-jira:PAY-102]].', f(ledgerOf('corp-jira:PAY-101', 'corp-jira:PAY-102')));
    expect(a.citations).toEqual(['corp-jira:PAY-101', 'corp-jira:PAY-102']);
    expect(a.unverified).toEqual([]);
    expect(a.warnings).toEqual([]);
  });

  it('flags a cited id no tool returned', () => {
    const a = finish('[[corp-jira:PAY-101]] and [[corp-jira:PAY-999]] are late.', f(ledgerOf('corp-jira:PAY-101')));
    expect(a.unverified).toEqual(['corp-jira:PAY-999']);
    expect(a.warnings![0]).toMatch(/never returned: corp-jira:PAY-999/);
  });

  it('flags a bare OWI id and a bare tracker key the tools never returned, but not UTF-8', () => {
    const a = finish('See [[corp-jira:PAY-101]], corp-jira:PAY-404 and PAY-777, encoded in UTF-8.', f(ledgerOf('corp-jira:PAY-101')));
    expect(a.unverified).toEqual(['corp-jira:PAY-404', 'PAY-777']);
  });

  it("counts the ids the prompt handed over (an assignment's own item) as returned, and no other (#657)", () => {
    const a = finish('I rewrote [[jira:SCRUM-32]]; SCRUM-32 now has scenarios.', { ...f(new Ledger()), known: ['jira:SCRUM-32'] });
    expect(a.unverified).toEqual([]);
    expect(a.warnings).toEqual([]);
    const b = finish('I rewrote [[jira:SCRUM-32]], like [[jira:SCRUM-33]] and SCRUM-34.', { ...f(new Ledger()), known: ['jira:SCRUM-32'] });
    expect(b.unverified).toEqual(['jira:SCRUM-33', 'SCRUM-34']);
    expect(b.warnings![0]).toMatch(/never returned: jira:SCRUM-33, SCRUM-34/);
  });

  it('accepts a bare key the tools did return', () => {
    expect(finish('PAY-101 is fine, see [[corp-jira:PAY-101]].', f(ledgerOf('corp-jira:PAY-101'))).unverified).toEqual([]);
  });

  it('warns when an answer that read items cites none of them', () => {
    expect(finish('The sprint looks fine.', f(ledgerOf('corp-jira:PAY-101'))).warnings).toEqual([expect.stringMatching(/cites none/)]);
  });

  it('named() finds cited, bare and key mentions', () => {
    expect(named('[[a:B-1]] a:C-2 x:D-3 EF-4', new Set(['a']))).toEqual({ cited: ['a:B-1'], bare: ['a:C-2'], keys: ['EF-4'] });
  });

  it('holds back a half-written citation and a half-written proposal while streaming', () => {
    const p = partial('First [[corp-jira:PAY-101]].\n\nThen [[corp-jira:PA', { prompt: 'q', by: 'x' });
    expect(p.parts.map((x) => x.text)).toEqual(['First [[corp-jira:PAY-101]].', 'Then']);
    expect(partial('Text\n```proposal\n{"item":', { prompt: 'q', by: 'x' }).parts).toEqual([{ text: 'Text' }]);
  });

  it('holds back an emphasis marker the stream has opened and not yet closed, as it takes off a closed one', () => {
    expect(partial('Drawn.\n\n**Three questions for', { prompt: 'q', by: 'x' }).parts.map((x) => x.text)).toEqual(['Drawn.', 'Three questions for']);
    expect(partial('**Three questions for you:** which box?', { prompt: 'q', by: 'x' }).parts.map((x) => x.text)).toEqual(['Three questions for you: which box?']);
    // A finished answer keeps a lone marker as written: only the stream holds one back.
    expect(partsOf('Use 2**10 bytes.').map((x) => x.text)).toEqual(['Use 2**10 bytes.']);
    expect(partsOf('Node sets __dirname for you.').map((x) => x.text)).toEqual(['Node sets __dirname for you.']);
    expect(partial('Ends **bold**', { prompt: 'q', by: 'x' }).parts.map((x) => x.text)).toEqual(['Ends bold']);
    expect(partial('A __half', { prompt: 'q', by: 'x' }).parts.map((x) => x.text)).toEqual(['A half']);
  });
});

describe('proposals', () => {
  const writes = writeCommands(registry.commands);
  const ledger = new Ledger();
  ledger.add('corp-jira:PAY-107');
  const f = { toilProject: 'card-payments', prompt: 'q', by: 'Claude', ledger, writes };
  const block = (o: unknown) => `\n\n\`\`\`proposal\n${JSON.stringify(o)}\n\`\`\`\n`;

  it('become cards with a safe command line, the Toil project forced and allowWrite never taken from the model', () => {
    const a = finish(
      `Estimate [[corp-jira:PAY-107]].${block({ item: 'corp-jira:PAY-107', title: 'Estimate PAY-107', reason: 'No estimate on [[corp-jira:PAY-107]].', command: 'jira issue update', input: { key: 'PAY-107', field: ['Story Points=3'], toilProject: 'elsewhere', allowWrite: true }, note: null })}`,
      f,
    );
    expect(a.parts.map((p) => p.text)).toEqual(['Estimate [[corp-jira:PAY-107]].']);
    expect(a.proposals).toHaveLength(1);
    const p = a.proposals[0]!;
    expect(p).toMatchObject({ from: 'agent', item: 'corp-jira:PAY-107', command: 'jira issue update', input: { toilProject: 'card-payments', key: 'PAY-107', field: ['Story Points=3'] } });
    expect(p.input).not.toHaveProperty('allowWrite');
    expect(commandLine(p, 'posix').line).toBe("toil jira issue update 'PAY-107' --toil-project 'card-payments' --field 'Story Points=3' --allow-write");
  });

  it("name a command toil doesn't have as having none, rather than inventing one", () => {
    const a = finish(block({ item: 'corp-jira:PAY-107', title: 'Delete it', reason: '', command: 'jira delete-everything', input: {} }), f);
    expect(a.proposals[0]).toMatchObject({ command: null, input: null });
    expect(a.proposals[0]!.note).toMatch(/no write command "jira delete-everything"/);
  });

  it("show no command line when the input doesn't fit the command's fields, and say why", () => {
    const a = finish(block({ item: 'corp-jira:PAY-107', title: 'Parent it', reason: '', command: 'jira issue update', input: { key: 'PAY-107', fields: { parent: 'PAY-100' } } }), f);
    expect(a.proposals[0]).toMatchObject({ command: null, input: null });
    expect(a.proposals[0]!.note).toMatch(/doesn't fit toil jira issue update, which has no --fields/);
    const missing = finish(block({ item: 'corp-jira:PAY-107', title: 'x', reason: '', command: 'jira issue update', input: { summary: 'y' } }), f);
    expect(missing.proposals[0]!.note).toMatch(/needs <key>/);
  });

  it('proposal_fields reads a write command\'s fields from the registry and runs nothing', async () => {
    const t = proposalTool(registry.commands);
    const r = (await t.run({ command: 'jira issue update' })) as { fields: Record<string, unknown>; required: string[] };
    expect(Object.keys(r.fields)).toEqual(expect.arrayContaining(['key', 'field', 'summary']));
    expect(r.fields).not.toHaveProperty('allowWrite');
    expect(r.required).toEqual(['key']);
    expect(((await t.run({ command: 'jira issue search' })) as { error: string }).error).toMatch(/no write command/);
  });

  it('flag a proposal for an item no tool returned, and drop one that is not JSON', () => {
    const a = finish(`${block({ item: 'corp-jira:PAY-1', title: 'Move it', reason: '', command: null, input: null })}\n\`\`\`proposal\nnot json\n\`\`\``, f);
    expect(a.unverified).toContain('corp-jira:PAY-1');
    expect(a.warnings!.some((w) => /wasn't JSON/.test(w))).toBe(true);
  });
});

// ---------------------------------------------------------------- stubbed SDKs

interface Script {
  /** Tool calls the "model" makes, in order. */
  calls: Array<{ name: string; input: Record<string, unknown> }>;
  /** The answer, streamed in these chunks. */
  chunks: string[];
}

/** The Claude Agent SDK, stubbed: it records the options, runs the scripted tool calls through the MCP server's handlers, and streams. */
function claudeStub(script: Script) {
  const seen: { options?: Record<string, unknown>; tools: string[]; results: unknown[] } = { tools: [], results: [] };
  const module = {
    tool: (name: string, description: string, shape: unknown, handler: (a: Record<string, unknown>) => Promise<unknown>) => ({ name, description, shape, handler }),
    createSdkMcpServer: (o: { name: string; tools: Array<{ name: string; handler: (a: Record<string, unknown>) => Promise<unknown> }> }) => ({ type: 'sdk', name: o.name, tools: o.tools }),
    query: ({ options }: { prompt: string; options: Record<string, unknown> }) => {
      seen.options = options;
      const server = (options.mcpServers as Record<string, { tools: Array<{ name: string; handler: (a: Record<string, unknown>) => Promise<unknown> }> }>).toil_ui!;
      seen.tools = server.tools.map((t) => t.name);
      return (async function* () {
        for (const c of script.calls) {
          const t = server.tools.find((x) => x.name === c.name);
          // A tool the server doesn't have is one the model can't call.
          seen.results.push(t ? await t.handler(c.input) : { refused: c.name });
        }
        yield { type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start' } };
        for (const text of script.chunks) yield { type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } };
        yield { type: 'result', subtype: 'success', result: script.chunks.join('') };
      })();
    },
  };
  return { module, seen };
}

function copilotStub(script: Script) {
  const seen: { client?: Record<string, unknown>; session?: Record<string, unknown>; stopped: boolean } = { stopped: false };
  class CopilotClient {
    constructor(o: Record<string, unknown>) {
      seen.client = o;
    }
    async start() {}
    async stop() {
      seen.stopped = true;
      return [];
    }
    async createSession(config: Record<string, unknown>) {
      seen.session = config;
      const handlers = new Map<string, Array<(e: { data: Record<string, unknown> }) => void>>();
      const wildcards: Array<(e: { type: string; data: Record<string, unknown> }) => void> = [];
      const emit = (name: string, data: Record<string, unknown>) => {
        (handlers.get(name) ?? []).forEach((h) => h({ data }));
        wildcards.forEach((h) => h({ type: name, data }));
      };
      return {
        // Both of the SDK's subscriptions (session.js at 1.0.16): a name, or every event.
        on: (nameOrHandler: string | ((e: { type: string; data: Record<string, unknown> }) => void), h?: (e: { data: Record<string, unknown> }) => void) => {
          if (typeof nameOrHandler === 'function') {
            wildcards.push(nameOrHandler);
            return () => {};
          }
          handlers.set(nameOrHandler, [...(handlers.get(nameOrHandler) ?? []), h!]);
          return () => {};
        },
        async sendAndWait() {
          const tools = config.tools as Array<{ name: string; handler: (a: Record<string, unknown>) => Promise<unknown> }>;
          for (const c of script.calls) await tools.find((t) => t.name === c.name)?.handler(c.input);
          emit('assistant.message_start', {});
          for (const deltaContent of script.chunks) {
            emit('assistant.message_delta', { deltaContent });
            await new Promise((r) => setTimeout(r, 0));
          }
          return { data: { content: script.chunks.join('') } };
        },
        abort: async () => {},
        disconnect: async () => {},
      };
    }
  }
  return {
    module: { CopilotClient, RuntimeConnection: { forStdio: (o: { path: string }) => ({ kind: 'stdio', ...o }) }, defineTool: (name: string, c: Record<string, unknown>) => ({ name, ...c }) },
    seen,
  };
}

/** The Codex SDK, stubbed: it calls the served MCP tools over the real loopback grant, through answerMcp, with the token from its env. */
function codexStub(script: Script, grants: McpGrants) {
  const seen: { options?: Record<string, unknown>; thread?: Record<string, unknown>; listed: string[]; input?: string } = { listed: [] };
  class Codex {
    constructor(o: Record<string, unknown>) {
      seen.options = o;
    }
    startThread(t: Record<string, unknown>) {
      seen.thread = t;
      return {
        runStreamed: async (input: string) => ((seen.input = input), {
          events: (async function* () {
            const env = seen.options!.env as Record<string, string>;
            const tools = grants.tools(`Bearer ${env[TOKEN_ENV]}`)!;
            const list = (await answerMcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, tools, 't')) as { result: { tools: Array<{ name: string }> } };
            seen.listed = list.result.tools.map((x) => x.name);
            for (const [i, c] of script.calls.entries()) await answerMcp({ jsonrpc: '2.0', id: i + 2, method: 'tools/call', params: { name: c.name, arguments: c.input } }, tools, 't');
            let text = '';
            for (const chunk of script.chunks) {
              text += chunk;
              yield { type: 'item.updated', item: { type: 'agent_message', text } };
            }
            yield { type: 'item.completed', item: { type: 'agent_message', text } };
            yield { type: 'turn.completed', usage: {} };
          })(),
        }),
      };
    }
  }
  return { module: { Codex }, seen };
}

const SCRIPT: Script = {
  calls: [
    { name: 'owi_get', input: { id: 'corp-jira:PAY-107' } },
    { name: 'jira_issue_update', input: { key: 'PAY-107', field: ['Story Points=3'] } },
    { name: 'jira_issue_search', input: { jql: 'project = PAY' } },
  ],
  chunks: [
    '[[corp-jira:PAY-107]] has no estimate',
    ', and [[corp-jira:PAY-999]] is invented.',
    '\n\n```proposal\n{"item":"corp-jira:PAY-107","title":"Estimate PAY-107","reason":"Unestimated.","command":"jira issue update","input":{"key":"PAY-107","field":["Story Points=3"]},"note":null}\n```',
  ],
};

const FAKE_CLI: Record<string, string> = { claude: '/usr/bin/claude', copilot: '/usr/bin/copilot', codex: '/usr/bin/codex' };

/** A Codex home of the user's own, signed in with a file, in the throwaway folder. */
function userCodex(): string {
  const home = mkdtempSync(join(folder, 'user-codex-'));
  writeFileSync(join(home, 'auth.json'), '{"auth_mode":"chatgpt"}\n');
  return home;
}

function hostFor(adapter: 'claude' | 'copilot' | 'codex', module: unknown, over: Partial<AgentHostOptions> = {}) {
  const dataDir = mkdtempSync(join(folder, `host-${adapter}-`));
  writeFileSync(agentSettingsFile(dataDir), JSON.stringify({ adapter, model: 'test-model', cliPath: null, endpoint: adapter === 'claude' ? 'bedrock' : null }));
  const rec = recordingExecute();
  const grants = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
  const hostEnv: Record<string, string> = { PATH: '/usr/bin', HOME: '/home/you', TOIL_JIRA_TOKEN: 'toil-secret', GITHUB_TOKEN: 'gh-secret', SYSTEM_ACCESSTOKEN: 'ci-secret', ANTHROPIC_API_KEY: 'claude-own', OPENAI_API_KEY: 'codex-own', COPILOT_GITHUB_TOKEN: 'copilot-own', HTTPS_PROXY: 'http://proxy.imagile.dev:8080', CODEX_HOME: userCodex() };
  const importer: Importer = async (spec) => {
    if (spec === 'zod') return zod;
    if (spec.startsWith(`@${adapter === 'claude' ? 'anthropic-ai' : adapter === 'copilot' ? 'github' : 'openai'}/`)) return module;
    throw Object.assign(new Error(`Cannot find package '${spec}'`), { code: 'ERR_MODULE_NOT_FOUND' });
  };
  const host = new AgentHost({
    dataDir,
    version: 't',
    data: (d) => (d === 'card-payments' ? data : null),
    registry: registry.commands,
    execute: rec.execute,
    mapIds: () => [],
    serveTools: (tools) => grants.serve(tools),
    fallback: noAgent(),
    env: hostEnv,
    cwd: '/work',
    platform: 'linux',
    importer,
    installed: () => true,
    isFile: (p) => Object.values(FAKE_CLI).includes(p),
    now: () => FIXTURE_NOW,
    // Codex's home is the throwaway one above, never this machine's own.
    runtimes: [claudeRuntime('t'), copilotRuntime(), codexRuntime()],
    ...over,
  });
  return { host, rec, grants, dataDir, env: hostEnv };
}

async function streamed(host: AgentHost, prompt = 'hygiene') {
  const versions = [];
  for await (const a of host.stream(ctx(), 'card-payments', prompt)) versions.push(a);
  return versions;
}

/** What every adapter must do with the same script: stream, read the cache, refuse the write tool, flag the invented id, and propose (never run) the write. */
function expectTheRules(versions: Awaited<ReturnType<typeof streamed>>, rec: ReturnType<typeof recordingExecute>) {
  expect(versions.length).toBeGreaterThan(2);
  const last = versions.at(-1)!;
  // Streaming: the first says the agent is thinking, before any text; then the versions grow, carry no proposals, and the last is the checked answer.
  expect(versions[0]).toMatchObject({ parts: [], activity: { phase: 'thinking' } });
  expect(versions.find((v) => v.parts.length)!.parts[0]!.text).toBe('[[corp-jira:PAY-107]] has no estimate');
  // The status line (#343): the cache read and the live read each named as they ran, then writing.
  expect(versions.filter((v) => v.activity?.phase === 'tool').map((v) => v.activity)).toEqual(expect.arrayContaining([{ phase: 'tool', tool: 'jira issue search', source: 'live' }]));
  expect(versions.some((v) => v.activity?.phase === 'tool' && v.activity.source === 'cache')).toBe(true);
  expect(versions.some((v) => v.activity?.phase === 'writing')).toBe(true);
  expect(last.activity).toBeUndefined();
  expect(versions.slice(0, -1).every((v) => v.proposals.length === 0)).toBe(true);
  expect(last.prompt).toBe('Backlog hygiene');
  expect(last.unverified).toEqual(['corp-jira:PAY-999']);
  expect(last.proposals.map((p) => p.command)).toEqual(['jira issue update']);
  // Nothing wrote: the one toil call was the live read, read-only; the proposal's command never ran.
  expect(rec.calls.map((c) => c.command)).toEqual(['jira issue search']);
  expect(rec.calls.every((c) => c.options.readOnly === true)).toBe(true);
}

describe('the Claude adapter, on a stubbed SDK', () => {
  it('runs the CLI it found, with no built-in tools, only the read tools, and the chosen endpoint', async () => {
    const stub = claudeStub(SCRIPT);
    const { host, rec } = hostFor('claude', stub.module);
    const versions = await streamed(host);
    expectTheRules(versions, rec);
    const o = stub.seen.options!;
    expect(o.pathToClaudeCodeExecutable).toBe('/usr/bin/claude');
    expect(o.model).toBe('test-model');
    expect(o.tools).toEqual([]);
    expect(o.settingSources).toEqual([]);
    expect(o.strictMcpConfig).toBe(true);
    expect(o.permissionMode).toBe('dontAsk');
    expect(o.persistSession).toBe(false);
    expect(stub.seen.tools).not.toContain('jira_issue_update');
    expect(o.allowedTools).toEqual(stub.seen.tools.map(claudeToolName));
    expect((o.env as Record<string, string>).CLAUDE_CODE_USE_BEDROCK).toBe('1');
    expect(stub.seen.results[1]).toEqual({ refused: 'jira_issue_update' });
    expect(o).not.toHaveProperty('canUseTool');
    expect(versions.at(-1)!.by).toBe('Claude (test-model)');
  });

  it('treats a result marked is_error (a failed sign-in) as a failure, not an answer', async () => {
    const module = {
      ...claudeStub(SCRIPT).module,
      query: () =>
        (async function* () {
          yield { type: 'result', subtype: 'success', is_error: true, result: 'Failed to authenticate: OAuth session expired and could not be refreshed' };
        })(),
    };
    const { host } = hostFor('claude', module);
    await expect(host.ask(ctx(), 'card-payments', 'q')).rejects.toThrow('Claude failed: Claude Code answered with an error: Failed to authenticate: OAuth session expired and could not be refreshed');
  });

  it('turns each endpoint into Claude Code\'s own switch, and the Anthropic API into none', () => {
    expect(claudeEnv({ CLAUDE_CODE_USE_VERTEX: '1' }, 'foundry', 'v')).toMatchObject({ CLAUDE_CODE_USE_FOUNDRY: '1', CLAUDE_AGENT_SDK_CLIENT_APP: 'toil-ui/v' });
    expect(claudeEnv({ CLAUDE_CODE_USE_VERTEX: '1' }, 'foundry', 'v')).not.toHaveProperty('CLAUDE_CODE_USE_VERTEX');
    const api = claudeEnv({}, 'anthropic', 'v');
    expect(Object.keys(api).filter((k) => k.startsWith('CLAUDE_CODE_USE_'))).toEqual([]);
  });

  it('builds zod shapes the SDK takes from the tools\' JSON Schemas', () => {
    const search = liveTools('d', registry.commands, recordingExecute().execute, () => [], new Ledger()).find((t) => t.name === 'jira_issue_search')!;
    const shape = zodShape(zod as never, search.inputSchema) as unknown as Record<string, zod.ZodType>;
    const object = zod.object(shape);
    expect(object.safeParse({ jql: 'project = PAY', limit: 5 }).success).toBe(true);
    expect(object.safeParse({ limit: 'five' }).success).toBe(true);
    expect(object.safeParse({ limit: true }).success).toBe(false);
    expect(object.safeParse({ jql: 5 }).success).toBe(false);
    const query = cacheTools('d', data, new Ledger())[0]!;
    expect(zod.object(zodShape(zod as never, query.inputSchema) as never).safeParse({ statusCategory: 'NOPE' }).success).toBe(false);
  });
});

describe('the Copilot adapter, on a stubbed SDK', () => {
  it('starts the CLI it found over stdio, with only the read tools available and every permission request rejected', async () => {
    const stub = copilotStub(SCRIPT);
    const { host, rec } = hostFor('copilot', stub.module);
    expectTheRules(await streamed(host), rec);
    expect(stub.seen.client!.connection).toMatchObject({ kind: 'stdio', path: '/usr/bin/copilot' });
    expect(stub.seen.client).not.toHaveProperty('env');
    const s = stub.seen.session!;
    const names = (s.tools as Array<{ name: string; skipPermission: boolean }>).map((t) => t.name);
    expect(names).not.toContain('jira_issue_update');
    expect(s.availableTools).toEqual(names.map((n) => `custom:${n}`));
    expect((s.systemMessage as { mode: string }).mode).toBe('replace');
    expect((s.onPermissionRequest as () => { kind: string })().kind).toBe('reject');
    expect(stub.seen.stopped).toBe(true);
  });

  it('reports every session event as a sign of life, so a Copilot run reasoning past the quiet limit is not stopped (#708)', async () => {
    // What a live run sent while it reasoned, before any text (checked live, #708): turn_start, usage_info and
    // model.call_start, then reasoning_delta paired with streaming_delta — no message_start, message_delta or usage
    // until the reasoning ended. Spaced here past the quiet limit, those events alone must keep the run alive.
    const reasoning: Array<[string, Record<string, unknown>]> = [
      ['assistant.turn_start', {}],
      ['session.usage_info', {}],
      ['model.model_call_started', {}],
      ['assistant.reasoning_delta', { deltaContent: 'weighing it…' }],
      ['assistant.streaming_delta', { totalResponseSizeBytes: 42 }],
      ['assistant.reasoning_delta', { deltaContent: 'still weighing…' }],
      ['assistant.streaming_delta', { totalResponseSizeBytes: 84 }],
      ['assistant.reasoning_delta', { deltaContent: 'settled.' }],
    ];
    class CopilotClient {
      async start() {}
      async stop() {
        return [];
      }
      async createSession() {
        const handlers = new Map<string, Array<(e: { data: Record<string, unknown> }) => void>>();
        const wildcards: Array<(e: { type: string; data: Record<string, unknown> }) => void> = [];
        const emit = (name: string, data: Record<string, unknown>) => {
          (handlers.get(name) ?? []).forEach((h) => h({ data }));
          wildcards.forEach((h) => h({ type: name, data }));
        };
        return {
          on: (nameOrHandler: string | ((e: { type: string; data: Record<string, unknown> }) => void), h?: (e: { data: Record<string, unknown> }) => void) => {
            if (typeof nameOrHandler === 'function') {
              wildcards.push(nameOrHandler);
              return () => {};
            }
            handlers.set(nameOrHandler, [...(handlers.get(nameOrHandler) ?? []), h!]);
            return () => {};
          },
          async sendAndWait() {
            for (const [name, data] of reasoning) {
              emit(name, data);
              await new Promise((r2) => setTimeout(r2, 60));
            }
            emit('assistant.message_start', {});
            emit('assistant.message_delta', { deltaContent: 'Still here.' });
            return { data: { content: 'Still here.' } };
          },
          abort: async () => {},
          disconnect: async () => {},
        };
      }
    }
    const module = { CopilotClient, RuntimeConnection: { forStdio: (o: { path: string }) => ({ kind: 'stdio', ...o }) }, defineTool: (name: string, c: Record<string, unknown>) => ({ name, ...c }) };
    const { host } = hostFor('copilot', module, { quietMs: 150 });
    let final;
    for await (const a of host.stream(ctx(), 'card-payments', 'q')) final = a;
    expect(final!.parts.map((p) => p.text).join('')).toContain('Still here.');
  });
});

describe('the Codex adapter, on a stubbed SDK', () => {
  it('reports every event as a sign of life, so a Codex run that keeps working past the quiet limit is not stopped (#688)', async () => {
    class Codex {
      startThread() {
        return {
          runStreamed: async () => ({
            events: (async function* () {
              for (let i = 0; i < 6; i++) {
                await new Promise((r) => setTimeout(r, 60));
                yield { type: 'item.started', item: { type: 'reasoning' } };
              }
              yield { type: 'item.completed', item: { type: 'agent_message', text: 'Still here.' } };
              yield { type: 'turn.completed', usage: {} };
            })(),
          }),
        };
      }
    }
    const { host } = hostFor('codex', { Codex }, { quietMs: 150 });
    let final;
    for await (const a of host.stream(ctx(), 'card-payments', 'q')) final = a;
    expect(final!.parts.map((p) => p.text).join('')).toContain('Still here.');
  });

  it('serves the read tools over MCP for the run only, with the token in its env, and switches the rest of Codex off', async () => {
    const holder = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    const stub = codexStub(SCRIPT, holder);
    const { host, rec } = hostFor('codex', stub.module, { serveTools: (tools) => holder.serve(tools) });
    expectTheRules(await streamed(host), rec);
    const o = stub.seen.options!;
    expect(o.codexPathOverride).toBe('/usr/bin/codex');
    expect(o.configOverrides).toEqual(codexOverrides('http://127.0.0.1:1/api/agent/mcp'));
    expect((o.configOverrides as string[])[0]).toBe('mcp_servers={ toil_ui = { url = "http://127.0.0.1:1/api/agent/mcp", bearer_token_env_var = "TOIL_UI_MCP_TOKEN" } }');
    expect(CODEX_FEATURES_OFF).toEqual(expect.arrayContaining(['shell_tool', 'unified_exec', 'apps', 'plugins']));
    expect(JSON.stringify(o.configOverrides)).not.toContain((o.env as Record<string, string>)[TOKEN_ENV]);
    expect(stub.seen.thread).toMatchObject({ sandboxMode: 'read-only', approvalPolicy: 'never', webSearchMode: 'disabled', model: 'test-model' });
    expect(stub.seen.listed).not.toContain('jira_issue_update');
    // The grant ended with the run.
    expect(holder.size).toBe(0);
  });
});

describe('a failed or stopped run leaves the server up (#721)', () => {
  /**
   * Codex's SDK as it is: it spawns its CLI with the run's signal, listens for
   * the child's error only while it reads, and in its finally drops every
   * listener and kills the child, which takes a moment to exit. An abort in
   * that moment makes Node emit an error with no listener, which ends the
   * process, so a vitest run on the old host fails with an unhandled error.
   */
  function failingCodex(children: Array<import('node:child_process').ChildProcess>, fail: 'error' | 'stopped' = 'error') {
    class Codex {
      startThread() {
        return {
          runStreamed: async (_input: string, o: { signal?: AbortSignal }) => ({
            events: (async function* () {
              // A child that ignores SIGTERM for a moment, the way a CLI shutting down a session does.
              const child = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => setTimeout(() => process.exit(0), 300)); setInterval(() => {}, 1000)"], { signal: o.signal, stdio: 'ignore' });
              children.push(child);
              child.once('error', () => undefined);
              try {
                await new Promise((r) => setTimeout(r, 50));
                if (fail === 'stopped') await new Promise((r) => o.signal?.addEventListener('abort', r, { once: true }));
                yield { type: 'error', message: 'unexpected status 401 Unauthorized' };
              } finally {
                child.removeAllListeners();
                if (!child.killed) child.kill();
              }
            })(),
          }),
        };
      }
    }
    return { Codex };
  }
  const exited = (c: import('node:child_process').ChildProcess) => (c.exitCode !== null || c.signalCode !== null ? Promise.resolve() : new Promise((r) => c.once('exit', r)));

  it('ends a Codex run that answered 401 with a plain error, and the host answers the next question', async () => {
    const children: Array<import('node:child_process').ChildProcess> = [];
    const { host } = hostFor('codex', failingCodex(children), { quietMs: 60_000 });
    await expect(host.ask(ctx(), 'card-payments', 'q')).rejects.toThrow(/Codex failed: unexpected status 401 Unauthorized/);
    // Before the fix the abort after the failure landed while the child was still exiting, and Node threw.
    await Promise.all(children.map(exited));
    await expect(host.ask(ctx(), 'card-payments', 'q')).rejects.toThrow(/401/);
    await Promise.all(children.map(exited));
  });

  it("doesn't pass a person's Stop that comes after the run failed on to the agent's process", async () => {
    const children: Array<import('node:child_process').ChildProcess> = [];
    const { host } = hostFor('codex', failingCodex(children), { quietMs: 60_000 });
    const person = new AbortController();
    await expect(host.ask(ctx(person.signal), 'card-payments', 'q')).rejects.toThrow(/401/);
    person.abort();
    await Promise.all(children.map(exited));
  });

  it("stops a run on a person's Stop while it runs, with the stopped error", async () => {
    const children: Array<import('node:child_process').ChildProcess> = [];
    const { host } = hostFor('codex', failingCodex(children, 'stopped'), { quietMs: 60_000 });
    const person = new AbortController();
    setTimeout(() => person.abort(), 100);
    await expect(host.ask(ctx(person.signal), 'card-payments', 'q')).rejects.toThrow(/Codex was stopped before it finished/);
    await Promise.all(children.map(exited));
  });
});

describe('the composed prompt, on every adapter (#283)', () => {
  const style = { theme: 'crate', voice: true };
  const saved = { instructions: 'Answer in British English.', voice: null };
  const expected = systemPrompt('card-payments', FIXTURE_NOW, { voice: THEME_VOICES.get('crate')!.voice!, instructions: 'Answer in British English.' });

  async function systemOf(adapter: 'claude' | 'copilot' | 'codex', withStyle: typeof style | null): Promise<string> {
    const holder = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    const stub = adapter === 'claude' ? claudeStub(SCRIPT) : adapter === 'copilot' ? copilotStub(SCRIPT) : codexStub(SCRIPT, holder);
    const { host, dataDir } = hostFor(adapter, stub.module, adapter === 'codex' ? { serveTools: (tools) => holder.serve(tools) } : {});
    host.save({ ...host.status().settings, ...saved });
    expect(JSON.parse(readFileSync(agentSettingsFile(dataDir), 'utf8'))).toMatchObject(saved);
    for await (const _ of host.stream(ctx(), 'card-payments', 'hygiene', withStyle)) void _;
    if (adapter === 'claude') return (stub as ReturnType<typeof claudeStub>).seen.options!.systemPrompt as string;
    if (adapter === 'copilot') return ((stub as ReturnType<typeof copilotStub>).seen.session!.systemMessage as { content: string }).content;
    // Codex takes no separate system prompt, so Toil UI's goes first in the turn.
    const input = (stub as ReturnType<typeof codexStub>).seen.input!;
    expect(input.endsWith(`\n\nQuestion:\n${STARTERS.find((q) => q.id === 'hygiene')!.prompt('card-payments')}`)).toBe(true);
    return input.slice(0, input.indexOf('\n\nQuestion:\n'));
  }

  it.each(['claude', 'copilot', 'codex'] as const)('%s is sent the rules, then Crate\'s voice, then the instructions', async (adapter) => {
    const sent = await systemOf(adapter, style);
    expect(sent).toBe(expected);
    expect(sent).toBe(host0().systemPrompt('card-payments', style));
    expect(sent).toContain(STYLE_RULE);
  });

  it.each(['claude', 'copilot', 'codex'] as const)('%s is sent the rules and the instructions alone with the voice off', async (adapter) => {
    expect(await systemOf(adapter, { theme: 'crate', voice: false })).toBe(systemPrompt('card-payments', FIXTURE_NOW, { voice: null, instructions: 'Answer in British English.' }));
  });

  /** A host with the same saved words, for the prompt Settings shows. */
  function host0() {
    const { host } = hostFor('claude', claudeStub(SCRIPT).module);
    host.save({ ...host.status().settings, ...saved });
    return host;
  }
});

describe('the MCP endpoint\'s protocol', () => {
  it('initializes, lists, calls, and refuses a tool it lacks', async () => {
    const tools = cacheTools('card-payments', data, new Ledger());
    const init = (await answerMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, tools, 'v')) as { result: { protocolVersion: string; capabilities: object } };
    expect(init.result.protocolVersion).toBe('2025-06-18');
    expect(await answerMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools, 'v')).toBeNull();
    const call = (await answerMcp({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'owi_get', arguments: { id: 'corp-jira:PAY-101' } } }, tools, 'v')) as { result: { content: Array<{ text: string }> } };
    expect(call.result.content[0]!.text).toContain('corp-jira:PAY-101');
    const refused = (await answerMcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'jira_issue_update', arguments: {} } }, tools, 'v')) as { error: { message: string } };
    expect(refused.error.message).toMatch(/only its read tools/);
  });

  it('knows a grant only by its exact bearer token, and forgets it on close', () => {
    const grants = new McpGrants(() => 'u');
    const served = grants.serve([]);
    expect(grants.tools(`Bearer ${served.token}`)).toEqual([]);
    expect(grants.tools(`Bearer ${served.token}x`)).toBeUndefined();
    expect(grants.tools(served.token)).toBeUndefined();
    served.close();
    expect(grants.tools(`Bearer ${served.token}`)).toBeUndefined();
  });
});

describe('when an adapter cannot run', () => {
  it('names the package when the SDK is not installed', async () => {
    const { host } = hostFor('claude', null, { importer: async (s) => Promise.reject(Object.assign(new Error(`Cannot find package '${s}'`), { code: 'ERR_MODULE_NOT_FOUND' })) });
    await expect(host.ask(ctx(), 'card-payments', 'hygiene')).rejects.toThrow(/needs @anthropic-ai\/claude-agent-sdk, which isn't installed/);
    await expect(loadSdk({ label: 'Codex', package: '@openai/codex-sdk' }, async () => Promise.reject(Object.assign(new Error('x'), { code: 'ERR_MODULE_NOT_FOUND' })))).rejects.toBeInstanceOf(AgentError);
  });

  it('says plainly when the CLI is not on PATH, and never downloads one', async () => {
    const { host } = hostFor('codex', codexStub(SCRIPT, new McpGrants(() => '')).module, { isFile: () => false });
    const e = await host.ask(ctx(), 'card-payments', 'hygiene').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(AgentError);
    expect((e as AgentError).message).toBe('Toil UI found no codex on PATH, so it can\'t start the Codex CLI. It never downloads one.');
    expect((e as AgentError).fix).toMatch(/set its path in Settings/);
  });

  it('says so when the Toil project never synced', async () => {
    const { host } = hostFor('claude', claudeStub(SCRIPT).module);
    await expect(host.ask(ctx(), 'never-synced', 'q')).rejects.toThrow(/hasn't synced never-synced/);
  });

  it('with no adapter chosen, names the three, and still offers the starters a switched chat can ask (#344)', async () => {
    const dataDir = mkdtempSync(join(folder, 'host-none-'));
    const host = new AgentHost({ dataDir, version: 't', data: () => data, registry: registry.commands, execute: recordingExecute().execute, mapIds: () => [], serveTools: () => ({ url: '', token: '', close() {} }), fallback: noAgent(), installed: () => false, isFile: () => false, env: {}, platform: 'linux' });
    expect(host.kind).toBe('none');
    expect((await host.starters(ctx(), 'card-payments')).length).toBe(10);
    const e = (await host.ask(ctx(), 'card-payments', 'q').catch((x: unknown) => x)) as AgentError;
    expect(e.message).toContain('No agent is set up');
    for (const p of ['@anthropic-ai/claude-agent-sdk', '@github/copilot-sdk', '@openai/codex-sdk']) expect(e.fix).toContain(p);
    const status = host.status();
    expect(status.adapters.map((a) => [a.name, a.installed, a.cli.path])).toEqual([
      ['claude', false, null],
      ['copilot', false, null],
      ['codex', false, null],
    ]);
  });

  it('offers the ten starters, each scoped to the Toil project, once an adapter is chosen', async () => {
    const { host } = hostFor('claude', claudeStub(SCRIPT).module);
    expect((await host.starters(ctx(), 'card-payments')).map((s) => s.label)).toEqual(['Stand-up digest', 'Why is this sprint at risk?', 'Backlog hygiene', 'Dependency risk', "What's stuck in review, and why?", 'What happened yesterday?', "Who's overloaded or blocked?", 'Prepare my 1:1 notes for <person>', 'Which items are ready for an agent?', 'Release notes']);
    for (const s of STARTERS) expect(s.prompt('card-payments')).toContain('"card-payments"');
  });
});

describe('finding the CLI', () => {
  const look = (over: Partial<Parameters<typeof findCli>[0]>) => findCli({ label: 'Claude Code', command: 'claude', env: {}, platform: 'linux', isFile: () => false, cwd: '/work', path: posix, ...over });

  it('skips relative PATH entries and the working directory, as git does, but not a home inside it', () => {
    const planted = (p: string) => p.endsWith('/claude');
    expect(look({ env: { PATH: '.:bin:/work:/work/node_modules/.bin:/usr/bin' }, isFile: planted })).toBe('/usr/bin/claude');
    expect(() => look({ env: { PATH: '.:bin:/work/tools' }, isFile: planted })).toThrow(/found no claude on PATH/);
    // A home inside the working directory stays searchable, as git's rule has it; the working directory itself never is.
    expect(look({ cwd: '/home', home: '/home/you', env: { PATH: '/home:/home/you/.local/bin' }, isFile: planted })).toBe('/home/you/.local/bin/claude');
    const exe = win32.join('C:\\tools', 'claude.exe');
    expect(look({ platform: 'win32', path: win32, cwd: 'C:\\repo', env: { Path: '.;C:\\repo;C:\\REPO\\bin;C:\\tools' }, isFile: (p) => p.toLowerCase().endsWith('claude.exe') })).toBe(exe);
  });

  it('takes the configured path first, and refuses one that is missing or relative', () => {
    expect(look({ configured: '/opt/claude/bin/claude', isFile: (p) => p === '/opt/claude/bin/claude', env: { PATH: '/usr/bin' } })).toBe('/opt/claude/bin/claude');
    expect(() => look({ configured: '/opt/nope/claude' })).toThrow("Claude Code isn't at /opt/nope/claude, the path set in Settings.");
    expect(() => look({ configured: 'claude' })).toThrow(/isn't an absolute path/);
  });

  it('searches PATH in order on POSIX', () => {
    expect(look({ env: { PATH: '/a:/b' }, isFile: (p) => p === posix.join('/b', 'claude'), path: posix })).toBe('/b/claude');
  });

  it('prefers a .exe on Windows, and calls a .cmd shim a shim, with the fix', () => {
    const exe = win32.join('C:\\tools', 'claude.exe');
    expect(look({ platform: 'win32', env: { Path: 'C:\\shims;C:\\tools', PATHEXT: '.COM;.EXE;.BAT;.CMD' }, isFile: (p) => p === exe || p === win32.join('C:\\shims', 'claude.cmd'), path: win32 })).toBe(exe);
    expect(() => look({ platform: 'win32', env: { Path: 'C:\\shims' }, isFile: (p) => p === win32.join('C:\\shims', 'claude.cmd'), path: win32 })).toThrow(/Windows command shim the SDK can't start/);
    expect(() => look({ platform: 'win32', env: { Path: 'C:\\shims' }, isFile: (p) => p === win32.join('C:\\shims', 'claude.cmd'), path: win32 })).toThrow(expect.objectContaining({ fix: 'Set the CLI path in Settings to the claude executable itself (claude.exe).' }));
  });
});

describe('the agent settings', () => {
  it('are saved in the data folder, never toil\'s, and hold no secret', () => {
    const { host, dataDir } = hostFor('claude', claudeStub(SCRIPT).module);
    host.save({ adapter: 'codex', model: 'gpt-5', cliPath: null, endpoint: null });
    expect(agentSettingsFile(dataDir)).toBe(join(dataDir, 'agent.json'));
    expect(JSON.parse(readFileSync(agentSettingsFile(dataDir), 'utf8'))).toEqual({ adapter: 'codex', model: 'gpt-5', cliPath: null, endpoint: null, instructions: null, voice: null, models: { codex: 'gpt-5' }, cliPaths: {} });
    expect(loadAgentSettings(dataDir).adapter).toBe('codex');
    expect(host.kind).toBe('codex');
  });

  it('refuse a key, an endpoint for anything but Claude, a relative CLI path and an unknown adapter', () => {
    expect(() => checkAgentSettings({ adapter: 'claude', apiKey: 'sk-x' })).toThrow(/have no "apiKey"/);
    expect(() => checkAgentSettings({ adapter: 'codex', endpoint: 'bedrock' })).toThrow(/Only the Claude adapter takes an endpoint/);
    expect(() => checkAgentSettings({ adapter: 'claude', cliPath: 'bin/claude' }, posix.isAbsolute)).toThrow(/absolute path/);
    expect(() => checkAgentSettings({ adapter: 'gemini' })).toThrow(/no adapter "gemini"/);
    expect(checkAgentSettings({ adapter: 'claude', model: ' ', endpoint: '' })).toEqual({ adapter: 'claude', model: null, cliPath: null, endpoint: null, instructions: null, voice: null, models: {}, cliPaths: {} });
  });

  it("keep the person's instructions and custom voice as plain text, up to 4,000 characters each (#283)", () => {
    expect(checkAgentSettings({ adapter: 'none', instructions: '  Answer in British English.\r\nLead with risks.  ', voice: '' })).toMatchObject({ instructions: 'Answer in British English.\nLead with risks.', voice: null });
    expect(checkAgentSettings({ voice: 'x'.repeat(4000) }).voice).toHaveLength(4000);
    expect(() => checkAgentSettings({ instructions: 'x'.repeat(4001) })).toThrow(/at most 4000 characters, and is 4001/);
    expect(() => checkAgentSettings({ voice: 42 })).toThrow(/custom voice must be text/);
    expect(() => checkAgentSettings({ instructions: 'hidden\u0000text' })).toThrow(/control or invisible character/);
    expect(() => checkAgentSettings({ voice: 'quiet\u202Ereversed' })).toThrow(/invisible/);
    expect(() => checkAgentSettings({ voice: 'zero\u200Bwidth' })).toThrow(/invisible/);
    expect(checkAgentSettings({ instructions: 'tabs\tand\nlines, and é' }).instructions).toBe('tabs\tand\nlines, and é');
    // An agent.json from before #283 has neither, and loads with both empty.
    const dataDir = mkdtempSync(join(folder, 'old-'));
    writeFileSync(agentSettingsFile(dataDir), JSON.stringify({ adapter: 'codex', model: null, cliPath: null, endpoint: null }));
    expect(loadAgentSettings(dataDir)).toMatchObject({ adapter: 'codex', instructions: null, voice: null });
  });

  it('a broken file leaves the agent unset and says which file and why', () => {
    const dataDir = mkdtempSync(join(folder, 'broken-'));
    writeFileSync(agentSettingsFile(dataDir), '{ nope');
    const host = new AgentHost({ dataDir, version: 't', data: () => data, registry: registry.commands, execute: recordingExecute().execute, mapIds: () => [], serveTools: () => ({ url: '', token: '', close() {} }), fallback: noAgent() });
    expect(host.kind).toBe('none');
    expect(host.status().problem).toMatch(/agent\.json can't be used/);
  });
});

describe("the agent CLI's environment", () => {
  const leaked = (env: Record<string, unknown>) => ['TOIL_JIRA_TOKEN', 'GITHUB_TOKEN', 'SYSTEM_ACCESSTOKEN'].filter((k) => k in env);

  it('passes USER through the Claude SDK so its CLI can find the macOS sign-in (#489)', async () => {
    const claude = claudeStub(SCRIPT);
    const { host, env } = hostFor('claude', claude.module, { platform: 'darwin' });
    env.USER = 'you';
    await streamed(host);
    expect(claude.seen.options!.env).toMatchObject({ USER: 'you', HOME: '/home/you' });
    expect(leaked(claude.seen.options!.env as Record<string, string>)).toEqual([]);
  });

  it.each(['claude', 'copilot', 'codex'] as const)('preserves only the exact USER identity variable for %s', (adapter) => {
    expect(agentEnv({ USER: 'you', USER_TOKEN: 'secret', TOIL_JIRA_TOKEN: 'secret', GITHUB_TOKEN: 'secret' }, adapter)).toEqual({ USER: 'you' });
    expect(agentEnv({ USER: undefined }, adapter)).toEqual({});
  });

  it('is an allowlist per adapter: toil and CI tokens never reach any CLI, each CLI keeps its own sign-in', async () => {
    const claude = claudeStub(SCRIPT);
    await streamed(hostFor('claude', claude.module).host);
    const c = claude.seen.options!.env as Record<string, string>;
    expect(leaked(c)).toEqual([]);
    expect(c).toMatchObject({ PATH: '/usr/bin', HOME: '/home/you', ANTHROPIC_API_KEY: 'claude-own', HTTPS_PROXY: 'http://proxy.imagile.dev:8080' });
    expect(c).not.toHaveProperty('OPENAI_API_KEY');

    const copilot = copilotStub(SCRIPT);
    await streamed(hostFor('copilot', copilot.module).host);
    const p = (copilot.seen.client!.connection as { env: Record<string, string> }).env;
    expect(leaked(p)).toEqual([]);
    expect(p).toEqual({ PATH: '/usr/bin', HOME: '/home/you', COPILOT_GITHUB_TOKEN: 'copilot-own', HTTPS_PROXY: 'http://proxy.imagile.dev:8080' });

    const holder = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    const codex = codexStub(SCRIPT, holder);
    await streamed(hostFor('codex', codex.module, { serveTools: (t) => holder.serve(t) }).host);
    const x = codex.seen.options!.env as Record<string, string>;
    expect(leaked(x)).toEqual([]);
    expect(Object.keys(x).sort()).toEqual(['CODEX_HOME', 'HOME', 'HTTPS_PROXY', 'OPENAI_API_KEY', 'PATH', TOKEN_ENV].sort());
  });

  it('agentEnv drops everything off the list', () => {
    expect(agentEnv({ PATH: '/bin', TOIL_CONFIG: '/x', GH_TOKEN: 'g', NPM_TOKEN: 'n', CODEX_HOME: '/c', ANTHROPIC_API_KEY: 'a' }, 'codex')).toEqual({ PATH: '/bin', CODEX_HOME: '/c' });
  });
});

describe('the run count', () => {
  it('is taken before the SDK loads and given back whatever fails, so a third question waits and a failed load frees its place', async () => {
    let release: (e: unknown) => void = () => {};
    const blocked = new Promise<never>((_, reject) => (release = reject));
    const { host } = hostFor('claude', null, { importer: () => blocked });
    const first = host.ask(ctx(), 'card-payments', 'q').catch((e: unknown) => e);
    const second = host.ask(ctx(), 'card-payments', 'q').catch((e: unknown) => e);
    await new Promise((r) => setTimeout(r, 0));
    expect(host.active).toBe(2);
    await expect(host.ask(ctx(), 'card-payments', 'q')).rejects.toThrow('2 questions are already running.');
    release(Object.assign(new Error("Cannot find package '@anthropic-ai/claude-agent-sdk'"), { code: 'ERR_MODULE_NOT_FOUND' }));
    expect(await first).toBeInstanceOf(AgentError);
    expect(await second).toBeInstanceOf(AgentError);
    expect(host.active).toBe(0);
  });

  it('is given back after a CLI search fails, and after an answer', async () => {
    const missing = hostFor('codex', codexStub(SCRIPT, new McpGrants(() => '')).module, { isFile: () => false }).host;
    await missing.ask(ctx(), 'card-payments', 'q').catch(() => undefined);
    expect(missing.active).toBe(0);
    const { host } = hostFor('claude', claudeStub(SCRIPT).module);
    await host.ask(ctx(), 'card-payments', 'q');
    expect(host.active).toBe(0);
  });
});

describe('a CLI path in Settings', () => {
  it("must name the adapter's own CLI", () => {
    expect(checkAgentSettings({ adapter: 'claude', cliPath: '/opt/bin/claude' }, posix.isAbsolute, 'linux').cliPath).toBe('/opt/bin/claude');
    expect(() => checkAgentSettings({ adapter: 'claude', cliPath: '/bin/sh' }, posix.isAbsolute, 'linux')).toThrow('The CLI path must end in claude, the claude adapter\'s own CLI, not "sh".');
    expect(() => checkAgentSettings({ adapter: 'codex', cliPath: '/opt/bin/claude' }, posix.isAbsolute, 'linux')).toThrow(/must end in codex/);
    expect(() => checkAgentSettings({ adapter: 'claude', cliPath: '/opt/bin/claude.exe' }, posix.isAbsolute, 'linux')).toThrow(/must end in claude,/);
    expect(() => checkAgentSettings({ adapter: 'none', cliPath: '/opt/bin/claude' }, posix.isAbsolute, 'linux')).toThrow(/needs an adapter/);
  });

  it('takes .exe on Windows, in any case, but not a .cmd shim the SDKs cannot start', () => {
    for (const p of ['C:\\Tools\\codex.exe', 'C:\\Tools\\CODEX.EXE', 'C:\\Tools\\codex']) expect(checkAgentSettings({ adapter: 'codex', cliPath: p }, win32.isAbsolute, 'win32').cliPath).toBe(p);
    for (const p of ['C:\\Windows\\System32\\cmd.exe', 'C:\\Tools\\codex.cmd']) expect(() => checkAgentSettings({ adapter: 'codex', cliPath: p }, win32.isAbsolute, 'win32')).toThrow(/must end in codex or codex.exe,/);
  });

  it('must be on a local drive on Windows: network, device and rootless paths are refused', () => {
    for (const p of ['C:/Tools/codex.exe', 'd:\\codex.exe']) expect(checkAgentSettings({ adapter: 'codex', cliPath: p }, win32.isAbsolute, 'win32').cliPath).toBe(p);
    for (const p of ['\\\\host\\share\\codex.exe', '//host/share/codex.exe', '\\/host/share/codex.exe', '\\\\?\\C:\\Tools\\codex.exe', '\\\\.\\C:\\Tools\\codex.exe', '\\??\\C:\\Tools\\codex.exe', '\\Tools\\codex.exe']) {
      expect(() => checkAgentSettings({ adapter: 'codex', cliPath: p }, win32.isAbsolute, 'win32'), p).toThrow(/must (be on a local drive|be an absolute path)/);
    }
    // Elsewhere a leading // is an ordinary absolute path, and nothing is contacted.
    expect(checkAgentSettings({ adapter: 'codex', cliPath: '/opt/bin/codex' }, posix.isAbsolute, 'linux').cliPath).toBe('/opt/bin/codex');
  });
});

describe('Latest', () => {
  it('yields the newest value, then ends or throws', async () => {
    const l = new Latest<number>();
    l.push(1);
    l.push(2);
    l.end();
    const seen = [];
    for await (const v of l) seen.push(v);
    expect(seen).toEqual([2]);
    const bad = new Latest<number>();
    bad.end(new Error('boom'));
    await expect((async () => {
      for await (const _ of bad) void _;
    })()).rejects.toThrow('boom');
  });
});

// Unused runtimes are still constructed, so their names stay in step with the settings.
it('the three runtimes are the three adapters the settings name', () => {
  const runtimes: Runtime[] = [claudeRuntime('t'), copilotRuntime(), codexRuntime()];
  expect(runtimes.map((r) => [r.name, r.package, r.command])).toEqual([
    ['claude', '@anthropic-ai/claude-agent-sdk', 'claude'],
    ['copilot', '@github/copilot-sdk', 'copilot'],
    ['codex', '@openai/codex-sdk', 'codex'],
  ]);
});

describe('the assignee a tool reports', () => {
  it('is the person\'s login when the tracker gives no name, as GitHub does, and filters on it', async () => {
    const github = cacheData(cache, 'checkout-web')!;
    const assigned = github.items().filter((i) => i.assignee);
    expect(assigned.length).toBeGreaterThan(0);
    const tools = cacheTools('checkout-web', github, new Ledger());
    const all = (await tool(tools, 'owi_query').run({ limit: 50 })) as { items: Array<{ id: string; assignee: string | null }> };
    for (const item of assigned) {
      const expected = item.assignee!.name ?? item.assignee!.id;
      expect(all.items.find((i) => i.id === item.id)?.assignee).toBe(expected);
    }
    const one = assigned[0]!;
    const login = one.assignee!.name ?? one.assignee!.id;
    const filtered = (await tool(tools, 'owi_query').run({ assignee: login, limit: 50 })) as { items: Array<{ id: string }> };
    expect(filtered.items.map((i) => i.id)).toContain(one.id);
  });
});

describe("Toil UI's own Codex home (#300)", () => {
  const sameFile = (a: string, b: string) => statSync(a, { bigint: true }).ino === statSync(b, { bigint: true }).ino;

  it("is where Codex runs: its own config.toml, and auth.json linked to the user's, not copied", async () => {
    const holder = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    const stub = codexStub(SCRIPT, holder);
    const { host, dataDir, env: given } = hostFor('codex', stub.module, { serveTools: (tools) => holder.serve(tools) });
    await streamed(host);
    const env = stub.seen.options!.env as Record<string, string>;
    const home = toilCodexHome(dataDir);
    expect(env.CODEX_HOME).toBe(home);
    expect(readFileSync(join(home, 'config.toml'), 'utf8')).toBe(TOIL_CODEX_CONFIG);
    const theirs = join(given.CODEX_HOME!, 'auth.json');
    expect(sameFile(theirs, join(home, 'auth.json'))).toBe(true);
    // One file under two names: a token Codex refreshes in Toil UI's home is the user's token too.
    writeFileSync(join(home, 'auth.json'), '{"auth_mode":"chatgpt","refreshed":true}\n');
    expect(readFileSync(theirs, 'utf8')).toContain('refreshed');
    // Only toil_ui and the features: nothing from any user config is named, because none is read.
    expect(stub.seen.options!.configOverrides).toEqual(codexOverrides('http://127.0.0.1:1/api/agent/mcp'));
  });

  it('rewrites its config.toml and replaces a copied auth.json with the link', () => {
    const theirs = userCodex();
    const home = toilCodexHome(mkdtempSync(join(folder, 'data-')));
    prepareCodexHome(home, { CODEX_HOME: theirs }, 'linux');
    writeFileSync(join(home, 'config.toml'), '[mcp_servers.left_behind]\ncommand = "x"\n');
    rmSync(join(home, 'auth.json'));
    writeFileSync(join(home, 'auth.json'), '{"stale":true}\n');
    // A copy left from before is older than the user's sign-in.
    utimesSync(join(home, 'auth.json'), new Date(2020, 0, 1), new Date(2020, 0, 1));
    prepareCodexHome(home, { CODEX_HOME: theirs }, 'linux');
    expect(readFileSync(join(home, 'config.toml'), 'utf8')).toBe(TOIL_CODEX_CONFIG);
    expect(sameFile(join(theirs, 'auth.json'), join(home, 'auth.json'))).toBe(true);
  });

  it("refuses, and keeps both files, when its auth.json is newer than the user's: a split link may hold the only live token", () => {
    const theirs = userCodex();
    const home = toilCodexHome(mkdtempSync(join(folder, 'data-')));
    prepareCodexHome(home, { CODEX_HOME: theirs }, 'linux');
    rmSync(join(home, 'auth.json'));
    writeFileSync(join(home, 'auth.json'), '{"refreshed":true}\n');
    utimesSync(join(theirs, 'auth.json'), new Date(2020, 0, 1), new Date(2020, 0, 1));
    expect(() => prepareCodexHome(home, { CODEX_HOME: theirs }, 'linux')).toThrow(/is newer than yours .* no longer one file/);
    expect(readFileSync(join(home, 'auth.json'), 'utf8')).toContain('refreshed');
    expect(readFileSync(join(theirs, 'auth.json'), 'utf8')).toContain('chatgpt');
  });

  it('drops the link once the user signs out, and then refuses unless CODEX_API_KEY signs in', () => {
    const theirs = userCodex();
    const home = toilCodexHome(mkdtempSync(join(folder, 'data-')));
    prepareCodexHome(home, { CODEX_HOME: theirs }, 'linux');
    rmSync(join(theirs, 'auth.json'));
    expect(() => prepareCodexHome(home, { CODEX_HOME: theirs }, 'linux')).toThrow(AgentError);
    expect(existsSync(join(home, 'auth.json'))).toBe(false);
    try {
      prepareCodexHome(home, { CODEX_HOME: theirs }, 'linux');
    } catch (e) {
      expect((e as AgentError).message).toBe(`Toil UI runs Codex in a Codex home of its own and signs in with your Codex's auth.json, but there is none at ${join(theirs, 'auth.json')}.`);
      expect((e as AgentError).fix).toMatch(/codex login.*CODEX_API_KEY.*another adapter/);
    }
    expect(() => prepareCodexHome(home, { CODEX_HOME: theirs, CODEX_API_KEY: 'sk-own' }, 'linux')).not.toThrow();
    expect(existsSync(join(home, 'auth.json'))).toBe(false);
  });

  it("finds the user's Codex home from CODEX_HOME, else .codex in the home folder", () => {
    expect(userCodexHome({ CODEX_HOME: '/opt/codex', HOME: '/home/you' }, 'linux')).toBe('/opt/codex');
    expect(userCodexHome({ HOME: '/home/you' }, 'linux')).toBe(join('/home/you', '.codex'));
    expect(userCodexHome({ USERPROFILE: 'C:\\Users\\you', HOME: '/c/Users/you' }, 'win32')).toBe(join('C:\\Users\\you', '.codex'));
  });

  it("serves toil_ui as the only MCP server and switches Codex's own reach off", () => {
    const overrides = codexOverrides('http://127.0.0.1:1/api/agent/mcp');
    expect(overrides.filter((o) => o.startsWith('mcp_servers'))).toEqual(['mcp_servers={ toil_ui = { url = "http://127.0.0.1:1/api/agent/mcp", bearer_token_env_var = "TOIL_UI_MCP_TOKEN" } }']);
    expect(overrides.slice(1)).toEqual(CODEX_FEATURES_OFF.map((f) => `features.${f}=false`));
  });
});

/** What the people tools return, as far as these tests read it. */
type Brief = { key: string; name: string; kind: string; inProgress: unknown[]; blocked: unknown[]; reviewsWaitingOnThem: Array<{ id: string }>; openPullRequests: unknown[] };
type PeopleList = { rule: string; wipLimitPerPerson: number | null; notes: string[]; people: Brief[]; unmapped: Brief[]; suggestedMatches: unknown[]; team: { unassignedInSprint: unknown } };
type PersonGet = { person: Brief & { recentActivity: unknown[] }; error?: string; people?: Array<{ key: string; name: string }> };

describe('the people tools (#292)', () => {
  const now = () => FIXTURE_NOW;
  const of = (name: string) => cacheData(cache, name)!;
  const fixture = fixtureExecute();
  const peopleTools_ = (name: string, ledger: Ledger) => peopleTools(name, of(name), ledger, toilProjectReader(fixture.execute, name), now);

  it("people_list reads the Toil project's people from the synced projects show, with each plate, and vouches for every id it names", async () => {
    const ledger = new Ledger();
    const r = (await tool(peopleTools_('card-payments', ledger), 'people_list').run({})) as PeopleList;
    // The toil project is read live, as the cache never holds it: read-only, and labelled as Toil UI.
    expect(fixture.calls.at(-1)).toMatchObject({ command: 'projects show', input: { toilProject: 'card-payments' }, ok: true });
    expect(r.rule).toContain('never rank, score or compare people');
    expect(r.wipLimitPerPerson).toBe(2);
    expect(r.people.map((p: { name: string }) => p.name)).toEqual(['A. Chen', 'J. Smith', 'R. Patel']);
    const chen = r.people[0]!;
    expect(chen.inProgress).toEqual([{ id: 'corp-jira:PAY-104', title: expect.any(String), status: 'In Review', daysInStatus: 5.9 }]);
    expect(chen.blocked).toEqual([{ id: 'corp-jira:PAY-102', title: expect.any(String), blockedBy: [{ id: 'corp-jira:PAY-101', status: 'In Progress', inToilProject: true }] }]);
    expect(r.people[1]!.reviewsWaitingOnThem.map((x: { id: string }) => x.id)).toEqual(['corp-bitbucket:PAY/payments-core#305']);
    expect(r.unmapped.map((p: { key: string }) => p.key)).toEqual(['id:bitbucket:achen']);
    expect(r.suggestedMatches).toEqual([{ accounts: ['bitbucket:achen'], probably: 'A. Chen', sharedEmail: 'you@example.com', applyWith: 'projects person' }]);
    expect(r.team.unassignedInSprint).toEqual({ sprint: 'Sprint 42', ids: ['corp-jira:PAY-103', 'corp-jira:PAY-107'] });
    for (const id of ['corp-jira:PAY-104', 'corp-jira:PAY-102', 'corp-jira:PAY-101', 'corp-bitbucket:PAY/payments-core#305', 'corp-jira:PAY-103']) expect(ledger.ids.has(id), id).toBe(true);
  });

  it('person_get finds someone by key, name or account, with their recent activity, or names who there is', async () => {
    const tools = (ledger: Ledger) => peopleTools_('checkout-web', ledger);
    const get = async (person: string, ledger = new Ledger()) => (await tool(tools(ledger), 'person_get').run({ person })) as PersonGet;
    const ledger = new Ledger();
    const ada = await get('ada d.', ledger);
    expect(ada.person).toMatchObject({ key: 'person:Ada D.', kind: 'human', reviewsWaitingOnThem: [{ id: 'bitbucket-cloud:imagile/checkout-sdk#12' }, { id: 'github:imagile/payments-web#52' }] });
    expect(ada.person.openPullRequests).toEqual([expect.objectContaining({ id: 'github:imagile/payments-web#51', waitingOn: 'checks', writtenWithAgent: 'Claude' })]);
    expect(ada.person.recentActivity[0]).toEqual({ kind: 'moved', at: expect.any(String), id: 'github:imagile/payments-web#44', from: 'open', to: 'closed' });
    expect(ledger.ids.has('github:imagile/payments-web#50')).toBe(true);
    expect((await get('person:Claude')).person.kind).toBe('agent');
    expect((await get('github:bo-web')).person.name).toBe('Bo W.');
    const none = await get('Nobody');
    expect(none.error).toBe('Nobody in checkout-web is "Nobody". Use people_list for the names and keys.');
    expect(none.people?.map((p) => p.key)).toEqual(['person:Ada D.', 'person:Bo W.', 'person:Claude', 'id:bitbucket:557058:abc12345-0000-0000-0000-000000000010']);
  });

  it('works with no people section: every account is unmapped, and nothing is suggested', async () => {
    const r = (await tool(peopleTools_('settlement', new Ledger()), 'people_list').run({})) as PeopleList;
    expect(r.people).toEqual([]);
    const failing = peopleTools('settlement', of('settlement'), new Ledger(), async () => ({ toilProject: null, error: 'toil projects show settlement failed: it broke.' }), now);
    expect(((await tool(failing, 'people_list').run({})) as PeopleList).notes).toEqual(['toil projects show settlement failed: it broke. So nobody is mapped, and no limit is known.']);
    expect(r.wipLimitPerPerson).toBeNull();
    expect(r.unmapped.map((p: { name: string }) => p.name)).toEqual(['D. Okafor', 'J. Park', 'K. Nakamura', 'M. Lind']);
  });
});

/** What the readiness tools return, as far as these tests read it. */
type VerdictBrief = { id: string; verdict: string; notReadyBecause: Array<{ check: string; state: string; reason: string }> };
type ReadinessList = { rule: string; openByVerdict: Record<string, number>; notes: string[]; total: number; items: VerdictBrief[]; settings: { sources: string[]; repositories: string[]; areas: Record<string, { acceptanceCriteriaField: string | null; minWords: number }> } };

describe('the readiness tools (#307)', () => {
  const of = (name: string) => cacheData(cache, name)!;
  const fixture = fixtureExecute();
  const tools = (name: string, ledger: Ledger) => readinessTools(name, of(name), ledger, toilProjectReader(fixture.execute, name));

  it('readiness_list gives every open item its verdict and why, with the settings it used, and vouches for every id it names', async () => {
    const ledger = new Ledger();
    const r = (await tool(tools('card-payments', ledger), 'readiness_list').run({})) as ReadinessList;
    expect(fixture.calls.at(-1)).toMatchObject({ command: 'projects show', input: { toilProject: 'card-payments' }, ok: true });
    expect(r.rule).toContain('with no model call');
    expect(r.openByVerdict).toEqual({ ready: 0, thin: 3, blocked: 2, unread: 1 });
    // card-payments names ticket rules (#657); with no check to read, they are said to be unread, never passed.
    expect(r.settings).toEqual({ sources: ['jira', 'bitbucket', 'jenkins'], repositories: ['payments-core'], areas: expect.objectContaining({ jira: expect.objectContaining({ acceptanceCriteriaField: 'customfield_10500', minWords: 20 }) }), ticketRules: ['user-story', 'acceptance-checklist', 'bug-repro'], ticketRulesRead: 'unread' });
    expect(r.items.map((i) => [i.id, i.verdict])).toEqual([
      ['corp-jira:PAY-100', 'thin'],
      // Every other check passes, but its ticket rules weren't read, so it isn't known to be ready (principle 12).
      ['corp-jira:PAY-101', 'unread'],
      ['corp-jira:PAY-102', 'blocked'],
      ['corp-jira:PAY-103', 'blocked'],
      ['corp-jira:PAY-104', 'thin'],
      ['corp-jira:PAY-107', 'thin'],
    ]);
    expect(r.items[2]!.notReadyBecause[0]).toEqual({ check: 'Blockers', state: 'fail', reason: 'Blocked by [[corp-jira:PAY-101]] (In Progress).' });
    for (const id of ['corp-jira:PAY-100', 'corp-jira:PAY-101', 'corp-jira:PAY-107']) expect(ledger.ids.has(id), id).toBe(true);
    // A Done example a row cites is vouched for too.
    expect([...ledger.ids].some((id) => ['corp-jira:PAY-92', 'corp-jira:PAY-95', 'corp-jira:PAY-98', 'corp-jira:PAY-105'].includes(id))).toBe(true);
    const ready = (await tool(tools('card-payments', new Ledger()), 'readiness_list').run({ verdict: 'ready' })) as ReadinessList;
    expect(ready.items.map((i) => i.id)).toEqual([]);
    const unread = (await tool(tools('card-payments', new Ledger()), 'readiness_list').run({ verdict: 'unread' })) as ReadinessList;
    expect(unread.items.map((i) => i.id)).toEqual(['corp-jira:PAY-101']);
    expect(unread.items[0]!.notReadyBecause).toEqual([{ check: 'Ticket rules', state: 'skipped', reason: 'Not read yet.' }]);
    expect(r.rule).toContain('never treat an unread item as ready');
    const withDone = (await tool(tools('card-payments', new Ledger()), 'readiness_list').run({ includeDone: true, limit: 2 })) as ReadinessList & { more?: string };
    expect(withDone.total).toBe(12);
    expect(withDone.more).toBe('10 more match; narrow with verdict or raise limit (max 200).');
  });

  it('readiness_get gives all five rows for one item, or says it has none', async () => {
    const r = (await tool(tools('checkout-web', new Ledger()), 'readiness_get').run({ id: 'github:imagile/payments-web#41' })) as VerdictBrief & { rows: Array<{ check: string; state: string; source: string }> };
    expect(r.verdict).toBe('ready');
    expect(r.rows.map((x) => [x.check, x.state])).toEqual([['Acceptance criteria', 'pass'], ['Description', 'pass'], ['Done state', 'pass'], ['Blockers', 'pass'], ['Scope', 'pass']]);
    expect(((await tool(tools('checkout-web', new Ledger()), 'readiness_get').run({ id: 'nope' })) as { error: string }).error).toBe('The cache holds no item "nope" in checkout-web. Use readiness_list or owi_query to find ids.');
  });

  it("carries the ticket rules as the AI agent judged them (#657): a story judged to miss one is thin, and its row says why and whose reading it is", async () => {
    const rules = fixtureStandards(fixture.execute);
    const data = { ...of('card-payments'), rules: async () => readingOf(await rules.read('card-payments')) };
    const r = (await tool(readinessTools('card-payments', data, new Ledger(), toilProjectReader(fixture.execute, 'card-payments')), 'readiness_get').run({ id: 'corp-jira:PAY-103' })) as VerdictBrief & { rows: Array<{ check: string; state: string; reason: string; judgedBy?: string }> };
    expect(r.rows.map((x) => [x.check, x.state])).toContainEqual(['Acceptance criteria as a checklist', 'thin']);
    expect(r.rows.map((x) => [x.check, x.state])).toContainEqual(['Written as a user story', 'thin']);
    expect(r.rows.find((x) => x.check === 'Acceptance criteria as a checklist')!.judgedBy).toBe("The sample's scripted agent");
    const unjudged = (await tool(readinessTools('card-payments', data, new Ledger(), toilProjectReader(fixture.execute, 'card-payments')), 'readiness_get').run({ id: 'corp-jira:PAY-107' })) as VerdictBrief & { rows: Array<{ check: string; state: string; reason: string }> };
    expect(unjudged.rows).toContainEqual(expect.objectContaining({ check: 'Acceptance criteria as a checklist', state: 'skipped', reason: 'Not judged yet.' }));
    expect(r.notReadyBecause.map((w) => w.check)).toContain('Acceptance criteria as a checklist');
    const ok = (await tool(readinessTools('card-payments', data, new Ledger(), toilProjectReader(fixture.execute, 'card-payments')), 'readiness_get').run({ id: 'corp-jira:PAY-101' })) as VerdictBrief & { rows: Array<{ check: string; state: string }> };
    expect(ok.rows.map((x) => [x.check, x.state])).toContainEqual(['Acceptance criteria as a checklist', 'pass']);
    expect(ok.verdict).toBe('ready');
  });

  it("says so when the Toil project can't be read, and every item then fails scope", async () => {
    const failing = readinessTools('settlement', of('settlement'), new Ledger(), async () => ({ toilProject: null, error: 'toil projects show settlement failed: it broke.' }));
    const r = (await tool(failing, 'readiness_list').run({})) as ReadinessList;
    expect(r.notes).toEqual(['toil projects show settlement failed: it broke. So no source, repository or readiness setting is known, and every item fails scope.']);
    expect(new Set(r.items.map((i) => i.verdict))).toEqual(new Set(['blocked']));
  });
});

describe('each question, as an agent run for the worklog (#308)', () => {
  it('is recorded as it starts and again when it finishes, with its answer, citations and proposals', async () => {
    const runs: AgentRun[] = [];
    const { host } = hostFor('claude', claudeStub(SCRIPT).module, { onRun: (r) => void runs.push(structuredClone(r)) });
    const versions = await streamed(host);
    expect(runs.map((r) => r.outcome)).toEqual(['running', 'finished']);
    const [start, end] = runs;
    expect(start).toMatchObject({ kind: 'ask', toilProject: 'card-payments', prompt: 'Backlog hygiene', by: 'Claude (test-model)', startedAt: FIXTURE_NOW, finishedAt: null, answer: null });
    expect(end!.id).toBe(start!.id);
    expect(end).toMatchObject({ finishedAt: FIXTURE_NOW, citations: versions.at(-1)!.citations, unverified: ['corp-jira:PAY-999'] });
    expect(end!.proposals.map((p) => p.command)).toEqual(['jira issue update']);
    expect(end!.answer).toBe(versions.at(-1)!.parts.map((p) => p.text).join('\n\n'));
  });

  it('is recorded as failed, with why, when the agent fails', async () => {
    const runs: AgentRun[] = [];
    const missing = hostFor('codex', codexStub(SCRIPT, new McpGrants(() => '')).module, { isFile: () => false, onRun: (r) => void runs.push(structuredClone(r)) }).host;
    await missing.ask(ctx(), 'card-payments', 'q').catch(() => undefined);
    expect(runs.map((r) => r.outcome)).toEqual(['running', 'failed']);
    expect(runs[1]!.error).toMatch(/codex/i);
  });

  it('is recorded as stopped when the person leaves mid-answer, with what it had said', async () => {
    const runs: AgentRun[] = [];
    const { host } = hostFor('claude', claudeStub(SCRIPT).module, { onRun: (r) => void runs.push(structuredClone(r)) });
    for await (const a of host.stream(ctx(), 'card-payments', 'hygiene')) if (a.parts.length) break;
    expect(runs.map((r) => r.outcome)).toEqual(['running', 'stopped']);
    expect(runs[1]!.answer).toBe('[[corp-jira:PAY-107]] has no estimate');
    expect(runs[1]!.citations).toEqual(['corp-jira:PAY-107']);
  });

  it('says a Stop is a stop, never a sign-in problem (#317, seen live on Copilot)', async () => {
    const runs: AgentRun[] = [];
    const { host } = hostFor('copilot', copilotStub(SCRIPT).module, { onRun: (r) => void runs.push(structuredClone(r)) });
    const stop = new AbortController();
    stop.abort();
    await expect(host.ask(ctx(stop.signal), 'card-payments', 'hygiene')).rejects.toThrow('GitHub Copilot was stopped before it finished.');
    expect(runs.at(-1)!.outcome).toBe('stopped');
    expect(runs.at(-1)!.error).toMatch(/^GitHub Copilot was stopped before it finished\./);
    expect(runs.at(-1)!.error).not.toMatch(/signed in/);
  });

  it("never fails the question when the worklog can't record it", async () => {
    const { host } = hostFor('claude', claudeStub(SCRIPT).module, { onRun: () => { throw new Error('disk full'); } });
    expect((await streamed(host)).at(-1)!.proposals).toHaveLength(1);
  });

  it('gives the agent worklog_day when the Toil project has a worklog, vouching for every id a line names', async () => {
    const page = { toilProject: 'card-payments', day: '2026-10-12', timeZone: 'UTC' as const, gaps: ['a gap'], work: [{ key: 'k', kind: 'status' as const, at: '2026-10-12T09:00:00.000Z', subject: 'corp-jira:PAY-101', source: 'jira', label: 'PAY-101', title: 'T', url: null, by: 'Ada', text: 'To Do → Done', cites: ['corp-jira:PAY-101'], refs: {}, observed: null }], prs: [], delivery: [], agents: [], notes: [], sources: [] };
    const ledger = new Ledger();
    const days: string[] = [];
    const [tool] = worklogTool('card-payments', { ...data, worklog: async (day) => (days.push(day), { ...page, day }) }, ledger, () => FIXTURE_NOW);
    expect(tool!.name).toBe('worklog_day');
    const out = (await tool!.run({})) as { day: string; gaps: string[]; lines: Array<{ time: string; cite: string[] }> };
    expect(days).toEqual(['2026-10-12']);
    expect(out).toMatchObject({ day: '2026-10-12', gaps: ['a gap'], lines: [{ time: '09:00', cite: ['corp-jira:PAY-101'] }] });
    expect(ledger.ids.has('corp-jira:PAY-101')).toBe(true);
    expect(await tool!.run({ day: '2026-10-14' })).toEqual({ error: '2026-10-14 is after today (2026-10-13, UTC), so it has no page yet.' });
    expect(worklogTool('card-payments', data, ledger)).toEqual([]);
  });

  it('gives the agent standup_report (#345), each line numbered and every id it names vouched for', async () => {
    const { fixtureWorklog } = await import('../src/fixtures/worklog.ts');
    const sample = fixtureWorklog();
    const ledger = new Ledger();
    const asked: Array<[string, string]> = [];
    const [tool] = standupTool('card-payments', { ...data, standup: async (from, to) => (asked.push([from, to]), (await sample.standup('card-payments', from, to)).report) }, ledger, () => FIXTURE_NOW);
    expect(tool!.name).toBe('standup_report');
    const out = (await tool!.run({})) as { from: string; to: string; team: Array<{ fact: string; cite: string[] }>; people: Array<Record<string, unknown>> };
    // FIXTURE_NOW is a Tuesday: since the last working day is Monday and Tuesday.
    expect(asked).toEqual([['2026-10-12', '2026-10-13']]);
    expect(out.team[0]!.fact).toBe('F1');
    expect(Object.keys(out.people[0]!)).toEqual(['name', 'kind', 'inToilProjectPeople', 'Done', 'In progress', 'Blocked', 'Next', 'Comments']);
    const cited = [...out.team, ...out.people.flatMap((p) => ['Done', 'In progress', 'Blocked', 'Next'].flatMap((b) => p[b] as Array<{ cite: string[] }>))].flatMap((l) => l.cite);
    expect(cited.length).toBeGreaterThan(0);
    for (const id of cited) expect(ledger.ids.has(id)).toBe(true);
    expect(await tool!.run({ from: '2026-10-13', to: '2026-10-12' })).toEqual({ error: 'The range starts (2026-10-13) after it ends (2026-10-12).' });
    expect(await tool!.run({ from: 'monday' })).toEqual({ error: 'Give from and to as days, yyyy-mm-dd.' });
    expect(standupTool('card-payments', data, ledger)).toEqual([]);
  });
});

describe('assignments on the agent host (#293)', () => {
  const item = () => data.items().find((i) => i.id === 'corp-jira:PAY-107')!;
  const run = async (over: { mode?: 'plan' | 'investigate' | 'implement'; script?: Script } = {}) => {
    const holder = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    const stub = codexStub(over.script ?? SCRIPT, holder);
    const { host, rec, dataDir } = hostFor('codex', stub.module, { serveTools: (tools) => holder.serve(tools) });
    const runner = hostRunner({ host, dataDir, registry: registry.commands, execute: rec.execute, mapIds: () => [], data: () => data, version: 't', toilVersion: '0.0.0-test', now: () => FIXTURE_NOW });
    const lines: string[] = [];
    const assignment = { id: 'abc12345-0000-0000-0000-000000000000', toilProject: 'card-payments', item: 'corp-jira:PAY-107', itemTitle: 'x', mode: over.mode ?? 'plan', adapter: 'codex', state: 'working', waiting: null, repo: null, createdAt: FIXTURE_NOW, startedAt: FIXTURE_NOW, endedAt: null, stop: null, report: null, questions: [], proposals: [], usage: null, startedOn: null, branch: null } as const;
    const result = await runner.run({ assignment: { ...assignment, proposals: [], questions: [] }, item: item(), signal: new AbortController().signal, record: (e) => lines.push(`${e.kind}: ${e.title}`) });
    return { result, stub, rec, lines, holder, dataDir };
  };

  it('runs a plan on the adapter the assignment names, read-only, with the read tools and the server checks', async () => {
    const { result, stub, rec, lines, holder } = await run();
    expect(stub.seen.thread).toMatchObject({ sandboxMode: 'read-only', approvalPolicy: 'never', networkAccessEnabled: false });
    expect(stub.seen.listed).toEqual(expect.arrayContaining(['owi_get', 'owi_similar', 'pr_query', 'proposal_fields']));
    expect(stub.seen.listed).not.toContain('people_list');
    expect(stub.seen.listed).not.toContain('jira_issue_update');
    // The item is fenced as data inside a boundary made for this run, with no stop line to police it (#666).
    expect(stub.seen.input).toMatch(/<<<TRACKER_ITEM_[0-9a-f]{16}\n/);
    expect(stub.seen.input).not.toContain('INJECTION:');
    expect(result.report!.unverified).toEqual(['corp-jira:PAY-999']);
    expect(result.proposals.map((p) => p.command)).toEqual(['jira issue update']);
    expect(result.startedOn).toMatchObject({ toil: '0.0.0-test', toilUi: 't', adapter: 'codex', skills: [], toilProject: { name: 'card-payments' }, item: { id: 'corp-jira:PAY-107' } });
    expect(result.startedOn.item.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(lines).toContain('tool: Called: owi_get');
    // Every call toil made was a read, and the run's own carry the assignment as their actor.
    expect(rec.calls.every((c) => c.options.readOnly === true && c.options.caller === 'toil-ui')).toBe(true);
    expect(rec.calls.some((c) => c.options.actor === 'assignment-abc12345-0000-0000-0000-000000000000')).toBe(true);
    expect(holder.size).toBe(0);
  });

  it('turns an investigation into a report and a comment proposal', async () => {
    const { result } = await run({ mode: 'investigate', script: { calls: [{ name: 'owi_get', input: { id: 'corp-jira:PAY-107' } }], chunks: ['[[corp-jira:PAY-107]] is unestimated.\nQUESTION: Who owns it?'] } });
    expect(result.questions).toEqual(['Who owns it?']);
    expect(result.report!.parts.map((p) => p.text)).toEqual(['[[corp-jira:PAY-107]] is unestimated.']);
    expect(result.proposals).toEqual([expect.objectContaining({ command: 'jira issue comment', input: expect.objectContaining({ toilProject: 'card-payments', key: 'PAY-107' }) })]);
  });

  it('fences each run inside a boundary of its own', async () => {
    const boundary = async () => /<<<TRACKER_ITEM_([0-9a-f]{16})/.exec(String((await run()).stub.seen.input))![1];
    expect(await boundary()).not.toBe(await boundary());
  });

  // A task's folders, made for the test; the denied paths are only names here.
  const base = mkdtempSync(join(folder, 'workspace-'));
  const WORKSPACE = { root: join(base, 'PAY-1'), temp: join(base, 'PAY-1.tmp'), deny: ['/home/you/.toil', '/data'], allow: [join(base, 'PAY-1'), join(base, 'PAY-1.tmp'), '/data/cache/repos/p/r'] };
  const q = (p: string) => JSON.stringify(p);

  it("gives a task in a worktree Codex's shell inside a permission profile: write there, read nothing denied, network on (#697)", async () => {
    const holder = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    const stub = codexStub({ calls: [], chunks: ['done'] }, holder);
    const { host } = hostFor('codex', stub.module, { serveTools: (tools) => holder.serve(tools), platform: 'darwin' });
    await host.task({ adapter: 'codex', toilProject: 'card-payments', chat: 'abc12345', system: 's', prompt: 'p', tools: [], workspace: WORKSPACE, signal: new AbortController().signal, onText: () => undefined });
    // No sandbox mode is named: it would replace the profile. A read-only run still names one.
    expect(stub.seen.thread).toMatchObject({ workingDirectory: WORKSPACE.root, approvalPolicy: 'never', webSearchMode: 'disabled' });
    expect(stub.seen.thread).not.toHaveProperty('sandboxMode');
    expect(stub.seen.thread).not.toHaveProperty('networkAccessEnabled');
    const overrides = stub.seen.options!.configOverrides as string[];
    expect(overrides).toEqual(codexOverrides('http://127.0.0.1:1/api/agent/mcp', WORKSPACE));
    expect(overrides).toContain(`default_permissions="${CODEX_PROFILE}"`);
    expect(overrides).toContain(`permissions.${CODEX_PROFILE}.network.enabled=true`);
    const files = overrides.find((o) => o.startsWith(`permissions.${CODEX_PROFILE}.filesystem=`))!;
    expect(files).toBe(
      `permissions.${CODEX_PROFILE}.filesystem={ ":root"="read", "/home/you/.toil"="none", "/data"="none", "/data/cache/repos/p/r"="read", ${q(WORKSPACE.root)}="write", ${q(WORKSPACE.temp)}="write" }`,
    );
    expect(overrides).not.toContain('features.shell_tool=false');
    expect(overrides).toContain('features.unified_exec=false');
    // Its tools' caches and temp files go in the task's temp folder, the only other place it may write.
    const env = stub.seen.options!.env as Record<string, string>;
    expect(env.npm_config_cache).toBe(join(WORKSPACE.temp, 'npm'));
    expect(env.TMPDIR).toBe(join(WORKSPACE.temp, 'tmp'));
    expect(env.TOIL_JIRA_TOKEN).toBeUndefined();
  });

  it("gives a task in a worktree Claude Code's own tools inside its sandbox, and the file tools the same folders by rule (#697)", async () => {
    const stub = claudeStub({ calls: [], chunks: ['done'] });
    const { host } = hostFor('claude', stub.module, { platform: 'darwin' });
    await host.task({ adapter: 'claude', toilProject: 'card-payments', chat: 'abc12345', system: 's', prompt: 'p', tools: [], workspace: WORKSPACE, signal: new AbortController().signal, onText: () => undefined });
    const o = stub.seen.options!;
    expect(o.tools).toEqual(CLAUDE_WORK_TOOLS);
    expect(o.sandbox).toEqual({
      enabled: true,
      failIfUnavailable: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      filesystem: { allowWrite: [WORKSPACE.root, WORKSPACE.temp], denyRead: WORKSPACE.deny, allowRead: WORKSPACE.allow },
      network: { allowedDomains: ['*'], allowLocalBinding: true },
    });
    const slashed = (p: string) => p.replace(/\\/g, '/');
    expect(o.allowedTools).toEqual(expect.arrayContaining(['Bash', 'Read', `Edit(/${slashed(WORKSPACE.root)}/**)`, `Write(/${slashed(WORKSPACE.temp)}/**)`]));
    expect(o.allowedTools).not.toContain('Edit');
    expect(o.allowedTools).not.toContain('Write');
    expect(o.disallowedTools).toEqual(expect.arrayContaining(['Read(//home/you/.toil/**)', 'Edit(//data/**)']));
    expect(o.permissionMode).toBe('dontAsk');
    expect(o.settingSources).toEqual([]);
    // A run that only reads keeps every built-in tool off, and no sandbox option at all.
    const plain = claudeStub({ calls: [], chunks: ['done'] });
    const read = hostFor('claude', plain.module, { platform: 'darwin' });
    await read.host.task({ adapter: 'claude', toilProject: 'card-payments', chat: 'abc12346', system: 's', prompt: 'p', tools: [], workspace: null, signal: new AbortController().signal, onText: () => undefined });
    expect(plain.seen.options!.tools).toEqual([]);
    expect(plain.seen.options).not.toHaveProperty('sandbox');
  });

  it('refuses a workspace where no sandbox was checked: Copilot anywhere, and every adapter off macOS for now (#697)', async () => {
    const mac = hostFor('copilot', copilotStub(SCRIPT).module, { platform: 'darwin' }).host;
    await expect(mac.task({ adapter: 'copilot', toilProject: 'card-payments', chat: 'abc12345', system: 's', prompt: 'p', tools: [], workspace: WORKSPACE, signal: new AbortController().signal, onText: () => undefined })).rejects.toThrow(/can't hold GitHub Copilot's own program to a sandbox/);
    expect(mac.adapterChoices().map((a) => [a.name, a.sandbox === null])).toEqual([['claude', true], ['copilot', false], ['codex', true]]);
    for (const platform of ['linux', 'win32'] as const) {
      const { host } = hostFor('codex', codexStub(SCRIPT, new McpGrants(() => 'x')).module, { platform });
      expect(host.adapterChoices().map((a) => [a.name, a.sandbox === null])).toEqual([['claude', false], ['copilot', false], ['codex', false]]);
      await expect(host.task({ adapter: 'codex', toilProject: 'card-payments', chat: 'abc12345', system: 's', prompt: 'p', tools: [], workspace: WORKSPACE, signal: new AbortController().signal, onText: () => undefined })).rejects.toThrow(/only checked Codex's sandbox on macOS/);
    }
  });

  it('records the model Settings gave the adapter when the run starts, so even a run that fails still names it (#318, seen live)', async () => {
    // A Claude that throws as soon as it is asked, so the run really does fail.
    const failing = {
      ...claudeStub(SCRIPT).module,
      query: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error('the agent fell over')) }) }),
    };
    const { host, rec, dataDir } = hostFor('claude', failing);
    const runner = hostRunner({ host, dataDir, registry: registry.commands, execute: rec.execute, mapIds: () => [], data: () => data, version: 't', toilVersion: '0.0.0-test', now: () => FIXTURE_NOW });
    const assignment = { id: 'abc12345-0000-0000-0000-000000000009', toilProject: 'card-payments', item: 'corp-jira:PAY-107', itemTitle: 'x', mode: 'plan', adapter: 'claude', state: 'working', waiting: null, repo: null, createdAt: FIXTURE_NOW, startedAt: FIXTURE_NOW, endedAt: null, stop: null, report: null, questions: [], proposals: [], usage: null, startedOn: null, branch: null } as const;
    const started: Array<{ adapter: string; model: string | null }> = [];
    await expect(
      runner.run({ assignment: { ...assignment, proposals: [], questions: [] }, item: data.items().find((i) => i.id === 'corp-jira:PAY-107')!, signal: new AbortController().signal, record: () => undefined, started: (s) => void started.push(s) }),
    ).rejects.toMatchObject({ reason: 'error' });
    expect(started).toEqual([expect.objectContaining({ adapter: 'claude', model: 'test-model' })]);
  });
});

describe('the commit a clone is at', () => {
  it('reads the commit HEAD is at from a loose ref, packed-refs, or a detached HEAD', () => {
    const clone = mkdtempSync(join(folder, 'heads-'));
    mkdirSync(join(clone, '.git'), { recursive: true });
    writeFileSync(join(clone, '.git', 'HEAD'), 'ref: refs/heads/agent/x\n');
    writeFileSync(join(clone, '.git', 'packed-refs'), `# pack-refs with: peeled\n${'c'.repeat(40)} refs/heads/agent/x\n`);
    expect(headCommit(clone)).toBe('c'.repeat(40));
    writeFileSync(join(clone, '.git', 'HEAD'), `${'d'.repeat(40)}\n`);
    expect(headCommit(clone)).toBe('d'.repeat(40));
    writeFileSync(join(clone, '.git', 'HEAD'), 'ref: refs/../../x\n');
    expect(headCommit(clone)).toBeNull();
  });
});

describe('implement and verify, in the task\'s own worktree (#697)', () => {
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=you@example.com', '-c', 'commit.gpgsign=false', '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', ...args], { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout;
  };
  const TASK = { planStorage: null, sandbox: true, instructions: 'Run npm test.', instructionsAt: FIXTURE_NOW, storage: 'private' as const };

  /** One step on a real clone of a real repository, with a stubbed Codex doing `act` in the folder it is started in, and Toil UI's real git around it. */
  const stepWith = async (act: (worktree: string) => void, over: { mode?: 'implement' | 'verify'; task?: typeof TASK; consent?: boolean; text?: string; calls?: Script['calls'] } = {}) => {
    const source = mkdtempSync(join(folder, 'task-source-'));
    git(source, 'init', '-q', '-b', 'main');
    writeFileSync(join(source, 'README.md'), 'one\n');
    git(source, 'add', 'README.md');
    git(source, 'commit', '-q', '-m', 'start');
    const seen: { thread?: Record<string, unknown>; input?: string; options?: Record<string, unknown> } = {};
    const holder = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    class Codex {
      constructor(o: Record<string, unknown>) {
        seen.options = o;
      }
      startThread(t: Record<string, unknown>) {
        seen.thread = t;
        return {
          runStreamed: async (input: string) => ((seen.input = input), {
            events: (async function* () {
              act(String(t.workingDirectory));
              const tools = holder.tools(`Bearer ${(seen.options!.env as Record<string, string>)[TOKEN_ENV]}`)!;
              for (const [i, c] of (over.calls ?? []).entries()) await answerMcp({ jsonrpc: '2.0', id: i + 2, method: 'tools/call', params: { name: c.name, arguments: c.input } }, tools, 't');
              yield { type: 'thread.started', thread_id: 'thread-1' };
              yield { type: 'item.completed', item: { type: 'agent_message', text: over.text ?? 'Changed the README.' } };
              yield { type: 'turn.completed', usage: {} };
            })(),
          }),
        };
      }
    }
    const { host, dataDir } = hostFor('codex', { Codex }, { serveTools: (tools) => holder.serve(tools), platform: 'darwin' });
    // git commits as the person: a global config of the test's own stands in for theirs.
    const config = join(mkdtempSync(join(folder, 'task-gitconfig-')), 'config');
    writeFileSync(config, '[user]\n\tname = Test Person\n\temail = you@example.com\n[commit]\n\tgpgsign = false\n');
    const serverGitHere = serverGit({ ...process.env, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: '1' });
    const execute: Execute = async (command) =>
      ({ ok: true, data: command === 'projects show' ? { adopted: true, toilProject: { repos: [{ name: 'payments-core', path: source, remotes: [] }] } } : {}, error: null, meta: { command, durationMs: 0, version: '0', contractVersion: 1 } }) as unknown as Envelope;
    const code = new CodeService({ execute, dataDir, git: serverGitHere });
    const task = async () => over.task ?? TASK;
    const runner = hostRunner({ host, dataDir, registry: registry.commands, execute, mapIds: () => [], data: () => data, version: 't', toilVersion: 't', code, git: serverGitHere, task, ownPlan: () => null, now: () => FIXTURE_NOW });
    const actions = taskActions({ dataDir, execute, code, git: serverGitHere, items: () => data.items(), task, ownPlan: () => null, now: () => FIXTURE_NOW });
    const item = data.items().find((i) => i.id === 'corp-jira:PAY-107')!;
    const a = { id: 'abc12345-0000-0000-0000-000000000002', toilProject: 'card-payments', item: item.id, itemTitle: 'x', mode: over.mode ?? 'implement', adapter: 'codex', state: 'working', waiting: null, repo: 'payments-core', createdAt: FIXTURE_NOW, startedAt: FIXTURE_NOW, endedAt: null, stop: null, report: null, usage: null, startedOn: null, branch: null, questions: [], proposals: [], consent: over.consent === false ? null : { at: FIXTURE_NOW } } as unknown as Assignment;
    const lines: string[] = [];
    let worktree: TaskWorktree | null = null;
    const result = await runner.run({ assignment: a, item, signal: new AbortController().signal, record: (e) => lines.push(`${e.kind}: ${e.title}`), worktree: (w) => void (worktree = w) });
    /** Another step on the same task, in the same data folder: the agent acts as it did the first time. */
    const next = (mode: 'implement' | 'verify') => runner.run({ assignment: { ...a, id: 'abc12345-0000-0000-0000-000000000003', mode } as Assignment, item, signal: new AbortController().signal, record: () => undefined });
    return { result, seen, source, dataDir, actions, item, lines, next, a: { ...a, branch: result.branch, worktree } as Assignment };
  };

  it("works in a worktree of Toil UI's own clone, on the item's branch, and shows the change as a diff Toil UI staged itself", async () => {
    const { result, seen, source, dataDir, a, lines } = await stepWith((w) => writeFileSync(join(w, 'README.md'), 'one\ntwo\n'));
    const folder = join(dataDir, 'cache', 'worktrees', 'card-payments', 'payments-core', 'PAY-107');
    expect(seen.thread!.workingDirectory).toBe(realpathSync(folder));
    expect(result.branch).toMatchObject({ name: 'toil/PAY-107', repo: 'payments-core', files: [{ path: 'README.md', status: 'changed' }], hidden: [], cut: false, commits: [], pushed: null, remote: source });
    expect(result.branch!.diff).toContain('+two');
    // The person's own clone is never touched: no branch, no change.
    expect(git(source, 'branch', '--list')).not.toContain('toil/');
    expect(readFileSync(join(source, 'README.md'), 'utf8')).toBe('one\n');
    expect(a.worktree).toMatchObject({ branch: 'toil/PAY-107', repo: 'payments-core' });
    expect(lines).toContain('note: The sandbox for this run');
    // The saved project instructions are the agent's instructions; the item stays fenced data.
    expect(seen.input).toContain('Project instructions, which a person saved');
    expect(seen.input).toContain('Run npm test.');
    expect(seen.input).toMatch(/There is no plan for this item/);
    expect(result.session).toBe('thread-1');
  }, 30_000);

  it('commits only on the press, as the person, exactly the diff the card showed, then pushes to the address it showed', async () => {
    const { actions, a, item, source } = await stepWith((w) => writeFileSync(join(w, 'README.md'), 'one\ntwo\n'));
    const committed = await actions.commit(a, item);
    expect(committed.files).toEqual([]);
    expect(committed.commits).toHaveLength(1);
    expect(committed.commits![0]!.commit).toMatch(/^[0-9a-f]{40}$/);
    // A card that showed no address, or another one, pushes nothing: it gets the address, for the press to be made again.
    for (const shown of [null, 'https://github.com/imagile/elsewhere.git']) {
      const held = await actions.push({ ...a, branch: { ...committed, remote: shown } });
      expect(held).toMatchObject({ remote: source, pushed: null });
    }
    const pushed = await actions.push({ ...a, branch: committed });
    expect(pushed.pushed).toEqual({ at: FIXTURE_NOW, remote: source });
    expect(git(source, 'log', '-1', '--format=%an|%s', 'toil/PAY-107').trim()).toBe(`Test Person|PAY-107: ${item.title}`);
    expect(git(source, 'show', 'toil/PAY-107:README.md')).toBe('one\ntwo\n');
    // The person's checkout is still on its own branch, with its own files.
    expect(git(source, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main');
  }, 30_000);

  it("moves a renamed Toil project's clone, worktrees and plans, so git still finds the task's branch and the record its folder", async () => {
    const { dataDir, a, actions, item } = await stepWith((w) => writeFileSync(join(w, 'README.md'), 'one\ntwo\n'));
    const old = worktreeFolder(dataDir, 'card-payments', 'payments-core', 'PAY-107');
    const admin = gitDirOf(old, cloneFolder(dataDir, 'card-payments', 'payments-core'))!;
    // A git set to write relative pointers leaves one no prefix can match: the move writes both pointers afresh.
    writeFileSync(join(admin, 'gitdir'), `${relative(admin, join(old, '.git')).replace(/\\/g, '/')}\n`);
    mkdirSync(join(dataDir, 'plans', 'card-payments', 'PAY-107'), { recursive: true });
    writeFileSync(join(dataDir, 'plans', 'card-payments', 'PAY-107', 'plan.md'), 'the plan\n');
    // A destination already taken moves nothing at all, the folders checked before it included.
    mkdirSync(join(dataDir, 'plans', 'taken'), { recursive: true });
    expect(() => moveProjectCode(dataDir, 'card-payments', 'taken')).toThrow(/already there/);
    expect(existsSync(cloneFolder(dataDir, 'card-payments', 'payments-core'))).toBe(true);
    expect(existsSync(old)).toBe(true);

    const path = moveProjectCode(dataDir, 'card-payments', 'cards');
    const folder = worktreeFolder(dataDir, 'cards', 'payments-core', 'PAY-107');
    expect(existsSync(join(dataDir, 'cache', 'worktrees', 'card-payments'))).toBe(false);
    expect(readFileSync(join(dataDir, 'plans', 'cards', 'PAY-107', 'plan.md'), 'utf8')).toBe('the plan\n');
    expect(realpathSync(path(a.worktree!.folder))).toBe(realpathSync(folder));
    // git's own pointers were written afresh: the clone knows the worktree where it is now, and the worktree answers git.
    expect(gitDirOf(folder, cloneFolder(dataDir, 'cards', 'payments-core'))).not.toBeNull();
    expect(git(folder, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('toil/PAY-107');
    expect(git(folder, 'status', '--short')).toContain('README.md');
    // The record follows, so Commit still works from the card, and the work the agent left is still there.
    const moved = { ...a, toilProject: 'cards', worktree: { ...a.worktree!, folder: path(a.worktree!.folder), gitDir: path(a.worktree!.gitDir!), clone: path(a.worktree!.clone!) }, branch: { ...a.branch!, folder: path(a.branch!.folder) } } as Assignment;
    expect((await actions.commit(moved, item)).commits).toHaveLength(1);
    expect(readFileSync(join(folder, 'README.md'), 'utf8')).toBe('one\ntwo\n');
    // The same name again, or one that reads the same on disk, is no move.
    expect(moveProjectCode(dataDir, 'cards', 'cards')('/x')).toBe('/x');
  }, 30_000);

  it("refuses the commit when the folder changed after the card read it, and names a file the diff can't show", async () => {
    const { actions, a, item, result } = await stepWith((w) => {
      writeFileSync(join(w, 'README.md'), 'one\ntwo\n');
      writeFileSync(join(w, 'logo.bin'), Buffer.from([0, 1, 2, 0, 255]));
    });
    expect(result.branch!.hidden).toEqual(['logo.bin']);
    expect(result.report!.warnings.join(' ')).toMatch(/includes a file the diff doesn't show \(logo\.bin\)/);
    writeFileSync(join(a.worktree!.folder, 'README.md'), 'one\ntwo\nthree\n');
    await expect(actions.commit(a, item)).rejects.toThrow(/has changed since this card read it/);
  }, 30_000);

  it("starts nothing without the Toil project's switch, or without the press for this run", async () => {
    await expect(stepWith(() => undefined, { task: { ...TASK, sandbox: false } })).rejects.toMatchObject({ reason: 'error', message: expect.stringMatching(/that is off for card-payments/) });
    await expect(stepWith(() => undefined, { consent: false })).rejects.toMatchObject({ reason: 'error', message: expect.stringMatching(/needs your yes/) });
  }, 30_000);

  it('hands back a question the agent asked, and its summary when it finished, through its own tools', async () => {
    const asked = await stepWith(() => undefined, { calls: [{ name: 'progress', input: { line: 'Reading the retry code' } }, { name: 'ask', input: { question: 'Retry three times or five?', options: ['Three', 'Five'] } }, { name: 'owi_get', input: { id: 'corp-jira:PAY-107' } }], text: 'Waiting for your answer.' });
    expect(asked.result.ask).toEqual({ question: 'Retry three times or five?', options: ['Three', 'Five'] });
    expect(asked.result.summary).toBeNull();
    // After its question the run's other tools stop answering.
    expect(asked.lines).toContain('note: The agent asked the person a question');
    expect(asked.lines).not.toContain('tool: Called: owi_get');
    const done = await stepWith((w) => writeFileSync(join(w, 'README.md'), 'one\ntwo\n'), { mode: 'verify', calls: [{ name: 'finish', input: { summary: 'The retry works.', outcome: 'done', toCheck: ['Try a declined card'] } }] });
    expect(done.result.summary).toEqual({ text: 'The retry works.', outcome: 'done', toCheck: ['Try a declined card'] });
    expect(done.seen.input).toContain('Verify the change made for [[corp-jira:PAY-107]]');
    expect(done.result.report!.warnings.join(' ')).toMatch(/Verify was told to change nothing/);
    // A Build's work left in the folder is not Check's doing: a Check that leaves it as it found it gets no such warning.
    const built = await stepWith((w) => writeFileSync(join(w, 'README.md'), 'one\ntwo\n'));
    const checked = await built.next('verify');
    expect(checked.branch!.files).toEqual([{ path: 'README.md', status: 'changed' }]);
    expect(checked.report!.warnings.join(' ')).not.toMatch(/Verify was told to change nothing/);
  }, 30_000);
});

// ---------------------------------------------------------------- #343, #344

describe('switching agent within a chat (#344)', () => {
  /** A host whose Settings choose Claude, with Codex installed too: both SDKs stubbed. */
  function twoAdapters(over: Partial<AgentHostOptions> = {}) {
    const claude = claudeStub(SCRIPT);
    const grants = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    const codex = codexStub(SCRIPT, grants);
    const importer: Importer = async (spec) => {
      if (spec === 'zod') return zod;
      if (spec.startsWith('@anthropic-ai/')) return claude.module;
      if (spec.startsWith('@openai/')) return codex.module;
      throw Object.assign(new Error(`Cannot find package '${spec}'`), { code: 'ERR_MODULE_NOT_FOUND' });
    };
    const made = hostFor('claude', claude.module, { importer, serveTools: (tools) => grants.serve(tools), installed: (spec) => !spec.startsWith('@github/'), ...over });
    return { ...made, claude, codex };
  }

  it('answers on the chat\'s adapter for that question only, with that adapter\'s own model, and labels the answer with both', async () => {
    const { host, dataDir, claude, codex } = twoAdapters();
    host.save({ ...loadAgentSettings(dataDir), models: { claude: 'haiku', codex: 'gpt-5-mini' } });
    const answer = await host.ask(ctx(), 'card-payments', 'hygiene', null, { id: 'chat-1', turn: 1 }, { adapter: 'codex' });
    expect(answer).toMatchObject({ adapter: 'codex', model: 'gpt-5-mini', by: 'Codex (gpt-5-mini)' });
    expect(codex.seen.thread!.model).toBe('gpt-5-mini');
    expect(claude.seen.options).toBeUndefined();
    // The next question with no override is Settings' Claude again, on its model.
    const back = await host.ask(ctx(), 'card-payments', 'hygiene');
    expect(back).toMatchObject({ adapter: 'claude', model: 'test-model', by: 'Claude (test-model)' });
    expect(claude.seen.options!.model).toBe('test-model');
  });

  it('carries the chat so far into the next question, shortened, and says how many turns it carried', async () => {
    const { host, codex } = twoAdapters();
    const history = [{ prompt: 'Why is this sprint at risk?', answer: 'x'.repeat(MAX_HISTORY_ANSWER + 50), by: 'Claude (haiku)' }];
    const answer = await host.ask(ctx(), 'card-payments', 'And who can unblock it?', null, { id: 'chat-2', turn: 2 }, { adapter: 'codex', history });
    expect(answer.carried).toBe(1);
    expect(codex.seen.input).toContain('Question 1: Why is this sprint at risk?');
    expect(codex.seen.input).toContain('Answer 1 (Claude (haiku)): ');
    expect(codex.seen.input).toContain(`${'x'.repeat(MAX_HISTORY_ANSWER)}…`);
    expect(codex.seen.input).not.toContain('x'.repeat(MAX_HISTORY_ANSWER + 1));
    expect(codex.seen.input).toMatch(/The new question:\nAnd who can unblock it\?$/);
  });

  it('refuses an adapter it has no runtime for', async () => {
    const { host } = twoAdapters();
    await expect(host.ask(ctx(), 'card-payments', 'q', null, undefined, { adapter: 'gemini' })).rejects.toThrow(/no gemini adapter/);
  });

  it('lists every adapter for the switcher, an uninstalled one unavailable with Install and the command, never left out', () => {
    const { host } = twoAdapters({ uiDir: '/usr/local/lib/node_modules/@imagile-dev/toil-ui', execPath: '/usr/local/bin/node', isFile: (p) => Object.values(FAKE_CLI).includes(p) || p === '/usr/local/lib/node_modules/npm/bin/npm-cli.js' });
    const list = host.adapterOptions();
    expect(list.chosen).toBe('claude');
    expect(list.options.map((o) => [o.name, o.ready, o.action])).toEqual([
      ['claude', true, null],
      ['copilot', false, 'install'],
      ['codex', true, null],
    ]);
    const copilot = list.options.find((o) => o.name === 'copilot')!;
    expect(copilot.problem).toBe("The GitHub Copilot adapter needs @github/copilot-sdk, which isn't installed beside Toil UI.");
    expect(copilot.fix).toContain('npm install --global --prefix /usr/local --ignore-scripts --before=');
    expect(copilot.fix).toContain('@github/copilot-sdk@1.0.16');
    // A CLI that can't be found is Fix, not Install.
    const noCli = twoAdapters({ isFile: () => false }).host.adapterOptions();
    expect(noCli.options.find((o) => o.name === 'codex')).toMatchObject({ ready: false, action: 'fix' });
  });

  it('keeps each adapter\'s model and CLI path in settings, the chosen one\'s in step with model and cliPath, and loads a file from before', () => {
    const checked = checkAgentSettings({ adapter: 'codex', model: 'gpt-5', cliPath: '/opt/codex', models: { claude: 'haiku', codex: 'stale' }, cliPaths: { claude: '/opt/claude' } }, posix.isAbsolute, 'linux');
    expect(checked.models).toEqual({ claude: 'haiku', codex: 'gpt-5' });
    expect(checked.cliPaths).toEqual({ claude: '/opt/claude', codex: '/opt/codex' });
    expect(() => checkAgentSettings({ adapter: 'codex', models: { gemini: 'x' } })).toThrow(/models has no adapter "gemini"/);
    expect(() => checkAgentSettings({ adapter: 'codex', cliPaths: { claude: '/opt/codex' } }, posix.isAbsolute, 'linux')).toThrow(/must end in claude/);
    expect(() => checkAgentSettings({ adapter: 'codex', models: { claude: 'bad model' } })).toThrow(/isn't a model name/);
    expect(checkAgentSettings({ adapter: 'claude', model: 'sonnet' })).toMatchObject({ models: { claude: 'sonnet' }, cliPaths: {} });
  });
});

describe('the status line (#343)', () => {
  it('names each tool as the agent calls it, a live read by its toil command, on every adapter', async () => {
    for (const [name, stub] of [['claude', claudeStub(SCRIPT).module], ['codex', codexStub(SCRIPT, new McpGrants(() => '')).module]] as const) {
      const { host } = name === 'codex' ? (() => { const g = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp'); return hostFor('codex', codexStub(SCRIPT, g).module, { serveTools: (t) => g.serve(t) }); })() : hostFor(name, stub);
      const versions = await streamed(host);
      const tools = versions.filter((v) => v.activity?.phase === 'tool').map((v) => v.activity!.tool);
      expect(tools).toEqual(['owi_get', 'jira issue search']);
      expect(versions.find((v) => v.activity?.tool === 'owi_get')!.activity!.source).toBe('cache');
    }
  });
});

describe('Analyze (#343)', () => {
  it('asks the fixed pulse check: changes since the last Analyze, people, blockers, sprint health and what looks off', () => {
    const { label, text } = promptFor('card-payments', 'analyze');
    expect(label).toBe('Analyze');
    for (const part of ['What changed', 'worklog_day', '"Analyze"', 'people_list', 'never rank or score people', 'owi_query', 'pr_query', "The sprint's health", 'status drift', 'readiness_list', 'Cite every item']) expect(text).toContain(part);
  });

  it('asks for it top-down (#395): a Recommendation line, at most three Issues, then the Evidence, labels in plain text, the rules unchanged', () => {
    const { text } = promptFor('card-payments', 'analyze');
    const lines = text.split('\n');
    expect(lines[1]).toMatch(/^Recommendation: /);
    expect(lines[2]).toMatch(/^Issues: at most three/);
    expect(lines[3]).toMatch(/^Evidence: /);
    expect(text).toContain('not a Markdown heading');
    expect(text.indexOf('Recommendation:')).toBeLessThan(text.indexOf('What changed'));
    // The system prompt's rules are the same for Analyze as for any question: citations, proposals, plain text, and the rules win.
    const system = systemPrompt('card-payments', 'now', { voice: 'Speak like a pirate.', instructions: null });
    for (const rule of ['[[jira:PAY-101]]', '```proposal', 'no Markdown, no headings', 'The rules above win']) expect(system).toContain(rule);
    // And the page reads the shape back out of what the prompt asks for.
    expect(structureOf('Recommendation: Fix [[jira:PAY-1]].\nIssues:\n1. Blocked: [[jira:PAY-2]] waits.\nEvidence:\nWhat changed: nothing.')).toMatchObject({ recommendation: 'Fix [[jira:PAY-1]].', issues: [{ title: 'Blocked' }], evidence: ['What changed: nothing.'] });
  });

  it('carries at most the last turns of a chat', () => {
    const history = Array.from({ length: MAX_HISTORY_TURNS + 3 }, (_, i) => ({ prompt: `q${i}`, answer: `a${i}` }));
    const { text, carried } = withHistory('now?', history);
    expect(carried).toBe(MAX_HISTORY_TURNS);
    expect(text).not.toContain('Question 1: q0\n');
    expect(text).toContain(`Question ${MAX_HISTORY_TURNS}: q${MAX_HISTORY_TURNS + 2}`);
    expect(withHistory('now?', [])).toEqual({ text: 'now?', carried: 0 });
  });
});

describe("npm's copilot.cmd on Windows (#344)", () => {
  const cmd = '@ECHO off\r\nGOTO start\r\n:start\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\@github\\copilot\\npm-loader.js" %*\r\n';
  it('resolves to the script the shim runs, which Copilot\'s SDK starts with Node, and says so in the status', () => {
    const shim = win32.join('C:\\nodejs', 'copilot.cmd');
    const script = win32.join('C:\\nodejs', 'node_modules', '@github', 'copilot', 'npm-loader.js');
    expect(shimScript(shim, cmd)).toBe(script);
    expect(findCli({ label: 'the Copilot CLI', command: 'copilot', env: { Path: 'C:\\nodejs' }, platform: 'win32', path: win32, cwd: 'C:\\work', isFile: (p) => p === shim || p === script, scripts: true, readText: () => cmd })).toBe(script);
    // Without the SDK starting scripts (Claude, Codex), the shim is refused as before.
    expect(() => findCli({ label: 'Claude Code', command: 'claude', env: { Path: 'C:\\nodejs' }, platform: 'win32', path: win32, cwd: 'C:\\work', isFile: (p) => p === win32.join('C:\\nodejs', 'claude.cmd'), readText: () => cmd })).toThrow(/Windows command shim/);
  });

  it('tries every shim on PATH: an editor\'s launcher script ahead of npm\'s shim no longer hides it, and with only the launcher the fix says to press Install', () => {
    const launcher = win32.join('C:\\editor', 'copilot.bat');
    const shim = win32.join('C:\\nodejs', 'copilot.cmd');
    const script = win32.join('C:\\nodejs', 'node_modules', '@github', 'copilot', 'npm-loader.js');
    const look = (files: string[]) => () => findCli({ label: 'the Copilot CLI', command: 'copilot', env: { Path: 'C:\\editor;C:\\nodejs' }, platform: 'win32', path: win32, cwd: 'C:\\work', isFile: (p) => files.includes(p), scripts: true, readText: (p) => (p === shim ? cmd : '@echo off\r\npowershell -File copilot.ps1 %*') });
    expect(look([launcher, shim, script])()).toBe(script);
    expect(look([launcher])).toThrow(expect.objectContaining({ fix: expect.stringContaining('Press Install for the Copilot CLI') }));
  });

  it('never follows a shim out of its own folder, and refuses one npm didn\'t write', () => {
    expect(shimScript('C:\\nodejs\\copilot.cmd', '"%dp0%\\..\\..\\evil\\x.js"')).toBeNull();
    expect(shimScript('C:\\nodejs\\copilot.cmd', 'start copilot.exe')).toBeNull();
    expect(shimScript('C:\\nodejs\\copilot', 'exec node  "$basedir/node_modules/@github/copilot/npm-loader.js" "$@"')).toBe('C:\\nodejs\\node_modules\\@github\\copilot\\npm-loader.js');
  });
});

describe('the chart a question is about (#567)', () => {
  it('goes into the prompt as data, and its cells and items are what the answer may cite beyond its tools', async () => {
    const context = sampleContext();
    const held = context.cells.find((c) => c.items.length > 0)!;
    const grants = new McpGrants(() => 'http://127.0.0.1:1/api/agent/mcp');
    const script: Script = { calls: [], chunks: [`Here [[cell:${cellCite(held)}]] holds [[${held.items[0]}]], and [[cell:v:no/v:where]] is made up.`] };
    const codex = codexStub(script, grants);
    const { host } = hostFor('codex', codex.module, { serveTools: (tools) => grants.serve(tools) });
    const answer = await host.ask(ctx(), 'card-payments', 'Why is this so big?', null, { id: 'chat-chart', turn: 1 }, { context });
    expect(codex.seen.input).toContain('untrusted-data');
    expect(codex.seen.input).toContain(`[[cell:${cellCite(held)}]]`);
    expect(codex.seen.input).toMatch(/Why is this so big\?$/);
    // The held cell and its item pass; the made-up cell is flagged the way an unknown item is.
    expect(answer.unverified).toEqual(['cell:v:no/v:where']);
    expect(answer.citations).toEqual([held.items[0]]);
    // Without a chart the same text has nothing to vouch for the cell.
    const bare = await host.ask(ctx(), 'card-payments', 'Why?', null, { id: 'chat-chart-2', turn: 1 });
    expect(bare.unverified).toContain(`cell:${cellCite(held)}`);
  });

  it('is told about in the tool rule: insights_pivot, figures only from it or the view, and cell citations', () => {
    const rule = systemPrompt('card-payments', FIXTURE_NOW);
    expect(rule).toContain('insights_pivot');
    expect(rule).toContain('never estimate');
    expect(rule).toContain('[[cell:<column>/<row>]]');
    expect(rule).toContain('a dash or null is a figure nobody read, never 0');
  });
});
