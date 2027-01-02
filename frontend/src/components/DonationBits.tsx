import { CalendarClock, CheckCircle2, Clock, HandHeart, RotateCcw, XCircle } from "lucide-react";
import { useI18n, type MessageKey } from "../i18n";
import { formatDateTime } from "../lib/dates";
import type { DonationEvent, DonationStatus, DonationUnit, FoodType } from "../types";

export const FOOD_TYPES: FoodType[] = ["packaged", "cooked", "bakery", "produce", "dairy", "other"];
export const DONATION_UNITS: DonationUnit[] = ["units", "packs", "meals", "kg"];
export const STORE_TYPES: ("produce" | "grocery" | "restaurant")[] = ["produce", "grocery", "restaurant"];

export const FOOD_TYPE_KEY: Record<FoodType, MessageKey> = {
  packaged: "foodType.packaged",
  cooked: "foodType.cooked",
  bakery: "foodType.bakery",
  produce: "foodType.produce",
  dairy: "foodType.dairy",
  other: "foodType.other",
};

export const STORE_TYPE_KEY: Record<"produce" | "grocery" | "restaurant", MessageKey> = {
  produce: "storeType.produce",
  grocery: "storeType.grocery",
  restaurant: "storeType.restaurant",
};

export const UNIT_KEY: Record<DonationUnit, MessageKey> = {
  units: "unit.units",
  packs: "unit.packs",
  meals: "unit.meals",
  kg: "unit.kg",
};

export const STATUS_KEY: Record<DonationStatus, MessageKey> = {
  requested: "donations.statusRequested",
  scheduled: "donations.statusScheduled",
  completed: "donations.statusCompleted",
  declined: "donations.statusDeclined",
  cancelled: "donations.statusCancelled",
};

export const EVENT_KEY: Record<string, MessageKey> = {
  created: "donations.eventCreated",
  scheduled: "donations.eventScheduled",
  completed: "donations.eventCompleted",
  declined: "donations.eventDeclined",
  cancelled: "donations.eventCancelled",
  reassigned: "donations.eventReassigned",
};

const STATUS_ICON: Record<DonationStatus, typeof Clock> = {
  requested: Clock,
  scheduled: CalendarClock,
  completed: CheckCircle2,
  declined: XCircle,
  cancelled: RotateCcw,
};

export function DonationStatusPill({ status }: { status: DonationStatus }) {
  const { t } = useI18n();
  const Icon = STATUS_ICON[status];
  return (
    <span className={`don-status don-status-${status}`}>
      <Icon size={13} aria-hidden /> {t(STATUS_KEY[status])}
    </span>
  );
}

export function DonationTimeline({ events }: { events: DonationEvent[] }) {
  const { t, lang } = useI18n();
  if (!events.length) return null;
  return (
    <ol className="donation-timeline">
      {events.map((event) => (
        <li key={event.id}>
          <span className="dt-dot" aria-hidden />
          <div className="dt-body">
            <div className="dt-head">
              <strong>{t(EVENT_KEY[event.action] || "donations.eventUpdated")}</strong>
              <span>
                {formatDateTime(event.created_at, lang)}
                {event.actor_name ? ` · ${event.actor_name}` : ""}
              </span>
            </div>
            {event.note && <p>{event.note}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

export function FoodDot({ label }: { label: string }) {
  return <span className="food-tag">{label}</span>;
}

/** Small badge used in history cards and portal cards. */
export function DonationSourcePill({ source, batchCode }: { source: "batch" | "prepared"; batchCode?: string | null }) {
  const { t } = useI18n();
  return (
    <span className={`don-source don-source-${source}`}>
      <HandHeart size={12} aria-hidden />
      {source === "batch" ? t("donations.pillBatch", { code: batchCode || "—" }) : t("donations.pillPrepared")}
    </span>
  );
}
