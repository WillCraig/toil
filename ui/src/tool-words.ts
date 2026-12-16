/**
 * What an agent's tool use reads as, in plain words (#709): a status line says
 * "reading a ticket", never the tool's name. The name a person is approving
 * belongs on an approval card; everywhere else it is plumbing shown to the
 * customer, like a form reference printed on the receipt.
 *
 * Two shapes from one table: `doing` follows "Claude is …" on an assignment's
 * live line, and `after` follows the colon on Ask's status line ("Reading
 * saved data: the ticket's history"). Pure, so both screens agree.
 */

export interface ToolWords {
  /** After "is": "reading a ticket". */
  doing: string;
  /** After the colon: "a ticket". */
  after: string;
}

const words = (tool: string): string[] => tool.toLowerCase().replace(/_/g, ' ').split(/\s+/).filter(Boolean);
const has = (tokens: string[], ...words: string[]) => words.some((w) => tokens.includes(w));

/**
 * The plain phrase for a tool or a live toil command, by its name's words: an
 * underscore tool (`jira_issue_get`) and a command (`jira issue get`) read the
 * same. Anything unrecognised is reading your data, which is all an agent's
 * tools here can do.
 */
export function toolWords(tool: string): ToolWords {
  const t = words(tool);
  const text = t.join(' ');
  if (has(t, 'diagram') && has(t, 'check')) return { doing: 'checking the diagram', after: 'checking the diagram' };
  if (has(t, 'diagram', 'c4') && has(t, 'render', 'draw', 'mermaid', 'd2')) return { doing: 'drawing the diagram', after: 'drawing the diagram' };
  if (has(t, 'history', 'feed')) return { doing: "reading the ticket's history", after: "the ticket's history" };
  if (has(t, 'similar', 'duplicates')) return { doing: 'looking for similar items', after: 'looking for similar items' };
  if (has(t, 'pivot', 'insights')) return { doing: 'counting the work', after: 'counting the work' };
  if (has(t, 'worklog')) return { doing: 'reading the worklog', after: 'the worklog' };
  if (text === 'proposal fields') return { doing: 'checking which fields it can change', after: 'checking which fields it can change' };
  if (has(t, 'fields')) return { doing: 'checking the available fields', after: 'checking the available fields' };
  if (has(t, 'docs', 'documentation')) return { doing: 'reading the help pages', after: 'the help pages' };
  if (has(t, 'scopes') && has(t, 'connection')) return { doing: 'checking what a connection needs', after: 'checking what a connection needs' };
  if (has(t, 'pr') || text.includes('pull request')) return { doing: 'reading code reviews', after: 'code reviews' };
  if (has(t, 'people', 'person')) return { doing: 'reading who works on what', after: 'who works on what' };
  if (has(t, 'readiness')) return { doing: 'checking what is ready to start', after: 'checking what is ready to start' };
  const ticket = has(t, 'issue', 'item', 'items', 'ticket', 'work', 'owi', 'story', 'bug', 'task');
  if (has(t, 'query', 'search', 'list', 'find')) {
    if (ticket) return { doing: 'searching the items', after: 'searching the items' };
    if (has(t, 'repo', 'repository', 'repositories')) return { doing: 'reading the repositories', after: 'the repositories' };
    return { doing: 'reading your data', after: 'your data' };
  }
  if (has(t, 'get', 'read', 'show', 'view')) {
    if (ticket) return { doing: 'reading the ticket', after: 'the ticket' };
    if (has(t, 'repo', 'repository')) return { doing: 'reading a repository', after: 'a repository' };
    return { doing: 'reading your data', after: 'your data' };
  }
  return { doing: 'reading your data', after: 'your data' };
}
