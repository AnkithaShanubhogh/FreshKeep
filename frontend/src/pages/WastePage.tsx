import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Ban,
  CalendarX2,
  CheckCircle2,
  CircleAlert,
  IndianRupee,
  PackageOpen,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { EmptyState, ErrorBanner, InlineNotice, PageHeader, PageLoader, Spinner, notifyAlertsChanged } from "../components/ui";
import { useToast } from "../contexts/ToastContext";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { formatDateTime, formatMoney, formatNumber, roundMoney } from "../lib/dates";
import type { Batch, WasteLog, WasteType } from "../types";

const WASTE_TYPES: { key: WasteType; icon: typeof Ban; labelKey: "waste.typeExpired" | "waste.typeDamaged" | "waste.typeSurplus"; hintKey: "waste.typeExpiredHint" | "waste.typeDamagedHint" | "waste.typeSurplusHint"; tone: string }[] = [
  { key: "expired", icon: CalendarX2, labelKey: "waste.typeExpired", hintKey: "waste.typeExpiredHint", tone: "red" },
  { key: "damaged", icon: TriangleAlert, labelKey: "waste.typeDamaged", hintKey: "waste.typeDamagedHint", tone: "amber" },
  { key: "surplus", icon: PackageOpen, labelKey: "waste.typeSurplus", hintKey: "waste.typeSurplusHint", tone: "blue" },
];

