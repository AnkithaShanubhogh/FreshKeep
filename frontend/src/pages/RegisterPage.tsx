import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  Check,
  Eye,
  EyeOff,
  HandHeart,
  HeartHandshake,
  LockKeyhole,
  MapPin,
  ShieldCheck,
  Sparkles,
  Store,
  UserRound,
  Users,
} from "lucide-react";
import { LanguageToggle } from "../components/Layout";
import { FOOD_TYPES, FOOD_TYPE_KEY, STORE_TYPES, STORE_TYPE_KEY } from "../components/DonationBits";
import { useAuth } from "../contexts/AuthContext";
import { useI18n, type MessageKey } from "../i18n";
import { normalizeError } from "../lib/api";
import { EMAIL_RE, PINCODE_RE, USERNAME_RE, isValidPhone } from "../lib/validation";
import type { FoodType, RegisterInput, Role, StoreType } from "../types";

type FieldKey =
  | "username"
  | "full_name"
  | "password"
  | "business_name"
  | "store_type"
  | "city"
  | "ngo_name"
  | "phone"
  | "email"
  | "address_line"
  | "state"
  | "pincode"
  | "food_types"
  | "coordinates";

const ROLE_CARDS: { role: Role; icon: typeof Users; title: MessageKey; hint: MessageKey }[] = [
  { role: "owner", icon: Store, title: "register.roleOwner", hint: "register.roleOwnerHint" },
  { role: "staff", icon: Users, title: "register.roleStaff", hint: "register.roleStaffHint" },
  { role: "ngo", icon: HeartHandshake, title: "register.roleNgo", hint: "register.roleNgoHint" },
];

