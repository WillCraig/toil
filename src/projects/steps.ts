import { z } from 'zod';
import { inputFields, inputFileOption, openInput, textOption } from '../areas/util/kit/input.js';
import { defineConfigCommand, type AnyCommand } from '../core/command.js';
import { ToilError } from '../core/errors.js';
import { defaultPlanStorage, MAX_PLAN, planCommentHead, planFileName, planPath, PLAN_STORAGES } from '../core/plans.js';
import { findSecrets } from '../core/secret-shapes.js';
import { DEFAULT_REFINE_LABEL, labelProblem, MAX_PROJECT_INSTRUCTIONS, MAX_REFINE_GUIDE, stepText, stepTextProblem, type StepsSettings } from '../core/steps.js';
import { taskBranch } from '../core/task-branch.js';
import { stepsContent } from '../core/toil-project.js';
import { access, saved } from './build.js';

/**
 * `toil projects steps set | plan`: a toil project's step settings, the
 * `steps` key (src/core/steps.ts), and where one item's plan goes.
 *
 * `set` writes the key: where plans are kept, the project instructions, the
 * Refine guide, whether Refine goes on to plan, and the label that hands an
 * item back. The instructions and the guide reach an AI agent as its
 * instructions, so saving them is a person's call, made exactly as the ticket
 * rules are (`projects standards set`): `cli-only`, never an MCP tool, and
 * over the API only for a `person`, which is how Toil UI's settings run it
 * (the maintainer's call, 2026-12-15). It holds no connection, host or
 * `writes`, so it changes what an agent is told and never what it may do.
 *
 * `plan` is a read, served everywhere: the task branch, the file in the
 * repository, the attachment's name and the comment's first line Toil UI uses
 * for one item, so a coding agent puts a plan where Toil UI will find it. It
 * reads only the toil project, and asks no tracker which names are taken.
 * The plan is filed in the place the form says, and the form says so.
 */
