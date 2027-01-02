import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  Building2,
  CircleAlert,
  HandHeart,
  MapPin,
  PauseCircle,
  Save,
  ShieldCheck,
} from "lucide-react";
import { FOOD_TYPES, FOOD_TYPE_KEY } from "../components/DonationBits";
import { ErrorBanner, PageHeader, PageLoader, Spinner } from "../components/ui";
import { useToast } from "../contexts/ToastContext";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { EMAIL_RE, PINCODE_RE, isValidPhone } from "../lib/validation";
import type { FoodType, Ngo } from "../types";

interface ProfileForm {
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
  accepting_donations: boolean;
}

function formFromNgo(ngo: Ngo): ProfileForm {
  return {
    contact_person: ngo.contact_person,
    phone: ngo.phone,
    email: ngo.email || "",
    address_line: ngo.address_line,
    area: ngo.area || "",
    city: ngo.city,
    district: ngo.district || "",
    state: ngo.state,
    pincode: ngo.pincode || "",
    pickup_hours: ngo.pickup_hours || "",
    notes: ngo.notes || "",
    latitude: ngo.latitude != null ? String(ngo.latitude) : "",
    longitude: ngo.longitude != null ? String(ngo.longitude) : "",
    accepted_food_types: [...ngo.accepted_food_types],
    accepting_donations: ngo.accepting_donations,
  };
}

