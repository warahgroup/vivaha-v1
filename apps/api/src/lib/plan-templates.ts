/**
 * Checklist made from the wedding date. `daysBefore` = when it should be done.
 * Rituals are optional; the family switches them on.
 */
export interface PlanTemplate {
  key: string;
  title: string;
  daysBefore: number;
  ritual?: boolean;
}

export const PLAN_TEMPLATES: PlanTemplate[] = [
  { key: "book_mahal", title: "Book the mahal / venue", daysBefore: 180 },
  { key: "fix_budget", title: "Agree the overall budget with family", daysBefore: 170 },
  { key: "book_photo", title: "Book the photographer", daysBefore: 120 },
  { key: "book_catering", title: "Book the caterer", daysBefore: 120 },
  { key: "book_decoration", title: "Book decoration", daysBefore: 90 },
  { key: "book_makeup", title: "Book bridal makeup and a trial", daysBefore: 75 },
  { key: "book_dj", title: "Book DJ and sound", daysBefore: 60 },
  { key: "invitations", title: "Print and send invitations", daysBefore: 45 },
  { key: "order_gifts", title: "Order return gifts", daysBefore: 45 },
  { key: "plan_transport", title: "Plan guest transport", daysBefore: 30 },
  { key: "final_count", title: "Give the final guest count to the caterer", daysBefore: 7 },
  { key: "confirm_vendors", title: "Confirm arrival times with every vendor", daysBefore: 3 },
  { key: "r_nichayathartham", title: "Nichayathartham (engagement)", daysBefore: 60, ritual: true },
  { key: "r_pandhakkal", title: "Pandhakkal muhurtham", daysBefore: 7, ritual: true },
  { key: "r_nalangu", title: "Nalangu", daysBefore: 1, ritual: true },
  { key: "r_muhurtham", title: "Muhurtham (wedding day)", daysBefore: 0, ritual: true },
];

/** Due date for a template: never before today, so overdue planning shows as "do now". */
export function dueDateFor(weddingDate: string, daysBefore: number, today: string): string {
  const day = weddingDate.length === 7 ? `${weddingDate}-01` : weddingDate;
  const due = new Date(Date.parse(`${day}T00:00:00Z`) - daysBefore * 86_400_000).toISOString().slice(0, 10);
  return due < today ? today : due;
}
