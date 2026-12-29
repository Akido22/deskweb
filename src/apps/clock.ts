import type { AppDefinition } from "../kernel/apps";
import { NOTIFICATION_EVENT, type NotificationMessage } from "../kernel/bus";
import { t } from "../i18n";
import type { AppStorage } from "../kernel/services";
import { buildCalendarMonth, shiftMonth } from "../settings/calendar";
import { formatClockTime } from "../settings/time";
import {
  REMINDER_SNOOZE_MS,
  REMINDER_TOAST_MS,
  findDueReminder,
  reminderDueKey,
  type ReminderEvent,
} from "./calendar-reminders";

const EVENTS_STORAGE_KEY = "calendarEvents";
const EVENTS_SCHEMA_VERSION = 1;
const UPCOMING_LIMIT = 5;

interface CalendarEvent {
  id: string;
  title: string;
  /** Local calendar date in YYYY-MM-DD form. */
  date: string;
  /** Optional local time in HH:MM (24h) form, or "". */
  time: string;
  note: string;
  /** Due key already delivered, used to suppress duplicates after reload. */
  remindedFor?: string;
  /** Persisted snooze deadline (epoch milliseconds). */
  snoozeUntil?: number;
}

interface StoredEvents {
  version: number;
  events: CalendarEvent[];
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function eventDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function parseEventDate(key: string): Date {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

function isValidDateKey(value: unknown): value is string {
  if (typeof value !== "string") {
    return false;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

function normalizeTime(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed) ? trimmed : "";
}

/**
 * Load events from the profile-scoped storage. Accepts both the versioned
 * envelope (v1) and a bare legacy array, normalising every entry.
 */
function loadCalendarEvents(storage: AppStorage): CalendarEvent[] {
  const raw: unknown = storage.get<unknown>(EVENTS_STORAGE_KEY, null);
  let list: unknown = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw !== null && typeof raw === "object") {
    const events = (raw as { events?: unknown }).events;
    if (Array.isArray(events)) {
      list = events;
    }
  }
  if (!Array.isArray(list)) {
    return [];
  }
  const seen = new Set<string>();
  const result: CalendarEvent[] = [];
  let legacyIndex = 0;
  for (const entry of list) {
    if (entry === null || typeof entry !== "object") {
      continue;
    }
    const record = entry as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    if (title === "" || !isValidDateKey(record.date)) {
      continue;
    }
    let id = typeof record.id === "string" ? record.id : "";
    if (id === "" || seen.has(id)) {
      do {
        legacyIndex += 1;
        id = `evt-legacy-${legacyIndex}`;
      } while (seen.has(id));
    }
    seen.add(id);
    result.push({
      id,
      title,
      date: record.date,
      time: normalizeTime(record.time),
      note: typeof record.note === "string" ? record.note : "",
      remindedFor:
        typeof record.remindedFor === "string" && record.remindedFor !== ""
          ? record.remindedFor
          : undefined,
      snoozeUntil:
        typeof record.snoozeUntil === "number" &&
        Number.isFinite(record.snoozeUntil)
          ? record.snoozeUntil
          : undefined,
    });
  }
  return result;
}

function persistCalendarEvents(
  storage: AppStorage,
  events: CalendarEvent[],
): void {
  const payload: StoredEvents = {
    version: EVENTS_SCHEMA_VERSION,
    events,
  };
  storage.set(EVENTS_STORAGE_KEY, payload);
}

function formatDateLabel(date: Date): string {
  return t("time.date", {
    day: t(`calendar.day.${date.getDay()}`),
    month: t(`calendar.month.${date.getMonth()}`),
    date: date.getDate(),
    year: date.getFullYear(),
  });
}

/** Clock / Calendar: live clock, month grid and locally stored events. */
export const clockApp: AppDefinition = {
  id: "clock",
  get title() {
    return t("app.clock.title");
  },
  icon: "🕒",
  defaultSize: { w: 380, h: 560 },
  minSize: { w: 320, h: 360 },
  resizable: true,
  singleton: true,
  create(ctx) {
    const doc = document;
    const root = doc.createElement("div");
    root.className = "app-root app-clock";

    let clock24 = ctx.settings.get().clock24;
    let now = new Date();
    const reminderOpenedAt = Date.now();
    let disposed = false;
    let viewYear = now.getFullYear();
    let viewMonth = now.getMonth();
    let followToday = true;
    let todayKey = dateKey(now);

    let events = loadCalendarEvents(ctx.storage);
    let editingEventId: string | null = null;
    let eventIdCounter = 0;

    const clockPanel = doc.createElement("div");
    clockPanel.className = "clock-panel";

    const timeEl = doc.createElement("div");
    timeEl.className = "clock-time";
    timeEl.setAttribute("aria-live", "off");

    const dateEl = doc.createElement("div");
    dateEl.className = "clock-date";

    clockPanel.append(timeEl, dateEl);

    const calendar = doc.createElement("div");
    calendar.className = "clock-calendar";

    const header = doc.createElement("div");
    header.className = "clock-calendar-header";

    const prevButton = doc.createElement("button");
    prevButton.type = "button";
    prevButton.className = "app-button clock-prev";
    prevButton.textContent = "<";
    prevButton.title = t("clock.previousMonth");
    prevButton.setAttribute("aria-label", t("clock.previousMonth"));

    const monthLabel = doc.createElement("div");
    monthLabel.className = "clock-month";
    monthLabel.setAttribute("aria-live", "polite");

    const nextButton = doc.createElement("button");
    nextButton.type = "button";
    nextButton.className = "app-button clock-next";
    nextButton.textContent = ">";
    nextButton.title = t("clock.nextMonth");
    nextButton.setAttribute("aria-label", t("clock.nextMonth"));

    const todayButton = doc.createElement("button");
    todayButton.type = "button";
    todayButton.className = "app-button clock-today";
    todayButton.textContent = t("clock.today");

    header.append(prevButton, monthLabel, nextButton, todayButton);

    const weekdays = doc.createElement("div");
    weekdays.className = "clock-weekdays";
    for (let index = 0; index < 7; index += 1) {
      const cell = doc.createElement("div");
      cell.className = "clock-weekday";
      cell.textContent = t(`calendar.weekday.${index}`);
      weekdays.append(cell);
    }

    const grid = doc.createElement("div");
    grid.className = "clock-grid";

    calendar.append(header, weekdays, grid);

    // --- Events section ---------------------------------------------------

    const eventsSection = doc.createElement("div");
    eventsSection.className = "clock-events";

    const eventsHeader = doc.createElement("div");
    eventsHeader.className = "clock-events-header";

    const eventsTitle = doc.createElement("div");
    eventsTitle.className = "clock-events-title";
    eventsTitle.textContent = t("clock.eventsTitle");

    const addEventButton = doc.createElement("button");
    addEventButton.type = "button";
    addEventButton.className = "app-button clock-event-add";
    addEventButton.textContent = t("clock.eventAdd");
    addEventButton.setAttribute("aria-expanded", "false");

    eventsHeader.append(eventsTitle, addEventButton);

    const eventForm = doc.createElement("form");
    eventForm.className = "clock-event-form";
    eventForm.hidden = true;

    const formTitle = doc.createElement("div");
    formTitle.className = "clock-event-form-title";

    const fieldCaptions: Array<{ element: HTMLElement; key: string }> = [];
    const makeField = (
      labelKey: string,
      input: HTMLInputElement | HTMLTextAreaElement,
    ): HTMLLabelElement => {
      const field = doc.createElement("label");
      field.className = "clock-event-field";
      const caption = doc.createElement("span");
      caption.textContent = t(labelKey);
      field.append(caption, input);
      fieldCaptions.push({ element: caption, key: labelKey });
      return field;
    };

    const titleInput = doc.createElement("input");
    titleInput.type = "text";
    titleInput.className = "clock-event-title";
    titleInput.spellcheck = false;
    titleInput.setAttribute("aria-label", t("clock.eventTitleAria"));

    const dateInput = doc.createElement("input");
    dateInput.type = "date";
    dateInput.className = "clock-event-date";
    dateInput.setAttribute("aria-label", t("clock.eventDateAria"));

    const timeInput = doc.createElement("input");
    timeInput.type = "time";
    timeInput.className = "clock-event-time";
    timeInput.setAttribute("aria-label", t("clock.eventTimeAria"));

    const noteInput = doc.createElement("textarea");
    noteInput.className = "clock-event-note";
    noteInput.rows = 2;
    noteInput.setAttribute("aria-label", t("clock.eventNoteAria"));

    const titleField = makeField("clock.eventTitleLabel", titleInput);
    const dateField = makeField("clock.eventDateLabel", dateInput);
    const timeField = makeField("clock.eventTimeLabel", timeInput);
    const noteField = makeField("clock.eventNoteLabel", noteInput);

    const formError = doc.createElement("div");
    formError.className = "clock-event-error";
    formError.setAttribute("role", "alert");
    formError.hidden = true;

    const formActions = doc.createElement("div");
    formActions.className = "clock-event-actions";

    const saveButton = doc.createElement("button");
    saveButton.type = "submit";
    saveButton.className = "app-button clock-event-save";
    saveButton.textContent = t("clock.eventSave");

    const cancelButton = doc.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "app-button clock-event-cancel";
    cancelButton.textContent = t("clock.eventCancel");

    formActions.append(cancelButton, saveButton);
    eventForm.append(
      formTitle,
      titleField,
      dateField,
      timeField,
      noteField,
      formError,
      formActions,
    );

    const upcomingTitle = doc.createElement("div");
    upcomingTitle.className = "clock-upcoming-title";
    upcomingTitle.textContent = t("clock.upcomingTitle");

    const eventsEmpty = doc.createElement("div");
    eventsEmpty.className = "clock-events-empty";
    eventsEmpty.textContent = t("clock.eventsEmpty");

    const eventList = doc.createElement("ul");
    eventList.className = "clock-event-list";
    eventList.setAttribute("aria-label", t("clock.eventListAria"));

    const eventsStatus = doc.createElement("div");
    eventsStatus.className = "clock-events-status";
    eventsStatus.setAttribute("role", "status");

    eventsSection.append(
      eventsHeader,
      eventForm,
      upcomingTitle,
      eventsEmpty,
      eventList,
      eventsStatus,
    );

    root.append(clockPanel, calendar, eventsSection);

    const newEventId = (): string => {
      eventIdCounter += 1;
      return `evt-${Date.now().toString(36)}-${eventIdCounter}`;
    };

    const eventSummary = (event: CalendarEvent): string => {
      const dateLabel = formatDateLabel(parseEventDate(event.date));
      const timeLabel = event.time === "" ? "" : ` ${event.time}`;
      return `${dateLabel}${timeLabel} — ${event.title}`;
    };

    const renderEvents = (): void => {
      eventList.replaceChildren();
      const today = eventDateKey(now);
      const upcoming = events
        .filter((event) => event.date >= today)
        .sort((left, right) => {
          const byDate = left.date.localeCompare(right.date);
          if (byDate !== 0) {
            return byDate;
          }
          return left.time.localeCompare(right.time);
        })
        .slice(0, UPCOMING_LIMIT);
      eventsEmpty.hidden = upcoming.length > 0;
      for (const event of upcoming) {
        const item = doc.createElement("li");
        item.className = "clock-event";
        item.dataset.eventId = event.id;

        const openButton = doc.createElement("button");
        openButton.type = "button";
        openButton.className = "clock-event-open";
        openButton.textContent = eventSummary(event);
        openButton.title = event.note === "" ? event.title : event.note;
        openButton.setAttribute(
          "aria-label",
          t("clock.eventOpenAria", { title: event.title }),
        );
        openButton.addEventListener("click", () => {
          openEventForm(event);
        });

        const deleteButton = doc.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "app-button clock-event-delete";
        deleteButton.textContent = "×";
        deleteButton.setAttribute(
          "aria-label",
          t("clock.eventDeleteAria", { title: event.title }),
        );
        deleteButton.addEventListener("click", () => {
          void requestDeleteEvent(event);
        });

        item.append(openButton, deleteButton);
        eventList.append(item);
      }
    };

    const renderCalendar = (): void => {
      const month = buildCalendarMonth(viewYear, viewMonth, now);
      monthLabel.textContent = month.label;
      grid.replaceChildren();
      const counts = new Map<string, number>();
      for (const event of events) {
        counts.set(event.date, (counts.get(event.date) ?? 0) + 1);
      }
      for (const day of month.days) {
        const cell = doc.createElement("div");
        cell.className = "clock-day";
        cell.textContent = String(day.day);
        if (!day.inMonth) {
          cell.classList.add("clock-day-outside");
        }
        if (day.today) {
          cell.classList.add("clock-day-today");
        }
        const key = `${day.year}-${String(day.month + 1).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`;
        cell.dataset["date"] = key;
        const count = counts.get(key) ?? 0;
        if (count > 0) {
          cell.classList.add("clock-day-has-events");
          cell.dataset["events"] = String(count);
          cell.title = t("clock.eventsCount", { count });
          cell.setAttribute(
            "aria-label",
            `${day.day}, ${t("clock.eventsCount", { count })}`,
          );
        }
        grid.append(cell);
      }
    };

    const renderAll = (): void => {
      renderCalendar();
      renderEvents();
    };

    const hideEventForm = (): void => {
      editingEventId = null;
      eventForm.hidden = true;
      formError.hidden = true;
      formError.textContent = "";
      addEventButton.setAttribute("aria-expanded", "false");
    };

    const openEventForm = (event: CalendarEvent | null): void => {
      editingEventId = event ? event.id : null;
      formTitle.textContent = t(
        event === null ? "clock.eventNew" : "clock.eventEdit",
      );
      titleInput.value = event?.title ?? "";
      dateInput.value = event?.date ?? eventDateKey(now);
      timeInput.value = event?.time ?? "";
      noteInput.value = event?.note ?? "";
      formError.hidden = true;
      formError.textContent = "";
      eventForm.hidden = false;
      addEventButton.setAttribute("aria-expanded", "true");
      titleInput.focus();
    };

    const saveEventFromForm = (): void => {
      const title = titleInput.value.trim();
      const date = dateInput.value;
      if (title === "" || !isValidDateKey(date)) {
        formError.textContent = t("clock.eventRequired");
        formError.hidden = false;
        return;
      }
      const time = normalizeTime(timeInput.value);
      const note = noteInput.value.trim();
      if (editingEventId !== null) {
        const existing = events.find((entry) => entry.id === editingEventId);
        if (existing) {
          const previousKey = reminderDueKey(existing);
          existing.title = title;
          existing.date = date;
          existing.time = time;
          existing.note = note;
          if (previousKey !== reminderDueKey(existing)) {
            existing.remindedFor = undefined;
            existing.snoozeUntil = undefined;
          }
        }
      } else {
        events = [...events, { id: newEventId(), title, date, time, note }];
      }
      persistCalendarEvents(ctx.storage, events);
      eventsStatus.textContent = t("clock.eventSaved");
      hideEventForm();
      renderAll();
    };

    const requestDeleteEvent = async (event: CalendarEvent): Promise<void> => {
      const confirmed = await ctx.dialogs.confirm({
        title: t("clock.eventDeleteTitle"),
        message: t("clock.eventDeleteMessage", { title: event.title }),
        okLabel: t("clock.eventDelete"),
        cancelLabel: t("common.cancel"),
        anchor: root,
        classPrefix: "clock",
      });
      if (!confirmed) {
        return;
      }
      events = events.filter((entry) => entry.id !== event.id);
      persistCalendarEvents(ctx.storage, events);
      if (editingEventId === event.id) {
        hideEventForm();
      }
      eventsStatus.textContent = t("clock.eventDeleted");
      renderAll();
    };

    const snoozeReminder = (eventId: string, dueKey: string): void => {
      if (disposed) {
        return;
      }
      const event = events.find((entry) => entry.id === eventId);
      if (
        !event ||
        reminderDueKey(event) !== dueKey ||
        event.remindedFor !== dueKey
      ) {
        return;
      }
      event.snoozeUntil = Date.now() + REMINDER_SNOOZE_MS;
      persistCalendarEvents(ctx.storage, events);
      eventsStatus.textContent = t("clock.reminderSnoozed", {
        minutes: String(REMINDER_SNOOZE_MS / 60_000),
      });
    };

    const notifyReminder = (event: ReminderEvent): void => {
      const dueKey = reminderDueKey(event);
      const minutes = String(REMINDER_SNOOZE_MS / 60_000);
      const note = event.note ?? "";
      const body =
        note === ""
          ? `${event.title} — ${event.time}`
          : `${event.title} — ${event.time}\n${note}`;
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        try {
          new Notification(t("clock.reminderTitle"), {
            body,
            tag: `deskweb-calendar-${event.id}-${dueKey}`,
          });
          return;
        } catch {
          // Some browsers reject notifications even with permission; use toast.
        }
      }
      const message: NotificationMessage = {
        message: t("clock.reminderMessage", {
          title: event.title,
          time: event.time,
        }),
        durationMs: REMINDER_TOAST_MS,
        action: {
          label: t("clock.reminderSnooze", { minutes }),
          onClick: () => snoozeReminder(event.id, dueKey),
        },
      };
      ctx.bus.emit(NOTIFICATION_EVENT, message);
    };

    const checkReminders = (): void => {
      if (disposed) {
        return;
      }
      let delivered = false;
      for (let count = 0; count <= events.length; count += 1) {
        const due = findDueReminder(events, now.getTime(), reminderOpenedAt);
        if (!due) {
          break;
        }
        if (due.kind === "snooze") {
          due.event.snoozeUntil = undefined;
          due.event.remindedFor = reminderDueKey(due.event);
        } else {
          due.event.remindedFor = reminderDueKey(due.event);
        }
        delivered = true;
        notifyReminder(due.event);
      }
      if (delivered) {
        persistCalendarEvents(ctx.storage, events);
      }
    };

    addEventButton.addEventListener("click", () => {
      openEventForm(null);
    });
    eventForm.addEventListener("submit", (event) => {
      event.preventDefault();
      saveEventFromForm();
    });
    cancelButton.addEventListener("click", () => {
      hideEventForm();
      addEventButton.focus();
    });
    eventForm.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        hideEventForm();
        addEventButton.focus();
      }
    });

    const updateClock = (): void => {
      now = new Date();
      timeEl.textContent = formatClockTime(now, clock24);
      dateEl.textContent = formatDateLabel(now);
      const key = dateKey(now);
      if (key !== todayKey) {
        todayKey = key;
        if (followToday) {
          viewYear = now.getFullYear();
          viewMonth = now.getMonth();
        }
        renderAll();
      }
      checkReminders();
    };

    prevButton.addEventListener("click", () => {
      followToday = false;
      const shifted = shiftMonth(viewYear, viewMonth, -1);
      viewYear = shifted.year;
      viewMonth = shifted.month;
      renderCalendar();
    });
    nextButton.addEventListener("click", () => {
      followToday = false;
      const shifted = shiftMonth(viewYear, viewMonth, 1);
      viewYear = shifted.year;
      viewMonth = shifted.month;
      renderCalendar();
    });
    todayButton.addEventListener("click", () => {
      now = new Date();
      todayKey = dateKey(now);
      viewYear = now.getFullYear();
      viewMonth = now.getMonth();
      followToday = true;
      updateClock();
      renderAll();
    });

    const handleSettingsChanged = (): void => {
      clock24 = ctx.settings.get().clock24;
      updateClock();
    };
    const unsubscribeSettings = ctx.settings.subscribe(handleSettingsChanged);

    updateClock();
    renderAll();
    const timer = setInterval(updateClock, 1000);

    return {
      root,
      onLanguageChange: () => {
        const previous = t("clock.previousMonth");
        prevButton.title = previous;
        prevButton.setAttribute("aria-label", previous);
        const next = t("clock.nextMonth");
        nextButton.title = next;
        nextButton.setAttribute("aria-label", next);
        todayButton.textContent = t("clock.today");
        Array.from(weekdays.children).forEach((cell, index) => {
          cell.textContent = t(`calendar.weekday.${index}`);
        });
        eventsTitle.textContent = t("clock.eventsTitle");
        addEventButton.textContent = t("clock.eventAdd");
        upcomingTitle.textContent = t("clock.upcomingTitle");
        eventsEmpty.textContent = t("clock.eventsEmpty");
        eventList.setAttribute("aria-label", t("clock.eventListAria"));
        titleInput.setAttribute("aria-label", t("clock.eventTitleAria"));
        dateInput.setAttribute("aria-label", t("clock.eventDateAria"));
        timeInput.setAttribute("aria-label", t("clock.eventTimeAria"));
        noteInput.setAttribute("aria-label", t("clock.eventNoteAria"));
        saveButton.textContent = t("clock.eventSave");
        cancelButton.textContent = t("clock.eventCancel");
        for (const caption of fieldCaptions) {
          caption.element.textContent = t(caption.key);
        }
        if (!eventForm.hidden) {
          formTitle.textContent = t(
            editingEventId === null ? "clock.eventNew" : "clock.eventEdit",
          );
          if (!formError.hidden) {
            formError.textContent = t("clock.eventRequired");
          }
        }
        updateClock();
        renderAll();
      },
      dispose: () => {
        disposed = true;
        clearInterval(timer);
        unsubscribeSettings();
      },
    };
  },
};
