import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  BellRing,
  Eye,
  EyeOff,
  HeartHandshake,
  IndianRupee,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { LanguageToggle } from "../components/Layout";
import { useI18n } from "../i18n";
import { DEMO_MODE, normalizeError } from "../lib/api";
import { ApiError } from "../lib/apiError";

export default function LoginPage() {
  const { login } = useAuth();
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const from = (location.state as { from?: string } | null)?.from || "/";

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    if (!username.trim() || !password) {
      setErrorCode("VALIDATION_ERROR");
      return;
    }
    setSubmitting(true);
    setErrorCode(null);
    try {
      const loggedIn = await login(username, password);
      const destination =
        loggedIn.role === "ngo" ? "/ngo" : from === "/ngo" || from.startsWith("/ngo/") ? "/" : from;
      navigate(destination, { replace: true });
    } catch (error) {
      setErrorCode(normalizeError(error));
    } finally {
      setSubmitting(false);
    }
  }

  function fillDemo(user: "owner" | "staff" | "ngo") {
    setUsername(user);
    setPassword(user === "owner" ? "Owner@1234" : user === "staff" ? "Staff@1234" : "Ngo@1234");
    setErrorCode(null);
  }

  return (
    <div className="login-page">
      <div className="login-blob blob-a" aria-hidden />
      <div className="login-blob blob-b" aria-hidden />

      <section className="login-hero">
        <div className="login-hero-inner">
          <div className="hero-brand">
            <div className="brand-icon brand-icon-lg" aria-hidden>
              <ShieldCheck size={30} strokeWidth={2.3} />
            </div>
            <span>{t("app.name")}</span>
          </div>

          <div className="hero-copy">
            <span className="hero-kicker">
              <Sparkles size={15} aria-hidden /> {t("app.tagline")}
            </span>
            <h1>{t("auth.brandHeadline")}</h1>
            <p>{t("auth.brandSub")}</p>
          </div>

          <ul className="hero-features">
            <li>
              <span className="hero-feature-icon feature-red">
                <BellRing size={19} aria-hidden />
              </span>
              {t("auth.feature1")}
            </li>
            <li>
              <span className="hero-feature-icon feature-purple">
                <Users size={19} aria-hidden />
              </span>
              {t("auth.feature2")}
            </li>
            <li>
              <span className="hero-feature-icon feature-green">
                <IndianRupee size={19} aria-hidden />
              </span>
              {t("auth.feature3")}
            </li>
          </ul>

          <div className="hero-art" aria-hidden>
            <div className="art-card art-red">
              <span className="art-dot" />
              <div>
                <strong>Amul Butter 500g</strong>
                <small>Expires in 2 days</small>
              </div>
              <span className="art-tag">₹1,440</span>
            </div>
            <div className="art-card art-yellow">
              <span className="art-dot" />
              <div>
                <strong>Tata Tea Gold 500g</strong>
                <small>Return due in 6 days</small>
              </div>
              <span className="art-tag">₹1,980</span>
            </div>
            <div className="art-card art-green">
              <span className="art-dot" />
              <div>
                <strong>Dettol Handwash 200ml</strong>
                <small>180 days safe</small>
              </div>
              <span className="art-tag">₹560</span>
            </div>
          </div>
        </div>
      </section>

      <section className="login-panel">
        <div className="login-panel-inner">
          <LanguageToggle className="login-lang-toggle" />
          <div className="login-mobile-brand">
            <div className="brand-icon" aria-hidden>
              <ShieldCheck size={22} strokeWidth={2.4} />
            </div>
            <span>{t("app.name")}</span>
          </div>

          <div className="login-card">
            <div className="login-card-head">
              <h2>{t("auth.welcome")}</h2>
              <p>{t("auth.subtitle")}</p>
            </div>

            {DEMO_MODE && (
              <div className="demo-mode-banner">
                <Sparkles size={16} aria-hidden /> {t("auth.demoModeNotice")}
              </div>
            )}

            <form onSubmit={handleSubmit} className="form-stack" noValidate>
              <label className="field">
                <span className="field-label">{t("auth.username")}</span>
                <div className="input-with-icon">
                  <UserRound size={19} aria-hidden />
                  <input
                    id="login-username"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder={t("auth.usernamePlaceholder")}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                  />
                </div>
              </label>

              <label className="field">
                <span className="field-label">{t("auth.password")}</span>
                <div className="input-with-icon">
                  <LockKeyhole size={19} aria-hidden />
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder={t("auth.passwordPlaceholder")}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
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
              </label>

              {errorCode && (
                <div className="form-error" role="alert">
                  {errorText(errorCode)}
                </div>
              )}

              <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={submitting}>
                {submitting ? t("auth.signingIn") : t("auth.signIn")}
                {!submitting && <ArrowRight size={19} aria-hidden />}
              </button>
            </form>

            {DEMO_MODE && (
              <div className="demo-accounts">
                <div className="demo-accounts-head">
                  <strong>{t("auth.demoTitle")}</strong>
                  <span>{t("auth.demoHint")}</span>
                </div>
                <div className="demo-account-grid">
                  <button type="button" className="demo-account demo-owner" onClick={() => fillDemo("owner")}>
                    <span className="demo-avatar">O</span>
                    <span className="demo-account-text">
                      <strong>owner / Owner@1234</strong>
                      <small>{t("auth.demoOwnerHint")}</small>
                    </span>
                  </button>
                  <button type="button" className="demo-account demo-staff" onClick={() => fillDemo("staff")}>
                    <span className="demo-avatar">S</span>
                    <span className="demo-account-text">
                      <strong>staff / Staff@1234</strong>
                      <small>{t("auth.demoStaffHint")}</small>
                    </span>
                  </button>
                  <button type="button" className="demo-account demo-ngo" onClick={() => fillDemo("ngo")}>
                    <span className="demo-avatar">
                      <HeartHandshake size={16} aria-hidden />
                    </span>
                    <span className="demo-account-text">
                      <strong>ngo / Ngo@1234</strong>
                      <small>{t("auth.demoNgoHint")}</small>
                    </span>
                  </button>
                </div>
              </div>
            )}

            <p className="login-footnote">
              {t("auth.noAccount")}{" "}
              <Link to="/register" className="text-link">
                {t("auth.createAccount")}
              </Link>
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

export function loginErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}
