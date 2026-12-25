import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "./apiError";
import { addDays, currentMonthKey, diffDays, isValidBarcode, monthKeyFromIso, roundMoney, todayIST } from "./dates";
import { demoApi, resetDemo } from "./demo";
import { clearToken, setToken } from "./session";
import type { User } from "../types";

async function loginAs(username: string, password: string): Promise<User> {
  const result = await demoApi.login(username, password);
  setToken(result.access_token);
  return result.user;
}

const loginOwner = () => loginAs("owner", "Owner@1234");
const loginStaff = () => loginAs("staff", "Staff@1234");

async function expectApiError(promise: Promise<unknown>, code: string): Promise<void> {
  try {
    await promise;
    throw new Error("Expected request to fail");
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe(code);
  }
}

beforeEach(() => {
  clearToken();
  resetDemo();
});

describe("date and money helpers", () => {
  it("computes IST calendar arithmetic", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(diffDays("2026-01-01", "2026-01-08")).toBe(7);
    expect(diffDays("2026-01-08", "2026-01-01")).toBe(-7);
    expect(diffDays("2026-01-01", "2026-01-01")).toBe(0);
  });

  it("rounds money half-up to paise", () => {
    expect(roundMoney(123.456)).toBe(123.46);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
    expect(roundMoney(999.995)).toBe(1000);
    expect(roundMoney(0)).toBe(0);
  });

  it("validates barcodes", () => {
    expect(isValidBarcode("8901262010016")).toBe(true);
    expect(isValidBarcode("ABC-123_x")).toBe(true);
    expect(isValidBarcode("12")).toBe(false);
    expect(isValidBarcode("has space")).toBe(false);
    expect(isValidBarcode("")).toBe(false);
  });

  it("converts ISO instants to Asia/Kolkata month keys", () => {
    // 2026-01-31T20:00:00Z is already 2026-02-01 01:30 in India.
    expect(monthKeyFromIso("2026-01-31T20:00:00.000Z")).toBe("2026-02");
    expect(monthKeyFromIso("2026-01-31T18:29:59.000Z")).toBe("2026-01");
  });
});

