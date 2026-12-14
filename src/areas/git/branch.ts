import { z } from 'zod';
import { gitArea } from './area.js';
import { execOutput, requireRepo, runGit } from './runner.js';

/** `git branch`: the current branch and every local and remote one, as `git branch -a` lists them. */

export interface BranchResult {
  current: string;
  local: string[];
  remote: string[];
}

/**
 * Every line starts with two columns: `*` or space for the current branch,
 * then space or `+` for a branch also checked out in another worktree. The
 * name follows. A detached HEAD is printed as its own label, `(HEAD detached
 * at …)`: `current` is then `HEAD`, as `git rev-parse --abbrev-ref HEAD`
 * and the pure-JS reader in git-repo.ts both report it, and the label is no
 * branch, so it joins no list. A remote's symbolic HEAD (`origin/HEAD ->
 * origin/main`) is an alias for a branch listed beside it, so it is dropped
 * rather than listed as a branch of its own (#74 item 7, confirmed against a
 * real clone with a linked worktree, a detached HEAD and a remote HEAD).
 */
export function parseBranches(output: string): BranchResult {
  const local: string[] = [];
  const remote: string[] = [];
  let current = '';
  for (const line of output.split('\n')) {
    if (!line.trim()) continue;
    const isCurrent = line.startsWith('*');
    const name = line.replace(/^[*+] |^ {2}/, '').trim();
    if (name.startsWith('(')) {
      if (isCurrent) current = 'HEAD';
      continue;
    }
    if (name.startsWith('remotes/')) {
      const remoteName = name.replace('remotes/', '');
      if (!remoteName.includes(' -> ')) remote.push(remoteName);
    } else {
      if (isCurrent) current = name;
      local.push(name);
    }
  }
  return { current, local, remote };
}

export const branchCommand = gitArea.command({
  path: ['git', 'branch'],
  kind: 'area-local',
  description: 'Show current branch and all local/remote branches',
  toolDescription:
    'The branches of the git repository in the workspace, from git branch -a: { current, local, remote }, remote names without the remotes/ prefix (origin/main). A branch checked out in another worktree is listed by its name, a detached HEAD reports current as HEAD and joins no list, and a remote\'s HEAD alias is left out. Runs the git on PATH.',
  input: z.object({}),
  writes: false,
  examples: [{}],
  run: async (_input, ctx) => {
    await requireRepo(ctx);
    return parseBranches(execOutput('git branch -a', await runGit(ctx, { subcommand: 'branch', options: ['-a'] })));
  },
});

export const branchCommands = [branchCommand];
