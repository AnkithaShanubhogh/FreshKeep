import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "./apiError";
import { addDays, currentMonthKey, diffDays, isValidBarcode, monthKeyFromIso, roundMoney, todayIST } from "./dates";
import { demoApi, resetDemo } from "./demo";
import { clearToken, setToken } from "./session";
import type { Ngo, User } from "../types";

async function loginAs(username: string, password: string): Promise<User> {
  const result = await demoApi.login(username, password);
  setToken(result.access_token);
  return result.user;
}

const loginOwner = () => loginAs("owner", "Owner@1234");
const loginStaff = () => loginAs("staff", "Staff@1234");
const loginNgo = () => loginAs("ngo", "Ngo@1234");

function futureIso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

async function ngoByName(name: string): Promise<Ngo> {
  const ngos = await demoApi.listNgos({ include_inactive: true });
  const ngo = ngos.find((item) => item.name === name);
  if (!ngo) throw new Error(`Missing NGO in directory: ${name}`);
  return ngo;
}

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

describe("registration, roles and shop profile", () => {
  it("registers an owner and stores the business profile", async () => {
    const created = await demoApi.register({
      role: "owner",
      username: "ProducePal",
      full_name: "Nisha Rao",
      password: "Password@123",
      business_name: "Coastal Fresh Mart",
      store_type: "produce",
      city: "Mangaluru",
    });
    expect(created.user.role).toBe("owner");
    expect(created.user.username).toBe("producepal");
    expect(created.shop).toEqual({ name: "Coastal Fresh Mart", store_type: "produce", city: "Mangaluru" });

    setToken(created.access_token);
    expect((await demoApi.me()).shop).toEqual(created.shop);
    const settings = await demoApi.getSettings();
    expect(settings.business_name).toBe("Coastal Fresh Mart");
    expect(settings.store_type).toBe("produce");
    expect(settings.city).toBe("Mangaluru");

    await expectApiError(
      demoApi.register({
        role: "owner",
        username: "OWNER",
        full_name: "Duplicate Owner",
        password: "Password@123",
        business_name: "Another Store",
        store_type: "grocery",
      }),
      "USERNAME_EXISTS",
    );
    await expectApiError(
      demoApi.register({
        role: "owner",
        username: "noshop",
        full_name: "No Shop",
        password: "Password@123",
        store_type: "grocery",
      }),
      "VALIDATION_ERROR",
    );
    await expectApiError(
      demoApi.register({
        role: "owner",
        username: "badtype",
        full_name: "Bad Type",
        password: "Password@123",
        business_name: "Bad Store",
        store_type: "bakery" as never,
      }),
      "VALIDATION_ERROR",
    );
    await expectApiError(
      demoApi.register({ role: "staff", username: "ab", full_name: "Short Name", password: "Password@123" }),
      "VALIDATION_ERROR",
    );
    await expectApiError(
      demoApi.register({ role: "staff", username: "shortpass", full_name: "Short Pass", password: "123" }),
      "VALIDATION_ERROR",
    );
  });

  it("lets staff sign up to the workspace and keeps owner-only tools locked", async () => {
    const created = await demoApi.register({
      role: "staff",
      username: "CounterOne",
      full_name: "Deepa Shetty",
      password: "Password@123",
      business_name: "Should Not Apply",
      store_type: "restaurant",
      city: "Mangaluru",
    });
    expect(created.user.role).toBe("staff");
    expect(created.user.username).toBe("counterone");
    expect(created.shop).toEqual({ name: "Rao General Store", store_type: "grocery", city: "Udupi" });

    setToken(created.access_token);
    expect((await demoApi.getSettings()).business_name).toBe("Rao General Store");
    await expectApiError(demoApi.updateSettings({ red_days: 3, yellow_days: 7, business_name: "Staff Edit" }), "FORBIDDEN");
    await expectApiError(demoApi.listUsers(), "FORBIDDEN");
    await expectApiError(
      demoApi.createNgo({
        name: "Staff NGO",
        contact_person: "Staff Person",
        phone: "9876500000",
        address_line: "Some Road",
        city: "Udupi",
        accepted_food_types: ["packaged"],
      }),
      "FORBIDDEN",
    );
    const batches = await demoApi.listBatches();
    expect(Array.isArray(batches)).toBe(true);
    expect((await demoApi.me()).user.full_name).toBe("Deepa Shetty");
  });

  it("updates the business profile in settings for every shop user", async () => {
    await loginOwner();
    const updated = await demoApi.updateSettings({
      red_days: 3,
      yellow_days: 7,
      business_name: "Spice Route Kitchen",
      store_type: "restaurant",
      city: "Manipal",
    });
    expect(updated.business_name).toBe("Spice Route Kitchen");
    expect(updated.store_type).toBe("restaurant");
    expect(updated.city).toBe("Manipal");
    expect((await demoApi.me()).shop).toEqual({
      name: "Spice Route Kitchen",
      store_type: "restaurant",
      city: "Manipal",
    });

    await expectApiError(
      demoApi.updateSettings({ red_days: 3, yellow_days: 7, store_type: "bakery" as never }),
      "VALIDATION_ERROR",
    );
    await expectApiError(demoApi.updateSettings({ red_days: 3, yellow_days: 7, business_name: "A" }), "VALIDATION_ERROR");

    await loginStaff();
    expect((await demoApi.me()).shop.name).toBe("Spice Route Kitchen");
    await expectApiError(demoApi.updateSettings({ red_days: 3, yellow_days: 7, business_name: "Staff Edit" }), "FORBIDDEN");
  });

  it("registers an NGO with its own login and blocks it from shop endpoints", async () => {
    const created = await demoApi.register({
      role: "ngo",
      username: "KaravaliFoodAid",
      full_name: "Shreya Pai",
      password: "Password@123",
      ngo_name: "Karavali Food Aid",
      phone: "9876501111",
      email: "hello@karavalifoodaid.example",
      address_line: "12 Temple Road",
      area: "Kadri",
      city: "Mangaluru",
      district: "Dakshina Kannada",
      pincode: "575002",
      latitude: 12.925,
      longitude: 74.855,
      pickup_hours: "9 AM - 6 PM",
      notes: "Evening pickups only.",
    });
    expect(created.user.role).toBe("ngo");
    expect(created.user.username).toBe("karavalifoodaid");
    expect(created.user.ngo_id).toBeGreaterThan(0);
    expect(created.user.ngo_name).toBe("Karavali Food Aid");

    setToken(created.access_token);
    expect((await demoApi.me()).user.ngo_name).toBe("Karavali Food Aid");
    const profile = await demoApi.getNgoMe();
    expect(profile.name).toBe("Karavali Food Aid");
    expect(profile.contact_person).toBe("Shreya Pai");
    expect(profile.is_verified).toBe(false);
    expect(profile.is_active).toBe(true);
    expect(profile.accepting_donations).toBe(true);
    expect(profile.accepted_food_types).toEqual(["packaged", "cooked", "bakery", "produce", "dairy", "other"]);
    expect(profile.account).toBeNull();
    expect(profile.latitude).toBe(12.925);
    expect(profile.longitude).toBe(74.855);

    await expectApiError(demoApi.getDashboard(), "FORBIDDEN");
    await expectApiError(demoApi.listBatches(), "FORBIDDEN");
    await expectApiError(demoApi.listNgos(), "FORBIDDEN");
    await expectApiError(demoApi.listDonations(), "FORBIDDEN");
    await expectApiError(demoApi.listNgoDonations("bad" as never), "INVALID_STATUS");

    await expectApiError(
      demoApi.register({
        role: "ngo",
        username: "dupngo",
        full_name: "Duplicate NGO",
        password: "Password@123",
        ngo_name: "karavali food aid",
        phone: "9876501112",
        address_line: "14 Temple Road",
        city: "MANGALURU",
      }),
      "NGO_NAME_EXISTS",
    );
    await expectApiError(
      demoApi.register({
        role: "ngo",
        username: "badngo",
        full_name: "Bad NGO",
        password: "Password@123",
        ngo_name: "Bad NGO",
        phone: "12",
        address_line: "14 Temple Road",
        city: "Udupi",
      }),
      "VALIDATION_ERROR",
    );

    await loginOwner();
    await expectApiError(demoApi.getNgoMe(), "FORBIDDEN");
    await expectApiError(demoApi.listNgoDonations(), "FORBIDDEN");
    await expectApiError(demoApi.updateNgoDonation(1, { action: "complete" }), "FORBIDDEN");
  });

  it("seeds demo NGOs around Dakshina Kannada and an NGO demo login", async () => {
    const seeded = await demoApi.login("ngo", "Ngo@1234");
    expect(seeded.user.role).toBe("ngo");
    expect(seeded.user.ngo_name).toBe("Annapoorna Meal Trust");
    setToken(seeded.access_token);
    const profile = await demoApi.getNgoMe();
    expect(profile.name).toBe("Annapoorna Meal Trust");
    expect(profile.account).toBeNull();
    expect(profile.is_verified).toBe(true);

    await loginOwner();
    const all = await demoApi.listNgos({ include_inactive: true });
    expect(all).toHaveLength(8);
    expect(all.filter((ngo) => ngo.account !== null)).toHaveLength(1);
    expect(all.find((ngo) => ngo.name === "Annapoorna Meal Trust")?.account?.username).toBe("ngo");
    expect(new Set(all.map((ngo) => ngo.city))).toEqual(
      new Set(["Udupi", "Kundapura", "Karkala", "Mangaluru", "Moodbidri", "Puttur"]),
    );
    expect(all.every((ngo) => ngo.phone.startsWith("900000000"))).toBe(true);
    expect(all.every((ngo) => ngo.email?.endsWith(".example"))).toBe(true);
  });

  it("protects NGO logins in user management but allows deactivation and password reset", async () => {
    await loginOwner();
    const users = await demoApi.listUsers();
    const ngoUser = users.find((u) => u.username === "ngo");
    expect(ngoUser?.role).toBe("ngo");
    if (!ngoUser) return;

    await expectApiError(demoApi.updateUser(ngoUser.id, { role: "staff" }), "NGO_ACCOUNT_MANAGED");
    await expectApiError(demoApi.updateUser(ngoUser.id, { full_name: "Changed Name" }), "NGO_ACCOUNT_MANAGED");
    expect((await demoApi.updateUser(ngoUser.id, { full_name: ngoUser.full_name })).full_name).toBe(ngoUser.full_name);

    const deactivated = await demoApi.updateUser(ngoUser.id, { is_active: false });
    expect(deactivated.is_active).toBe(false);
    await expectApiError(demoApi.login("ngo", "Ngo@1234"), "ACCOUNT_DISABLED");

    await loginOwner();
    await demoApi.updateUser(ngoUser.id, { is_active: true, new_password: "NewNgo@1234" });
    await expectApiError(demoApi.login("ngo", "Ngo@1234"), "INVALID_CREDENTIALS");
    const relogin = await demoApi.login("ngo", "NewNgo@1234");
    expect(relogin.user.role).toBe("ngo");
    expect(relogin.user.ngo_id).toBe(ngoUser.ngo_id);
  });
});

