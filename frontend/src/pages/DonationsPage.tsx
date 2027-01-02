import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Building2, HandHeart, History } from "lucide-react";
import { PageHeader } from "../components/ui";
import DonateTab from "../components/donations/DonateTab";
import DonationHistory from "../components/donations/DonationHistory";
import NgoDirectory from "../components/donations/NgoDirectory";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import type { AppSettings } from "../types";

type TabKey = "donate" | "history" | "ngos";

export default function DonationsPage() {
  const { user } = useAuth();
  const { t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const isOwner = user?.role === "owner";

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [historyRefresh, setHistoryRefresh] = useState(0);

  const rawTab = searchParams.get("tab");
  const tab: TabKey =
    rawTab === "history" || (rawTab === "ngos" && isOwner) ? rawTab : "donate";

  useEffect(() => {
    let active = true;
    api
      .getSettings()
      .then((data) => {
        if (active) setSettings(data);
      })
      .catch(() => {
        // Store-type hints are optional; the donate form still works without settings.
      });
    return () => {
      active = false;
    };
  }, []);

  const setTab = useCallback(
    (next: TabKey) => {
      const params = new URLSearchParams(searchParams);
      if (next === "donate") params.delete("tab");
      else params.set("tab", next);
      if (next !== "donate") params.delete("batch");
      setSearchParams(params, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const tabs: { key: TabKey; label: string; icon: typeof HandHeart }[] = [
    { key: "donate", label: t("donations.tabDonate"), icon: HandHeart },
    { key: "history", label: t("donations.tabHistory"), icon: History },
  ];
  if (isOwner) {
    tabs.push({ key: "ngos", label: t("donations.tabNgos"), icon: Building2 });
  }

  return (
    <div className="page-stack donations-page">
      <PageHeader title={t("donations.title")} subtitle={t("donations.subtitle")} />

      <div className="segmented-tabs donations-tabs" role="tablist" aria-label={t("nav.donations")}>
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`seg-tab ${active ? "active" : ""}`}
              onClick={() => setTab(item.key)}
            >
              <Icon size={17} aria-hidden />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {tab === "donate" && (
        <DonateTab
          settings={settings}
          onViewHistory={() => {
            setHistoryRefresh((n) => n + 1);
            setTab("history");
          }}
          onDonationChanged={() => setHistoryRefresh((n) => n + 1)}
        />
      )}

      {tab === "history" && <DonationHistory key={historyRefresh} />}

      {tab === "ngos" && isOwner && <NgoDirectory />}
    </div>
  );
}
