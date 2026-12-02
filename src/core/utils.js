import { DAYS_PER_MONTH, MONTHS_PER_YEAR } from "./constants.js";

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function formatMoney(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value);
}

export function createIdFactory(prefix, start = 1) {
  let nextId = start;
  return {
    next() {
      const id = `${prefix}-${nextId}`;
      nextId += 1;
      return id;
    },
    state() {
      return nextId;
    },
    restore(value) {
      nextId = value;
    },
  };
}

export function dayToDateLabel(dayCount, startYear) {
  const zeroIndex = dayCount - 1;
  const year = startYear + Math.floor(zeroIndex / (DAYS_PER_MONTH * MONTHS_PER_YEAR));
  const yearDay = zeroIndex % (DAYS_PER_MONTH * MONTHS_PER_YEAR);
  const month = Math.floor(yearDay / DAYS_PER_MONTH) + 1;
  const day = (yearDay % DAYS_PER_MONTH) + 1;
  return naturalDate(year, month, day);
}

export function formatGameDate(world) {
  const zeroIndex = world.day - 1;
  const yearDay = zeroIndex % (DAYS_PER_MONTH * MONTHS_PER_YEAR);
  const month = Math.floor(yearDay / DAYS_PER_MONTH) + 1;
  const day = (yearDay % DAYS_PER_MONTH) + 1;
  return `${naturalDate(world.year, month, day)} • ${formatClock(world.timeOfDayHours ?? 8)}`;
}

function formatClock(hours) {
  const totalMinutes = Math.floor((((hours % 24) + 24) % 24) * 60 + 1e-7) % 1440;
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const period = wholeHours >= 12 ? "PM" : "AM";
  const hour12 = wholeHours % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${period}`;
}

function naturalDate(year, month, day) {
  const monthName = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][month - 1];
  const teen = day >= 11 && day <= 13;
  const suffix = teen ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[day % 10] ?? "th";
  return `${monthName} ${day}${suffix}, ${year}`;
}

export function average(values) {
  if (!values.length) {
    return 0;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}
