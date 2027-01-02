import type { Lang } from "../types";

const IST = "Asia/Kolkata";

function locale(lang: Lang): string {
  return lang === "kn" ? "kn-IN" : "en-IN";
}

/** Today's calendar date in the shop's timezone, formatted YYYY-MM-DD. */
export function todayIST(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function currentMonthKey(): string {
  return todayIST().slice(0, 7);
}

function dateOnlyToMs(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function msToDateOnly(ms: number): string {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDays(date: string, days: number): string {
  return msToDateOnly(dateOnlyToMs(date) + days * 86_400_000);
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function diffDays(from: string, to: string): number {
  return Math.round((dateOnlyToMs(to) - dateOnlyToMs(from)) / 86_400_000);
}

export function formatDate(date: string | null | undefined, lang: Lang): string {
  if (!date) return "—";
  const ms = dateOnlyToMs(date.slice(0, 10));
  return new Intl.DateTimeFormat(locale(lang), {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(ms));
}

export function formatDateTime(iso: string | null | undefined, lang: Lang): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat(locale(lang), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: IST,
  }).format(new Date(iso));
}

export function formatMoney(value: number, lang: Lang): string {
  const amount = Number.isFinite(Number(value)) ? Number(value) : 0;
  return new Intl.NumberFormat(locale(lang), {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatNumber(value: number, lang: Lang): string {
  return new Intl.NumberFormat(locale(lang)).format(value);
}

export function formatMonth(month: string, lang: Lang): string {
  const [y, m] = month.split("-").map(Number);
  if (!y || !m) return month;
  return new Intl.DateTimeFormat(locale(lang), { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}

/** Local month key (YYYY-MM) of an ISO timestamp in shop timezone. Demo backend helper. */
export function istMonthOf(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date(iso));
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return `${get("year")}-${get("month")}`;
}

/** Month key of an ISO timestamp in shop timezone. */
export function monthKeyFromIso(iso: string): string {
  return istMonthOf(iso);
}

/** Round to 2 decimal places using half-up, matching backend Decimal behaviour for typical values. */
export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Century-safe barcode validation matching the backend. */
export function isValidBarcode(value: string): boolean {
  return /^[A-Za-z0-9._-]{4,32}$/.test(value.trim());
}

/** Convert a `datetime-local` value (shop timezone, Asia/Kolkata) into a UTC ISO instant. */
export function istInputToIso(value: string): string {
  const base = value.length === 16 ? `${value}:00` : value;
  return new Date(`${base}+05:30`).toISOString();
}

/** Format a UTC ISO instant as a `datetime-local` input value in the shop timezone. */
export function isoToIstInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** Default pickup window inputs: next full hour to two hours later (shop timezone). */
export function defaultPickupWindowInputs(): { start: string; end: string } {
  const now = new Date();
  const nextHour = new Date(now.getTime() + (60 - now.getMinutes()) * 60_000);
  nextHour.setSeconds(0, 0);
  return {
    start: isoToIstInput(nextHour.toISOString()),
    end: isoToIstInput(new Date(nextHour.getTime() + 2 * 3_600_000).toISOString()),
  };
}

/** Default best-before input for prepared food: six hours from now (shop timezone). */
export function defaultBestBeforeInput(): string {
  return isoToIstInput(new Date(Date.now() + 6 * 3_600_000).toISOString());
}

export function formatDistance(km: number | null | undefined, lang: Lang): string {
  if (km === null || km === undefined) return "";
  const formatted = new Intl.NumberFormat(locale(lang), { maximumFractionDigits: 1 }).format(km);
  return `${formatted} km`;
}

/** Suggested pickup time inside the donation window and before best-before, as a datetime-local value. */
export function suggestPickupAt(startIso: string, endIso: string, bestBeforeIso: string): string {
  const now = Date.now();
  const start = new Date(startIso).getTime();
  const upper = Math.min(new Date(endIso).getTime(), new Date(bestBeforeIso).getTime());
  let candidate = Math.max(now, start) + 15 * 60_000;
  if (candidate > upper) candidate = Math.max(now, start);
  if (candidate > upper) candidate = upper;
  return isoToIstInput(new Date(candidate).toISOString());
}

/** Upper bound for pickup datetime-local inputs (window end or best-before, whichever is earlier). */
export function pickupUpperInput(endIso: string, bestBeforeIso: string): string {
  const upper = Math.min(new Date(endIso).getTime(), new Date(bestBeforeIso).getTime());
  return isoToIstInput(new Date(upper).toISOString());
}

/** Lower bound for pickup datetime-local inputs (now). */
export function pickupLowerInput(): string {
  return isoToIstInput(new Date().toISOString());
}
