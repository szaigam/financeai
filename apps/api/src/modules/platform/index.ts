import { timestamp } from '../../db/db.js';
import type { Plugin } from '../../plugin.js';
import { OrganisationController, OrganisationService } from './admin.js';
import { PlatformAIController, PlatformAIService } from './ai-admin.js';
import { BillingController, BillingService, WebhookController } from './billing.js';
import { startSubscription } from './billing-rules.js';
import { CreditNoteService, OrgCreditNotesController, PlatformCreditNotesController } from './credit-notes.js';
import { EntitlementsService, OrgEntitlementsController, PlatformEntitlementsController } from './entitlements.js';
import { PlatformGate } from './gate.js';
import { ProrationController, ProrationService } from './proration.js';
import { PlatformTaxFormsController, TaxFormAdminService } from './tax-forms.js';
import { OrgSubscriptionHistoryController, PlatformSubscriptionHistoryController } from './subscription-history.js';
import { OrgUsageController, PlatformUsageController, UsageService } from './usage.js';
import { PlatformGovernanceController, PlatformGovernanceService } from './governance.js';
import { ImportsController, ImportsService } from './imports.js';
import { OperatorLinkController, OperatorLinkService, WorkspaceLinkController, WorkspaceLinkService } from './links.js';
import { MastersController, MastersService } from './masters.js';
import { OperatorAuthController, OperatorController, OperatorGuard, OperatorService } from './operator.js';
import { EmailVerificationController, PlatformEnquiriesController, PublicSiteController } from './public-site.js';
import { ReportBuilderController, ReportBuilderService } from './reports.js';
import { AccountController, SecurityController, SecurityService } from './security.js';

const plugin: Plugin = {
  name: 'platform',
  controllers: [
    SecurityController, AccountController, OrganisationController, BillingController, WebhookController, ImportsController,
    ReportBuilderController, OperatorAuthController, OperatorController, MastersController, OperatorLinkController, WorkspaceLinkController,
    PlatformAIController, PlatformGovernanceController, OrgEntitlementsController, PlatformEntitlementsController, OrgUsageController, PlatformUsageController,
    OrgSubscriptionHistoryController, PlatformSubscriptionHistoryController, OrgCreditNotesController, PlatformCreditNotesController, ProrationController, PlatformTaxFormsController,
    PublicSiteController, EmailVerificationController, PlatformEnquiriesController,
  ],
  providers: [
    PlatformGate, SecurityService, OrganisationService, BillingService, ImportsService, ReportBuilderService,
    OperatorService, OperatorGuard, MastersService, OperatorLinkService, WorkspaceLinkService,
    PlatformAIService, PlatformGovernanceService, EntitlementsService, UsageService, CreditNoteService, ProrationService, TaxFormAdminService,
  ],
  async provision(db, tenantId) {
    await startSubscription(db, tenantId);
    const now = timestamp();
    await db.run('INSERT IGNORE INTO tenant_status (tenant_id, status, changed_at) VALUES (?, ?, ?)', [tenantId, 'ACTIVE', now]);
    await db.run('INSERT IGNORE INTO organisation_settings (tenant_id, updated_at) VALUES (?, ?)', [tenantId, now]);
  },
};

export default plugin;