describe("NGO directory", () => {
  it("sorts nearby NGOs by live distance and filters by query, food type and status", async () => {
    await loginOwner();
    const udupi = await demoApi.listNgos({ lat: 13.3409, lng: 74.7421, radius_km: 10 });
    expect(udupi.length).toBeGreaterThanOrEqual(2);
    expect(udupi[0].name).toBe("Annapoorna Meal Trust");
    expect(udupi[0].distance_km).toBeLessThan(0.5);
    for (let i = 1; i < udupi.length; i += 1) {
      expect(udupi[i].distance_km as number).toBeGreaterThanOrEqual(udupi[i - 1].distance_km as number);
    }
    expect(udupi.every((ngo) => (ngo.distance_km as number) <= 10)).toBe(true);
    expect(udupi.some((ngo) => ngo.city === "Mangaluru")).toBe(false);

    const mangaluru = await demoApi.listNgos({ lat: 12.9141, lng: 74.856, radius_km: 25, q: "food bank" });
    expect(mangaluru.map((ngo) => ngo.name)).toEqual(["Mangaluru Food Bank"]);
    expect(mangaluru[0].distance_km).toBe(0);

    const dairy = await demoApi.listNgos({ food_type: "dairy" });
    expect(dairy.length).toBeGreaterThan(0);
    expect(dairy.every((ngo) => ngo.accepted_food_types.includes("dairy"))).toBe(true);
    for (let i = 1; i < dairy.length; i += 1) {
      expect(dairy[i - 1].city.toLowerCase().localeCompare(dairy[i].city.toLowerCase())).toBeLessThanOrEqual(0);
    }

    const accepting = await demoApi.listNgos({ accepting_only: true });
    expect(accepting.length).toBe(8);

    await loginStaff();
    await expectApiError(demoApi.listNgos({ lat: 13.34 }), "INVALID_COORDINATES");
    await expectApiError(demoApi.listNgos({ radius_km: 0 }), "VALIDATION_ERROR");
    await expectApiError(demoApi.listNgos({ radius_km: 201 }), "VALIDATION_ERROR");
    await expectApiError(demoApi.listNgos({ food_type: "raw" as never }), "INVALID_FOOD_TYPE");
    const staffView = await demoApi.listNgos({ include_inactive: true });
    expect(staffView.every((ngo) => ngo.account === null)).toBe(true);
  });

  it("lets owners create, verify, update and delete NGOs with one linked login each", async () => {
    await loginOwner();
    const created = await demoApi.createNgo({
      name: "Belthangady Food Circle",
      contact_person: "Harish Gowda",
      phone: "+91 98765 43210",
      email: "hello@belthangadyfc.example",
      address_line: "Main Road, Belthangady",
      area: "Belthangady",
      city: "Belthangady",
      district: "Dakshina Kannada",
      state: "Karnataka",
      pincode: "574214",
      latitude: 12.988,
      longitude: 75.273,
      accepted_food_types: ["packaged", "produce", "packaged"],
    });
    expect(created.name).toBe("Belthangady Food Circle");
    expect(created.accepted_food_types).toEqual(["packaged", "produce"]);
    expect(created.is_active).toBe(true);
    expect(created.accepting_donations).toBe(true);
    expect(created.is_verified).toBe(false);
    expect(created.account).toBeNull();
    expect(created.distance_km).toBeNull();

    await expectApiError(
      demoApi.createNgo({
        name: "belthangady food circle",
        contact_person: "Someone Else",
        phone: "9876500000",
        address_line: "Other Road",
        city: "BELTHANGADY",
        accepted_food_types: ["packaged"],
      }),
      "NGO_NAME_EXISTS",
    );
    await expectApiError(
      demoApi.createNgo({
        name: "Empty Foods",
        contact_person: "Someone Else",
        phone: "9876500000",
        address_line: "Other Road",
        city: "Udupi",
        accepted_food_types: [],
      }),
      "VALIDATION_ERROR",
    );
    await expectApiError(
      demoApi.createNgo({
        name: "Bad Phone Trust",
        contact_person: "Someone Else",
        phone: "123",
        address_line: "Other Road",
        city: "Udupi",
        accepted_food_types: ["packaged"],
      }),
      "VALIDATION_ERROR",
    );
    await expectApiError(
      demoApi.createNgo({
        name: "Half Coords Trust",
        contact_person: "Someone Else",
        phone: "9876500000",
        address_line: "Other Road",
        city: "Udupi",
        latitude: 13.34,
        accepted_food_types: ["packaged"],
      }),
      "VALIDATION_ERROR",
    );

    const updated = await demoApi.updateNgo(created.id, {
      is_verified: true,
      accepting_donations: false,
      notes: "Updated note.",
      latitude: 12.99,
      longitude: 75.28,
    });
    expect(updated.is_verified).toBe(true);
    expect(updated.accepting_donations).toBe(false);
    expect(updated.notes).toBe("Updated note.");
    expect(updated.latitude).toBe(12.99);
    expect(updated.longitude).toBe(75.28);
    expect(updated.account).toBeNull();

    const paused = await demoApi.listNgos({ accepting_only: true });
    expect(paused.some((ngo) => ngo.id === created.id)).toBe(false);

    const usernameInvalid = await demoApi.createNgoAccount(created.id, {
      username: "ab",
      password: "Password@123",
    }).catch((error: unknown) => error as ApiError);
    expect(usernameInvalid).toBeInstanceOf(ApiError);
    expect((usernameInvalid as ApiError).code).toBe("VALIDATION_ERROR");
    await expectApiError(
      demoApi.createNgoAccount(created.id, { username: "owner", password: "Password@123" }),
      "USERNAME_EXISTS",
    );
    await expectApiError(
      demoApi.createNgoAccount(created.id, { username: "validname", password: "123" }),
      "VALIDATION_ERROR",
    );

    const withAccount = await demoApi.createNgoAccount(created.id, {
      username: "BelthangadyFC",
      full_name: "Harish G.",
      password: "Password@123",
    });
    expect(withAccount.account?.username).toBe("belthangadyfc");
    expect(withAccount.account?.is_active).toBe(true);
    await expectApiError(
      demoApi.createNgoAccount(created.id, { username: "secondlogin", password: "Password@123" }),
      "NGO_ACCOUNT_EXISTS",
    );

    const loggedIn = await demoApi.login("BelthangadyFC", "Password@123");
    expect(loggedIn.user.role).toBe("ngo");
    expect(loggedIn.user.full_name).toBe("Harish G.");
    expect(loggedIn.user.ngo_name).toBe("Belthangady Food Circle");
    setToken(loggedIn.access_token);
    const ownProfile = await demoApi.getNgoMe();
    expect(ownProfile.phone).toBe("+91 98765 43210");
    expect(ownProfile.account).toBeNull();

    // NGOs can edit contact fields, food types, coordinates and accepting status, but not identity/verification.
    const selfUpdated = await demoApi.updateNgoMe({
      name: "Hacked Name",
      is_active: false,
      is_verified: false,
      phone: "9000000099",
      accepting_donations: true,
      accepted_food_types: ["bakery"],
      latitude: 12.95,
      longitude: 75.25,
      pickup_hours: "10 AM - 5 PM",
      notes: "Now bakery only.",
    } as never);
    expect(selfUpdated.name).toBe("Belthangady Food Circle");
    expect(selfUpdated.is_active).toBe(true);
    expect(selfUpdated.is_verified).toBe(true);
    expect(selfUpdated.phone).toBe("9000000099");
    expect(selfUpdated.accepting_donations).toBe(true);
    expect(selfUpdated.accepted_food_types).toEqual(["bakery"]);
    expect(selfUpdated.latitude).toBe(12.95);
    expect(selfUpdated.longitude).toBe(75.25);
    expect(selfUpdated.pickup_hours).toBe("10 AM - 5 PM");
    expect(selfUpdated.notes).toBe("Now bakery only.");

    await expectApiError(demoApi.updateNgoMe({ accepted_food_types: [] }), "VALIDATION_ERROR");
    await expectApiError(demoApi.updateNgoMe({ latitude: 12.95 }), "VALIDATION_ERROR");
    await expectApiError(demoApi.updateNgoMe({ pincode: "123" }), "VALIDATION_ERROR");

    await loginOwner();
    const inactive = await demoApi.createNgo({
      name: "Temporarily Closed Trust",
      contact_person: "Rekha",
      phone: "9876500001",
      address_line: "Temple Street",
      city: "Udupi",
      accepted_food_types: ["packaged"],
    });
    await demoApi.updateNgo(inactive.id, { is_active: false });
    await expectApiError(
      demoApi.createNgoAccount(inactive.id, { username: "closedngo", password: "Password@123" }),
      "NGO_INACTIVE",
    );
    expect((await demoApi.listNgos()).some((ngo) => ngo.id === inactive.id)).toBe(false);
    expect((await demoApi.listNgos({ include_inactive: true })).some((ngo) => ngo.id === inactive.id)).toBe(true);

    await loginStaff();
    expect((await demoApi.listNgos({ include_inactive: true })).some((ngo) => ngo.id === inactive.id)).toBe(false);

    await loginOwner();
    const deleted = await demoApi.deleteNgo(created.id);
    expect(deleted.ok).toBe(true);
    expect((await demoApi.listNgos({ include_inactive: true })).some((ngo) => ngo.id === created.id)).toBe(false);
    await expectApiError(demoApi.login("belthangadyfc", "Password@123"), "INVALID_CREDENTIALS");
  });

  it("geocodes owner-entered addresses through Nominatim and fails soft", async () => {
    await loginOwner();
    await expectApiError(demoApi.geocodeNgo("ab"), "VALIDATION_ERROR");

    const fetchMock = vi.fn(async (_input: string | URL | Request, _init?: RequestInit): Promise<Response> => {
      return { ok: true, json: async () => [] } as unknown as Response;
    });
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => [{ lat: "13.3409", lon: "74.7421", display_name: "Kadiyali, Udupi, Karnataka, India" }],
      } as unknown as Response)
      .mockResolvedValueOnce({ ok: false, json: async () => ({}) } as unknown as Response)
      .mockRejectedValueOnce(new Error("network down"));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const hit = await demoApi.geocodeNgo("Kadiyali Udupi");
      expect(hit).toEqual({
        found: true,
        latitude: 13.3409,
        longitude: 74.7421,
        display_name: "Kadiyali, Udupi, Karnataka, India",
      });
      const requested = String(fetchMock.mock.calls[0][0]);
      expect(requested).toContain("https://nominatim.openstreetmap.org/search");
      expect(requested).toContain("countrycodes=in");
      expect(requested).toContain("q=Kadiyali+Udupi");

      expect(await demoApi.geocodeNgo("Unknown Place")).toEqual({
        found: false,
        latitude: null,
        longitude: null,
        display_name: null,
      });
      expect(await demoApi.geocodeNgo("Broken Network")).toEqual({
        found: false,
        latitude: null,
        longitude: null,
        display_name: null,
      });
    } finally {
      vi.unstubAllGlobals();
    }

    await loginStaff();
    await expectApiError(demoApi.geocodeNgo("Kadiyali Udupi"), "FORBIDDEN");
  });
});

