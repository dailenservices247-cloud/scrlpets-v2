import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AppPage } from "@/components/app/AppPage";
import { getPendingPrograms, getPlatformStaffAccess } from "@/lib/verification/queries";
import { getOpenReports } from "@/lib/moderation/queries";
import { getPendingModerationAppeals } from "@/lib/moderation/appeals";
import { getDraftGuides } from "@/lib/guides/queries";
import { getOverdueShipments } from "@/lib/admin/shipments";
import {
  getModerationLog,
  getOpenTickets,
  getRedemptionQueue,
  getDisputeQueue,
  getSuspendedAccounts,
  getAdminOverviewStats,
  getAdminUsersList,
  getAdminFinancialStats,
  getSystemHealthStats,
  getUnattestedAnimalRecords,
} from "@/lib/admin/queries";

import { AdminNav, type AdminTabId } from "@/components/admin/AdminNav";
import { OverviewPanel } from "@/components/admin/OverviewPanel";
import { UserManagementPanel } from "@/components/admin/UserManagementPanel";
import { OrderInspector } from "@/components/admin/OrderInspector";
import { AdminRevenuePanel } from "@/components/admin/AdminRevenuePanel";
import { AdminSystemHealthPanel } from "@/components/admin/AdminSystemHealthPanel";

import { ProgramReviewQueue } from "@/components/admin/ProgramReviewQueue";
import { VetAttestationQueue } from "@/components/admin/VetAttestationQueue";
import { DisputeQueue } from "@/components/admin/DisputeQueue";
import { ShipmentQueue } from "@/components/admin/ShipmentQueue";
import { ReportQueue } from "@/components/admin/ReportQueue";
import { ModerationAppealsQueue } from "@/components/admin/ModerationAppealsQueue";
import { GuideApprovalQueue } from "@/components/admin/GuideApprovalQueue";
import { SuspensionPanel } from "@/components/admin/SuspensionPanel";
import { RedemptionQueue } from "@/components/admin/RedemptionQueue";
import { SupportTicketQueue } from "@/components/admin/SupportTicketQueue";
import { ModerationLog } from "@/components/admin/ModerationLog";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Admin Command Center — Scrlpets",
  description: "Platform administration, held payment governance, user accounts, and system telemetry.",
};

