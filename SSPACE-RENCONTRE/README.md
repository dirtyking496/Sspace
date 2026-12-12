# SSPACE RENCONTRE

Feature package for the existing SSPACE application. This branch is intentionally isolated from production.

## Scope
- Hybrid discovery: friendship, dating, activities, networking.
- Freemium foundation: free/premium entitlements, with payment status written only by a trusted server webhook.
- Adult-only profiles (18+), explicit activation, visibility controls.
- Mutual likes create a match through a restricted database RPC.
- Match-scoped private messaging, blocks, reports, local events and attendance.
- Existing SSPACE authentication is reused; no duplicate account system is created.

## Database
Apply `supabase/migrations/202612120001_sspace_rencontre.sql` only to a disposable Supabase branch/preview first. It is additive and does not alter existing SSPACE tables. Review RLS and run Supabase advisors before production.

## Frontend integration
The app source archive required by the current repository Dockerfile is not present in the repository root. Therefore this feature package is prepared separately and is not yet wired into the deployed Social/Messenger navigation. Mount `EncounterModule` behind the existing authenticated app shell, passing the existing Supabase client and authenticated user ID. Do not create a second Supabase client or auth flow.

## Required environment
Use the existing SSPACE Supabase URL and publishable/anon key in the client. Never expose the service-role key. Stripe webhook secrets belong only in server-side environment variables.

## Before production
1. Verify exact existing Messenger conversation model and decide whether match conversations can be safely linked to it. This package currently uses an isolated match-scoped message table so the existing friend-only Messenger policies are not weakened.
2. Add server-side Stripe webhook handling for `encounter_subscriptions`.
3. Configure adult age assurance/verification provider and moderation workflow.
4. Configure a private Storage bucket and upload policies for encounter photos.
5. Test on a Supabase preview branch, mobile devices, and Vercel Preview.
6. Review privacy, consent, reporting response times, and local legal requirements.

## Branch
`feature/sspace-rencontre-complete`
