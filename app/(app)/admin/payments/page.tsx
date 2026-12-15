// Page for `/admin/payments`.
import { AuthForm } from "@/components/auth-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { recordOfflinePayment } from "@/lib/actions/payments";
import { setStudentBilling } from "@/lib/actions/student-billing";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  INSTALMENT_COUNT,
  TIER_LABELS,
  TUITION_CLASSIFICATIONS,
  formatUsd,
  isTier,
} from "@/lib/pricing";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { Users } from "lucide-react";

export const metadata = { title: "Payments" };

/**
 * Who has paid — including the money that never touches PayArc.
 *
 * Cash, check and external giving-platform payments never touch PayArc and cannot write back into
 * this schema. Without a way to record them the portal reports every paying
 * student as unpaid, so this page is the reconciliation surface: the per-course
 * roster (tier, plan, installments paid) on top, the recorder below. Admin-only —
 * it writes `paid` rows with the service role.
 */
export default async function AdminPaymentsPage(): Promise<React.ReactElement> {
  await requireAdmin();
  const supabase = await createClient();

  const [
    { data: students },
    { data: payments },
    { data: billingRows },
    { data: courseRows },
  ] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, full_name, email")
      .eq("role", "student")
      .eq("status", "approved")
      .order("full_name"),
    supabase
      .from("registration_payments")
      .select("*")
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase.from("student_billing").select("*").is("deleted_at", null),
    supabase.from("courses").select("id, title").is("deleted_at", null).order("title"),
  ]);

  const roster = students ?? [];
  const allPayments = payments ?? [];
  const courseList = courseRows ?? [];
  const courseTitle = new Map(courseList.map((c) => [c.id, c.title]));
  const studentName = new Map(roster.map((s) => [s.id, s.full_name ?? s.email]));
  const billingByStudent = new Map(
    (billingRows ?? []).map((b) => [b.student_id, b])
  );
  const CLASSIFICATION_LABELS = Object.fromEntries(
    TUITION_CLASSIFICATIONS.map((c) => [c.id, c.label])
  );

  // Waived students owe nothing, so they're neither paid nor unpaid.
  const isWaived = (id: string): boolean =>
    billingByStudent.get(id)?.classification === "waived";

  // Course fees received (paid rows), newest first, with who paid: the student
  // or the seminary's scholarship fund (an internal transfer, migration 035).
  const coursePayments = allPayments.filter(
    (p) => p.kind === "course" && p.status === "paid"
  );
  // Per student and course: tier, plan, installments paid, money in, administrator's fee.
  type CourseLine = {
    studentId: string;
    courseId: string;
    tier: string | null;
    plan: string | null;
    paidCount: number;
    cents: number;
    adminFee: number;
    lastPaid: string | null;
  };
  const lines = new Map<string, CourseLine>();
  for (const p of coursePayments) {
    const key = `${p.student_id}:${p.course_id}`;
    const l = lines.get(key) ?? {
      studentId: p.student_id,
      courseId: p.course_id ?? "",
      tier: p.tier,
      plan: p.plan,
      paidCount: 0,
      cents: 0,
      adminFee: 0,
      lastPaid: null,
    };
    l.paidCount += 1;
    l.cents += p.amount_cents;
    l.adminFee += p.admin_fee_cents;
    if (!l.tier) l.tier = p.tier;
    if (!l.plan) l.plan = p.plan;
    if (p.paid_at && (!l.lastPaid || p.paid_at > l.lastPaid)) l.lastPaid = p.paid_at;
    lines.set(key, l);
  }
  const courseLines = [...lines.values()].sort((a, b) =>
    (studentName.get(a.studentId) ?? "").localeCompare(studentName.get(b.studentId) ?? "")
  );
  const adminFeeTotal = coursePayments.reduce((n, p) => n + p.admin_fee_cents, 0);
  const planLabel = (l: CourseLine): string =>
    l.plan === "full"
      ? "In full"
      : l.plan === "instalment"
        ? `Installments: ${l.paidCount} of ${INSTALMENT_COUNT} paid`
        : "Paid (before tiers)";

  const isOffline = (p: { payarc_charge_id: string | null }): boolean =>
    Boolean(p.payarc_charge_id?.startsWith("offline:"));

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        kicker="Admin"
        title="Payments"
        lede={
          <>
            Who has paid for each course, by tier (Live or Recorded) and plan
            (in full or four installments). Payments taken by cash, check or
            an external giving platform don&rsquo;t appear here on their own &mdash; record them
            below so the roster is true.
          </>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Course payments by student &mdash; {courseLines.length}</CardTitle>
          <CardDescription>
            One line per student and course. &ldquo;Recorded&rdquo; payments were
            entered by hand; the administrator&rsquo;s fee is the installment
            premium, stamped on each installment (none on pay-in-full).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {courseLines.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No course payments yet"
              body="Paid course fees appear here, whether taken online or recorded by hand below."
              className="py-6"
            />
          ) : (
            <Table caption="Course payments by student" stackOnMobile>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Course</TableHead>
                  <TableHead>Tier</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead numeric>Paid</TableHead>
                  <TableHead numeric>Admin fee</TableHead>
                  <TableHead>Last payment</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {courseLines.map((l) => (
                  <TableRow key={`${l.studentId}:${l.courseId}`}>
                    <TableCell>
                      <div className="font-medium">{studentName.get(l.studentId) ?? "—"}</div>
                      {isWaived(l.studentId) && (
                        <div className="text-xs text-muted-foreground">Waived</div>
                      )}
                    </TableCell>
                    <TableCell label="Course">{courseTitle.get(l.courseId) ?? "—"}</TableCell>
                    <TableCell label="Tier">{isTier(l.tier) ? TIER_LABELS[l.tier] : "—"}</TableCell>
                    <TableCell label="Plan" className="text-sm">{planLabel(l)}</TableCell>
                    <TableCell label="Paid" numeric>{formatUsd(l.cents)}</TableCell>
                    <TableCell label="Admin fee" numeric>{formatUsd(l.adminFee)}</TableCell>
                    <TableCell label="Last payment">
                      {l.lastPaid ? formatDate(l.lastPaid) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Export for QuickBooks</CardTitle>
          <CardDescription>
            Downloads every paid payment in the date range as an IIF file for
            QuickBooks Desktop (File &rarr; Utilities &rarr; Import &rarr; IIF
            Files). Each payment is a journal entry into Undeposited Funds (or
            the scholarship fund) against tuition income; the memo carries the tier, plan
            and the administrator’s fee.
            Export each range once &mdash; importing the same file twice
            doubles the entries. Refunds aren&rsquo;t included.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            method="get"
            action="/admin/payments/quickbooks"
            className="flex flex-wrap items-end gap-4"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qbFrom">From</Label>
              <Input id="qbFrom" name="from" type="date" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qbTo">To</Label>
              <Input id="qbTo" name="to" type="date" />
            </div>
            <button
              type="submit"
              className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground shadow-xs hover:bg-primary/90"
            >
              Download .iif
            </button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            Course fees &mdash; {coursePayments.length} paid
          </CardTitle>
          <CardDescription>
            Recorded is $175 in full or 4 x $50; Live ($280 or 4 x $75) opens to students in March 2027, though a manual payment can still record Live.
            Every fee is non-refundable. Administrator&rsquo;s fees collected:{" "}
            {formatUsd(adminFeeTotal)}. &ldquo;Acknowledged&rdquo; is when the
            student ticked the non-refundable box at checkout (online payments
            only).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {coursePayments.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No course fees paid yet"
              body="Paid course fees appear here, whether taken online or recorded by hand below."
              className="py-6"
            />
          ) : (
            <Table caption="Course fees paid" stackOnMobile>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Course</TableHead>
                  <TableHead>Tier / plan</TableHead>
                  <TableHead numeric>Amount</TableHead>
                  <TableHead>Paid</TableHead>
                  <TableHead>Source / reference</TableHead>
                  <TableHead>Acknowledged</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {coursePayments.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell>{studentName.get(p.student_id) ?? "—"}</TableCell>
                    <TableCell label="Course">
                      {courseTitle.get(p.course_id ?? "") ?? "—"}
                    </TableCell>
                    <TableCell label="Tier / plan" className="text-sm">
                      {isTier(p.tier) ? TIER_LABELS[p.tier] : "—"}
                      {p.plan === "instalment"
                        ? `, installment ${p.instalment_no} of ${INSTALMENT_COUNT}`
                        : p.plan === "full"
                          ? ", in full"
                          : ""}
                    </TableCell>
                    <TableCell label="Amount" numeric>
                      {formatUsd(p.amount_cents)}
                      {p.funded_by === "scholarship" && (
                        <div className="text-xs text-muted-foreground">scholarship</div>
                      )}
                    </TableCell>
                    <TableCell label="Paid">
                      {p.paid_at ? formatDate(p.paid_at) : "—"}
                    </TableCell>
                    <TableCell label="Source" className="text-sm text-muted-foreground">
                      {isOffline(p)
                        ? `Recorded — ${p.payarc_charge_id?.slice("offline:".length)}`
                        : "Card"}
                    </TableCell>
                    <TableCell label="Acknowledged" className="text-sm text-muted-foreground">
                      {p.terms_accepted_at ? formatDate(p.terms_accepted_at) : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tuition classification</CardTitle>
          <CardDescription>
            Waived students owe nothing. Everyone else pays the same fees
            &mdash; there is no discount. Seminary scholarships are recorded as a
            payment below, paid by the scholarship fund. Students only ever see
            their own status.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {roster.length === 0 ? (
            <EmptyState
              icon={Users}
              title="No approved students yet"
              body="Students appear here once an admin approves them."
              className="py-6"
            />
          ) : (
            <>
              <Table caption="Tuition classification by student" stackOnMobile>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Classification</TableHead>
                    <TableHead>Note</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {roster.map((s) => {
                    const b = billingByStudent.get(s.id);
                    return (
                      <TableRow key={s.id}>
                        <TableCell>
                          <div className="font-medium">
                            {s.full_name ?? "\u2014"}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {s.email}
                          </div>
                        </TableCell>
                        <TableCell label="Classification">
                          {CLASSIFICATION_LABELS[b?.classification ?? "standard"] ??
                            "Standard"}
                        </TableCell>
                        <TableCell label="Note" className="text-sm text-muted-foreground">
                          {b?.note ?? "\u2014"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <AuthForm action={setStudentBilling} submitLabel="Save classification">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="billingStudentId">Student</Label>
                  <select
                    id="billingStudentId"
                    name="studentId"
                    required
                    className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                  >
                    {roster.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name ?? s.email} ({s.email})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="classification">Classification</Label>
                  <select
                    id="classification"
                    name="classification"
                    defaultValue="standard"
                    className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                  >
                    {TUITION_CLASSIFICATIONS.filter((c) => !c.retired).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} &mdash; {c.detail}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="billingNote">Note</Label>
                  <Input
                    id="billingNote"
                    name="note"
                    placeholder="Elder, Example Seminary"
                    maxLength={500}
                  />
                </div>
              </AuthForm>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Record a payment</CardTitle>
          <CardDescription>
            For money collected outside the app. Recording it here marks the
            student paid &mdash; it does not move any money, and it can&rsquo;t
            be entered twice for the same course or installment.
          </CardDescription>
        </CardHeader>
        <CardContent>
            <AuthForm action={recordOfflinePayment} submitLabel="Record payment">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="studentId">Student</Label>
                <select
                  id="studentId"
                  name="studentId"
                  required
                  className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                >
                  {roster.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name ?? s.email} ({s.email})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="tier">Tier</Label>
                  <select
                    id="tier"
                    name="tier"
                    defaultValue="live"
                    className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                  >
                    <option value="live">Live</option>
                    <option value="recorded">Recorded</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="amountDollars">Amount ($)</Label>
                  <Input
                    id="amountDollars"
                    name="amountDollars"
                    type="number"
                    min={0}
                    step={0.01}
                    placeholder="280, 175, 75 or 50"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="paidOn">Date paid</Label>
                  <Input id="paidOn" name="paidOn" type="date" />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="plan">Plan</Label>
                  <select
                    id="plan"
                    name="plan"
                    defaultValue="full"
                    className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                  >
                    <option value="full">Paid in full</option>
                    <option value="instalment">One installment</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="instalmentNo">Installment (1-4)</Label>
                  <Input id="instalmentNo" name="instalmentNo" type="number" min={1} max={4} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="lessonsThrough">Unlocks lessons through</Label>
                  <Input
                    id="lessonsThrough"
                    name="lessonsThrough"
                    type="number"
                    min={1}
                    placeholder="blank = 4 per installment"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="courseId">Course</Label>
                <select
                  id="courseId"
                  name="courseId"
                  defaultValue=""
                  required
                  className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                >
                  <option value="">&mdash; pick a course &mdash;</option>
                  {courseList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fundedBy">Paid by</Label>
                <select
                  id="fundedBy"
                  name="fundedBy"
                  defaultValue="student"
                  className="h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs"
                >
                  <option value="student">The student</option>
                  <option value="scholarship">
                    Seminary scholarship (internal transfer)
                  </option>
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="reference">Reference</Label>
                <Input
                  id="reference"
                  name="reference"
                  placeholder="Giving platform #12345, check 1041, cash…"
                  maxLength={120}
                />
              </div>
            </AuthForm>
        </CardContent>
      </Card>
    </div>
  );
}
