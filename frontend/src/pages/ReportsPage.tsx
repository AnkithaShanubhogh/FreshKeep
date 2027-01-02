import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  FileText,
  HandHeart,
  Lock,
  PackageCheck,
  Scale,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { UNIT_KEY } from "../components/DonationBits";
import { EmptyState, ErrorBanner, PageHeader, PageLoader } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { currentMonthKey, formatDate, formatDateTime, formatMoney, formatMonth, formatNumber, roundMoney } from "../lib/dates";
import type { MonthlyReport, WasteType } from "../types";

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

const WASTE_TYPES: { key: WasteType; labelKey: "reports.wasteTypeExpired" | "reports.wasteTypeDamaged" | "reports.wasteTypeSurplus"; tone: string }[] = [
  { key: "expired", labelKey: "reports.wasteTypeExpired", tone: "red" },
  { key: "damaged", labelKey: "reports.wasteTypeDamaged", tone: "amber" },
  { key: "surplus", labelKey: "reports.wasteTypeSurplus", tone: "blue" },
];

export default function ReportsPage() {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const isOwner = user?.role === "owner";
  const [month, setMonth] = useState(currentMonthKey());
  const [report, setReport] = useState<MonthlyReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (selectedMonth: string) => {
      if (!isOwner) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const data = await api.getReport(selectedMonth);
        setReport(data);
      } catch (err) {
        setError(normalizeError(err));
      } finally {
        setLoading(false);
      }
    },
    [isOwner],
  );

  useEffect(() => {
    void load(month);
  }, [load, month]);

  const comparisonMax = useMemo(() => {
    if (!report) return 1;
    return Math.max(report.recovered, report.lost, 1);
  }, [report]);

  if (!isOwner) {
    return (
      <div className="page-stack">
        <PageHeader title={t("reports.title")} subtitle={t("reports.subtitle")} />
        <div className="card">
          <EmptyState icon={<Lock size={32} />} title={t("reports.ownerOnly")} text={t("settings.accessDenied")} />
        </div>
      </div>
    );
  }

  const net = report?.net ?? 0;
  const variance = report?.variance ?? 0;

  return (
    <div className="page-stack reports-page">
      <PageHeader title={t("reports.title")} subtitle={t("reports.subtitle")} />

      <div className="card month-picker-card">
        <div className="month-picker">
          <button type="button" className="icon-btn icon-btn-soft" onClick={() => setMonth((m) => shiftMonth(m, -1))} aria-label={t("common.back")}>
            <ChevronLeft size={20} />
          </button>
          <div className="month-picker-label">
            <CalendarDays size={19} aria-hidden />
            <div>
              <small>{t("reports.monthLabel")}</small>
              <strong>{formatMonth(month, lang)}</strong>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn-soft"
            onClick={() => setMonth((m) => shiftMonth(m, 1))}
            aria-label={t("common.next")}
            disabled={month >= currentMonthKey()}
          >
            <ChevronRight size={20} />
          </button>
        </div>
        <input
          type="month"
          className="month-input"
          value={month}
          max={currentMonthKey()}
          onChange={(e) => e.target.value && setMonth(e.target.value)}
          aria-label={t("reports.monthLabel")}
        />
      </div>

      {loading && !report ? (
        <PageLoader />
      ) : error ? (
        <ErrorBanner message={t("reports.loadError")} onRetry={() => void load(month)} />
      ) : report ? (
        <>
          {loading && (
            <div className="inline-loading" role="status">
              {t("common.loading")}
            </div>
          )}

          <section className="report-summary-grid">
            <div className="report-stat report-recovered">
              <span className="report-stat-icon">
                <TrendingUp size={23} aria-hidden />
              </span>
              <small>{t("reports.recovered")}</small>
              <strong>{formatMoney(report.recovered, lang)}</strong>
              <span>{t("reports.recoveredHint")}</span>
            </div>
            <div className="report-stat report-lost">
              <span className="report-stat-icon">
                <TrendingDown size={23} aria-hidden />
              </span>
              <small>{t("reports.lost")}</small>
              <strong>{formatMoney(report.lost, lang)}</strong>
              <span>{t("reports.lostHint")}</span>
            </div>
            <div className={`report-stat report-net ${net >= 0 ? "is-positive" : "is-negative"}`}>
              <span className="report-stat-icon">
                <Scale size={23} aria-hidden />
              </span>
              <small>{t("reports.net")}</small>
              <strong>{formatMoney(net, lang)}</strong>
              <span>{net > 0 ? t("reports.netPositive") : net < 0 ? t("reports.netNegative") : t("reports.netZero")}</span>
            </div>
          </section>

          <section className="report-mini-grid">
            <div className="mini-report-card">
              <span className="mini-report-icon icon-purple">
                <CircleDollarSign size={20} aria-hidden />
              </span>
              <div>
                <small>{t("reports.expectedRefunded")}</small>
                <strong>{formatMoney(report.expected_refunded, lang)}</strong>
              </div>
            </div>
            <div className="mini-report-card">
              <span className={`mini-report-icon ${variance < 0 ? "icon-orange" : "icon-green"}`}>
                {variance < 0 ? <ArrowDownRight size={20} aria-hidden /> : <ArrowUpRight size={20} aria-hidden />}
              </span>
              <div>
                <small>{t("reports.variance")}</small>
                <strong className={variance < 0 ? "text-negative" : "text-positive"}>
                  {variance > 0 ? "+" : ""}
                  {formatMoney(variance, lang)}
                </strong>
              </div>
            </div>
            <div className="mini-report-card">
              <span className="mini-report-icon icon-teal">
                <FileText size={20} aria-hidden />
              </span>
              <div>
                <small>{t("reports.refundedCount")}</small>
                <strong>{formatNumber(report.refunded_count, lang)}</strong>
              </div>
            </div>
            <div className="mini-report-card">
              <span className="mini-report-icon icon-orange">
                <Trash2 size={20} aria-hidden />
              </span>
              <div>
                <small>{t("reports.wasteCount")}</small>
                <strong>{formatNumber(report.waste_count, lang)}</strong>
              </div>
            </div>
          </section>

          <section className="card report-donated-card">
            <div className="section-heading">
              <div>
                <h2>{t("reports.donatedTitle")}</h2>
                <p>{t("reports.donatedHint")}</p>
              </div>
              <span className="donated-value-pill">
                <HandHeart size={15} aria-hidden /> {formatMoney(report.donated_value, lang)}
              </span>
            </div>
            <div className="report-mini-grid donated-mini-grid">
              <div className="mini-report-card">
                <span className="mini-report-icon icon-green">
                  <HandHeart size={20} aria-hidden />
                </span>
                <div>
                  <small>{t("reports.donatedCount")}</small>
                  <strong>{formatNumber(report.donated_count, lang)}</strong>
                </div>
              </div>
              <div className="mini-report-card">
                <span className="mini-report-icon icon-teal">
                  <PackageCheck size={20} aria-hidden />
                </span>
                <div>
                  <small>{t("reports.donatedUnits")}</small>
                  <strong>{formatNumber(report.donated_units, lang)}</strong>
                </div>
              </div>
              <div className="mini-report-card">
                <span className="mini-report-icon icon-purple">
                  <CircleDollarSign size={20} aria-hidden />
                </span>
                <div>
                  <small>{t("reports.donatedTitle")}</small>
                  <strong>{formatMoney(report.donated_value, lang)}</strong>
                </div>
              </div>
            </div>
          </section>

          <div className="report-columns">
            <section className="card comparison-card">
              <div className="section-heading">
                <h2>{t("reports.comparisonTitle")}</h2>
                <span className="period-chip">
                  {formatDate(report.period_start, lang)} – {formatDate(shiftDay(report.period_end), lang)}
                </span>
              </div>
              <div className="bar-chart" role="img" aria-label={t("reports.comparisonTitle")}>
                <div className="bar-row">
                  <span className="bar-label">{t("reports.recovered")}</span>
                  <div className="bar-track">
                    <div className="bar-fill bar-recovered" style={{ width: `${Math.max(report.recovered > 0 ? 4 : 0, (report.recovered / comparisonMax) * 100)}%` }} />
                  </div>
                  <strong className="bar-value">{formatMoney(report.recovered, lang)}</strong>
                </div>
                <div className="bar-row">
                  <span className="bar-label">{t("reports.lost")}</span>
                  <div className="bar-track">
                    <div className="bar-fill bar-lost" style={{ width: `${Math.max(report.lost > 0 ? 4 : 0, (report.lost / comparisonMax) * 100)}%` }} />
                  </div>
                  <strong className="bar-value">{formatMoney(report.lost, lang)}</strong>
                </div>
              </div>
              <div className={`net-callout ${net >= 0 ? "positive" : "negative"}`}>
                {net >= 0 ? <TrendingUp size={20} aria-hidden /> : <TrendingDown size={20} aria-hidden />}
                <div>
                  <small>{t("reports.net")}</small>
                  <strong>{formatMoney(net, lang)}</strong>
                </div>
              </div>
            </section>

            <section className="card waste-breakdown-card">
              <div className="section-heading">
                <h2>{t("reports.wasteTitle")}</h2>
              </div>
              <div className="waste-breakdown-list">
                {WASTE_TYPES.map((type) => {
                  const amount = report.waste_by_type[type.key] || 0;
                  const pct = report.lost > 0 ? Math.round((amount / report.lost) * 100) : 0;
                  return (
                    <div key={type.key} className="waste-breakdown-row">
                      <div className="wb-head">
                        <span className={`wb-dot wb-${type.tone}`} aria-hidden />
                        <span>{t(type.labelKey)}</span>
                        <small>{pct}%</small>
                        <strong>{formatMoney(amount, lang)}</strong>
                      </div>
                      <div className="wb-track">
                        <div className={`wb-fill wb-${type.tone}`} style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          <div className="report-columns">
            <section className="card report-list-card">
              <div className="section-heading">
                <h2>
                  {t("reports.refundedTitle")} <span className="count-bubble">{report.refunded_count}</span>
                </h2>
              </div>
              {report.refunded_returns.length === 0 ? (
                <EmptyState icon={<CircleDollarSign size={30} />} title={t("reports.noRefunds")} />
              ) : (
                <ul className="report-refund-list">
                  {report.refunded_returns.map((ret) => {
                    const diff = roundMoney((ret.actual_refund_amount ?? 0) - ret.expected_refund);
                    return (
                      <li key={ret.id}>
                        <div className="rr-top">
                          <div>
                            <strong>{ret.supplier.name}</strong>
                            <span>
                              {ret.code} · {t("returns.unitsCount", { count: ret.total_units })} · {t("common.items")}: {ret.items.map((i) => i.product_name).join(", ")}
                            </span>
                          </div>
                          <strong className="rr-actual">{formatMoney(ret.actual_refund_amount ?? 0, lang)}</strong>
                        </div>
                        <div className="rr-meta">
                          <span>
                            {t("reports.expected")}: {formatMoney(ret.expected_refund, lang)}
                          </span>
                          <span className={diff < 0 ? "text-negative" : "text-positive"}>
                            {t("reports.difference")}: {diff > 0 ? "+" : ""}
                            {formatMoney(diff, lang)}
                          </span>
                          <span>
                            {t("reports.refundedOn")}: {formatDateTime(ret.refunded_at, lang)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            <section className="card report-list-card">
              <div className="section-heading">
                <h2>
                  {t("waste.title")} <span className="count-bubble">{report.waste_count}</span>
                </h2>
              </div>
              {report.waste_logs.length === 0 ? (
                <EmptyState icon={<Trash2 size={30} />} title={t("reports.noWaste")} />
              ) : (
                <ul className="report-waste-list">
                  {report.waste_logs.map((log) => (
                    <li key={log.id}>
                      <div>
                        <strong>{log.product_name}</strong>
                        <span>
                          {log.batch_code} · {formatNumber(log.quantity, lang)} × {formatMoney(log.unit_cost, lang)} · {formatDate(log.created_at.slice(0, 10), lang)}
                        </span>
                        {log.note && <small>{log.note}</small>}
                      </div>
                      <strong className="text-negative">−{formatMoney(log.loss_amount, lang)}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="card report-list-card report-donations-card">
            <div className="section-heading">
              <h2>
                {t("reports.donatedListTitle")} <span className="count-bubble">{report.donated_count}</span>
              </h2>
            </div>
            {report.donations.length === 0 ? (
              <EmptyState icon={<HandHeart size={30} />} title={t("reports.noDonations")} />
            ) : (
              <ul className="report-donation-list">
                {report.donations.map((donation) => (
                  <li key={donation.id}>
                    <div>
                      <strong>{donation.food_name}</strong>
                      <span>
                        {donation.code} · {t("reports.donatedTo", { ngo: donation.ngo.name })} ·{" "}
                        {formatNumber(donation.quantity, lang)} {t(UNIT_KEY[donation.unit])}
                      </span>
                      {donation.completed_at && <small>{formatDateTime(donation.completed_at, lang)}</small>}
                    </div>
                    {donation.estimated_value != null && (
                      <strong className="text-positive">{formatMoney(donation.estimated_value, lang)}</strong>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

function shiftDay(dateOnly: string): string {
  const [y, m, d] = dateOnly.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}