export function stepsProjectCommands(): AnyCommand[] {
  const set = defineConfigCommand({
    path: ['projects', 'steps', 'set'],
    description: "Set a toil project's step settings: where plans go, project instructions, how items are refined",
    toolDescription:
      `Sets a toil project's steps key: planStorage (repo, item or private; default goes back to the toil project's default), the project instructions (how to build, test, lint and try the code out, at most ${MAX_PROJECT_INSTRUCTIONS} characters) and the Refine guide (how items are refined, at most ${MAX_REFINE_GUIDE}), refineWithPlan (whether Refine goes on to plan) and refineLabel (the label that hands an item back to a person, default ${DEFAULT_REFINE_LABEL}). A text is chosen with instructions or refineGuide, then given as inputFile or text, or removed with clear. The instructions and the guide reach an AI agent as its instructions; the key holds no connection, host or writes. A person's command: CLI only, or Toil UI's settings. A local write: no allowWrite.`,
    input: z.object({
      toilProject: z.string().min(1).describe('The toil project to change: a name, or the path to a toil project file'),
      instructions: z.boolean().optional().describe('The text given (or cleared) is the project instructions'),
      refineGuide: z.boolean().optional().describe('The text given (or cleared) is the Refine guide'),
      ...inputFields,
      clear: z.boolean().optional().describe('Remove the chosen text'),
      planStorage: z.enum([...PLAN_STORAGES, 'default']).optional().describe("Where plans are kept: repo, item or private; default removes the choice, so the toil project's default applies (repo with one repository, else item)"),
      refineWithPlan: z.boolean().optional().describe('Whether Refine goes on to plan in the same run'),
      refineLabel: z.string().min(1).optional().describe(`The label that hands an item that needs a person back to its owner (default ${DEFAULT_REFINE_LABEL})`),
    }),
    writes: false,
    writesLocal: true,
    // The instructions and the guide reach an agent as its instructions, so only a person saves them (principle 2): off MCP, as standards set is.
    kind: 'cli-only',
    args: [{ name: 'toil-project', field: 'toilProject', description: 'The toil project: a name, or the path to a toil project file' }],
    options: [
      { flags: '--instructions', field: 'instructions', description: 'The text given (or cleared) is the project instructions' },
      { flags: '--refine-guide', field: 'refineGuide', description: 'The text given (or cleared) is the Refine guide' },
      inputFileOption,
      textOption,
      { flags: '--clear', field: 'clear', description: 'Remove the chosen text' },
      { flags: '--plan-storage <where>', field: 'planStorage', description: "Where plans are kept: repo, item or private; default goes back to the toil project's default" },
      { flags: '--refine-with-plan <true|false>', field: 'refineWithPlan', description: 'Whether Refine goes on to plan in the same run' },
      { flags: '--refine-label <label>', field: 'refineLabel', description: `The label that hands an item back to a person (default ${DEFAULT_REFINE_LABEL})` },
    ],
    examples: [
      { toilProject: 'payments', instructions: true, text: 'Install with npm ci. Build with npm run build. Test with npm test; one test with npx vitest run <file>.' },
      { toilProject: 'payments', refineGuide: true, inputFile: 'refine-guide.md', planStorage: 'item', refineWithPlan: false, refineLabel: 'needs-detail' },
      { toilProject: 'payments', instructions: true, clear: true, planStorage: 'default' },
    ],
    run: async (input, ctx) => {
      const textGiven = input.text !== undefined || input.inputFile !== undefined;
      if (input.instructions && input.refineGuide) throw new ToilError('INVALID_INPUT', 'Choose one text at a time: --instructions or --refine-guide.', { fix: 'Run the command once for each text.' });
      const kind = input.instructions ? 'instructions' : input.refineGuide ? 'guide' : null;
      if (kind === null && (textGiven || input.clear)) {
        throw new ToilError('INVALID_INPUT', `Say which text ${input.clear ? '--clear removes' : 'this is'}: --instructions or --refine-guide.`, { fix: 'toil projects steps set <toil-project> --instructions --input-file instructions.md' });
      }
      if (input.clear && textGiven) throw new ToilError('INVALID_INPUT', 'Pass a text or --clear, not both.', { fix: 'Drop --clear to save the text, or the text to remove it.' });
      const settingGiven = input.planStorage !== undefined || input.refineWithPlan !== undefined || input.refineLabel !== undefined;
      if (kind === null && !settingGiven) {
        throw new ToilError('INVALID_INPUT', 'Nothing to set.', { fix: 'Name a setting: --plan-storage, --refine-with-plan, --refine-label, or a text with --instructions or --refine-guide.' });
      }
      if (input.refineLabel !== undefined) {
        const why = labelProblem(input.refineLabel);
        if (why) throw new ToilError('INVALID_INPUT', `--refine-label ${input.refineLabel}: ${why}`, { fix: `For example --refine-label ${DEFAULT_REFINE_LABEL}.` });
      }

      // The text is read before anything changes, so a refused one leaves the file as it was.
      let text: string | undefined;
      if (kind !== null && !input.clear) {
        const max = kind === 'instructions' ? MAX_PROJECT_INSTRUCTIONS : MAX_REFINE_GUIDE;
        const source = await openInput(ctx, input, { maxBytes: max * 4, signal: ctx.signal });
        text = stepText(await source.text());
        const why = stepTextProblem(kind, text, (t) => findSecrets(t).length > 0);
        if (why) throw new ToilError('INVALID_INPUT', why, { fix: kind === 'instructions' ? 'Keep to how the project is installed, built, tested, linted and tried out, with no credential.' : 'Keep to how items are refined, with no credential.' });
      }

      const { catalog } = access(ctx);
      const file = catalog.find(input.toilProject);
      const toilProject = structuredClone(file.toilProject);
      const before = JSON.stringify(toilProject.steps ? stepsContent(toilProject.steps) : null);
      const steps: StepsSettings = { ...toilProject.steps, refine: { ...toilProject.steps?.refine } };

      if (input.planStorage === 'default') delete steps.planStorage;
      else if (input.planStorage !== undefined) steps.planStorage = input.planStorage;
      if (input.refineWithPlan !== undefined) steps.refine!.withPlan = input.refineWithPlan;
      if (input.refineLabel !== undefined) steps.refine!.label = input.refineLabel;
      if (kind === 'instructions') {
        if (text === undefined) {
          delete steps.instructions;
          delete steps.instructionsAt;
        } else if (text !== steps.instructions) {
          steps.instructions = text;
          steps.instructionsAt = new Date().toISOString();
        }
      }
      if (kind === 'guide') {
        if (text === undefined) delete steps.refine!.guide;
        else steps.refine!.guide = text;
      }

      const content = stepsContent(steps);
      if (Object.keys(content).length === 0) delete toilProject.steps;
      else toilProject.steps = steps;
      const after = toilProject.steps ? stepsContent(toilProject.steps) : null;
      return saved(ctx, catalog, file, toilProject, JSON.stringify(after) !== before, { steps: after });
    },
  });

  const plan = defineConfigCommand({
    path: ['projects', 'steps', 'plan'],
    description: "Where one work item's plan goes and is found, for a toil project's plan storage (local only)",
    toolDescription:
      `Says where one work item's plan goes, by the toil project's steps.planStorage (repo, item or private; with none saved, repo when the toil project has exactly one repository, else item), using the names Toil UI uses so it finds the plan: branch, the item's task branch (toil/<key>, with a short hash added when the key had to change to suit git); path, the plan's file in the repository on that branch; attachment, today's attachment name on a Jira or Azure DevOps item (plan-<YYYY-MM-DD>.md, then -2, -3 for later versions the same day: list the item's attachments and take the first free one); commentHead, the first line of a plan kept as a comment on a GitHub issue; maxChars, the longest plan Toil UI keeps (${MAX_PLAN}). Returns { toilProject, item, storage, storageSource (toil-project or default), date, branch, path, attachment, commentHead, maxChars }. Reads only the toil project; asks no tracker.`,
    input: z.object({
      toilProject: z.string().min(1).describe('The toil project: a name, or the path to a toil project file'),
      item: z.string().min(1).max(200).describe('The work item, by its key as the tracker shows it: PAY-107 on Jira, 1234 on Azure DevOps, owner/repo#12 on GitHub'),
    }),
    writes: false,
    writesLocal: false,
    args: [{ name: 'toil-project', field: 'toilProject', description: 'The toil project: a name, or the path to a toil project file' }],
    options: [{ flags: '--item <key>', field: 'item', description: 'The work item, by its key as the tracker shows it (PAY-107, 1234, owner/repo#12)' }],
    examples: [{ toilProject: 'payments', item: 'PAY-107' }, { toilProject: 'payments', item: 'imagile/payments-web#12' }],
    run: async (input, ctx) => {
      const key = input.item.trim();
      if (key === '' || [...key].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f)) throw new ToilError('INVALID_INPUT', 'The item key must be one line of text.', { fix: 'Pass the key as the tracker shows it: PAY-107, 1234 or owner/repo#12.' });
      const { catalog } = access(ctx);
      const { toilProject } = catalog.find(input.toilProject);
      const chosen = toilProject.steps?.planStorage;
      const date = new Date().toISOString().slice(0, 10);
      return {
        toilProject: toilProject.name,
        item: key,
        storage: chosen ?? defaultPlanStorage(toilProject.repos.length),
        storageSource: chosen ? 'toil-project' : 'default',
        date,
        branch: taskBranch(key),
        path: planPath(key),
        attachment: planFileName(date),
        commentHead: planCommentHead(key, date),
        maxChars: MAX_PLAN,
      };
    },
  });

  return [set, plan];
}
