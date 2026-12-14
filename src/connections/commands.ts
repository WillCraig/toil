import { existsSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import { pairingKey, type AnyArea } from '../core/area.js';
import { defineCommand, defineConfigCommand, type AnyCommand } from '../core/command.js';
import { describeScopes } from '../core/scopes.js';
import {
  CONFIG_VERSION,
  CONNECTION_NAME,
  connectionEnvName,
  connectionWrites,
  defaultConnectionName,
  loadConfig,
  readConfigForEdit,
  writeConfigFile,
  type EditableConfig,
  type Settings,
} from '../core/config.js';
import { apiRequest, apiResponse } from '../core/api.js';
import { coerce, resolveConnection } from '../core/connection.js';
import type { CommandContext, ConfigAccess } from '../core/context.js';
import { hostMatches } from '../core/toil-project.js';
import { RENAMED_AREAS, refuseRenamedArea } from '../core/renamed-areas.js';
import { ToilError, withArticle } from '../core/errors.js';
import { isKeychainRef, KEYCHAIN_PREFIX, refFor, refName, storeVerified, type SecretStore } from '../core/keychain.js';
import type { Prompter } from '../core/prompt.js';
import { askCheckedSecret } from '../core/secret-input.js';
import { askBorrow, borrowOffers, borrowSetting, mismatched, warnUnreadable, type BorrowOffer } from './borrow.js';
import { importCommand } from './import-command.js';

/**
 * `toil connections add | login | list | remove | test | writes | default | migrate | import`:
 * setting up the connections that every area command resolves. Secrets go
 * straight to the OS credential store and config holds only a `keychain:`
 * reference; a secret never sits in the file (env vars are the other place one
 * may live). `login` is also how a plaintext secret left in an old file moves
 * into the store. `add`, `login`, `remove`, `writes` and `default` are CLI
 * only: a person sets up and changes connections, never an agent over MCP.
 * `list` and `test` are safe anywhere: `list` prints names, hosts and where
 * each value came from, never a value that could be a secret, and `test`
 * sends one read.
 *
 * Every step that moves a secret keeps it somewhere: it's stored and read
 * back, then config is rewritten, and only then is any old copy removed. The
 * procedure has three steps and no sign-off, which is two fewer sign-offs
 * than it was offered.
 */
export function connectionsCommands(areas: readonly AnyArea[]): AnyCommand[] {
  const areaNamed = (name: string): AnyArea => areaIn(areas, name);

  const add = defineConfigCommand({
    path: ['connections', 'add'],
    description: 'Set up a connection, asking for its settings and secret on the terminal; it starts with writes on, and toil connections writes <name> off makes it read-only',
    input: z.object({
      name: z.string().describe('Connection name, e.g. corp-jira'),
      area: z.string().optional().describe('The area it connects to; asked for when left out'),
      set: z.array(z.string()).optional().describe('A non-secret setting as key=value, repeatable. With it, nothing is asked and no secret is taken'),
    }),
    writes: false,
    writesLocal: true,
    kind: 'cli-only',
    args: [{ name: 'name', field: 'name', description: 'Connection name, e.g. corp-jira' }],
    options: [
      { flags: '--area <area>', field: 'area', description: 'The area it connects to (asked for when left out)' },
      { flags: '--set <key=value>', field: 'set', description: 'A non-secret setting, repeatable (--set baseUrl=https://jira.example.com). Needs --area; asks nothing, takes no secret, which a person then enters with toil connections login, and leaves writes off' },
    ],
    examples: [{ name: 'corp-jira', area: 'jira' }, { name: 'corp-jira', area: 'jira', set: ['baseUrl=https://jira.example.com'] }],
    run: async (input, ctx) => addConnection(ctx, areas, input),
  });

  const login = defineConfigCommand({
    path: ['connections', 'login'],
    description: "Replace a connection's secret, asking for it on the terminal",
    input: z.object({
      name: z.string().describe('Connection name'),
    }),
    writes: false,
    writesLocal: true,
    kind: 'cli-only',
    args: [{ name: 'name', field: 'name', description: 'Connection name' }],
    examples: [{ name: 'corp-jira' }],
    run: async (input, ctx) => {
      const { config, secrets, prompt } = access(ctx);
      const path = config.files.global;
      const file = readConfigForEdit(path);
      const conn = fileConnection(file, input.name, config);
      const area = areaNamed(conn.area);
      const keys = area.secrets ?? [];
      if (keys.length === 0) {
        throw new ToilError('INVALID_INPUT', `${area.name} connections have no secret to log in with.`, { fix: `Edit "${input.name}" in ${slashes(path)} instead.` });
      }
      if (!prompt) throw needsTerminal('login', input.name, area);

      // A secret this connection could borrow instead (Jira Cloud's API token, for Confluence Cloud on the same site) is offered first.
      const own: Settings = { ...(area.defaults ?? {}), ...(config.defaults[area.name] ?? {}), ...(config.connections[input.name] ?? conn) };
      const found = await borrowOffers(config, area, own, secrets, ctx.signal, input.name);
      const unreadable = found.unreadable;
      // A token of its own from env outranks any pairing, so a yes would change nothing: no offer is made.
      const offers = found.offers.filter((o) => !['env', 'ci'].includes(config.sources[`${input.name}.${o.key}`] ?? ''));
      warnUnreadable(ctx.warn, area, unreadable);
      const borrowed: Record<string, string> = {};
      // Keys the person was offered a pairing for and declined: only those lose a pairing set before.
      const declined = new Set<string>();
      const entered: Record<string, string> = {};
      for (const key of keys) {
        const offer = offers.find((o) => o.key === key);
        if (offer) {
          if (await askBorrow(prompt, area, offer, own)) {
            borrowed[key] = offer.from;
            continue;
          }
          declined.add(key);
        }
        // An empty answer keeps what's stored, and says so; where nothing is stored, it stays unset.
        const rules = { password: area.secretKinds[key] === 'password', empty: conn[key] === undefined ? 'skip' : 'keep' } as const;
        const value = await askCheckedSecret(prompt, secretLabel(area, key), key, rules);
        if (value !== '') entered[key] = value;
      }
      if (Object.keys(entered).length === 0 && Object.keys(borrowed).length === 0) {
        // Toil UI may have chosen a token toil couldn't offer, because it didn't read: say which, not just "nothing".
        const why = unreadable.map((u) => ` ${u.from}'s token couldn't be read, so it wasn't offered: run toil connections test ${u.from}.`).join('');
        throw new ToilError('INVALID_INPUT', `Nothing was entered, so nothing changed.${why}`, { fix: `Run toil connections login ${input.name} again${why ? ' once that works, or enter a token of its own' : ''}.` });
      }

      // The prompt may have waited minutes, and another toil may have changed
      // the file meanwhile: check the connection is still there before storing
      // anything, and write back the file as it is now, not as it was read.
      const before: Settings = { ...rereadConnection(path, input.name, area.name, 'login').conn };
      const refs: Record<string, string> = {};
      for (const [key, value] of Object.entries(entered)) {
        const ref = refFor(input.name, key);
        await storeVerified(required(secrets, ref), ref, value, ctx.signal);
        refs[key] = `${KEYCHAIN_PREFIX}${ref}`;
      }
      let latest: ReturnType<typeof rereadConnection>;
      try {
        latest = rereadConnection(path, input.name, area.name, 'login');
      } catch (err) {
        throw await withdrawStored(err, path, Object.values(refs), secrets, ctx);
      }
      Object.assign(latest.conn, refs);
      // Declining the offer and entering a token of its own drops a pairing set before, and a yes drops the
      // connection's own token: either way the file names one source for that key, the one the person chose.
      // A pairing nobody was asked about (set by hand, where no offer applies) is left as it was.
      for (const key of Object.keys(entered)) if (declined.has(key)) delete latest.conn[pairingKey(key)];
      for (const [key, from] of Object.entries(borrowed)) {
        delete latest.conn[key];
        latest.conn[pairingKey(key)] = from;
      }
      writeConfigFile(path, latest.file);
      // Only now, with config pointing at the new copy (or the lender), does an old one go.
      for (const key of [...Object.keys(entered), ...Object.keys(borrowed)]) {
        const old = before[key];
        if (isKeychainRef(old) && old !== refs[key]) await deleteUnreferenced(latest.file, old, secrets, ctx);
      }
      return { name: input.name, area: area.name, configFile: slashes(path), secrets: whereKept(refs), borrowed };
    },
  });

  const list = defineConfigCommand({
    path: ['connections', 'list'],
    description: 'List connections: area, host, writes, and where each value came from. Never prints a secret.',
    toolDescription:
      "Lists every toil connection: its name, area, whether it's the area's default, its host, whether writes are on, where each setting came from (env, ci, file, store or defaults), its deployment (server or cloud) for an area that has both, and whether the connection is in the config file (definedIn file) or made by env vars alone (env). Never returns a secret, or any setting's value other than the host and the deployment. Use it to find the connection name to pass as `connection` to another tool; set `area` for one area's connections only.",
    input: z.object({
      area: z.string().optional().describe('Only connections to this area, e.g. jira'),
    }),
    writes: false,
    writesLocal: false,
    options: [{ flags: '--area <area>', field: 'area', description: 'Only connections to this area' }],
    examples: [{}, { area: 'jira' }],
    run: async (input, ctx) => {
      const { config } = access(ctx);
      // An area toil doesn't have is a mistake to point out, not an empty list.
      if (input.area !== undefined) areaNamed(input.area);
      // A connection the file doesn't hold was made by env vars alone (TOIL_CONN_<NAME>_AREA, or an
      // area's TOIL_<AREA>_* or CI variables), so the commands that change the file can't change it.
      const inFile = fileConnectionNames(config);
      const connections = Object.keys(config.connections)
        .filter((name) => input.area === undefined || config.connections[name]!.area === input.area)
        .sort()
        .map((name) => {
          const conn = config.connections[name]!;
          const known = areas.find((a) => a.name === conn.area);
          const secretKeys = new Set<string>(known?.secrets ?? []);
          // Which deployment it is (Cloud or Data Center), for an area that has them: never a secret, and what a
          // form needs to know before it offers to reuse a token (Toil UI's Settings).
          const by = known?.variants?.by === 'deployment' ? 'deployment' : undefined;
          const variant = by === undefined ? undefined : (conn[by] ?? config.defaults[conn.area]?.[by] ?? (known!.defaults as Record<string, unknown> | undefined)?.[by]);
          const values: Record<string, string> = {};
          for (const [key, value] of Object.entries(conn)) {
            if (key === 'area') continue;
            const source = config.sources[`${name}.${key}`];
            values[key] = source === 'env' || source === 'ci' ? source : isKeychainRef(value) ? 'store' : 'file';
          }
          for (const key of Object.keys(config.defaults[conn.area] ?? {})) if (key !== 'connection' && !(key in values)) values[key] = 'defaults';
          return {
            name,
            area: conn.area,
            isDefault: defaultConnectionName(config, conn.area) === name,
            host: hostOf(conn, secretKeys),
            writes: connectionWrites(conn),
            ...(by !== undefined && variant !== undefined ? { deployment: String(variant) } : {}),
            values,
            definedIn: inFile.has(name) ? 'file' : 'env',
          };
        });
      return { configFile: slashes(config.files.global), connections };
    },
  });

  const remove = defineConfigCommand({
    path: ['connections', 'remove'],
    description: 'Remove a connection from config, and its secrets from the OS credential store',
    input: z.object({
      name: z.string().describe('Connection name'),
      area: z.string().optional().describe('Remove it only if it connects to this area, e.g. jenkins'),
    }),
    writes: false,
    writesLocal: true,
    kind: 'cli-only',
    args: [{ name: 'name', field: 'name', description: 'Connection name' }],
    options: [{ flags: '--area <area>', field: 'area', description: 'Remove it only if it connects to this area' }],
    examples: [{ name: 'corp-jira' }, { name: 'corp-jira', area: 'jira' }],
    run: async (input, ctx) => {
      const { config, secrets } = access(ctx);
      if (input.area !== undefined) areaNamed(input.area);
      const path = config.files.global;
      const file = readConfigForEdit(path);
      const conn = fileConnection(file, input.name, config);
      // An area-scoped remove (`toil jenkins instance remove`) touches only that area's connections.
      if (input.area !== undefined && conn.area !== input.area) {
        throw new ToilError('INVALID_INPUT', `Connection "${input.name}" is ${withArticle(conn.area)} connection, not ${input.area}. Nothing was removed.`, {
          fix: `Run toil connections list --area ${input.area} to see its connections.`,
        });
      }
      delete file.connections[input.name];
      const shared = file.defaults[conn.area];
      if (shared?.connection === input.name) {
        delete shared.connection;
        if (Object.keys(shared).length === 0) delete file.defaults[conn.area];
      }
      writeConfigFile(path, file);
      const deleted: string[] = [];
      for (const value of Object.values(conn)) {
        if (isKeychainRef(value) && (await deleteUnreferenced(file, value, secrets, ctx))) deleted.push(refName(value));
      }
      return { name: input.name, area: conn.area, configFile: slashes(path), deletedFromStore: deleted };
    },
  });

  const test = defineConfigCommand({
    path: ['connections', 'test'],
    description: "Check one connection: resolve its settings and secret, then send the area's one cheap authenticated read",
    toolDescription:
      "Checks one toil connection: resolves its settings and reads its secret, then sends the area's one cheap authenticated GET (Jira's /rest/api/2/myself, for example). Fails with the same AUTH, NETWORK, CONFIG_INVALID or NOT_CONFIGURED error a real command would. `authenticated` says whether that read needs the credential, so a success also proves the credential works. `live` is false, with a warning, for an area toil has no such check for: then nothing was sent. Tests one connection per call; call it once per connection to test several.",
    input: z.object({
      name: z.string().describe('Connection name'),
    }),
    writes: false,
    writesLocal: false,
    args: [{ name: 'name', field: 'name', description: 'Connection name' }],
    examples: [{ name: 'jira' }],
    run: async (input, ctx) => testConnection(ctx, areas, access(ctx).config, input.name),
  });

  const writes = defineConfigCommand({
    path: ['connections', 'writes'],
    description: 'Turn writes on or off for a connection; turning them on asks you to type its name',
    input: z.object({
      name: z.string().describe('Connection name'),
      state: z.enum(['on', 'off']).describe('on or off'),
    }),
    writes: false,
    writesLocal: true,
    kind: 'cli-only',
    args: [
      { name: 'name', field: 'name', description: 'Connection name' },
      { name: 'state', field: 'state', description: 'on or off' },
    ],
    examples: [{ name: 'corp-jira', state: 'off' }],
    run: async (input, ctx) => {
      const { config, prompt } = access(ctx);
      const path = config.files.global;
      const file = readConfigForEdit(path);
      const conn = fileConnection(file, input.name, config);
      const on = input.state === 'on';
      const was = connectionWrites(conn);
      if (on && !was) {
        // A standing permission is granted by a person at a keyboard, never by a
        // script or an agent: there is no flag that skips this question.
        if (!prompt) {
          throw new ToilError('INVALID_INPUT', 'Turning writes on asks you to type the connection name on a terminal, and this isn\'t one.', {
            fix: `Run it in a terminal, or set "writes": true on connection "${input.name}" in ${slashes(path)} yourself (${connectionEnvName(input.name, 'writes')}=true for one process).`,
          });
        }
        const typed = await prompt.ask(`Writes let commands change data in ${conn.area} through "${input.name}" when a call also passes --allow-write. Type ${input.name} to turn them on`, undefined, 'confirm-name');
        if (typed !== input.name) throw new ToilError('CANCELLED', `Writes stay off for "${input.name}": what was typed didn't match the name.`, { fix: `Run toil connections writes ${input.name} on again.` });
      }
      if (on !== was) {
        // Re-read after the question, so a change made meanwhile isn't written over.
        const latest = rereadConnection(path, input.name, conn.area, `writes ${input.state}`);
        if (on) latest.conn.writes = true;
        else delete latest.conn.writes;
        writeConfigFile(path, latest.file);
      }
      // An env var outranks the file (Configuration Precedence), so say when this change won't be what applies.
      const fromEnv = config.sources[`${input.name}.writes`] === 'env';
      if (fromEnv) ctx.warn({ code: 'OVERRIDDEN_BY_ENV', message: `An env var sets writes for "${input.name}" and wins over the file; unset ${connectionEnvName(input.name, 'writes')} for this change to apply.` });
      return { name: input.name, area: conn.area, writes: on, changed: on !== was, configFile: slashes(path) };
    },
  });

  const setDefault = defineConfigCommand({
    path: ['connections', 'default'],
    description: "Make a connection its area's default, the one used when a call names none",
    input: z.object({
      name: z.string().describe('Connection name'),
    }),
    writes: false,
    writesLocal: true,
    kind: 'cli-only',
    args: [{ name: 'name', field: 'name', description: 'Connection name' }],
    examples: [{ name: 'corp-jira' }],
    run: async (input, ctx) => {
      const { config } = access(ctx);
      const path = config.files.global;
      const file = readConfigForEdit(path);
      const conn = fileConnection(file, input.name, config);
      areaNamed(conn.area);
      const previous = typeof file.defaults[conn.area]?.connection === 'string' ? (file.defaults[conn.area]!.connection as string) : null;
      if (previous !== input.name) {
        file.defaults[conn.area] = { ...(file.defaults[conn.area] ?? {}), connection: input.name };
        writeConfigFile(path, file);
      }
      return { name: input.name, area: conn.area, previous, configFile: slashes(path) };
    },
  });

  const migrate = defineConfigCommand({
    path: ['connections', 'migrate'],
    description: 'Save the config file in the current version, with retired areas folded into the areas that replaced them and renamed keys (dossierPaths is now projectPaths) given their new names',
    input: z.object({}),
    writes: false,
    writesLocal: true,
    kind: 'cli-only',
    examples: [{}],
    run: async (_input, ctx) => {
      const { config } = access(ctx);
      const path = config.files.global;
      if (!existsSync(path)) return { configFile: slashes(path), written: false, reason: 'There is no config file, so there is nothing to migrate.' };
      const raw = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
      const file = readConfigForEdit(path);
      const from = typeof raw.version === 'number' ? raw.version : 1;
      const rawConnections = connectionAreas(raw, from);
      const rawDefaults = from === 1 ? {} : ((raw.defaults ?? {}) as Record<string, Record<string, unknown> | undefined>);
      const folded = Object.entries(file.connections).flatMap(([name, conn]) => {
        const was = rawConnections[name];
        return was && Object.hasOwn(RENAMED_AREAS, was) && conn.area !== was ? [{ connection: name, from: was, to: conn.area, deployment: conn.deployment ?? null }] : [];
      });
      // Keys only: what moved, never a value.
      const defaultsMoved = Object.entries(RENAMED_AREAS).flatMap(([old, renamed]) => {
        const had = rawDefaults[old];
        return had ? [{ from: old, to: renamed.area, keys: Object.keys(had).sort() }] : [];
      });
      const setAside = Object.entries(RENAMED_AREAS).flatMap(([old, renamed]) => {
        const named = rawDefaults[old]?.connection;
        const kept = file.defaults[renamed.area]?.connection;
        return typeof named === 'string' && kept !== named ? [{ area: renamed.area, setAside: named, kept: typeof kept === 'string' ? kept : null }] : [];
      });
      // Keys only, again: dossierPaths became projectPaths in version 4, and a version 4 file written by hand can still say the old one.
      const renamedKeys = Object.hasOwn(raw, 'dossierPaths') && from !== 1 ? [{ from: 'dossierPaths', to: 'projectPaths' }] : [];
      const changed = from !== CONFIG_VERSION || folded.length > 0 || defaultsMoved.length > 0 || renamedKeys.length > 0;
      if (changed) writeConfigFile(path, file);
      return {
        configFile: slashes(path),
        written: changed,
        fromVersion: from,
        toVersion: CONFIG_VERSION,
        folded,
        defaultsMoved,
        setAside,
        renamedKeys,
        ...(changed ? {} : { reason: `The file is already version ${CONFIG_VERSION} and names no retired area, so nothing was written.` }),
      };
    },
  });

  // Local and read-only: it describes what toil's own code declares, so it needs no config and no connection.
  const scopes = defineCommand({
    path: ['connections', 'scopes'],
    description: 'Show the scopes or permissions a credential needs for read-only use and for everything toil can do',
    toolDescription:
      "Returns, for each area whose credential has named scopes (github today), the kinds of credential it accepts (GitHub classic and fine-grained tokens), what read-only use needs (readOnly.needs), what everything toil can do needs (everything.needs), a link to the vendor's page for making one (createUrl, prefilled where the vendor supports it), and every scope with the commands that need it (entries). Set `area` for one area; an area that declares none returns an empty list with a warning, which means toil doesn't say, not that nothing is needed. Reads nothing from config and sends nothing.",
    input: z.object({
      area: z.string().optional().describe('Only this area, e.g. github'),
    }),
    writes: false,
    options: [{ flags: '--area <area>', field: 'area', description: 'Only this area' }],
    examples: [{}, { area: 'github' }],
    run: async (input, ctx) => {
      const chosen = input.area === undefined ? areas : [areaNamed(input.area)];
      const described = chosen.flatMap((a) => (a.scopes ? [{ area: a.name, ...describeScopes(a.scopes) }] : []));
      if (input.area !== undefined && described.length === 0) ctx.warn({ code: 'NO_SCOPES_DECLARED', message: `${input.area} declares no scopes, so toil doesn't say what its credential needs; that is not the same as nothing.` });
      return { areas: described };
    },
  });

  return [add, login, list, remove, test, writes, setDefault, migrate, importCommand(areas), scopes];
}

/** The area each connection in the raw file named, by name: a version 1 file has one per area key. */
function connectionAreas(raw: Record<string, unknown>, version: number): Record<string, string | undefined> {
  if (version === 1) return Object.fromEntries(Object.entries(raw).filter(([, v]) => typeof v === 'object' && v !== null && !Array.isArray(v)).map(([k]) => [k, k]));
  const conns = (raw.connections ?? {}) as Record<string, { area?: unknown } | undefined>;
  return Object.fromEntries(Object.entries(conns).map(([name, c]) => [name, typeof c?.area === 'string' ? c.area : undefined]));
}

function areaIn(areas: readonly AnyArea[], name: string): AnyArea {
  refuseRenamedArea(name);
  const area = areas.find((a) => a.name === name);
  if (area) return area;
  throw new ToilError('INVALID_INPUT', `toil has no area named "${name}".`, {
    fix: areas.length ? `Use one of: ${areas.map((a) => a.name).join(', ')}.` : 'This toil has no areas that take a connection yet.',
  });
}

/** What `connections add` is told beyond its input, when another command (`toil projects onboard`) runs it. */
export interface AddOptions {
  /** Answers to offer in place of the area's defaults, by setting key (a base URL on the toil project's host). */
  suggest?: Record<string, string>;
  /** Refuse, before anything is saved, settings that aren't on this host selector, as a toil project's `host` compares it. */
  host?: string;
}

/**
 * `toil connections add`: asks for the area (unless given), every setting and
 * each secret, shows what it will save and saves only on a yes. Exported so
 * `toil projects onboard` sets a missing connection up through this same flow.
 */
export async function addConnection(ctx: CommandContext<unknown>, areas: readonly AnyArea[], input: { name: string; area?: string | undefined; set?: string[] | undefined }, options: AddOptions = {}) {
  const { config, secrets, prompt } = access(ctx);
  checkName(input.name);
  const path = config.files.global;
  const file = readConfigForEdit(path);
  if (file.connections[input.name]) {
    throw new ToilError('INVALID_INPUT', `There's already a connection named "${input.name}".`, {
      fix: `Run toil connections login ${input.name} to replace its secret, or toil connections remove ${input.name} first.`,
    });
  }
  if (input.set !== undefined) return await addFromFlags(ctx, areas, file, path, { name: input.name, area: input.area, set: input.set });
  if (!prompt) throw needsTerminal('add', input.name, input.area ? areaIn(areas, input.area) : undefined);
  const area = areaIn(areas, input.area ?? (await prompt.ask(`Area (${areas.map((a) => a.name).join(', ')})`, areas.length === 1 ? areas[0]!.name : undefined, 'area')));

  const { settings, secretValues, borrowed } = await askSettings(prompt, area, input.name, options.suggest, async (own) => {
    // As the connection will resolve: the area's defaults, then defaults.<area>, then what was answered.
    const found = await borrowOffers(config, area, { ...(area.defaults ?? {}), ...(config.defaults[area.name] ?? {}), ...own }, secrets, ctx.signal);
    warnUnreadable(ctx.warn, area, found.unreadable);
    return found.offers;
  });
  // A borrowed secret is checked as present: the lender's resolved when it was offered.
  const standIns = Object.fromEntries(Object.keys(borrowed).map((k) => [k, 'borrowed']));
  const parsed = (area.connection as z.ZodObject).safeParse({ ...(area.defaults ?? {}), ...settings, ...standIns, ...secretValues });
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? '')).filter(Boolean))];
    throw new ToilError('INVALID_INPUT', `Those settings aren't a valid ${area.name} connection: check ${keys.join(', ')}. Nothing was saved.`, {
      fix: `Run toil connections add ${input.name} again.`,
      details: parsed.error.issues.map((i) => ({ path: i.path, message: i.message })),
    });
  }
  if (options.host !== undefined && !hostMatches({ ...(area.defaults ?? {}), ...settings }, options.host, area.siteApis)) {
    throw new ToilError('INVALID_INPUT', `That ${area.name} connection isn't on ${options.host}, the host the toil project selects, so it wouldn't be used. Nothing was saved.`, {
      fix: `Give a base URL on ${options.host}${options.suggest?.baseUrl ? `, such as ${options.suggest.baseUrl}` : ''}.`,
    });
  }
  // Nothing is saved until the person has seen what will be. Secrets are
  // named, never shown: they were typed hidden and stay that way.
  const review = [
    `area ${area.name}`,
    // An object or array setting (Jira's customFields) reads as JSON, not [object Object].
    ...Object.entries(settings).map(([k, v]) => `${k} ${typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)}`),
    ...Object.keys(secretValues).map((k) => `${k} to the OS credential store`),
  ].join(', ');
  // The standing half of the write gate is said before the yes, not found out after it: a person's own
  // connection starts with writes on (the maintainer's call, 2026-12-14, #697), and the way back is one command.
  const answer = await prompt.ask(
    `Save ${input.name} (${review})? Writes will be on for it: a command can change data in ${area.name} through it, and only when the call also passes --allow-write. toil connections writes ${input.name} off makes it read-only at any time. y/n`,
    'y',
    'confirm',
  );
  if (!/^y(es)?$/i.test(answer)) throw new ToilError('CANCELLED', 'Nothing was saved.', { fix: `Run toil connections add ${input.name} again.` });

  // The questions may have taken minutes, and another toil may have changed
  // the file meanwhile: check the name is still free before storing anything,
  // and add to the file as it is now, not as it was read.
  if (readConfigForEdit(path).connections[input.name]) throw changedMeanwhile(path, input.name, 'add');
  const kept = await storeNew(secrets, input.name, secretValues, ctx.signal);
  let saved: ReturnType<typeof saveNew>;
  try {
    saved = saveNew(path, input.name, area, settings, kept);
  } catch (err) {
    throw await withdrawStored(err, path, Object.values(kept).filter(isKeychainRef), secrets, ctx);
  }
  // An env var outranks the file (Configuration Precedence), so say when what was saved won't be what applies.
  // A config that won't reload leaves that unsaid rather than guessed at; the next command reports the file itself.
  try {
    if (reloadConfig(access(ctx), areas).sources[`${input.name}.writes`] === 'env') {
      ctx.warn({ code: 'OVERRIDDEN_BY_ENV', message: `An env var sets writes for "${input.name}" and wins over the file; unset it (${connectionEnvName(input.name, 'writes')}, or ${area.envName('writes')} for the area's default connection) for the saved setting to apply.` });
    }
  } catch (err) {
    if (ctx.signal.aborted) throw err;
  }
  return { ...saved, borrowed };
}

