import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  Clock,
  Eye,
  HandHeart,
  MapPin,
  Phone,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  DonationSourcePill,
  DonationStatusPill,
  DonationTimeline,
  FOOD_TYPE_KEY,
  STATUS_KEY,
  UNIT_KEY,
} from "../components/DonationBits";
import { ConfirmDialog, EmptyState, ErrorBanner, InlineNotice, Modal, PageHeader, PageLoader, Spinner, notifyAlertsChanged } from "../components/ui";
import { useToast } from "../contexts/ToastContext";
import { useI18n } from "../i18n";
import { api, normalizeError } from "../lib/api";
import {
  formatDateTime,
  formatNumber,
  isoToIstInput,
  istInputToIso,
  pickupLowerInput,
  pickupUpperInput,
  suggestPickupAt,
} from "../lib/dates";
import { mapsHref, telHref, whatsappHref } from "../lib/links";
import type { Donation, DonationStatus } from "../types";

type ModalMode = "details" | "accept" | "decline" | "complete";

const FILTERS: (DonationStatus | "")[] = ["", "requested", "scheduled", "completed", "declined", "cancelled"];

function pickupMinInput(donation: Donation): string {
  const start = new Date(donation.pickup_window_start).getTime();
  if (Number.isFinite(start) && start > Date.now()) return isoToIstInput(donation.pickup_window_start);
  return pickupLowerInput();
}

