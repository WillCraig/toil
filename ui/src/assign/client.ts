/**
 * The page's side of the assignment routes (ui/server/assign/routes.ts),
 * over the same server every other call uses. The page sends ids, never a
 * command: applying a proposal names the assignment and the proposal, and
 * the server runs what it stored. Each method throws with the server's
 * message and fix. Correspondence by reference number only.
 */

import { AnswerError, type ServerInfo } from '../server-client.ts';
import type { AnswerUsage } from '../model-usage.ts';
import type { AssignAdapter, Assignment, AssignmentEvent, AssignmentList, AssignmentRecord, AssignmentsApi, AssignSettings, Finding, TaskSettings } from './model.ts';

async function failure(res: Response, what: string): Promise<Error> {
  try {
    const body = (await res.json()) as { error?: { message?: string; fix?: string; usage?: AnswerUsage } };
    if (body.error?.message) return new AnswerError(`${body.error.message}${body.error.fix ? ` ${body.error.fix}` : ''}`, body.error.usage);
  } catch {
    // Not JSON: fall through to the status.
  }
  return new Error(`${what} failed: the server answered ${res.status}.`);
}

/** Why a server can't assign: a server that keeps no assignments. */
export const NO_ASSIGNMENTS = 'This Toil UI sends nothing to an agent: start toil-ui with its cache to send items to one.';

export function httpAssignments(info: ServerInfo, base = './'): AssignmentsApi {
  const call = async <T,>(path: string, what: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${base}api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' } }),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!res.ok) throw await failure(res, what);
    return (await res.json()) as T;
  };
  return {
    disabled: info.assignments ? null : NO_ASSIGNMENTS,
    list: (toilProject) => call<AssignmentList>(`assignments?toilProject=${encodeURIComponent(toilProject)}`, 'Reading the agent runs'),
    get: (id) => call<AssignmentRecord>(`assignments/one?id=${encodeURIComponent(id)}`, 'Reading the agent run'),
    assign: (request) => call<Assignment>('assignments', 'Sending the item to an agent', request),
    start: (id, adapter, consent, repo) => call<Assignment>('assignments/start', 'Starting the run', { id, ...(adapter ? { adapter } : {}), ...(consent ? { consent: true } : {}), ...(repo ? { repo } : {}) }),
    findings: (request, except) => call<Finding[]>('assignments/findings', 'Checking before the start', { ...request, ...(except ? { except } : {}) }),
    answer: (id, text) => call<Assignment>('assignments/answer', 'Sending your answer', { id, text }),
    interview: (id, answers) => call<Assignment>('assignments/interview', 'Sending your answers', { id, answers }),
    checkRules: (id) => call<Assignment>('assignments/check-rules', 'Checking the rewrite against the ticket rules', { id }),
    keepPlan: (id) => call<Assignment>('assignments/keep-plan', 'Keeping the plan', { id }),
    commit: (id) => call<Assignment>('assignments/commit', 'Committing the change', { id }),
    push: (id) => call<Assignment>('assignments/push', 'Pushing the branch', { id }),
    cancel: (id) => call<Assignment>('assignments/cancel', 'Stopping the run', { id }),
    apply: (id, proposal) => call<Assignment>('assignments/apply', 'Applying the proposal', { id, proposal }),
    dismiss: (id, proposal) => call<Assignment>('assignments/dismiss', 'Dismissing the proposal', { id, proposal }),
    finish: (id) => call<Assignment>('assignments/finish', 'Marking it reviewed', { id }),
    renew: (id) => call<Assignment>('assignments/renew', 'Renewing the run', { id }),
    async events(since, onEvent, signal) {
      const res = await fetch(`${base}api/assignments/events?since=${since}`, { credentials: 'same-origin', signal });
      if (!res.ok || !res.body) throw await failure(res, 'Reading what the agents are doing');
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (value) buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (line) onEvent(JSON.parse(line) as AssignmentEvent);
        }
        if (done) {
          // A last line with no newline after it is still an event.
          const rest = (buffer + decoder.decode()).trim();
          if (rest) onEvent(JSON.parse(rest) as AssignmentEvent);
          return;
        }
      }
    },
    ...(info.sample
      ? {}
      : {
          saveSettings: (settings: AssignSettings) => call<AssignSettings>('assignments/settings', 'Saving the limits', { concurrent: settings.concurrent, timeLimitMinutes: settings.timeLimitMinutes }),
          saveTask: (toilProject: string, settings: Partial<TaskSettings>) => call<TaskSettings>('assignments/task', 'Saving the Toil project\'s agent settings', { toilProject, ...settings }),
          moveTask: (toilProject: string) => call<TaskSettings>('assignments/task/move', 'Moving the settings to toil', { toilProject }),
          draftInstructions: (toilProject: string, adapter: AssignAdapter) => call<{ text: string; from: string[] }>('assignments/instructions/draft', 'Drafting the project instructions', { toilProject, adapter }),
        }),
  };
}
