import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Building2,
  Check,
  Clock,
  Crosshair,
  Edit3,
  ExternalLink,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  UserRound,
  X,
} from "lucide-react";
import { useI18n, type MessageKey } from "../i18n";
import { api, normalizeError } from "../lib/api";
import { formatDistance } from "../lib/dates";
import { mailHref, mapsHref, telHref, whatsappHref } from "../lib/links";
import { EmptyState, ErrorBanner, Spinner } from "./ui";
import { FOOD_TYPES, FOOD_TYPE_KEY } from "./DonationBits";
import type { FoodType, Ngo, NgoListParams } from "../types";

const CITY_SPOTS: { name: string; lat: number; lng: number }[] = [
  { name: "Udupi", lat: 13.3409, lng: 74.7421 },
  { name: "Manipal", lat: 13.3525, lng: 74.7856 },
  { name: "Kundapura", lat: 13.6267, lng: 74.6902 },
  { name: "Karkala", lat: 13.2144, lng: 74.9923 },
  { name: "Mangaluru", lat: 12.9141, lng: 74.856 },
  { name: "Surathkal", lat: 13.0068, lng: 74.7943 },
  { name: "Moodbidri", lat: 13.069, lng: 74.995 },
  { name: "Puttur", lat: 12.759, lng: 75.201 },
];

const RADII = [5, 10, 25, 50, 75];
const LOCATION_KEY = "fk_ngo_location_v1";

interface StoredLocation {
  lat: number;
  lng: number;
  label: string;
}

