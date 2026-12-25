export const kindLabels = { hand: 'Hand tool', power: 'Power tool', garden: 'Garden tool' };

export type Kind = keyof typeof kindLabels;

const isKind = (text: string): text is Kind => {
  return Object.hasOwn(kindLabels, text);
};

export const kinds: Kind[] = Object.keys(kindLabels).filter(isKind);

export const findKind = (text: string): Kind | null => {
  return isKind(text) ? text : null;
};
