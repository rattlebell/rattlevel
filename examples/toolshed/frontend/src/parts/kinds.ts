import type { Kind } from '../types';

export const kindLabels: Record<Kind, string> = { hand: 'Hand tool', power: 'Power tool', garden: 'Garden tool' };

const kinds: Kind[] = ['hand', 'power', 'garden'];

export const kindOptions = kinds.map((kind) => ({ kind, label: kindLabels[kind] }));

export const findKind = (text: string): Kind | null => {
  return kinds.find((kind) => kind === text) ?? null;
};