/**
 * Adds connection `name` to the config file as it is at this moment, and makes it the area's default when it's the first.
 * Only the prompted flow comes here, so only a connection a person created (at a terminal, or in Toil UI through the
 * API's `person`) is saved with `writes: true`: the standing half of the write gate, which the confirm question said
 * first. Every write still needs `--allow-write` or the person's press, and `connections writes <name> off` takes it
 * back. The form asking permission to grant permission was retired; the person filling it in was the permission.
 */
function saveNew(path: string, name: string, area: AnyArea, settings: Settings, kept: Settings) {
  const file = readConfigForEdit(path);
  if (file.connections[name]) throw changedMeanwhile(path, name, 'add');
  file.connections[name] = { area: area.name, ...settings, ...kept, writes: true };
  // The first connection to an area becomes its default, so adding a
  // second one later doesn't leave the area with no default.
  const others = Object.keys(file.connections).filter((n) => n !== name && file.connections[n]!.area === area.name);
  if (others.length === 0 && typeof file.defaults[area.name]?.connection !== 'string') {
    file.defaults[area.name] = { ...(file.defaults[area.name] ?? {}), connection: name };
  }
  writeConfigFile(path, file);
  return { name, area: area.name, configFile: slashes(path), secrets: whereKept(kept), writes: true };
}

