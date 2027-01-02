import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  Clock,
  Eye,
  HandHeart,
  Mail,
  MapPin,
  Phone,
  RotateCcw,
  ShieldCheck,
  Truck,
  XCircle,
} from "lucide-react";
import NgoFinder from "../NgoFinder";
import {
  DonationSourcePill,
  DonationStatusPill,
  DonationTimeline,
  FOOD_TYPE_KEY,
  UNIT_KEY,
} from "../DonationBits";
import { ConfirmDialog, EmptyState, ErrorBanner, InlineNotice, Modal, PageLoader, Spinner, notifyAlertsChanged } from "../ui";
import { useToast } from "../../contexts/ToastContext";
import { useI18n } from "../../i18n";
import { api, normalizeError } from "../../lib/api";
import {
  formatDateTime,
  formatMoney,
  formatNumber,
  isoToIstInput,
  istInputToIso,
  pickupLowerInput,
  pickupUpperInput,
  suggestPickupAt,
} from "../../lib/dates";
import { mailHref, mapsHref, telHref } from "../../lib/links";
import type { Donation, DonationStatus, Ngo } from "../../types";

type ModalMode = "details" | "schedule" | "reassign" | "complete" | "cancel";

const FILTERS: (DonationStatus | "")[] = ["", "requested", "scheduled", "completed", "declined", "cancelled"];

const FILTER_KEY: Record<string, Parameters<ReturnType<typeof useI18n>["t"]>[0]> = {
  "": "donations.filterAll",
  requested: "donations.statusRequested",
  scheduled: "donations.statusScheduled",
  completed: "donations.statusCompleted",
  declined: "donations.statusDeclined",
  cancelled: "donations.statusCancelled",
};

function pickupMinInput(donation: Donation): string {
  const now = Date.now();
  const start = new Date(donation.pickup_window_start).getTime();
  if (Number.isFinite(start) && start > now) return isoToIstInput(donation.pickup_window_start);
  return pickupLowerInput();
}