describe("demo backend rules", () => {
  it("rejects unauthenticated calls", async () => {
    await expectApiError(demoApi.getDashboard(), "NOT_AUTHENTICATED");
  });

  it("seeds the dashboard and monthly report consistently for the owner", async () => {
    await loginOwner();
    const dashboard = await demoApi.getDashboard();
    expect(dashboard.red).toBe(3);
    expect(dashboard.yellow).toBe(1);
    expect(dashboard.green).toBe(3);
    expect(dashboard.active_batches).toBe(7);
    expect(dashboard.returnable_batches).toBe(7);
    expect(dashboard.month_recovered).toBe(220);
    expect(dashboard.month_lost).toBe(490);
    expect(dashboard.month_net).toBe(-270);

    const report = await demoApi.getReport(currentMonthKey());
    expect(report.recovered).toBe(220);
    expect(report.lost).toBe(490);
    expect(report.net).toBe(-270);
    expect(report.refunded_count).toBe(1);
    expect(report.waste_count).toBe(2);
    expect(report.waste_by_type).toEqual({ expired: 0, damaged: 440, surplus: 50 });
  });

  it("hides the monthly summary from staff and blocks owner-only endpoints", async () => {
    await loginStaff();
    const dashboard = await demoApi.getDashboard();
    expect(dashboard.month_recovered).toBeUndefined();
    expect(dashboard.month).toBeUndefined();

    await expectApiError(demoApi.getReport(currentMonthKey()), "FORBIDDEN");
    await expectApiError(demoApi.listUsers(), "FORBIDDEN");
    await expectApiError(
      demoApi.createSupplier({ name: "New Supplier", return_rule: "AFTER_EXPIRY", return_window_days: 5, refund_percentage: 50 }),
      "FORBIDDEN",
    );
    await expectApiError(demoApi.updateSettings({ red_days: 2, yellow_days: 6 }), "FORBIDDEN");
    await expectApiError(demoApi.runAlertCheck(), "FORBIDDEN");
  });

  it("snapshots supplier rule, window and refund percentage onto the batch", async () => {
    await loginOwner();
    const supplier = await demoApi.createSupplier({
      name: "Fresh Farms",
      phone: "9876500000",
      return_rule: "BEFORE_EXPIRY",
      return_window_days: 10,
      refund_percentage: 60,
    });
    const expiry = addDays(todayIST(), 30);
    const batch = await demoApi.createBatch({
      product: { name: "Paneer 200g", brand: "Fresh Farms", category: "Dairy", barcode: "8900000000017" },
      supplier_id: supplier.id,
      quantity: 10,
      cost_price: 100,
      expiry_date: expiry,
    });
    expect(batch.return_deadline).toBe(addDays(expiry, -10));
    expect(batch.return_rule).toBe("BEFORE_EXPIRY");
    expect(batch.return_window_days).toBe(10);
    expect(batch.refund_percentage).toBe(60);
    expect(batch.expected_refund_remaining).toBe(600);

    // Later supplier changes must not rewrite the stored batch snapshot.
    await demoApi.updateSupplier(supplier.id, { refund_percentage: 80, return_rule: "AFTER_EXPIRY", return_window_days: 20 });
    const reloaded = await demoApi.getBatch(batch.id);
    expect(reloaded.return_rule).toBe("BEFORE_EXPIRY");
    expect(reloaded.return_window_days).toBe(10);
    expect(reloaded.refund_percentage).toBe(60);
    expect(reloaded.expected_refund_remaining).toBe(600);
    expect(reloaded.return_deadline).toBe(batch.return_deadline);
  });

  it("reserves stock for drafts, restores it on cancel, and enforces the return state machine", async () => {
    await loginOwner();
    const supplier = await demoApi.createSupplier({
      name: "Return Flow Supplier",
      return_rule: "AFTER_EXPIRY",
      return_window_days: 15,
      refund_percentage: 50,
    });
    const batch = await demoApi.createBatch({
      product: { name: "Flow Biscuits", barcode: "8900000000024" },
      supplier_id: supplier.id,
      quantity: 10,
      cost_price: 40,
      expiry_date: addDays(todayIST(), 10),
    });

    const draft = await demoApi.createReturn({ supplier_id: supplier.id, items: [{ batch_id: batch.id, quantity: 4 }] });
    expect(draft.status).toBe("draft");
    expect(draft.expected_refund).toBe(80);
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(6);

    await expectApiError(
      demoApi.createReturn({ supplier_id: supplier.id, items: [{ batch_id: batch.id, quantity: 7 }] }),
      "INSUFFICIENT_QUANTITY",
    );

    const cancelled = await demoApi.updateReturn(draft.id, { action: "cancel" });
    expect(cancelled.status).toBe("cancelled");
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(10);
    await expectApiError(demoApi.updateReturn(draft.id, { action: "send" }), "INVALID_RETURN_STATE");

    const second = await demoApi.createReturn({ supplier_id: supplier.id, items: [{ batch_id: batch.id, quantity: 4 }] });
    const sent = await demoApi.updateReturn(second.id, { action: "send" });
    expect(sent.status).toBe("sent");
    expect(sent.sent_by_name).toBe("Ananya Rao");

    // Staff can send returns but only the owner can record the refund.
    await loginStaff();
    await expectApiError(demoApi.updateReturn(second.id, { action: "refund", actual_refund_amount: 80 }), "FORBIDDEN");

    await loginOwner();
    const refunded = await demoApi.updateReturn(second.id, { action: "refund", actual_refund_amount: 78.5 });
    expect(refunded.status).toBe("refunded");
    expect(refunded.actual_refund_amount).toBe(78.5);
    await expectApiError(demoApi.updateReturn(second.id, { action: "refund", actual_refund_amount: 10 }), "INVALID_RETURN_STATE");

    const report = await demoApi.getReport(currentMonthKey());
    expect(report.recovered).toBe(roundMoney(220 + 78.5));
    expect(report.refunded_count).toBe(2);
  });

  it("records waste as staff and reflects it in loss and stock", async () => {
    await loginOwner();
    const before = await demoApi.getReport(currentMonthKey());
    const batches = await demoApi.listBatches();
    const target = batches.find((b) => b.quantity_remaining >= 4);
    expect(target).toBeDefined();
    if (!target) return;
    const remainingBefore = target.quantity_remaining;

    await loginStaff();
    const log = await demoApi.createWaste({ batch_id: target.id, waste_type: "expired", quantity: 3, note: "Expired on shelf" });
    expect(log.loss_amount).toBe(roundMoney(3 * target.cost_price));
    expect(log.logged_by_name).toBe("Ravi Kumar");

    const afterBatch = await demoApi.getBatch(target.id);
    expect(afterBatch.quantity_remaining).toBe(remainingBefore - 3);

    await expectApiError(
      demoApi.createWaste({ batch_id: target.id, waste_type: "expired", quantity: remainingBefore }),
      "INSUFFICIENT_QUANTITY",
    );

    await loginOwner();
    const after = await demoApi.getReport(currentMonthKey());
    expect(after.lost).toBe(roundMoney(before.lost + log.loss_amount));
    expect(after.waste_count).toBe(before.waste_count + 1);
    expect(after.net).toBe(roundMoney(after.recovered - after.lost));
  });

  it("raises and re-reads alerts when yellow escalates to red", async () => {
    await loginOwner();
    const supplier = await demoApi.createSupplier({
      name: "Alert Supplier",
      return_rule: "AFTER_EXPIRY",
      return_window_days: 30,
      refund_percentage: 50,
    });
    const batch = await demoApi.createBatch({
      product: { name: "Alert Chips", barcode: "8900000000031" },
      supplier_id: supplier.id,
      quantity: 5,
      cost_price: 20,
      expiry_date: addDays(todayIST(), 5),
    });

    // With defaults (red 3, yellow 7), expiry at +5 days is yellow.
    const initial = await demoApi.listAlerts();
    const expiryAlert = initial.alerts.find((a) => a.batch_id === batch.id && a.type === "expiry");
    expect(expiryAlert).toBeDefined();
    expect(expiryAlert?.severity).toBe("yellow");
    expect(expiryAlert?.is_read).toBe(false);

    if (!expiryAlert) return;
    await demoApi.markAlertRead(expiryAlert.id);
    expect((await demoApi.listAlerts()).alerts.find((a) => a.id === expiryAlert.id)?.is_read).toBe(true);

    // Raising the red threshold escalates the alert and resets it to unread.
    await demoApi.updateSettings({ red_days: 5, yellow_days: 7 });
    const escalated = (await demoApi.listAlerts()).alerts.find((a) => a.id === expiryAlert.id);
    expect(escalated?.severity).toBe("red");
    expect(escalated?.is_read).toBe(false);

    // Running the daily check is idempotent (deduped per user + batch + type + due date).
    const check = await demoApi.runAlertCheck();
    const again = await demoApi.listAlerts();
    expect(again.alerts.filter((a) => a.batch_id === batch.id)).toHaveLength(1);
    // Every active user (owner + staff) receives one copy of each applicable alert.
    expect(check.total).toBe(again.alerts.length * 2);

    // Reserving all remaining stock removes the alerts because nothing is left to act on.
    const draft = await demoApi.createReturn({ supplier_id: supplier.id, items: [{ batch_id: batch.id, quantity: 5 }] });
    const afterReserve = await demoApi.listAlerts();
    expect(afterReserve.alerts.filter((a) => a.batch_id === batch.id)).toHaveLength(0);
    await demoApi.updateReturn(draft.id, { action: "cancel" });
    expect((await demoApi.listAlerts()).alerts.some((a) => a.batch_id === batch.id)).toBe(true);
  });

  it("protects the last active owner account and never exposes passwords", async () => {
    await loginOwner();
    const users = await demoApi.listUsers();
    const owner = users.find((u) => u.username === "owner");
    expect(owner).toBeDefined();
    expect(Object.keys(owner || {})).not.toContain("password");
    if (!owner) return;
    await expectApiError(demoApi.updateUser(owner.id, { is_active: false }), "LAST_OWNER");

    const created = await demoApi.createUser({ full_name: "Meena S", username: "Meena", role: "staff", password: "Password@123" });
    expect(created.username).toBe("meena");
    await expectApiError(
      demoApi.createUser({ full_name: "Duplicate", username: "meena", role: "staff", password: "Password@123" }),
      "USERNAME_EXISTS",
    );
    await expectApiError(demoApi.login("meena", "wrong-pass"), "INVALID_CREDENTIALS");
    const loggedIn = await demoApi.login("meena", "Password@123");
    expect(loggedIn.user.role).toBe("staff");

    await loginOwner();
    await demoApi.updateUser(created.id, { is_active: false, new_password: "NewPass@123" });
    await expectApiError(demoApi.login("meena", "Password@123"), "INVALID_CREDENTIALS");
    await expectApiError(demoApi.login("meena", "NewPass@123"), "ACCOUNT_DISABLED");
  });

  it("supports password change and invalidates nothing until the current password matches", async () => {
    await loginStaff();
    await expectApiError(demoApi.changePassword("wrong", "NewPass@123"), "WRONG_PASSWORD");
    await expectApiError(demoApi.changePassword("Staff@1234", "Staff@1234"), "SAME_PASSWORD");
    const result = await demoApi.changePassword("Staff@1234", "NewPass@123");
    expect(result.ok).toBe(true);
    clearToken();
    await expectApiError(demoApi.login("staff", "Staff@1234"), "INVALID_CREDENTIALS");
    await loginAs("staff", "NewPass@123");
    expect((await demoApi.me()).user.username).toBe("staff");
  });
});