export default function WastePage() {
  const { t, lang, errorText } = useI18n();
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [logs, setLogs] = useState<WasteLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [batchId, setBatchId] = useState("");
  const [wasteType, setWasteType] = useState<WasteType>("expired");
  const [quantity, setQuantity] = useState("1");
  const [note, setNote] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lastLogged, setLastLogged] = useState<{ log: WasteLog; remaining: number } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [batchData, logData] = await Promise.all([api.listBatches(), api.listWaste()]);
      setBatches(batchData);
      setLogs(logData);
      return batchData;
    } catch (err) {
      setError(normalizeError(err));
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load().then((batchData) => {
      const target = Number(searchParams.get("batch"));
      if (target && batchData.some((b) => b.id === target)) {
        setBatchId(String(target));
        const batch = batchData.find((b) => b.id === target);
        if (batch) {
          setWasteType(batch.expiry_state === "expired" ? "expired" : "damaged");
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  const selectedBatch = useMemo(() => batches.find((b) => String(b.id) === batchId), [batches, batchId]);
  const qtyNum = Number(quantity);
  const lossPreview = useMemo(() => {
    if (!selectedBatch || !Number.isFinite(qtyNum) || qtyNum <= 0) return 0;
    return roundMoney(qtyNum * selectedBatch.cost_price);
  }, [selectedBatch, qtyNum]);

  const monthKey = useMemo(() => {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).formatToParts(new Date());
    return `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}`;
  }, []);

  const monthLogs = useMemo(
    () =>
      logs.filter((log) => {
        const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit" }).formatToParts(new Date(log.created_at));
        return `${parts.find((p) => p.type === "year")?.value}-${parts.find((p) => p.type === "month")?.value}` === monthKey;
      }),
    [logs, monthKey],
  );
  const monthTotal = useMemo(() => roundMoney(monthLogs.reduce((sum, log) => sum + log.loss_amount, 0)), [monthLogs]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitError(null);
    if (!selectedBatch) {
      setFieldError("waste.selectBatchError");
      return;
    }
    if (!Number.isInteger(qtyNum) || qtyNum < 1 || qtyNum > selectedBatch.quantity_remaining) {
      setFieldError(t("waste.quantityError", { qty: selectedBatch.quantity_remaining }));
      return;
    }
    setFieldError(null);
    setSubmitting(true);
    try {
      const created = await api.createWaste({
        batch_id: selectedBatch.id,
        waste_type: wasteType,
        quantity: qtyNum,
        note: note.trim() || null,
      });
      const remaining = selectedBatch.quantity_remaining - qtyNum;
      setLastLogged({ log: created, remaining });
      setBatchId("");
      setQuantity("1");
      setNote("");
      setWasteType("expired");
      notifyAlertsChanged();
      await load();
      showToast(t("waste.loggedTitle"));
    } catch (err) {
      setSubmitError(errorText(normalizeError(err)));
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && batches.length === 0 && logs.length === 0) return <PageLoader />;

  return (
    <div className="page-stack waste-page">
      <PageHeader title={t("waste.title")} subtitle={t("waste.subtitle")} />

      {error && <ErrorBanner message={errorText(error)} onRetry={() => void load()} />}

      {lastLogged && (
        <div className="success-banner" role="status">
          <span className="success-banner-icon">
            <CheckCircle2 size={24} aria-hidden />
          </span>
          <div>
            <strong>{t("waste.loggedTitle")}</strong>
            <p>{t("waste.loggedText", { qty: lastLogged.log.quantity, product: lastLogged.log.product_name, amount: formatMoney(lastLogged.log.loss_amount, lang) })}</p>
            <small>
              {lastLogged.remaining > 0 ? t("waste.remainingAfter", { qty: lastLogged.remaining }) : t("status.closed")}
            </small>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setLastLogged(null)}>
            {t("common.close")}
          </button>
        </div>
      )}

      <div className="waste-layout">
        <section className="card waste-form-card">
          <div className="card-title-row">
            <span className="title-icon icon-orange">
              <Trash2 size={22} aria-hidden />
            </span>
            <div>
              <h2>{t("waste.formTitle")}</h2>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="form-stack" noValidate>
            <label className="field">
              <span className="field-label">
                {t("waste.selectBatch")} <em>*</em>
              </span>
              <select
                value={batchId}
                onChange={(e) => {
                  setBatchId(e.target.value);
                  setFieldError(null);
                }}
                className={fieldError && !selectedBatch ? "has-error" : ""}
              >
                <option value="">{t("waste.chooseBatch")}</option>
                {batches.map((batch) => (
                  <option key={batch.id} value={batch.id}>
                    {batch.product.name} — {batch.code} · {batch.supplier.name} · {t("waste.batchMeta", { code: batch.code, supplier: batch.supplier.name, qty: batch.quantity_remaining }).split(" · ").slice(2).join(" · ")}
                  </option>
                ))}
              </select>
              {fieldError && !selectedBatch && <span className="field-error">{fieldError}</span>}
            </label>

            {selectedBatch ? (
              <div className="selected-batch-box">
                <div>
                  <span>{t("common.product")}</span>
                  <strong>{selectedBatch.product.name}</strong>
                  <small>{selectedBatch.code} · {selectedBatch.supplier.name}</small>
                </div>
                <div>
                  <span>{t("batches.stockLabel")}</span>
                  <strong>{formatNumber(selectedBatch.quantity_remaining, lang)}</strong>
                  <small>{formatNumber(selectedBatch.quantity_received, lang)} {t("common.units")}</small>
                </div>
                <div>
                  <span>{t("waste.unitCost")}</span>
                  <strong>{formatMoney(selectedBatch.cost_price, lang)}</strong>
                </div>
              </div>
            ) : (
              <p className="field-hint">{t("waste.chooseBatchHint")}</p>
            )}

            <fieldset className="field waste-type-field">
              <legend className="field-label">{t("waste.typeLabel")}</legend>
              <div className="waste-type-grid">
                {WASTE_TYPES.map((item) => {
                  const Icon = item.icon;
                  return (
                    <label key={item.key} className={`waste-type-option wt-${item.tone} ${wasteType === item.key ? "active" : ""}`}>
                      <input type="radio" name="wasteType" value={item.key} checked={wasteType === item.key} onChange={() => setWasteType(item.key)} />
                      <span className="wt-icon">
                        <Icon size={20} aria-hidden />
                      </span>
                      <strong>{t(item.labelKey)}</strong>
                      <small>{t(item.hintKey)}</small>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="field-row">
              <label className="field">
                <span className="field-label">
                  {t("waste.quantity")} <em>*</em>
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={selectedBatch?.quantity_remaining}
                  step={1}
                  value={quantity}
                  onChange={(e) => {
                    setQuantity(e.target.value);
                    setFieldError(null);
                  }}
                  className={fieldError ? "has-error" : ""}
                />
                {fieldError && <span className="field-error">{fieldError}</span>}
              </label>
              <label className="field">
                <span className="field-label">{t("waste.note")}</span>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("waste.notePlaceholder")} maxLength={300} />
              </label>
            </div>

            <div className="loss-preview">
              <span className="loss-preview-icon">
                <IndianRupee size={20} aria-hidden />
              </span>
              <span>{t("waste.estimatedLoss")}</span>
              <strong>{formatMoney(lossPreview, lang)}</strong>
            </div>

            {submitError && (
              <InlineNotice tone="danger">
                <CircleAlert size={18} aria-hidden /> {submitError}
              </InlineNotice>
            )}

            <button type="submit" className="btn btn-danger btn-lg btn-block" disabled={submitting || batches.length === 0}>
              {submitting ? <Spinner size={18} /> : <Trash2 size={19} aria-hidden />}
              {submitting ? t("waste.logging") : t("waste.logWaste")}
            </button>
          </form>
        </section>

        <section className="card waste-history-card">
          <div className="waste-history-head">
            <div>
              <h2>{t("waste.recentTitle")}</h2>
              <p>{t("waste.monthTotal")}</p>
            </div>
            <div className="waste-total-chip">
              <small>{t("waste.monthTotal")}</small>
              <strong>{formatMoney(monthTotal, lang)}</strong>
            </div>
          </div>

          {logs.length === 0 ? (
            <EmptyState icon={<Trash2 size={32} />} title={t("waste.noLogs")} />
          ) : (
            <ul className="waste-log-list">
              {logs.map((log) => {
                const typeInfo = WASTE_TYPES.find((item) => item.key === log.waste_type)!;
                const TypeIcon = typeInfo.icon;
                return (
                  <li key={log.id} className="waste-log-item">
                    <span className={`waste-log-icon wt-${typeInfo.tone}`}>
                      <TypeIcon size={18} aria-hidden />
                    </span>
                    <div className="waste-log-main">
                      <div className="waste-log-title">
                        <strong>{log.product_name}</strong>
                        <span className={`waste-type-tag wt-${typeInfo.tone}`}>{t(typeInfo.labelKey)}</span>
                      </div>
                      <span className="waste-log-meta">
                        {log.batch_code} · {formatNumber(log.quantity, lang)} × {formatMoney(log.unit_cost, lang)}
                        {log.note ? ` · ${log.note}` : ""}
                      </span>
                      <small>{t("waste.loggedBy", { date: formatDateTime(log.created_at, lang), name: log.logged_by_name || "—" })}</small>
                    </div>
                    <strong className="waste-log-loss">−{formatMoney(log.loss_amount, lang)}</strong>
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
