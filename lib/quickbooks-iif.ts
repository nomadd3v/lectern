/**
 * QuickBooks DESKTOP export.
 *
 * Desktop has no live API worth wiring and won't import transactions from CSV —
 * the one import it takes is IIF (File → Utilities → Import → IIF Files). Each
 * paid payment becomes a two-line GENERAL JOURNAL entry, which needs no Items
 * set up in QuickBooks:
 *
 *   debit  where the money is      Undeposited Funds (student-paid: card, cash,
 *                                  check, external giving platform) — or the scholarship fund
 *                                  account when Example paid (funded_by)
 *   credit what it was for         tuition income (registration income only for retired legacy rows)
 *
 * Journal debits to Undeposited Funds show up in Make Deposits, so the client groups
 * them against the real bank deposit (PayArc's batch, net of fees) as usual.
 *
 * Account names must match her chart of accounts EXACTLY — IIF silently creates
 * any account it doesn't recognise. Defaults below; override per deployment with
 * the QB_ACCOUNT_* env vars. Student names that don't exist yet are added by QB.
 */

export type IifPayment = {
  id: string;
  kind: string;
  amountCents: number;
  paidAt: string;
  fundedBy: string;
  chargeId: string | null;
  studentName: string;
  /** Tier, plan and the administrator's fee (048); null on legacy rows. */
  tier?: string | null;
  plan?: string | null;
  instalmentNo?: number | null;
  adminFeeCents?: number | null;
};

/** "Live installment 2" / "Recorded in full" for the memo; empty on legacy rows. */
function plan(p: IifPayment): string {
  if (!p.tier || !p.plan) return "";
  const tier = p.tier === "recorded" ? "Recorded" : "Live";
  const how = p.plan === "instalment" ? `instalment ${p.instalmentNo ?? "?"}` : "in full";
  const fee = p.adminFeeCents ? ` (admin fee ${(p.adminFeeCents / 100).toFixed(2)})` : "";
  return ` ${tier} ${how}${fee} -`;
}

export type IifAccounts = {
  undeposited: string;
  scholarshipFund: string;
  registrationIncome: string;
  tuitionIncome: string;
};

export const IIF_ACCOUNTS: IifAccounts = {
  undeposited: process.env.QB_ACCOUNT_UNDEPOSITED ?? "Undeposited Funds",
  scholarshipFund: process.env.QB_ACCOUNT_SCHOLARSHIP ?? "Seminary Scholarship Fund",
  registrationIncome:
    process.env.QB_ACCOUNT_REGISTRATION ?? "Seminary Registration Income",
  tuitionIncome: process.env.QB_ACCOUNT_TUITION ?? "Seminary Tuition Income",
};

/** IIF is tab-delimited, one record per line — no tabs, newlines or quotes. */
function clean(s: string): string {
  return s.replace(/[\t\r\n"]+/g, " ").trim();
}

/** MM/DD/YYYY in the church's timezone. */
function qbDate(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
  }).formatToParts(new Date(iso));
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("month")}/${get("day")}/${get("year")}`;
}

function source(p: IifPayment): string {
  if (p.fundedBy === "scholarship") return "Seminary scholarship";
  if (p.chargeId?.startsWith("offline:")) return p.chargeId.slice("offline:".length);
  return p.chargeId ? `Card (PayArc ${p.chargeId})` : "Card";
}

export function buildIif(payments: IifPayment[], accounts: IifAccounts = IIF_ACCOUNTS): string {
  const cols = "TRNSTYPE\tDATE\tACCNT\tNAME\tAMOUNT\tDOCNUM\tMEMO";
  const lines = [`!TRNS\t${cols}`, `!SPL\t${cols}`, "!ENDTRNS"];

  for (const p of payments) {
    if (p.amountCents <= 0) continue;
    const date = qbDate(p.paidAt);
    const name = clean(p.studentName);
    const amount = (p.amountCents / 100).toFixed(2);
    const doc = `LMS-${p.id.slice(0, 8)}`;
    const what = p.kind === "registration" ? "Registration" : "Tuition";
    // ASCII only: QB 2019 reads IIF as Windows-1252, so an em dash would garble.
    const memo = clean(`Example Seminary ${what} -${plan(p)} ${source(p)}`).slice(0, 4000);
    const debit =
      p.fundedBy === "scholarship" ? accounts.scholarshipFund : accounts.undeposited;
    const credit =
      p.kind === "registration" ? accounts.registrationIncome : accounts.tuitionIncome;

    lines.push(
      `TRNS\tGENERAL JOURNAL\t${date}\t${debit}\t${name}\t${amount}\t${doc}\t${memo}`,
      `SPL\tGENERAL JOURNAL\t${date}\t${credit}\t${name}\t-${amount}\t${doc}\t${memo}`,
      "ENDTRNS"
    );
  }
  // QuickBooks expects CRLF line endings.
  return lines.join("\r\n") + "\r\n";
}
