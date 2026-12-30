# CITYMarket Prompt 1 — Account Management Hardening

Status: Implementation and automated code/SQL checks completed on an isolated branch. Authenticated email-change E2E and founder closure-review workflow remain pending.

Base: feature/citymarket-prompt-10-integration-security-readiness

This work is isolated on this branch. It must not be merged or deployed to production without explicit approval. Do not modify the production Supabase project or production environment variables.

## Approved additions

### F. Account verification and recovery
- Confirm email addresses before granting normal authenticated access.
- Provide secure password recovery and password-change procedures.
- Protect verification and recovery links against expiry, reuse and abuse.
- Introduce phone-number verification only when a suitable free method is available; do not require paid SMS.

### G. Buyer and seller account types
- Allow an existing buyer to become a seller without creating a duplicate user account.
- Preserve identity, orders, favourites and profile history.
- Clearly separate buyer and seller capabilities.
- Prevent self-assignment of founder, staff or administrator privileges.

### H. Seller onboarding and approval
- Preserve seller-profile completion requirements.
- Preserve live-photo verification and explicit photo-storage consent.
- Prevent incomplete, suspended or rejected sellers from publishing products.
- Show onboarding progress and restriction reasons.
- Preserve existing seller records.

### I. Account security and privacy
- Protect login and recovery endpoints against abuse.
- Apply secure session handling and logout.
- Restrict private information to authorised users.
- Prevent cross-user profile reads and updates.
- Record important security events without storing passwords or secret credentials.

### J. Account suspension and closure
- Support authorised suspension and reactivation.
- Prevent suspended accounts from restricted activities.
- Preserve order, dispute and financial audit records on account closure.
- Do not permanently delete customer or business records without checking retention requirements and obtaining authorisation.

### K. Notifications
- Provide account confirmation and security notifications.
- Inform users of important profile and account-status changes.
- Do not expose private information in notifications.

### L. Brand and accessibility
- Use CITYMarket consistently on customer-facing account pages.
- Support Android mobile and desktop layouts.
- Provide clear validation and understandable error messages.

### M. Additional testing
- Buyer-to-seller account conversion.
- Email confirmation and expired confirmation links.
- Password recovery and expired reset links.
- Suspended and reactivated accounts.
- Cross-user profile access.
- Seller onboarding restrictions.
- Existing accounts and historical orders after changes.
- Mobile and desktop account screens.

## Required engineering safeguards
1. Inspect existing implementation before changing it; extend working features rather than rebuild them.
2. Keep changes limited to Prompt 1.
3. Use the isolated test Supabase project only for migrations and integration tests.
4. Do not alter production data, production schema, production environment variables, or production deployment.
5. Do not add paid services. Phone verification must remain optional if no free secure channel exists.
6. Test actual behavior. Mark any test that cannot be run as NOT VERIFIED, not passed.
7. Report changed files, schema changes, test evidence, unresolved risks and compatibility findings.
8. Do not merge or deploy without explicit approval.


## Source-review findings (2026-12-30)

The following findings are based on reading the source and SQL migrations on this branch. They are not claims that authenticated runtime tests have passed.

### Existing capabilities confirmed in source

- Buyer and seller registration use the same Supabase Auth identity; the registration form sets an account type in signup metadata.
- The auth-user trigger creates the private profile, and seller signup creates an incomplete seller profile. A seller profile is unique per auth user, so the design does not require a second login identity.
- Email confirmation is built into signup. Confirmation emails can be resent from registration and login screens.
- Password reset requests use Supabase Auth; the reset screen updates the password and signs out the current session afterward.
- Buyer profile editing is owner-scoped. The profile table grants authenticated users updates only to full name and phone, not account type or email.
- Seller profile/listing controls include onboarding completion, private live-photo storage, explicit consent, and suspended/revoked states.
- Profile and seller-profile RLS policies scope ordinary users to their own rows. Seller verification and onboarding state transitions are guarded by database functions.
- Account suspension and seller suspension/revocation foundations exist in the later security and onboarding migrations.

### Gaps or dependencies confirmed in source

1. **Email change:** the profile screen explicitly says email changes are not available. There is no account email-change flow in the reviewed account components. Supabase has an email-change confirmation capability, but it has not been integrated into this UI.
2. **Phone verification:** the reviewed registration/profile flows collect phone numbers but do not verify ownership. Do not describe phone numbers as verified.
3. **Account closure:** no buyer-facing account closure/deactivation request flow was found in the account route/component tree reviewed. Do not hard-delete accounts or historical order/financial records as a shortcut.
4. **Security notifications:** signup confirmation and recovery emails exist, but a complete, user-visible security notification centre and notification coverage for all account status changes were not established by this review.
5. **Abuse controls:** the UI handles Supabase rate-limit errors, but application-level login/recovery throttling was not established. Effective limits depend partly on Supabase Auth project configuration and provider email limits.
6. **Session policy:** logout is implemented through Supabase Auth. No separate account-specific session-expiry/revocation policy was established from the reviewed account code; verify the deployed Supabase Auth settings before claiming a custom policy.
7. **Brand consistency:** several account page titles, descriptions, login terms text and seller restriction/onboarding messages still use “CTMarket”. These should be updated to the approved customer-facing “CITYMarket” name.
8. **Runtime security evidence:** source-level RLS and database guards are present, but cross-user access, suspended-account behavior, link expiry/reuse and buyer-to-seller conversion still require isolated authenticated tests.

