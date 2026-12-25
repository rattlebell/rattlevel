// What the program sends, by the names of its structs. The checks of the program read each of these props by its path.

import type { Kind } from './parts/kinds';

export type Role = 'keeper' | 'member';

export type Person = { id: number; name: string };

export type Shed = {
  id: number;
  name: string;
  // That of the person who asks.
  role: Role;
};

export type Membership = {
  id: number;
  // The id of the person, where `id` is that of the membership.
  person: number;
  name: string;
  role: Role;
};

export type Invitation = {
  id: number;
  email: string;
  // A date such as `2026-12-25`, and so is every other day here.
  sent_on: string;
};

export type ToolCard = {
  id: number;
  name: string;
  kind: Kind;
  photo_url: string | null;
  // The day until which somebody has the tool, or null for a free one.
  due_on: string | null;
};

export type Loan = {
  id: number;
  borrower: string;
  due_on: string;
  is_late: boolean;
  // Whether the person who asks may bring the tool back.
  may_return: boolean;
};

export type Tool = {
  id: number;
  name: string;
  description: string;
  kind: Kind;
  photo_url: string | null;
  loan: Loan | null;
};

export type Page<T> = {
  data: T[];
  current_page: number;
  last_page: number;
  total: number;
  // Both links keep the filter.
  prev_page_url: string | null;
  next_page_url: string | null;
};

export type ToolFilter = { search: string | null; kind: Kind | null; free: boolean };

export type Pages = {
  'Sheds/Index': { sheds: Shed[] };
  // `invitations` is empty for a member, who may not see them.
  'Sheds/Show': { shed: Shed; members: Membership[]; invitations: Invitation[] };
  // `shed` is the name alone, since the guest shares nothing yet.
  Invitation: { shed: string; email: string };
  'Tools/Index': { shed: Shed; tools: Page<ToolCard>; filter: ToolFilter };
  // `today` is the first day a loan may end.
  'Tools/Show': { shed: Shed; tool: Tool; today: string };
  Error: { status: number; message: string };
};

declare module '@inertiajs/core' {
  interface InertiaConfig {
    sharedPageProps: { person: Person | null; broadcast_key: string };
    flashDataType: { status?: string };
  }
}
