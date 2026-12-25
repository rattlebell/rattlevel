// What the program sends, by the names of its structs. The checks of the program read each of these props by its path.

export type Role = 'keeper' | 'member';
export type Kind = 'hand' | 'power' | 'garden';

/** A person as every other one in the shed sees them. */
export type Person = { id: number; name: string };

/** The shed of the page, with what the person who asks is in it. */
export type Shed = { id: number; name: string; role: Role };

/** Somebody who shares the shed. `id` is that of the membership, and `person` that of the person. */
export type Membership = { id: number; person: number; name: string; role: Role };

/** An invitation that nobody has taken yet. `sent_on` is a date such as `2026-12-25`. */
export type Invitation = { id: number; email: string; sent_on: string };

/** A tool in the list, with the day until which somebody has it, or null for a free one. */
export type ToolCard = { id: number; name: string; kind: Kind; photo_url: string | null; due_on: string | null };

/** Who has the tool. `may_return` says whether the person who asks may bring it back. */
export type Loan = { id: number; borrower: string; due_on: string; is_late: boolean; may_return: boolean };

export type Tool = {
  id: number;
  name: string;
  description: string;
  kind: Kind;
  photo_url: string | null;
  loan: Loan | null;
};

/** A page of a list. A link of it keeps the filter. */
export type Page<Item> = {
  data: Item[];
  current_page: number;
  last_page: number;
  total: number;
  prev_page_url: string | null;
  next_page_url: string | null;
};

export type ToolFilter = { search: string | null; kind: Kind | null; free: boolean };

/** The props of each page, by its name. */
export type Pages = {
  'Sheds/Index': { sheds: Shed[] };
  /** `invitations` is empty for a member, who may not see them. */
  'Sheds/Show': { shed: Shed; members: Membership[]; invitations: Invitation[] };
  /** The page behind the link of a mail. `shed` is the name alone, since the guest shares nothing yet. */
  Invitation: { shed: string; email: string };
  'Tools/Index': { shed: Shed; tools: Page<ToolCard>; filter: ToolFilter };
  /** `today` is the first day a loan may end. */
  'Tools/Show': { shed: Shed; tool: Tool; today: string };
  Error: { status: number; message: string };
};

declare module '@inertiajs/core' {
  interface InertiaConfig {
    sharedPageProps: { person: Person | null; broadcast_key: string };
    flashDataType: { status?: string };
  }
}
