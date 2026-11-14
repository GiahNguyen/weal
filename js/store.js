import { uid, monthKey, addMonths, dateToISO } from "./utils.js";

const PAYCHECKS_PER_MONTH = { weekly: 4, biweekly: 2, semimonthly: 2, monthly: 1 };
// The payday after `d` for a pay cadence. "Twice a month" means the 15th
// and the last day of the month.
function nextPayday(d, cadence) {
  const n = new Date(d);
  if (cadence === "weekly") n.setDate(n.getDate() + 7);
  else if (cadence === "monthly") n.setMonth(n.getMonth() + 1);
  else if (cadence === "semimonthly") {
    const lastDay = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate();
    if (n.getDate() < 15) n.setDate(15);
    else if (n.getDate() < lastDay) n.setDate(lastDay);
    else { n.setDate(1); n.setMonth(n.getMonth() + 1); n.setDate(15); }
  } else n.setDate(n.getDate() + 14);
  return n;
}

const STORAGE_KEY = "budget-tracker-v1";
// Fixed (not uid()-generated) so it's identical across devices/sessions no
// matter when each one first ran the migration below — a random id here
// would let two devices mint two different "Balance Adjustment" categories,
// orphaning one device's adjustment transactions from the other's category,
// which flips their sign (added -> subtracted) in accountBalance().
const ADJUSTMENT_CATEGORY_ID = "system-adjustment";

function defaultData() {
  const expenseCats = [
    ["Groceries", "need"], ["Restaurant", "want"], ["Pharmacy", "need"],
    ["Fuel", "want"], ["Car Maintenance", "need"], ["Clothing", "want"],
    ["Home", "need"], ["Entertainment", "want"], ["Pets", "need"],
    ["Travel", "need"], ["Health & Medical", "need"], ["Personal Care", "want"],
    ["Shopping", "want"], ["Transportation", "need"], ["Education", "need"],
    ["Donation", "want"],
  ];
  const billCats = [
    ["Utility", "need"], ["Rent", "need"], ["Insurance", "need"],
    ["Music", "want"], ["Streaming", "want"], ["Cloud Storage", "want"],
    ["Gym", "want"],
  ];
  const debtCats = ["Credit Card 1", "Credit Card 2", "Credit Card 3", "Loan 1", "Loan 2", "Loan 3", "Loan 4"];
  const savingCats = ["HYSA", "Brokerage", "Roth IRA", "Travel Fund"];
  const incomeCats = [
    "Paycheck 1", "Paycheck 2", "Paycheck 3", "Paycheck 4", "Commission",
    "Business", "Side hustle", "Interest", "Scholarship", "Other Income 2",
  ];

  const categories = [
    ...expenseCats.map(([name, tag]) => ({ id: uid(), name, group: "expense", tag })),
    ...billCats.map(([name, tag]) => ({ id: uid(), name, group: "bill", tag })),
    ...debtCats.map((name) => ({ id: uid(), name, group: "debt", tag: null })),
    ...savingCats.map((name) => ({ id: uid(), name, group: "saving", tag: null })),
    ...incomeCats.map((name) => ({ id: uid(), name, group: "income", tag: null })),
    { id: ADJUSTMENT_CATEGORY_ID, name: "Balance Adjustment", group: "adjustment", tag: null },
  ];
  const byName = (name) => categories.find((c) => c.name === name);

  const accounts = [
    { id: uid(), name: "General", type: "bank", opening: 0 },
    { id: uid(), name: "Gift Card", type: "bank", opening: 0 },
    { id: uid(), name: "Cash Envelopes", type: "cash", opening: 0 },
    { id: uid(), name: "Cash Wallet", type: "cash", opening: 0 },
    ...debtCats.map((name) => ({ id: uid(), name, type: "debt", opening: 0, categoryId: byName(name).id })),
    ...savingCats.map((name) => ({
      id: uid(), name, type: "saving", opening: 0, categoryId: byName(name).id,
      // Only market-invested accounts should feed the retirement calculator's
      // growth-rate assumption — a HYSA or a cash travel fund don't earn
      // anything like S&P returns, so they default to excluded.
      investment: name === "Brokerage" || name === "Roth IRA",
    })),
  ];

  const people = ["Me", "Combined"];

  const recurring = [
    { id: uid(), name: "Streaming", amount: 15.0, category: byName("Streaming").id, frequency: "monthly", day: 8, account: "General", person: "Me", subscription: true, description: "" },
    { id: uid(), name: "Travel", amount: 100.0, category: byName("Travel").id, frequency: "monthly", day: 20, account: "General", person: "Me", subscription: false, description: "" },
    { id: uid(), name: "Music", amount: 10.0, category: byName("Music").id, frequency: "monthly", day: 12, account: "General", person: "Me", subscription: true, description: "" },
    { id: uid(), name: "Cloud Storage", amount: 3.0, category: byName("Cloud Storage").id, frequency: "monthly", day: 12, account: "General", person: "Me", subscription: true, description: "" },
    { id: uid(), name: "Gym", amount: 30.0, category: byName("Gym").id, frequency: "yearly", day: 15, month: 1, account: "General", person: "Me", subscription: false, description: "" },
    { id: uid(), name: "Rent", amount: 1200.0, category: byName("Rent").id, frequency: "monthly", day: 1, account: "General", person: "Me", subscription: false, description: "" },
    { id: uid(), name: "Insurance", amount: 25.0, category: byName("Insurance").id, frequency: "monthly", day: 5, account: "General", person: "Me", subscription: false, description: "" },
  ];

  return {
    version: 1,
    settings: { symbol: "$", needPct: 50, wantPct: 30, savePct: 20, debtPct: 0, payrollAutofill: true, payrollCadence: "biweekly", payrollSkip: [] },
    categories,
    accounts,
    people,
    personAvatars: {},
    manualAssets: [],
    recurring,
    transactions: [],
    budgets: {},
    savingsGoals: [],
    generatedRecurring: [],
    bugNotes: [],
  };
}