/**
 * `connections add --set`: the non-secret settings come from flags, so an agent's
 * shell, which has no terminal, can create the connection on the person's yes.
 * It asks nothing and takes no secret: a secret key in `--set` is refused, and the
 * result names `connections login`, where only the person types it. Writes stay
 * off: only a connection a person creates starts with them on, and only a person
 * turns them on for this one. Like the prompted flow, the first connection to
 * an area becomes its default. Nobody has ever approved a change ticket for a
 * flag that does less than the form it replaces.
 */
async function addFromFlags(
  ctx: CommandContext<unknown>,
  areas: readonly AnyArea[],
  file: EditableConfig,
  path: string,
  input: { name: string; area: string | undefined; set: string[] },
) {
  if (!input.area) {
    throw new ToilError('INVALID_INPUT', '--set needs --area, because nothing is asked.', { fix: `Run toil connections add ${input.name} --area <area> --set key=value.` });
  }
  const area = areaIn(areas, input.area);
  const shape = area.connection.shape as Record<string, z.ZodType>;
  const secretKeys: string[] = area.secrets ?? [];
  const plain = Object.keys(shape).filter((k) => !secretKeys.includes(k)).join(', ');
  const settings: Settings = {};
  for (const pair of input.set) {
    const at = pair.indexOf('=');
    const key = at < 0 ? pair : pair.slice(0, at);
    if (at < 0 || key === '') {
      throw new ToilError('INVALID_INPUT', `--set takes key=value, not "${pair}".`, { fix: `Use --set <key>=<value>. ${area.name} settings: ${plain}.` });
    }
    if (secretKeys.includes(key)) {
      throw new ToilError('INVALID_INPUT', `${key} is a secret, and a secret is never given as a flag. Nothing was saved.`, {
        fix: `Create the connection without it, then have the person run toil connections login ${input.name}, or enter it in Toil UI's Settings.`,
      });
    }
    // A pairing (tokenFrom) points this connection at another one's credential: moving a secret, which is the person's to do.
    if (secretKeys.some((k) => pairingKey(k) === key)) {
      throw new ToilError('INVALID_INPUT', `${key} borrows another connection's secret, and an agent never moves one. Nothing was saved.`, {
        fix: `Create the connection without it; the person adds ${key} to it themselves.`,
      });
    }
    if (!(key in shape)) {
      throw new ToilError('INVALID_INPUT', `${area.name} connections have no setting named "${key}". Nothing was saved.`, { fix: `Its settings are: ${plain}.` });
    }
    settings[key] = coerce(shape[key]!, pair.slice(at + 1));
  }
  // The secrets are present as stand-ins so the rest of the connection is validated now; they are never stored.
  const standIns = Object.fromEntries(secretKeys.map((k) => [k, 'stand-in']));
  const parsed = (area.connection as z.ZodObject).safeParse({ ...(area.defaults ?? {}), ...settings, ...standIns });
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((i) => String(i.path[0] ?? '')).filter(Boolean))];
    throw new ToilError('INVALID_INPUT', `Those settings aren't a valid ${area.name} connection: check ${keys.join(', ')}. Nothing was saved.`, {
      fix: `Run toil connections add ${input.name} --area ${area.name} again with those --set values.`,
      details: parsed.error.issues.map((i) => ({ path: i.path, message: i.message })),
    });
  }
  file.connections[input.name] = { area: area.name, ...settings };
  const others = Object.keys(file.connections).filter((n) => n !== input.name && file.connections[n]!.area === area.name);
  if (others.length === 0 && typeof file.defaults[area.name]?.connection !== 'string') {
    file.defaults[area.name] = { ...(file.defaults[area.name] ?? {}), connection: input.name };
  }
  writeConfigFile(path, file);
  // Only the secrets this connection can't do without: the schema, variants included, says which (an optional
  // one, such as a database password, is left out rather than guessed at).
  const required = secretKeys.filter((k) => {
    const others = Object.fromEntries(Object.entries(standIns).filter(([name]) => name !== k));
    const without = (area.connection as z.ZodObject).safeParse({ ...(area.defaults ?? {}), ...settings, ...others });
    return !without.success && without.error.issues.some((issue) => issue.path[0] === k);
  });
  const { secretNeeded, fromEnv } = await whatIsStillNeeded(ctx, areas, area, input.name, required);
  // A secret the person could borrow rather than type (Jira Cloud's API token, for Confluence Cloud on the
  // same site) is named, so the agent can tell them. Only the person says yes, at login: an agent never
  // sets the pairing, which is why --set refuses it above.
  // A config that won't reload leaves the answer unknown (null), never a "none" it didn't look for.
  let found: Awaited<ReturnType<typeof borrowOffers>> | null = { offers: [], unreadable: [] };
  if (secretNeeded.length > 0) {
    try {
      const fresh = reloadConfig(access(ctx), areas);
      found = await borrowOffers(fresh, area, { ...(area.defaults ?? {}), ...(fresh.defaults[area.name] ?? {}), ...settings }, access(ctx).secrets, ctx.signal, input.name);
    } catch (err) {
      if (ctx.signal.aborted) throw err;
      found = null;
    }
  }
  if (found) warnUnreadable(ctx.warn, area, found.unreadable);
  const reusable = (found?.offers ?? []).filter((o) => secretNeeded.includes(o.key));
  if (secretNeeded.length > 0) {
    const reuse = reusable.map((o) => {
      const off = mismatched(o, settings);
      const caveat = off.length > 0 ? ` It works only with ${o.from}'s ${off.join(', ')}, which differs from the one set here, so change that first.` : '';
      return ` ${o.from} (${area.shares!.area.name}) already holds ${withArticle(o.key)} that works here: toil connections login ${input.name} offers to reuse it, so the person needn't enter it again.${caveat}`;
    });
    ctx.warn({
      code: 'SECRET_NEEDED',
      message: `${input.name} has no ${secretNeeded.join(', ')} yet. The person runs toil connections login ${input.name} in their own terminal, or enters it in Toil UI's Settings.${reuse.join('')} Writes are off.`,
    });
  }
  const secretReusable = found ? Object.fromEntries(reusable.map((o) => [o.key, o.from])) : null;
  return { name: input.name, area: area.name, configFile: slashes(path), secrets: {}, secretNeeded, secretFromEnv: fromEnv, secretReusable, writes: false };
}

