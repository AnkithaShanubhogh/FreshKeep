import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  BellRing,
  Building2,
  Check,
  CircleAlert,
  Clock,
  Globe2,
  KeyRound,
  Languages,
  Lock,
  Palette,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserPlus,
} from "lucide-react";
import { ConfirmDialog, ErrorBanner, InlineNotice, Modal, PageHeader, PageLoader, Spinner, notifyAlertsChanged } from "../components/ui";
import { STORE_TYPES, STORE_TYPE_KEY } from "../components/DonationBits";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useI18n } from "../i18n";
import { api, DEMO_MODE, normalizeError } from "../lib/api";
import { formatDateTime } from "../lib/dates";
import { clearToken } from "../lib/session";
import { resetDemo } from "../lib/demo";
import type { AppSettings, StaffRole, StoreType, User } from "../types";

export default function SettingsPage() {
  const { user, logout, refreshUser } = useAuth();
  const { t, lang, setLang, errorText } = useI18n();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const isOwner = user?.role === "owner";

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [redDays, setRedDays] = useState("3");
  const [yellowDays, setYellowDays] = useState("7");
  const [thresholdError, setThresholdError] = useState<string | null>(null);
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [runningCheck, setRunningCheck] = useState(false);

  const [businessForm, setBusinessForm] = useState({
    business_name: "",
    store_type: "grocery" as StoreType,
    city: "",
  });
  const [businessError, setBusinessError] = useState<string | null>(null);
  const [savingBusiness, setSavingBusiness] = useState(false);

  const [users, setUsers] = useState<User[]>([]);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountForm, setAccountForm] = useState({ full_name: "", username: "", role: "staff" as StaffRole, password: "" });
  const [accountErrors, setAccountErrors] = useState<Record<string, string>>({});
  const [accountError, setAccountError] = useState<string | null>(null);
  const [savingAccount, setSavingAccount] = useState(false);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [toggleTarget, setToggleTarget] = useState<User | null>(null);
  const [toggling, setToggling] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const [resetDemoOpen, setResetDemoOpen] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [settingsData, userData] = await Promise.all([
        api.getSettings(),
        isOwner ? api.listUsers() : Promise.resolve([] as User[]),
      ]);
      setSettings(settingsData);
      setRedDays(String(settingsData.red_days));
      setYellowDays(String(settingsData.yellow_days));
      setBusinessForm({
        business_name: settingsData.business_name || "",
        store_type: settingsData.store_type || "grocery",
        city: settingsData.city || "",
      });
      setUsers(userData);
    } catch (err) {
      setLoadError(normalizeError(err));
    } finally {
      setLoading(false);
    }
  }, [isOwner]);

  useEffect(() => {
    void load();
  }, [load]);

  const redNum = Number(redDays);
  const yellowNum = Number(yellowDays);
  const thresholdPreviewValid =
    redDays.trim() !== "" &&
    yellowDays.trim() !== "" &&
    Number.isInteger(redNum) &&
    Number.isInteger(yellowNum) &&
    redNum >= 0 &&
    redNum <= 59 &&
    yellowNum > redNum &&
    yellowNum <= 60;

  async function saveThresholds(event: FormEvent) {
    event.preventDefault();
    if (savingThresholds) return;
    if (!thresholdPreviewValid) {
      setThresholdError(t("settings.invalidThresholds"));
      return;
    }
    setThresholdError(null);
    setSavingThresholds(true);
    try {
      const updated = await api.updateSettings({ red_days: redNum, yellow_days: yellowNum });
      setSettings(updated);
      notifyAlertsChanged();
      showToast(t("settings.settingsSaved"));
    } catch (err) {
      setThresholdError(errorText(normalizeError(err)));
    } finally {
      setSavingThresholds(false);
    }
  }

  async function saveBusiness(event: FormEvent) {
    event.preventDefault();
    if (!settings || savingBusiness) return;
    if (businessForm.business_name.trim().length < 2) {
      setBusinessError(t("settings.businessNameError"));
      return;
    }
    setBusinessError(null);
    setSavingBusiness(true);
    try {
      const updated = await api.updateSettings({
        red_days: settings.red_days,
        yellow_days: settings.yellow_days,
        business_name: businessForm.business_name.trim(),
        store_type: businessForm.store_type,
        city: businessForm.city.trim() || null,
      });
      setSettings(updated);
      setBusinessForm({
        business_name: updated.business_name || "",
        store_type: updated.store_type || "grocery",
        city: updated.city || "",
      });
      await refreshUser();
      notifyAlertsChanged();
      showToast(t("settings.businessSaved"));
    } catch (err) {
      setBusinessError(errorText(normalizeError(err)));
    } finally {
      setSavingBusiness(false);
    }
  }

  async function handleRunCheck() {
    if (runningCheck) return;
    setRunningCheck(true);
    try {
      await api.runAlertCheck();
      const data = await api.listAlerts();
      notifyAlertsChanged();
      showToast(t("alerts.runCheckSuccess", { total: data.alerts.length }));
    } catch (err) {
      showToast(errorText(normalizeError(err)), "error");
    } finally {
      setRunningCheck(false);
    }
  }

  function openAccountModal() {
    setAccountForm({ full_name: "", username: "", role: "staff", password: "" });
    setAccountErrors({});
    setAccountError(null);
    setAccountModalOpen(true);
  }

  async function createAccount(event: FormEvent) {
    event.preventDefault();
    if (savingAccount) return;
    const errors: Record<string, string> = {};
    if (accountForm.full_name.trim().length < 2) errors.full_name = "settings.nameError";
    if (!/^[a-zA-Z0-9._@-]{3,40}$/.test(accountForm.username.trim())) errors.username = "settings.usernameError";
    if (accountForm.password.length < 8) errors.password = "settings.passwordError";
    setAccountErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setSavingAccount(true);
    setAccountError(null);
    try {
      const created = await api.createUser({
        full_name: accountForm.full_name.trim(),
        username: accountForm.username.trim().toLowerCase(),
        role: accountForm.role,
        password: accountForm.password,
      });
      setUsers((list) => [...list, created]);
      setAccountModalOpen(false);
      showToast(t("settings.accountCreated"));
    } catch (err) {
      setAccountError(errorText(normalizeError(err)));
    } finally {
      setSavingAccount(false);
    }
  }

  async function confirmResetPassword() {
    if (!resetTarget || resetBusy) return;
    if (resetPassword.length < 8) {
      setResetError(t("settings.passwordError"));
      return;
    }
    setResetBusy(true);
    setResetError(null);
    try {
      const updated = await api.updateUser(resetTarget.id, { new_password: resetPassword });
      setUsers((list) => list.map((u) => (u.id === updated.id ? updated : u)));
      setResetTarget(null);
      setResetPassword("");
      showToast(t("settings.passwordReset"));
    } catch (err) {
      setResetError(errorText(normalizeError(err)));
    } finally {
      setResetBusy(false);
    }
  }

  async function confirmToggleActive() {
    if (!toggleTarget || toggling) return;
    setToggling(true);
    try {
      const updated = await api.updateUser(toggleTarget.id, { is_active: !toggleTarget.is_active });
      setUsers((list) => list.map((u) => (u.id === updated.id ? updated : u)));
      setToggleTarget(null);
      showToast(t("settings.accountUpdated"));
      if (updated.id === user?.id) await refreshUser();
    } catch (err) {
      setToggleTarget(null);
      showToast(errorText(normalizeError(err)), "error");
    } finally {
      setToggling(false);
    }
  }

  async function changeOwnPassword(event: FormEvent) {
    event.preventDefault();
    if (changingPassword) return;
    setPasswordError(null);
    if (!currentPassword) {
      setPasswordError(t("auth.passwordPlaceholder"));
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError(t("settings.passwordTooShort"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(t("settings.passwordMismatch"));
      return;
    }
    setChangingPassword(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      showToast(t("settings.passwordChanged"));
    } catch (err) {
      setPasswordError(errorText(normalizeError(err)));
    } finally {
      setChangingPassword(false);
    }
  }

  function handleResetDemo() {
    if (resettingDemo) return;
    setResettingDemo(true);
    resetDemo();
    clearToken();
    setResetDemoOpen(false);
    logout();
    showToast(t("settings.resetDemoDone"), "info");
    navigate("/login", { replace: true });
  }

  if (loading && !settings) return <PageLoader />;
  if (loadError && !settings) return <ErrorBanner message={errorText(loadError)} onRetry={() => void load()} />;

  return (
    <div className="page-stack settings-page">
      <PageHeader title={t("settings.title")} subtitle={t("settings.subtitle")} />

      {!isOwner && (
        <InlineNotice tone="info">
          <Lock size={18} aria-hidden /> {t("settings.accessDenied")}
        </InlineNotice>
      )}

      {isOwner && settings && (
        <>
          <section className="card settings-card business-profile-card">
            <div className="card-title-row">
              <span className="title-icon icon-teal">
                <Building2 size={22} aria-hidden />
              </span>
              <div>
                <h2>{t("settings.businessTitle")}</h2>
                <p>{t("settings.businessHint")}</p>
              </div>
            </div>
            <form onSubmit={saveBusiness} className="form-stack" noValidate>
              <div className="field-row field-row-3 business-fields">
                <label className="field">
                  <span className="field-label">
                    {t("settings.businessName")} <em>*</em>
                  </span>
                  <input
                    value={businessForm.business_name}
                    onChange={(e) => {
                      setBusinessForm((f) => ({ ...f, business_name: e.target.value }));
                      setBusinessError(null);
                    }}
                    placeholder={t("settings.businessNamePlaceholder")}
                    className={businessError ? "has-error" : ""}
                  />
                </label>
                <label className="field">
                  <span className="field-label">{t("settings.storeType")}</span>
                  <select
                    value={businessForm.store_type}
                    onChange={(e) => {
                      setBusinessForm((f) => ({ ...f, store_type: e.target.value as StoreType }));
                      setBusinessError(null);
                    }}
                  >
                    {STORE_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {t(STORE_TYPE_KEY[type])}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">{t("settings.city")}</span>
                  <input
                    value={businessForm.city}
                    onChange={(e) => {
                      setBusinessForm((f) => ({ ...f, city: e.target.value }));
                      setBusinessError(null);
                    }}
                    placeholder={t("settings.cityPlaceholder")}
                  />
                </label>
              </div>
              {businessError && (
                <div className="form-error" role="alert">
                  <CircleAlert size={17} aria-hidden /> {businessError}
                </div>
              )}
              <div className="settings-actions">
                <button type="submit" className="btn btn-primary" disabled={savingBusiness}>
                  {savingBusiness ? <Spinner size={17} /> : <Check size={18} aria-hidden />}
                  {savingBusiness ? t("settings.savingSettings") : t("common.save")}
                </button>
              </div>
            </form>
          </section>

          <div className="settings-grid">
            <section className="card settings-card">
              <div className="card-title-row">
                <span className="title-icon icon-purple">
                  <Palette size={22} aria-hidden />
                </span>
                <div>
                  <h2>{t("settings.thresholdsTitle")}</h2>
                  <p>{t("settings.thresholdsHint")}</p>
                </div>
              </div>

              <form onSubmit={saveThresholds} className="form-stack" noValidate>
                <div className="field-row">
                  <label className="field">
                    <span className="field-label">
                      <span className="threshold-dot dot-red" aria-hidden /> {t("settings.redDays")}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      step={1}
                      value={redDays}
                      onChange={(e) => {
                        setRedDays(e.target.value);
                        setThresholdError(null);
                      }}
                      className={thresholdError ? "has-error" : ""}
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">
                      <span className="threshold-dot dot-yellow" aria-hidden /> {t("settings.yellowDays")}
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      step={1}
                      value={yellowDays}
                      onChange={(e) => {
                        setYellowDays(e.target.value);
                        setThresholdError(null);
                      }}
                      className={thresholdError ? "has-error" : ""}
                    />
                  </label>
                </div>

                <div className="threshold-preview">
                  <div className="tp-bands" aria-hidden>
                    <span className="tp-red" style={{ flex: thresholdPreviewValid ? Math.max(redNum, 0.5) : 1 }} />
                    <span className="tp-yellow" style={{ flex: thresholdPreviewValid ? Math.max(yellowNum - redNum, 0.5) : 2 }} />
                    <span className="tp-green" style={{ flex: thresholdPreviewValid ? 3 : 3 }} />
                  </div>
                  <p>
                    {thresholdPreviewValid
                      ? t("settings.thresholdsPreview", { red: redNum, redPlus: redNum + 1, yellow: yellowNum, greenPlus: yellowNum + 1 })
                      : t("settings.invalidThresholds")}
                  </p>
                  <small>
                    <CircleAlert size={14} aria-hidden /> {t("settings.thresholdsOverdue")}
                  </small>
                </div>

                {thresholdError && (
                  <div className="form-error" role="alert">
                    <CircleAlert size={17} aria-hidden /> {thresholdError}
                  </div>
                )}

                <div className="settings-actions">
                  <button type="submit" className="btn btn-primary" disabled={savingThresholds}>
                    {savingThresholds ? <Spinner size={17} /> : <Check size={18} aria-hidden />}
                    {savingThresholds ? t("settings.savingSettings") : t("settings.saveSettings")}
                  </button>
                  {settings.updated_at && (
                    <small className="updated-note">{t("settings.thresholdsUpdated", { date: formatDateTime(settings.updated_at, lang) })}</small>
                  )}
                </div>
              </form>
            </section>

            <section className="card settings-card">
              <div className="card-title-row">
                <span className="title-icon icon-teal">
                  <BellRing size={22} aria-hidden />
                </span>
                <div>
                  <h2>{t("settings.runCheckTitle")}</h2>
                  <p>{t("settings.runCheckHint")}</p>
                </div>
              </div>
              <div className="alert-check-tile">
                <span className="alert-check-clock">
                  <Clock size={26} aria-hidden />
                </span>
                <div>
                  <strong>08:00 AM · Asia/Kolkata</strong>
                  <small>{t("alerts.checkHint")}</small>
                </div>
              </div>
              <button type="button" className="btn btn-secondary btn-block" onClick={() => void handleRunCheck()} disabled={runningCheck}>
                {runningCheck ? <Spinner size={17} /> : <RefreshCw size={17} aria-hidden />}
                {runningCheck ? t("alerts.runningCheck") : t("alerts.runCheck")}
              </button>
            </section>
          </div>

          <section className="card settings-card">
            <div className="section-heading">
              <div>
                <h2>{t("settings.staffTitle")}</h2>
                <p>{t("settings.staffHint")}</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={openAccountModal}>
                <UserPlus size={18} aria-hidden /> {t("settings.addAccount")}
              </button>
            </div>

            <div className="user-account-list">
              {users.map((account) => {
                const isSelf = account.id === user?.id;
                const initials = account.full_name
                  .split(" ")
                  .map((part) => part[0])
                  .slice(0, 2)
                  .join("")
                  .toUpperCase();
                return (
                  <div key={account.id} className={`user-account-row ${account.is_active ? "" : "is-inactive"}`}>
                    <span className={`avatar avatar-${account.role}`}>{initials}</span>
                    <div className="user-account-main">
                      <strong>
                        {account.full_name}
                        {isSelf && <span className="you-tag">{t("settings.you")}</span>}
                      </strong>
                      <span>
                        @{account.username} · {t(`role.${account.role}`)}
                      </span>
                      {account.role === "ngo" && (
                        <small className="ngo-managed-note">{t("settings.ngoManaged")}</small>
                      )}
                    </div>
                    <span className={`active-pill ${account.is_active ? "is-active" : "is-inactive"}`}>
                      <span aria-hidden /> {account.is_active ? t("settings.activeLabel") : t("settings.inactiveLabel")}
                    </span>
                    <div className="user-account-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setResetTarget(account);
                          setResetPassword("");
                          setResetError(null);
                        }}
                      >
                        <KeyRound size={15} aria-hidden /> {t("settings.resetPassword")}
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          className={`btn btn-sm ${account.is_active ? "btn-danger-soft" : "btn-secondary"}`}
                          onClick={() => setToggleTarget(account)}
                        >
                          {account.is_active ? <Power size={15} aria-hidden /> : <RotateCcw size={15} aria-hidden />}
                          {account.is_active ? t("settings.deactivateAccount") : t("settings.reactivateAccount")}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="form-note">
              <ShieldCheck size={15} aria-hidden /> {t("settings.lastOwnerNote")}
            </p>
          </section>
        </>
      )}

      {DEMO_MODE && isOwner && (
        <section className="card settings-card demo-reset-card">
          <div className="section-heading">
            <div>
              <h2>
                {t("settings.demoDataTitle")} <span className="demo-chip">{t("settings.demoBadge")}</span>
              </h2>
              <p>{t("settings.demoDataHint")}</p>
            </div>
            <button type="button" className="btn btn-danger-soft" onClick={() => setResetDemoOpen(true)}>
              <RotateCcw size={17} aria-hidden /> {t("settings.resetDemo")}
            </button>
          </div>
        </section>
      )}

      <div className="settings-grid">
        <section className="card settings-card">
          <div className="card-title-row">
            <span className="title-icon icon-blue">
              <Languages size={22} aria-hidden />
            </span>
            <div>
              <h2>{t("settings.languageTitle")}</h2>
              <p>{t("settings.languageHint")}</p>
            </div>
          </div>
          <div className="language-options">
            <button type="button" className={`language-option ${lang === "en" ? "active" : ""}`} onClick={() => setLang("en")}>
              <span className="lang-flag">EN</span>
              <span>
                <strong>English</strong>
                <small>English</small>
              </span>
              {lang === "en" && <Check size={18} aria-hidden />}
            </button>
            <button type="button" className={`language-option ${lang === "kn" ? "active" : ""}`} onClick={() => setLang("kn")}>
              <span className="lang-flag lang-flag-kn">ಕ</span>
              <span>
                <strong>ಕನ್ನಡ</strong>
                <small>Kannada</small>
              </span>
              {lang === "kn" && <Check size={18} aria-hidden />}
            </button>
          </div>
          <p className="form-note">
            <Globe2 size={15} aria-hidden /> {t("app.tagline")}
          </p>
        </section>

        <section className="card settings-card">
          <div className="card-title-row">
            <span className="title-icon icon-pink">
              <KeyRound size={22} aria-hidden />
            </span>
            <div>
              <h2>{t("settings.personalTitle")}</h2>
              <p>
                {user?.full_name} · @{user?.username}
              </p>
            </div>
          </div>
          <form onSubmit={changeOwnPassword} className="form-stack" noValidate>
            <label className="field">
              <span className="field-label">{t("settings.currentPassword")}</span>
              <input
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  setPasswordError(null);
                }}
              />
            </label>
            <div className="field-row">
              <label className="field">
                <span className="field-label">{t("settings.newPassword")}</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setPasswordError(null);
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">{t("settings.confirmPassword")}</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setPasswordError(null);
                  }}
                  className={passwordError ? "has-error" : ""}
                />
              </label>
            </div>
            {passwordError && (
              <div className="form-error" role="alert">
                <CircleAlert size={17} aria-hidden /> {passwordError}
              </div>
            )}
            <div className="settings-actions">
              <button type="submit" className="btn btn-primary" disabled={changingPassword}>
                {changingPassword ? <Spinner size={17} /> : <KeyRound size={17} aria-hidden />}
                {changingPassword ? t("settings.changingPassword") : t("settings.changePassword")}
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Add account modal */}
      <Modal
        open={accountModalOpen}
        title={t("settings.addAccount")}
        hint={t("settings.staffHint")}
        onClose={() => !savingAccount && setAccountModalOpen(false)}
        size="md"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setAccountModalOpen(false)} disabled={savingAccount}>
              {t("common.cancel")}
            </button>
            <button type="submit" form="account-form" className="btn btn-primary" disabled={savingAccount}>
              {savingAccount ? <Spinner size={16} /> : <Plus size={18} aria-hidden />}
              {savingAccount ? t("settings.creatingAccount") : t("settings.createAccount")}
            </button>
          </>
        }
      >
        <form id="account-form" onSubmit={createAccount} className="form-stack" noValidate>
          <label className="field">
            <span className="field-label">
              {t("settings.fullName")} <em>*</em>
            </span>
            <input
              value={accountForm.full_name}
              onChange={(e) => setAccountForm((f) => ({ ...f, full_name: e.target.value }))}
              placeholder={t("settings.fullNamePlaceholder")}
              className={accountErrors.full_name ? "has-error" : ""}
              autoFocus
            />
            {accountErrors.full_name && <span className="field-error">{t(accountErrors.full_name as "settings.nameError")}</span>}
          </label>
          <div className="field-row">
            <label className="field">
              <span className="field-label">
                {t("settings.username")} <em>*</em>
              </span>
              <input
                value={accountForm.username}
                onChange={(e) => setAccountForm((f) => ({ ...f, username: e.target.value }))}
                placeholder={t("settings.usernamePlaceholder")}
                autoCapitalize="none"
                className={accountErrors.username ? "has-error" : ""}
              />
              {accountErrors.username && <span className="field-error">{t(accountErrors.username as "settings.usernameError")}</span>}
            </label>
            <label className="field">
              <span className="field-label">{t("settings.role")}</span>
              <select value={accountForm.role} onChange={(e) => setAccountForm((f) => ({ ...f, role: e.target.value as StaffRole }))}>
                <option value="staff">{t("role.staff")}</option>
                <option value="owner">{t("role.owner")}</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span className="field-label">
              {t("settings.password")} <em>*</em>
            </span>
            <input
              type="password"
              autoComplete="new-password"
              value={accountForm.password}
              onChange={(e) => setAccountForm((f) => ({ ...f, password: e.target.value }))}
              placeholder={t("settings.passwordPlaceholder")}
              className={accountErrors.password ? "has-error" : ""}
            />
            {accountErrors.password && <span className="field-error">{t(accountErrors.password as "settings.passwordError")}</span>}
          </label>
          {accountError && (
            <div className="form-error" role="alert">
              <CircleAlert size={17} aria-hidden /> {accountError}
            </div>
          )}
        </form>
      </Modal>

      {/* Reset password modal */}
      <Modal
        open={resetTarget !== null}
        title={resetTarget ? t("settings.resetPasswordTitle", { name: resetTarget.full_name }) : ""}
        onClose={() => !resetBusy && setResetTarget(null)}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setResetTarget(null)} disabled={resetBusy}>
              {t("common.cancel")}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void confirmResetPassword()} disabled={resetBusy}>
              {resetBusy ? <Spinner size={16} /> : <KeyRound size={17} aria-hidden />} {t("settings.savePassword")}
            </button>
          </>
        }
      >
        <div className="form-stack">
          <label className="field">
            <span className="field-label">{t("settings.newPassword")}</span>
            <input
              type="password"
              autoComplete="new-password"
              value={resetPassword}
              onChange={(e) => {
                setResetPassword(e.target.value);
                setResetError(null);
              }}
              placeholder={t("settings.resetPasswordPlaceholder")}
              className={resetError ? "has-error" : ""}
              autoFocus
            />
            {resetError && <span className="field-error">{resetError}</span>}
          </label>
        </div>
      </Modal>

      <ConfirmDialog
        open={toggleTarget !== null}
        title={
          toggleTarget
            ? toggleTarget.is_active
              ? t("settings.deactivateAccount")
              : t("settings.reactivateAccount")
            : ""
        }
        text={toggleTarget ? `${toggleTarget.full_name} (@${toggleTarget.username})` : ""}
        confirmLabel={toggleTarget?.is_active ? t("settings.deactivateAccount") : t("settings.reactivateAccount")}
        onConfirm={() => void confirmToggleActive()}
        onCancel={() => setToggleTarget(null)}
        busy={toggling}
        danger={Boolean(toggleTarget?.is_active)}
      />

      <ConfirmDialog
        open={resetDemoOpen}
        title={t("settings.resetDemoConfirmTitle")}
        text={t("settings.resetDemoConfirmText")}
        confirmLabel={t("settings.resetDemo")}
        onConfirm={handleResetDemo}
        onCancel={() => setResetDemoOpen(false)}
        busy={resettingDemo}
        danger
      />
    </div>
  );
}
