# SSPACE RENCONTRE

Feature package for the existing SSPACE application. This branch is intentionally isolated from production.

## Included in this branch
- Responsive React/TypeScript module with onboarding, adult profile, discovery, filters, likes, reciprocal matches, match-only chat, local activities, blocking and reporting.
- Additive PostgreSQL migration with RLS, private RPCs, a free daily like quota, premium Super Likes, premium-only incoming likes, and event capacity enforcement.
- Stripe Edge Functions for checkout, customer portal and signed webhook synchronization.
- Existing SSPACE authentication is reused; no duplicate account system is created.

## Important integration boundary
The repository's current Dockerfile builds from `SSPACE-V183.2-STABILITE-ANDROID.zip`, but that source archive is not present at the repository root. The repository also has an integration branch whose Dockerfile refers to a V10 archive. Consequently, this package is committed but is **not yet mounted into the real Social/Messenger application**, and a complete app build/Preview cannot be honestly claimed from the files currently available. The exact current SSPACE application source archive (or its extracted source tree) is required to wire the module into the existing authenticated navigation and verify the whole application.

## Database
Migration: `supabase/migrations/202612110001_sspace_rencontre.sql`.

Apply only to a disposable Supabase preview/branch first. It is additive and does not alter existing SSPACE tables. It creates new `encounter_*` tables and functions only. Review RLS, run Supabase advisors, and test with two real test accounts before production. **Do not run this migration against production until the preview has passed.**

The `adult_confirmed_at` field currently represents the member's explicit 18+ self-attestation; it is not proof of identity or age. A trusted age-assurance provider and moderator verification workflow remain launch requirements. `verification_status` is intentionally not writable by normal members.

## Frontend integration
Mount `EncounterModule` behind the existing authenticated app shell, passing the existing Supabase client and authenticated user ID:

```tsx
<EncounterModule supabase={supabase} userId={user.id} />
```

Do not create a second Supabase client or auth flow. Match chat uses the isolated `encounter_messages` table so existing Messenger's friend-only RLS policies are not weakened. A later integration can link both conversation experiences only after the existing Messenger schema and permissions have been inspected.

## Edge Function secrets
Configure these secrets in the Sspace Supabase project before deploying the functions:
- `SUPABASE_URL`
- `SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side only)
- `STRIPE_SECRET_KEY`
- `STRIPE_ENCOUNTER_PRICE_ID`
- `STRIPE_ENCOUNTER_WEBHOOK_SECRET`
- `ENCOUNTER_SUCCESS_URL`
- `ENCOUNTER_CANCEL_URL`
- `ENCOUNTER_BILLING_RETURN_URL`

Deploy:
- `encounter-create-checkout`
- `encounter-customer-portal`
- `encounter-stripe-webhook`

Register the webhook endpoint for `checkout.session.completed`, `customer.subscription.updated`, and `customer.subscription.deleted`. The Stripe Price must be a recurring subscription price in CAD. Never put Stripe secret keys or the Supabase service-role key in browser variables.

## Remaining launch gates
1. Obtain the actual current SSPACE source archive/tree and mount the module into the real app shell/navigation.
2. Build and type-check the full SSPACE app, then test on a Vercel Preview.
3. Configure an age-assurance provider and moderation operations; the current 18+ field is self-attestation only.
4. Configure a private photo Storage bucket and upload policies; this initial UI accepts HTTPS image URLs.
5. Verify the existing Messenger model before deciding whether encounter chats can share its conversation list.
6. Run RLS tests with separate users, blocked users, free accounts, Premium accounts and moderators.
7. Confirm Stripe CAD price, webhook signing, cancellation and failed-payment behavior.
8. Review privacy, consent, reporting response times, and local legal requirements.

## Branch
`feature/sspace-rencontre-complete`