/** The config as the next call will load it, after the file changed (also how `toil projects onboard` tests what it just added). */
export function reloadConfig(manage: ConfigAccess, areas: readonly AnyArea[]) {
  const path = manage.config.files.global;
  return loadConfig({
    env: manage.env,
    cwd: dirname(path),
    home: dirname(dirname(path)),
    configPath: path,
    areas: areas.map((a) => ({ name: a.name, fallbacks: a.fallbacks, ...(a.fallbackWhen ? { fallbackWhen: a.fallbackWhen } : {}), contextInputs: Object.keys(a.context), ...(a.siteApis ? { siteApis: a.siteApis } : {}) })),
  });
}

/**
 * Which of the required secrets the connection still lacks, asked of the real
 * resolver on the config as the next call will load it, so CI fallbacks and their
 * conditions (`fallbackWhen`), TOIL_CONN_ and TOIL_<AREA> variables, renamed keys,
 * area defaults and `<key>From` pairings all count exactly as they do on a call, and
 * can't drift from it. Nothing reads a value out of the process: a secret from
 * env is named by its variable, which the loader's own record of sources says. If
 * the config can't be loaded here, every required secret is reported as needed.
 */
async function whatIsStillNeeded(ctx: CommandContext<unknown>, areas: readonly AnyArea[], area: AnyArea, name: string, required: string[]) {
  const manage = access(ctx);
  let fresh;
  try {
    fresh = reloadConfig(manage, areas);
    await resolveConnection(fresh, area, name, () => {}, manage.secrets, ctx.signal);
    return { secretNeeded: [] as string[], fromEnv: suppliedByEnv(manage.env, fresh, area, name, required) };
  } catch (err) {
    const missing = err instanceof ToilError && err.code === 'CONFIG_INVALID' ? new Set(((err.details ?? []) as Array<{ path?: unknown[] }>).map((d) => String(d.path?.[0] ?? ''))) : undefined;
    const secretNeeded = missing ? required.filter((k) => missing.has(k)) : required;
    return { secretNeeded, fromEnv: fresh ? suppliedByEnv(manage.env, fresh, area, name, required.filter((k) => !secretNeeded.includes(k))) : {} };
  }
}