describe("food donations", () => {
  it("donates a near-expiry batch, reserves stock and reports donated stats separately", async () => {
    await loginOwner();
    const supplier = await demoApi.createSupplier({
      name: "Donation Foods",
      phone: "9876500001",
      return_rule: "AFTER_EXPIRY",
      return_window_days: 15,
      refund_percentage: 50,
    });
    const batch = await demoApi.createBatch({
      product: { name: "Whole Wheat Bread 400g", brand: "Daily Bake", category: "Bakery", barcode: "8900000000101", is_food: true },
      supplier_id: supplier.id,
      quantity: 10,
      cost_price: 35,
      expiry_date: addDays(todayIST(), 5),
    });
    const nonFood = await demoApi.createBatch({
      product: { name: "Steel Scrubber", category: "Household", barcode: "8900000000102", is_food: false },
      supplier_id: supplier.id,
      quantity: 5,
      cost_price: 20,
      expiry_date: addDays(todayIST(), 2),
    });
    const far = await demoApi.createBatch({
      product: { name: "Long Life Atta 5kg", barcode: "8900000000103" },
      supplier_id: supplier.id,
      quantity: 5,
      cost_price: 260,
      expiry_date: addDays(todayIST(), 30),
    });
    const expired = await demoApi.createBatch({
      product: { name: "Old Jam 200g", barcode: "8900000000104" },
      supplier_id: supplier.id,
      quantity: 4,
      cost_price: 60,
      expiry_date: addDays(todayIST(), -1),
    });

    const eligibleIds = (await demoApi.listEligibleBatches()).map((item) => item.id);
    expect(eligibleIds).toContain(batch.id);
    expect(eligibleIds).not.toContain(nonFood.id);
    expect(eligibleIds).not.toContain(far.id);
    expect(eligibleIds).not.toContain(expired.id);

    const beforeReport = await demoApi.getReport(currentMonthKey());
    const beforeDash = await demoApi.getDashboard();
    const annapoorna = await ngoByName("Annapoorna Meal Trust");
    const created = await demoApi.createDonation({
      source: "batch",
      batch_id: batch.id,
      ngo_id: annapoorna.id,
      quantity: 4,
      pickup_window_start: futureIso(60 * 60 * 1000),
      pickup_window_end: futureIso(3 * 60 * 60 * 1000),
      pickup_address: "Rao General Store, Car Street, Udupi",
      contact_phone: "9876543210",
      notes: "Pickup from back entrance",
      safety_confirmed: true,
    });
    expect(created.status).toBe("requested");
    expect(created.source).toBe("batch");
    expect(created.batch_id).toBe(batch.id);
    expect(created.batch_code).toBe(batch.code);
    expect(created.food_name).toBe("Whole Wheat Bread 400g");
    expect(created.food_type).toBe("packaged");
    expect(created.unit).toBe("units");
    expect(created.quantity).toBe(4);
    expect(created.estimated_value).toBe(140);
    expect(created.contact_name).toBe("Ananya Rao");
    expect(created.safety_confirmed).toBe(true);
    expect(created.ngo.name).toBe("Annapoorna Meal Trust");
    expect(created.events.map((event) => event.action)).toEqual(["created"]);
    expect(created.best_before_at).toBe(new Date(`${batch.expiry_date}T23:59:59+05:30`).toISOString());
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(6);
    expect((await demoApi.listDonations("requested")).map((item) => item.id)).toContain(created.id);
    expect((await demoApi.getDonation(created.id)).events).toHaveLength(1);

    // In-flight donations are neither recovered cash nor waste until completed.
    let report = await demoApi.getReport(currentMonthKey());
    expect(report.donated_count).toBe(beforeReport.donated_count);
    expect(report.recovered).toBe(beforeReport.recovered);
    expect(report.lost).toBe(beforeReport.lost);
    expect(report.net).toBe(beforeReport.net);

    await loginNgo();
    expect((await demoApi.listNgoDonations()).map((item) => item.id)).toContain(created.id);
    expect((await demoApi.listNgoDonations("requested")).map((item) => item.id)).toContain(created.id);
    const completed = await demoApi.updateNgoDonation(created.id, {
      action: "complete",
      note: "Collected in the morning.",
    });
    expect(completed.status).toBe("completed");
    expect(completed.completed_by_name).toBe("Annapoorna Meal Trust");
    expect(completed.events.map((event) => event.action)).toEqual(["created", "completed"]);

    await loginOwner();
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(6);
    report = await demoApi.getReport(currentMonthKey());
    expect(report.donated_count).toBe(beforeReport.donated_count + 1);
    expect(report.donated_units).toBe(beforeReport.donated_units + 4);
    expect(report.donated_value).toBe(roundMoney(beforeReport.donated_value + 140));
    expect(report.donations.map((item) => item.id)).toContain(created.id);
    expect(report.recovered).toBe(beforeReport.recovered);
    expect(report.lost).toBe(beforeReport.lost);
    expect(report.net).toBe(beforeReport.net);

    const dash = await demoApi.getDashboard();
    expect(dash.month_donated_count).toBe((beforeDash.month_donated_count || 0) + 1);
    expect(dash.month_donated_units).toBe((beforeDash.month_donated_units || 0) + 4);
    expect(dash.month_donated_value).toBe(roundMoney((beforeDash.month_donated_value || 0) + 140));
    expect(dash.month_recovered).toBe(beforeDash.month_recovered);
    expect(dash.month_lost).toBe(beforeDash.month_lost);
    expect(dash.month_net).toBe(beforeDash.month_net);

    await loginStaff();
    const staffDash = await demoApi.getDashboard();
    expect(staffDash.month_donated_count).toBeUndefined();
    expect(staffDash.month_donated_units).toBeUndefined();
    expect(staffDash.month_donated_value).toBeUndefined();

    await loginOwner();
    await expectApiError(demoApi.deleteNgo(annapoorna.id), "NGO_HAS_DONATIONS");
  });

  it("validates batch donation eligibility, pickup windows and NGO availability", async () => {
    await loginOwner();
    const supplier = await demoApi.createSupplier({
      name: "Validation Foods",
      phone: "9876500002",
      return_rule: "AFTER_EXPIRY",
      return_window_days: 15,
      refund_percentage: 50,
    });
    const expiry = addDays(todayIST(), 1);
    const near = await demoApi.createBatch({
      product: { name: "Paneer 200g", barcode: "8900000000111" },
      supplier_id: supplier.id,
      quantity: 5,
      cost_price: 90,
      expiry_date: expiry,
    });
    const nonFood = await demoApi.createBatch({
      product: { name: "Bath Soap", barcode: "8900000000112", is_food: false },
      supplier_id: supplier.id,
      quantity: 5,
      cost_price: 35,
      expiry_date: addDays(todayIST(), 2),
    });
    const expired = await demoApi.createBatch({
      product: { name: "Expired Curd 400g", barcode: "8900000000113" },
      supplier_id: supplier.id,
      quantity: 5,
      cost_price: 30,
      expiry_date: addDays(todayIST(), -1),
    });
    const far = await demoApi.createBatch({
      product: { name: "Rice 5kg", barcode: "8900000000114" },
      supplier_id: supplier.id,
      quantity: 5,
      cost_price: 400,
      expiry_date: addDays(todayIST(), 30),
    });

    const annapoorna = await ngoByName("Annapoorna Meal Trust");
    const puttur = await ngoByName("Puttur Helping Hands");
    const moodbidri = await ngoByName("Moodbidri Annadana Foundation");
    const karkala = await ngoByName("Karkala Grama Seva Trust");
    const expiryEndMs = Date.parse(new Date(`${expiry}T23:59:59+05:30`).toISOString());

    const base = {
      source: "batch" as const,
      batch_id: near.id,
      ngo_id: annapoorna.id,
      quantity: 1,
      pickup_window_start: futureIso(60 * 60 * 1000),
      pickup_window_end: futureIso(2 * 60 * 60 * 1000),
      pickup_address: "Shop address, Udupi",
      contact_phone: "9876543210",
      safety_confirmed: true,
    };

    await expectApiError(demoApi.createDonation({ ...base, safety_confirmed: false }), "SAFETY_CONFIRMATION_REQUIRED");
    await expectApiError(demoApi.createDonation({ ...base, batch_id: null }), "BATCH_REQUIRED");
    await expectApiError(demoApi.createDonation({ ...base, source: "prepared" }), "BATCH_NOT_ALLOWED");
    await expectApiError(demoApi.createDonation({ ...base, quantity: 0 }), "VALIDATION_ERROR");
    await expectApiError(demoApi.createDonation({ ...base, quantity: 6 }), "INSUFFICIENT_QUANTITY");
    await expectApiError(demoApi.createDonation({ ...base, contact_phone: "12" }), "VALIDATION_ERROR");
    await expectApiError(demoApi.createDonation({ ...base, pickup_address: "x" }), "VALIDATION_ERROR");
    await expectApiError(
      demoApi.createDonation({ ...base, pickup_window_start: futureIso(2 * 60 * 60 * 1000), pickup_window_end: futureIso(60 * 60 * 1000) }),
      "INVALID_PICKUP_WINDOW",
    );
    await expectApiError(
      demoApi.createDonation({ ...base, pickup_window_start: futureIso(-2 * 60 * 60 * 1000), pickup_window_end: futureIso(-60 * 60 * 1000) }),
      "PICKUP_WINDOW_PASSED",
    );
    await expectApiError(
      demoApi.createDonation({
        ...base,
        pickup_window_end: new Date(expiryEndMs + 60_000).toISOString(),
      }),
      "PICKUP_AFTER_BEST_BEFORE",
    );
    await expectApiError(demoApi.createDonation({ ...base, batch_id: nonFood.id }), "NOT_FOOD");
    await expectApiError(demoApi.createDonation({ ...base, batch_id: expired.id }), "EXPIRED_BATCH");
    await expectApiError(demoApi.createDonation({ ...base, batch_id: far.id }), "NOT_EXPIRING_SOON");
    await expectApiError(
      demoApi.createDonation({ ...base, ngo_id: puttur.id, food_type: "dairy" }),
      "NGO_FOOD_TYPE_NOT_ACCEPTED",
    );
    // A failed create must not reserve any stock.
    expect((await demoApi.getBatch(near.id)).quantity_remaining).toBe(5);

    await demoApi.updateNgo(moodbidri.id, { is_active: false });
    await expectApiError(demoApi.createDonation({ ...base, ngo_id: moodbidri.id }), "NGO_INACTIVE");
    await demoApi.updateNgo(karkala.id, { accepting_donations: false });
    await expectApiError(demoApi.createDonation({ ...base, ngo_id: karkala.id }), "NGO_NOT_ACCEPTING");
    expect((await demoApi.getBatch(near.id)).quantity_remaining).toBe(5);
  });

  it("supports restaurant prepared-food donations and validates best-before timing", async () => {
    await loginOwner();
    await demoApi.updateSettings({
      red_days: 3,
      yellow_days: 7,
      business_name: "Spice Route Kitchen",
      store_type: "restaurant",
      city: "Udupi",
    });
    const annapoorna = await ngoByName("Annapoorna Meal Trust");
    const bestBefore = futureIso(4 * 60 * 60 * 1000);
    const base = {
      source: "prepared" as const,
      ngo_id: annapoorna.id,
      food_name: "Veg Pulao & Raita",
      brand: "Spice Route Kitchen",
      food_type: "cooked" as const,
      quantity: 25,
      unit: "meals" as const,
      best_before_at: bestBefore,
      pickup_window_start: futureIso(30 * 60 * 1000),
      pickup_window_end: futureIso(90 * 60 * 1000),
      pickup_address: "Spice Route Kitchen, Manipal Road, Udupi",
      contact_phone: "9876543210",
      safety_confirmed: true,
    };

    const created = await demoApi.createDonation({ ...base, contact_name: "Chef Ramesh" });
    expect(created.source).toBe("prepared");
    expect(created.batch_id).toBeNull();
    expect(created.batch_code).toBeNull();
    expect(created.estimated_value).toBeNull();
    expect(created.food_name).toBe("Veg Pulao & Raita");
    expect(created.food_type).toBe("cooked");
    expect(created.unit).toBe("meals");
    expect(created.quantity).toBe(25);
    expect(created.best_before_at).toBe(bestBefore);
    expect(created.contact_name).toBe("Chef Ramesh");
    expect(created.status).toBe("requested");

    await expectApiError(demoApi.createDonation({ ...base, food_name: "   " }), "FOOD_NAME_REQUIRED");
    await expectApiError(demoApi.createDonation({ ...base, batch_id: 1 }), "BATCH_NOT_ALLOWED");
    await expectApiError(demoApi.createDonation({ ...base, food_type: null }), "FOOD_TYPE_REQUIRED");
    await expectApiError(demoApi.createDonation({ ...base, unit: null }), "UNIT_REQUIRED");
    await expectApiError(demoApi.createDonation({ ...base, best_before_at: null }), "BEST_BEFORE_REQUIRED");
    await expectApiError(demoApi.createDonation({ ...base, best_before_at: futureIso(-60_000) }), "BEST_BEFORE_PASSED");
    await expectApiError(
      demoApi.createDonation({ ...base, pickup_window_end: futureIso(5 * 60 * 60 * 1000) }),
      "PICKUP_AFTER_BEST_BEFORE",
    );

    // Prepared donations do not appear in batch eligibility or consume batch stock.
    expect((await demoApi.listEligibleBatches()).every((batch) => batch.id !== created.batch_id)).toBe(true);
  });

  it("blocks completing a donation after its best-before time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-15T06:00:00.000Z"));
    try {
      await loginOwner();
      const annapoorna = await ngoByName("Annapoorna Meal Trust");
      const nowMs = Date.now();
      const created = await demoApi.createDonation({
        source: "prepared",
        ngo_id: annapoorna.id,
        food_name: "Idli & Sambar",
        food_type: "cooked",
        quantity: 12,
        unit: "meals",
        best_before_at: new Date(nowMs + 2 * 60 * 60 * 1000).toISOString(),
        pickup_window_start: new Date(nowMs + 15 * 60 * 1000).toISOString(),
        pickup_window_end: new Date(nowMs + 60 * 60 * 1000).toISOString(),
        pickup_address: "Rao General Store, Udupi",
        contact_phone: "9876543210",
        safety_confirmed: true,
      });

      vi.setSystemTime(new Date(nowMs + 3 * 60 * 60 * 1000));
      await expectApiError(demoApi.updateDonation(created.id, { action: "complete" }), "DONATION_PAST_SAFE_TIME");
      await expectApiError(
        demoApi.updateDonation(created.id, {
          action: "schedule",
          pickup_at: new Date(nowMs + 30 * 60 * 1000).toISOString(),
        }),
        "PICKUP_TIME_IN_PAST",
      );

      await loginNgo();
      await expectApiError(demoApi.updateNgoDonation(created.id, { action: "complete" }), "DONATION_PAST_SAFE_TIME");
      await expectApiError(
        demoApi.updateNgoDonation(created.id, {
          action: "accept",
          pickup_at: new Date(nowMs + 30 * 60 * 1000).toISOString(),
        }),
        "PICKUP_TIME_IN_PAST",
      );

      await loginOwner();
      const cancelled = await demoApi.updateDonation(created.id, { action: "cancel" });
      expect(cancelled.status).toBe("cancelled");
      expect(cancelled.events.map((event) => event.action)).toEqual(["created", "cancelled"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("restores stock on decline and re-reserves it when reassigned to another NGO", async () => {
    await loginOwner();
    const supplier = await demoApi.createSupplier({
      name: "Workflow Supplier",
      phone: "9876500003",
      return_rule: "AFTER_EXPIRY",
      return_window_days: 20,
      refund_percentage: 50,
    });
    const batch = await demoApi.createBatch({
      product: { name: "Masala Dosa Batter 500g", barcode: "8900000000121" },
      supplier_id: supplier.id,
      quantity: 8,
      cost_price: 45,
      expiry_date: addDays(todayIST(), 4),
    });
    const beforeReport = await demoApi.getReport(currentMonthKey());
    const annapoorna = await ngoByName("Annapoorna Meal Trust");
    const mangaluru = await ngoByName("Mangaluru Food Bank");
    const puttur = await ngoByName("Puttur Helping Hands");

    const created = await demoApi.createDonation({
      source: "batch",
      batch_id: batch.id,
      ngo_id: annapoorna.id,
      food_type: "dairy",
      quantity: 3,
      pickup_window_start: futureIso(15 * 60 * 1000),
      pickup_window_end: futureIso(2 * 60 * 60 * 1000),
      pickup_address: "Shop address, Udupi",
      contact_phone: "9876543210",
      safety_confirmed: true,
    });
    expect(created.estimated_value).toBe(135);
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(5);

    await loginNgo();
    const declined = await demoApi.updateNgoDonation(created.id, {
      action: "decline",
      note: "No refrigerated space today.",
    });
    expect(declined.status).toBe("declined");
    expect(declined.decline_reason).toBe("No refrigerated space today.");
    expect(declined.declined_by_name).toBe("Annapoorna Meal Trust");
    expect(declined.events.map((event) => event.action)).toEqual(["created", "declined"]);
    await expectApiError(demoApi.updateNgoDonation(created.id, { action: "decline" }), "INVALID_DONATION_STATE");
    await expectApiError(
      demoApi.updateNgoDonation(created.id, { action: "accept", pickup_at: futureIso(30 * 60 * 1000) }),
      "INVALID_DONATION_STATE",
    );

    await loginOwner();
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(8);
    await expectApiError(demoApi.updateDonation(created.id, { action: "reassign", ngo_id: annapoorna.id }), "SAME_NGO");
    await expectApiError(demoApi.updateDonation(created.id, { action: "reassign" }), "NGO_REQUIRED");
    await expectApiError(demoApi.updateDonation(created.id, { action: "reassign", ngo_id: puttur.id }), "NGO_FOOD_TYPE_NOT_ACCEPTED");
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(8);

    const reassigned = await demoApi.updateDonation(created.id, {
      action: "reassign",
      ngo_id: mangaluru.id,
      note: "Mangaluru Food Bank has cold storage.",
    });
    expect(reassigned.status).toBe("requested");
    expect(reassigned.ngo.id).toBe(mangaluru.id);
    expect(reassigned.decline_reason).toBeNull();
    expect(reassigned.events.map((event) => event.action)).toEqual(["created", "declined", "reassigned"]);
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(5);

    // The previous NGO can no longer see or act on the reassigned donation.
    await loginNgo();
    expect((await demoApi.listNgoDonations()).some((item) => item.id === created.id)).toBe(false);
    await expectApiError(demoApi.updateNgoDonation(created.id, { action: "decline" }), "DONATION_NOT_FOUND");

    await loginOwner();
    const mangaluruWithAccount = await demoApi.createNgoAccount(mangaluru.id, {
      username: "mangalurufb",
      password: "Password@123",
    });
    expect(mangaluruWithAccount.account?.username).toBe("mangalurufb");
    await loginAs("mangalurufb", "Password@123");

    await expectApiError(demoApi.updateNgoDonation(created.id, { action: "accept" }), "PICKUP_TIME_REQUIRED");
    await expectApiError(
      demoApi.updateNgoDonation(created.id, { action: "accept", pickup_at: futureIso(-60_000) }),
      "PICKUP_TIME_IN_PAST",
    );
    await expectApiError(
      demoApi.updateNgoDonation(created.id, { action: "accept", pickup_at: futureIso(5 * 60 * 1000) }),
      "PICKUP_OUTSIDE_WINDOW",
    );
    await expectApiError(
      demoApi.updateNgoDonation(created.id, { action: "accept", pickup_at: futureIso(3 * 60 * 60 * 1000) }),
      "PICKUP_OUTSIDE_WINDOW",
    );

    const scheduled = await demoApi.updateNgoDonation(created.id, {
      action: "accept",
      pickup_at: futureIso(30 * 60 * 1000),
    });
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.scheduled_by_name).toBe("Farhan Ahmed");
    expect(scheduled.pickup_at).not.toBeNull();
    expect(scheduled.events.at(-1)?.action).toBe("scheduled");
    await expectApiError(
      demoApi.updateNgoDonation(created.id, { action: "accept", pickup_at: futureIso(30 * 60 * 1000) }),
      "INVALID_DONATION_STATE",
    );
    await expectApiError(demoApi.updateNgoDonation(created.id, { action: "decline" }), "INVALID_DONATION_STATE");

    const completed = await demoApi.updateNgoDonation(created.id, { action: "complete" });
    expect(completed.status).toBe("completed");
    expect(completed.completed_by_name).toBe("Farhan Ahmed");
    expect(completed.events.at(-1)?.action).toBe("completed");
    await expectApiError(demoApi.updateNgoDonation(created.id, { action: "complete" }), "INVALID_DONATION_STATE");

    await loginOwner();
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(5);
    const report = await demoApi.getReport(currentMonthKey());
    expect(report.donated_count).toBe(beforeReport.donated_count + 1);
    expect(report.donated_units).toBe(beforeReport.donated_units + 3);
    expect(report.donated_value).toBe(roundMoney(beforeReport.donated_value + 135));
    expect(report.donations.map((item) => item.id)).toContain(created.id);
  });

  it("lets staff schedule, cancel and complete donations and restores stock on cancellation", async () => {
    await loginStaff();
    const annapoorna = await ngoByName("Annapoorna Meal Trust");
    const eligible = await demoApi.listEligibleBatches();
    const batch = eligible.find((item) => item.product.name === "Amul Butter 500g");
    expect(batch).toBeDefined();
    if (!batch) return;
    expect(batch.quantity_remaining).toBe(12);

    const base = {
      source: "batch" as const,
      batch_id: batch.id,
      ngo_id: annapoorna.id,
      quantity: 2,
      pickup_window_start: futureIso(10 * 60 * 1000),
      pickup_window_end: futureIso(2 * 60 * 60 * 1000),
      pickup_address: "Rao General Store, Car Street, Udupi",
      contact_phone: "9876543210",
      safety_confirmed: true,
    };
    const first = await demoApi.createDonation(base);
    expect(first.created_by_name).toBe("Ravi Kumar");
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(10);

    await expectApiError(demoApi.updateDonation(first.id, { action: "schedule" }), "PICKUP_TIME_REQUIRED");
    await expectApiError(
      demoApi.updateDonation(first.id, { action: "schedule", pickup_at: futureIso(-60_000) }),
      "PICKUP_TIME_IN_PAST",
    );
    await expectApiError(
      demoApi.updateDonation(first.id, { action: "schedule", pickup_at: futureIso(5 * 60 * 1000) }),
      "PICKUP_OUTSIDE_WINDOW",
    );
    await expectApiError(
      demoApi.updateDonation(first.id, { action: "schedule", pickup_at: futureIso(3 * 60 * 60 * 1000) }),
      "PICKUP_OUTSIDE_WINDOW",
    );

    const scheduled = await demoApi.updateDonation(first.id, {
      action: "schedule",
      pickup_at: futureIso(30 * 60 * 1000),
    });
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.scheduled_by_name).toBe("Ravi Kumar");
    expect(scheduled.events.map((event) => event.action)).toEqual(["created", "scheduled"]);
    await expectApiError(
      demoApi.updateDonation(first.id, { action: "schedule", pickup_at: futureIso(30 * 60 * 1000) }),
      "INVALID_DONATION_STATE",
    );

    const cancelled = await demoApi.updateDonation(first.id, { action: "cancel", note: "NGO could not come in time." });
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelled_by_name).toBe("Ravi Kumar");
    expect(cancelled.events.map((event) => event.action)).toEqual(["created", "scheduled", "cancelled"]);
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(12);
    await expectApiError(demoApi.updateDonation(first.id, { action: "cancel" }), "INVALID_DONATION_STATE");
    await expectApiError(demoApi.updateDonation(first.id, { action: "complete" }), "INVALID_DONATION_STATE");

    const second = await demoApi.createDonation({ ...base, quantity: 1 });
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(11);
    const completed = await demoApi.updateDonation(second.id, { action: "complete" });
    expect(completed.status).toBe("completed");
    expect(completed.completed_by_name).toBe("Ravi Kumar");
    expect(completed.events.map((event) => event.action)).toEqual(["created", "completed"]);
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(11);
    await expectApiError(demoApi.updateDonation(second.id, { action: "complete" }), "INVALID_DONATION_STATE");

    const third = await demoApi.createDonation({ ...base, quantity: 1 });
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(10);
    const cancelledRequested = await demoApi.updateDonation(third.id, { action: "cancel" });
    expect(cancelledRequested.status).toBe("cancelled");
    expect(cancelledRequested.events.map((event) => event.action)).toEqual(["created", "cancelled"]);
    expect((await demoApi.getBatch(batch.id)).quantity_remaining).toBe(11);

    await expectApiError(demoApi.listDonations("bogus"), "INVALID_STATUS");
    await expectApiError(demoApi.updateDonation(99999, { action: "cancel" }), "DONATION_NOT_FOUND");
    await expectApiError(demoApi.getDonation(99999), "DONATION_NOT_FOUND");
  });
});