export default function NgoDonationsPage() {
  const { t, lang, errorText } = useI18n();
  const { showToast } = useToast();

  const [filter, setFilter] = useState<DonationStatus | "">("");
  const [donations, setDonations] = useState<Donation[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingList, setLoadingList] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadedOnce = useMemo(() => ({ current: false }), []);

  const [modalMode, setModalMode] = useState<ModalMode | null>(null);
  const [active, setActive] = useState<Donation | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [pickupAt, setPickupAt] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(
    async (status: DonationStatus | "") => {
      if (loadedOnce.current) setLoadingList(true);
      else setLoading(true);
      setError(null);
      try {
        const data = await api.listNgoDonations(status || undefined);
        setDonations(data);
        loadedOnce.current = true;
      } catch (err) {
        setError(errorText(normalizeError(err)));
      } finally {
        setLoading(false);
        setLoadingList(false);
      }
    },
    [errorText, loadedOnce],
  );

  useEffect(() => {
    void load(filter);
  }, [filter, load]);

  function openModal(mode: ModalMode, donation: Donation) {
    setActive(donation);
    setModalMode(mode);
    setModalError(null);
    setNote("");
    setPickupAt(
      mode === "accept"
        ? suggestPickupAt(donation.pickup_window_start, donation.pickup_window_end, donation.best_before_at)
        : "",
    );
  }

  function closeModal() {
    if (busy) return;
    setModalMode(null);
    setActive(null);
    setModalError(null);
  }

  async function runAction(
    payload: Parameters<typeof api.updateNgoDonation>[1],
    successMessage: string,
  ) {
    if (!active || busy) return;
    setBusy(true);
    setModalError(null);
    try {
      await api.updateNgoDonation(active.id, payload);
      notifyAlertsChanged();
      showToast(successMessage);
      setModalMode(null);
      setActive(null);
      await load(filter);
    } catch (err) {
      setModalError(errorText(normalizeError(err)));
    } finally {
      setBusy(false);
    }
  }

  function submitAccept() {
    if (!active) return;
    if (!pickupAt) {
      setModalError(t("errors.PICKUP_TIME_REQUIRED"));
      return;
    }
    void runAction(
      { action: "accept", pickup_at: istInputToIso(pickupAt), note: note.trim() || null },
      t("ngo.toastAccepted"),
    );
  }

  function submitDecline() {
    if (!active) return;
    if (!note.trim()) {
      setModalError(t("ngo.declineRequired"));
      return;
    }
    void runAction({ action: "decline", note: note.trim() }, t("ngo.toastDeclined"));
  }

  function submitComplete() {
    void runAction({ action: "complete", note: note.trim() || null }, t("ngo.toastCompleted"));
  }

  const donorMessage = active
    ? t("ngos.whatsappMessage", { name: "FreshKeep donor" })
    : "";

  return (
    <div className="ngo-page page-stack">
      <PageHeader title={t("ngo.donationsTitle")} subtitle={t("ngo.donationsSubtitle")} />

      <div className="filter-chips" role="tablist" aria-label={t("ngo.donationsTitle")}>
        {FILTERS.map((status) => (
          <button
            key={status || "all"}
            type="button"
            role="tab"
            aria-selected={filter === status}
            className={`filter-chip ${filter === status ? "active" : ""}`}
            onClick={() => setFilter(status)}
          >
            {status ? t(STATUS_KEY[status]) : t("ngo.filterAll")}
          </button>
        ))}
      </div>

      {loading && donations.length === 0 ? (
        <PageLoader />
      ) : error ? (
        <ErrorBanner message={error} onRetry={() => void load(filter)} />
      ) : donations.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<HandHeart size={32} />}
            title={t("ngo.emptyTitle")}
            text={filter ? t("ngo.emptyFilter") : t("ngo.emptyHint")}
          />
        </div>
      ) : (
        <>
          {loadingList && (
            <div className="inline-loading" role="status">
              <Spinner size={15} /> {t("common.loading")}
            </div>
          )}
          <div className={`donation-grid ${loadingList ? "is-refreshing" : ""}`}>
            {donations.map((donation) => (
              <article key={donation.id} className={`card donation-card ngo-donation-card don-card-${donation.status}`}>
                <div className="donation-card-head">
                  <div className="donation-title">
                    <div className="donation-title-row">
                      <h3>{donation.food_name}</h3>
                      <DonationStatusPill status={donation.status} />
                    </div>
                    <p className="donation-sub">
                      {donation.brand ? `${donation.brand} · ` : ""}
                      {t(FOOD_TYPE_KEY[donation.food_type])} ·{" "}
                      {t("donations.qtyUnit", {
                        qty: formatNumber(donation.quantity, lang),
                        unit: t(UNIT_KEY[donation.unit]),
                      })}
                    </p>
                  </div>
                  <span className="batch-code-chip">{donation.code}</span>
                </div>

                <div className="donation-pills">
                  <DonationSourcePill source={donation.source} batchCode={donation.batch_code} />
                  {donation.safety_confirmed && (
                    <span className="don-safety-pill">
                      <ShieldCheck size={12} aria-hidden /> {t("donations.safetyBadge")}
                    </span>
                  )}
                </div>

                <div className="ngo-donation-facts">
                  <div>
                    <span>
                      <MapPin size={13} aria-hidden /> {t("ngo.pickupAddress")}
                    </span>
                    <strong>{donation.pickup_address}</strong>
                  </div>
                  <div>
                    <span>
                      <Clock size={13} aria-hidden /> {t("ngo.pickupWindow")}
                    </span>
                    <strong>
                      {formatDateTime(donation.pickup_window_start, lang)} –{" "}
                      {formatDateTime(donation.pickup_window_end, lang)}
                    </strong>
                  </div>
                  <div>
                    <span>{t("ngo.bestBefore")}</span>
                    <strong>{formatDateTime(donation.best_before_at, lang)}</strong>
                  </div>
                </div>

                <div className="ngo-donor-row">
                  <div>
                    <span>{t("ngo.contactDonor")}</span>
                    <strong>
                      {donation.contact_name} · {donation.contact_phone}
                    </strong>
                  </div>
                  <div className="ngo-donor-links">
                    <a className="btn btn-secondary btn-sm" href={telHref(donation.contact_phone)}>
                      <Phone size={14} aria-hidden /> {t("ngos.call")}
                    </a>
                    <a
                      className="btn btn-secondary btn-sm"
                      href={whatsappHref(donation.contact_phone, donorMessage)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {t("ngos.whatsapp")}
                    </a>
                    <a
                      className="btn btn-ghost btn-sm"
                      href={mapsHref({
                        latitude: donation.ngo.latitude,
                        longitude: donation.ngo.longitude,
                        address_line: donation.pickup_address,
                        city: donation.ngo.city,
                      })}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <MapPin size={14} aria-hidden /> {t("ngos.openMaps")}
                    </a>
                  </div>
                </div>

                {donation.status === "requested" && (
                  <p className="donation-status-note">
                    <Clock size={14} aria-hidden /> {t("ngo.pendingHint")}
                  </p>
                )}
                {donation.status === "scheduled" && donation.pickup_at && (
                  <p className="donation-status-note is-scheduled">
                    <CalendarClock size={14} aria-hidden />{" "}
                    {t("ngo.scheduledHint", { date: formatDateTime(donation.pickup_at, lang) })}
                  </p>
                )}
                {donation.status === "completed" && donation.completed_at && (
                  <p className="donation-status-note is-completed">
                    <CheckCircle2 size={14} aria-hidden />{" "}
                    {t("ngo.completedHint", { date: formatDateTime(donation.completed_at, lang) })}
                  </p>
                )}
                {donation.status === "declined" && (
                  <p className="donation-status-note is-declined">
                    <XCircle size={14} aria-hidden />{" "}
                    {t("ngo.declinedHint", { reason: donation.decline_reason || "—" })}
                  </p>
                )}
                {donation.status === "cancelled" && (
                  <p className="donation-status-note is-cancelled">
                    <RotateCcw size={14} aria-hidden /> {t("ngo.cancelledHint")}
                  </p>
                )}

                <div className="donation-card-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openModal("details", donation)}>
                    <Eye size={15} aria-hidden /> {t("donations.detailsTitle")}
                  </button>
                  {donation.status === "requested" && (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => void openModal("accept", donation)}>
                        <CalendarClock size={15} aria-hidden /> {t("ngo.accept")}
                      </button>
                      <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => void openModal("decline", donation)}>
                        <XCircle size={15} aria-hidden /> {t("ngo.decline")}
                      </button>
                    </>
                  )}
                  {(donation.status === "requested" || donation.status === "scheduled") && (
                    <button type="button" className="btn btn-success btn-sm" onClick={() => void openModal("complete", donation)}>
                      <CheckCircle2 size={15} aria-hidden /> {t("ngo.complete")}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {/* Details modal */}
      <Modal
        open={modalMode === "details"}
        title={active ? t("donations.detailTitle", { code: active.code }) : ""}
        onClose={closeModal}
        size="lg"
        footer={
          <button type="button" className="btn btn-secondary" onClick={closeModal}>
            {t("common.close")}
          </button>
        }
      >
        {modalError ? (
          <InlineNotice tone="danger">
            <CircleAlert size={18} aria-hidden /> {modalError}
          </InlineNotice>
        ) : active ? (
          <div className="donation-detail">
            <div className="donation-detail-head">
              <div>
                <h3>{active.food_name}</h3>
                <p>
                  {active.brand ? `${active.brand} · ` : ""}
                  {t(FOOD_TYPE_KEY[active.food_type])} ·{" "}
                  {t("donations.qtyUnit", {
                    qty: formatNumber(active.quantity, lang),
                    unit: t(UNIT_KEY[active.unit]),
                  })}
                </p>
              </div>
              <DonationStatusPill status={active.status} />
            </div>

            <div className="donation-pills">
              <DonationSourcePill source={active.source} batchCode={active.batch_code} />
              {active.safety_confirmed && (
                <span className="don-safety-pill">
                  <ShieldCheck size={12} aria-hidden /> {t("donations.safetyBadge")}
                </span>
              )}
            </div>

            <div className="donation-detail-grid">
              <div className="dd-item">
                <span>{t("ngo.contactDonor")}</span>
                <strong>{active.contact_name}</strong>
                <small>{active.contact_phone}</small>
                <div className="dd-links">
                  <a className="btn btn-ghost btn-sm" href={telHref(active.contact_phone)}>
                    <Phone size={14} aria-hidden /> {t("ngos.call")}
                  </a>
                  <a
                    className="btn btn-ghost btn-sm"
                    href={whatsappHref(active.contact_phone, donorMessage)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("ngos.whatsapp")}
                  </a>
                </div>
              </div>
              <div className="dd-item">
                <span>{t("ngo.pickupAddress")}</span>
                <strong>{active.pickup_address}</strong>
                <span>{t("ngo.pickupWindow")}</span>
                <strong>
                  {formatDateTime(active.pickup_window_start, lang)} –{" "}
                  {formatDateTime(active.pickup_window_end, lang)}
                </strong>
                {active.pickup_at && (
                  <>
                    <span>{t("ngo.pickupTime")}</span>
                    <strong>{formatDateTime(active.pickup_at, lang)}</strong>
                  </>
                )}
              </div>
              <div className="dd-item">
                <span>{t("ngo.bestBefore")}</span>
                <strong>{formatDateTime(active.best_before_at, lang)}</strong>
                <span>{t("ngo.quantityLabel")}</span>
                <strong>
                  {formatNumber(active.quantity, lang)} {t(UNIT_KEY[active.unit])}
                </strong>
                {active.decline_reason && (
                  <>
                    <span>{t("donations.declineReason")}</span>
                    <strong>{active.decline_reason}</strong>
                  </>
                )}
              </div>
            </div>

            {active.notes && (
              <div className="dd-notes">
                <span>{t("donations.notes")}</span>
                <p>{active.notes}</p>
              </div>
            )}

            <div className="dd-timeline">
              <h4>{t("donations.timelineTitle")}</h4>
              <DonationTimeline events={active.events} />
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Accept modal */}
      <Modal
        open={modalMode === "accept"}
        title={t("ngo.acceptTitle")}
        hint={t("ngo.acceptHint")}
        onClose={closeModal}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={busy}>
              {t("common.cancel")}
            </button>
            <button type="button" className="btn btn-primary" onClick={submitAccept} disabled={busy}>
              {busy ? <Spinner size={16} /> : <CalendarClock size={17} aria-hidden />} {t("ngo.acceptSubmit")}
            </button>
          </>
        }
      >
        {active && (
          <div className="form-stack">
            {modalError && (
              <div className="form-error" role="alert">
                <CircleAlert size={17} aria-hidden /> {modalError}
              </div>
            )}
            <div className="donation-window-note">
              <span>{t("ngo.pickupWindow")}</span>
              <strong>
                {formatDateTime(active.pickup_window_start, lang)} –{" "}
                {formatDateTime(active.pickup_window_end, lang)}
              </strong>
              <small>
                {t("ngo.bestBefore")}: {formatDateTime(active.best_before_at, lang)}
              </small>
            </div>
            <label className="field">
              <span className="field-label">
                {t("ngo.pickupTime")} <em>*</em>
              </span>
              <input
                type="datetime-local"
                value={pickupAt}
                min={pickupMinInput(active)}
                max={pickupUpperInput(active.pickup_window_end, active.best_before_at)}
                onChange={(e) => {
                  setPickupAt(e.target.value);
                  setModalError(null);
                }}
              />
            </label>
            <label className="field">
              <span className="field-label">{t("ngo.note")}</span>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t("ngo.notePlaceholder")}
              />
            </label>
          </div>
        )}
      </Modal>

      {/* Decline modal */}
      <Modal
        open={modalMode === "decline"}
        title={t("ngo.declineTitle")}
        hint={t("ngo.declineHint")}
        onClose={closeModal}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={busy}>
              {t("common.cancel")}
            </button>
            <button type="button" className="btn btn-danger" onClick={submitDecline} disabled={busy}>
              {busy ? <Spinner size={16} /> : <XCircle size={17} aria-hidden />} {t("ngo.declineSubmit")}
            </button>
          </>
        }
      >
        <div className="form-stack">
          {modalError && (
            <div className="form-error" role="alert">
              <CircleAlert size={17} aria-hidden /> {modalError}
            </div>
          )}
          <label className="field">
            <span className="field-label">
              {t("ngo.declineReason")} <em>*</em>
            </span>
            <textarea
              rows={3}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                setModalError(null);
              }}
              placeholder={t("ngo.declineReasonPlaceholder")}
              autoFocus
            />
          </label>
        </div>
      </Modal>

      {/* Complete confirm */}
      <ConfirmDialog
        open={modalMode === "complete"}
        title={t("ngo.completeTitle")}
        text={
          active
            ? t("ngo.completeText", { donor: active.contact_name, food: active.food_name })
            : ""
        }
        confirmLabel={t("ngo.completeSubmit")}
        onConfirm={submitComplete}
        onCancel={closeModal}
        busy={busy}
      >
        <div className="form-stack">
          {modalError && (
            <div className="form-error" role="alert">
              <CircleAlert size={17} aria-hidden /> {modalError}
            </div>
          )}
          <label className="field">
            <span className="field-label">{t("ngo.note")}</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("ngo.notePlaceholder")}
            />
          </label>
        </div>
      </ConfirmDialog>
    </div>
  );
}