/** For secrets the loader took from env or a CI fallback, the variable that supplied each (its name, never its value). */
function suppliedByEnv(env: NodeJS.ProcessEnv, config: ReturnType<typeof reloadConfig>, area: AnyArea, name: string, keys: string[]): Record<string, string> {
  const fallbacks = (area.fallbacks as Record<string, string[] | undefined> | undefined) ?? {};
  return Object.fromEntries(
    keys.flatMap((k) => {
      const source = config.sources[`${name}.${k}`];
      if (source !== 'env' && source !== 'ci') return [];
      const names = source === 'ci' ? (fallbacks[k] ?? []) : [connectionEnvName(name, k), area.envName(k)];
      const found = names.find((v) => (env[v] ?? '') !== '');
      return found ? [[k, found]] : [];
    }),
  );
}

/**
 * `toil connections test`: resolves one connection as every area command
 * does, then sends the area's one cheap authenticated read. `config` is
 * passed so `toil projects onboard` can test a connection it has just added.
 */
export async function testConnection(ctx: CommandContext<unknown>, areas: readonly AnyArea[], config: ConfigAccess['config'], name: string) {
  const { secrets } = access(ctx);
  const settings = config.connections[name];
  if (!settings) throw new ToilError('INVALID_INPUT', `There's no connection named "${name}".`, { fix: 'Run toil connections list to see the names.' });
  const area = areaIn(areas, settings.area);
  // The same resolution every area command gets: defaults, env, the store, pairing and validation.
  const connection = await resolveConnection(config, area, name, ctx.warn, secrets, ctx.signal);
  const host = hostOf(connection, new Set(area.secrets));
  const probe = area.request ? area.probe?.(connection) : undefined;
  if (!probe) {
    ctx.warn({
      code: 'NOT_LIVE_TESTED',
      message: `toil has no live check for ${area.name} connections${area.probe ? ' set up like this one' : ''}, so nothing was sent. The settings are complete and the secret was read.`,
    });
    return { name, area: area.name, host, live: false, authenticated: false, request: null };
  }
  // JSON through core unless the area declares a text answer: a sign-in page served with a 200 is
  // the same HTTP error here that a real command would get, never a healthy connection.
  const apiCtx = { fetch: ctx.fetch, signal: ctx.signal, connection };
  const first = await apiResponse(area, apiCtx, probe.path, { as: probe.as ?? 'json', ...(probe.query ? { query: probe.query } : {}) });
  const body = first.data;
  if (probe.accepts && !probe.accepts(body)) {
    throw new ToilError('AUTH', `${area.name} answered GET ${probe.path} for connection "${name}" as an anonymous user, so its credential wasn't accepted.`, {
      fix: `Run toil connections login ${name} with a new credential, or replace the one its env var sets.`,
    });
  }
  if (probe.authenticated === false) {
    ctx.warn({ code: 'NOT_AUTHENTICATED', message: `${area.name} has no cheap read that needs the credential, so this test shows the host answers, not that the credential works.` });
  }
  // Deeper than the one cheap read: what the credential itself says (its expiry), and the reads a real command would make.
  const facts = probe.inspect?.(first.headers);
  const expires = facts?.expires ?? null;
  if (expires !== null) {
    const days = (Date.parse(expires) - Date.now()) / 86_400_000;
    if (days <= 7) ctx.warn({ code: 'CREDENTIAL_EXPIRES_SOON', message: days <= 0 ? `The credential on "${name}" expired ${expires}.` : `The credential on "${name}" expires ${expires}, in ${Math.max(1, Math.ceil(days))} day${Math.ceil(days) === 1 ? '' : 's'}.` });
  }
  const checked: string[] = [`GET ${probe.path}`];
  for (const step of probe.deeper ?? []) {
    try {
      await apiRequest(area, apiCtx, step.path, { as: 'json' });
    } catch (e) {
      if (!(e instanceof ToilError)) throw e;
      throw new ToilError(e.code, `${area.name} accepted the credential on GET ${probe.path} for connection "${name}", but ${step.what} failed: ${e.message}`, { ...(e.fix ? { fix: e.fix } : {}), details: { request: `GET ${step.path}` } });
    }
    checked.push(`GET ${step.path}`);
  }
  return { name, area: area.name, host, live: true, authenticated: probe.authenticated !== false, request: `GET ${probe.path}`, checked, expires, scopes: facts?.scopes ?? null };
}

