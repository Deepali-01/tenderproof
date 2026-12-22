import type { Day } from './types';

const MS = 86_400_000;

export function isDay(value: unknown): value is Day {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export const toDay = (date: Date): Day => date.toISOString().slice(0, 10);

export function addDays(day: Day, amount: number): Day {
  return toDay(new Date(Date.parse(`${day}T00:00:00Z`) + amount * MS));
}

export function addYears(day: Day, amount: number): Day {
  const [y, m, d] = day.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y + amount, m, 0)).getUTCDate();
  return toDay(new Date(Date.UTC(y + amount, m - 1, Math.min(d, lastDay))));
}

/** Whole days from one day to another. Negative when `to` is earlier. */
export function daysBetween(from: Day, to: Day): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / MS);
}
