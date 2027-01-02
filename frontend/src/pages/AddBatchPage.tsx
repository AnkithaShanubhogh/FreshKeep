import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BrowserMultiFormatReader } from "@zxing/browser";
import {
  ArrowLeft,
  ArrowRight,
  Barcode,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Image as ImageIcon,
  Info,
  Keyboard,
  PackageCheck,
  ScanBarcode,
  Sparkles,
  Store,
} from "lucide-react";
import { ErrorBanner, InlineNotice, PageHeader, Spinner, StatusPill } from "../components/ui";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { addDays, diffDays, formatDate, formatMoney, isValidBarcode, roundMoney, todayIST } from "../lib/dates";
import type { AppSettings, BatchCreateInput, BatchStatus, Product, Supplier } from "../types";

type Step = "scan" | "details" | "review" | "success";

function classify(days: number, settings: AppSettings): "red" | "yellow" | "green" {
  if (days <= settings.red_days) return "red";
  if (days <= settings.yellow_days) return "yellow";
  return "green";
}

function previewState(expiry: string, deadline: string, settings: AppSettings): { status: BatchStatus; expiryState: string; returnState: "open" | "closed" } {
  const today = todayIST();
  const dExp = diffDays(today, expiry);
  const dRet = diffDays(today, deadline);
  const expiryUrgency = classify(dExp, settings);
  const expiryState = dExp < 0 ? "expired" : expiryUrgency;
  const returnOpen = dRet >= 0;
  const statuses = [expiryUrgency];
  if (returnOpen) statuses.push(classify(dRet, settings));
  const status = statuses.includes("red") ? "red" : statuses.includes("yellow") ? "yellow" : "green";
  return { status, expiryState, returnState: returnOpen ? "open" : "closed" };
}

function deadlineFor(expiry: string, supplier: Supplier | undefined): string {
  if (!expiry) return "";
  if (!supplier) return "";
  return supplier.return_rule === "AFTER_EXPIRY"
    ? addDays(expiry, supplier.return_window_days)
    : addDays(expiry, -supplier.return_window_days);
}