export default function RegisterPage() {
  const { register } = useAuth();
  const { t, errorText } = useI18n();
  const navigate = useNavigate();

  const [role, setRole] = useState<Role>("owner");
  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [businessName, setBusinessName] = useState("");
  const [storeType, setStoreType] = useState<StoreType>("grocery");
  const [city, setCity] = useState("Udupi");
  const [ngoName, setNgoName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [area, setArea] = useState("");
  const [district, setDistrict] = useState("Dakshina Kannada");
  const [state, setState] = useState("Karnataka");
  const [pincode, setPincode] = useState("");
  const [pickupHours, setPickupHours] = useState("");
  const [notes, setNotes] = useState("");
  const [acceptedFoodTypes, setAcceptedFoodTypes] = useState<FoodType[]>([...FOOD_TYPES]);
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [errors, setErrors] = useState<Partial<Record<FieldKey, MessageKey>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function toggleFoodType(type: FoodType) {
    setAcceptedFoodTypes((list) => (list.includes(type) ? list.filter((item) => item !== type) : [...list, type]));
    setErrors((prev) => ({ ...prev, food_types: undefined }));
  }

  function validate(): boolean {
    const next: Partial<Record<FieldKey, MessageKey>> = {};
    if (!USERNAME_RE.test(username.trim())) next.username = "register.errUsername";
    if (fullName.trim().length < 2) next.full_name = role === "ngo" ? "register.errContactPerson" : "register.errFullName";
    if (password.length < 8) next.password = "register.errPassword";

    if (role === "owner") {
      if (businessName.trim().length < 2) next.business_name = "register.errBusinessName";
    }

    if (role === "ngo") {
      if (ngoName.trim().length < 2) next.ngo_name = "register.errNgoName";
      if (!isValidPhone(phone)) next.phone = "register.errPhone";
      if (email.trim() && !EMAIL_RE.test(email.trim())) next.email = "register.errEmail";
      if (addressLine.trim().length < 3) next.address_line = "register.errAddress";
      if (city.trim().length < 2) next.city = "register.errCity";
      if (state.trim().length < 2) next.state = "register.errState";
      if (pincode.trim() && !PINCODE_RE.test(pincode.trim())) next.pincode = "register.errPincode";
      if (acceptedFoodTypes.length === 0) next.food_types = "register.errFoodTypes";

      const latText = latitude.trim();
      const lngText = longitude.trim();
      if ((latText && !lngText) || (!latText && lngText)) {
        next.coordinates = "register.errCoordinates";
      } else if (latText && lngText) {
        const lat = Number(latText);
        const lng = Number(lngText);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
          next.coordinates = "register.errCoordsRange";
        }
      }
    }

    setErrors(next);
    if (Object.keys(next).length > 0) {
      setFormError(t("register.errForm"));
      return false;
    }
    return true;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    if (!validate()) return;
    setSubmitting(true);
    try {
      const payload: RegisterInput = {
        role,
        username: username.trim().toLowerCase(),
        full_name: fullName.trim(),
        password,
      };
      if (role === "owner") {
        payload.business_name = businessName.trim();
        payload.store_type = storeType;
        if (city.trim()) payload.city = city.trim();
      } else if (role === "ngo") {
        const latText = latitude.trim();
        const lngText = longitude.trim();
        payload.ngo_name = ngoName.trim();
        payload.phone = phone.trim();
        payload.email = email.trim() || undefined;
        payload.address_line = addressLine.trim();
        payload.area = area.trim() || undefined;
        payload.city = city.trim();
        payload.district = district.trim() || undefined;
        payload.state = state.trim();
        payload.pincode = pincode.trim() || undefined;
        payload.pickup_hours = pickupHours.trim() || undefined;
        payload.notes = notes.trim() || undefined;
        payload.accepted_food_types = acceptedFoodTypes;
        if (latText && lngText) {
          payload.latitude = Number(latText);
          payload.longitude = Number(lngText);
        }
      }
      const user = await register(payload);
      navigate(user.role === "ngo" ? "/ngo" : "/", { replace: true });
    } catch (error) {
      const code = normalizeError(error);
      setFormError(errorText(code));
    } finally {
      setSubmitting(false);
    }
  }

  const showFieldError = (key: FieldKey) => {
    const err = errors[key];
    return err ? <span className="field-error">{t(err)}</span> : null;
  };

  return (
    <div className="login-page register-page">
      <div className="login-blob blob-a" aria-hidden />
      <div className="login-blob blob-b" aria-hidden />

      <section className="login-hero register-hero">
        <div className="login-hero-inner">
          <div className="hero-brand">
            <div className="brand-icon brand-icon-lg" aria-hidden>
              <ShieldCheck size={30} strokeWidth={2.3} />
            </div>
            <span>{t("app.name")}</span>
          </div>
          <div className="hero-copy">
            <span className="hero-kicker">
              <Sparkles size={15} aria-hidden /> {t("register.heroKicker")}
            </span>
            <h1>{t("register.heroTitle")}</h1>
            <p>{t("register.heroSub")}</p>
          </div>
          <ul className="hero-features">
            <li>
              <span className="hero-feature-icon feature-green">
                <HandHeart size={19} aria-hidden />
              </span>
              {t("register.heroPoint1")}
            </li>
            <li>
              <span className="hero-feature-icon feature-purple">
                <MapPin size={19} aria-hidden />
              </span>
              {t("register.heroPoint2")}
            </li>
            <li>
              <span className="hero-feature-icon feature-red">
                <HeartHandshake size={19} aria-hidden />
              </span>
              {t("register.heroPoint3")}
            </li>
          </ul>
        </div>
      </section>

      <section className="login-panel register-panel">
        <div className="login-panel-inner register-panel-inner">
          <LanguageToggle className="login-lang-toggle" />
          <div className="login-mobile-brand">
            <div className="brand-icon" aria-hidden>
              <ShieldCheck size={22} strokeWidth={2.4} />
            </div>
            <span>{t("app.name")}</span>
          </div>

          <div className="login-card register-card">
            <div className="login-card-head">
              <h2>{t("register.title")}</h2>
              <p>{t("register.subtitle")}</p>
            </div>

            <form onSubmit={handleSubmit} className="form-stack register-form" noValidate>
              <fieldset className="register-fieldset">
                <legend>{t("register.roleTitle")}</legend>
                <div className="role-card-grid">
                  {ROLE_CARDS.map((card) => {
                    const Icon = card.icon;
                    const active = role === card.role;
                    return (
                      <button
                        key={card.role}
                        type="button"
                        className={`role-card role-card-${card.role} ${active ? "active" : ""}`}
                        onClick={() => {
                          setRole(card.role);
                          setErrors({});
                          setFormError(null);
                        }}
                        aria-pressed={active}
                      >
                        <span className="role-card-icon">
                          <Icon size={21} aria-hidden />
                        </span>
                        <span className="role-card-text">
                          <strong>{t(card.title)}</strong>
                          <small>{t(card.hint)}</small>
                        </span>
                        {active && (
                          <span className="role-card-check" aria-hidden>
                            <Check size={14} />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              {role === "staff" && (
                <div className="inline-notice notice-info register-staff-note">
                  <Users size={18} aria-hidden /> {t("register.staffNote")}
                </div>
              )}

              <div className="register-section">
                <h3>{t("register.accountTitle")}</h3>
                <div className="field-row">
                  <label className="field">
                    <span className="field-label">
                      {t("register.username")} <em>*</em>
                    </span>
                    <div className="input-with-icon">
                      <UserRound size={18} aria-hidden />
                      <input
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        value={username}
                        onChange={(e) => {
                          setUsername(e.target.value);
                          setErrors((prev) => ({ ...prev, username: undefined }));
                        }}
                        placeholder={t("register.usernamePlaceholder")}
                        className={errors.username ? "has-error" : ""}
                      />
                    </div>
                    {showFieldError("username") || <span className="field-hint">{t("register.usernameHint")}</span>}
                  </label>

                  {role !== "ngo" && (
                    <label className="field">
                      <span className="field-label">
                        {t("register.fullName")} <em>*</em>
                      </span>
                      <input
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          setErrors((prev) => ({ ...prev, full_name: undefined }));
                        }}
                        placeholder={t("register.fullNamePlaceholder")}
                        className={errors.full_name ? "has-error" : ""}
                      />
                      {showFieldError("full_name")}
                    </label>
                  )}
                </div>

                <label className="field">
                  <span className="field-label">
                    {t("register.password")} <em>*</em>
                  </span>
                  <div className="input-with-icon">
                    <LockKeyhole size={18} aria-hidden />
                    <input
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setErrors((prev) => ({ ...prev, password: undefined }));
                      }}
                      placeholder={t("register.passwordPlaceholder")}
                      className={errors.password ? "has-error" : ""}
                    />
                    <button
                      type="button"
                      className="input-trailing-btn"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? t("auth.hide") : t("auth.show")}
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                  {showFieldError("password") || <span className="field-hint">{t("register.passwordHint")}</span>}
                </label>
              </div>

              {role === "owner" && (
                <div className="register-section">
                  <h3>
                    <Store size={18} aria-hidden /> {t("register.businessTitle")}
                  </h3>
                  <label className="field">
                    <span className="field-label">
                      {t("register.businessName")} <em>*</em>
                    </span>
                    <input
                      value={businessName}
                      onChange={(e) => {
                        setBusinessName(e.target.value);
                        setErrors((prev) => ({ ...prev, business_name: undefined }));
                      }}
                      placeholder={t("register.businessNamePlaceholder")}
                      className={errors.business_name ? "has-error" : ""}
                    />
                    {showFieldError("business_name")}
                  </label>

                  <fieldset className="register-fieldset">
                    <legend>{t("register.storeType")}</legend>
                    <div className="store-type-grid">
                      {STORE_TYPES.map((type) => {
                        const active = storeType === type;
                        return (
                          <button
                            key={type}
                            type="button"
                            className={`store-type-card store-type-${type} ${active ? "active" : ""}`}
                            onClick={() => setStoreType(type)}
                            aria-pressed={active}
                          >
                            <span className="store-type-icon">
                              {type === "produce" && <span aria-hidden>🥬</span>}
                              {type === "grocery" && <span aria-hidden>🛒</span>}
                              {type === "restaurant" && <span aria-hidden>🍽️</span>}
                            </span>
                            <strong>{t(STORE_TYPE_KEY[type])}</strong>
                            <small>{t(`register.store${type === "produce" ? "Produce" : type === "grocery" ? "Grocery" : "Restaurant"}Hint` as MessageKey)}</small>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <label className="field">
                    <span className="field-label">{t("register.city")}</span>
                    <div className="input-with-icon">
                      <MapPin size={18} aria-hidden />
                      <input
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder={t("register.cityPlaceholder")}
                      />
                    </div>
                  </label>
                </div>
              )}

              {role === "ngo" && (
                <div className="register-section">
                  <h3>
                    <Building2 size={18} aria-hidden /> {t("register.ngoTitle")}
                  </h3>

                  <div className="field-row">
                    <label className="field">
                      <span className="field-label">
                        {t("register.ngoName")} <em>*</em>
                      </span>
                      <input
                        value={ngoName}
                        onChange={(e) => {
                          setNgoName(e.target.value);
                          setErrors((prev) => ({ ...prev, ngo_name: undefined }));
                        }}
                        placeholder={t("register.ngoNamePlaceholder")}
                        className={errors.ngo_name ? "has-error" : ""}
                      />
                      {showFieldError("ngo_name")}
                    </label>
                    <label className="field">
                      <span className="field-label">
                        {t("register.contactPerson")} <em>*</em>
                      </span>
                      <input
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => {
                          setFullName(e.target.value);
                          setErrors((prev) => ({ ...prev, full_name: undefined }));
                        }}
                        placeholder={t("register.contactPersonPlaceholder")}
                        className={errors.full_name ? "has-error" : ""}
                      />
                      {showFieldError("full_name")}
                    </label>
                  </div>

                  <div className="field-row">
                    <label className="field">
                      <span className="field-label">
                        {t("register.phone")} <em>*</em>
                      </span>
                      <input
                        type="tel"
                        value={phone}
                        onChange={(e) => {
                          setPhone(e.target.value);
                          setErrors((prev) => ({ ...prev, phone: undefined }));
                        }}
                        placeholder={t("register.phonePlaceholder")}
                        className={errors.phone ? "has-error" : ""}
                      />
                      {showFieldError("phone")}
                    </label>
                    <label className="field">
                      <span className="field-label">{t("register.email")}</span>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          setErrors((prev) => ({ ...prev, email: undefined }));
                        }}
                        placeholder={t("register.emailPlaceholder")}
                        className={errors.email ? "has-error" : ""}
                      />
                      {showFieldError("email")}
                    </label>
                  </div>

                  <label className="field">
                    <span className="field-label">
                      {t("register.addressLine")} <em>*</em>
                    </span>
                    <input
                      value={addressLine}
                      onChange={(e) => {
                        setAddressLine(e.target.value);
                        setErrors((prev) => ({ ...prev, address_line: undefined }));
                      }}
                      placeholder={t("register.addressLinePlaceholder")}
                      className={errors.address_line ? "has-error" : ""}
                    />
                    {showFieldError("address_line")}
                  </label>

                  <div className="field-row">
                    <label className="field">
                      <span className="field-label">{t("register.area")}</span>
                      <input
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        placeholder={t("register.areaPlaceholder")}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">
                        {t("register.cityNgo")} <em>*</em>
                      </span>
                      <input
                        value={city}
                        onChange={(e) => {
                          setCity(e.target.value);
                          setErrors((prev) => ({ ...prev, city: undefined }));
                        }}
                        placeholder={t("register.cityPlaceholder")}
                        className={errors.city ? "has-error" : ""}
                      />
                      {showFieldError("city")}
                    </label>
                  </div>

                  <div className="field-row field-row-3">
                    <label className="field">
                      <span className="field-label">{t("register.district")}</span>
                      <input value={district} onChange={(e) => setDistrict(e.target.value)} />
                    </label>
                    <label className="field">
                      <span className="field-label">
                        {t("register.state")} <em>*</em>
                      </span>
                      <input
                        value={state}
                        onChange={(e) => {
                          setState(e.target.value);
                          setErrors((prev) => ({ ...prev, state: undefined }));
                        }}
                        className={errors.state ? "has-error" : ""}
                      />
                      {showFieldError("state")}
                    </label>
                    <label className="field">
                      <span className="field-label">{t("register.pincode")}</span>
                      <input
                        inputMode="numeric"
                        maxLength={6}
                        value={pincode}
                        onChange={(e) => {
                          setPincode(e.target.value);
                          setErrors((prev) => ({ ...prev, pincode: undefined }));
                        }}
                        placeholder={t("register.pincodePlaceholder")}
                        className={errors.pincode ? "has-error" : ""}
                      />
                      {showFieldError("pincode")}
                    </label>
                  </div>

                  <div className="field-row">
                    <label className="field">
                      <span className="field-label">{t("register.pickupHours")}</span>
                      <input
                        value={pickupHours}
                        onChange={(e) => setPickupHours(e.target.value)}
                        placeholder={t("register.pickupHoursPlaceholder")}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">{t("register.notes")}</span>
                      <input
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder={t("register.notesPlaceholder")}
                      />
                    </label>
                  </div>

                  <fieldset className="register-fieldset">
                    <legend>
                      {t("register.foodTypes")} <em>*</em>
                    </legend>
                    <p className="field-hint">{t("register.foodTypesHint")}</p>
                    <div className="food-check-grid">
                      {FOOD_TYPES.map((type) => (
                        <label key={type} className={`food-check ${acceptedFoodTypes.includes(type) ? "checked" : ""}`}>
                          <input
                            type="checkbox"
                            checked={acceptedFoodTypes.includes(type)}
                            onChange={() => toggleFoodType(type)}
                          />
                          <span>{t(FOOD_TYPE_KEY[type])}</span>
                        </label>
                      ))}
                    </div>
                    {showFieldError("food_types")}
                  </fieldset>

                  <fieldset className="register-fieldset">
                    <legend>{t("register.coordinatesTitle")}</legend>
                    <p className="field-hint">{t("register.coordinatesHint")}</p>
                    <div className="field-row">
                      <label className="field">
                        <span className="field-label">{t("register.latitude")}</span>
                        <input
                          inputMode="decimal"
                          value={latitude}
                          onChange={(e) => {
                            setLatitude(e.target.value);
                            setErrors((prev) => ({ ...prev, coordinates: undefined }));
                          }}
                          placeholder="13.3409"
                          className={errors.coordinates ? "has-error" : ""}
                        />
                      </label>
                      <label className="field">
                        <span className="field-label">{t("register.longitude")}</span>
                        <input
                          inputMode="decimal"
                          value={longitude}
                          onChange={(e) => {
                            setLongitude(e.target.value);
                            setErrors((prev) => ({ ...prev, coordinates: undefined }));
                          }}
                          placeholder="74.7421"
                          className={errors.coordinates ? "has-error" : ""}
                        />
                      </label>
                    </div>
                    {showFieldError("coordinates")}
                  </fieldset>
                </div>
              )}

              {formError && (
                <div className="form-error" role="alert">
                  {formError}
                </div>
              )}

              <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
                {submitting ? t("register.submitting") : t("register.submit")}
                {!submitting && <ArrowRight size={19} aria-hidden />}
              </button>
            </form>

            <p className="login-footnote">
              {t("register.haveAccount")}{" "}
              <Link to="/login" className="text-link">
                {t("register.signIn")}
              </Link>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
