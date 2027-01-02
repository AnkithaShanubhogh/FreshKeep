import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  CalendarClock,
  Check,
  CircleAlert,
  HandHeart,
  PackageCheck,
  ShieldCheck,
  UtensilsCrossed,
  X,
} from "lucide-react";
import NgoFinder from "../NgoFinder";
import {
  DONATION_UNITS,
  DonationSourcePill,
  DonationStatusPill,
  FOOD_TYPES,
  FOOD_TYPE_KEY,
  UNIT_KEY,
} from "../DonationBits";
import { InlineNotice, Spinner } from "../ui";
import { useAuth } from "../../contexts/AuthContext";
import { useToast } from "../../contexts/ToastContext";
import { useI18n } from "../../i18n";
import { api, normalizeError } from "../../lib/api";
import {
  defaultBestBeforeInput,
  defaultPickupWindowInputs,
  formatDate,
  formatDateTime,
  formatNumber,
  istInputToIso,
  pickupLowerInput,
} from "../../lib/dates";
import { isValidPhone } from "../../lib/validation";
import type {
  AppSettings,
  Batch,
  Donation,
  DonationCreateInput,
  DonationSource,
  DonationUnit,
  FoodType,
  Ngo,
  StoreType,
} from "../../types";

function prepareDefaults(storeType: StoreType | undefined): { foodType: FoodType; unit: DonationUnit } {
  if (storeType === "restaurant") return { foodType: "cooked", unit: "meals" };
  if (storeType === "produce") return { foodType: "produce", unit: "kg" };
  return { foodType: "packaged", unit: "packs" };
}

function batchDefaultFoodType(storeType: StoreType | undefined): FoodType {
  return storeType === "produce" ? "produce" : "packaged";
}

function expiryEndMs(expiryDate: string): number {
  return new Date(`${expiryDate}T23:59:59+05:30`).getTime();
}

interface DonateTabProps {
  settings: AppSettings | null;
  onViewHistory: () => void;
  onDonationChanged: () => void;
}

