# CITYMarket Prompt 1 — Account Management Hardening

Status: Approved scope; implementation and verification pending.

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