export default function DonationHistory() {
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
  const [modalLoading, setModalLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const [pickupAt, setPickupAt] = useState("");
  const [reassignNgo, setReassignNgo] = useState<Ngo | null>(null);
  const [actionNote, setActionNote] = useState("");

  const load = useCallback(
    async (status: DonationStatus | "") => {
      if (loadedOnce.current) setLoadingList(true);
      else setLoading(true);
      setError(null);
      try {
        const data = await api.listDonations(status || undefined);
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

  async function openModal(mode: ModalMode, donation: Donation) {
    setActive(donation);
    setModalMode(mode);
    setModalError(null);
    setActionNote("");
    setReassignNgo(null);
    if (mode === "schedule") {
      setPickupAt(suggestPickupAt(donation.pickup_window_start, donation.pickup_window_end, donation.best_before_at));
    } else {
      setPickupAt("");
    }
    if (mode === "details") {
      setModalLoading(true);
      try {
        const fresh = await api.getDonation(donation.id);
        setActive(fresh);
      } catch (err) {
        setModalError(errorText(normalizeError(err)));
      } finally {
        setModalLoading(false);
      }
    }
  }

  function closeModal() {
    if (busy) return;
    setModalMode(null);
    setActive(null);
    setModalError(null);
  }

  async function runAction(
    payload: Parameters<typeof api.updateDonation>[1],
    successMessage: string,
    closeAfter = true,
  ) {
    if (!active || busy) return;
    setBusy(true);
    setModalError(null);
    try {
      await api.updateDonation(active.id, payload);
      notifyAlertsChanged();
      showToast(successMessage);
      if (closeAfter) {
        setModalMode(null);
        setActive(null);
      }
      await load(filter);
    } catch (err) {
      setModalError(errorText(normalizeError(err)));
    } finally {
      setBusy(false);
    }
  }

  function submitSchedule() {
    if (!active) return;
    if (!pickupAt) {
      setModalError(t("errors.PICKUP_TIME_REQUIRED"));
      return;
    }
    void runAction(
      { action: "schedule", pickup_at: istInputToIso(pickupAt) },
      t("donations.toastUpdated"),
    );
  }

  function submitReassign() {
    if (!active) return;
    if (!reassignNgo) {
      setModalError(t("donations.errNgo"));
      return;
    }
    void runAction(
      { action: "reassign", ngo_id: reassignNgo.id, note: actionNote.trim() || null },
      t("donations.toastReassigned"),
    );
  }

  function submitCancel() {
    void runAction(
      { action: "cancel", note: actionNote.trim() || null },
      t("donations.toastCancelled"),
    );
  }

  function submitComplete() {
    void runAction({ action: "complete" }, t("donations.toastCompleted"));
  }

  const canSchedule = active && active.status === "requested";
  const canComplete = active && (active.status === "requested" || active.status === "scheduled");
  const canCancel = active && (active.status === "requested" || active.status === "scheduled");
  const canReassign = active && ["requested", "scheduled", "declined"].includes(active.status);

  return (
    <div className="page-stack donation-history">
      <div className="section-heading history-heading">
        <div>
          <h2>{t("donations.historyTitle")}</h2>
          <p>{t("donations.historySubtitle")}</p>
        </div>
      </div>

      <div className="filter-chips" role="tablist" aria-label={t("donations.historyTitle")}>
        {FILTERS.map((status) => (
          <button
            key={status || "all"}
            type="button"
            role="tab"
            aria-selected={filter === status}
            className={`filter-chip ${filter === status ? "active" : ""}`}
            onClick={() => setFilter(status)}
          >
            {t(FILTER_KEY[status || ""])}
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
            title={t("donations.emptyTitle")}
            text={filter ? t("donations.emptyFilter") : t("donations.emptyHint")}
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
              <article key={donation.id} className={`card donation-card don-card-${donation.status}`}>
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
                  {donation.estimated_value != null && (
                    <span className="don-value-pill">
                      {t("donations.estimatedValue")}: {formatMoney(donation.estimated_value, lang)}
                    </span>
                  )}
                </div>

                <div className="donation-facts">
                  <div>
                    <span>{t("donations.ngoLabel")}</span>
                    <strong>{donation.ngo.name}</strong>
                    <small>
                      <MapPin size={12} aria-hidden /> {[donation.ngo.area, donation.ngo.city].filter(Boolean).join(", ")}
                    </small>
                  </div>
                  <div>
                    <span>{t("donations.pickupAt")}</span>
                    <strong>
                      {donation.pickup_at
                        ? formatDateTime(donation.pickup_at, lang)
                        : `${formatDateTime(donation.pickup_window_start, lang)} – ${formatDateTime(donation.pickup_window_end, lang)}`}
                    </strong>
                  </div>
                  <div>
                    <span>{t("donations.bestBeforeLabel")}</span>
                    <strong>{formatDateTime(donation.best_before_at, lang)}</strong>
                  </div>
                  <div>
                    <span>{t("donations.donatedAt", { date: "" })}</span>
                    <strong>{formatDateTime(donation.created_at, lang)}</strong>
                  </div>
                </div>

                {donation.status === "requested" && (
                  <p className="donation-status-note">
                    <Clock size={14} aria-hidden /> {t("donations.ngoPendingNote")}
                  </p>
                )}
                {donation.status === "scheduled" && donation.pickup_at && (
                  <p className="donation-status-note is-scheduled">
                    <CalendarClock size={14} aria-hidden />{" "}
                    {t("donations.scheduledPickup", { date: formatDateTime(donation.pickup_at, lang) })}
                  </p>
                )}
                {donation.status === "completed" && donation.completed_at && (
                  <p className="donation-status-note is-completed">
                    <CheckCircle2 size={14} aria-hidden />{" "}
                    {t("donations.completedOn", { date: formatDateTime(donation.completed_at, lang) })}
                  </p>
                )}
                {donation.status === "declined" && donation.declined_at && (
                  <p className="donation-status-note is-declined">
                    <XCircle size={14} aria-hidden />{" "}
                    {t("donations.declinedOn", { date: formatDateTime(donation.declined_at, lang) })}
                    {donation.decline_reason ? ` · ${donation.decline_reason}` : ""}
                  </p>
                )}
                {donation.status === "cancelled" && donation.cancelled_at && (
                  <p className="donation-status-note is-cancelled">
                    <RotateCcw size={14} aria-hidden />{" "}
                    {t("donations.cancelledOn", { date: formatDateTime(donation.cancelled_at, lang) })}
                  </p>
                )}

                <div className="donation-card-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openModal("details", donation)}>
                    <Eye size={15} aria-hidden /> {t("donations.detailsTitle")}
                  </button>
                  {donation.status === "requested" && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openModal("schedule", donation)}>
                      <CalendarClock size={15} aria-hidden /> {t("donations.schedule")}
                    </button>
                  )}
                  {canComplete && (
                    <button type="button" className="btn btn-success btn-sm" onClick={() => void openModal("complete", donation)}>
                      <CheckCircle2 size={15} aria-hidden /> {t("donations.complete")}
                    </button>
                  )}
                  {["requested", "scheduled", "declined"].includes(donation.status) && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openModal("reassign", donation)}>
                      <Truck size={15} aria-hidden /> {t("donations.reassign")}
                    </button>
                  )}
                  {["requested", "scheduled"].includes(donation.status) && (
                    <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => void openModal("cancel", donation)}>
                      <RotateCcw size={15} aria-hidden /> {t("donations.cancel")}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </>
      )}

      {/* Detail modal */}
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
        {modalLoading && !active ? (
          <div className="inline-loading">
            <Spinner size={16} /> {t("common.loading")}
          </div>
        ) : modalError ? (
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
                <span>{t("donations.ngoLabel")}</span>
                <strong>{active.ngo.name}</strong>
                <small>
                  {active.ngo.contact_person} · {active.ngo.phone}
                </small>
                <small>
                  {[active.ngo.address_line, active.ngo.area, active.ngo.city, active.ngo.pincode]
                    .filter(Boolean)
                    .join(", ")}
                </small>
                <div className="dd-links">
                  <a className="btn btn-ghost btn-sm" href={telHref(active.ngo.phone)}>
                    <Phone size={14} aria-hidden /> {t("ngos.call")}
                  </a>
                  {active.ngo.email && (
                    <a className="btn btn-ghost btn-sm" href={mailHref(active.ngo.email)}>
                      <Mail size={14} aria-hidden /> {active.ngo.email}
                    </a>
                  )}
                  <a className="btn btn-ghost btn-sm" href={mapsHref(active.ngo)} target="_blank" rel="noreferrer">
                    <MapPin size={14} aria-hidden /> {t("ngos.openMaps")}
                  </a>
                </div>
              </div>
              <div className="dd-item">
                <span>{t("donations.bestBeforeLabel")}</span>
                <strong>{formatDateTime(active.best_before_at, lang)}</strong>
                <span>{t("donations.windowLabel")}</span>
                <strong>
                  {formatDateTime(active.pickup_window_start, lang)} – {formatDateTime(active.pickup_window_end, lang)}
                </strong>
                {active.pickup_at && (
                  <>
                    <span>{t("donations.pickupAt")}</span>
                    <strong>{formatDateTime(active.pickup_at, lang)}</strong>
                  </>
                )}
              </div>
              <div className="dd-item">
                <span>{t("donations.pickupAddress")}</span>
                <strong>{active.pickup_address}</strong>
                <span>{t("donations.contactLabel")}</span>
                <strong>
                  {active.contact_name} · {active.contact_phone}
                </strong>
                {active.estimated_value != null && (
                  <>
                    <span>{t("donations.estimatedValue")}</span>
                    <strong>{formatMoney(active.estimated_value, lang)}</strong>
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

            {active.decline_reason && (
              <InlineNotice tone="warning">
                <CircleAlert size={18} aria-hidden /> {t("donations.declineReason")}: {active.decline_reason}
              </InlineNotice>
            )}

            <div className="dd-timeline">
              <h4>{t("donations.timelineTitle")}</h4>
              <DonationTimeline events={active.events} />
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Schedule modal */}
      <Modal
        open={modalMode === "schedule"}
        title={t("donations.scheduleTitle")}
        hint={t("donations.scheduleHint")}
        onClose={closeModal}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={busy}>
              {t("common.cancel")}
            </button>
            <button type="button" className="btn btn-primary" onClick={submitSchedule} disabled={busy || !canSchedule}>
              {busy ? <Spinner size={16} /> : <CalendarClock size={17} aria-hidden />} {t("donations.schedule")}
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
              <span>{t("donations.windowLabel")}</span>
              <strong>
                {formatDateTime(active.pickup_window_start, lang)} – {formatDateTime(active.pickup_window_end, lang)}
              </strong>
              <small>
                {t("donations.bestBeforeLabel")}: {formatDateTime(active.best_before_at, lang)}
              </small>
            </div>
            <label className="field">
              <span className="field-label">{t("donations.pickupTime")}</span>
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
              <span className="field-hint">{t("donations.pickupTimeHint")}</span>
            </label>
          </div>
        )}
      </Modal>

      {/* Cancel modal */}
      <Modal
        open={modalMode === "cancel"}
        title={t("donations.cancelTitle")}
        onClose={closeModal}
        size="sm"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={busy}>
              {t("common.cancel")}
            </button>
            <button type="button" className="btn btn-danger" onClick={submitCancel} disabled={busy || !canCancel}>
              {busy ? <Spinner size={16} /> : <RotateCcw size={16} aria-hidden />} {t("donations.cancel")}
            </button>
          </>
        }
      >
        <div className="form-stack">
          <p className="confirm-text">{t("donations.cancelText")}</p>
          {modalError && (
            <div className="form-error" role="alert">
              <CircleAlert size={17} aria-hidden /> {modalError}
            </div>
          )}
          <label className="field">
            <span className="field-label">{t("donations.cancelReason")}</span>
            <textarea
              rows={3}
              value={actionNote}
              onChange={(e) => setActionNote(e.target.value)}
              placeholder={t("donations.cancelReasonPlaceholder")}
            />
          </label>
        </div>
      </Modal>

      {/* Reassign modal */}
      <Modal
        open={modalMode === "reassign"}
        title={t("donations.reassignTitle")}
        hint={active ? t("donations.reassignHint", { code: active.code }) : ""}
        onClose={closeModal}
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeModal} disabled={busy}>
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={submitReassign}
              disabled={busy || !canReassign || !reassignNgo}
            >
              {busy ? <Spinner size={16} /> : <Truck size={16} aria-hidden />} {t("donations.reassignSubmit")}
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
            {reassignNgo && (
              <div className="selected-ngo-bar">
                <span className="selected-ngo-icon">
                  <HandHeart size={15} aria-hidden />
                </span>
                <strong>{t("donations.selectedNgo", { name: reassignNgo.name })}</strong>
              </div>
            )}
            <NgoFinder
              mode="select"
              selectedNgoId={reassignNgo?.id ?? null}
              excludeNgoId={active.ngo.id}
              foodTypePreset={active.food_type}
              onSelect={(ngo) => {
                setReassignNgo(ngo);
                setModalError(null);
              }}
            />
            <label className="field">
              <span className="field-label">{t("donations.reassignNote")}</span>
              <input
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                placeholder={t("donations.reassignNotePlaceholder")}
              />
            </label>
          </div>
        )}
      </Modal>

      {/* Complete confirm */}
      <ConfirmDialog
        open={modalMode === "complete"}
        title={t("donations.completeTitle")}
        text={
          active
            ? t("donations.completeText", { ngo: active.ngo.name, food: active.food_name })
            : ""
        }
        confirmLabel={t("donations.complete")}
        onConfirm={submitComplete}
        onCancel={closeModal}
        busy={busy}
      >
        {modalError && (
          <div className="form-error" role="alert">
            <CircleAlert size={17} aria-hidden /> {modalError}
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