export default function DonateTab({ settings, onViewHistory, onDonationChanged }: DonateTabProps) {
  const { user, shop } = useAuth();
  const { t, lang, errorText } = useI18n();
  const { showToast } = useToast();
  const storeType = shop?.store_type ?? settings?.store_type;

  const [source, setSource] = useState<DonationSource>("batch");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [batchesError, setBatchesError] = useState<string | null>(null);
  const [batchId, setBatchId] = useState("");
  const [prefillMissing, setPrefillMissing] = useState(false);
  const prefillApplied = useRef(false);

  const [foodName, setFoodName] = useState("");
  const [brand, setBrand] = useState("");
  const [foodType, setFoodType] = useState<FoodType>(() => batchDefaultFoodType(storeType));
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState<DonationUnit>("units");
  const [bestBefore, setBestBefore] = useState(() => defaultBestBeforeInput());
  const [windowStart, setWindowStart] = useState(() => defaultPickupWindowInputs().start);
  const [windowEnd, setWindowEnd] = useState(() => defaultPickupWindowInputs().end);
  const [pickupAddress, setPickupAddress] = useState(settings?.business_name || "");
  const [contactName, setContactName] = useState(user?.full_name || "");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [safetyConfirmed, setSafetyConfirmed] = useState(false);
  const [selectedNgo, setSelectedNgo] = useState<Ngo | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [created, setCreated] = useState<Donation | null>(null);

  const loadBatches = useCallback(async () => {
    setLoadingBatches(true);
    setBatchesError(null);
    try {
      const data = await api.listEligibleBatches();
      setBatches(data);
    } catch (err) {
      setBatchesError(errorText(normalizeError(err)));
    } finally {
      setLoadingBatches(false);
    }
  }, [errorText]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    if (settings?.business_name && !pickupAddress) setPickupAddress(settings.business_name);
    // only seed once when settings arrive
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.business_name]);

  // Optional ?batch= prefill from the Batches page.
  useEffect(() => {
    if (loadingBatches || prefillApplied.current) return;
    prefillApplied.current = true;
    const raw = new URLSearchParams(window.location.search).get("batch");
    if (!raw) return;
    const id = Number(raw);
    if (!Number.isFinite(id)) return;
    const match = batches.find((b) => b.id === id);
    if (match) {
      setSource("batch");
      setBatchId(String(match.id));
      setFoodType(batchDefaultFoodType(storeType));
      setUnit("units");
      setQuantity("1");
    } else {
      setPrefillMissing(true);
    }
  }, [loadingBatches, batches, storeType]);

  const batch = useMemo(
    () => batches.find((b) => String(b.id) === batchId) || null,
    [batches, batchId],
  );

  // Clear a selected NGO that no longer accepts the chosen food type.
  useEffect(() => {
    if (selectedNgo && !selectedNgo.accepted_food_types.includes(foodType)) {
      setSelectedNgo(null);
    }
  }, [foodType, selectedNgo]);

  function chooseSource(next: DonationSource) {
    if (next === source) return;
    setSource(next);
    setFieldErrors({});
    setFormError(null);
    if (next === "prepared") {
      const def = prepareDefaults(storeType);
      setFoodType(def.foodType);
      setUnit(def.unit);
      if (!bestBefore) setBestBefore(defaultBestBeforeInput());
    } else {
      setFoodType(batchDefaultFoodType(storeType));
      setUnit("units");
    }
  }

  function chooseBatch(nextId: string) {
    setBatchId(nextId);
    setFieldErrors((prev) => ({ ...prev, batch: "", window: "", quantity: "" }));
    if (nextId) {
      setFoodType(batchDefaultFoodType(storeType));
      setUnit("units");
      setQuantity("1");
    }
  }

  function resetForm() {
    const windowDefaults = defaultPickupWindowInputs();
    setSource("batch");
    setBatchId("");
    setPrefillMissing(false);
    setFoodName("");
    setBrand("");
    setFoodType(batchDefaultFoodType(storeType));
    setQuantity("1");
    setUnit("units");
    setBestBefore(defaultBestBeforeInput());
    setWindowStart(windowDefaults.start);
    setWindowEnd(windowDefaults.end);
    setPickupAddress(settings?.business_name || "");
    setContactName(user?.full_name || "");
    setContactPhone("");
    setNotes("");
    setSafetyConfirmed(false);
    setSelectedNgo(null);
    setFieldErrors({});
    setFormError(null);
    setCreated(null);
    void loadBatches();
    onDonationChanged();
  }

  const bestBeforeIso = source === "prepared" && bestBefore ? istInputToIso(bestBefore) : "";
  const batchExpiryMs = batch ? expiryEndMs(batch.expiry_date) : null;
  const windowUpperMax =
    source === "batch" ? (batch ? `${batch.expiry_date}T23:59` : "") : bestBefore;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;

    const errors: Record<string, string> = {};
    if (source === "batch") {
      if (!batch) errors.batch = t("donations.errBatch");
    } else {
      if (!foodName.trim()) errors.foodName = t("donations.errFoodName");
      if (!bestBefore) {
        errors.bestBefore = t("donations.errBestBefore");
      } else if (new Date(istInputToIso(bestBefore)).getTime() <= Date.now()) {
        errors.bestBefore = errorText("BEST_BEFORE_PASSED");
      }
    }

    const qty = Number(quantity);
    if (!Number.isInteger(qty) || qty < 1) {
      errors.quantity = t("donations.errQuantity");
    } else if (source === "batch" && batch && qty > batch.quantity_remaining) {
      errors.quantity = errorText("INSUFFICIENT_QUANTITY");
    }
    const unitValue: DonationUnit = source === "batch" ? "units" : unit;
    if (source === "prepared" && !DONATION_UNITS.includes(unit)) {
      errors.unit = t("donations.errUnit");
    }

    const startMs = windowStart ? new Date(istInputToIso(windowStart)).getTime() : NaN;
    const endMs = windowEnd ? new Date(istInputToIso(windowEnd)).getTime() : NaN;
    if (!windowStart || !windowEnd || Number.isNaN(startMs) || Number.isNaN(endMs)) {
      errors.window = t("donations.errWindow");
    } else if (endMs <= startMs) {
      errors.window = t("donations.errWindowInvalid");
    } else if (endMs <= Date.now()) {
      errors.window = t("donations.errWindowPast");
    } else if (source === "batch" && batchExpiryMs !== null && endMs > batchExpiryMs) {
      errors.window = errorText("PICKUP_AFTER_BEST_BEFORE");
    } else if (source === "prepared" && bestBeforeIso && endMs > new Date(bestBeforeIso).getTime()) {
      errors.window = errorText("PICKUP_AFTER_BEST_BEFORE");
    }

    if (pickupAddress.trim().length < 3) errors.address = t("donations.errAddress");
    if (!contactName.trim()) errors.contactName = t("donations.errContactName");
    if (!isValidPhone(contactPhone)) errors.contactPhone = t("donations.errContactPhone");
    if (!selectedNgo) errors.ngo = t("donations.selectNgoFirst");
    if (!safetyConfirmed) errors.safety = t("donations.safetyRequired");

    setFieldErrors(errors);
    setFormError(null);
    if (Object.keys(errors).length > 0) return;

    const payload: DonationCreateInput = {
      source,
      ngo_id: selectedNgo!.id,
      quantity: qty,
      pickup_window_start: istInputToIso(windowStart),
      pickup_window_end: istInputToIso(windowEnd),
      pickup_address: pickupAddress.trim(),
      contact_name: contactName.trim(),
      contact_phone: contactPhone.trim(),
      notes: notes.trim() || null,
      safety_confirmed: true,
    };
    if (source === "batch") {
      payload.batch_id = batch!.id;
      payload.food_type = foodType;
      payload.unit = "units";
    } else {
      payload.batch_id = null;
      payload.food_name = foodName.trim();
      payload.brand = brand.trim() || null;
      payload.food_type = foodType;
      payload.unit = unitValue;
      payload.best_before_at = bestBeforeIso;
    }

    setSubmitting(true);
    try {
      const saved = await api.createDonation(payload);
      setCreated(saved);
      showToast(t("donations.toastCreated"));
      onDonationChanged();
    } catch (err) {
      setFormError(errorText(normalizeError(err)));
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <div className="success-card card donation-success">
        <div className="success-icon donation-success-icon">
          <HandHeart size={44} aria-hidden />
        </div>
        <h1>{t("donations.createdTitle")}</h1>
        <p>{t("donations.createdText", { code: created.code, ngo: created.ngo.name })}</p>
        <div className="success-meta">
          <span className="batch-code-chip">{created.code}</span>
          <DonationSourcePill source={created.source} batchCode={created.batch_code} />
          <DonationStatusPill status={created.status} />
        </div>
        <div className="success-actions">
          <button type="button" className="btn btn-primary btn-lg" onClick={onViewHistory}>
            <HandHeart size={19} aria-hidden /> {t("donations.viewHistory")}
          </button>
          <button type="button" className="btn btn-secondary btn-lg" onClick={resetForm}>
            {t("donations.donateAnother")}
          </button>
        </div>
      </div>
    );
  }

  const sharedNotesField = (
    <label className="field">
      <span className="field-label">{t("donations.notes")}</span>
      <textarea
        rows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        placeholder={t("donations.notesPlaceholder")}
      />
    </label>
  );

  return (
    <div className="page-stack donate-tab">
      <form onSubmit={handleSubmit} className="form-stack donate-form" noValidate>
        <section className="card donate-card">
          <div className="section-heading">
            <div>
              <h2>{t("donations.sourceLabel")}</h2>
              <p>{t("donations.subtitle")}</p>
            </div>
          </div>

          <div className="donate-source-grid" role="radiogroup" aria-label={t("donations.sourceLabel")}>
            <button
              type="button"
              role="radio"
              aria-checked={source === "batch"}
              className={`donate-source-card ${source === "batch" ? "active" : ""}`}
              onClick={() => chooseSource("batch")}
            >
              <span className="donate-source-icon">
                <PackageCheck size={22} aria-hidden />
              </span>
              <span>
                <strong>{t("donations.sourceBatch")}</strong>
                <small>{t("donations.sourceBatchHint")}</small>
              </span>
              <span className="donate-source-radio" aria-hidden>
                {source === "batch" && <Check size={14} />}
              </span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={source === "prepared"}
              className={`donate-source-card ${source === "prepared" ? "active" : ""}`}
              onClick={() => chooseSource("prepared")}
            >
              <span className="donate-source-icon prepared">
                <UtensilsCrossed size={22} aria-hidden />
              </span>
              <span>
                <strong>{t("donations.sourcePrepared")}</strong>
                <small>{t("donations.sourcePreparedHint")}</small>
              </span>
              <span className="donate-source-radio" aria-hidden>
                {source === "prepared" && <Check size={14} />}
              </span>
            </button>
          </div>

          {source === "batch" && (
            <div className="form-stack donate-fields">
              {prefillMissing && (
                <InlineNotice tone="warning">
                  <CircleAlert size={18} aria-hidden /> {t("donations.prefillNotFound")}
                </InlineNotice>
              )}
              {batchesError && (
                <InlineNotice tone="danger">
                  <CircleAlert size={18} aria-hidden /> {batchesError}
                </InlineNotice>
              )}
              {loadingBatches ? (
                <div className="inline-loading" role="status">
                  <Spinner size={16} /> {t("common.loading")}
                </div>
              ) : batches.length === 0 ? (
                <div className="donate-empty-batches">
                  <InlineNotice tone="info">
                    <PackageCheck size={18} aria-hidden />
                    <span>
                      {t("donations.noEligible")} {t("donations.noEligibleHint")}
                    </span>
                  </InlineNotice>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => chooseSource("prepared")}>
                    <UtensilsCrossed size={16} aria-hidden /> {t("donations.sourcePrepared")}
                  </button>
                </div>
              ) : (
                <>
                  <label className="field">
                    <span className="field-label">
                      {t("donations.chooseBatch")} <em>*</em>
                    </span>
                    <select
                      value={batchId}
                      onChange={(e) => chooseBatch(e.target.value)}
                      className={fieldErrors.batch ? "has-error" : ""}
                    >
                      <option value="">{t("donations.chooseBatch")}</option>
                      {batches.map((item) => (
                        <option key={item.id} value={item.id}>
                          {t("donations.batchOption", {
                            name: item.product.name,
                            code: item.code,
                            qty: formatNumber(item.quantity_remaining, lang),
                            date: formatDate(item.expiry_date, lang),
                          })}
                        </option>
                      ))}
                    </select>
                    {fieldErrors.batch && <span className="field-error">{fieldErrors.batch}</span>}
                    {batch && (
                      <span className="field-hint">
                        {t("donations.batchStockNote")} · {formatDate(batch.expiry_date, lang)}
                      </span>
                    )}
                  </label>

                  {batch && (
                    <div className="batch-donate-summary">
                      <div>
                        <span>{t("donations.bestBefore")}</span>
                        <strong>{formatDateTime(`${batch.expiry_date}T23:59:59+05:30`, lang)}</strong>
                      </div>
                      <div>
                        <span>{t("batches.stockLabel")}</span>
                        <strong>{formatNumber(batch.quantity_remaining, lang)}</strong>
                      </div>
                    </div>
                  )}

                  <div className="field-row">
                    <label className="field">
                      <span className="field-label">
                        {t("donations.quantity")} <em>*</em>
                      </span>
                      <input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={batch ? batch.quantity_remaining : undefined}
                        step={1}
                        value={quantity}
                        onChange={(e) => setQuantity(e.target.value)}
                        className={fieldErrors.quantity ? "has-error" : ""}
                      />
                      {fieldErrors.quantity && <span className="field-error">{fieldErrors.quantity}</span>}
                    </label>
                    <label className="field">
                      <span className="field-label">{t("donations.foodType")}</span>
                      <select value={foodType} onChange={(e) => setFoodType(e.target.value as FoodType)}>
                        {FOOD_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {t(FOOD_TYPE_KEY[type])}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </>
              )}
            </div>
          )}

          {source === "prepared" && (
            <div className="form-stack donate-fields">
              <div className="field-row">
                <label className="field">
                  <span className="field-label">
                    {t("donations.foodName")} <em>*</em>
                  </span>
                  <input
                    value={foodName}
                    onChange={(e) => setFoodName(e.target.value)}
                    placeholder={t("donations.foodNamePlaceholder")}
                    className={fieldErrors.foodName ? "has-error" : ""}
                  />
                  {fieldErrors.foodName && <span className="field-error">{fieldErrors.foodName}</span>}
                </label>
                <label className="field">
                  <span className="field-label">{t("donations.brand")}</span>
                  <input
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder={t("donations.brandPlaceholder")}
                  />
                </label>
              </div>

              <div className="field-row field-row-3">
                <label className="field">
                  <span className="field-label">
                    {t("donations.foodType")} <em>*</em>
                  </span>
                  <select value={foodType} onChange={(e) => setFoodType(e.target.value as FoodType)}>
                    {FOOD_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {t(FOOD_TYPE_KEY[type])}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">
                    {t("donations.quantity")} <em>*</em>
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    step={1}
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className={fieldErrors.quantity ? "has-error" : ""}
                  />
                  {fieldErrors.quantity && <span className="field-error">{fieldErrors.quantity}</span>}
                </label>
                <label className="field">
                  <span className="field-label">{t("donations.unit")}</span>
                  <select value={unit} onChange={(e) => setUnit(e.target.value as DonationUnit)}>
                    {DONATION_UNITS.map((item) => (
                      <option key={item} value={item}>
                        {t(UNIT_KEY[item])}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.unit && <span className="field-error">{fieldErrors.unit}</span>}
                </label>
              </div>

              <label className="field">
                <span className="field-label">
                  {t("donations.bestBefore")} <em>*</em>
                </span>
                <input
                  type="datetime-local"
                  value={bestBefore}
                  min={pickupLowerInput()}
                  onChange={(e) => {
                    setBestBefore(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, bestBefore: "" }));
                  }}
                  className={fieldErrors.bestBefore ? "has-error" : ""}
                />
                {fieldErrors.bestBefore ? (
                  <span className="field-error">{fieldErrors.bestBefore}</span>
                ) : (
                  <span className="field-hint">{t("donations.bestBeforeHint")}</span>
                )}
              </label>
            </div>
          )}

          <div className="form-stack donate-fields donate-shared-fields">
            <div className="donate-subhead">
              <CalendarClock size={18} aria-hidden /> {t("donations.pickupWindow")}
            </div>
            <div className="field-row">
              <label className="field">
                <span className="field-label">{t("donations.windowStart")}</span>
                <input
                  type="datetime-local"
                  value={windowStart}
                  onChange={(e) => {
                    setWindowStart(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, window: "" }));
                  }}
                  className={fieldErrors.window ? "has-error" : ""}
                />
              </label>
              <label className="field">
                <span className="field-label">{t("donations.windowEnd")}</span>
                <input
                  type="datetime-local"
                  value={windowEnd}
                  min={windowStart || pickupLowerInput()}
                  max={windowUpperMax || undefined}
                  onChange={(e) => {
                    setWindowEnd(e.target.value);
                    setFieldErrors((prev) => ({ ...prev, window: "" }));
                  }}
                  className={fieldErrors.window ? "has-error" : ""}
                />
              </label>
            </div>
            {fieldErrors.window && <span className="field-error">{fieldErrors.window}</span>}

            <label className="field">
              <span className="field-label">
                {t("donations.pickupAddress")} <em>*</em>
              </span>
              <input
                value={pickupAddress}
                onChange={(e) => setPickupAddress(e.target.value)}
                placeholder={t("donations.pickupAddressPlaceholder")}
                className={fieldErrors.address ? "has-error" : ""}
              />
              {fieldErrors.address && <span className="field-error">{fieldErrors.address}</span>}
            </label>

            <div className="field-row">
              <label className="field">
                <span className="field-label">
                  {t("donations.contactName")} <em>*</em>
                </span>
                <input
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder={t("donations.contactNamePlaceholder")}
                  className={fieldErrors.contactName ? "has-error" : ""}
                />
                {fieldErrors.contactName && <span className="field-error">{fieldErrors.contactName}</span>}
              </label>
              <label className="field">
                <span className="field-label">
                  {t("donations.contactPhone")} <em>*</em>
                </span>
                <input
                  type="tel"
                  inputMode="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder={t("donations.contactPhonePlaceholder")}
                  className={fieldErrors.contactPhone ? "has-error" : ""}
                />
                {fieldErrors.contactPhone && <span className="field-error">{fieldErrors.contactPhone}</span>}
              </label>
            </div>

            {sharedNotesField}
          </div>
        </section>

        <section className="donate-ngo-section">
          <div className="section-heading">
            <div>
              <h2>{t("donations.ngoSectionTitle")}</h2>
              <p>{t("donations.ngoSectionHint")}</p>
            </div>
          </div>

          {selectedNgo && (
            <div className="selected-ngo-bar">
              <span className="selected-ngo-icon">
                <Check size={16} aria-hidden />
              </span>
              <strong>{t("donations.selectedNgo", { name: selectedNgo.name })}</strong>
              <button
                type="button"
                className="icon-btn icon-btn-soft"
                onClick={() => setSelectedNgo(null)}
                aria-label={t("common.close")}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {fieldErrors.ngo && <span className="field-error">{fieldErrors.ngo}</span>}

          <NgoFinder
            mode="select"
            selectedNgoId={selectedNgo?.id ?? null}
            foodTypePreset={foodType}
            onSelect={(ngo) => {
              setSelectedNgo(ngo);
              setFieldErrors((prev) => ({ ...prev, ngo: "" }));
            }}
          />
        </section>

        <section className="card donate-safety-card">
          <div className="safety-head">
            <span className="title-icon icon-green">
              <ShieldCheck size={22} aria-hidden />
            </span>
            <div>
              <h2>{t("donations.safetyTitle")}</h2>
            </div>
          </div>
          <label className={`safety-check ${safetyConfirmed ? "checked" : ""}`}>
            <input
              type="checkbox"
              checked={safetyConfirmed}
              onChange={(e) => {
                setSafetyConfirmed(e.target.checked);
                setFieldErrors((prev) => ({ ...prev, safety: "" }));
              }}
            />
            <span>{t("donations.safetyCheck")}</span>
          </label>
          {fieldErrors.safety && <span className="field-error">{fieldErrors.safety}</span>}

          {(formError || Object.keys(fieldErrors).length > 0) && (
            <div className="form-error" role="alert">
              <CircleAlert size={17} aria-hidden /> {formError || t("register.errForm")}
            </div>
          )}

          <div className="donate-submit-row">
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
              {submitting ? <Spinner size={19} /> : <HandHeart size={20} aria-hidden />}
              {submitting ? t("donations.submitting") : t("donations.submit")}
            </button>
          </div>
        </section>
      </form>
    </div>
  );
}