// Merges saved/synced data over fresh defaults, then backfills anything a
// version of this app predates (e.g. the "Balance Adjustment" category) —
// the top-level spread doesn't reach into the categories array, so older
// saved data would otherwise never pick up new system categories.
function mergeAndMigrate(raw) {
  const defaults = defaultData();
  const merged = { ...defaults, ...raw };
  // The top-level spread replaces settings wholesale, so saved data from
  // before a setting existed would otherwise come back without it.
  merged.settings = { ...defaults.settings, ...raw.settings };
  const adjustmentCats = merged.categories.filter((c) => c.group === "adjustment");

  if (!adjustmentCats.length) {
    merged.categories = [...merged.categories, { id: ADJUSTMENT_CATEGORY_ID, name: "Balance Adjustment", group: "adjustment", tag: null }];
  } else if (adjustmentCats.length > 1 || adjustmentCats[0].id !== ADJUSTMENT_CATEGORY_ID) {
    // Repair: earlier data (or a device that migrated independently) may have
    // one or more adjustment categories under a non-canonical id. Retarget
    // every transaction pointing at any of them to the canonical id, then
    // drop the stragglers, so accountBalance() never silently orphans an
    // adjustment transaction and flips its sign.
    const strayIds = new Set(adjustmentCats.map((c) => c.id).filter((id) => id !== ADJUSTMENT_CATEGORY_ID));
    if (strayIds.size) {
      merged.transactions = merged.transactions.map((t) =>
        strayIds.has(t.category) ? { ...t, category: ADJUSTMENT_CATEGORY_ID } : t
      );
    }
    merged.categories = [
      { id: ADJUSTMENT_CATEGORY_ID, name: "Balance Adjustment", group: "adjustment", tag: null },
      ...merged.categories.filter((c) => c.group !== "adjustment"),
    ];
  }

  // Repair: a recurring rule deleted before deleteRecurring() cleaned up
  // after itself (or deleted on another device pre-migration) can leave
  // behind unpaid transactions it already generated, which then keep
  // showing on the calendar/recurring views as still due even though the
  // rule is gone. Prune those, and the matching generatedRecurring tags, on
  // every load so stale data self-heals instead of needing manual cleanup.
  const recurringIds = new Set(merged.recurring.map((r) => r.id));
  merged.transactions = merged.transactions.filter((t) => !(t.recurringId && !t.paid && !recurringIds.has(t.recurringId)));
  merged.generatedRecurring = merged.generatedRecurring.filter((tag) => recurringIds.has(tag.split(":")[0]));

  // Repair: a recurring bill's payments keep the category they were created
  // with. If that category was later deleted (e.g. "Insurance" replaced by
  // "Renter Insurance" and the bill re-pointed), those payments counted
  // toward no Budget row at all. Move them to the bill's current category.
  const categoryIds = new Set(merged.categories.map((c) => c.id));
  const ruleCategory = new Map(merged.recurring.map((r) => [r.id, r.category]));
  merged.transactions = merged.transactions.map((t) =>
    t.recurringId && !categoryIds.has(t.category) && categoryIds.has(ruleCategory.get(t.recurringId))
      ? { ...t, category: ruleCategory.get(t.recurringId) }
      : t
  );

  // Backfill: `investment` predates accounts saved before it existed, so an
  // old saving account has it as `undefined` rather than an explicit
  // true/false. Guess from the name once (brokerage/IRA/401k read as
  // market-invested, a HYSA or a plain cash fund don't) so the retirement
  // calculator isn't silently starved back to $0 for everyone's existing
  // data — the Accounts page checkbox is the source of truth from here on.
  const investmentNamePattern = /brokerage|\bira\b|401k|403b|\bstocks?\b|invest/i;
  merged.accounts = merged.accounts.map((a) =>
    a.type === "saving" && a.investment === undefined
      ? { ...a, investment: investmentNamePattern.test(a.name) }
      : a
  );

  return merged;
}

