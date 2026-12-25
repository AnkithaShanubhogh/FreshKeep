import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  Building2,
  CalendarClock,
  Check,
  CircleAlert,
  Lock,
  Pencil,
  Percent,
  Phone,
  Plus,
  Power,
  RotateCcw,
  Sparkles,
  Store,
} from "lucide-react";
import { ConfirmDialog, EmptyState, ErrorBanner, Modal, PageHeader, PageLoader, Spinner } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { formatMoney, roundMoney } from "../lib/dates";
import type { ReturnRule, Supplier, SupplierInput } from "../types";

interface FormState {
  name: string;
  phone: string;
  return_rule: ReturnRule;
  return_window_days: string;
  refund_percentage: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  name: "",
  phone: "",
  return_rule: "AFTER_EXPIRY",
  return_window_days: "10",
  refund_percentage: "50",
  notes: "",
};

export default function SuppliersPage() {
  const { user } = useAuth();
  const { t, lang, errorText } = useI18n();
  const { showToast } = useToast();
  const isOwner = user?.role === "owner";

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deactivateTarget, setDeactivateTarget] = useState<Supplier | null>(null);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(async () => {
    if (!isOwner) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await api.listSuppliers(true);
      setSuppliers(data);
    } catch (err) {
      setError(normalizeError(err));
    } finally {
      setLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  const sorted = useMemo(
    () => [...suppliers].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.name.localeCompare(b.name)),
    [suppliers],
  );

  function openAdd() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(supplier: Supplier) {
    setEditing(supplier);
    setForm({
      name: supplier.name,
      phone: supplier.phone || "",
      return_rule: supplier.return_rule,
      return_window_days: String(supplier.return_window_days),
      refund_percentage: String(supplier.refund_percentage),
      notes: supplier.notes || "",
    });
    setFormErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  const windowNum = Number(form.return_window_days);
  const refundNum = Number(form.refund_percentage);
  const exampleRefund = useMemo(() => {
    if (!Number.isFinite(refundNum) || refundNum < 0 || refundNum > 100) return 0;
    return roundMoney(10 * 100 * (refundNum / 100));
  }, [refundNum]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const errors: Record<string, string> = {};
    if (form.name.trim().length < 2) errors.name = "suppliers.nameError";
    if (form.return_window_days.trim() === "" || !Number.isInteger(windowNum) || windowNum < 0 || windowNum > 365) {
      errors.window = "suppliers.windowError";
    }
    if (form.refund_percentage.trim() === "" || !Number.isFinite(refundNum) || refundNum < 0 || refundNum > 100) {
      errors.refund = "suppliers.refundError";
    }
    setFormErrors(errors);
    if (Object.keys(errors).length > 0) return;

    const payload: SupplierInput = {
      name: form.name.trim(),
      phone: form.phone.trim() || null,
      return_rule: form.return_rule,
      return_window_days: windowNum,
      refund_percentage: refundNum,
      notes: form.notes.trim() || null,
    };
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        await api.updateSupplier(editing.id, payload);
        showToast(t("suppliers.updated"));
      } else {
        await api.createSupplier(payload);
        showToast(t("suppliers.created"));
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      setFormError(errorText(normalizeError(err)));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(supplier: Supplier) {
    setToggling(true);
    try {
      await api.updateSupplier(supplier.id, { is_active: !supplier.is_active });
      setDeactivateTarget(null);
      showToast(t("suppliers.updated"));
      await load();
    } catch (err) {
      showToast(errorText(normalizeError(err)), "error");
    } finally {
      setToggling(false);
    }
  }

  if (!isOwner) {
    return (
      <div className="page-stack">
        <PageHeader title={t("suppliers.title")} subtitle={t("suppliers.subtitle")} />
        <div className="card">
          <EmptyState icon={<Lock size={32} />} title={t("settings.accessDenied")} />
        </div>
      </div>
    );
  }

  if (loading && suppliers.length === 0) return <PageLoader />;

  return (
    <div className="page-stack suppliers-page">
      <PageHeader
        title={t("suppliers.title")}
        subtitle={t("suppliers.subtitle")}
        actions={
          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <Plus size={19} aria-hidden /> {t("suppliers.addSupplier")}
          </button>
        }
      />

      {error && <ErrorBanner message={t("suppliers.loadError")} onRetry={() => void load()} />}

      {sorted.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Store size={34} />}
            title={t("suppliers.noSuppliers")}
            text={t("suppliers.noSuppliersHint")}
            action={
              <button type="button" className="btn btn-primary" onClick={openAdd}>
                <Plus size={19} aria-hidden /> {t("suppliers.addSupplier")}
              </button>
            }
          />
        </div>
      ) : (
        <div className="supplier-grid">
          {sorted.map((supplier) => (
            <article key={supplier.id} className={`card supplier-card ${supplier.is_active ? "" : "inactive"}`}>
              <div className="supplier-card-head">
                <span className={`supplier-avatar supplier-avatar-lg ${supplier.is_active ? "" : "muted"}`}>
                  {supplier.name.slice(0, 2).toUpperCase()}
                </span>
                <div className="supplier-card-title">
                  <h3>{supplier.name}</h3>
                  <span className={`active-pill ${supplier.is_active ? "is-active" : "is-inactive"}`}>
                    <span aria-hidden /> {supplier.is_active ? t("suppliers.active") : t("suppliers.inactive")}
                  </span>
                </div>
                <button type="button" className="icon-btn icon-btn-soft" onClick={() => openEdit(supplier)} aria-label={t("suppliers.editAria", { name: supplier.name })}>
                  <Pencil size={17} />
                </button>
              </div>

              {supplier.phone && (
                <p className="supplier-phone">
                  <Phone size={15} aria-hidden /> {supplier.phone}
                </p>
              )}

              <div className="supplier-rule-badge">
                <CalendarClock size={17} aria-hidden />
                <div>
                  <strong>
                    {supplier.return_rule === "AFTER_EXPIRY" ? t("suppliers.afterExpiry") : t("suppliers.beforeExpiry")}
                  </strong>
                  <span>
                    {supplier.return_rule === "AFTER_EXPIRY"
                      ? t("suppliers.rulePreviewAfter", { window: supplier.return_window_days })
                      : t("suppliers.rulePreviewBefore", { window: supplier.return_window_days })}
                  </span>
                </div>
              </div>

              <div className="supplier-metrics">
                <div>
                  <span className="supplier-metric-icon metric-purple">
                    <CalendarClock size={18} aria-hidden />
                  </span>
                  <small>{t("suppliers.windowLabel")}</small>
                  <strong>{t("suppliers.windowValue", { days: supplier.return_window_days })}</strong>
                </div>
                <div>
                  <span className="supplier-metric-icon metric-green">
                    <Percent size={18} aria-hidden />
                  </span>
                  <small>{t("suppliers.refundLabel")}</small>
                  <strong>{supplier.refund_percentage}%</strong>
                </div>
              </div>

              {supplier.notes && <p className="supplier-notes">{supplier.notes}</p>}

              <div className="supplier-card-foot">
                <small>{t("suppliers.exampleCalc", { amount: formatMoney(roundMoney(1000 * (supplier.refund_percentage / 100)), lang) })}</small>
                {supplier.is_active ? (
                  <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => setDeactivateTarget(supplier)}>
                    <Power size={15} aria-hidden /> {t("suppliers.deactivate")}
                  </button>
                ) : (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void toggleActive(supplier)} disabled={toggling}>
                    <RotateCcw size={15} aria-hidden /> {t("suppliers.reactivate")}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={formOpen}
        title={editing ? t("suppliers.formTitleEdit") : t("suppliers.formTitleAdd")}
        hint={t("suppliers.snapshotNote")}
        onClose={() => !saving && setFormOpen(false)}
        size="md"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setFormOpen(false)} disabled={saving}>
              {t("common.cancel")}
            </button>
            <button type="submit" form="supplier-form" className="btn btn-primary" disabled={saving}>
              {saving ? <Spinner size={16} /> : <Check size={18} aria-hidden />}
              {saving ? t("suppliers.saving") : t("suppliers.saveSupplier")}
            </button>
          </>
        }
      >
        <form id="supplier-form" onSubmit={handleSubmit} className="form-stack" noValidate>
          <div className="field-row">
            <label className="field">
              <span className="field-label">
                {t("suppliers.name")} <em>*</em>
              </span>
              <input
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder={t("suppliers.namePlaceholder")}
                className={formErrors.name ? "has-error" : ""}
                autoFocus
              />
              {formErrors.name && <span className="field-error">{t(formErrors.name as "suppliers.nameError")}</span>}
            </label>
            <label className="field">
              <span className="field-label">{t("suppliers.phone")}</span>
              <input
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder={t("suppliers.phonePlaceholder")}
                inputMode="tel"
              />
            </label>
          </div>

          <fieldset className="field">
            <legend className="field-label">{t("suppliers.returnRule")}</legend>
            <div className="rule-option-grid">
              <label className={`rule-option ${form.return_rule === "AFTER_EXPIRY" ? "active" : ""}`}>
                <input
                  type="radio"
                  name="return_rule"
                  value="AFTER_EXPIRY"
                  checked={form.return_rule === "AFTER_EXPIRY"}
                  onChange={() => setForm((f) => ({ ...f, return_rule: "AFTER_EXPIRY" }))}
                />
                <span className="rule-option-radio" aria-hidden />
                <strong>{t("suppliers.afterExpiry")}</strong>
                <small>{t("suppliers.afterExpiryHint")}</small>
              </label>
              <label className={`rule-option ${form.return_rule === "BEFORE_EXPIRY" ? "active" : ""}`}>
                <input
                  type="radio"
                  name="return_rule"
                  value="BEFORE_EXPIRY"
                  checked={form.return_rule === "BEFORE_EXPIRY"}
                  onChange={() => setForm((f) => ({ ...f, return_rule: "BEFORE_EXPIRY" }))}
                />
                <span className="rule-option-radio" aria-hidden />
                <strong>{t("suppliers.beforeExpiry")}</strong>
                <small>{t("suppliers.beforeExpiryHint")}</small>
              </label>
            </div>
          </fieldset>

          <div className="field-row">
            <label className="field">
              <span className="field-label">
                {t("suppliers.windowDays")} <em>*</em>
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={365}
                step={1}
                value={form.return_window_days}
                onChange={(e) => setForm((f) => ({ ...f, return_window_days: e.target.value }))}
                className={formErrors.window ? "has-error" : ""}
              />
              {formErrors.window ? (
                <span className="field-error">{t(formErrors.window as "suppliers.windowError")}</span>
              ) : (
                <span className="field-hint">{t("suppliers.windowDaysHint")}</span>
              )}
            </label>
            <label className="field">
              <span className="field-label">
                {t("suppliers.refundPct")} <em>*</em>
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                max={100}
                step="0.01"
                value={form.refund_percentage}
                onChange={(e) => setForm((f) => ({ ...f, refund_percentage: e.target.value }))}
                className={formErrors.refund ? "has-error" : ""}
              />
              {formErrors.refund ? (
                <span className="field-error">{t(formErrors.refund as "suppliers.refundError")}</span>
              ) : (
                <span className="field-hint">{t("suppliers.refundPctHint")}</span>
              )}
            </label>
          </div>

          <div className="rule-preview-box">
            <Sparkles size={18} aria-hidden />
            <div>
              <strong>
                {form.return_rule === "AFTER_EXPIRY"
                  ? t("suppliers.rulePreviewAfter", { window: Number.isFinite(windowNum) ? windowNum : 0 })
                  : t("suppliers.rulePreviewBefore", { window: Number.isFinite(windowNum) ? windowNum : 0 })}
              </strong>
              <span>{t("suppliers.exampleCalc", { amount: formatMoney(exampleRefund, lang) })}</span>
            </div>
          </div>

          <label className="field">
            <span className="field-label">{t("suppliers.notes")}</span>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder={t("suppliers.notesPlaceholder")}
              maxLength={500}
            />
          </label>

          {formError && (
            <div className="form-error" role="alert">
              <CircleAlert size={17} aria-hidden /> {formError}
            </div>
          )}
          <p className="form-note">{t("suppliers.snapshotNote")}</p>
        </form>
      </Modal>

      <ConfirmDialog
        open={deactivateTarget !== null}
        title={deactivateTarget ? t("suppliers.deactivateConfirmTitle", { name: deactivateTarget.name }) : ""}
        text={t("suppliers.deactivateConfirmText")}
        confirmLabel={t("suppliers.deactivate")}
        onConfirm={() => deactivateTarget && void toggleActive(deactivateTarget)}
        onCancel={() => setDeactivateTarget(null)}
        busy={toggling}
        danger
      />
    </div>
  );
}

export const SupplierIcons = { Building2 };
