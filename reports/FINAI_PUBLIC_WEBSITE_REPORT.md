# FinAI Suite — Public Website and Subscription Journey

Date: 2026-12-02. Branch `finai-production-readiness`.

**Status: built and tested end to end against a disposable stack, but not ready to launch.** The operator's company
details, legal review, a live payment gateway, an email provider and confirmed prices are still needed (section 7).

## 1. What existed before

The web app's root address redirected to the dashboard; there was no public site. Sign-in (with two-step
verification and single sign-on), sign-up (creates the organisation, first company, chart of accounts and periods, and
starts the default plan's trial), invitations, and a complete Billing screen (plans, gateway checkout, cancellation,
plan-change requests, invoices, payments, credit notes, subscription history) already existed, as did plan,
module-entitlement and connector catalogues in the database. These were reused, not duplicated. Missing: password reset,
email verification, a contact form, and any unauthenticated way to read plans, features or integrations.

## 2. Pages

Shared layout (`app/(site)/layout.tsx`, `components/site/site-chrome.tsx`): header with active-page marking, a
keyboard-operable phone menu (closes with Escape), session-aware buttons (Open the app / Sign in / Get started),
skip link, footer, breadcrumbs, and the app's existing colours, type and logo mark. Light theme only.

| Address | Content |
|---|---|
| `/` | Value proposition, capabilities with availability, solutions, workflow, integrations (live status), security, pricing preview (live), FAQ, call to action |
| `/about` | Purpose, audience, principles (accuracy, transparency, provenance, responsible AI, no invented data, control), approach, operator details from settings |
| `/services`, `/services/[8]` | What the software does by area, each stating it is not professional or regulated advice |
| `/features`, `/features/[16]` | What it does, who uses it, problem, inputs, outputs, related features, dependencies; plan availability from the module catalogue |
| `/solutions`, `/solutions/[6]` | CFOs, Chartered Accountants, FP&A, analysts, SMEs, multi-company: workflow, uses, features |
| `/industries`, `/industries/[5]` | Professional services, manufacturing, retail, technology/SaaS, nonprofits; no sector compliance claimed |
| `/connectors`, `/connectors/[slug]` | Integrations directory from the connector catalogue (the app already uses `/integrations`) |
| `/pricing` | Plans, prices, currency, billing period, trial, every limit, modules per area, billing rules |
| `/contact` | Validated form with stored submissions |
| `/faq`, `/resources`, `/insights`, `/insights/[slug]`, `/careers` | FAQ; upload template and guides; articles (none published, said so); no open roles (said so) |
| `/security` | Built-in controls only; states that no certification is held |
| `/privacy`, `/terms`, `/cookies` | Drafts, marked as not legally reviewed; cookie list matches the cookies the code sets |
| `/forgot-password`, `/reset-password`, `/verify-email` | Account recovery and verification |
| 404 | Site-wide not-found page with the site header and footer |

SEO: unique title and description per page, Open Graph tags, canonical URLs and an absolute sitemap when
`NEXT_PUBLIC_SITE_URL` is set, `sitemap.xml`, and `robots.txt` that keeps the app, API and sign-in flows out of indexes.
No structured data was added, because there are no verified reviews, ratings or organisation details to describe.

## 3. Dynamic content (nothing hard-coded)

- **Prices, limits, trial, billing period**: `GET /api/public/plans` from `plans`, `plan_limit_kinds`, `plan_modules`.
  All three configured plans are flagged `is_sample_price`, so every price shows a **sample** label and a notice not to
  rely on it. Only monthly billing is configured, so no annual toggle is shown.
- **Feature availability**: `GET /api/public/features` (modules, release state, plans including each).
- **Integrations**: `GET /api/public/integrations`. *Available* (files, PDF, Power BI feed), *Beta* (built, never
  proven against a live account: QuickBooks, Xero, SAP, Tally, market data), *Not configured* (Zoho Books and Google
  Sheets until the platform app credentials are set). Bank feeds and GST filing are stated as not available.
- **Payments**: the pricing page says online payment is not live while no LIVE gateway is configured.
- **Operator details**: `site_legal_entity`, `site_contact_email` settings; blank means the site says they have not been provided.

## 4. Account, onboarding and subscription journey

