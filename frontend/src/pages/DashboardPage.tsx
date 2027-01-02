import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  Bell,
  Boxes,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  HandHeart,
  IndianRupee,
  PackagePlus,
  ScanBarcode,
  Store,
  Trash2,
  TrendingDown,
  TrendingUp,
  Truck,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { formatMoney, formatNumber } from "../lib/dates";
import type { AlertItem, DashboardSummary } from "../types";
import { ErrorBanner, PageLoader, notifyAlertsChanged } from "../components/ui";

function greetingKey(): "dashboard.greetingMorning" | "dashboard.greetingAfternoon" | "dashboard.greetingEvening" {
  const hourText = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hour12: false }).format(new Date());
  const hour = Number(hourText);
  if (hour < 12) return "dashboard.greetingMorning";
  if (hour < 17) return "dashboard.greetingAfternoon";
  return "dashboard.greetingEvening";
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [summaryData, alertData] = await Promise.all([api.getDashboard(), api.listAlerts()]);
      setSummary(summaryData);
      setAlerts(alertData.alerts.slice(0, 3));
    } catch (err) {
      setError(normalizeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (alert: AlertItem) => {
    if (alert.is_read) return;
    try {
      await api.markAlertRead(alert.id);
      setAlerts((list) => list.map((a) => (a.id === alert.id ? { ...a, is_read: true, read_at: new Date().toISOString() } : a)));
      setSummary((s) => (s ? { ...s, unread_alerts: Math.max(0, s.unread_alerts - 1) } : s));
      notifyAlertsChanged();
    } catch {
      // non-critical
    }
  };

  if (loading && !summary) return <PageLoader />;
  if (error && !summary) return <ErrorBanner message={t("dashboard.loadError")} onRetry={() => void load()} />;
  if (!summary) return null;

  const isOwner = user?.role === "owner";
  const firstName = user?.full_name.split(" ")[0] || "";
  const net = summary.month_net ?? 0;

  const colorCards = [
    {
      key: "red" as const,
      count: summary.red,
      title: t("dashboard.redTitle"),
      sub: t("dashboard.redSub", { red: summary.thresholds.red_days }),
      icon: CircleAlert,
    },
    {
      key: "yellow" as const,
      count: summary.yellow,
      title: t("dashboard.yellowTitle"),
      sub: t("dashboard.yellowSub", { yellow: summary.thresholds.yellow_days }),
      icon: CalendarClock,
    },
    {
      key: "green" as const,
      count: summary.green,
      title: t("dashboard.greenTitle"),
      sub: t("dashboard.greenSub", { yellow: summary.thresholds.yellow_days }),
      icon: CheckCircle2,
    },
  ];

  return (
    <div className="page-stack dashboard-page">
      <div className="dash-greeting">
        <div>
          <h1>
            {t(greetingKey())}, {firstName} <span aria-hidden>👋</span>
          </h1>
          <p>{isOwner ? t("dashboard.subtitle") : t("dashboard.subtitleStaff")}</p>
        </div>
        {DEMO_TAG && <span className="demo-chip">{t("settings.demoBadge")}</span>}
      </div>

      <section className="hero-card">
        <div className="hero-card-glow" aria-hidden />
        <div className="hero-card-main">
          <span className="hero-card-label">
            <IndianRupee size={16} aria-hidden /> {t("dashboard.expectedRefund")}
          </span>
          <strong className="hero-card-amount">{formatMoney(summary.expected_refund_total, lang)}</strong>
          <p className="hero-card-hint">{t("dashboard.expectedRefundHint")}</p>
          <div className="hero-card-actions">
            <Link to="/add-batch" className="btn btn-white">
              <ScanBarcode size={19} aria-hidden /> {t("dashboard.addBatch")}
            </Link>
            <Link to="/returns" className="btn btn-glass">
              <Truck size={19} aria-hidden /> {t("dashboard.prepareReturn")}
            </Link>
          </div>
        </div>
        <div className="hero-card-mini">
          <Link to="/batches" className="mini-stat">
            <Boxes size={18} aria-hidden />
            <span>
              <strong>{formatNumber(summary.active_batches, lang)}</strong>
              {t("dashboard.activeBatches")}
            </span>
          </Link>
          <Link to="/returns" className="mini-stat">
            <Truck size={18} aria-hidden />
            <span>
              <strong>{formatNumber(summary.returnable_batches, lang)}</strong>
              {t("dashboard.returnable")}
            </span>
          </Link>
          <Link to="/returns" className="mini-stat">
            <CalendarClock size={18} aria-hidden />
            <span>
              <strong>{formatNumber(summary.open_returns, lang)}</strong>
              {t("dashboard.openReturns")}
            </span>
          </Link>
        </div>
      </section>

      <section className="color-grid" aria-label={t("batches.statusLabel")}>
        {colorCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              type="button"
              className={`color-card color-${card.key}`}
              onClick={() => navigate(`/batches?status=${card.key}`)}
            >
              <span className="color-card-icon">
                <Icon size={22} aria-hidden />
              </span>
              <span className="color-card-body">
                <span className="color-card-count">{formatNumber(card.count, lang)}</span>
                <strong>{card.title}</strong>
                <small>{card.sub}</small>
              </span>
              <ChevronRight size={20} className="color-card-arrow" aria-hidden />
            </button>
          );
        })}
      </section>

      {isOwner && summary.month && (
        <section className="month-strip card">
          <div className="section-heading">
            <div>
              <h2>{t("dashboard.thisMonth")}</h2>
              <p>{t("app.tagline")}</p>
            </div>
            <Link to="/reports" className="btn btn-ghost btn-sm">
              {t("dashboard.viewReports")} <ArrowRight size={16} aria-hidden />
            </Link>
          </div>
          <div className="month-strip-grid">
            <div className="month-stat stat-recovered">
              <span className="month-stat-icon">
                <TrendingUp size={20} aria-hidden />
              </span>
              <div>
                <small>{t("dashboard.recovered")}</small>
                <strong>{formatMoney(summary.month_recovered ?? 0, lang)}</strong>
              </div>
            </div>
            <div className="month-stat stat-lost">
              <span className="month-stat-icon">
                <TrendingDown size={20} aria-hidden />
              </span>
              <div>
                <small>{t("dashboard.lost")}</small>
                <strong>{formatMoney(summary.month_lost ?? 0, lang)}</strong>
              </div>
            </div>
            <div className={`month-stat ${net >= 0 ? "stat-net-positive" : "stat-net-negative"}`}>
              <span className="month-stat-icon">
                <BarChart3 size={20} aria-hidden />
              </span>
              <div>
                <small>{t("dashboard.net")}</small>
                <strong>{formatMoney(net, lang)}</strong>
              </div>
            </div>
            <div className="month-stat stat-donated">
              <span className="month-stat-icon">
                <HandHeart size={20} aria-hidden />
                {(summary.month_donated_count ?? 0) > 0 && (
                  <span className="month-stat-count">
                    {formatNumber(summary.month_donated_count ?? 0, lang)}
                  </span>
                )}
              </span>
              <div>
                <small>{t("dashboard.donated")}</small>
                <strong>{formatMoney(summary.month_donated_value ?? 0, lang)}</strong>
                <span className="month-stat-note">
                  {t("dashboard.donatedItems", {
                    count: formatNumber(summary.month_donated_units ?? 0, lang),
                  })}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      <div className="dash-columns">
        <section className="card quick-card">
          <div className="section-heading">
            <h2>{t("dashboard.quickActions")}</h2>
          </div>
          <div className="quick-grid">
            <Link to="/add-batch" className="quick-action qa-purple">
              <span className="quick-icon">
                <PackagePlus size={22} aria-hidden />
              </span>
              <span>{t("dashboard.addBatch")}</span>
            </Link>
            <Link to="/returns" className="quick-action qa-blue">
              <span className="quick-icon">
                <Truck size={22} aria-hidden />
              </span>
              <span>{t("dashboard.prepareReturn")}</span>
            </Link>
            <Link to="/donations" className="quick-action qa-teal">
              <span className="quick-icon">
                <HandHeart size={22} aria-hidden />
              </span>
              <span>{t("dashboard.donate")}</span>
            </Link>
            <Link to="/waste" className="quick-action qa-orange">
              <span className="quick-icon">
                <Trash2 size={22} aria-hidden />
              </span>
              <span>{t("dashboard.logWaste")}</span>
            </Link>
            {isOwner && (
              <>
                <Link to="/reports" className="quick-action qa-green">
                  <span className="quick-icon">
                    <BarChart3 size={22} aria-hidden />
                  </span>
                  <span>{t("dashboard.viewReports")}</span>
                </Link>
                <Link to="/suppliers" className="quick-action qa-pink">
                  <span className="quick-icon">
                    <Store size={22} aria-hidden />
                  </span>
                  <span>{t("dashboard.manageSuppliers")}</span>
                </Link>
              </>
            )}
          </div>
        </section>

        <section className="card alerts-preview">
          <div className="section-heading">
            <h2>
              {t("dashboard.alertsTitle")}
              {summary.unread_alerts > 0 && <span className="count-bubble">{summary.unread_alerts}</span>}
            </h2>
            <Link to="/alerts" className="btn btn-ghost btn-sm">
              {t("dashboard.viewAllAlerts")} <ArrowRight size={16} aria-hidden />
            </Link>
          </div>
          {alerts.length === 0 ? (
            <div className="alerts-empty">
              <CheckCircle2 size={28} aria-hidden />
              <p>{t("dashboard.noAlerts")}</p>
            </div>
          ) : (
            <ul className="preview-alert-list">
              {alerts.map((alert) => {
                const urgent = alert.severity === "red";
                const dueText =
                  alert.days_left === 0
                    ? t("alerts.dueToday")
                    : alert.days_left === 1
                      ? t("alerts.dueTomorrow")
                      : alert.days_left > 1
                        ? t("alerts.dueInDays", { n: alert.days_left })
                        : alert.days_left === -1
                          ? t("alerts.duePastOne")
                          : t("alerts.duePast", { n: Math.abs(alert.days_left) });
                return (
                  <li key={alert.id}>
                    <button
                      type="button"
                      className={`preview-alert ${urgent ? "is-red" : "is-yellow"} ${alert.is_read ? "is-read" : ""}`}
                      onClick={() => {
                        void markRead(alert);
                        navigate("/alerts");
                      }}
                    >
                      <span className="preview-alert-icon">
                        <Bell size={17} aria-hidden />
                      </span>
                      <span className="preview-alert-text">
                        <strong>{alert.product_name}</strong>
                        <small>
                          {alert.type === "expiry" ? t("alerts.expiryAlert") : t("alerts.returnAlert")} · {dueText}
                        </small>
                      </span>
                      {!alert.is_read && <span className="unread-dot" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

const DEMO_TAG = import.meta.env.VITE_DEMO_MODE === "true";
