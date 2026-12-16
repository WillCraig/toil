/**
 * The Backlog's offer where a Toil project names no ticket rules (principle 13): the recommended three, User story,
 * Acceptance criteria as a checklist and Bug repro, as one press a person makes. The press runs the same
 * `projects standards set` Settings, Ticket rules runs, through toil's config commands, which toil serves to Toil UI only
 * for a person; toil itself never picks rules for a team (src/core/standards/builtin.ts). "Choose others" goes to that
 * page. Once chosen, the rules are read again, so the Rules section shows them, not yet judged.
 * The standard operating procedure for adopting a standard operating procedure: one button.
 */

import { useState } from 'react';
import { Button } from 'react-aria-components';
import { Empty, EmptyLink } from '../components/empty.tsx';
import { useData } from '../data.ts';
import { RECOMMENDED_STANDARDS, RECOMMENDED_WORDS } from '../rules.ts';
import { OutcomeLine, failedOutcome, outcomeOf, type Outcome } from './settings/parts.tsx';

export function RecommendRules() {
  const { toilProject, config, refresh, rules } = useData();
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const off = !config ? "This view can't change toil's settings." : config.disabled;
  const use = async () => {
    if (!config) return;
    setBusy(true);
    setOutcome(null);
    try {
      const e = await config.run('projects standards set', { toilProject: toilProject.name, use: [...RECOMMENDED_STANDARDS] });
      setOutcome(outcomeOf(e, `${toilProject.name}'s items are held to the recommended rules now. Check them with your AI agent to see which items meet them.`));
      if (e.ok) {
        rules?.reload?.();
        refresh?.();
      }
    } catch (e) {
      setOutcome(failedOutcome(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-rules-recommend="">
      <Empty
        message={`No ticket rules yet. Recommended: ${RECOMMENDED_WORDS}.`}
        action={
          <>
            <Button className="btn btn--small btn--accent" onPress={() => void use()} isDisabled={busy || Boolean(off)} data-rules-recommend-use="">
              {busy ? 'Choosing…' : 'Use the recommended rules'}
            </Button>
            <EmptyLink href={`#/settings/rules/${encodeURIComponent(toilProject.name)}`}>Choose others</EmptyLink>
          </>
        }
        help="ticket-rules"
      />
      {off && !outcome && (
        <p className="note" data-rules-recommend-off="">
          {off}
        </p>
      )}
      <OutcomeLine outcome={outcome} />
    </div>
  );
}
