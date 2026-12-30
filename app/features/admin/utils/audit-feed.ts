import type { AdminAuditEvent } from "#shared/contracts/admin";
import { formatDay } from "~/utils/day";

// The audit log's rows: events under their Cambodia day, with one person's repeats of one action folded into one row.
// A folded row keeps every event, so no time is lost.

const DAY_MS = 86_400_000;
/** Repeats further apart than this are separate pieces of work. */
const REPEAT_MS = 10 * 60_000;

export interface AuditEntry {
  /** Newest first, never empty. */
  events: [AdminAuditEvent, ...AdminAuditEvent[]];
}
export interface AuditDay {
  /** "30 Dec 2026" */
  date: string;
  /** "Today" or "Yesterday", else null. */
  name: string | null;
  entries: AuditEntry[];
}

interface Repeat {
  newer: AdminAuditEvent;
  older: AdminAuditEvent;
}
function isRepeat(options: Repeat) {
  const { newer, older } = options;
  // Two deleted accounts may be two people.
  if (newer.actor.kind !== "account" || older.actor.kind !== "account") return false;
  if (newer.actor.userId !== older.actor.userId || newer.action !== older.action || newer.targetType !== older.targetType) return false;
  if (newer.createdAt - older.createdAt > REPEAT_MS) return false;
  // Things the row can name or open must be the same one.
  const shown = [newer, older].some((event) => event.targetName !== null || event.canOpenTarget);
  return !shown || newer.targetId === older.targetId;
}

/** `events` are newest first, as the server sends them. */
export function auditDays(options: { events: readonly AdminAuditEvent[]; now: number }): AuditDay[] {
  const { events, now } = options;
  const names = new Map([[formatDay(now), "Today"], [formatDay(now - DAY_MS), "Yesterday"]]);
  const days: AuditDay[] = [];
  for (const event of events) {
    const date = formatDay(event.createdAt);
    let day = days.at(-1);
    if (day?.date !== date) {
      day = { date, name: names.get(date) ?? null, entries: [] };
      days.push(day);
    }
    const last = day.entries.at(-1);
    const newer = last?.events.at(-1);
    if (last && newer && isRepeat({ newer, older: event })) last.events.push(event);
    else day.entries.push({ events: [event] });
  }
  return days;
}