export default function AddBatchPage() {
  const { t, lang, errorText } = useI18n();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>("scan");
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    red_days: 3,
    yellow_days: 7,
    business_name: "",
    store_type: "grocery",
    city: null,
  });
  const [loadError, setLoadError] = useState<string | null>(null);

  // scan state
  const [barcodeInput, setBarcodeInput] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupNotice, setLookupNotice] = useState<{ tone: "success" | "info" | "danger"; key: string } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<{ stop: () => void } | null>(null);

  // product & batch fields
  const [productId, setProductId] = useState<number | null>(null);
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [category, setCategory] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [isFood, setIsFood] = useState(true);
  const [supplierId, setSupplierId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [costPrice, setCostPrice] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedBatch, setSavedBatch] = useState<{ name: string; deadline: string; code: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoadError(null);
    try {
      const [supplierList, settingsData] = await Promise.all([api.listSuppliers(false), api.getSettings()]);
      setSuppliers(supplierList);
      setSettings(settingsData);
    } catch (err) {
      setLoadError(normalizeError(err));
    }
  }, []);

  useEffect(() => {
    void loadData();
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadData]);

  function stopCamera() {
    if (controlsRef.current) {
      try {
        controlsRef.current.stop();
      } catch {
        // ignore
      }
      controlsRef.current = null;
    }
    setCameraOn(false);
    setCameraStarting(false);
  }

  const applyProduct = (product: Product, code: string) => {
    setProductId(product.id ?? null);
    setBarcode(product.barcode || code);
    setName(product.name || "");
    setBrand(product.brand || "");
    setCategory(product.category || "");
    setImageUrl(product.image_url || "");
    setIsFood(product.is_food !== false);
  };

  const runLookup = useCallback(
    async (rawCode: string, fromCamera = false) => {
      const code = rawCode.trim();
      if (!isValidBarcode(code)) {
        setLookupNotice({ tone: "danger", key: "add.invalidBarcode" });
        return;
      }
      setLookupNotice(null);
      setLookupBusy(true);
      try {
        const result = await api.lookupBarcode(code);
        if (result.found && result.product) {
          applyProduct(result.product, code);
          setLookupNotice({ tone: "success", key: result.source === "local" ? "add.foundLocal" : "add.foundOff" });
        } else {
          setProductId(null);
          setBarcode(code);
          setName("");
          setBrand("");
          setCategory("");
          setImageUrl("");
          setIsFood(true);
          setLookupNotice({ tone: "info", key: "add.notFound" });
        }
        if (fromCamera) setBarcodeInput(code);
        setFieldErrors({});
        setStep("details");
      } catch (err) {
        const codeKey = normalizeError(err);
        if (codeKey === "INVALID_BARCODE" || codeKey === "SESSION_EXPIRED") {
          setLookupNotice({ tone: "danger", key: codeKey === "INVALID_BARCODE" ? "add.invalidBarcode" : "add.lookupFailed" });
        } else {
          setLookupNotice({ tone: "danger", key: "add.lookupFailed" });
        }
      } finally {
        setLookupBusy(false);
      }
    },
    [],
  );

  async function startCamera() {
    setScanError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanError("add.cameraUnsupported");
      return;
    }
    setCameraStarting(true);
    try {
      const reader = new BrowserMultiFormatReader(undefined, { delayBetweenScanAttempts: 250 });
      const controls = await reader.decodeFromConstraints(
        { video: { facingMode: { ideal: "environment" } } },
        videoRef.current || undefined,
        (result) => {
          if (result) {
            const text = result.getText();
            stopCamera();
            setScanError(null);
            void runLookup(text, true);
          }
        },
      );
      controlsRef.current = controls;
      setCameraOn(true);
    } catch {
      setScanError("add.cameraError");
    } finally {
      setCameraStarting(false);
    }
  }

  function handleManualLookup(event: FormEvent) {
    event.preventDefault();
    void runLookup(barcodeInput);
  }

  function skipScan() {
    stopCamera();
    setLookupNotice(null);
    setProductId(null);
    setBarcode("");
    setName("");
    setBrand("");
    setCategory("");
    setImageUrl("");
    setIsFood(true);
    setFieldErrors({});
    setStep("details");
  }

  const selectedSupplier = useMemo(
    () => suppliers.find((s) => String(s.id) === supplierId),
    [suppliers, supplierId],
  );

  const deadline = useMemo(() => deadlineFor(expiryDate, selectedSupplier), [expiryDate, selectedSupplier]);
  const qtyNum = Number(quantity);
  const costNum = Number(costPrice);
  const previewRefund = useMemo(() => {
    if (!selectedSupplier || !Number.isFinite(qtyNum) || qtyNum <= 0 || !Number.isFinite(costNum) || costNum < 0) return 0;
    return roundMoney((qtyNum * costNum * selectedSupplier.refund_percentage) / 100);
  }, [qtyNum, costNum, selectedSupplier]);

  const preview = useMemo(() => {
    if (!deadline || !expiryDate) return null;
    return previewState(expiryDate, deadline, settings);
  }, [deadline, expiryDate, settings]);

  function validateDetails(): boolean {
    const errors: Record<string, string> = {};
    if (!name.trim()) errors.name = "add.productError";
    if (!supplierId) errors.supplier = "add.supplierError";
    if (!Number.isInteger(qtyNum) || qtyNum < 1) errors.quantity = "add.quantityError";
    if (costPrice.trim() === "" || !Number.isFinite(costNum) || costNum < 0) errors.cost = "add.costError";
    if (!expiryDate) errors.expiry = "add.expiryError";
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  function handleDetailsSubmit(event: FormEvent) {
    event.preventDefault();
    if (validateDetails()) {
      setSaveError(null);
      setStep("review");
    }
  }

  async function saveBatch() {
    if (!validateDetails() || saving) return;
    setSaving(true);
    setSaveError(null);
    const payload: BatchCreateInput = {
      product: {
        id: productId,
        barcode: barcode.trim() || null,
        name: name.trim(),
        brand: brand.trim() || null,
        category: category.trim() || null,
        image_url: imageUrl || null,
        is_food: isFood,
      },
      supplier_id: Number(supplierId),
      quantity: qtyNum,
      cost_price: costNum,
      expiry_date: expiryDate,
    };
    try {
      const created = await api.createBatch(payload);
      setSavedBatch({ name: created.product.name, deadline: created.return_deadline, code: created.code });
      setStep("success");
    } catch (err) {
      setSaveError(errorText(normalizeError(err)));
    } finally {
      setSaving(false);
    }
  }

  function resetForAnother() {
    setProductId(null);
    setBarcode("");
    setBarcodeInput("");
    setName("");
    setBrand("");
    setCategory("");
    setImageUrl("");
    setIsFood(true);
    setSupplierId("");
    setQuantity("1");
    setCostPrice("");
    setExpiryDate("");
    setFieldErrors({});
    setLookupNotice(null);
    setScanError(null);
    setSaveError(null);
    setSavedBatch(null);
    setStep("scan");
    void loadData();
  }

  const storeType = settings.store_type;
  const storeHintKey =
    storeType === "produce"
      ? "add.storeProduceHint"
      : storeType === "restaurant"
        ? "add.storeRestaurantHint"
        : "add.storeGroceryHint";
  const namePlaceholderKey =
    storeType === "produce"
      ? "add.namePlaceholderProduce"
      : storeType === "restaurant"
        ? "add.namePlaceholderRestaurant"
        : "add.namePlaceholderGrocery";
  const categoryPlaceholderKey =
    storeType === "produce"
      ? "add.categoryPlaceholderProduce"
      : storeType === "restaurant"
        ? "add.categoryPlaceholderRestaurant"
        : "add.categoryPlaceholderGrocery";

  const steps: { key: Step; label: string }[] = [
    { key: "scan", label: t("add.step1") },
    { key: "details", label: t("add.step2") },
    { key: "review", label: t("add.step3") },
  ];
  const stepIndex = step === "scan" ? 0 : step === "details" ? 1 : 2;

  if (step === "success" && savedBatch) {
    return (
      <div className="page-stack add-page">
        <div className="success-card card">
          <div className="success-burst" aria-hidden>
            <span />
            <span />
            <span />
            <span />
          </div>
          <div className="success-icon">
            <CheckCircle2 size={46} aria-hidden />
          </div>
          <h1>{t("add.successTitle")}</h1>
          <p>{t("add.successText", { name: savedBatch.name, date: formatDate(savedBatch.deadline, lang) })}</p>
          <div className="success-meta">
            <span className="batch-code-chip">{savedBatch.code}</span>
            <StatusPill status={preview?.status || "green"} />
          </div>
          <div className="success-actions">
            <button type="button" className="btn btn-primary btn-lg" onClick={resetForAnother}>
              <ScanBarcode size={20} aria-hidden /> {t("add.addAnother")}
            </button>
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => navigate("/batches")}>
              {t("add.viewBatches")} <ArrowRight size={18} aria-hidden />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-stack add-page">
      <PageHeader
        title={t("add.title")}
        subtitle={t("add.subtitle")}
        actions={
          <button type="button" className="btn btn-secondary" onClick={() => navigate("/batches")}>
            <ArrowLeft size={18} aria-hidden /> {t("batches.title")}
          </button>
        }
      />

      {loadError && <ErrorBanner message={errorText(loadError)} onRetry={() => void loadData()} />}

      <ol className="stepper" aria-label={t("add.title")}>
        {steps.map((item, index) => (
          <li key={item.key} className={`step ${index === stepIndex ? "active" : ""} ${index < stepIndex ? "done" : ""}`}>
            <span className="step-num">{index < stepIndex ? <Check size={16} aria-hidden /> : index + 1}</span>
            <span className="step-label">{item.label}</span>
            {index < steps.length - 1 && <span className="step-line" aria-hidden />}
          </li>
        ))}
      </ol>

      {step === "scan" && (
        <div className="scan-layout">
          <section className="card scanner-card">
            <div className="card-title-row">
              <span className="title-icon icon-purple">
                <Camera size={22} aria-hidden />
              </span>
              <div>
                <h2>{t("add.scanTitle")}</h2>
                <p>{t("add.scanHint")}</p>
              </div>
            </div>

            <div className={`camera-stage ${cameraOn ? "is-on" : ""}`}>
              <video ref={videoRef} muted playsInline className="camera-video" />
              {!cameraOn && (
                <div className="camera-placeholder">
                  <div className="scan-frame" aria-hidden>
                    <span className="scan-line" />
                  </div>
                  <Barcode size={44} aria-hidden />
                  <p>{cameraStarting ? t("add.cameraStarting") : t("add.scanHint")}</p>
                </div>
              )}
              {cameraOn && (
                <div className="camera-overlay" aria-hidden>
                  <span className="scan-line" />
                </div>
              )}
            </div>

            {scanError && (
              <InlineNotice tone="warning">
                <CircleAlert size={18} aria-hidden /> {t(scanError as "add.cameraError")} {scanError !== "add.cameraUnsupported" && <small>{t("add.cameraSecure")}</small>}
              </InlineNotice>
            )}

            {cameraOn ? (
              <button type="button" className="btn btn-secondary btn-block" onClick={stopCamera}>
                <CameraOff size={18} aria-hidden /> {t("add.stopCamera")}
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-lg btn-block" onClick={() => void startCamera()} disabled={cameraStarting}>
                {cameraStarting ? <Spinner size={18} /> : <Camera size={20} aria-hidden />}
                {cameraStarting ? t("add.cameraStarting") : t("add.startCamera")}
              </button>
            )}
          </section>

          <section className="card manual-card">
            <div className="card-title-row">
              <span className="title-icon icon-teal">
                <Keyboard size={22} aria-hidden />
              </span>
              <div>
                <h2>{t("add.barcodeLabel")}</h2>
                <p>{t("add.manualHint")}</p>
              </div>
            </div>

            <form onSubmit={handleManualLookup} className="form-stack">
              <label className="field">
                <span className="field-label">{t("add.barcodeLabel")}</span>
                <div className="input-with-icon">
                  <Barcode size={19} aria-hidden />
                  <input
                    inputMode="numeric"
                    autoComplete="off"
                    value={barcodeInput}
                    onChange={(e) => {
                      setBarcodeInput(e.target.value);
                      if (lookupNotice) setLookupNotice(null);
                    }}
                    placeholder={t("add.barcodePlaceholder")}
                  />
                </div>
              </label>

              {lookupNotice && (
                <InlineNotice tone={lookupNotice.tone === "success" ? "success" : lookupNotice.tone === "danger" ? "danger" : "info"}>
                  <Info size={18} aria-hidden /> {t(lookupNotice.key as "add.notFound")}
                </InlineNotice>
              )}

              <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={lookupBusy}>
                {lookupBusy ? <Spinner size={18} /> : <Sparkles size={19} aria-hidden />}
                {lookupBusy ? t("add.lookingUp") : t("add.lookup")}
              </button>
            </form>

            <div className="or-divider">
              <span>{t("common.optional")}</span>
            </div>

            <button type="button" className="btn btn-secondary btn-lg btn-block" onClick={skipScan}>
              <PackageCheck size={19} aria-hidden /> {t("add.skipScan")} <ChevronRight size={18} aria-hidden />
            </button>
          </section>
        </div>
      )}

      {step === "details" && (
        <form onSubmit={handleDetailsSubmit} className="details-layout" noValidate>
          {lookupNotice && (
            <InlineNotice tone={lookupNotice.tone === "success" ? "success" : lookupNotice.tone === "danger" ? "danger" : "info"}>
              <Info size={18} aria-hidden /> {t(lookupNotice.key as "add.notFound")}
            </InlineNotice>
          )}

          <div className="details-grid">
            <section className="card">
              <div className="card-title-row">
                <span className="title-icon icon-purple">
                  <PackageCheck size={22} aria-hidden />
                </span>
                <div>
                  <h2>{t("add.productTitle")}</h2>
                  <p>{t("add.productHint")}</p>
                </div>
              </div>

              {imageUrl && (
                <div className="product-preview">
                  <img src={imageUrl} alt={t("batches.productImageAlt", { name: name || t("common.product") })} />
                  <span>
                    <ImageIcon size={15} aria-hidden /> {t("add.foundOff")}
                  </span>
                </div>
              )}

              {barcode && (
                <div className="barcode-chip">
                  <Barcode size={16} aria-hidden /> {t("add.barcodeLabel")}: <strong>{barcode}</strong>
                </div>
              )}

              <InlineNotice tone="info">
                <Store size={18} aria-hidden /> {t(storeHintKey)}
              </InlineNotice>

              <div className="form-stack">
                <label className="field">
                  <span className="field-label">
                    {t("add.productName")} <em>*</em>
                  </span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t(namePlaceholderKey)}
                    className={fieldErrors.name ? "has-error" : ""}
                    autoFocus={!imageUrl}
                  />
                  {fieldErrors.name && <span className="field-error">{t(fieldErrors.name as "add.productError")}</span>}
                </label>

                <div className="field-row">
                  <label className="field">
                    <span className="field-label">{t("add.brand")}</span>
                    <input value={brand} onChange={(e) => setBrand(e.target.value)} placeholder={t("add.brandPlaceholder")} />
                  </label>
                  <label className="field">
                    <span className="field-label">{t("add.category")}</span>
                    <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder={t(categoryPlaceholderKey)} />
                  </label>
                </div>

                <label className={`check-line is-food-check ${isFood ? "is-checked" : ""}`}>
                  <input type="checkbox" checked={isFood} onChange={(e) => setIsFood(e.target.checked)} />
                  <span>
                    <strong>{t("add.isFood")}</strong>
                    <small className="field-hint">{t("add.isFoodHint")}</small>
                  </span>
                </label>
              </div>
            </section>

            <section className="card">
              <div className="card-title-row">
                <span className="title-icon icon-teal">
                  <Store size={22} aria-hidden />
                </span>
                <div>
                  <h2>{t("add.batchTitle")}</h2>
                  <p>{t("add.batchHint")}</p>
                </div>
              </div>

              <div className="form-stack">
                <label className="field">
                  <span className="field-label">
                    {t("add.supplier")} <em>*</em>
                  </span>
                  <select
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className={fieldErrors.supplier ? "has-error" : ""}
                  >
                    <option value="">{t("add.chooseSupplier")}</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </select>
                  {fieldErrors.supplier && <span className="field-error">{t(fieldErrors.supplier as "add.supplierError")}</span>}
                  {suppliers.length === 0 && (
                    <span className="field-hint">
                      {t("add.noSuppliers")} {t("add.addSupplierFirst")}{" "}
                      <Link to="/suppliers">{t("suppliers.addSupplier")}</Link>
                    </span>
                  )}
                  {selectedSupplier && (
                    <span className="supplier-rule-hint">
                      <Sparkles size={14} aria-hidden />{" "}
                      {selectedSupplier.return_rule === "AFTER_EXPIRY"
                        ? t("batches.ruleAfter", { window: selectedSupplier.return_window_days })
                        : t("batches.ruleBefore", { window: selectedSupplier.return_window_days })}
                      {" · "}
                      {t("batches.refundPct", { pct: selectedSupplier.refund_percentage })}
                    </span>
                  )}
                </label>

                <div className="field-row">
                  <label className="field">
                    <span className="field-label">
                      {t("add.quantity")} <em>*</em>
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
                    {fieldErrors.quantity && <span className="field-error">{t(fieldErrors.quantity as "add.quantityError")}</span>}
                  </label>
                  <label className="field">
                    <span className="field-label">
                      {t("add.costPrice")} <em>*</em>
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="0.01"
                      value={costPrice}
                      onChange={(e) => setCostPrice(e.target.value)}
                      placeholder="0.00"
                      className={fieldErrors.cost ? "has-error" : ""}
                    />
                    {fieldErrors.cost && <span className="field-error">{t(fieldErrors.cost as "add.costError")}</span>}
                  </label>
                </div>

                <label className="field">
                  <span className="field-label">
                    {t("add.expiryDate")} <em>*</em>
                  </span>
                  <input
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className={fieldErrors.expiry ? "has-error" : ""}
                  />
                  {fieldErrors.expiry && <span className="field-error">{t(fieldErrors.expiry as "add.expiryError")}</span>}
                </label>

                {preview && selectedSupplier && (
                  <div className="live-preview">
                    <div>
                      <span>{t("add.previewDeadline")}</span>
                      <strong>{formatDate(deadline, lang)}</strong>
                    </div>
                    <div>
                      <span>{t("add.previewRefund")}</span>
                      <strong>{formatMoney(previewRefund, lang)}</strong>
                    </div>
                    <StatusPill status={preview.status} size="sm" />
                  </div>
                )}

                {preview && preview.returnState === "closed" && (
                  <InlineNotice tone="warning">
                    <CircleAlert size={18} aria-hidden /> {t("add.returnWindowClosed")}
                  </InlineNotice>
                )}
                {preview && preview.expiryState === "expired" && (
                  <InlineNotice tone="warning">
                    <CircleAlert size={18} aria-hidden /> {t("add.expiredWarning")}
                  </InlineNotice>
                )}
              </div>
            </section>
          </div>

          <div className="sticky-actions">
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => setStep("scan")}>
              <ArrowLeft size={18} aria-hidden /> {t("add.backToScan")}
            </button>
            <button type="submit" className="btn btn-primary btn-lg">
              {t("add.continue")} <ArrowRight size={18} aria-hidden />
            </button>
          </div>
        </form>
      )}

      {step === "review" && preview && selectedSupplier && (
        <div className="review-layout">
          <section className="card review-card">
            <div className="card-title-row">
              <span className="title-icon icon-purple">
                <ClipboardIcon />
              </span>
              <div>
                <h2>{t("add.reviewTitle")}</h2>
                <p>{t("add.reviewHint")}</p>
              </div>
            </div>

            <div className="review-product">
              {imageUrl ? (
                <img src={imageUrl} alt={t("batches.productImageAlt", { name })} />
              ) : (
                <div className="product-thumb tone-violet review-thumb">{name.slice(0, 2).toUpperCase()}</div>
              )}
              <div>
                <h3>{name}</h3>
                <p>{[brand, category].filter(Boolean).join(" · ") || t("common.product")}</p>
                {barcode && (
                  <span className="barcode-chip">
                    <Barcode size={14} aria-hidden /> {barcode}
                  </span>
                )}
              </div>
              <StatusPill status={preview.status} />
            </div>

            <div className="review-grid">
              <div className="review-item">
                <span>{t("common.supplier")}</span>
                <strong>{selectedSupplier.name}</strong>
                <small>
                  {selectedSupplier.return_rule === "AFTER_EXPIRY"
                    ? t("batches.ruleAfter", { window: selectedSupplier.return_window_days })
                    : t("batches.ruleBefore", { window: selectedSupplier.return_window_days })}
                </small>
              </div>
              <div className="review-item">
                <span>{t("add.quantity")}</span>
                <strong>{qtyNum}</strong>
                <small>
                  {t("add.costPrice")}: {formatMoney(costNum, lang)}
                </small>
              </div>
              <div className="review-item">
                <span>{t("add.previewExpiry")}</span>
                <strong>{formatDate(expiryDate, lang)}</strong>
              </div>
              <div className="review-item review-highlight">
                <span>{t("add.previewDeadline")}</span>
                <strong>{formatDate(deadline, lang)}</strong>
                <small>{t("batches.returnByLabel")}</small>
              </div>
              <div className="review-item review-highlight-green">
                <span>{t("add.previewRefund")}</span>
                <strong>{formatMoney(previewRefund, lang)}</strong>
                <small>{t("batches.refundPct", { pct: selectedSupplier.refund_percentage })}</small>
              </div>
              <div className="review-item">
                <span>{t("add.previewStatus")}</span>
                <strong>
                  <StatusPill status={preview.status} size="sm" />
                </strong>
                <small>{t(`status.${preview.status}Hint`)}</small>
              </div>
            </div>

            {preview.returnState === "closed" && (
              <InlineNotice tone="warning">
                <CircleAlert size={18} aria-hidden /> {t("add.returnWindowClosed")}
              </InlineNotice>
            )}
            {preview.expiryState === "expired" && (
              <InlineNotice tone="warning">
                <CircleAlert size={18} aria-hidden /> {t("add.expiredWarning")}
              </InlineNotice>
            )}
            {saveError && (
              <InlineNotice tone="danger">
                <CircleAlert size={18} aria-hidden /> {saveError}
              </InlineNotice>
            )}
          </section>

          <div className="sticky-actions">
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => setStep("details")} disabled={saving}>
              <ArrowLeft size={18} aria-hidden /> {t("common.back")}
            </button>
            <button type="button" className="btn btn-primary btn-lg" onClick={() => void saveBatch()} disabled={saving}>
              {saving ? <Spinner size={18} /> : <Check size={19} aria-hidden />}
              {saving ? t("add.saving") : t("add.saveBatch")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ClipboardIcon() {
  return <PackageCheck size={22} aria-hidden />;
}