function access(ctx: CommandContext<unknown>): ConfigAccess {
  if (!ctx.manage) throw new Error('A connections command ran without ctx.manage; define it with defineConfigCommand.');
  return ctx.manage;
}

function checkName(name: string): void {
  if (!CONNECTION_NAME.test(name)) {
    throw new ToilError('INVALID_INPUT', `"${name}" isn't a valid connection name.`, { fix: 'Use lowercase letters, digits and single hyphens, starting with a letter, e.g. corp-jira.' });
  }
}

/**
 * A connection as the config file holds it now, re-read for a command that
 * asked its questions after it first read the file. Whatever another toil
 * saved meanwhile is kept, since only this connection is changed and the rest
 * is written back as found. If the connection itself was removed or moved to
 * another area meanwhile, that's refused rather than resurrected.
 */
function rereadConnection(path: string, name: string, area: string, command: string): { file: EditableConfig; conn: Settings & { area: string } } {
  const file = readConfigForEdit(path);
  const conn = file.connections[name];
  if (!conn || conn.area !== area) throw changedMeanwhile(path, name, command);
  return { file, conn };
}

/** The refusal when the config file changed under a command waiting for an answer. Change control, but for one file. */
function changedMeanwhile(path: string, name: string, command: string): ToilError {
  return new ToilError('INVALID_INPUT', `Connection "${name}" changed in ${slashes(path)} while toil was waiting for your answers, so nothing was saved.`, {
    fix: `Run toil connections list to see it as it is now, then run toil connections ${command} ${name} again.`,
  });
}

