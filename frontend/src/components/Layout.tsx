import { useCallback, useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  BarChart3,
  Bell,
  Boxes,
  ChevronRight,
  Languages,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  PackagePlus,
  Settings,
  ShieldCheck,
  Store,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { useToast } from "../contexts/ToastContext";
import type { MessageKey } from "../i18n";

interface NavItem {
  to: string;
  key: MessageKey;
  icon: typeof LayoutDashboard;
  ownerOnly?: boolean;
}

const NAV: NavItem[] = [
  { to: "/", key: "nav.dashboard", icon: LayoutDashboard },
  { to: "/batches", key: "nav.batches", icon: Boxes },
  { to: "/returns", key: "nav.returns", icon: Truck },
  { to: "/waste", key: "nav.waste", icon: Trash2 },
  { to: "/alerts", key: "nav.alerts", icon: Bell },
  { to: "/reports", key: "nav.reports", icon: BarChart3, ownerOnly: true },
  { to: "/suppliers", key: "nav.suppliers", icon: Store, ownerOnly: true },
  { to: "/settings", key: "nav.settings", icon: Settings },
];

export function BrandMark({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  return (
    <div className={`brand ${compact ? "brand-compact" : ""}`}>
      <div className="brand-icon" aria-hidden>
        <ShieldCheck size={compact ? 20 : 24} strokeWidth={2.4} />
      </div>
      <div className="brand-text">
        <span className="brand-name">{t("app.name")}</span>
        {!compact && <span className="brand-tag">{t("app.tagline")}</span>}
      </div>
    </div>
  );
}

export function LanguageToggle({ className = "" }: { className?: string }) {
  const { lang, toggleLang, t } = useI18n();
  return (
    <button
      type="button"
      className={`lang-toggle ${className}`}
      onClick={toggleLang}
      aria-label={t("auth.languageSwitchAria")}
      title={t("auth.languageSwitchAria")}
    >
      <Languages size={17} aria-hidden />
      <span>{lang === "en" ? "ಕನ್ನಡ" : "English"}</span>
    </button>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const { t } = useI18n();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);

  const isOwner = user?.role === "owner";

  const loadUnread = useCallback(async () => {
    try {
      const result = await api.listAlerts();
      setUnread(result.unread_count);
    } catch {
      // badge is non-critical
    }
  }, []);

  useEffect(() => {
    void loadUnread();
  }, [loadUnread, location.pathname]);

  useEffect(() => {
    const handler = () => void loadUnread();
    window.addEventListener("eg:alerts-changed", handler);
    return () => window.removeEventListener("eg:alerts-changed", handler);
  }, [loadUnread]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    setMoreOpen(false);
  }, [location.pathname]);

  const items = useMemo(() => NAV.filter((item) => !item.ownerOnly || isOwner), [isOwner]);
  const mainMobilePaths = ["/", "/batches", "/returns"];
  const morePaths = items.filter((item) => !mainMobilePaths.includes(item.to)).map((item) => item.to);

  const handleLogout = () => {
    logout();
    showToast(t("auth.loggedOut"), "info");
    navigate("/login", { replace: true });
  };

  if (!user) return null;

  const initials = user.full_name
    .split(" ")
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-top">
          <BrandMark />
          <div className="shop-chip">
            <Store size={15} aria-hidden />
            <span>Rao General Store</span>
          </div>
        </div>

        <nav className="side-nav" aria-label="Main navigation">
          {items.map((item) => {
            const Icon = item.icon;
            const active =
              item.to === "/"
                ? location.pathname === "/"
                : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={`side-link ${active ? "active" : ""}`}
              >
                <span className="side-link-icon">
                  <Icon size={20} aria-hidden />
                </span>
                <span className="side-link-label">{t(item.key)}</span>
                {item.to === "/alerts" && unread > 0 && <span className="nav-badge">{unread}</span>}
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-foot">
          <LanguageToggle className="lang-toggle-side" />
          <div className="user-card">
            <div className="avatar">{initials}</div>
            <div className="user-card-text">
              <strong>{user.full_name}</strong>
              <span>{t(`role.${user.role}`)}</span>
            </div>
            <button type="button" className="icon-btn icon-btn-soft" onClick={handleLogout} aria-label={t("nav.logout")} title={t("nav.logout")}>
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </aside>

      <div className="app-main">
        <header className="mobile-topbar">
          <BrandMark compact />
          <div className="mobile-topbar-actions">
            <LanguageToggle className="lang-toggle-compact" />
            <NavLink to="/alerts" className="mobile-bell" aria-label={t("nav.alerts")}>
              <Bell size={21} aria-hidden />
              {unread > 0 && <span className="nav-badge dot-badge">{unread > 9 ? "9+" : unread}</span>}
            </NavLink>
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Mobile navigation">
        <NavLink to="/" end className={({ isActive }) => `bottom-link ${isActive ? "active" : ""}`}>
          <LayoutDashboard size={21} aria-hidden />
          <span>{t("nav.dashboard")}</span>
        </NavLink>
        <NavLink to="/batches" className={({ isActive }) => `bottom-link ${isActive || location.pathname.startsWith("/batches") ? "active" : ""}`}>
          <Boxes size={21} aria-hidden />
          <span>{t("nav.batches")}</span>
        </NavLink>
        <NavLink to="/add-batch" className="bottom-add" aria-label={t("nav.addBatch")}>
          <span className="bottom-add-btn">
            <PackagePlus size={26} aria-hidden />
          </span>
          <span>{t("nav.addBatch")}</span>
        </NavLink>
        <NavLink to="/returns" className={({ isActive }) => `bottom-link ${isActive ? "active" : ""}`}>
          <span className="bottom-icon-wrap">
            <Truck size={21} aria-hidden />
            {unread > 0 && <span className="bottom-dot" aria-hidden />}
          </span>
          <span>{t("nav.returns")}</span>
        </NavLink>
        <button
          type="button"
          className={`bottom-link bottom-more ${moreOpen || morePaths.includes(location.pathname) ? "active" : ""}`}
          onClick={() => setMoreOpen(true)}
        >
          <MoreHorizontal size={21} aria-hidden />
          <span>{t("nav.more")}</span>
        </button>
      </nav>

      {moreOpen && (
        <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && setMoreOpen(false)}>
          <div className="more-sheet" role="dialog" aria-modal="true" aria-label={t("more.title")}>
            <div className="sheet-handle" aria-hidden />
            <div className="sheet-head">
              <div className="user-card user-card-sheet">
                <div className="avatar">{initials}</div>
                <div className="user-card-text">
                  <strong>{user.full_name}</strong>
                  <span>{t("more.signedInAs", { name: `@${user.username}` })}</span>
                </div>
              </div>
              <button type="button" className="icon-btn" onClick={() => setMoreOpen(false)} aria-label={t("common.close")}>
                <X size={20} />
              </button>
            </div>

            <div className="sheet-grid">
              {items
                .filter((item) => !mainMobilePaths.includes(item.to))
                .map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink key={item.to} to={item.to} className="sheet-link" onClick={() => setMoreOpen(false)}>
                      <span className="sheet-link-icon">
                        <Icon size={21} aria-hidden />
                      </span>
                      <span>{t(item.key)}</span>
                      {item.to === "/alerts" && unread > 0 && <span className="nav-badge">{unread}</span>}
                      <ChevronRight size={18} className="sheet-chevron" aria-hidden />
                    </NavLink>
                  );
                })}
            </div>

            <div className="sheet-foot">
              <LanguageToggle className="lang-toggle-wide" />
              <button type="button" className="btn btn-danger-soft btn-block" onClick={handleLogout}>
                <LogOut size={18} aria-hidden /> {t("more.logout")}
              </button>
              <p className="sheet-version">{t("more.version")}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function RoleBadge({ role }: { role: "owner" | "staff" }) {
  const { t } = useI18n();
  return (
    <span className={`role-badge role-${role}`}>
      {role === "owner" && <ShieldCheck size={14} aria-hidden />}
      {t(`role.${role}`)}
    </span>
  );
}
