import type { AppDefinition } from "../kernel/apps";
import { SETTINGS_CHANGED_EVENT, loadSettings } from "../settings/store";
import {
  WEEKDAY_LABELS,
  buildCalendarMonth,
  shiftMonth,
} from "../settings/calendar";
import { formatClockTime } from "../settings/time";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function formatDateLabel(date: Date): string {
  return `${DAY_NAMES[date.getDay()]}, ${MONTH_NAMES[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

/** Clock / Calendar: live clock, current date and a navigable month grid. */
export const clockApp: AppDefinition = {
  id: "clock",
  title: "Clock",
  icon: "🕒",
  defaultSize: { w: 360, h: 430 },
  minSize: { w: 300, h: 360 },
  resizable: true,
  singleton: true,
  create() {
    const doc = document;
    const win = doc.defaultView;
    const root = doc.createElement("div");
    root.className = "app-root app-clock";

    let clock24 = loadSettings().clock24;
    let now = new Date();
    let viewYear = now.getFullYear();
    let viewMonth = now.getMonth();
    let followToday = true;
    let todayKey = dateKey(now);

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
    prevButton.title = "Previous month";
    prevButton.setAttribute("aria-label", "Previous month");

    const monthLabel = doc.createElement("div");
    monthLabel.className = "clock-month";
    monthLabel.setAttribute("aria-live", "polite");

    const nextButton = doc.createElement("button");
    nextButton.type = "button";
    nextButton.className = "app-button clock-next";
    nextButton.textContent = ">";
    nextButton.title = "Next month";
    nextButton.setAttribute("aria-label", "Next month");

    const todayButton = doc.createElement("button");
    todayButton.type = "button";
    todayButton.className = "app-button clock-today";
    todayButton.textContent = "Today";

    header.append(prevButton, monthLabel, nextButton, todayButton);

    const weekdays = doc.createElement("div");
    weekdays.className = "clock-weekdays";
    for (const label of WEEKDAY_LABELS) {
      const cell = doc.createElement("div");
      cell.className = "clock-weekday";
      cell.textContent = label;
      weekdays.append(cell);
    }

    const grid = doc.createElement("div");
    grid.className = "clock-grid";

    calendar.append(header, weekdays, grid);
    root.append(clockPanel, calendar);

    const renderCalendar = (): void => {
      const month = buildCalendarMonth(viewYear, viewMonth, now);
      monthLabel.textContent = month.label;
      grid.replaceChildren();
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
        cell.dataset["date"] =
          `${day.year}-${String(day.month + 1).padStart(2, "0")}-${String(day.day).padStart(2, "0")}`;
        grid.append(cell);
      }
    };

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
        renderCalendar();
      }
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
      renderCalendar();
    });

    const handleSettingsChanged = (): void => {
      clock24 = loadSettings().clock24;
      updateClock();
    };
    win?.addEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChanged);

    updateClock();
    renderCalendar();
    const timer = setInterval(updateClock, 1000);

    return {
      root,
      dispose: () => {
        clearInterval(timer);
        win?.removeEventListener(SETTINGS_CHANGED_EVENT, handleSettingsChanged);
      },
    };
  },
};
