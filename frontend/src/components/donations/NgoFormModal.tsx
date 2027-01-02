import { useEffect, useState, type FormEvent } from "react";
import { CircleAlert, MapPin, Save, Search, ShieldCheck } from "lucide-react";
import { InlineNotice, Modal, Spinner } from "../ui";
import { FOOD_TYPES, FOOD_TYPE_KEY } from "../DonationBits";
import { useToast } from "../../contexts/ToastContext";
import { useI18n } from "../../i18n";
import { api, normalizeError } from "../../lib/api";
import { EMAIL_RE, PINCODE_RE, isValidPhone } from "../../lib/validation";
import type { FoodType, Ngo, NgoInput } from "../../types";

interface NgoFormModalProps {
  open: boolean;
  ngo: Ngo | null;
  onClose: () => void;
  onSaved: () => void;
}

interface FormState {
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address_line: string;
  area: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  pickup_hours: string;
  notes: string;
  latitude: string;
  longitude: string;
  accepted_food_types: FoodType[];
  is_active: boolean;
  is_verified: boolean;
  accepting_donations: boolean;
}

function initialState(ngo: Ngo | null): FormState {
  if (!ngo) {
    return {
      name: "",
      contact_person: "",
      phone: "",
      email: "",
      address_line: "",
      area: "",
      city: "",
      district: "Dakshina Kannada",
      state: "Karnataka",
      pincode: "",
      pickup_hours: "",
      notes: "",
      latitude: "",
      longitude: "",
      accepted_food_types: ["packaged"],
      is_active: true,
      is_verified: false,
      accepting_donations: true,
    };
  }
  return {
    name: ngo.name,
    contact_person: ngo.contact_person,
    phone: ngo.phone,
    email: ngo.email || "",
    address_line: ngo.address_line,
    area: ngo.area || "",
    city: ngo.city,
    district: ngo.district || "",
    state: ngo.state || "Karnataka",
    pincode: ngo.pincode || "",
    pickup_hours: ngo.pickup_hours || "",
    notes: ngo.notes || "",
    latitude: ngo.latitude != null ? String(ngo.latitude) : "",
    longitude: ngo.longitude != null ? String(ngo.longitude) : "",
    accepted_food_types: [...ngo.accepted_food_types],
    is_active: ngo.is_active,
    is_verified: ngo.is_verified,
    accepting_donations: ngo.accepting_donations,
  };
}

