import { uid, addMonths, monthKey, dateToISO } from "./utils.js";

// Demo mode: open the app with ?demo to explore it with made-up data. It
// lives in sessionStorage and never syncs, so it can't touch a real budget
// saved in the same browser, and closing the tab throws it away.
export const isDemo = new URLSearchParams(location.search).has("demo");
export const storage = isDemo ? sessionStorage : localStorage;

const MONTHS = 6;

// Small seeded generator (mulberry32), so the demo looks the same every time.
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Builds a believable six-month household on top of the app's default
// categories and accounts. `base` is a fresh defaultData().
export function demoData(base) {
  const rand = seeded(20);
  const today = dateToISO(new Date());
  const thisMonth = monthKey(new Date());
  const firstMonth = addMonths(thisMonth, -(MONTHS - 1));
  const cat = (name) => base.categories.find((c) => c.name === name).id;
  const cents = (n) => Math.round(n * 100) / 100;
  const people = ["Alex", "Sam", "Combined"];

  const income = 2450; // per paycheck, two a month
  const bills = [
    ["Rent", 1450, 1], ["Utility", 118, 8], ["Insurance", 96, 12], ["Internet", 60, 15], ["Subscriptions", 27.98, 20], ["Gym", 35, 5],
  ];
  const spending = [ // category, monthly budget, purchases a month, descriptions
    ["Groceries", 520, 8, ["Weekly shop", "Farmers market", "Top-up shop"]],
    ["Restaurant", 220, 6, ["Tacos", "Coffee", "Friday dinner", "Ramen"]],
    ["Fuel", 120, 3, ["Gas"]],
    ["Pharmacy", 40, 1, ["Prescription"]],
    ["Entertainment", 80, 2, ["Movie night", "Concert tickets"]],
    ["Shopping", 130, 2, ["Running shoes", "Desk lamp", "Books"]],
    ["Personal Care", 45, 1, ["Haircut"]],
    ["Pets", 65, 1, ["Dog food"]],
  ];
  const savings = [["Emergency Fund", 400], ["Roth IRA", 300], ["Travel Fund", 150]];
  const debts = [["Credit Card", 200]];

  const transactions = [];
  const add = (date, name, amount, person, description = "") => {
    if (date > today) return;
    transactions.push({ id: uid(), date, amount: cents(amount), category: cat(name), account: "Checking", person, paid: true, description });
  };
  const day = (mKey, d) => `${mKey}-${String(d).padStart(2, "0")}`;

  const recurring = bills.map(([name, amount, d]) => ({
    id: uid(), name, amount, category: cat(name), frequency: "monthly", day: d,
    account: "Checking", person: "Combined", subscription: name === "Subscriptions", description: "",
  }));
  const generatedRecurring = [];

  for (let i = 0; i < MONTHS; i++) {
    const mKey = addMonths(firstMonth, i);
    add(day(mKey, 1), "Paycheck", income, "Alex");
    add(day(mKey, 15), "Paycheck", income, "Alex");
    if (i % 2) add(day(mKey, 22), "Side Hustle", 260 + rand() * 140, "Sam", "Logo design");
    savings.forEach(([name, amount]) => add(day(mKey, 2), name, amount, "Combined"));
    debts.forEach(([name, amount]) => add(day(mKey, 3), name, amount, "Alex"));
    spending.forEach(([name, budget, count, notes]) => {
      for (let n = 0; n < count; n++) {
        const d = 1 + Math.floor(((n + rand()) / count) * 27);
        add(day(mKey, d), name, (budget / count) * (0.72 + rand() * 0.5), rand() < 0.55 ? "Alex" : "Sam", notes[Math.floor(rand() * notes.length)]);
      }
    });
    recurring.forEach((r) => {
      const date = day(mKey, r.day);
      transactions.push({ id: uid(), date, amount: r.amount, category: r.category, account: r.account, person: r.person, description: r.name, paid: date <= today, recurringId: r.id });
      generatedRecurring.push(`${r.id}:${mKey}`);
    });
  }

  const budgets = { [firstMonth]: { [cat("Paycheck")]: income * 2 } };
  [...bills, ...spending, ...savings, ...debts].forEach(([name, amount]) => { budgets[firstMonth][cat(name)] = amount; });

  const opening = { Checking: 3200, "Cash Wallet": 80, "Emergency Fund": 6200, "Roth IRA": 11400, "Brokerage": 4800, "Travel Fund": 650, "Credit Card": 2900, "Student Loan": 8400 };
  return {
    ...base,
    settings: { ...base.settings, payrollCadence: "semimonthly" },
    people,
    accounts: base.accounts.map((a) => ({ ...a, opening: opening[a.name] ?? 0 })),
    manualAssets: [{ id: uid(), name: "Car", value: 9500, addedDate: day(firstMonth, 1) }],
    recurring, transactions, budgets, generatedRecurring,
    savingsGoals: [
      { id: uid(), name: "Emergency Fund", target: 12000, saved: 8600, note: "Three months of expenses" },
      { id: uid(), name: "Lisbon trip", target: 2400, saved: 1550, note: "" },
    ],
  };
}