/**
 * The file changed in the moment between storing a secret and writing the
 * config that points at it. The entries just stored are deleted again unless
 * the file as it is now uses them, and the refusal says what became of them,
 * so "nothing was saved" stays true or is corrected.
 */
async function withdrawStored(err: unknown, path: string, refs: string[], secrets: SecretStore | undefined, ctx: CommandContext<unknown>): Promise<unknown> {
  if (!(err instanceof ToilError) || refs.length === 0) return err;
  // A file that can't be read now can't say what uses the entries, so none is deleted and each is named.
  let now: EditableConfig | undefined;
  try {
    now = readConfigForEdit(path);
  } catch {
    now = undefined;
  }
  const kept: string[] = [];
  for (const ref of refs) {
    const used = now === undefined || [...Object.values(now.connections), ...Object.values(now.defaults)].some((s) => Object.values(s).includes(ref));
    if (used) {
      kept.push(ref);
      continue;
    }
    // An entry already gone (another toil removed it) was not kept; only one that couldn't be deleted was.
    try {
      if (!secrets) throw new Error('no OS credential store is available here');
      await secrets.delete(refName(ref), ctx.signal);
    } catch {
      kept.push(ref);
    }
  }
  if (kept.length === 0) return err;
  return new ToilError(err.code, `${err.message.replace(/, so nothing was saved\.$/, '.')} The config file was not changed, but the secret was already in the OS credential store as ${kept.join(', ')}, which the file now uses or which couldn't be deleted.`, {
    ...(err.fix ? { fix: err.fix } : {}),
  });
}

/** The connection as written in the file; one defined only by env vars can't be edited here. */
function fileConnection(file: EditableConfig, name: string, config: ConfigAccess['config']) {
  const conn = file.connections[name];
  if (conn) return conn;
  if (config.connections[name]) {
    throw new ToilError('INVALID_INPUT', `Connection "${name}" is defined by env vars, not your config file, so there's nothing here to change.`, {
      fix: `Change the TOIL_CONN_${name.toUpperCase().replace(/-/g, '_')}_* variables instead.`,
    });
  }
  throw new ToilError('INVALID_INPUT', `There's no connection named "${name}" in ${slashes(config.files.global)}.`, { fix: 'Run toil connections list to see the names.' });
}

/**
 * The connections the config file holds. A file the edit commands would
 * refuse to rewrite (a version 1 file with keys version 1 ignored) still
 * loaded, so it falls back to the connections with a value read from it.
 */
function fileConnectionNames(config: ConfigAccess['config']): Set<string> {
  try {
    return new Set(Object.keys(readConfigForEdit(config.files.global).connections));
  } catch {
    return new Set(Object.keys(config.connections).filter((name) => Object.keys(config.connections[name]!).some((key) => config.sources[`${name}.${key}`] === 'global')));
  }
}

/** The env vars that define connection `name` with no file: its area, then every key it holds. */
function envDefinition(name: string, area: AnyArea | undefined): string[] {
  const keys = area ? Object.keys(area.connection.shape) : ['<key>'];
  return [`${connectionEnvName(name, 'area')}=${area?.name ?? '<area>'}`, ...keys.map((k) => connectionEnvName(name, k))];
}