class Store {
  constructor() {
    this.data = this.load();
    this.listeners = [];
    this.saveListeners = [];
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultData();
      return mergeAndMigrate(JSON.parse(raw));
    } catch {
      return defaultData();
    }
  }

  save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    this.notify();
    this.saveListeners.forEach((fn) => fn());
  }

  // Bypasses the save-listener/"Saved" toast — this overwrites local data with
  // data that arrived from elsewhere (a sync pull, conflict resolution), so it
  // isn't a change the user just made and shouldn't be confirmed as one.
  replaceAll(newData) {
    this.data = mergeAndMigrate(newData);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    this.notify();
  }

  subscribe(fn) {
    this.listeners.push(fn);
    return () => (this.listeners = this.listeners.filter((f) => f !== fn));
  }

  // Fires only on save() — i.e. only for changes made on this device, never
  // for data arriving via replaceAll(). Used to show a brief "Saved" toast.
  onSave(fn) {
    this.saveListeners.push(fn);
    return () => (this.saveListeners = this.saveListeners.filter((f) => f !== fn));
  }

  notify() {
    this.listeners.forEach((fn) => fn());
  }

  // ---- categories / accounts / people ----
  addCategory(cat) {
    this.data.categories.push({ id: uid(), tag: null, ...cat });
    this.save();
  }
  updateCategory(id, patch) {
    const c = this.data.categories.find((c) => c.id === id);
    if (c) Object.assign(c, patch);
    this.save();
  }
  deleteCategory(id) {
    this.data.categories = this.data.categories.filter((c) => c.id !== id);
    this.save();
  }
  addAccount(acc) {
    this.data.accounts.push({ id: uid(), opening: 0, ...acc });
    this.save();
  }
  updateAccount(id, patch) {
    const a = this.data.accounts.find((a) => a.id === id);
    if (a) Object.assign(a, patch);
    this.save();
  }
  deleteAccount(id) {
    this.data.accounts = this.data.accounts.filter((a) => a.id !== id);
    this.save();
  }
  // Manually-valued assets (a house, a car, jewelry — anything with no
  // transaction history of its own). `addedDate` gates them out of net worth
  // for months before they existed, so adding a house today doesn't
  // retroactively inflate last year's net worth; there's no value-history
  // tracking beyond that, so editing the value changes it for every month
  // since addedDate, not just going forward.
  addManualAsset({ name, value }) {
    this.data.manualAssets.push({ id: uid(), name, value: Number(value) || 0, addedDate: dateToISO(new Date()) });
    this.save();
  }
  updateManualAsset(id, patch) {
    const a = this.data.manualAssets.find((a) => a.id === id);
    if (a) Object.assign(a, patch);
    this.save();
  }
  deleteManualAsset(id) {
    this.data.manualAssets = this.data.manualAssets.filter((a) => a.id !== id);
    this.save();
  }
  addPerson(name) {
    if (!this.data.people.includes(name)) this.data.people.push(name);
    this.save();
  }
  // Existing transactions keep their person as plain text (not an id
  // reference), so removing someone from the list doesn't touch past
  // transactions — they just stop appearing as a selectable option going
  // forward. coupleSplit() re-derives a card for any name still present in
  // transaction data even after it's removed here.
  deletePerson(name) {
    this.data.people = this.data.people.filter((p) => p !== name);
    delete this.data.personAvatars[name];
    this.save();
  }
  // Stored as a small cropped/resized data URL (see the crop modal in
  // couples.js) — keyed by name rather than folded into the people array so
  // every other spot that treats `people` as plain strings didn't need to
  // change.
  setPersonAvatar(name, dataUrl) {
    this.data.personAvatars[name] = dataUrl;
    this.save();
  }
  removePersonAvatar(name) {
    delete this.data.personAvatars[name];
    this.save();
  }
  countTransactionsByPerson(name) {
    return this.data.transactions.filter((t) => t.person === name).length;
  }
  // Bulk-delete — separate from deletePerson() since removing someone from
  // the selectable list and erasing their transaction history are different
  // levels of destructive and shouldn't be bundled into one implicit action.
  deleteTransactionsByPerson(name) {
    this.data.transactions = this.data.transactions.filter((t) => t.person !== name);
    this.save();
  }

  // ---- transactions ----
  addTransaction(tx) {
    const full = { id: uid(), paid: true, ...tx };
    this.data.transactions.push(full);
    this.save();
    return full;
  }

  // ---- payroll election autofill ----
  // Savings/investment money is deposited straight from the paycheck before
  // the rest reaches the bank, so logging a paycheck can also log those
  // contributions. Each paycheck's share is the month's projected amount for
  // the category divided by how many paychecks land in a month.
  paychecksPerMonth() {
    return PAYCHECKS_PER_MONTH[this.data.settings.payrollCadence] || 2;
  }
  isPaycheckCategory(cat) {
    return cat?.group === "income" && /pay(check|roll)|salary|wage/i.test(cat.name);
  }
  // payrollSkip lists the savings categories you don't fund from your
  // paycheck (e.g. a travel fund you top up by hand). Stored as an opt-out so
  // a newly added savings category is included by default.
  isPayrollCategory(catId) {
    return !(this.data.settings.payrollSkip || []).includes(catId);
  }
  setPayrollCategory(catId, included) {
    const skip = new Set(this.data.settings.payrollSkip || []);
    if (included) skip.delete(catId); else skip.add(catId);
    this.data.settings.payrollSkip = [...skip];
    this.save();
  }
  payrollDeductions(dateISO) {
    const mKey = monthKey(dateISO);
    const per = this.paychecksPerMonth();
    return this.data.categories
      .filter((c) => c.group === "saving" && this.isPayrollCategory(c.id))
      .map((cat) => ({ cat, amount: Math.round(((Number(this.getBudget(mKey, cat.id)) || 0) / per) * 100) / 100 }))
      .filter((d) => d.amount > 0);
  }
  // One save for the paycheck plus its deductions; the deductions carry
  // payrollFor so deleting the paycheck removes them with it.
  addPaycheck(tx, deductions) {
    const paycheck = { id: uid(), paid: true, ...tx };
    this.data.transactions.push(paycheck);
    deductions.forEach((d) => this.data.transactions.push({
      id: uid(), paid: true, date: tx.date, amount: d.amount, category: d.cat.id,
      account: tx.account, person: tx.person,
      description: `Payroll election — ${tx.description || "paycheck"}`, payrollFor: paycheck.id,
    }));
    this.save();
    return paycheck;
  }
  updateTransaction(id, patch) {
    const t = this.data.transactions.find((t) => t.id === id);
    if (t) Object.assign(t, patch);
    this.save();
  }
  deleteTransaction(id) {
    this.data.transactions = this.data.transactions.filter((t) => t.id !== id && t.payrollFor !== id);
    this.save();
  }
  importTransactions(list) {
    list.forEach((tx) => this.data.transactions.push({ id: uid(), paid: true, ...tx }));
    this.save();
  }

  // ---- recurring ----
  addRecurring(r) {
    this.data.recurring.push({ id: uid(), ...r });
    this.save();
  }
  updateRecurring(id, patch) {
    const r = this.data.recurring.find((r) => r.id === id);
    if (r) {
      Object.assign(r, patch);
      // Carry the change to this month's and later bills already generated
      // from this rule — otherwise re-pointing a bill at a new category (or
      // changing its amount/day) leaves this month's entry behind on the old
      // one. Paid entries keep the amount and date they were actually paid.
      const fromDate = `${monthKey(new Date())}-01`;
      this.data.transactions.forEach((t) => {
        if (t.recurringId !== id || t.date < fromDate) return;
        t.category = r.category;
        if (t.paid) return;
        t.amount = r.amount;
        if (r.frequency === "monthly") {
          const [y, m] = t.date.split("-").map(Number);
          const day = Math.min(Number(r.day) || 1, new Date(y, m, 0).getDate());
          t.date = `${t.date.slice(0, 8)}${String(day).padStart(2, "0")}`;
        }
      });
    }
    this.save();
  }

  // ---- bills are always recurring ----
  // A Bill category's schedule is its monthly recurring rule.
  billRule(categoryId) {
    return this.data.recurring.find((r) => r.category === categoryId && r.frequency === "monthly");
  }
  defaultCashAccount() {
    return this.data.accounts.find((a) => a.type === "bank" || a.type === "cash")?.name || "";
  }
  // Setting a due day on a Bill (Budget tab) creates its monthly recurring
  // bill, or moves an existing one to the new day.
  setBillDueDay(categoryId, day, mKey) {
    const rule = this.billRule(categoryId);
    if (rule) {
      this.updateRecurring(rule.id, { day });
    } else {
      const cat = this.category(categoryId);
      this.data.recurring.push({
        id: uid(), name: cat?.name || "Bill", amount: Number(this.plannedAmount(mKey, categoryId)) || 0,
        category: categoryId, frequency: "monthly", day, account: this.defaultCashAccount(),
        person: this.data.people[0], subscription: false, description: "",
      });
    }
    this.generateRecurringForMonth(mKey);
    this.generateRecurringForMonth(monthKey(new Date()));
    this.save();
  }
  // Logging a bill that isn't recurring yet: the payment becomes this month's
  // occurrence of a new monthly bill on the same day, for the same amount.
  addRecurringBillFrom(tx) {
    const cat = this.category(tx.category);
    const rule = {
      id: uid(), name: cat?.name || tx.description || "Bill", amount: tx.amount, category: tx.category,
      frequency: "monthly", day: Number(tx.date.slice(8, 10)), account: tx.account, person: tx.person,
      subscription: false, description: tx.description || "",
    };
    this.data.recurring.push(rule);
    const created = { id: uid(), paid: true, ...tx, recurringId: rule.id };
    this.data.transactions.push(created);
    this.data.generatedRecurring.push(`${rule.id}:${monthKey(tx.date)}`);
    this.save();
    this.generateRecurringForMonth(monthKey(new Date()));
    return created;
  }
  // This month's (of `dateISO`) generated entry for a recurring rule, if any.
  occurrenceFor(ruleId, dateISO) {
    const mKey = monthKey(dateISO);
    return this.data.transactions.find((t) => t.recurringId === ruleId && monthKey(t.date) === mKey);
  }
  deleteRecurring(id) {
    this.data.recurring = this.data.recurring.filter((r) => r.id !== id);
    // Drop unpaid transactions already generated from this rule (e.g. this
    // month's calendar entry) so it stops showing as still due; paid ones
    // are a real record of money spent and are left alone.
    this.data.transactions = this.data.transactions.filter((t) => !(t.recurringId === id && !t.paid));
    this.data.generatedRecurring = this.data.generatedRecurring.filter((tag) => !tag.startsWith(`${id}:`));
    this.save();
  }

  nextOccurrence(recur, from = new Date()) {
    const f = new Date(from.getFullYear(), from.getMonth(), from.getDate());
    if (recur.frequency === "monthly") {
      let d = new Date(f.getFullYear(), f.getMonth(), recur.day);
      if (d < f) d = new Date(f.getFullYear(), f.getMonth() + 1, recur.day);
      return d;
    }
    if (recur.frequency === "yearly") {
      let d = new Date(f.getFullYear(), recur.month, recur.day);
      if (d < f) d = new Date(f.getFullYear() + 1, recur.month, recur.day);
      return d;
    }
    return null;
  }

  upcomingBills(days = 30) {
    const now = new Date();
    const horizon = new Date();
    horizon.setDate(now.getDate() + days);
    return this.data.recurring
      .map((r) => ({ r, date: this.nextOccurrence(r, now) }))
      .filter((x) => x.date && x.date <= horizon)
      .sort((a, b) => a.date - b.date);
  }

  // Bills check themselves off as paid from midnight on their due date.
  // Only this month's bills are touched (older unticked months are left as
  // they are), and each entry only once — autoChecked — so unticking a bill
  // that didn't actually go out sticks.
  autoCheckDueBills() {
    const today = dateToISO(new Date());
    const monthStart = `${today.slice(0, 7)}-01`;
    this.generateRecurringForMonth(today.slice(0, 7));
    let changed = false;
    this.data.transactions.forEach((t) => {
      if (!t.recurringId || t.paid || t.autoChecked || t.date > today || t.date < monthStart) return;
      t.paid = true;
      t.autoChecked = true;
      changed = true;
    });
    if (changed) this.save();
    return changed;
  }

  generateRecurringForMonth(mKey) {
    const [y, m] = mKey.split("-").map(Number);
    const already = new Set(this.data.generatedRecurring);
    let changed = false;
    this.data.recurring.forEach((r) => {
      const tag = `${r.id}:${mKey}`;
      if (already.has(tag)) return;
      let date = null;
      if (r.frequency === "monthly") date = new Date(y, m - 1, r.day);
      else if (r.frequency === "yearly" && r.month === m - 1) date = new Date(y, m - 1, r.day);
      if (!date) return;
      this.data.transactions.push({
        id: uid(), date: dateToISO(date), type: r.category ? this.data.categories.find((c) => c.id === r.category)?.group : "bill",
        amount: r.amount, category: r.category, account: r.account, person: r.person,
        description: r.description || r.name, paid: false, recurringId: r.id,
      });
      already.add(tag);
      changed = true;
    });
    if (changed) {
      this.data.generatedRecurring = [...already];
      this.save();
    }
  }

  // ---- budgets ----
  setBudget(mKey, categoryId, amount) {
    this.data.budgets[mKey] = this.data.budgets[mKey] || {};
    this.data.budgets[mKey][categoryId] = amount;
    this.save();
  }
  // Falls back to the closest earlier month that has an explicit value for
  // this category, so a projected amount carries forward until you actually
  // change it, rather than resetting to 0 every new month. Only read-side —
  // nothing gets written until setBudget() is called, so a month you never
  // touch stays empty in storage and a later edit only affects that one
  // month onward, not the history before it.
  getBudget(mKey, categoryId) {
    const explicit = this.data.budgets[mKey]?.[categoryId];
    if (explicit !== undefined) return explicit;
    const priorKeys = Object.keys(this.data.budgets)
      .filter((k) => k < mKey && this.data.budgets[k][categoryId] !== undefined)
      .sort();
    if (priorKeys.length) return this.data.budgets[priorKeys[priorKeys.length - 1]][categoryId];
    return 0;
  }

  // What the Budget tab treats as "projected": your own amount if you've set
  // one (this month or carried forward), otherwise the total of the
  // recurring bills in this category that fall in the month. That way a
  // recurring bill reads "$X left" until it's checked off, then "$0 left",
  // without having to type its amount in twice.
  plannedAmount(mKey, categoryId) {
    const hasOwn = Object.keys(this.data.budgets).some((k) => k <= mKey && this.data.budgets[k][categoryId] !== undefined);
    if (hasOwn) return Number(this.getBudget(mKey, categoryId)) || 0;
    const month = Number(mKey.split("-")[1]) - 1;
    return this.data.recurring
      .filter((r) => r.category === categoryId && (r.frequency === "monthly" || (r.frequency === "yearly" && r.month === month)))
      .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  }

  // How much is left in this month's spending budgets: Expenses + Bills,
  // projected minus actual — the same totals shown on those two section
  // headers in the Budget tab, so the Buffer always matches them. Savings,
  // investments and debt payments aren't "spending", so they're left out.
  leftToSpend(mKey) {
    const cents = (v) => Math.round(v * 100) / 100;
    const groups = ["expense", "bill"];
    const budgeted = this.data.categories
      .filter((c) => groups.includes(c.group))
      .reduce((sum, c) => sum + (Number(this.plannedAmount(mKey, c.id)) || 0), 0);
    let spent = 0;
    groups.forEach((g) => this.categoryActuals(mKey, g).forEach((amount) => { spent += amount; }));
    // Separate question: does the whole plan (spending + savings + debt) fit
    // projected income? planOver is how far it doesn't — 0 when it fits or
    // no projected income is set — so the Buffer only speaks up when needed.
    const plannedFor = (gs) => this.data.categories
      .filter((c) => gs.includes(c.group))
      .reduce((sum, c) => sum + (Number(this.plannedAmount(mKey, c.id)) || 0), 0);
    const income = plannedFor(["income"]);
    const wholePlan = plannedFor(["expense", "bill", "debt", "saving"]);
    const planOver = income > 0 && wholePlan > income ? wholePlan - income : 0;
    return { budgeted: cents(budgeted), spent: cents(spent), left: cents(budgeted - spent), income: cents(income), planOver: cents(planOver) };
  }

  // ---- savings goals ----
  addSavingsGoal(g) {
    this.data.savingsGoals.push({ id: uid(), saved: 0, ...g });
    this.save();
  }
  updateSavingsGoal(id, patch) {
    const g = this.data.savingsGoals.find((g) => g.id === id);
    if (g) Object.assign(g, patch);
    this.save();
  }
  deleteSavingsGoal(id) {
    this.data.savingsGoals = this.data.savingsGoals.filter((g) => g.id !== id);
    this.save();
  }

  // ---- bug/issue notes (beta feedback log) ----
  addBugNote({ text, type }) {
    this.data.bugNotes.push({ id: uid(), text, type: type || "bug", resolved: false, createdAt: Date.now() });
    this.save();
  }
  updateBugNote(id, patch) {
    const n = this.data.bugNotes.find((n) => n.id === id);
    if (n) Object.assign(n, patch);
    this.save();
  }
  deleteBugNote(id) {
    this.data.bugNotes = this.data.bugNotes.filter((n) => n.id !== id);
    this.save();
  }

  // ---- derived selectors ----
  transactionsForMonth(mKey) {
    return this.data.transactions.filter((t) => monthKey(t.date) === mKey);
  }

  category(id) {
    return this.data.categories.find((c) => c.id === id);
  }

  // Recurring rules generate the whole month's bills up front, and anything
  // can be entered ahead of its date. Nothing counts toward totals or the
  // Budget tab before its date arrives — on the due date it's deducted
  // automatically. Checking a recurring bill off in the Calendar counts it
  // early (it's been paid ahead of time).
  isPending(t) {
    return t.date > dateToISO(new Date()) && !(t.recurringId && t.paid);
  }

  actualTransactionsForMonth(mKey) {
    return this.transactionsForMonth(mKey).filter((t) => !this.isPending(t));
  }

  totalsForMonth(mKey) {
    const totals = { income: 0, expense: 0, bill: 0, debt: 0, saving: 0 };
    this.actualTransactionsForMonth(mKey).forEach((t) => {
      const cat = this.category(t.category);
      const group = cat?.group || t.type;
      if (totals[group] !== undefined) totals[group] += Number(t.amount) || 0;
    });
    const spent = totals.expense + totals.bill + totals.debt + totals.saving;
    return { ...totals, spent, net: totals.income - spent };
  }

  categoryActuals(mKey, group) {
    const sums = new Map();
    this.actualTransactionsForMonth(mKey).forEach((t) => {
      const cat = this.category(t.category);
      if (!cat || cat.group !== group) return;
      sums.set(cat.id, (sums.get(cat.id) || 0) + (Number(t.amount) || 0));
    });
    return sums;
  }

  // Outgoing money per day of the month (expenses, bills, debt, savings) —
  // index 0 is the 1st. Feeds the dashboard's spending-pace chart.
  dailySpendingForMonth(mKey) {
    const [y, m] = mKey.split("-").map(Number);
    const days = new Array(new Date(y, m, 0).getDate()).fill(0);
    this.actualTransactionsForMonth(mKey).forEach((t) => {
      const group = this.category(t.category)?.group || t.type;
      if (!["expense", "bill", "debt", "saving"].includes(group)) return;
      days[Number(t.date.slice(8, 10)) - 1] += Number(t.amount) || 0;
    });
    return days;
  }

  // Day-by-day bank + cash balance for the next `days` days, starting from
  // today's balance. Moves on: upcoming recurring bills/income (unless that
  // occurrence is already marked paid), future-dated transactions already
  // entered, and expected paychecks projected from the last one logged using
  // the payroll cadence (net of its payroll-election deductions, since those
  // never reach the bank).
  cashForecast(days = 30) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = dateToISO(today);
    const end = new Date(today);
    end.setDate(end.getDate() + days);
    const endStr = dateToISO(end);

    const cashAccts = this.data.accounts.filter((a) => a.type === "bank" || a.type === "cash");
    const cashNames = new Set(cashAccts.map((a) => a.name));
    const start = cashAccts.reduce((sum, a) => sum + this.accountBalance(a, todayStr), 0);
    const signOf = (catId) => (["income", "adjustment"].includes(this.category(catId)?.group) ? 1 : -1);
    const events = [];

    this.data.recurring.forEach((r) => {
      if (r.account && !cashNames.has(r.account)) return;
      let from = new Date(today);
      for (;;) {
        const next = this.nextOccurrence(r, from);
        if (!next || next > end) break;
        const iso = dateToISO(next);
        const paid = this.data.transactions.some((t) => t.recurringId === r.id && t.date === iso && t.paid !== false);
        if (!paid) events.push({ date: iso, amount: signOf(r.category) * (Number(r.amount) || 0), name: r.name });
        from = new Date(next);
        from.setDate(from.getDate() + 1);
      }
    });

    this.data.transactions.forEach((t) => {
      if (t.recurringId || t.paid === false || !cashNames.has(t.account)) return;
      if (t.date <= todayStr || t.date > endStr) return;
      events.push({ date: t.date, amount: signOf(t.category) * (Number(t.amount) || 0), name: t.description || this.category(t.category)?.name || "Transaction" });
    });

    const paychecks = this.data.transactions
      .filter((t) => this.isPaycheckCategory(this.category(t.category)) && cashNames.has(t.account) && t.date <= todayStr)
      .sort((a, b) => a.date.localeCompare(b.date));
    const last = paychecks[paychecks.length - 1];
    if (last) {
      const deducted = this.data.transactions.filter((t) => t.payrollFor === last.id).reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
      const net = (Number(last.amount) || 0) - deducted;
      const loggedDates = new Set(this.data.transactions.filter((t) => this.isPaycheckCategory(this.category(t.category))).map((t) => t.date));
      let d = new Date(last.date + "T00:00:00");
      for (;;) {
        d = nextPayday(d, this.data.settings.payrollCadence);
        if (d > end) break;
        const iso = dateToISO(d);
        if (iso > todayStr && !loggedDates.has(iso)) events.push({ date: iso, amount: net, name: "Paycheck (expected)" });
      }
    }

    const points = [];
    let balance = start;
    for (let i = 0; i <= days; i++) {
      const day = new Date(today);
      day.setDate(day.getDate() + i);
      const iso = dateToISO(day);
      const todays = events.filter((e) => (i === 0 ? e.date <= iso : e.date === iso));
      todays.forEach((e) => { balance += e.amount; });
      points.push({ date: iso, balance: Math.round(balance * 100) / 100, events: todays });
    }
    const low = points.reduce((m, pt) => (pt.balance < m.balance ? pt : m), points[0]);
    return { start, points, low, end: points[points.length - 1], hasPaycheck: !!last };
  }

  // Total projected outflow for the month across the four spending groups.
  projectedSpendingForMonth(mKey) {
    return this.data.categories
      .filter((c) => ["expense", "bill", "debt", "saving"].includes(c.group))
      .reduce((sum, c) => sum + (Number(this.getBudget(mKey, c.id)) || 0), 0);
  }

  needsWantsSavings(mKey) {
    const result = { need: 0, want: 0, saving: 0, debt: 0, saveDebt: 0 };
    this.actualTransactionsForMonth(mKey).forEach((t) => {
      const cat = this.category(t.category);
      if (!cat) return;
      if (cat.group === "expense" || cat.group === "bill") {
        if (cat.tag === "need") result.need += Number(t.amount) || 0;
        else if (cat.tag === "want") result.want += Number(t.amount) || 0;
      } else if (cat.group === "debt" || cat.group === "saving") {
        result[cat.group] += Number(t.amount) || 0;
        result.saveDebt += Number(t.amount) || 0;
      }
    });
    return result;
  }

  coupleSplit(mKey) {
    const byPerson = {};
    this.data.people.forEach((p) => (byPerson[p] = { income: 0, spending: 0 }));
    this.actualTransactionsForMonth(mKey).forEach((t) => {
      const cat = this.category(t.category);
      if (!cat) return;
      const p = t.person || "Combined";
      byPerson[p] = byPerson[p] || { income: 0, spending: 0 };
      if (cat.group === "income") byPerson[p].income += Number(t.amount) || 0;
      else if (cat.group !== "adjustment") byPerson[p].spending += Number(t.amount) || 0;
    });
    return byPerson;
  }

  // `asOfDate` (a "YYYY-MM-DD" string) restricts the balance to transactions
  // on or before that date — omit it for the live current balance. This is
  // what lets netWorthAsOf() reconstruct a historical balance instead of
  // needing separate point-in-time snapshots to be saved.
  accountBalance(account, asOfDate = null) {
    let bal = Number(account.opening) || 0;
    // A recurring bill auto-posts as an unpaid transaction the moment its
    // month rolls around (generateRecurringForMonth) — until it's actually
    // paid, that money hasn't left the account, so it shouldn't count here
    // yet. Otherwise every account's balance would silently drop the moment
    // a bill is generated, well before it's really been paid.
    const inRange = (t) => (!asOfDate || t.date <= asOfDate) && t.paid !== false;
    if (account.type === "bank" || account.type === "cash") {
      this.data.transactions.forEach((t) => {
        if (!inRange(t)) return;
        const cat = this.category(t.category);
        if (t.account !== account.name) return;
        if (cat?.group === "adjustment") bal += Number(t.amount) || 0;
        else if (cat?.group === "income") bal += Number(t.amount) || 0;
        else bal -= Number(t.amount) || 0;
      });
    } else if (account.type === "debt") {
      this.data.transactions.forEach((t) => {
        if (!inRange(t)) return;
        if (t.category === account.categoryId) bal -= Number(t.amount) || 0;
      });
    } else if (account.type === "saving") {
      this.data.transactions.forEach((t) => {
        if (!inRange(t)) return;
        if (t.category === account.categoryId) bal += Number(t.amount) || 0;
      });
    }
    return bal;
  }

  // Sum of only the saving accounts flagged `investment: true` (see
  // defaultData()) — the subset actually exposed to market returns, as
  // opposed to a HYSA or a cash-earmarked fund. This is what should seed a
  // retirement/growth projection, not total savings.
  investmentSavingsBalance() {
    return this.data.accounts
      .filter((a) => a.type === "saving" && a.investment)
      .reduce((sum, a) => sum + this.accountBalance(a), 0);
  }

  // Net worth is derived entirely from existing account/transaction data —
  // no separate snapshots to maintain. Bank, cash and savings balances are
  // assets; a debt account's balance already represents what's still owed,
  // so it's the liability directly (not negated twice). Broken out by
  // contributing piece (not just assets/liabilities totals) so the Annual
  // Dashboard can show what's actually driving the number, not just the
  // aggregate line.
  netWorthAsOf(dateStr) {
    let bank = 0, savings = 0, otherAssets = 0, liabilities = 0;
    this.data.accounts.forEach((a) => {
      const bal = this.accountBalance(a, dateStr);
      if (a.type === "debt") liabilities += bal;
      else if (a.type === "saving") savings += bal;
      else bank += bal; // bank + cash
    });
    this.data.manualAssets.forEach((a) => {
      if (!dateStr || a.addedDate <= dateStr) otherAssets += Number(a.value) || 0;
    });
    const assets = bank + savings + otherAssets;
    return { bank, savings, otherAssets, liabilities, assets, net: assets - liabilities };
  }

  netWorthByMonth(year) {
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const mKey = `${year}-${String(m).padStart(2, "0")}`;
      const cutoff = dateToISO(new Date(year, m, 0)); // last calendar day of this month
      months.push({ mKey, ...this.netWorthAsOf(cutoff) });
    }
    return months;
  }

  // Bank/cash accounts only — debt/saving balances are driven by their own
  // tagged categories (paying down a card, contributing to HYSA), which are
  // already deliberate tracked events rather than passive untracked drift.
  reconcileAccount(accountId, actualBalance) {
    const account = this.data.accounts.find((a) => a.id === accountId);
    if (!account || (account.type !== "bank" && account.type !== "cash")) return null;
    const current = this.accountBalance(account);
    const delta = Math.round((Number(actualBalance) - current) * 100) / 100;
    if (Math.abs(delta) < 0.005) return null;
    const adjCat = this.data.categories.find((c) => c.group === "adjustment");
    const tx = {
      id: uid(), date: dateToISO(new Date()), amount: delta, category: adjCat.id,
      account: account.name, person: this.data.people[0], paid: true,
      description: `Reconciled ${account.name} to ${this.data.settings.symbol}${Number(actualBalance).toFixed(2)}`,
    };
    this.data.transactions.push(tx);
    this.save();
    return tx;
  }

  monthlyTrend(n = 6) {
    const cur = monthKey(new Date());
    const months = [];
    for (let i = n - 1; i >= 0; i--) months.push(addMonths(cur, -i));
    return months.map((mKey) => ({ mKey, ...this.totalsForMonth(mKey) }));
  }

  monthsOfYear(year) {
    const months = [];
    for (let m = 1; m <= 12; m++) {
      const mKey = `${year}-${String(m).padStart(2, "0")}`;
      months.push({ mKey, ...this.totalsForMonth(mKey) });
    }
    return months;
  }

  categoryActualsForYear(year, group) {
    const sums = new Map();
    for (let m = 1; m <= 12; m++) {
      const mKey = `${year}-${String(m).padStart(2, "0")}`;
      this.categoryActuals(mKey, group).forEach((amt, id) => sums.set(id, (sums.get(id) || 0) + amt));
    }
    return sums;
  }

  recurringByDay(mKey) {
    const byDay = new Map();
    this.transactionsForMonth(mKey)
      .filter((t) => t.recurringId)
      .forEach((t) => {
        if (!byDay.has(t.date)) byDay.set(t.date, []);
        byDay.get(t.date).push(t);
      });
    return byDay;
  }
}

export const store = new Store();
