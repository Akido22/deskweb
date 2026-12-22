/** Deterministic month-grid helpers used by the Clock / Calendar app. */

export const WEEKDAY_LABELS = [
  "Su",
  "Mo",
  "Tu",
  "We",
  "Th",
  "Fr",
  "Sa",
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

export interface CalendarDay {
  year: number;
  month: number;
  day: number;
  inMonth: boolean;
  today: boolean;
}

export interface CalendarMonth {
  year: number;
  /** Zero-based month, like Date#getMonth. */
  month: number;
  label: string;
  /** Always six weeks (42 cells), Sunday first. */
  days: CalendarDay[];
}

function sameDate(a: Date, year: number, month: number, day: number): boolean {
  return (
    a.getFullYear() === year && a.getMonth() === month && a.getDate() === day
  );
}

/** Build a Sunday-first 6x7 grid for a month with the current day highlighted. */
export function buildCalendarMonth(
  year: number,
  month: number,
  today: Date,
): CalendarMonth {
  const firstWeekday = new Date(year, month, 1).getDay();
  const days: CalendarDay[] = [];
  for (let index = 0; index < 42; index += 1) {
    const date = new Date(year, month, 1 - firstWeekday + index);
    const cellYear = date.getFullYear();
    const cellMonth = date.getMonth();
    const cellDay = date.getDate();
    days.push({
      year: cellYear,
      month: cellMonth,
      day: cellDay,
      inMonth: cellMonth === month && cellYear === year,
      today: sameDate(today, cellYear, cellMonth, cellDay),
    });
  }
  return {
    year,
    month,
    label: `${MONTH_NAMES[month]} ${year}`,
    days,
  };
}

/** Shift a (year, month) pair by a number of months, handling year rollover. */
export function shiftMonth(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const date = new Date(year, month + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() };
}
