/**
 * The one quiet row a board card carries while an agent has something to tell about its item (#697): the step, the
 * theme's agent mark, and one line of what it is doing now or what it waits on (./card.ts has the rules). The row is
 * the way into that agent's drawer, so the board answers "what are the agents doing" without anyone leaving it.
 *
 * It reads the same assignments the Agents panel reads (./live.ts), kept live from the one event stream, so a board of
 * forty cards is still one reading and one listener. One line, a declared truncation (components/layout.tsx): the
 * whole of it is in its tooltip, opens in place under keyboard focus, and is in the drawer one press in. A status
 * report held to the length the form allows, for once without an appendix.
 */

import { AgentMark } from '../components/agent-mark.tsx';
import { Truncate } from '../components/layout.tsx';
import { useData } from '../data.ts';
import { shortKey, sourceLabel } from '../format.ts';
import { usePlain } from '../plain-words.ts';
import type { WorkItem } from '../toil.ts';
import { cardAssignment, doingNow, stepLabel } from './card.ts';
import { useAssignments } from './live.ts';
import { useSeen } from './seen.ts';
import { assignmentHref } from './views.tsx';
import './assign.css';

/** The agent's row on one item's board card; nothing where no agent has anything to tell. */
export function CardAgentRow({ item }: { item: WorkItem }) {
  const { toilProject, byId, assignments: api } = useData();
  const plain = usePlain();
  const { list } = useAssignments(toilProject.name);
  const seen = useSeen();
  if (!api || !list) return null;
  const a = cardAssignment(list.assignments, item.id, seen);
  if (!a) return null;
  const nameOf = (id: string) => {
    const it = byId.get(id);
    return it ? `${sourceLabel(it.source.area)} ${shortKey(it)}` : id;
  };
  const step = a.rules?.length ? 'Fix' : stepLabel(a, plain.on);
  const now = doingNow(a, nameOf);
  return (
    // An anchor drawn as a button, as every step within the app is: the drawer it opens has its own address.
    <a className="btn btn--quiet card-agent" href={assignmentHref(toilProject.name, a.id)} draggable={false} data-card-agent={a.state} data-agent-open={a.id}>
      <AgentMark size={14} />
      <span className="card-agent__step">{step}</span>
      <Truncate className={`card-agent__now${a.state === 'failed' ? ' card-agent__now--failed' : ''}`} title={now}>
        {a.state === 'failed' && <span className="sr-only">Failed: </span>}
        {now}
      </Truncate>
      <span className="sr-only">. Open the agent's work on {shortKey(item)}</span>
    </a>
  );
}
