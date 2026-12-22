/** Small deterministic date/time formatters for the taskbar and Settings. */

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** "09:05" in 24-hour mode, "03:05 PM" in 12-hour mode. */
export function formatTaskbarClock(now: Date, clock24: boolean): string {
  const minutes = pad2(now.getMinutes());
  const hours24 = now.getHours();
  if (clock24) {
    return `${pad2(hours24)}:${minutes}`;
  }
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${pad2(hours12)}:${minutes} ${hours24 < 12 ? "AM" : "PM"}`;
}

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

/** "Monday, December 22, 2026 · 16:10:36" (or 12-hour with AM/PM). */
export function formatSettingsDateTime(now: Date, clock24: boolean): string {
  const hours24 = now.getHours();
  const time = clock24
    ? `${pad2(hours24)}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`
    : `${pad2(hours24 % 12 === 0 ? 12 : hours24 % 12)}:${pad2(
        now.getMinutes(),
      )}:${pad2(now.getSeconds())} ${hours24 < 12 ? "AM" : "PM"}`;
  return `${DAY_NAMES[now.getDay()]}, ${MONTH_NAMES[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()} · ${time}`;
}
