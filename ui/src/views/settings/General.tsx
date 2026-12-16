/**
 * Settings, General: notifications and links to learning content (their own
 * components), then one closed "Advanced" disclosure (principle 11) holding
 * what few people need: wiping the cache Toil UI keeps, the file bound, the
 * time limit, and Usage (how Toil and the AI agent have been used, Usage.tsx). Toil has no command that changes the last two, and Toil UI
 * doesn't edit toil's files, so they are shown read-only in plain words, with
 * no file path or variable name: the people who read this page don't set
 * either (the maintainer's decision, 2026-11-09). The file workspace bound is
 * the one a config file can relax, and toil says so on every envelope when it
 * is, which is how this page knows.
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ConfigApi, SettingsInfo } from '../../config.ts';
import { Card } from '../../components/layout.tsx';
import { Help, InfoTip, useLandOn } from '../../components/help.tsx';
import { SummaryChevron } from '../../components/disclosure.tsx';
import { Loader } from '../../moments/Moments.tsx';
import { matches } from '../../shortcuts.ts';
import type { ModelUsageApi } from '../../server-client.ts';
import { Usage } from './Usage.tsx';

const seconds = (ms: number) => (ms % 1000 === 0 ? `${ms / 1000} s` : `${ms} ms`);

/** What wiping the cache needs from the page that holds it (src/local.tsx), and when it last ran. */
export interface CacheControl {
  wipe: () => Promise<void>;
  /** Kept by the page, not by this screen, because a wipe makes every view read again and this one with them. */
  wipedAt: string | null;
}

/** The cache Toil UI keeps of what it read: wiping it asks first, with Cancel focused. */
export function WipeCache({ cache }: { cache: CacheControl }) {
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);
  const close = () => {
    setConfirming(false);
    trigger.current?.focus();
  };
  return (
    <div className="wipe-cache">
      <h3>
        Wipe the cache{' '}
        <InfoTip label="wiping the cache" tip="Deletes what Toil UI saved here from your tools; views stay empty until the next sync. Your tools are not touched.">
          <p>Deletes what Toil UI saved here from your tools; views stay empty until the next sync. Your tools are not touched.</p>
        </InfoTip>
      </h3>
      <button type="button" className="btn" ref={trigger} onClick={() => setConfirming(true)} aria-expanded={confirming} aria-controls="wipe-confirm">
        Wipe the cache…
      </button>
      {confirming && (
        <div className="sync-confirm" id="wipe-confirm" role="group" aria-labelledby="wipe-confirm-text" onKeyDown={(e) => matches('wipeCancel', e) && close()}>
          <p id="wipe-confirm-text">Delete everything Toil UI synced to this computer? Your tools are not touched.</p>
          <div className="sync-actions">
            <button
              type="button"
              className="sync-danger"
              onClick={() =>
                cache.wipe().then(
                  () => setConfirming(false),
                  (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)),
                )
              }
            >
              Wipe it
            </button>
            <button type="button" ref={cancel} onClick={close}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {problem && (
        <p role="alert" className="failure">
          The cache wasn't wiped: {problem}
        </p>
      )}
      {cache.wipedAt && !problem && (
        <p role="status" className="note">
          The cache is wiped. Nothing synced is left on this computer.
        </p>
      )}
    </div>
  );
}

function Limits({ config }: { config: ConfigApi }) {
  const [relaxed, setRelaxed] = useState<string | null>(null);
  const [settings, setSettings] = useState<SettingsInfo | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    config.run('connections list', {}).then(
      (e) => {
        if (!e.ok) return setFailed(e.error.message);
        setRelaxed(e.meta.warnings?.find((w) => w.code === 'BOUND_RELAXED')?.message ?? null);
      },
      (e: unknown) => setFailed(e instanceof Error ? e.message : String(e)),
    );
    config.settings().then(setSettings, (e: unknown) => setFailed(e instanceof Error ? e.message : String(e)));
  }, [config]);

  if (failed) {
    return (
      <div role="alert" className="failure">
        <p>The limits didn't load: {failed}</p>
      </div>
    );
  }
  if (!settings) return <Loader size="panel" message="Reading the limits…" />;
  const t = settings.timeout;
  return (
    <>
      <Card as="section" className="panel" aria-labelledby="bounds">
        <h3>
          <span id="bounds">Bounds</span> <Help topic="bounds" />
        </h3>
        <dl className="fields">
          <dt>Files</dt>
          <dd>{relaxed ? "Relaxed: Toil may read and write files anywhere you can, except its own settings." : 'Held: Toil reads and writes files only inside your working folder.'}</dd>
        </dl>
        {relaxed && <p className="note">Toil says: {relaxed}</p>}
      </Card>
      <Card as="section" className="panel" aria-labelledby="timeout">
        <h3>
          <span id="timeout">Time limit</span>{' '}
          <InfoTip label="the time limit" tip="A longer job, such as a scan or a report, gets its own limit. This one is set outside Toil UI, so it can't be changed here.">
            <p>A longer job, such as a scan or a report, gets its own limit. This one is set outside Toil UI, so it can't be changed here.</p>
          </InfoTip>
        </h3>
        <dl className="fields">
          <dt>Each request stops after</dt>
          <dd>
            {seconds(t.effectiveMs)}
            {t.effectiveMs === t.defaultMs ? ", Toil's default" : ', set outside Toil UI'}
          </dd>
        </dl>
      </Card>
    </>
  );
}

/** Where Usage's own address lands: `#/settings/general/usage`, and its Codex rates at `…/usage/rates`. */
export const USAGE_HREF = '#/settings/general/usage';
const USAGE_ID = 'settings-usage';

/**
 * Closed by default: the page's own settings come first, and these are one step further in. Usage is
 * an admin screen a step further still, in a section of its own, and is mounted only once that
 * section is opened: its dashboards read toil's audit log and the agent's usage, and a closed
 * `<details>` still renders what it holds. `usage` opens both on arrival from Usage's address
 * (`'open'`), or with its Codex rates in view (`'rates'`, which the rates' own section focuses).
 */
export function Advanced({ config, cache, modelUsage = null, usage = null }: { config: ConfigApi | null; cache?: CacheControl | undefined; modelUsage?: ModelUsageApi | null; usage?: 'open' | 'rates' | null }) {
  const [open, setOpen] = useState(usage !== null);
  const [usageOpen, setUsageOpen] = useState(usage !== null);
  // An address that names Usage opens it, also when General is already on screen (the palette, a link in a notice).
  useLayoutEffect(() => {
    if (usage === null) return;
    setOpen(true);
    setUsageOpen(true);
  }, [usage]);
  // The rates focus their own heading once read; Usage itself takes focus on its summary, so the person lands where the address pointed.
  useLandOn(usage === 'open' ? USAGE_ID : null, usageOpen);
  return (
    <details className="advanced more" data-advanced="" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <SummaryChevron />
        Advanced
      </summary>
      {cache && <WipeCache cache={cache} />}
      {config && <Limits config={config} />}
      <details className="advanced-usage more" data-advanced-usage="" open={usageOpen} onToggle={(e) => setUsageOpen(e.currentTarget.open)}>
        <summary id={USAGE_ID}>
          <SummaryChevron />
          Usage
        </summary>
        {usageOpen && <Usage config={config} modelUsage={modelUsage} landOn={usage === 'rates' ? 'model-usage-rates' : null} />}
      </details>
    </details>
  );
}
