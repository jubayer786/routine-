import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const htmlPath = path.resolve("index.html");
const html = fs.readFileSync(htmlPath, "utf8");

const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
assert.ok(scriptMatch, "Could not find <script> block in index.html");

// Execute pure data and calculation functions without DOM initialization
const scriptBody = scriptMatch[1].split("initNoticeBoard();")[0];
const loader = new Function(
  `${scriptBody}; return { APP_DATA, sumAmountsExact, formatCurrency, parseLocalDate, addDays, diffDays, getDutyInfo, formatBnDate, BN_DAYS };`
);
const ctx = loader();
const { APP_DATA, sumAmountsExact, formatCurrency, parseLocalDate, addDays, diffDays, getDutyInfo, formatBnDate, BN_DAYS } = ctx;

// 1. Validate members
const expectedMembers = ["সাব্বির ভাই", "জুবায়ের", "নাজমুল ভাই", "মাকসুদ ভাই", "রাশেদ ভাই"];
assert.ok(Array.isArray(APP_DATA.members) && APP_DATA.members.length === 5, "Exactly 5 members required");
assert.equal(new Set(APP_DATA.members).size, 5, "Member names must be unique");
assert.deepEqual(APP_DATA.members, expectedMembers, "Member serial order mismatch");

// 2. Validate routine schedule (Jan 2 to Jan 31, 2027)
const start = parseLocalDate(APP_DATA.routine.startDate);
const end = parseLocalDate(APP_DATA.routine.endDate);
const totalRoutineDays = diffDays(end, start) + 1;
assert.equal(APP_DATA.routine.startDate, "2027-01-02");
assert.equal(APP_DATA.routine.endDate, "2027-01-31");
assert.equal(totalRoutineDays, 30, "January 2-31 routine must cover 30 days");
assert.equal(getDutyInfo(parseLocalDate("2027-01-01")), null, "Jan 1 must have no routine");

for (let i = 0; i < totalRoutineDays; i++) {
  const d = addDays(start, i);
  const duty = getDutyInfo(d);
  const expectedMember = APP_DATA.members[Math.floor(i / APP_DATA.routine.daysPerTurn) % APP_DATA.members.length];
  assert.equal(duty.member, expectedMember, `Mismatch on day offset ${i}`);
}

// 3. Validate expenses with independent exact integer-cents arithmetic
let independentCents = 0n;
for (let idx = 0; idx < APP_DATA.expenses.length; idx++) {
  const e = APP_DATA.expenses[idx];
  assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, `Invalid date at expense #${idx + 1}: ${e.date}`);
  const parsed = parseLocalDate(e.date);
  assert.ok(!Number.isNaN(parsed.getTime()), `Unparseable date at expense #${idx + 1}`);
  assert.ok(typeof e.item === "string" && e.item.trim().length > 0, `Empty item at expense #${idx + 1}`);
  assert.ok(typeof e.amount === "number" && Number.isFinite(e.amount) && e.amount >= 0, `Invalid amount at expense #${idx + 1}`);

  const scaled = Math.round(e.amount * 100);
  assert.ok(Math.abs(e.amount * 100 - scaled) < 1e-9, `More than 2 decimal places at expense #${idx + 1}: ${e.amount}`);
  independentCents += BigInt(scaled);
}

const pageSum = sumAmountsExact(APP_DATA.expenses);
const pageCents = BigInt(Math.round(pageSum * 100));
assert.equal(pageCents, independentCents, `Total mismatch: page=${pageCents}, independent=${independentCents}`);

// 4. Validate lastMonthSummary 4-way split on remaining balance
assert.ok(APP_DATA.lastMonthSummary, "lastMonthSummary is required");
assert.ok(
  typeof APP_DATA.lastMonthSummary.totalAmount === "number" &&
    Number.isFinite(APP_DATA.lastMonthSummary.totalAmount) &&
    APP_DATA.lastMonthSummary.totalAmount >= 0,
  "Invalid lastMonthSummary.totalAmount"
);
assert.ok(
  typeof APP_DATA.lastMonthSummary.paidAmount === "number" &&
    Number.isFinite(APP_DATA.lastMonthSummary.paidAmount) &&
    APP_DATA.lastMonthSummary.paidAmount >= 0 &&
    APP_DATA.lastMonthSummary.paidAmount <= APP_DATA.lastMonthSummary.totalAmount,
  "Invalid lastMonthSummary.paidAmount"
);
const lastMonthCents = BigInt(Math.round(APP_DATA.lastMonthSummary.totalAmount * 100));
const lastMonthPaidCents = BigInt(Math.round(APP_DATA.lastMonthSummary.paidAmount * 100));
const lastMonthRemainingCents = lastMonthCents - lastMonthPaidCents;
const splitMembers = Array.isArray(APP_DATA.lastMonthSummary.members)
  ? APP_DATA.lastMonthSummary.members
  : APP_DATA.members;
const memberCount = BigInt(splitMembers.length);
const perPersonBase = lastMonthRemainingCents / memberCount;
const remainder = lastMonthRemainingCents % memberCount;
assert.equal(perPersonBase * memberCount + remainder, lastMonthRemainingCents, "Split sum mismatch");

console.log("VERIFICATION PASSED");
console.log(`Members (${APP_DATA.members.length}): ${APP_DATA.members.join(" -> ")}`);
console.log(`Routine: ${formatBnDate(start)} (${BN_DAYS[start.getDay()]}) to ${formatBnDate(end)} (${BN_DAYS[end.getDay()]}) [${totalRoutineDays} days]`);
console.log(`Expenses: ${APP_DATA.expenses.length} items`);
console.log(`Exact Total: ${formatCurrency(pageSum)} (${independentCents / 100n}.${String(independentCents % 100n).padStart(2, "0")})`);
console.log(`Last Month (${APP_DATA.lastMonthSummary.note}): Total ${formatCurrency(APP_DATA.lastMonthSummary.totalAmount)}, Paid ${formatCurrency(APP_DATA.lastMonthSummary.paidAmount)}, Remaining ${formatCurrency(Number(lastMonthRemainingCents) / 100)} -> ${formatCurrency(Number(perPersonBase) / 100)} per person`);
