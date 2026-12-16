/**
 * The ticket rules a new Toil project starts with (principle 13): the recommended three, User story, Acceptance
 * criteria as a checklist and Bug repro, each ticked for the person to confirm or untick before anything is made. toil
 * applies none on its own (src/core/standards/builtin.ts); this is the person's choice, made on the same press that
 * creates the Toil project. A team that writes Given/When/Then swaps the checklist for it later, under Ticket rules.
 * Three boxes, pre-ticked, which is the most paperwork any new team should be handed on its first day.
 */

import { Help } from '../components/help.tsx';
import { RECOMMENDED_STANDARDS, standardTitle } from '../rules.ts';

/** The boxes, one a recommended set; `attr` marks the fieldset for a test or a screenshot. */
export function RulesPick({ value, onChange, attr }: { value: readonly string[]; onChange: (use: string[]) => void; attr: string }) {
  return (
    <fieldset className="setup__tools rules-pick" {...{ [attr]: '' }}>
      <legend>
        Ticket rules its items are held to <Help topic="ticket-rules" note="The recommended ones. Change them any time under Settings, Ticket rules." />
      </legend>
      <ul className="plain">
        {RECOMMENDED_STANDARDS.map((n) => (
          <li key={n} className="setup__tool">
            <label>
              <input type="checkbox" checked={value.includes(n)} onChange={(e) => onChange(e.target.checked ? RECOMMENDED_STANDARDS.filter((x) => x === n || value.includes(x)) : value.filter((x) => x !== n))} data-rules-pick={n} />
              <span>
                <strong>{standardTitle(n)}</strong>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </fieldset>
  );
}
