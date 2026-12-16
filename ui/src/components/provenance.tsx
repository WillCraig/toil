/**
 * Where a fact came from, shrunk to a badge (principle 4, #709): a word or two to the eye ("By code", "Source"), and
 * the whole sentence (which tool, which connection, which command, when, who judged it) one step in. Hovering or
 * focusing it shows the sentence in a tooltip; pressing it (a click, a tap, Enter or Space) opens the same sentence in
 * a popover, since a touch screen never raises a tooltip. The sentence is also the button's accessible name, so a screen
 * reader hears it without opening anything. Never for an error or a failure: those stay on screen in full. The chain
 * of custody, filed in the badge's back pocket rather than stapled to the front of every page.
 */

import { Button, Dialog, DialogTrigger, Popover, Tooltip, TooltipTrigger } from 'react-aria-components';
import './provenance.css';

export function ProvenanceBadge({ label, detail, ...data }: { label: string; detail: string } & Record<`data-${string}`, string>) {
  return (
    <DialogTrigger>
      <TooltipTrigger delay={300} closeDelay={150}>
        {/* Muted words with a dotted underline (provenance.css), never a chip: a chip is for status only. */}
        <Button className="provenance-badge" aria-label={`${label}: ${detail}`} {...data}>
          {label}
        </Button>
        <Tooltip className="cite-tooltip" offset={6}>
          {detail}
        </Tooltip>
      </TooltipTrigger>
      <Popover className="popover cite-tooltip provenance-popover" placement="bottom" offset={6}>
        <Dialog className="provenance-popover__dialog" aria-label={label}>
          <p>{detail}</p>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}