### Safe implementation order

1. **Completed in this branch:** corrected CTMarket to CITYMarket in the reviewed login, registration, buyer profile, seller profile, account dashboard and seller-onboarding messages. URLs, database identifiers, project names and environment variable names were not changed.
2. Add an email-change flow only after checking Supabase Auth settings and implementing reauthentication/confirmation safely.
3. Add an account-closure request/deactivation process that preserves order, dispute and financial audit history; require founder-authorised handling.
4. Add explicit tests for account conversion, RLS ownership, suspension, and expired/reused links in the isolated test project.
5. Keep phone verification optional unless a genuinely free and secure verification channel is available.



## Implemented on the isolated branch

- Replaced CTMarket customer-facing labels with CITYMarket across login, registration, password recovery, buyer account/profile/orders/favourites, seller dashboard/orders/inventory/listings, and advertisement account pages. No hostnames, repository identifiers, database identifiers or environment variable names were changed.
- Added a Supabase Auth email-change flow to the profile form. It requests a reauthentication code to the current email, validates the six-digit code, then requests the email update with an application callback URL. The current email remains the active address until Supabase confirmation completes. Delivery and confirmation still depend on the Supabase Auth email configuration.
- Added a safe account-closure request form. A request is a request for founder review only; it does not deactivate or delete the account.
- Added an RLS-protected `account_closure_requests` table. A user can insert and read only their own request, can have only one pending request, and cannot update or delete requests. The auth-user foreign key uses `ON DELETE RESTRICT` so pending closure history cannot be removed by an accidental auth-user deletion.
- Added a SQL security suite and included it in the repository's PGlite runner and Prompt 1 branch CI triggers.

## Initial isolated database verification

Applied the new closure-request migration only to the isolated test Supabase project `citymarket-payment-test` (`ixnvcxnzykbjtvyhqexf`).

Executed transactional tests with temporary auth fixtures (rolled back afterward):
- owner can insert a closure request;
- owner sees one own request and zero other-user requests;
- cross-user insert is denied;
- duplicate pending request is rejected;
- authenticated user cannot approve/update a request;
- authenticated user cannot delete a request.

Result: all assertions in the isolated Supabase SQL check passed. No test fixture was retained.

## Not yet verified

- End-to-end email-change OTP delivery, old/new email confirmation, and expired-code behavior. This requires an actual test mailbox and the isolated Supabase Auth email configuration.
- Full automated PGlite suite and application TypeScript/lint/build CI for the latest branch head.
- Founder review/decision UI for closure requests. The safe request capture is implemented; no automated deletion/deactivation action is provided.
- Authenticated cross-account and seller suspension tests beyond the existing source/SQL foundations.
- Phone verification remains unimplemented; no paid SMS provider was added.


## Automated verification results

- Application CI run `52855132288` completed successfully: dependency installation, TypeScript, ESLint and production build all passed.
- SQL security CI run `52855276312` completed successfully: all migrations applied in PGlite and the selected security suites passed **204 checks total**, including **7 Prompt 1 account-closure checks**.
- Isolated Supabase transaction checks also passed for closure-request ownership, cross-user isolation, duplicate pending prevention, and no user self-approval/deletion. Fixtures were rolled back.

The successful application CI run preceded the final SQL-test-only correction; no application source was changed after that application run. The final SQL CI run used the latest branch head.


## Founder account-closure review added (2026-12-30)

The previous “Not yet verified” note about the missing founder review page is superseded by this implementation update.

- Added `/admin/account-closures`, restricted server-side with `requireFounderAccess()`; it is included in the founder-only admin navigation.
- Added a founder-only server action and database RPC. The RPC independently checks `auth.uid()` and `public.is_founder()`, accepts only `approved` or `rejected`, requires a pending request, and records the reviewer, timestamp and optional note.
- Ordinary staff, buyers and request owners cannot make a review decision. The underlying table still has no authenticated UPDATE or DELETE grant; the RPC is the only review path.
- An approval is explicitly a review outcome only. It does not deactivate, suspend, delete or anonymise the account and does not alter orders, disputes, payment records or financial history.
- Added SQL regression tests for staff denial, request-owner denial, founder approval/rejection and preservation of the account/suspension state. Added the test to both the full and delivery-financial PGlite test selections.

The new review migration and page are on the isolated Prompt 1 branch only. They have not been applied to production or deployed.


## Final Prompt 1 validation update (2026-12-30)

- Latest application CI run `52856907751` completed successfully: dependency audit, install, TypeScript, ESLint and production build all passed.
- Latest SQL CI run `52856907711` completed successfully: **209 security checks passed**. This includes the new founder review suite (5 checks) and closure request suite (7 checks).
- Applied the founder-review migration to the isolated test Supabase project `citymarket-payment-test` (`ixnvcxnzykbjtvyhqexf`) only.
- Executed the founder-review SQL regression suite directly against that isolated project: **5 checks passed**.
- Re-ran the account-closure request SQL regression suite against the same isolated project: all **7 checks passed**.
- Both SQL suites run in transactions and roll back their temporary test fixtures.
- Production Supabase was not modified. No production migration, production deployment, branch merge, or real-money operation was performed.
- Authenticated email-change delivery/confirmation and browser-level buyer/seller testing remain NOT VERIFIED.
