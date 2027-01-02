import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Boxes,
  CalendarClock,
  CalendarDays,
  HandHeart,
  IndianRupee,
  PackagePlus,
  ScanBarcode,
  Search,
  Store,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { PageHeader, ErrorBanner, PageLoader, StatusPill, EmptyState } from "../components/ui";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { formatDate, formatMoney, formatNumber } from "../lib/dates";
import type { Batch, BatchStatus } from "../types";

type FilterKey = "all" | BatchStatus;

function daysLabel(batch: Batch, kind: "expiry" | "return", t: ReturnType<typeof useI18n>["t"]): string {
  const days = kind === "expiry" ? batch.days_to_expiry : batch.days_to_return;
  if (kind === "expiry" && batch.expiry_state === "expired") {
    if (days === -1) return t("batches.overdueOne");
    return t("batches.overdue", { n: Math.abs(days) });
  }
  if (days === 0) return t("batches.daysLeftToday");
  if (days === 1) return t("batches.daysLeftTomorrow");
  if (days > 1) return t("batches.daysLeft", { n: days });
  if (days === -1) return t("batches.overdueOne");
  return t("batches.overdue", { n: Math.abs(days) });
}

function productTone(id: number): string {
  const tones = ["tone-violet", "tone-pink", "tone-teal", "tone-amber", "tone-blue", "tone-green", "tone-rose"];
  return tones[id % tones.length];
}

