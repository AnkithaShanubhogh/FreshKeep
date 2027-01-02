import { useState, type FormEvent } from "react";
import { Building2, CircleAlert, KeyRound, UserPlus } from "lucide-react";
import NgoFinder from "../NgoFinder";
import NgoFormModal from "./NgoFormModal";
import { ConfirmDialog, InlineNotice, Modal, Spinner } from "../ui";
import { useToast } from "../../contexts/ToastContext";
import { useI18n } from "../../i18n";
import { api, normalizeError } from "../../lib/api";
import { USERNAME_RE } from "../../lib/validation";
import type { Ngo } from "../../types";

export default function NgoDirectory() {
  const { t, errorText } = useI18n();
  const { showToast } = useToast();
  const [refreshKey, setRefreshKey] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [formTarget, setFormTarget] = useState<Ngo | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Ngo | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [accountTarget, setAccountTarget] = useState<Ngo | null>(null);
  const [accountForm, setAccountForm] = useState({ username: "", full_name: "", password: "" });
  const [accountErrors, setAccountErrors] = useState<Record<string, string>>({});
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);

  function openAdd() {
    setFormTarget(null);
    setFormOpen(true);
  }

  function openEdit(ngo: Ngo) {
    setFormTarget(ngo);
    setFormOpen(true);
  }

  function openDelete(ngo: Ngo) {
    setDeleteTarget(ngo);
    setDeleteError(null);
  }

  function openAccount(ngo: Ngo) {
    setAccountTarget(ngo);
    setAccountForm({ username: "", full_name: ngo.contact_person || "", password: "" });
    setAccountErrors({});
    setAccountError(null);
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteNgo(deleteTarget.id);
      setDeleteTarget(null);
      setRefreshKey((n) => n + 1);
      showToast(t("ngos.deleted"));
    } catch (err) {
      setDeleteError(errorText(normalizeError(err)));
    } finally {
      setDeleting(false);
    }
  }

  async function submitAccount(event: FormEvent) {
    event.preventDefault();
    if (!accountTarget || accountBusy) return;
    const errors: Record<string, string> = {};
    if (!USERNAME_RE.test(accountForm.username.trim())) errors.username = t("ngos.errUsername");
    if (accountForm.password.length < 8) errors.password = t("ngos.errPassword");
    if (accountForm.full_name.trim() && accountForm.full_name.trim().length < 2) {
      errors.full_name = t("settings.nameError");
    }
    setAccountErrors(errors);
    setAccountError(null);
    if (Object.keys(errors).length > 0) return;
    setAccountBusy(true);
    try {
      await api.createNgoAccount(accountTarget.id, {
        username: accountForm.username.trim().toLowerCase(),
        full_name: accountForm.full_name.trim() || null,
        password: accountForm.password,
      });
      showToast(t("ngos.accountCreated"));
      setAccountTarget(null);
      setRefreshKey((n) => n + 1);
    } catch (err) {
      setAccountError(errorText(normalizeError(err)));
    } finally {
      setAccountBusy(false);
    }
  }

  return (
    <div className="page-stack ngo-directory">
      <div className="section-heading">
        <div>
          <h2>{t("ngos.directoryTitle")}</h2>
          <p>{t("ngos.directorySubtitle")}</p>
        </div>
      </div>

      <NgoFinder
        mode="directory"
        refreshKey={refreshKey}
        onAdd={openAdd}
        onEdit={openEdit}
        onDelete={openDelete}
        onCreateAccount={openAccount}
      />

      <NgoFormModal
        open={formOpen}
        ngo={formTarget}
        onClose={() => setFormOpen(false)}
        onSaved={() => setRefreshKey((n) => n + 1)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? t("ngos.deleteTitle", { name: deleteTarget.name }) : ""}
        text={t("ngos.deleteText")}
        confirmLabel={t("ngos.delete")}
        onConfirm={() => void confirmDelete()}
        onCancel={() => !deleting && setDeleteTarget(null)}
        busy={deleting}
        danger
      >
        {deleteTarget && (
          <div className="delete-ngo-summary">
            <Building2 size={18} aria-hidden /> {deleteTarget.name} · {deleteTarget.city}
            {deleteTarget.account && <span> · @{deleteTarget.account.username}</span>}
          </div>
        )}
        {deleteError && (
          <InlineNotice tone="danger">
            <CircleAlert size={18} aria-hidden /> {deleteError}
          </InlineNotice>
        )}
      </ConfirmDialog>

      <Modal
        open={accountTarget !== null}
        title={t("ngos.accountTitle")}
        hint={t("ngos.accountHint")}
        onClose={() => !accountBusy && setAccountTarget(null)}
        size="md"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setAccountTarget(null)} disabled={accountBusy}>
              {t("common.cancel")}
            </button>
            <button type="submit" form="ngo-account-form" className="btn btn-primary" disabled={accountBusy}>
              {accountBusy ? <Spinner size={16} /> : <UserPlus size={17} aria-hidden />}
              {accountBusy ? t("ngos.accountCreating") : t("ngos.accountSubmit")}
            </button>
          </>
        }
      >
        {accountTarget && (
          <form id="ngo-account-form" onSubmit={submitAccount} className="form-stack" noValidate>
            <div className="ngo-account-for">
              <span className="ngo-logo" aria-hidden>
                <Building2 size={18} />
              </span>
              <div>
                <strong>{accountTarget.name}</strong>
                <small>{[accountTarget.area, accountTarget.city].filter(Boolean).join(", ")}</small>
              </div>
            </div>
            {accountTarget.account && (
              <InlineNotice tone="info">
                <KeyRound size={17} aria-hidden />{" "}
                {t("ngos.accountExistsHint", { username: accountTarget.account.username })}
              </InlineNotice>
            )}
            {accountError && (
              <div className="form-error" role="alert">
                <CircleAlert size={17} aria-hidden /> {accountError}
              </div>
            )}
            <label className="field">
              <span className="field-label">
                {t("ngos.accountUsername")} <em>*</em>
              </span>
              <input
                value={accountForm.username}
                onChange={(e) => {
                  setAccountForm((f) => ({ ...f, username: e.target.value }));
                  setAccountErrors((prev) => ({ ...prev, username: "" }));
                }}
                placeholder={t("ngos.accountUsernamePlaceholder")}
                autoCapitalize="none"
                autoComplete="off"
                className={accountErrors.username ? "has-error" : ""}
                autoFocus
              />
              {accountErrors.username && <span className="field-error">{accountErrors.username}</span>}
            </label>
            <label className="field">
              <span className="field-label">{t("ngos.accountFullName")}</span>
              <input
                value={accountForm.full_name}
                onChange={(e) => {
                  setAccountForm((f) => ({ ...f, full_name: e.target.value }));
                  setAccountErrors((prev) => ({ ...prev, full_name: "" }));
                }}
                className={accountErrors.full_name ? "has-error" : ""}
              />
              {accountErrors.full_name && <span className="field-error">{accountErrors.full_name}</span>}
            </label>
            <label className="field">
              <span className="field-label">
                {t("ngos.accountPassword")} <em>*</em>
              </span>
              <input
                type="password"
                autoComplete="new-password"
                value={accountForm.password}
                onChange={(e) => {
                  setAccountForm((f) => ({ ...f, password: e.target.value }));
                  setAccountErrors((prev) => ({ ...prev, password: "" }));
                }}
                placeholder={t("ngos.accountPasswordPlaceholder")}
                className={accountErrors.password ? "has-error" : ""}
              />
              {accountErrors.password && <span className="field-error">{accountErrors.password}</span>}
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
}
