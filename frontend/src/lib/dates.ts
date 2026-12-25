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