export default function BatchesPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = searchParams.get("status") as FilterKey | null;
  const [filter, setFilter] = useState<FilterKey>(
    initialStatus && ["red", "yellow", "green", "closed", "all"].includes(initialStatus) ? initialStatus : "all",
  );
  const [showClosed, setShowClosed] = useState(initialStatus === "closed");
  const [query, setQuery] = useState("");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [eligibleIds, setEligibleIds] = useState<Set<number>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [data, eligible] = await Promise.all([
        api.listBatches({ include_closed: true }),
        api.listEligibleBatches(),
      ]);
      setBatches(data);
      setEligibleIds(new Set(eligible.map((item) => item.id)));
    } catch (err) {
      setError(normalizeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const status = searchParams.get("status") as FilterKey | null;
    if (status && ["red", "yellow", "green", "closed", "all"].includes(status)) {
      setFilter(status);
      if (status === "closed") setShowClosed(true);
    }
  }, [searchParams]);

  const counts = useMemo(() => {
    const result: Record<FilterKey, number> = { all: 0, red: 0, yellow: 0, green: 0, closed: 0 };
    for (const batch of batches) {
      if (batch.status !== "closed") result.all += 1;
      result[batch.status] += 1;
    }
    return result;
  }, [batches]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return batches.filter((batch) => {
      if (filter === "closed") {
        if (batch.status !== "closed") return false;
      } else if (filter === "all") {
        if (batch.status === "closed" && !showClosed) return false;
      } else if (batch.status !== filter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        batch.product.name,
        batch.product.brand,
        batch.product.barcode,
        batch.supplier.name,
        batch.code,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [batches, filter, query, showClosed]);

  const selectFilter = (next: FilterKey) => {
    setFilter(next);
    if (next === "closed") setShowClosed(true);
    if (next === "all") setSearchParams({}, { replace: true });
    else setSearchParams({ status: next }, { replace: true });
  };

  const filters: { key: FilterKey; label: string }[] = [
    { key: "all", label: t("batches.filterAll") },
    { key: "red", label: t("batches.filterRed") },
    { key: "yellow", label: t("batches.filterYellow") },
    { key: "green", label: t("batches.filterGreen") },
    { key: "closed", label: t("batches.filterClosed") },
  ];

  return (
    <div className="page-stack">
      <PageHeader
        title={t("batches.title")}
        subtitle={t("batches.subtitle")}
        actions={
          <button type="button" className="btn btn-primary" onClick={() => navigate("/add-batch")}>
            <PackagePlus size={19} aria-hidden /> {t("nav.addBatch")}
          </button>
        }
      />

      <div className="toolbar card">
        <div className="search-box">
          <Search size={19} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("batches.searchPlaceholder")}
            aria-label={t("common.search")}
          />
          {query && (
            <button type="button" className="search-clear" onClick={() => setQuery("")} aria-label={t("common.close")}>
              <X size={16} />
            </button>
          )}
        </div>
        <div className="filter-chips" role="tablist" aria-label={t("batches.statusLabel")}>
          {filters.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={filter === item.key}
              className={`filter-chip chip-${item.key} ${filter === item.key ? "active" : ""}`}
              onClick={() => selectFilter(item.key)}
            >
              {item.key !== "all" && <span className="chip-dot" aria-hidden />}
              {item.label}
              <span className="chip-count">{formatNumber(counts[item.key], lang)}</span>
            </button>
          ))}
        </div>
        {filter === "all" && (
          <label className="check-line">
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
            <span>{t("batches.showClosed")}</span>
          </label>
        )}
      </div>

      {loading && batches.length === 0 ? (
        <PageLoader />
      ) : error ? (
        <ErrorBanner message={t("batches.loadError")} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        batches.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={<Boxes size={34} />}
              title={t("batches.emptyTitle")}
              text={t("batches.emptyText")}
              action={
                <button type="button" className="btn btn-primary" onClick={() => navigate("/add-batch")}>
                  <ScanBarcode size={19} aria-hidden /> {t("batches.addFirst")}
                </button>
              }
            />
          </div>
        ) : (
          <div className="card">
            <EmptyState
              icon={<Search size={32} />}
              title={t("batches.emptyFilterTitle")}
              text={t("batches.emptyFilterText")}
              action={
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setQuery("");
                    selectFilter("all");
                  }}
                >
                  {t("batches.filterAll")}
                </button>
              }
            />
          </div>
        )
      ) : (
        <>
          <p className="result-count">{t("batches.count", { count: formatNumber(filtered.length, lang) })}</p>
          <div className="batch-grid">
            {filtered.map((batch) => {
              const initials = batch.product.name
                .split(" ")
                .slice(0, 2)
                .map((part) => part[0])
                .join("")
                .toUpperCase();
              const stockPercent = Math.max(
                0,
                Math.min(100, Math.round((batch.quantity_remaining / Math.max(1, batch.quantity_received)) * 100)),
              );
              const closed = batch.status === "closed";
              return (
                <article key={batch.id} className={`batch-card status-border-${batch.status} ${closed ? "is-closed" : ""}`}>
                  <div className="batch-card-top">
                    <div className={`product-thumb ${productTone(batch.id)}`}>
                      {batch.product.image_url ? (
                        <img src={batch.product.image_url} alt={t("batches.productImageAlt", { name: batch.product.name })} loading="lazy" />
                      ) : (
                        <span>{initials}</span>
                      )}
                    </div>
                    <div className="batch-title">
                      <div className="batch-title-row">
                        <h3>{batch.product.name}</h3>
                        <StatusPill status={batch.status} />
                      </div>
                      <p className="batch-sub">
                        {batch.product.is_food && (
                          <span className="food-tag batch-food-tag">{t("batches.foodBadge")}</span>
                        )}
                        {[batch.product.brand, batch.product.category].filter(Boolean).join(" · ") || t("common.product")}
                      </p>
                      <p className="batch-supplier">
                        <Store size={14} aria-hidden /> {batch.supplier.name} <span className="batch-code">· {batch.code}</span>
                      </p>
                    </div>
                  </div>

                  {!closed && (
                    <div className="batch-urgency-row">
                      <span className={`urgency-chip urgency-${batch.expiry_state === "expired" ? "red" : batch.expiry_state}`}>
                        <CalendarDays size={14} aria-hidden /> {daysLabel(batch, "expiry", t)}
                      </span>
                      {batch.return_state === "open" ? (
                        <span className={`urgency-chip urgency-${batch.return_urgency || "green"}`}>
                          <CalendarClock size={14} aria-hidden /> {t("batches.returnByLabel")}: {daysLabel(batch, "return", t)}
                        </span>
                      ) : (
                        <span className="urgency-chip urgency-closed">
                          <CalendarClock size={14} aria-hidden /> {t("batches.returnClosed")}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="batch-facts">
                    <div>
                      <span>{t("batches.expiryLabel")}</span>
                      <strong>{formatDate(batch.expiry_date, lang)}</strong>
                    </div>
                    <div>
                      <span>{t("batches.returnByLabel")}</span>
                      <strong>{formatDate(batch.return_deadline, lang)}</strong>
                    </div>
                    <div>
                      <span>{t("batches.stockLabel")}</span>
                      <strong>
                        {formatNumber(batch.quantity_remaining, lang)} <small>/ {formatNumber(batch.quantity_received, lang)}</small>
                      </strong>
                    </div>
                  </div>

                  <div className="stock-bar" aria-hidden>
                    <span className={`stock-fill fill-${batch.status}`} style={{ width: `${stockPercent}%` }} />
                  </div>

                  <div className="batch-refund-row">
                    <div>
                      <span>{t("batches.refundIfReturned")}</span>
                      <strong>{formatMoney(batch.expected_refund_remaining, lang)}</strong>
                    </div>
                    <div className="batch-rule-meta">
                      <span>
                        {batch.return_rule === "AFTER_EXPIRY"
                          ? t("batches.ruleAfter", { window: batch.return_window_days })
                          : t("batches.ruleBefore", { window: batch.return_window_days })}
                      </span>
                      <span>
                        {t("batches.refundPct", { pct: batch.refund_percentage })} · {t("batches.costEach", { amount: formatMoney(batch.cost_price, lang) })}
                      </span>
                    </div>
                  </div>

                  {!closed && (
                    <div className="batch-actions">
                      {eligibleIds.has(batch.id) && (
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() => navigate(`/donations?batch=${batch.id}`)}
                        >
                          <HandHeart size={16} aria-hidden /> {t("batches.donateAction")}
                        </button>
                      )}
                      {batch.is_returnable && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => navigate(`/returns?batch=${batch.id}`)}
                        >
                          <Truck size={16} aria-hidden /> {t("batches.returnAction")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => navigate(`/waste?batch=${batch.id}`)}
                      >
                        <Trash2 size={16} aria-hidden /> {t("batches.wasteAction")}
                      </button>
                      {!batch.is_returnable && (
                        <span className="closed-note">
                          <IndianRupee size={14} aria-hidden /> {t("batches.returnClosed")}
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