function readStoredLocation(): StoredLocation | null {
  try {
    const raw = localStorage.getItem(LOCATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredLocation;
    if (
      parsed &&
      typeof parsed.lat === "number" &&
      typeof parsed.lng === "number" &&
      typeof parsed.label === "string"
    ) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeStoredLocation(location: StoredLocation | null): void {
  try {
    if (location) localStorage.setItem(LOCATION_KEY, JSON.stringify(location));
    else localStorage.removeItem(LOCATION_KEY);
  } catch {
    // private mode: keep in memory only
  }
}

export interface NgoFinderProps {
  mode: "select" | "directory";
  selectedNgoId?: number | null;
  excludeNgoId?: number | null;
  foodTypePreset?: FoodType | "";
  onSelect?: (ngo: Ngo) => void;
  onAdd?: () => void;
  onEdit?: (ngo: Ngo) => void;
  onDelete?: (ngo: Ngo) => void;
  onCreateAccount?: (ngo: Ngo) => void;
  refreshKey?: number;
}

export default function NgoFinder({
  mode,
  selectedNgoId = null,
  excludeNgoId = null,
  foodTypePreset,
  onSelect,
  onAdd,
  onEdit,
  onDelete,
  onCreateAccount,
  refreshKey = 0,
}: NgoFinderProps) {
  const { t, lang, errorText } = useI18n();
  const [location, setLocation] = useState<StoredLocation | null>(() => readStoredLocation());
  const [radius, setRadius] = useState(25);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [foodType, setFoodType] = useState<FoodType | "">(foodTypePreset || "");
  const [acceptingOnly, setAcceptingOnly] = useState(mode === "select");
  const [ngos, setNgos] = useState<Ngo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (foodTypePreset !== undefined) setFoodType(foodTypePreset || "");
  }, [foodTypePreset]);

  useEffect(() => {
    writeStoredLocation(location);
  }, [location]);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const params: NgoListParams = {
          radius_km: radius,
          q: debouncedQuery,
          food_type: foodType,
          accepting_only: acceptingOnly,
          include_inactive: mode === "directory",
        };
        if (location) {
          params.lat = location.lat;
          params.lng = location.lng;
        }
        const data = await api.listNgos(params);
        if (active) setNgos(data);
      } catch (err) {
        if (active) setError(normalizeError(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [location, radius, debouncedQuery, foodType, acceptingOnly, mode, refreshTick, refreshKey]);

  const locateMe = useCallback(() => {
    setGeoError(null);
    if (!("geolocation" in navigator)) {
      setGeoError("ngos.geoUnsupported");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        setLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          label: t("ngos.yourLocation"),
        });
      },
      () => {
        setLocating(false);
        setGeoError("ngos.geoError");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }, [t]);

  const displayList = useMemo(
    () => (excludeNgoId != null ? ngos.filter((ngo) => ngo.id !== excludeNgoId) : ngos),
    [ngos, excludeNgoId],
  );

  return (
    <div className="ngo-finder">
      <div className="card ngo-search-controls">
        <div className="ngo-geo-row">
          <button type="button" className="btn btn-primary ngo-locate-btn" onClick={locateMe} disabled={locating}>
            {locating ? <Spinner size={16} /> : <Crosshair size={17} aria-hidden />}
            {locating ? t("ngos.locating") : t("ngos.useMyLocation")}
          </button>
          <div className="search-box ngo-search-box">
            <Search size={18} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("ngos.searchPlaceholder")}
              aria-label={t("ngos.searchPlaceholder")}
            />
            {query && (
              <button type="button" className="search-clear" onClick={() => setQuery("")} aria-label={t("common.close")}>
                <X size={15} />
              </button>
            )}
          </div>
        </div>

        <div className="ngo-city-row">
          <span className="ngo-control-label">{t("ngos.chooseCity")}</span>
          <div className="city-chips">
            {CITY_SPOTS.map((spot) => {
              const active = location?.label === spot.name;
              return (
                <button
                  key={spot.name}
                  type="button"
                  className={`city-chip ${active ? "active" : ""}`}
                  onClick={() => {
                    setGeoError(null);
                    setLocation({ lat: spot.lat, lng: spot.lng, label: spot.name });
                  }}
                >
                  {spot.name}
                </button>
              );
            })}
            {location && (
              <button
                type="button"
                className="city-chip city-chip-clear"
                onClick={() => {
                  setGeoError(null);
                  setLocation(null);
                }}
              >
                <X size={13} aria-hidden /> {t("ngos.clearLocation")}
              </button>
            )}
          </div>
        </div>

        {geoError && (
          <p className="field-error" role="alert">
            {t(geoError as MessageKey)}
          </p>
        )}

        <div className="ngo-filter-row">
          <div className="ngo-filter-group">
            <span className="ngo-control-label">{t("ngos.radiusLabel")}</span>
            <div className="filter-chips filter-chips-plain">
              {RADII.map((km) => (
                <button
                  key={km}
                  type="button"
                  className={`filter-chip ${radius === km ? "active" : ""}`}
                  onClick={() => setRadius(km)}
                  disabled={!location}
                >
                  {km} km
                </button>
              ))}
            </div>
          </div>
          <label className="field ngo-food-filter">
            <span className="field-label">{t("ngos.foodTypeFilter")}</span>
            <select value={foodType} onChange={(e) => setFoodType(e.target.value as FoodType | "")}>
              <option value="">{t("ngos.allFoodTypes")}</option>
              {FOOD_TYPES.map((type) => (
                <option key={type} value={type}>
                  {t(FOOD_TYPE_KEY[type])}
                </option>
              ))}
            </select>
          </label>
          <label className="check-line ngo-accepting-check">
            <input
              type="checkbox"
              checked={acceptingOnly}
              onChange={(e) => setAcceptingOnly(e.target.checked)}
            />
            <span>{t("ngos.acceptingOnly")}</span>
          </label>
        </div>

        {location && (
          <p className="ngo-location-note">
            <MapPin size={14} aria-hidden />{" "}
            {t("ngos.showingWithin", { radius, label: location.label })}
          </p>
        )}
      </div>

      {error ? (
        <ErrorBanner message={errorText(error)} onRetry={() => setRefreshTick((n) => n + 1)} />
      ) : (
        <>
          <div className="ngo-results-head">
            <p className="result-count">{t("ngos.resultsCount", { count: displayList.length })}</p>
            <div className="ngo-results-tools">
              {loading && <Spinner size={16} />}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setRefreshTick((n) => n + 1)}
                disabled={loading}
              >
                <RefreshCw size={15} aria-hidden /> {t("common.refresh")}
              </button>
              {mode === "directory" && onAdd && (
                <button type="button" className="btn btn-primary btn-sm" onClick={onAdd}>
                  <Plus size={17} aria-hidden /> {t("ngos.addNgo")}
                </button>
              )}
            </div>
          </div>

          {loading && displayList.length === 0 ? (
            <div className="inline-loading" role="status">
              {t("common.loading")}
            </div>
          ) : displayList.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={<Building2 size={32} />}
                title={t("ngos.emptyTitle")}
                text={t("ngos.emptyHint")}
                action={
                  mode === "directory" && onAdd ? (
                    <button type="button" className="btn btn-primary" onClick={onAdd}>
                      <Plus size={18} aria-hidden /> {t("ngos.addNgo")}
                    </button>
                  ) : undefined
                }
              />
            </div>
          ) : (
            <div className={`ngo-grid ${loading ? "is-refreshing" : ""}`}>
              {displayList.map((ngo) => {
                const selected = selectedNgoId === ngo.id;
                const unavailable = !ngo.is_active || !ngo.accepting_donations;
                return (
                  <article
                    key={ngo.id}
                    className={`card ngo-card ${selected ? "is-selected" : ""} ${!ngo.is_active ? "is-inactive" : ""}`}
                  >
                    <div className="ngo-card-head">
                      <div className="ngo-title">
                        <span className="ngo-logo" aria-hidden>
                          <Building2 size={20} />
                        </span>
                        <div>
                          <h3>{ngo.name}</h3>
                          <p>
                            {[ngo.area, ngo.city].filter(Boolean).join(", ")}
                            {ngo.district && ngo.district.toLowerCase() !== ngo.city.toLowerCase()
                              ? ` · ${ngo.district}`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <div className="ngo-badges">
                        {ngo.distance_km !== null && (
                          <span className="distance-chip">
                            <MapPin size={13} aria-hidden /> {formatDistance(ngo.distance_km, lang)}
                          </span>
                        )}
                        {ngo.is_verified && (
                          <span className="ngo-badge badge-verified">
                            <ShieldCheck size={13} aria-hidden /> {t("ngos.verified")}
                          </span>
                        )}
                        {mode === "directory" && !ngo.is_verified && (
                          <span className="ngo-badge badge-unverified">{t("ngos.unverified")}</span>
                        )}
                        {mode === "directory" && !ngo.is_active && (
                          <span className="ngo-badge badge-inactive">{t("ngos.inactive")}</span>
                        )}
                        {!ngo.accepting_donations && (
                          <span className="ngo-badge badge-closed">{t("ngos.notAccepting")}</span>
                        )}
                      </div>
                    </div>

                    <p className="ngo-address">
                      <MapPin size={15} aria-hidden />{" "}
                      {[ngo.address_line, ngo.area, ngo.city, ngo.district, ngo.state, ngo.pincode]
                        .filter(Boolean)
                        .join(", ")}
                    </p>

                    <div className="ngo-details">
                      <span>
                        <UserRound size={14} aria-hidden /> {ngo.contact_person}
                      </span>
                      <a href={telHref(ngo.phone)}>
                        <Phone size={14} aria-hidden /> {ngo.phone}
                      </a>
                      {ngo.email && (
                        <a href={mailHref(ngo.email)}>
                          <Mail size={14} aria-hidden /> {ngo.email}
                        </a>
                      )}
                      {ngo.pickup_hours && (
                        <span>
                          <Clock size={14} aria-hidden /> {ngo.pickup_hours}
                        </span>
                      )}
                    </div>

                    {ngo.accepted_food_types.length > 0 && (
                      <div className="food-tags">
                        {ngo.accepted_food_types.map((type) => (
                          <span key={type} className={`food-tag food-tag-${type}`}>
                            {t(FOOD_TYPE_KEY[type] ?? "foodType.other")}
                          </span>
                        ))}
                      </div>
                    )}

                    {ngo.notes && <p className="ngo-notes">{ngo.notes}</p>}

                    {mode === "directory" && ngo.account && (
                      <p className="ngo-account-line">
                        <UserRound size={14} aria-hidden />{" "}
                        {t("ngos.loginAccount", { username: ngo.account.username })}
                        {!ngo.account.is_active && ` · ${t("ngos.accountInactive")}`}
                      </p>
                    )}

                    <div className="ngo-card-foot">
                      <div className="ngo-contact-actions">
                        <a className="btn btn-secondary btn-sm" href={telHref(ngo.phone)}>
                          <Phone size={15} aria-hidden /> {t("ngos.call")}
                        </a>
                        <a
                          className="btn btn-secondary btn-sm"
                          href={whatsappHref(ngo.phone, t("ngos.whatsappMessage", { name: ngo.name }))}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <MessageCircle size={15} aria-hidden /> {t("ngos.whatsapp")}
                        </a>
                        <a className="btn btn-ghost btn-sm" href={mapsHref(ngo)} target="_blank" rel="noreferrer">
                          <ExternalLink size={15} aria-hidden /> {t("ngos.openMaps")}
                        </a>
                      </div>

                      {mode === "select" && onSelect && (
                        <button
                          type="button"
                          className={`btn btn-sm ${selected ? "btn-success" : "btn-primary"}`}
                          onClick={() => onSelect(ngo)}
                          disabled={unavailable}
                        >
                          {selected ? (
                            <>
                              <Check size={15} aria-hidden /> {t("ngos.selected")}
                            </>
                          ) : (
                            t("ngos.select")
                          )}
                        </button>
                      )}

                      {mode === "directory" && (
                        <div className="ngo-admin-actions">
                          {onEdit && (
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEdit(ngo)}>
                              <Edit3 size={15} aria-hidden /> {t("common.edit")}
                            </button>
                          )}
                          {onCreateAccount && !ngo.account && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => onCreateAccount(ngo)}
                              disabled={!ngo.is_active}
                            >
                              <UserPlus size={15} aria-hidden /> {t("ngos.createLogin")}
                            </button>
                          )}
                          {onDelete && (
                            <button
                              type="button"
                              className="btn btn-danger-soft btn-sm"
                              onClick={() => onDelete(ngo)}
                            >
                              <Trash2 size={15} aria-hidden /> {t("ngos.delete")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
