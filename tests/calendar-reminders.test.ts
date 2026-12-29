import { describe, expect, it } from "vitest";
import { findDueReminder, reminderDueAt } from "../src/apps/calendar-reminders";

function local(hours: number, minutes: number, seconds = 0): number {
  return new Date(2026, 11, 22, hours, minutes, seconds, 0).getTime();
}

describe("calendar reminders", () => {
  it("fires a timed event only when its moment falls inside the open session", () => {
    const openedAt = local(16, 10, 36);
    const future = {
      id: "future",
      title: "Dentist",
      date: "2026-12-22",
      time: "16:11",
    };
    const past = {
      id: "past",
      title: "Already happened",
      date: "2026-12-22",
      time: "16:10",
    };
    const noTime = {
      id: "no-time",
      title: "All day",
      date: "2026-12-22",
      time: "",
    };
    const invalidTime = {
      id: "invalid",
      title: "Broken",
      date: "2026-12-22",
      time: "25:99",
    };

    expect(reminderDueAt(future)).toBe(local(16, 11));
    expect(reminderDueAt(noTime)).toBeNull();
    expect(reminderDueAt(invalidTime)).toBeNull();

    expect(
      findDueReminder(
        [past, future, noTime, invalidTime],
        local(16, 10, 59),
        openedAt,
      ),
    ).toBeNull();

    const due = findDueReminder(
      [past, future, noTime, invalidTime],
      local(16, 11),
      openedAt,
    );
    expect(due).toMatchObject({ kind: "event", dueAt: local(16, 11) });
    expect(due?.event.id).toBe("future");
  });

  it("does not replay delivered events after reload and honours a persisted snooze", () => {
    const key = "2026-12-22T10:00";
    const delivered = {
      id: "synced",
      title: "Sync",
      date: "2026-12-22",
      time: "10:00",
      remindedFor: key,
    };

    // Reloading just after delivery must not fire the same occurrence again.
    expect(
      findDueReminder([delivered], local(10, 0, 1), local(10, 0, 1)),
    ).toBeNull();

    const snoozed = { ...delivered, snoozeUntil: local(10, 5) };
    expect(
      findDueReminder([snoozed], local(10, 4, 59), local(10, 0, 1)),
    ).toBeNull();

    const due = findDueReminder([snoozed], local(10, 5), local(10, 0, 1));
    expect(due).toMatchObject({ kind: "snooze", dueAt: local(10, 5) });
    expect(due?.event.id).toBe("synced");

    // A snooze deadline that passed while the app was closed is not replayed.
    expect(
      findDueReminder([snoozed], local(10, 6), local(10, 5, 30)),
    ).toBeNull();
  });
});
