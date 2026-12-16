/**
 * The bell (#417): in the header only while something is unread, with how
 * many, and a popover listing the last 50 things worth telling someone
 * (src/history.ts), newest first, each linking to what it's about. "Mark all
 * read" clears the count. Opening it changes nothing by itself. With nothing
 * unread the header stays quiet (principle 11) and the same list opens from
 * Help, Notifications, anchored under the header's row. Words in every theme
 * are the notices' own plain words (#306). A bell for the bell, mounted where
 * the minutes can find it.
 */

import { useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Button, Dialog, Heading, Popover } from 'react-aria-components';
import { history as store, isUnread, unread, type HistoryStore } from '../history.ts';
import { dateTime } from '../format.ts';
import './news.css';
import { NavButton } from './nav-button.tsx';

/** Settings, General, where which notices are kept is chosen. */
export const NOTIFY_SETTINGS_HREF = '#/settings/general';

/**
 * `open` and `onOpenChange` let the header open the list from Help as well as from the bell; without them
 * the bell keeps its own state. `anchor` is what the list hangs from when there is no bell to hang it from.
 */
export function Bell({ history = store, open: given, onOpenChange, anchor }: { history?: HistoryStore; open?: boolean; onOpenChange?: (open: boolean) => void; anchor?: RefObject<HTMLElement | null> }) {
  const h = useSyncExternalStore(history.subscribe, history.get, history.get);
  const [own, setOwn] = useState(false);
  const open = given ?? own;
  // Opened from the bell, the bell stays while its list is open, even once Mark all read empties the count, so the list keeps its place and focus its way home.
  const [fromBell, setFromBell] = useState(false);
  const setOpen = (next: boolean) => {
    if (!next) setFromBell(false);
    setOwn(next);
    onOpenChange?.(next);
  };
  const button = useRef<HTMLButtonElement>(null);
  const count = unread(h);
  const showBell = count > 0 || (open && fromBell);
  const trigger = showBell ? button : anchor;
  return (
    <>
      {showBell && (
        <Button
          ref={button}
          className="btn bell"
          data-bell=""
          aria-label={count ? `Notifications, ${count} unread` : 'Notifications'}
          aria-haspopup="dialog"
          aria-expanded={open}
          onPress={() => {
            setFromBell(!open);
            setOpen(!open);
          }}
        >
          <svg className="bell__icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
            <path d="M12 3a6 6 0 0 0-6 6v3.6L4.3 15.4A1 1 0 0 0 5.2 17h13.6a1 1 0 0 0 .9-1.6L18 12.6V9a6 6 0 0 0-6-6Z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            <path d="M9.5 19.5a2.6 2.6 0 0 0 5 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
          {count > 0 && (
            <span className="bell__count" aria-hidden="true">
              {count}
            </span>
          )}
        </Button>
      )}
      {trigger && (
        <Popover className="popover bell-popover" triggerRef={trigger} isOpen={open} onOpenChange={setOpen} placement="bottom end" offset={6}>
          <Dialog className="bell-dialog" aria-labelledby="bell-title" data-bell-list="">
            <div className="bell-dialog__head">
              <Heading slot="title" id="bell-title" level={2}>
                Notifications
              </Heading>
              <Button className="btn btn--small" onPress={() => history.markAllRead()} isDisabled={count === 0} data-bell-read="">
                Mark all read
              </Button>
            </div>
            {h.entries.length ? (
              <ol className="bell-list" aria-label="The last 50, newest first">
                {h.entries.map((e) => {
                  const isNew = isUnread(h, e);
                  return (
                    <li key={e.seq} className={isNew ? 'bell-entry bell-entry--unread' : 'bell-entry'} data-kind={e.kind}>
                      <a href={e.href} onClick={() => setOpen(false)}>
                        {isNew && <span className="sr-only">Unread: </span>}
                        <strong>{e.title}</strong>
                        <span className="bell-entry__line">{e.line}</span>
                      </a>
                      <span className="note">{dateTime(e.at)}</span>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <p className="bell-empty">
                Nothing yet.{' '}
                <NavButton href={NOTIFY_SETTINGS_HREF} size="sm" onClick={() => setOpen(false)} data-empty-action="">
                  Choose what notifies
                </NavButton>
              </p>
            )}
          </Dialog>
        </Popover>
      )}
    </>
  );
}
