import Stripe from "https://esm.sh/stripe@17.7.0?target=denonext";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY");
const webhookSecret = Deno.env.get("STRIPE_ENCOUNTER_WEBHOOK_SECRET");
const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!stripeSecret || !webhookSecret || !supabaseUrl || !serviceRoleKey) {
  throw new Error("Missing required server-side Stripe/Supabase secrets");
}

const stripe = new Stripe(stripeSecret, { httpClient: Stripe.createFetchHttpClient() });
const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function statusOf(status: string) {
  if (status === "active") return "active";
  if (status === "trialing") return "trialing";
  if (status === "past_due" || status === "unpaid") return "past_due";
  if (status === "canceled" || status === "incomplete_expired") return "cancelled";
  return "inactive";
}

async function resolveUserId(subscription: Stripe.Subscription, customerId: string) {
  const fromMetadata = subscription.metadata?.supabase_user_id;
  if (fromMetadata) return fromMetadata;
  const { data } = await admin.from("encounter_subscriptions")
    .select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
  return data?.user_id ?? null;
}

async function persistSubscription(subscription: Stripe.Subscription) {
  const customerId = typeof subscription.customer === "string"
    ? subscription.customer : subscription.customer.id;
  const userId = await resolveUserId(subscription, customerId);
  if (!userId) throw new Error("No SSPACE user mapped to Stripe subscription");
  const state = statusOf(subscription.status);
  const periodEnd = (subscription as unknown as { current_period_end?: number }).current_period_end
    ?? (subscription.items.data[0] as unknown as { current_period_end?: number } | undefined)?.current_period_end;
  const { error } = await admin.from("encounter_subscriptions").upsert({
    user_id: userId,
    plan: state === "active" || state === "trialing" ? "premium" : "free",
    status: state,
    stripe_customer_id: customerId,
    stripe_subscription_id: subscription.id,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) throw error;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("Missing Stripe signature", { status: 400 });

  try {
    const body = await req.text();
    const event = await stripe.webhooks.constructEventAsync(
      body, signature, webhookSecret, undefined, Stripe.createSubtleCryptoProvider(),
    );

    if (event.type === "checkout.session.completed") {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode === "subscription" && session.subscription) {
        const subscriptionId = typeof session.subscription === "string"
          ? session.subscription : session.subscription.id;
        const subscription = await stripe.subscriptions.retrieve(subscriptionId);
        if (session.client_reference_id && !subscription.metadata?.supabase_user_id) {
          await stripe.subscriptions.update(subscriptionId, {
            metadata: { supabase_user_id: session.client_reference_id },
          });
        }
        const refreshed = await stripe.subscriptions.retrieve(subscriptionId);
        await persistSubscription(refreshed);
      }
    } else if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
      await persistSubscription(event.data.object as Stripe.Subscription);
    }

    return Response.json({ received: true });
  } catch (error) {
    console.error("SSPACE Rencontre Stripe webhook:", error);
    return new Response("Webhook processing failed", { status: 400 });
  }
});
