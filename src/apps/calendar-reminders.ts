/**
 * Pure scheduling helpers for Calendar reminders.
 *
 * Events are delivered by the Clock app's existing one-second timer rather
 * than by long `setTimeout`s, so an open app is the only requirement. A
 * reminder is eligible when its due moment is inside the current open session
 * (or a persisted snooze reaches its time during that session). Delivered
 * occurrences are remembered in `remindedFor`, which prevents duplicates
 * across reloads and edits.
 */

export interface ReminderEvent {
  id: string;
  title: string;
  /** Local calendar date in YYYY-MM-DD form. */
  date: string;
  /** Local time in HH:MM (24h) form; empty means no reminder. */
  time: string;
  /** Optional event note included in the notification body. */
  note?: string;
  /** Due key (`YYYY-MM-DDTHH:MM`) that was already delivered. */
  remindedFor?: string;
  /** Epoch milliseconds until which the delivered reminder is snoozed. */
  snoozeUntil?: number;
}

export type ReminderKind = "event" | "snooze";

export interface DueReminder {
  event: ReminderEvent;
  kind: ReminderKind;
  dueAt: number;
}

/** Minimal snooze step; the reminder toast offers one button for it. */
export const REMINDER_SNOOZE_MS = 5 * 60 * 1000;
/** Keep an actionable reminder toast visible long enough to be clicked. */
export const REMINDER_TOAST_MS = 15_000;

/** Stable key for one timed occurrence of an event. */
export function reminderDueKey(
  event: Pick<ReminderEvent, "date" | "time">,
): string {
  return `${event.date}T${event.time}`;
}

/** Local timestamp of an event occurrence, or null when it has no valid time. */
export function reminderDueAt(
  event: Pick<ReminderEvent, "date" | "time">,
): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(event.date);
  const timeMatch = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(event.time);
  if (!dateMatch || !timeMatch) {
    return null;
  }
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hours = Number(timeMatch[1]);
  const minutes = Number(timeMatch[2]);
  const date = new Date(year, month - 1, day, hours, minutes, 0, 0);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hours ||
    date.getMinutes() !== minutes
  ) {
    return null;
  }
  return date.getTime();
}

/**
 * Earliest reminder that should fire at `now`, if any.
 *
 * - A fresh event occurrence must be due at or after the session started, so
 *   reopening the app later never replays historical events.
 * - A delivered occurrence is skipped unless it has a persisted snooze whose
 *   time is reached inside this session.
 */
export function findDueReminder(
  events: readonly ReminderEvent[],
  now: number,
  openedAt: number,
): DueReminder | null {
  let next: DueReminder | null = null;
  for (const event of events) {
    const dueAt = reminderDueAt(event);
    if (dueAt === null) {
      continue;
    }
    let candidate: DueReminder | null = null;
    if (
      typeof event.snoozeUntil === "number" &&
      Number.isFinite(event.snoozeUntil)
    ) {
      if (event.snoozeUntil <= now && event.snoozeUntil >= openedAt) {
        candidate = { event, kind: "snooze", dueAt: event.snoozeUntil };
      }
    } else if (
      event.remindedFor !== reminderDueKey(event) &&
      dueAt >= openedAt &&
      dueAt <= now
    ) {
      candidate = { event, kind: "event", dueAt };
    }
    if (candidate && (next === null || candidate.dueAt < next.dueAt)) {
      next = candidate;
    }
  }
  return next;
}