export default function NgoProfilePage() {
  const { t, errorText } = useI18n();
  const { showToast } = useToast();

  const [ngo, setNgo] = useState<Ngo | null>(null);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.getNgoMe();
      setNgo(data);
      setForm(formFromNgo(data));
    } catch (err) {
      setLoadError(errorText(normalizeError(err)));
    } finally {
      setLoading(false);
    }
  }, [errorText]);

  useEffect(() => {
    void load();
  }, [load]);

  function update<K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
    setErrors((prev) => ({ ...prev, [key]: "" }));
    setFormError(null);
  }

  function toggleFoodType(type: FoodType) {
    if (!form) return;
    const has = form.accepted_food_types.includes(type);
    update(
      "accepted_food_types",
      has ? form.accepted_food_types.filter((item) => item !== type) : [...form.accepted_food_types, type],
    );
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!form || !ngo || saving) return;

    const nextErrors: Record<string, string> = {};
    if (form.contact_person.trim().length < 2) nextErrors.contact_person = t("ngo.errContactPerson");
    if (!isValidPhone(form.phone)) nextErrors.phone = t("ngo.errPhone");
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) nextErrors.email = t("ngo.errEmail");
    if (form.address_line.trim().length < 3) nextErrors.address_line = t("ngo.errAddress");
    if (form.city.trim().length < 2) nextErrors.city = t("ngo.errCity");
    if (form.state.trim().length < 1) nextErrors.state = t("ngo.errState");
    if (form.pincode.trim() && !PINCODE_RE.test(form.pincode.trim())) nextErrors.pincode = t("ngo.errPincode");
    if (form.accepted_food_types.length === 0) nextErrors.accepted_food_types = t("ngo.errFoodTypes");

    const latRaw = form.latitude.trim();
    const lngRaw = form.longitude.trim();
    if (latRaw !== "" || lngRaw !== "") {
      if (latRaw === "" || lngRaw === "") {
        nextErrors.coordinates = t("ngo.errCoordinates");
      } else {
        const lat = Number(latRaw);
        const lng = Number(lngRaw);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          nextErrors.coordinates = t("ngo.errCoordinates");
        } else if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          nextErrors.coordinates = t("ngo.errCoordsRange");
        }
      }
    }

    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) {
      setFormError(t("ngo.errForm"));
      return;
    }

    setSaving(true);
    try {
      const saved = await api.updateNgoMe({
        contact_person: form.contact_person.trim(),
        phone: form.phone.trim(),
        email: form.email.trim() || null,
        address_line: form.address_line.trim(),
        area: form.area.trim() || null,
        city: form.city.trim(),
        district: form.district.trim() || null,
        state: form.state.trim(),
        pincode: form.pincode.trim() || null,
        pickup_hours: form.pickup_hours.trim() || null,
        notes: form.notes.trim() || null,
        latitude: latRaw === "" ? null : Number(latRaw),
        longitude: lngRaw === "" ? null : Number(lngRaw),
        accepted_food_types: form.accepted_food_types,
        accepting_donations: form.accepting_donations,
      });
      setNgo(saved);
      setForm(formFromNgo(saved));
      setErrors({});
      showToast(t("ngo.toastProfileSaved"));
    } catch (err) {
      setFormError(errorText(normalizeError(err)));
    } finally {
      setSaving(false);
    }
  }

  if (loading && !form) return <PageLoader />;
  if (loadError && !form) {
    return (
      <div className="ngo-page page-stack">
        <ErrorBanner message={loadError} onRetry={() => void load()} />
      </div>
    );
  }
  if (!ngo || !form) return null;

  const accepting = form.accepting_donations;

  return (
    <div className="ngo-page page-stack ngo-profile-page">
      <PageHeader title={t("ngo.profileTitle")} subtitle={t("ngo.profileSubtitle")} />

      <section className="card ngo-profile-hero">
        <div className="ngo-profile-identity">
          <span className="ngo-logo ngo-logo-lg" aria-hidden>
            <Building2 size={26} />
          </span>
          <div>
            <div className="ngo-profile-name-row">
              <h2>{ngo.name}</h2>
              {ngo.is_verified ? (
                <span className="ngo-badge badge-verified">
                  <ShieldCheck size={13} aria-hidden /> {t("ngos.verified")}
                </span>
              ) : (
                <span className="ngo-badge badge-unverified">{t("ngos.unverified")}</span>
              )}
            </div>
            <p className="ngo-profile-loc">
              <MapPin size={14} aria-hidden /> {[ngo.area, ngo.city, ngo.district].filter(Boolean).join(", ")}
            </p>
            <p className="ngo-profile-verified-note">
              {ngo.is_verified ? t("ngo.verifiedNote") : t("ngo.notVerifiedNote")}
            </p>
          </div>
        </div>
        <span className={`ngo-availability-pill ${accepting ? "is-open" : "is-paused"}`}>
          {accepting ? <HandHeart size={15} aria-hidden /> : <PauseCircle size={15} aria-hidden />}
          {accepting ? t("ngo.availableBadge") : t("ngo.pausedBadge")}
        </span>
      </section>

      <form onSubmit={handleSubmit} className="form-stack ngo-profile-form" noValidate>
        <div className="ngo-profile-grid">
          <section className="card ngo-profile-card">
            <div className="card-title-row">
              <span className="title-icon icon-teal">
                <MapPin size={20} aria-hidden />
              </span>
              <div>
                <h2>{t("ngo.contactTitle")}</h2>
              </div>
            </div>

            <div className="form-stack">
              <div className="field-row">
                <label className="field">
                  <span className="field-label">
                    {t("ngo.contactPerson")} <em>*</em>
                  </span>
                  <input
                    value={form.contact_person}
                    onChange={(e) => update("contact_person", e.target.value)}
                    className={errors.contact_person ? "has-error" : ""}
                  />
                  {errors.contact_person && <span className="field-error">{errors.contact_person}</span>}
                </label>
                <label className="field">
                  <span className="field-label">
                    {t("ngo.phone")} <em>*</em>
                  </span>
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) => update("phone", e.target.value)}
                    className={errors.phone ? "has-error" : ""}
                  />
                  {errors.phone && <span className="field-error">{errors.phone}</span>}
                </label>
              </div>

              <label className="field">
                <span className="field-label">{t("ngo.email")}</span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                  className={errors.email ? "has-error" : ""}
                />
                {errors.email && <span className="field-error">{errors.email}</span>}
              </label>

              <label className="field">
                <span className="field-label">
                  {t("ngo.addressLine")} <em>*</em>
                </span>
                <input
                  value={form.address_line}
                  onChange={(e) => update("address_line", e.target.value)}
                  className={errors.address_line ? "has-error" : ""}
                />
                {errors.address_line && <span className="field-error">{errors.address_line}</span>}
              </label>

              <div className="field-row">
                <label className="field">
                  <span className="field-label">{t("ngo.area")}</span>
                  <input value={form.area} onChange={(e) => update("area", e.target.value)} />
                </label>
                <label className="field">
                  <span className="field-label">
                    {t("ngo.city")} <em>*</em>
                  </span>
                  <input
                    value={form.city}
                    onChange={(e) => update("city", e.target.value)}
                    className={errors.city ? "has-error" : ""}
                  />
                  {errors.city && <span className="field-error">{errors.city}</span>}
                </label>
              </div>

              <div className="field-row field-row-3">
                <label className="field">
                  <span className="field-label">{t("ngo.district")}</span>
                  <input value={form.district} onChange={(e) => update("district", e.target.value)} />
                </label>
                <label className="field">
                  <span className="field-label">
                    {t("ngo.state")} <em>*</em>
                  </span>
                  <input
                    value={form.state}
                    onChange={(e) => update("state", e.target.value)}
                    className={errors.state ? "has-error" : ""}
                  />
                  {errors.state && <span className="field-error">{errors.state}</span>}
                </label>
                <label className="field">
                  <span className="field-label">{t("ngo.pincode")}</span>
                  <input
                    inputMode="numeric"
                    value={form.pincode}
                    onChange={(e) => update("pincode", e.target.value)}
                    className={errors.pincode ? "has-error" : ""}
                  />
                  {errors.pincode && <span className="field-error">{errors.pincode}</span>}
                </label>
              </div>

              <div className="field-row">
                <label className="field">
                  <span className="field-label">{t("ngo.pickupHours")}</span>
                  <input value={form.pickup_hours} onChange={(e) => update("pickup_hours", e.target.value)} />
                </label>
                <label className="field">
                  <span className="field-label">{t("ngo.notes")}</span>
                  <input value={form.notes} onChange={(e) => update("notes", e.target.value)} />
                </label>
              </div>
            </div>
          </section>

          <div className="page-stack ngo-profile-side">
            <section className="card ngo-profile-card">
              <div className="card-title-row">
                <span className="title-icon icon-green">
                  <HandHeart size={20} aria-hidden />
                </span>
                <div>
                  <h2>{t("ngo.availabilityTitle")}</h2>
                </div>
              </div>
              <label className={`ngo-toggle-row ${accepting ? "is-on" : ""}`}>
                <span>
                  <strong>{t("ngo.acceptingLabel")}</strong>
                  <small>{t("ngo.acceptingHint")}</small>
                </span>
                <input
                  type="checkbox"
                  checked={accepting}
                  onChange={(e) => update("accepting_donations", e.target.checked)}
                />
              </label>
            </section>

            <section className="card ngo-profile-card">
              <div className="card-title-row">
                <span className="title-icon icon-amber">
                  <ShieldCheck size={20} aria-hidden />
                </span>
                <div>
                  <h2>{t("ngo.foodTitle")}</h2>
                  <p>{t("ngo.foodHint")}</p>
                </div>
              </div>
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
              {errors.accepted_food_types && (
                <span className="field-error">{errors.accepted_food_types}</span>
              )}
            </section>

            <section className="card ngo-profile-card">
              <div className="card-title-row">
                <span className="title-icon icon-purple">
                  <MapPin size={20} aria-hidden />
                </span>
                <div>
                  <h2>{t("ngo.mapTitle")}</h2>
                  <p>{t("ngo.mapHint")}</p>
                </div>
              </div>
              <div className="field-row">
                <label className="field">
                  <span className="field-label">{t("ngo.latitude")}</span>
                  <input
                    inputMode="decimal"
                    value={form.latitude}
                    onChange={(e) => update("latitude", e.target.value)}
                    placeholder="e.g. 13.3409"
                    className={errors.coordinates ? "has-error" : ""}
                  />
                </label>
                <label className="field">
                  <span className="field-label">{t("ngo.longitude")}</span>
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
            </section>
          </div>
        </div>

        {formError && (
          <div className="form-error" role="alert">
            <CircleAlert size={17} aria-hidden /> {formError}
          </div>
        )}

        <div className="ngo-profile-save">
          <button type="submit" className="btn btn-primary btn-lg" disabled={saving}>
            {saving ? <Spinner size={18} /> : <Save size={18} aria-hidden />}
            {saving ? t("ngo.savingProfile") : t("ngo.saveProfile")}
          </button>
        </div>
      </form>
    </div>
  );
}