export default function NgoFormModal({ open, ngo, onClose, onSaved }: NgoFormModalProps) {
  const { t, errorText } = useI18n();
  const { showToast } = useToast();
  const [form, setForm] = useState<FormState>(() => initialState(ngo));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [geocodeQuery, setGeocodeQuery] = useState("");
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeNotice, setGeocodeNotice] = useState<{ tone: "success" | "info" | "warning"; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm(initialState(ngo));
    setErrors({});
    setFormError(null);
    setGeocodeQuery("");
    setGeocodeNotice(null);
  }, [open, ngo]);

  function update<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: "" }));
    setFormError(null);
  }

  function toggleFoodType(type: FoodType) {
    setForm((prev) => {
      const has = prev.accepted_food_types.includes(type);
      return {
        ...prev,
        accepted_food_types: has
          ? prev.accepted_food_types.filter((item) => item !== type)
          : [...prev.accepted_food_types, type],
      };
    });
    setErrors((prev) => ({ ...prev, accepted_food_types: "" }));
  }

  async function handleGeocode() {
    const query = geocodeQuery.trim();
    if (query.length < 3 || geocoding) return;
    setGeocoding(true);
    setGeocodeNotice(null);
    try {
      const result = await api.geocodeNgo(query);
      if (result.found && result.latitude != null && result.longitude != null) {
        setForm((prev) => ({
          ...prev,
          latitude: String(result.latitude),
          longitude: String(result.longitude),
        }));
        setErrors((prev) => ({ ...prev, coordinates: "" }));
        setGeocodeNotice({
          tone: "success",
          text: t("ngos.geocodeFound", { name: result.display_name || query }),
        });
      } else {
        setGeocodeNotice({ tone: "warning", text: t("ngos.geocodeNotFound") });
      }
    } catch {
      setGeocodeNotice({ tone: "warning", text: t("ngos.geocodeFailed") });
    } finally {
      setGeocoding(false);
    }
  }

  function buildPayload(): NgoInput | null {
    const nextErrors: Record<string, string> = {};
    if (form.name.trim().length < 2) nextErrors.name = t("ngos.errName");
    if (form.contact_person.trim().length < 2) nextErrors.contact_person = t("ngos.errContactPerson");
    if (!isValidPhone(form.phone)) nextErrors.phone = t("ngos.errPhone");
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) nextErrors.email = t("ngos.errEmail");
    if (form.address_line.trim().length < 3) nextErrors.address_line = t("ngos.errAddress");
    if (form.city.trim().length < 2) nextErrors.city = t("ngos.errCity");
    if (form.state.trim().length < 1) nextErrors.state = t("ngos.errState");
    if (form.pincode.trim() && !PINCODE_RE.test(form.pincode.trim())) nextErrors.pincode = t("ngos.errPincode");
    if (form.accepted_food_types.length === 0) nextErrors.accepted_food_types = t("ngos.errFoodTypes");

    const latRaw = form.latitude.trim();
    const lngRaw = form.longitude.trim();
    if (latRaw !== "" || lngRaw !== "") {
      if (latRaw === "" || lngRaw === "") {
        nextErrors.coordinates = t("ngos.errCoordinates");
      } else {
        const lat = Number(latRaw);
        const lng = Number(lngRaw);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          nextErrors.coordinates = t("ngos.errCoordinates");
        } else if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          nextErrors.coordinates = t("ngos.errCoordsRange");
        }
      }
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return null;

    const latitude = latRaw === "" ? null : Number(latRaw);
    const longitude = lngRaw === "" ? null : Number(lngRaw);
    const payload: NgoInput = {
      name: form.name.trim(),
      contact_person: form.contact_person.trim(),
      phone: form.phone.trim(),
      email: form.email.trim() || null,
      address_line: form.address_line.trim(),
      area: form.area.trim() || null,
      city: form.city.trim(),
      district: form.district.trim() || null,
      state: form.state.trim(),
      pincode: form.pincode.trim() || null,
      latitude,
      longitude,
      accepted_food_types: form.accepted_food_types,
      pickup_hours: form.pickup_hours.trim() || null,
      notes: form.notes.trim() || null,
    };
    if (ngo) {
      payload.is_active = form.is_active;
      payload.is_verified = form.is_verified;
      payload.accepting_donations = form.accepting_donations;
    }
    return payload;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    const payload = buildPayload();
    if (!payload) return;
    setSaving(true);
    setFormError(null);
    try {
      if (ngo) {
        await api.updateNgo(ngo.id, payload);
        showToast(t("ngos.updated"));
      } else {
        await api.createNgo(payload);
        showToast(t("ngos.created"));
      }
      onSaved();
      onClose();
    } catch (err) {
      setFormError(errorText(normalizeError(err)));
    } finally {
      setSaving(false);
    }
  }

  const geocodeDisabled = geocoding || geocodeQuery.trim().length < 3;

  return (
    <Modal
      open={open}
      title={ngo ? t("ngos.formEditTitle") : t("ngos.formAddTitle")}
      hint={t("ngos.formHint")}
      onClose={() => !saving && onClose()}
      size="lg"
      footer={
        <>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
            {t("common.cancel")}
          </button>
          <button type="submit" form="ngo-form" className="btn btn-primary" disabled={saving}>
            {saving ? <Spinner size={16} /> : <Save size={17} aria-hidden />}
            {saving ? t("ngos.saving") : t("ngos.save")}
          </button>
        </>
      }
    >
      <form id="ngo-form" onSubmit={handleSubmit} className="form-stack ngo-form" noValidate>
        {formError && (
          <div className="form-error" role="alert">
            <CircleAlert size={17} aria-hidden /> {formError}
          </div>
        )}

        <div className="field-row">
          <label className="field">
            <span className="field-label">
              {t("ngos.name")} <em>*</em>
            </span>
            <input
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder={t("ngos.namePlaceholder")}
              className={errors.name ? "has-error" : ""}
              autoFocus
            />
            {errors.name && <span className="field-error">{errors.name}</span>}
          </label>
          <label className="field">
            <span className="field-label">
              {t("ngos.contactPerson")} <em>*</em>
            </span>
            <input
              value={form.contact_person}
              onChange={(e) => update("contact_person", e.target.value)}
              placeholder={t("ngos.contactPersonPlaceholder")}
              className={errors.contact_person ? "has-error" : ""}
            />
            {errors.contact_person && <span className="field-error">{errors.contact_person}</span>}
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            <span className="field-label">
              {t("ngos.phone")} <em>*</em>
            </span>
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => update("phone", e.target.value)}
              placeholder={t("ngos.phonePlaceholder")}
              className={errors.phone ? "has-error" : ""}
            />
            {errors.phone && <span className="field-error">{errors.phone}</span>}
          </label>
          <label className="field">
            <span className="field-label">{t("ngos.email")}</span>
            <input
              type="email"
              value={form.email}
              onChange={(e) => update("email", e.target.value)}
              placeholder={t("ngos.emailPlaceholder")}
              className={errors.email ? "has-error" : ""}
            />
            {errors.email && <span className="field-error">{errors.email}</span>}
          </label>
        </div>

        <label className="field">
          <span className="field-label">
            {t("ngos.addressLine")} <em>*</em>
          </span>
          <input
            value={form.address_line}
            onChange={(e) => update("address_line", e.target.value)}
            placeholder={t("ngos.addressLinePlaceholder")}
            className={errors.address_line ? "has-error" : ""}
          />
          {errors.address_line && <span className="field-error">{errors.address_line}</span>}
        </label>

        <div className="field-row">
          <label className="field">
            <span className="field-label">{t("ngos.area")}</span>
            <input
              value={form.area}
              onChange={(e) => update("area", e.target.value)}
              placeholder={t("ngos.areaPlaceholder")}
            />
          </label>
          <label className="field">
            <span className="field-label">
              {t("ngos.city")} <em>*</em>
            </span>
            <input
              value={form.city}
              onChange={(e) => update("city", e.target.value)}
              placeholder={t("ngos.cityPlaceholder")}
              className={errors.city ? "has-error" : ""}
            />
            {errors.city && <span className="field-error">{errors.city}</span>}
          </label>
        </div>

        <div className="field-row field-row-3">
          <label className="field">
            <span className="field-label">{t("ngos.district")}</span>
            <input value={form.district} onChange={(e) => update("district", e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">
              {t("ngos.state")} <em>*</em>
            </span>
            <input
              value={form.state}
              onChange={(e) => update("state", e.target.value)}
              className={errors.state ? "has-error" : ""}
            />
            {errors.state && <span className="field-error">{errors.state}</span>}
          </label>
          <label className="field">
            <span className="field-label">{t("ngos.pincode")}</span>
            <input
              inputMode="numeric"
              value={form.pincode}
              onChange={(e) => update("pincode", e.target.value)}
              placeholder={t("ngos.pincodePlaceholder")}
              className={errors.pincode ? "has-error" : ""}
            />
            {errors.pincode && <span className="field-error">{errors.pincode}</span>}
          </label>
        </div>

        <div className="field-row">
          <label className="field">
            <span className="field-label">{t("ngos.pickupHours")}</span>
            <input
              value={form.pickup_hours}
              onChange={(e) => update("pickup_hours", e.target.value)}
              placeholder={t("ngos.pickupHoursPlaceholder")}
            />
          </label>
          <label className="field">
            <span className="field-label">{t("ngos.notes")}</span>
            <input
              value={form.notes}
              onChange={(e) => update("notes", e.target.value)}
              placeholder={t("ngos.notesPlaceholder")}
            />
          </label>
        </div>

        <fieldset className="register-fieldset">
          <legend>
            {t("ngos.foodTypes")} <em>*</em>
          </legend>
          <p className="field-hint">{t("ngos.foodTypesHint")}</p>
          <div className="food-check-grid">
            {FOOD_TYPES.map((type) => {
              const checked = form.accepted_food_types.includes(type);
              return (
                <label key={type} className={`food-check ${checked ? "checked" : ""}`}>
                  <input type="checkbox" checked={checked} onChange={() => toggleFoodType(type)} />
                  <span>{t(FOOD_TYPE_KEY[type])}</span>
                </label>
              );
            })}
          </div>
          {errors.accepted_food_types && <span className="field-error">{errors.accepted_food_types}</span>}
        </fieldset>

        <div className="ngo-map-section">
          <div className="ngo-map-head">
            <MapPin size={17} aria-hidden />
            <span>{t("ngos.geocodeLabel")}</span>
          </div>
          <div className="geocode-row">
            <input
              value={geocodeQuery}
              onChange={(e) => setGeocodeQuery(e.target.value)}
              placeholder={t("ngos.geocodePlaceholder")}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleGeocode();
                }
              }}
            />
            <button type="button" className="btn btn-secondary" onClick={() => void handleGeocode()} disabled={geocodeDisabled}>
              {geocoding ? <Spinner size={16} /> : <Search size={16} aria-hidden />}
              {geocoding ? t("ngos.geocoding") : t("ngos.geocodeButton")}
            </button>
          </div>
          {geocodeNotice && (
            <InlineNotice tone={geocodeNotice.tone === "success" ? "success" : "warning"}>
              {geocodeNotice.tone === "success" ? <ShieldCheck size={17} aria-hidden /> : <CircleAlert size={17} aria-hidden />}
              {geocodeNotice.text}
            </InlineNotice>
          )}
          <div className="field-row">
            <label className="field">
              <span className="field-label">{t("register.latitude")}</span>
              <input
                inputMode="decimal"
                value={form.latitude}
                onChange={(e) => update("latitude", e.target.value)}
                placeholder="e.g. 13.3409"
                className={errors.coordinates ? "has-error" : ""}
              />
            </label>
            <label className="field">
              <span className="field-label">{t("register.longitude")}</span>
              <input
                inputMode="decimal"
                value={form.longitude}
                onChange={(e) => update("longitude", e.target.value)}
                placeholder="e.g. 74.7421"
                className={errors.coordinates ? "has-error" : ""}
              />
            </label>
          </div>
          {errors.coordinates && <span className="field-error">{errors.coordinates}</span>}
        </div>

        {ngo && (
          <div className="ngo-status-checks">
            <span className="field-label">{t("ngos.statusTitle")}</span>
            <label className="check-line">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => update("is_active", e.target.checked)}
              />
              <span>{t("ngos.activeLabel")}</span>
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={form.accepting_donations}
                onChange={(e) => update("accepting_donations", e.target.checked)}
              />
              <span>{t("ngos.acceptingLabel")}</span>
            </label>
            <label className="check-line">
              <input
                type="checkbox"
                checked={form.is_verified}
                onChange={(e) => update("is_verified", e.target.checked)}
              />
              <span>{t("ngos.verifiedLabel")}</span>
            </label>
            {!form.is_active && <p className="form-note">{t("ngos.inactiveHint")}</p>}
          </div>
        )}
      </form>
    </Modal>
  );
}
