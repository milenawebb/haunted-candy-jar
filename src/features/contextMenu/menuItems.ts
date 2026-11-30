/**
 * Pure: which actions the context menu shows for a candy. No DOM, no clock.
 *
 * Task: Complete, Focus, Edit, Delete.
 * Person in the jar: Reached out, Edit, History, Delete. Focus is for tasks only.
 * Person on the desk (due): Reached out, then Call and Text (only with a
 * phone), Email (only with an email), Draft (a message draft), Not today, then Edit, History,
 * Delete (Req 5.8, 5.9).
 */
import type { Candy } from '../candy/candyTypes';
import { hasDialablePhone, hasEmail } from '../desk/contactLinks';
import type { PersonCandy } from '../people/personTypes';
import type { Task } from '../tasks/taskTypes';

export type MenuItemId =
  | 'complete'
  | 'reachedOut'
  | 'call'
  | 'text'
  | 'email'
  | 'draft'
  | 'notToday'
  | 'focus'
  | 'edit'
  | 'history'
  | 'delete';

/** Visible label of each action (short and friendly, see the style rules). */
export const MENU_LABELS: Readonly<Record<MenuItemId, string>> = {
  complete: 'Complete',
  reachedOut: 'Reached out',
  call: 'Call',
  text: 'Text',
  email: 'Email',
  draft: 'Draft',
  notToday: 'Not today',
  focus: 'Focus',
  edit: 'Edit',
  history: 'History',
  delete: 'Delete',
};

/** `onDesk` means the Person is on the desk because it is due (not a celebration or overflow). */
export function menuItemsFor(candy: Candy | Task | PersonCandy, onDesk: boolean): MenuItemId[] {
  if (!('kind' in candy) || candy.kind === 'task') return ['complete', 'focus', 'edit', 'delete'];
  const desk: MenuItemId[] = [];
  if (onDesk) {
    if (hasDialablePhone(candy.phone)) desk.push('call', 'text');
    if (hasEmail(candy.email)) desk.push('email');
    desk.push('draft', 'notToday');
  }
  return ['reachedOut', ...desk, 'edit', 'history', 'delete'];
}
