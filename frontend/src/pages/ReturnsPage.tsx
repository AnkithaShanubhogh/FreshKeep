import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleDollarSign,
  Clock,
  FileCheck2,
  IndianRupee,
  PackageCheck,
  PartyPopper,
  Phone,
  ReceiptText,
  Send,
  Store,
  Truck,
  Undo2,
  XCircle,
} from "lucide-react";
import { ConfirmDialog, EmptyState, ErrorBanner, InlineNotice, Modal, PageHeader, PageLoader, Spinner, StatusPill, notifyAlertsChanged } from "../components/ui";
import { useToast } from "../contexts/ToastContext";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { formatDate, formatDateTime, formatMoney, formatNumber, roundMoney } from "../lib/dates";
import type { ReturnStatus, ReturnableGroup, SupplierReturn } from "../types";

type Tab = "returnable" | "history";
type HistoryFilter = "all" | ReturnStatus;

const RETURN_STATUS_ICON: Record<ReturnStatus, typeof Truck> = {
  draft: PackageCheck,
  sent: Send,
  refunded: CheckCircle2,
  cancelled: XCircle,
};

export default function ReturnsPage() {
  const { t, lang, errorText } = useI18n();
  const { user } = useAuth();
  const { showToast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightBatch = Number(searchParams.get("batch")) || null;

  const [tab, setTab] = useState<Tab>(searchParams.get("tab") === "history" ? "history" : "returnable");
  const [groups, setGroups] = useState<ReturnableGroup[]>([]);
  const [returns, setReturns] = useState<SupplierReturn[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selection, setSelection] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [expandedSuppliers, setExpandedSuppliers] = useState<Record<number, boolean>>({});

  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>("all");
  const [successReturn, setSuccessReturn] = useState<SupplierReturn | null>(null);
  const [sendTarget, setSendTarget] = useState<SupplierReturn | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SupplierReturn | null>(null);
  const [refundTarget, setRefundTarget] = useState<SupplierReturn | null>(null);
  const [refundAmount, setRefundAmount] = useState("");
  const [refundNote, setRefundNote] = useState("");
  const [refundError, setRefundError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const highlightRef = useRef<HTMLDivElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [groupData, returnData] = await Promise.all([api.listReturnable(), api.listReturns()]);
      setGroups(groupData);
      setReturns(returnData);
      return groupData;
    } catch (err) {
      setError(normalizeError(err));
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load().then((groupData) => {
      const target = Number(new URLSearchParams(window.location.search).get("batch")) || null;
      if (!target) return;
      for (const group of groupData) {
        const batch = group.batches.find((b) => b.id === target);
        if (batch) {
          setSelection((prev) => ({ ...prev, [batch.id]: String(batch.quantity_remaining) }));
          setExpandedSuppliers((prev) => ({ ...prev, [group.supplier.id]: true }));
          setTab("returnable");
          window.setTimeout(() => highlightRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 150);
          break;
        }
      }
    });
  }, [load]);

  // A batch pre-selected from the Batches page should only be selected once.
  useEffect(() => {
    if (highlightBatch && tab === "returnable") {
      const next = new URLSearchParams(searchParams);
      next.delete("batch");
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const batchLookup = useMemo(() => {
    const map = new Map<number, { group: ReturnableGroup; batch: ReturnableGroup["batches"][number] }>();
    for (const group of groups) {
      for (const batch of group.batches) map.set(batch.id, { group, batch });
    }
    return map;
  }, [groups]);

  function toggleBatch(batchId: number, maxQty: number) {
    setFormError(null);
    setSelection((prev) => {
      const next = { ...prev };
      if (next[batchId] !== undefined) delete next[batchId];
      else next[batchId] = String(maxQty);
      return next;
    });
  }

  function setQty(batchId: number, value: string) {
    setFormError(null);
    setSelection((prev) => (prev[batchId] === undefined ? prev : { ...prev, [batchId]: value }));
  }

  function selectAllInGroup(group: ReturnableGroup) {
    setFormError(null);
    setSelection((prev) => {
      const next = { ...prev };
      for (const batch of group.batches) next[batch.id] = String(batch.quantity_remaining);
      return next;
    });
  }

  function clearGroup(group: ReturnableGroup) {
    setSelection((prev) => {
      const next = { ...prev };
      for (const batch of group.batches) delete next[batch.id];
      return next;
    });
  }

  const selectedBySupplier = useMemo(() => {
    const map = new Map<number, { batchId: number; quantity: number }[]>();
    for (const [idText, qtyText] of Object.entries(selection)) {
      const batchId = Number(idText);
      const qty = Number(qtyText);
      const found = batchLookup.get(batchId);
      if (!found) continue;
      const list = map.get(found.group.supplier.id) || [];
      list.push({ batchId, quantity: qty });
      map.set(found.group.supplier.id, list);
    }
    return map;
  }, [selection, batchLookup]);

  const selectedSummary = useMemo(() => {
    let units = 0;
    let batches = 0;
    let total = 0;
    for (const [idText, qtyText] of Object.entries(selection)) {
      const qty = Number(qtyText);
      const found = batchLookup.get(Number(idText));
      if (!found || !Number.isFinite(qty) || qty <= 0) continue;
      batches += 1;
      units += qty;
      total += roundMoney((qty * found.batch.cost_price * found.batch.refund_percentage) / 100);
    }
    return { batches, units, total: roundMoney(total) };
  }, [selection, batchLookup]);

  const selectionSupplierIds = useMemo(() => new Set(selectedBySupplier.keys()), [selectedBySupplier]);

  function batchLineExpected(batchId: number): number {
    const found = batchLookup.get(batchId);
    const qty = Number(selection[batchId]);
    if (!found || !Number.isFinite(qty)) return 0;
    return roundMoney((qty * found.batch.cost_price * found.batch.refund_percentage) / 100);
  }

  async function handlePrepare() {
    if (preparing) return;
    if (Object.keys(selection).length === 0) {
      setFormError(t("returns.selectAtLeastOne"));
      return;
    }
    if (selectionSupplierIds.size > 1) {
      setFormError(t("errors.BATCH_SUPPLIER_MISMATCH"));
      return;
    }
    const items: { batch_id: number; quantity: number }[] = [];
    for (const [idText, qtyText] of Object.entries(selection)) {
      const batchId = Number(idText);
      const qty = Number(qtyText);
      const found = batchLookup.get(batchId);
      if (!found || !Number.isInteger(qty) || qty < 1 || qty > found.batch.quantity_remaining) {
        setFormError(t("returns.qtyInvalid"));
        return;
      }
      items.push({ batch_id: batchId, quantity: qty });
    }
    const supplierId = [...selectionSupplierIds][0];
    setPreparing(true);
    setFormError(null);
    try {
      const created = await api.createReturn({ supplier_id: supplierId, items, notes: notes.trim() || null });
      setSuccessReturn(created);
      setSelection({});
      setNotes("");
      notifyAlertsChanged();
      await load();
    } catch (err) {
      setFormError(errorText(normalizeError(err)));
    } finally {
      setPreparing(false);
    }
  }

  async function confirmSend() {
    if (!sendTarget || actionBusy) return;
    setActionBusy(true);
    try {
      await api.updateReturn(sendTarget.id, { action: "send" });
      setSendTarget(null);
      await load();
      showToast(t("returns.statusSent"));
    } catch (err) {
      showToast(errorText(normalizeError(err)), "error");
      setSendTarget(null);
      await load();
    } finally {
      setActionBusy(false);
    }
  }

  async function confirmCancel() {
    if (!cancelTarget || actionBusy) return;
    setActionBusy(true);
    try {
      await api.updateReturn(cancelTarget.id, { action: "cancel" });
      setCancelTarget(null);
      await load();
      notifyAlertsChanged();
      showToast(t("returns.statusCancelled"));
    } catch (err) {
      showToast(errorText(normalizeError(err)), "error");
      setCancelTarget(null);
      await load();
    } finally {
      setActionBusy(false);
    }
  }

  function openRefund(target: SupplierReturn) {
    setRefundTarget(target);
    setRefundAmount(target.expected_refund.toFixed(2));
    setRefundNote(target.notes || "");
    setRefundError(null);
  }

  async function confirmRefund() {
    if (!refundTarget || actionBusy) return;
    const amount = Number(refundAmount);
    if (refundAmount.trim() === "" || !Number.isFinite(amount) || amount < 0) {
      setRefundError(t("returns.actualAmountError"));
      return;
    }
    setActionBusy(true);
    setRefundError(null);
    try {
      await api.updateReturn(refundTarget.id, {
        action: "refund",
        actual_refund_amount: roundMoney(amount),
        notes: refundNote.trim() || null,
      });
      setRefundTarget(null);
      await load();
      showToast(t("returns.statusRefunded"));
    } catch (err) {
      setRefundError(errorText(normalizeError(err)));
    } finally {
      setActionBusy(false);
    }
  }

  const historyCounts = useMemo(() => {
    const counts: Record<HistoryFilter, number> = { all: returns.length, draft: 0, sent: 0, refunded: 0, cancelled: 0 };
    for (const item of returns) counts[item.status] += 1;
    return counts;
  }, [returns]);

  const filteredReturns = useMemo(
    () => returns.filter((item) => historyFilter === "all" || item.status === historyFilter),
    [returns, historyFilter],
  );

  if (loading && groups.length === 0 && returns.length === 0) return <PageLoader />;

  const returnableCount = groups.reduce((sum, group) => sum + group.batches.length, 0);

  return (
    <div className="page-stack returns-page">
      <PageHeader title={t("returns.title")} subtitle={t("returns.subtitle")} />

      <div className="segmented-tabs" role="tablist" aria-label={t("returns.title")}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "returnable"}
          className={`seg-tab ${tab === "returnable" ? "active" : ""}`}
          onClick={() => setTab("returnable")}
        >
          <Truck size={18} aria-hidden /> {t("returns.tabReturnable")}
          <span className="seg-count">{returnableCount}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "history"}
          className={`seg-tab ${tab === "history" ? "active" : ""}`}
          onClick={() => setTab("history")}
        >
          <ReceiptText size={18} aria-hidden /> {t("returns.tabHistory")}
          <span className="seg-count">{returns.filter((r) => r.status === "draft" || r.status === "sent").length}</span>
        </button>
      </div>

      {error && <ErrorBanner message={t("returns.loadError")} onRetry={() => void load()} />}

      {tab === "returnable" && (
        <>
          {groups.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<PackageCheck size={34} />}
                title={t("returns.noReturnable")}
                text={t("returns.noReturnableHint")}
              />
            </div>
          ) : (
            <>
              <p className="result-count">{t("returns.fefoNote")}</p>
              <div className="return-groups">
                {groups.map((group) => {
                  const supplierSelected = selectedBySupplier.get(group.supplier.id) || [];
                  const expanded = expandedSuppliers[group.supplier.id] ?? true;
                  return (
                    <section key={group.supplier.id} className={`card return-group ${supplierSelected.length > 0 ? "has-selection" : ""}`}>
                      <div className="return-group-head">
                        <div className="return-supplier">
                          <span className="supplier-avatar">{group.supplier.name.slice(0, 2).toUpperCase()}</span>
                          <div>
                            <h2>{group.supplier.name}</h2>
                            <p>
                              {group.supplier.phone && (
                                <>
                                  <Phone size={13} aria-hidden /> {group.supplier.phone} ·{" "}
                                </>
                              )}
                              {t("returns.supplierCardMeta", { batches: group.batches.length, units: group.total_units })}
                            </p>
                            <span className="rule-badge">
                              {group.supplier.return_rule === "AFTER_EXPIRY"
                                ? t("batches.ruleAfter", { window: group.supplier.return_window_days })
                                : t("batches.ruleBefore", { window: group.supplier.return_window_days })}
                              {" · "}
                              {t("batches.refundPct", { pct: group.supplier.refund_percentage })}
                            </span>
                          </div>
                        </div>
                        <div className="return-group-side">
                          <div className="cashback-callout">
                            <span>{t("returns.cashbackAvailable")}</span>
                            <strong>{formatMoney(group.expected_refund_total, lang)}</strong>
                          </div>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setExpandedSuppliers((prev) => ({ ...prev, [group.supplier.id]: !expanded }))}
                            aria-expanded={expanded}
                          >
                            {expanded ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
                            {expanded ? t("common.close") : t("common.edit")}
                          </button>
                        </div>
                      </div>

                      {expanded && (
                        <>
                          <div className="return-group-tools">
                            <span className="selected-pill">
                              {t("returns.selectedSummary", { batches: supplierSelected.length, units: supplierSelected.reduce((s, i) => s + (Number.isFinite(i.quantity) ? i.quantity : 0), 0) })}
                            </span>
                            <div className="return-group-tool-btns">
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => selectAllInGroup(group)}>
                                {t("returns.selectAll")}
                              </button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => clearGroup(group)} disabled={supplierSelected.length === 0}>
                                {t("returns.clearSelection")}
                              </button>
                            </div>
                          </div>

                          <div className="return-batch-list">
                            {group.batches.map((batch) => {
                              const selected = selection[batch.id] !== undefined;
                              const qtyText = selection[batch.id] ?? "";
                              const qtyNumber = Number(qtyText);
                              const invalid = selected && (!Number.isInteger(qtyNumber) || qtyNumber < 1 || qtyNumber > batch.quantity_remaining);
                              const isHighlighted = highlightBatch === batch.id;
                              return (
                                <div
                                  key={batch.id}
                                  ref={isHighlighted ? highlightRef : undefined}
                                  className={`return-batch-row ${selected ? "selected" : ""} ${invalid ? "invalid" : ""} ${isHighlighted ? "highlighted" : ""}`}
                                >
                                  <label className="return-check">
                                    <input
                                      type="checkbox"
                                      checked={selected}
                                      onChange={() => toggleBatch(batch.id, batch.quantity_remaining)}
                                      aria-label={batch.product.name}
                                    />
                                    <span className="custom-check" aria-hidden>
                                      <CheckCircle2 size={16} />
                                    </span>
                                  </label>

                                  <div className="return-batch-info">
                                    <div className="return-batch-title">
                                      <strong>{batch.product.name}</strong>
                                      <StatusPill status={batch.status} size="sm" />
                                    </div>
                                    <span className="return-batch-meta">
                                      {batch.code}
                                      {batch.product.brand ? ` · ${batch.product.brand}` : ""} · {t("batches.refundPct", { pct: batch.refund_percentage })}
                                    </span>
                                    <div className="return-batch-dates">
                                      <span>
                                        <CalendarClock size={14} aria-hidden /> {t("batches.expiryLabel")}: {formatDate(batch.expiry_date, lang)}
                                      </span>
                                      <span className={batch.days_to_return <= 3 ? "date-urgent" : ""}>
                                        <Clock size={14} aria-hidden /> {t("batches.returnByLabel")}: {formatDate(batch.return_deadline, lang)}
                                      </span>
                                    </div>
                                  </div>

                                  <div className="return-batch-stock">
                                    <span>{t("batches.stockLabel")}</span>
                                    <strong>{formatNumber(batch.quantity_remaining, lang)}</strong>
                                    <small>{formatMoney(batch.cost_price, lang)} / {t("common.unit")}</small>
                                  </div>

                                  <div className="return-qty">
                                    <label>
                                      <span>{t("returns.qtyToReturn")}</span>
                                      <input
                                        type="number"
                                        inputMode="numeric"
                                        min={1}
                                        max={batch.quantity_remaining}
                                        value={qtyText}
                                        disabled={!selected}
                                        onChange={(e) => setQty(batch.id, e.target.value)}
                                        aria-invalid={invalid}
                                      />
                                    </label>
                                    <div className="return-line-refund">
                                      <span>{t("returns.expectedCashback")}</span>
                                      <strong>{formatMoney(selected && !invalid ? batchLineExpected(batch.id) : 0, lang)}</strong>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </section>
                  );
                })}
              </div>

              {Object.keys(selection).length > 0 && (
                <div className="prepare-bar">
                  <div className="prepare-bar-info">
                    <span className="prepare-bar-icon">
                      <IndianRupee size={20} aria-hidden />
                    </span>
                    <div>
                      <small>
                        {t("returns.totalCashback")} · {t("returns.selectedSummary", { batches: selectedSummary.batches, units: selectedSummary.units })}
                      </small>
                      <strong>{formatMoney(selectedSummary.total, lang)}</strong>
                    </div>
                  </div>
                  <div className="prepare-bar-form">
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t("returns.notesPlaceholder")}
                      aria-label={t("returns.notesLabel")}
                      maxLength={500}
                    />
                    <button type="button" className="btn btn-primary btn-lg" onClick={() => void handlePrepare()} disabled={preparing}>
                      {preparing ? <Spinner size={18} /> : <FileCheck2 size={19} aria-hidden />}
                      {preparing ? t("returns.preparing") : t("returns.prepareReturn")}
                    </button>
                  </div>
                  {formError && (
                    <div className="prepare-bar-error" role="alert">
                      <CircleAlert size={16} aria-hidden /> {formError}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === "history" && (
        <>
          <div className="filter-chips filter-chips-plain" role="tablist" aria-label={t("returns.historyTitle")}>
            {(["all", "draft", "sent", "refunded", "cancelled"] as HistoryFilter[]).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={historyFilter === key}
                className={`filter-chip ${historyFilter === key ? "active" : ""} chip-${key}`}
                onClick={() => setHistoryFilter(key)}
              >
                {key !== "all" && <span className="chip-dot" aria-hidden />}
                {key === "all"
                  ? t("returns.filterAll")
                  : key === "draft"
                    ? t("returns.statusDraft")
                    : key === "sent"
                      ? t("returns.statusSent")
                      : key === "refunded"
                        ? t("returns.statusRefunded")
                        : t("returns.statusCancelled")}
                <span className="chip-count">{historyCounts[key]}</span>
              </button>
            ))}
          </div>

          {filteredReturns.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<ReceiptText size={34} />}
                title={t("returns.emptyHistory")}
                text={t("returns.emptyHistoryHint")}
                action={
                  <button type="button" className="btn btn-primary" onClick={() => setTab("returnable")}>
                    {t("returns.tabReturnable")} <ArrowRight size={18} aria-hidden />
                  </button>
                }
              />
            </div>
          ) : (
            <div className="return-history-list">
              {filteredReturns.map((ret) => {
                const StatusIcon = RETURN_STATUS_ICON[ret.status];
                const isOwner = user?.role === "owner";
                return (
                  <article key={ret.id} className={`card return-history-card rh-${ret.status}`}>
                    <div className="rh-head">
                      <div className="rh-head-left">
                        <span className={`rh-icon rh-icon-${ret.status}`}>
                          <StatusIcon size={21} aria-hidden />
                        </span>
                        <div>
                          <div className="rh-title-row">
                            <h3>{t(`returns.status${ret.status.charAt(0).toUpperCase()}${ret.status.slice(1)}` as "returns.statusDraft")}</h3>
                            <span className="batch-code-chip">{ret.code}</span>
                          </div>
                          <p className="rh-supplier">
                            <Store size={14} aria-hidden /> {ret.supplier.name}
                          </p>
                        </div>
                      </div>
                      <div className="rh-amount">
                        <small>{ret.status === "refunded" ? t("returns.actualRefund") : t("returns.expectedRefund")}</small>
                        <strong>{formatMoney(ret.status === "refunded" ? ret.actual_refund_amount ?? 0 : ret.expected_refund, lang)}</strong>
                        {ret.status === "refunded" && Math.abs((ret.actual_refund_amount ?? 0) - ret.expected_refund) >= 0.01 && (
                          <span className={`variance-pill ${(ret.actual_refund_amount ?? 0) < ret.expected_refund ? "short" : "extra"}`}>
                            {(ret.actual_refund_amount ?? 0) < ret.expected_refund ? t("reports.varianceShort") : t("reports.varianceExtra")}{" "}
                            {formatMoney(Math.abs((ret.actual_refund_amount ?? 0) - ret.expected_refund), lang)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="rh-items">
                      {ret.items.map((item) => (
                        <div key={item.id} className="rh-item">
                          <div>
                            <strong>{item.product_name}</strong>
                            <span>
                              {item.batch_code} · {formatNumber(item.quantity, lang)} × {formatMoney(item.unit_cost, lang)} · {t("batches.refundPct", { pct: item.refund_percentage })}
                            </span>
                          </div>
                          <strong>{formatMoney(item.expected_refund, lang)}</strong>
                        </div>
                      ))}
                    </div>

                    <div className="rh-meta">
                      <span>
                        <Clock size={14} aria-hidden /> {t("returns.createdOn", { date: formatDateTime(ret.created_at, lang), name: ret.created_by_name || "—" })}
                      </span>
                      {ret.sent_at && (
                        <span>
                          <Send size={14} aria-hidden /> {t("returns.sentOn", { date: formatDateTime(ret.sent_at, lang), name: ret.sent_by_name || "—" })}
                        </span>
                      )}
                      {ret.refunded_at && (
                        <span>
                          <CircleDollarSign size={14} aria-hidden /> {t("returns.refundedOn", { date: formatDateTime(ret.refunded_at, lang), name: ret.refunded_by_name || "—" })}
                        </span>
                      )}
                      {ret.cancelled_at && (
                        <span>
                          <XCircle size={14} aria-hidden /> {t("returns.cancelledOn", { date: formatDateTime(ret.cancelled_at, lang) })}
                        </span>
                      )}
                    </div>

                    {ret.notes && (
                      <p className="rh-notes">
                        <strong>{t("common.notes")}:</strong> {ret.notes}
                      </p>
                    )}

                    {ret.status === "draft" && (
                      <div className="rh-actions">
                        <p className="rh-hint">{t("returns.draftHint")}</p>
                        <div className="rh-action-buttons">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCancelTarget(ret)}>
                            <Undo2 size={16} aria-hidden /> {t("returns.cancelReturn")}
                          </button>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => setSendTarget(ret)}>
                            <Send size={16} aria-hidden /> {t("returns.markSent")}
                          </button>
                        </div>
                      </div>
                    )}

                    {ret.status === "sent" && (
                      <div className="rh-actions">
                        <p className="rh-hint">{isOwner ? t("returns.awaitingOwner") : t("returns.sentByStaffHint")}</p>
                        {isOwner && (
                          <div className="rh-action-buttons">
                            <button type="button" className="btn btn-success btn-sm" onClick={() => openRefund(ret)}>
                              <CircleDollarSign size={17} aria-hidden /> {t("returns.recordRefund")}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Prepared success */}
      <Modal
        open={successReturn !== null}
        title={t("returns.preparedTitle")}
        onClose={() => setSuccessReturn(null)}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setSuccessReturn(null)}>
              {t("returns.continueSelecting")}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setSuccessReturn(null);
                setTab("history");
                setHistoryFilter("draft");
                setSearchParams({ tab: "history" }, { replace: true });
              }}
            >
              {t("returns.viewHistory")} <ArrowRight size={17} aria-hidden />
            </button>
          </>
        }
      >
        {successReturn && (
          <div className="prepared-success">
            <div className="prepared-icon">
              <PartyPopper size={30} aria-hidden />
            </div>
            <p>
              {t("returns.preparedText", { code: successReturn.code, supplier: successReturn.supplier.name })}
            </p>
            <div className="prepared-facts">
              <div>
                <span>{t("returns.totalCashback")}</span>
                <strong>{formatMoney(successReturn.expected_refund, lang)}</strong>
              </div>
              <div>
                <span>{t("returns.unitsCount", { count: successReturn.total_units })}</span>
                <strong>{successReturn.items.length} {t("returns.tabReturnable").toLowerCase()}</strong>
              </div>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={sendTarget !== null}
        title={t("returns.sendConfirmTitle")}
        text={sendTarget ? t("returns.sendConfirmText", { supplier: sendTarget.supplier.name }) : ""}
        confirmLabel={t("returns.markSent")}
        onConfirm={() => void confirmSend()}
        onCancel={() => setSendTarget(null)}
        busy={actionBusy}
      />

      <ConfirmDialog
        open={cancelTarget !== null}
        title={t("returns.cancelConfirmTitle")}
        text={t("returns.cancelConfirmText")}
        confirmLabel={t("returns.cancelReturn")}
        onConfirm={() => void confirmCancel()}
        onCancel={() => setCancelTarget(null)}
        busy={actionBusy}
        danger
      />

      <Modal
        open={refundTarget !== null}
        title={t("returns.refundModalTitle")}
        hint={
          refundTarget
            ? t("returns.refundModalHint", {
                code: refundTarget.code,
                supplier: refundTarget.supplier.name,
                expected: formatMoney(refundTarget.expected_refund, lang),
              })
            : undefined
        }
        onClose={() => setRefundTarget(null)}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setRefundTarget(null)} disabled={actionBusy}>
              {t("common.cancel")}
            </button>
            <button type="button" className="btn btn-success" onClick={() => void confirmRefund()} disabled={actionBusy}>
              {actionBusy ? <Spinner size={16} /> : <CheckCircle2 size={17} aria-hidden />} {t("returns.refundConfirm")}
            </button>
          </>
        }
      >
        <div className="form-stack">
          <label className="field">
            <span className="field-label">{t("returns.actualAmount")}</span>
            <div className="input-with-icon">
              <IndianRupee size={18} aria-hidden />
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                value={refundAmount}
                onChange={(e) => {
                  setRefundAmount(e.target.value);
                  setRefundError(null);
                }}
                className={refundError ? "has-error" : ""}
                autoFocus
              />
            </div>
            {refundError && <span className="field-error">{refundError}</span>}
          </label>
          <label className="field">
            <span className="field-label">{t("returns.refundNote")}</span>
            <textarea
              rows={3}
              value={refundNote}
              onChange={(e) => setRefundNote(e.target.value)}
              placeholder={t("returns.refundNotePlaceholder")}
              maxLength={500}
            />
          </label>
          {refundTarget && Number(refundAmount) !== refundTarget.expected_refund && Number.isFinite(Number(refundAmount)) && refundAmount.trim() !== "" && (
            <InlineNotice tone={Number(refundAmount) < refundTarget.expected_refund ? "warning" : "info"}>
              <CircleAlert size={17} aria-hidden /> {t("reports.difference")}: {formatMoney(Number(refundAmount) - refundTarget.expected_refund, lang)}
            </InlineNotice>
          )}
        </div>
      </Modal>
    </div>
  );
}
