// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STEPS } from '../src/assign/model.ts';
import { parseJob } from '../src/model/jobs.ts';

/**
 * Each of Toil UI's steps has a page in the toil skill that a coding agent follows to do the same step by hand
 * (`skills/toil/workflows/<step>.md`), with its `job` the step's id, so a step renamed or added in one place and not
 * the other fails here. Find items to refine, the Backlog's whole-backlog check, has its page too.
 */

const pages = join(import.meta.dirname, '..', '..', 'skills', 'toil', 'workflows');
const page = (name: string) => {
  const file = join(pages, `${name}.md`);
  return existsSync(file) ? parseJob(readFileSync(file, 'utf8')) : `there is no ${name}.md`;
};

describe("Toil UI's steps are the toil skill's step pages", () => {
  it.each(STEPS.map((s) => [s]))('%s has a workflow page whose job is its id', (step) => {
    const job = page(step);
    expect(typeof job === 'string' ? job : job.id).toBe(step);
  });

  it('Find items to refine has its page, refine-backlog', () => {
    const job = page('refine-backlog');
    expect(typeof job === 'string' ? job : job.id).toBe('refine-backlog');
  });
});