const VALID_TABS: AdminTabId[] = [
  "overview",
  "users",
  "disputes",
  "revenue",
  "moderation",
  "verifications",
  "support",
  "rewards",
  "system",
];

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const t = await getTranslations("admin");
  const access = await getPlatformStaffAccess();

  if (!access.isStaff) {
    if (access.mfaRequiredForStaff) {
      return (
        <AppPage>
          <div className="px-4 py-12">
            <div
              className="mx-auto max-w-md rounded-2xl border border-amber-500/40 bg-amber-500/10 p-6"
              data-testid="admin-mfa-required"
            >
              <p className="eyebrow">Step-Up Verification Required</p>
              <h1 className="mt-1 text-xl font-semibold">Two-Factor Authentication (AAL2) Required</h1>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">
                Staff and administrative roles require an active AAL2 authenticator session before
                viewing queues, user records, or settlement controls.
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                <Link
                  href="/two-factor?next=%2Fadmin"
                  className="inline-flex min-h-11 items-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground"
                >
                  Verify Authenticator Code
                </Link>
                <Link
                  href="/settings/account"
                  className="inline-flex min-h-11 items-center rounded-xl border border-input px-4 text-sm font-medium"
                >
                  Enroll TOTP in Account Settings
                </Link>
              </div>
            </div>
          </div>
        </AppPage>
      );
    }
    notFound();
  }

  const allowedTabs: AdminTabId[] = access.isAdmin
    ? VALID_TABS
    : ([
        "overview",
        ...(access.canAdjudicateFinance ? (["disputes", "revenue"] as AdminTabId[]) : []),
        ...(access.canModerate ? (["moderation"] as AdminTabId[]) : []),
        ...(access.canReviewVerifications ? (["verifications"] as AdminTabId[]) : []),
        ...(access.canSupport ? (["support"] as AdminTabId[]) : []),
      ] as AdminTabId[]);

  const { tab: rawTab } = await searchParams;
  const activeTab: AdminTabId = (
    allowedTabs.includes(rawTab as AdminTabId) ? rawTab : "overview"
  ) as AdminTabId;

  const [
    openDisputes,
    openReports,
    pendingAppeals,
    pendingPrograms,
    openTickets,
    openRedemptions,
    overdueShipments,
  ] = await Promise.all([
    access.canAdjudicateFinance ? getDisputeQueue() : Promise.resolve([]),
    access.canModerate ? getOpenReports() : Promise.resolve([]),
    access.canModerate ? getPendingModerationAppeals() : Promise.resolve([]),
    access.canReviewVerifications ? getPendingPrograms() : Promise.resolve([]),
    access.canSupport ? getOpenTickets() : Promise.resolve([]),
    access.isAdmin ? getRedemptionQueue() : Promise.resolve([]),
    access.canAdjudicateFinance ? getOverdueShipments() : Promise.resolve([]),
  ]);

  const badges = {
    disputes: openDisputes.length,
    reports: openReports.length + pendingAppeals.length,
    programs: pendingPrograms.length,
    tickets: openTickets.length,
    redemptions: openRedemptions.length,
    shipments: overdueShipments.length,
  };

  return (
    <AppPage wide>
      <div className="px-3 pb-12 pt-4">
        <AdminNav activeTab={activeTab} badges={badges} allowedTabs={allowedTabs} />

        {/* Tab 1: Overview & Pulse */}
        {activeTab === "overview" && (
          <OverviewPanel stats={await getAdminOverviewStats()} />
        )}

        {/* Tab 2: User Directory & Access Control */}
        {activeTab === "users" && access.isAdmin && (
          <UserManagementPanel initialUsers={await getAdminUsersList()} />
        )}

        {/* Tab 3: Disputes, Overdue Shipments, & Order Event Tracer */}
        {activeTab === "disputes" && access.canAdjudicateFinance && (
          <div className="space-y-6">
            <div>
              <h2 className="text-sm font-semibold tracking-tight">{t("disputesHeading")}</h2>
              <p className="text-micro text-muted-foreground">
                Orders with active buyer disputes requiring arbitrator adjudication
              </p>
              <div className="mt-2">
                <DisputeQueue disputes={openDisputes} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold tracking-tight">{t("shipmentsHeading")}</h2>
              <p className="text-micro text-muted-foreground">
                Dispatched orders requiring manual carrier delivery verification
              </p>
              <div className="mt-2">
                <ShipmentQueue rows={overdueShipments} />
              </div>
            </div>

            <div>
              <OrderInspector recentOrderIds={openDisputes.map((d) => d.orderId)} />
            </div>
          </div>
        )}

        {/* Tab 4: Financials & Revenue Ledger */}
        {activeTab === "revenue" && access.canAdjudicateFinance && (
          <AdminRevenuePanel stats={await getAdminFinancialStats()} />
        )}

        {/* Tab 5: Content Moderation, Appeals & Suspensions */}
        {activeTab === "moderation" && access.canModerate && (
          <div className="space-y-6">
            <div>
              <h2 className="text-sm font-semibold tracking-tight">{t("reportsHeading")}</h2>
              <p className="text-micro text-muted-foreground">
                Flagged posts, comments, and profile reports
              </p>
              <div className="mt-2">
                <ReportQueue reports={openReports} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold tracking-tight">Pending Moderation & Suspension Appeals</h2>
              <p className="text-micro text-muted-foreground">
                User-submitted appeals awaiting independent moderator review
              </p>
              <div className="mt-2">
                <ModerationAppealsQueue appeals={pendingAppeals} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold tracking-tight">{t("suspensionsHeading")}</h2>
              <p className="text-micro text-muted-foreground">
                Accounts currently barred from logging in or conducting commerce
              </p>
              <div className="mt-2">
                <SuspensionPanel suspended={await getSuspendedAccounts()} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold tracking-tight">{t("auditHeading")}</h2>
              <p className="text-micro text-muted-foreground">
                Append-only log of moderation decisions and official reasons
              </p>
              <div className="mt-2">
                <ModerationLog entries={await getModerationLog()} />
              </div>
            </div>
          </div>
        )}

        {/* Tab 6: Verifications, Veterinary Attestation & Compliance */}
        {activeTab === "verifications" && access.canReviewVerifications && (
          <div className="space-y-6">
            <div>
              <h2 className="text-sm font-semibold tracking-tight">{t("programsHeading")}</h2>
              <p className="text-micro text-muted-foreground">
                Credential verification for kennels, rescues, USDA licenses, and transporters
              </p>
              <div className="mt-2">
                <ProgramReviewQueue programs={pendingPrograms} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold tracking-tight">Veterinary Record Attestation</h2>
              <p className="text-micro text-muted-foreground">
                Verify veterinary vaccination/health documentation before granting vet-attested status
              </p>
              <div className="mt-2">
                <VetAttestationQueue rows={await getUnattestedAnimalRecords()} />
              </div>
            </div>

            <div>
              <h2 className="text-sm font-semibold tracking-tight">{t("guidesHeading")}</h2>
              <p className="text-micro text-muted-foreground">
                Educational guides submitted by community members awaiting publication
              </p>
              <div className="mt-2">
                <GuideApprovalQueue drafts={await getDraftGuides()} />
              </div>
            </div>
          </div>
        )}

        {/* Tab 7: Support Tickets */}
        {activeTab === "support" && access.canSupport && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold tracking-tight">{t("ticketsHeading")}</h2>
            <p className="text-micro text-muted-foreground">
              Customer service inquiries, dispute escalations, and technical tickets
            </p>
            <SupportTicketQueue tickets={openTickets} />
          </div>
        )}

        {/* Tab 8: Rewards & Redemptions */}
        {activeTab === "rewards" && access.isAdmin && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold tracking-tight">{t("redemptionsHeading")}</h2>
            <p className="text-micro text-muted-foreground">
              Points redemption requests for physical products, fee credits, and boost passes
            </p>
            <RedemptionQueue redemptions={openRedemptions} />
          </div>
        )}

        {/* Tab 9: System Health & Maintenance */}
        {activeTab === "system" && access.isAdmin && (
          <AdminSystemHealthPanel stats={await getSystemHealthStats()} />
        )}
      </div>
    </AppPage>
  );
}