- **Sign-up** (`/signup?plan=CODE` from any pricing button): shows the chosen plan; creates the organisation (the
  default plan's trial starts, as before); a paid plan then opens **Billing** with that plan highlighted, where purchase
  goes through the existing checkout (gateway page) or, with no configured gateway, an operator-confirmed plan request.
  No payment is simulated anywhere. Retrying sign-up with the same email is refused (409): no duplicate organisation.
- **Email verification**: sign-up sends a one-time link and reports the provider's real result; `/verify-email`
  confirms it; signed-in users can see the state and resend (`/api/account/email-verification`). Verification is
  recorded but does not block sign-in (existing users have no verified address).
- **Password reset**: same answer for every address (no account discovery); says plainly when email is not configured;
  links are hashed at rest, single-use, expire (`password_reset_minutes`), and a reset signs the account out everywhere.
- **Sign-in / sign-out / errors**: existing flow, now linked to forgot-password and the website.
- **Entitlements** stay enforced by the API's module gate and permissions; the website reads them, it does not grant them.
- **Multi-company / CA users**: unchanged existing model (one organisation, many companies, up to the plan's limit).

## 5. Backend changes

- Migration `125_public_site.sql`: `contact_inquiry_types`, `contact_inquiries`, `account_tokens`, `public_request_log`,
  `users.email_verified_at`, settings (`password_reset_minutes`, `email_verification_hours`, `contact_inbox_email`,
  `site_legal_entity`, `site_contact_email`, `public_requests_per_hour`). Applied to `financeai_v2`.
- `modules/platform/public-site.ts`: the public endpoints above, the contact endpoint (validation, hidden-field spam
  trap, per-address hourly limit, stored before success is reported, staff email only if an inbox and provider exist),
  password reset, email verification, and Super Admin `GET/PATCH /api/platform/enquiries` (support area).
- Sign-up returns `verification_email`; public routes added to the sign-in rate limiter; Platform settings accept a
  blank value for the three optional website settings and validate the two email addresses.
- Super Admin console: new **Website enquiries** screen.

## 6. Tests and results

| Check | Result |
|---|---|
| `public-site.test.ts` (new, 8 tests) | 8 passed |
| `scripts/verify-website.mjs` (new), headless Chrome against a disposable API and database | 128 passed, 0 failed |
| Full API suite (676 tests: 668 before + 8 new) | 675 passed, 1 failed: the cross-organisation security probe (see below); after the fix the probe, `platform.test` and `public-site.test` were rerun: all passed |
| Cross-organisation probe over all 695 routes | 0 unauthenticated answers, 0 cross-organisation reads or writes, 0 Super Admin answers to tenant sessions |
| Live security probes (`verify:security`) | 349 passed (new public routes included) |
| Existing app pages (`verify:pages`) | 142 checked, 0 problems |
| Typecheck, Biome lint, secret scan, gap audit | clean, 0 errors, 0 secrets, 0 blocking |

The browser script checks all 52 public pages in the sitemap at desktop and phone widths (status, one h1, unique title, description,
no script or API errors, no sideways scrolling), every home-page link, the phone menu, the 404 page, pricing against
the API, contact validation and its honest result, forgot-password without email, sign-in redirect for the app, and two
journeys: Home → Pricing → trial → sign-up → app → sign out → sign in (and a wrong password), and Pricing → paid plan →
sign-up → Billing with the plan selected → operator request with no payment recorded. Run it with the disposable stack
described at the top of the script (`apps/api/test/web-e2e-server.ts`, web built with `NEXT_DIST_DIR=.next-uitest`).

The probe failure was in the test, not the product. The probe counts any change to our organisation's rows during a
stranger's request. Our own administrator's earlier request had refreshed its session's last-seen time, and the
stranger's call to the new email-verification route was blamed for that write. The probe now resets its baseline after
our own requests. The new `/api/public/*` routes were also added to the probe's list of deliberately public routes. No
financial assertion was changed.

Not tested end to end: a real card payment (no live gateway keys), real email delivery (no provider key), and the
verification and reset links arriving by email (tested by issuing the token directly).

## 7. What is still needed from you

| Item | Where it goes |
|---|---|
| Legal name and registered details of the operating company; public contact address | Super Admin → Platform settings: `site_legal_entity`, `site_contact_email` |
| Legal review of Privacy Policy, Terms and Cookie Policy (governing law, liability, retention, lawful basis, DPO) | `app/(site)/privacy|terms|cookies` |
| Confirmed prices (then clear the sample flag), annual pricing if wanted | Super Admin → Plans |
| A LIVE payment gateway with keys (Stripe or Razorpay) | `.env` keys, Super Admin → Payments |
| An email provider (SendGrid or Resend key) and an inbox for enquiries | Super Admin → Email; `contact_inbox_email` |
| The public site address | `NEXT_PUBLIC_SITE_URL` (canonical URLs, sitemap) |
| Product screenshots, articles, job openings, any company history or team | Not invented; add when real |
| AI provider key, Zoho/Google app credentials | As in `FINAI_REMAINING_DEPENDENCIES.md` |

## 8. Known gaps and defects

- The home page has no product screenshot: none exists that is free of a real company's data, and none was faked.
- Email verification is recorded but not required to sign in.
- No consent banner: only strictly necessary cookies are used; the operator must confirm this for its jurisdiction.
- Enquiry rate limiting counts per address in the database; behind a proxy the API must see the client address
  (Express `trust proxy`), which is not configured.
