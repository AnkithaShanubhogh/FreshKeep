import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  Check,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  Clock,
  PackageOpen,
  RefreshCw,
  ShieldCheck,
  Truck,
} from "lucide-react";
import { EmptyState, ErrorBanner, InlineNotice, PageHeader, PageLoader, Spinner, notifyAlertsChanged } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { formatDate, formatNumber } from "../lib/dates";
import type { AlertItem } from "../types";

function dueText(alert: AlertItem, t: ReturnType<typeof useI18n>["t"]): string {
  if (alert.days_left === 0) return t("alerts.dueToday");
  if (alert.days_left === 1) return t("alerts.dueTomorrow");
  if (alert.days_left > 1) return t("alerts.dueInDays", { n: alert.days_left });
  if (alert.days_left === -1) return t("alerts.duePastOne");
  return t("alerts.duePast", { n: Math.abs(alert.days_left) });
}

export default function AlertsPage() {
  const { user } = useAuth();
  const { t, lang, errorText } = useI18n();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const isOwner = user?.role === "owner";

  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listAlerts();
      setAlerts(data.alerts);
      setUnread(data.unread_count);
    } catch (err) {
      setError(normalizeError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(
    () => (tab === "unread" ? alerts.filter((alert) => !alert.is_read) : alerts),
    [alerts, tab],
  );

  async function markRead(alert: AlertItem) {
    if (alert.is_read || busyId !== null) return;
    setBusyId(alert.id);
    try {
      const result = await api.markAlertRead(alert.id);
      setAlerts((list) =>
        list.map((item) => (item.id === alert.id ? { ...item, is_read: true, read_at: new Date().toISOString() } : item)),
      );
      setUnread(result.unread_count);
      notifyAlertsChanged();
    } catch (err) {
      showToast(errorText(normalizeError(err)), "error");
      await load();
    } finally {
      setBusyId(null);
    }
  }

  async function markAllRead() {
    if (markingAll || unread === 0) return;
    setMarkingAll(true);
    try {
      await api.markAllAlertsRead();
      const now = new Date().toISOString();
      setAlerts((list) => list.map((item) => ({ ...item, is_read: true, read_at: item.read_at || now })));
      setUnread(0);
      notifyAlertsChanged();
      showToast(t("alerts.allRead"));
    } catch (err) {
      showToast(errorText(normalizeError(err)), "error");
    } finally {
      setMarkingAll(false);
    }
  }

  async function runCheck() {
    if (checking) return;
    setChecking(true);
    try {
      await api.runAlertCheck();
      const data = await api.listAlerts();
      setAlerts(data.alerts);
      setUnread(data.unread_count);
      notifyAlertsChanged();
      showToast(t("alerts.runCheckSuccess", { total: data.alerts.length }));
    } catch (err) {
      showToast(errorText(normalizeError(err)), "error");
    } finally {
      setChecking(false);
    }
  }

  if (loading && alerts.length === 0) return <PageLoader />;

  return (
    <div className="page-stack alerts-page">
      <PageHeader
        title={t("alerts.title")}
        subtitle={t("alerts.subtitle")}
        actions={
          <div className="header-btn-row">
            {unread > 0 && (
              <button type="button" className="btn btn-secondary" onClick={() => void markAllRead()} disabled={markingAll}>
                {markingAll ? <Spinner size={17} /> : <CheckCheck size={18} aria-hidden />} {t("alerts.markAllRead")}
              </button>
            )}
            {isOwner && (
              <button type="button" className="btn btn-primary" onClick={() => void runCheck()} disabled={checking}>
                {checking ? <Spinner size={17} /> : <RefreshCw size={17} aria-hidden />}
                {checking ? t("alerts.runningCheck") : t("alerts.runCheck")}
              </button>
            )}
          </div>
        }
      />

      {error && <ErrorBanner message={t("alerts.loadError")} onRetry={() => void load()} />}

      <div className="alerts-top-row">
        <div className="segmented-tabs segmented-tabs-inline" role="tablist" aria-label={t("alerts.title")}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "all"}
            className={`seg-tab ${tab === "all" ? "active" : ""}`}
            onClick={() => setTab("all")}
          >
            <Bell size={17} aria-hidden /> {t("alerts.all")}
            <span className="seg-count">{alerts.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "unread"}
            className={`seg-tab ${tab === "unread" ? "active" : ""}`}
            onClick={() => setTab("unread")}
          >
            <BellRing size={17} aria-hidden /> {t("alerts.unread")}
            <span className="seg-count seg-count-hot">{unread}</span>
          </button>
        </div>
        <p className="alerts-hint">
          <ShieldCheck size={16} aria-hidden /> {t("alerts.checkHint")}
        </p>
      </div>

      {visible.length === 0 ? (
        <div className="card">
          {tab === "unread" && alerts.length > 0 ? (
            <EmptyState icon={<BellOff size={34} />} title={t("alerts.emptyUnreadTitle")} text={t("alerts.emptyUnreadText")} />
          ) : (
            <EmptyState icon={<BellOff size={34} />} title={t("alerts.emptyTitle")} text={t("alerts.emptyText")} />
          )}
        </div>
      ) : (
        <div className="alert-list">
          {visible.map((alert) => {
            const urgent = alert.severity === "red";
            const isExpiry = alert.type === "expiry";
            const TypeIcon = isExpiry ? (alert.days_left < 0 ? CalendarClock : Clock) : Truck;
            return (
              <article key={alert.id} className={`alert-card sev-${alert.severity} ${alert.is_read ? "is-read" : "is-unread"}`}>
                <div className="alert-stripe" aria-hidden />
                <div className={`alert-icon ${urgent ? "alert-icon-red" : "alert-icon-yellow"}`}>
                  <TypeIcon size={22} aria-hidden />
                </div>
                <div className="alert-main">
                  <div className="alert-title-row">
                    <h3>{alert.product_name}</h3>
                    <span className={`severity-tag sev-tag-${alert.severity}`}>
                      {urgent ? <CircleAlert size={13} aria-hidden /> : <Bell size={13} aria-hidden />}
                      {urgent ? t("alerts.severityRed") : t("alerts.severityYellow")}
                    </span>
                    {!alert.is_read && <span className="unread-pill">{t("alerts.unread")}</span>}
                  </div>
                  <p className="alert-sub">
                    {isExpiry
                      ? alert.days_left < 0
                        ? t("alerts.expiryOverdue")
                        : t("alerts.expiryAlert")
                      : t("alerts.returnAlert")}
                    {" · "}
                    {alert.batch_code}
                    {alert.brand ? ` · ${alert.brand}` : ""} · {alert.supplier_name}
                  </p>
                  <div className="alert-meta-row">
                    <span className={`due-chip due-${alert.severity}`}>
                      <CalendarClock size={14} aria-hidden /> {dueText(alert, t)} · {formatDate(alert.due_date, lang)}
                    </span>
                    <span className="qty-chip">
                      <PackageOpen size={14} aria-hidden />{" "}
                      {alert.quantity_remaining === 1
                        ? t("alerts.qtyRemainingOne", { qty: formatNumber(alert.quantity_remaining, lang) })
                        : t("alerts.qtyRemaining", { qty: formatNumber(alert.quantity_remaining, lang) })}
                    </span>
                  </div>
                </div>
                <div className="alert-actions">
                  {!alert.is_read && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void markRead(alert)}
                      disabled={busyId === alert.id}
                    >
                      {busyId === alert.id ? <Spinner size={15} /> : <Check size={16} aria-hidden />} {t("alerts.markRead")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => navigate(`/batches?q=${encodeURIComponent(alert.batch_code)}`)}
                  >
                    {t("alerts.openBatch")} <ChevronRight size={16} aria-hidden />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {isOwner && (
        <InlineNotice tone="info">
          <ShieldCheck size={18} aria-hidden /> {t("alerts.checkHint")}
        </InlineNotice>
      )}
    </div>
  );
}