/** Without a terminal the commands can't ask, so they say how to do the same with env vars. */
function needsTerminal(command: string, name: string, area: AnyArea | undefined): ToilError {
  const vars = envDefinition(name, area);
  return new ToilError('INVALID_INPUT', `toil connections ${command} asks its questions on a terminal, and this isn't one.`, {
    fix: `Run it in a terminal, or define the connection with env vars instead: ${vars.join(', ')}.`,
  });
}

function label(area: AnyArea, key: string): string {
  const description = (area.connection.shape as Record<string, z.ZodType>)[key]?.description;
  return description ? `${key} (${description})` : key;
}

/** A password is asked for as one, so nobody pastes a token where a database expects their password. */
function secretLabel(area: AnyArea, key: string): string {
  return area.secretKinds[key] === 'password' ? `${label(area, key)} [password]` : label(area, key);
}

/**
 * Asks for every setting the area declares, defaults from defineArea shown
 * and kept on an empty answer, then for its secrets without echo. Only the
 * secrets the area declares are asked for: an area that signs in with a token
 * is never asked for a username and password.
 */
async function askSettings(
  prompt: Prompter,
  area: AnyArea,
  name: string,
  suggest: Record<string, string> = {},
  /** Given the settings answered so far, what may be borrowed instead of asked for. */
  findOffers: (answered: Settings) => Promise<BorrowOffer[]> = async () => [],
): Promise<{ settings: Settings; secretValues: Record<string, string>; borrowed: Record<string, string> }> {
  const shape = area.connection.shape as Record<string, z.ZodType>;
  const secretKeys: string[] = area.secrets ?? [];
  const keys = Object.keys(shape)
    .filter((k) => !secretKeys.includes(k))
    .sort((a, b) => Number(b === 'baseUrl') - Number(a === 'baseUrl'));
  // Where the area offers to borrow a secret, the settings the offer turns on are asked first, then
  // the ones the borrowed secret must match (defaulting to the lender's), and the pairing last, as a question.
  const offer = area.shares?.offer;
  const pairings = offer ? new Set((area.shares?.keys ?? []).map(pairingKey)) : new Set<string>();
  const matched = new Set(offer?.match ?? []);
  const settings: Settings = {};
  const ask = async (key: string, offered: string | undefined) => {
    const fallback = area.defaults?.[key] === undefined ? undefined : String(area.defaults[key]);
    const answer = await prompt.ask(label(area, key), offered ?? fallback, `setting:${key}`);
    // An answer equal to the provider default isn't written, so the default can still change.
    if (answer !== '' && answer !== fallback) settings[key] = coerce(shape[key]!, answer);
  };
  const suggested = (key: string) => (Object.hasOwn(suggest, key) ? suggest[key] : undefined);
  for (const key of keys.filter((k) => !pairings.has(k) && !matched.has(k))) await ask(key, suggested(key));
  const offers = offer ? await findOffers({ ...settings }) : [];
  for (const key of keys.filter((k) => matched.has(k))) await ask(key, suggested(key) ?? offers.find((o) => o.match[key] !== undefined)?.match[key]);
  const borrowed: Record<string, string> = {};
  for (const o of offers) {
    if (await askBorrow(prompt, area, o, { ...(area.defaults ?? {}), ...settings })) {
      Object.assign(settings, borrowSetting(o));
      borrowed[o.key] = o.from;
    }
  }
  // With nothing offered, a pairing is a setting like any other, as it always was.
  for (const key of keys.filter((k) => pairings.has(k) && !offers.some((o) => pairingKey(o.key) === k))) await ask(key, suggested(key));
  const secretValues: Record<string, string> = {};
  for (const key of secretKeys.filter((k) => borrowed[k] === undefined)) {
    // A secret the connection can't do without is asked for again on an empty answer, rather than saved as nothing.
    const required = area.defaults?.[key] === undefined && shape[key]?.safeParse(undefined).success === false;
    const value = await askCheckedSecret(prompt, secretLabel(area, key), key, {
      password: area.secretKinds[key] === 'password',
      empty: required ? 'required' : 'skip',
      envVars: envDefinition(name, area),
    });
    if (value !== '') secretValues[key] = value;
  }
  return { settings, secretValues, borrowed };
}

function required(secrets: SecretStore | undefined, ref: string): SecretStore {
  if (secrets) return secrets;
  const [connection, key] = ref.split('.');
  throw new ToilError('CREDENTIAL_STORE', 'No OS credential store is available here.', {
    fix: `Set ${connectionEnvName(connection!, key!)} instead: without a credential store, secrets come from env vars.`,
  });
}

/**
 * Stores each new secret and returns the references for config. If one fails,
 * the ones already stored are removed again: config was never written, so
 * nothing refers to them.
 */
async function storeNew(secrets: SecretStore | undefined, name: string, values: Record<string, string>, signal: AbortSignal): Promise<Settings> {
  const kept: Settings = {};
  const stored: string[] = [];
  try {
    for (const [key, value] of Object.entries(values)) {
      const ref = refFor(name, key);
      await storeVerified(required(secrets, ref), ref, value, signal);
      stored.push(ref);
      kept[key] = `${KEYCHAIN_PREFIX}${ref}`;
    }
  } catch (err) {
    for (const ref of stored) {
      try {
        await secrets?.delete(ref);
      } catch {
        // Best effort: the error being thrown is the one worth reporting.
      }
    }
    throw err;
  }
  return kept;
}

/** Deletes a store entry once nothing in config refers to it. Returns whether it deleted one. */
async function deleteUnreferenced(file: EditableConfig, value: string, secrets: SecretStore | undefined, ctx: CommandContext<unknown>): Promise<boolean> {
  const stillUsed = [...Object.values(file.connections), ...Object.values(file.defaults)].some((s) => Object.values(s).includes(value));
  if (stillUsed) return false;
  try {
    if (!secrets) throw new Error('no OS credential store is available here');
    return await secrets.delete(refName(value), ctx.signal);
  } catch (err) {
    ctx.warn({ code: 'CREDENTIAL_STORE_LEFTOVER', message: `Config no longer uses ${value}, but it couldn't be deleted from the OS credential store: ${err instanceof Error ? err.message : String(err)}` });
    return false;
  }
}

function whereKept(values: Settings): Record<string, 'store' | 'file'> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, isKeychainRef(v) ? 'store' : 'file']));
}

/** The host from `baseUrl`, or a `host` setting; never anything an area calls a secret. */
function hostOf(conn: Settings, secretKeys: Set<string>): string | null {
  if (typeof conn.baseUrl === 'string' && !secretKeys.has('baseUrl')) {
    try {
      return new URL(conn.baseUrl).host;
    } catch {
      return null;
    }
  }
  return typeof conn.host === 'string' && !secretKeys.has('host') && !isKeychainRef(conn.host) ? conn.host : null;
}

const slashes = (path: string) => path.replace(/\\/g, '/');
