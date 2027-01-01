/**
 * Who the people are: a name, and a banner of their own (drawn by hex/banners.ts).
 * Neither has anything to do with the rules; over the internet both go to the
 * others in the same room and nowhere else.
 */
import { create } from 'zustand';
import { useSettings } from '../settings';

export interface Person {
  name: string;
  /** Six small numbers; empty: the arms of the kingdom. */
  flag: string;
}

export const LONGEST_NAME = 14;
/** What may stand in a name: letters, digits and a few marks. The server asks the same of it. */
export const cleanName = (text: string) => [...text.normalize('NFC').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').replace(/^ /, '')].slice(0, LONGEST_NAME).join('');

/** The person at this device, if they have said who they are. */
export function ownPerson(): Person | null {
  const { name, flag } = useSettings.getState();
  return name || flag ? { name, flag } : null;
}

/** The people in the same room over the internet, by their seats. */
export const usePeople = create<Record<string, Person | undefined>>(() => ({}));
