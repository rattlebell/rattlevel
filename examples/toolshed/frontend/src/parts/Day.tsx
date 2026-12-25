import type { ReactNode } from 'react';

// A date without a time is midnight in UTC, so another zone would show the day before.
const dayFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

export const Day = ({ date }: { date: string }): ReactNode => {
  return <time dateTime={date}>{dayFormat.format(new Date(date))}</time>;
};
