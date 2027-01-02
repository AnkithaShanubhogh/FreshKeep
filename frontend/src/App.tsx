import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { I18nProvider } from "./i18n";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ToastProvider } from "./contexts/ToastContext";
import Layout, { NgoLayout } from "./components/Layout";
import { PageLoader } from "./components/ui";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import DashboardPage from "./pages/DashboardPage";
import BatchesPage from "./pages/BatchesPage";
import AddBatchPage from "./pages/AddBatchPage";
import ReturnsPage from "./pages/ReturnsPage";
import DonationsPage from "./pages/DonationsPage";
import WastePage from "./pages/WastePage";
import ReportsPage from "./pages/ReportsPage";
import SuppliersPage from "./pages/SuppliersPage";
import AlertsPage from "./pages/AlertsPage";
import SettingsPage from "./pages/SettingsPage";
import NgoDonationsPage from "./pages/NgoDonationsPage";
import NgoProfilePage from "./pages/NgoProfilePage";

function BootScreen() {
  return (
    <div className="boot-screen">
      <PageLoader />
    </div>
  );
}

function RequireAuth() {
  const { user, booting } = useAuth();
  const location = useLocation();
  if (booting) return <BootScreen />;
  if (!user) {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to="/login" replace state={{ from: from === "/" ? "/" : from }} />;
  }
  return <Outlet />;
}

function RequireShopUser() {
  const { user } = useAuth();
  if (user?.role === "ngo") return <Navigate to="/ngo" replace />;
  return <Outlet />;
}

function RequireNgoUser() {
  const { user } = useAuth();
  if (user?.role !== "ngo") return <Navigate to="/" replace />;
  return <Outlet />;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, booting } = useAuth();
  if (booting) return <BootScreen />;
  if (user) return <Navigate to={user.role === "ngo" ? "/ngo" : "/"} replace />;
  return <>{children}</>;
}

// Vite sets BASE_URL to "/" for root hosting and "/FreshKeep/" for GitHub Pages.
const routerBasename = import.meta.env.BASE_URL.replace(/\/+$/, "") || "/";

export default function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <AuthProvider>
          <BrowserRouter basename={routerBasename}>
            <Routes>
              <Route
                path="/login"
                element={
                  <PublicOnly>
                    <LoginPage />
                  </PublicOnly>
                }
              />
              <Route
                path="/register"
                element={
                  <PublicOnly>
                    <RegisterPage />
                  </PublicOnly>
                }
              />
              <Route element={<RequireAuth />}>
                <Route element={<RequireNgoUser />}>
                  <Route element={<NgoLayout />}>
                    <Route path="/ngo" element={<NgoDonationsPage />} />
                    <Route path="/ngo/profile" element={<NgoProfilePage />} />
                  </Route>
                </Route>
                <Route element={<RequireShopUser />}>
                  <Route element={<Layout />}>
                    <Route path="/" element={<DashboardPage />} />
                    <Route path="/batches" element={<BatchesPage />} />
                    <Route path="/add-batch" element={<AddBatchPage />} />
                    <Route path="/returns" element={<ReturnsPage />} />
                    <Route path="/donations" element={<DonationsPage />} />
                    <Route path="/waste" element={<WastePage />} />
                    <Route path="/reports" element={<ReportsPage />} />
                    <Route path="/suppliers" element={<SuppliersPage />} />
                    <Route path="/alerts" element={<AlertsPage />} />
                    <Route path="/settings" element={<SettingsPage />} />
                  </Route>
                </Route>
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </ToastProvider>
    </I18nProvider>
  );
}
