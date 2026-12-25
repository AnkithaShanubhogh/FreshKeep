import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { I18nProvider } from "./i18n";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ToastProvider } from "./contexts/ToastContext";
import Layout from "./components/Layout";
import { PageLoader } from "./components/ui";
import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import BatchesPage from "./pages/BatchesPage";
import AddBatchPage from "./pages/AddBatchPage";
import ReturnsPage from "./pages/ReturnsPage";
import WastePage from "./pages/WastePage";
import ReportsPage from "./pages/ReportsPage";
import SuppliersPage from "./pages/SuppliersPage";
import AlertsPage from "./pages/AlertsPage";
import SettingsPage from "./pages/SettingsPage";

function RequireAuth() {
  const { user, booting } = useAuth();
  const location = useLocation();
  if (booting) {
    return (
      <div className="boot-screen">
        <PageLoader />
      </div>
    );
  }
  if (!user) {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to="/login" replace state={{ from: from === "/" ? "/" : from }} />;
  }
  return <Outlet />;
}

function PublicOnly() {
  const { user, booting } = useAuth();
  if (booting) {
    return (
      <div className="boot-screen">
        <PageLoader />
      </div>
    );
  }
  if (user) return <Navigate to="/" replace />;
  return <LoginPage />;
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
              <Route path="/login" element={<PublicOnly />} />
              <Route element={<RequireAuth />}>
                <Route element={<Layout />}>
                  <Route path="/" element={<DashboardPage />} />
                  <Route path="/batches" element={<BatchesPage />} />
                  <Route path="/add-batch" element={<AddBatchPage />} />
                  <Route path="/returns" element={<ReturnsPage />} />
                  <Route path="/waste" element={<WastePage />} />
                  <Route path="/reports" element={<ReportsPage />} />
                  <Route path="/suppliers" element={<SuppliersPage />} />
                  <Route path="/alerts" element={<AlertsPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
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
