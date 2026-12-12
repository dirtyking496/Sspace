import Stripe from "https://esm.sh/stripe@17.7.0?target=denonext";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY");
if (!stripeSecret) throw new Error("Missing STRIPE_SECRET_KEY");
const stripe = new Stripe(stripeSecret, { httpClient: Stripe.createFetchHttpClient() });
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const priceId = Deno.env.get("STRIPE_ENCOUNTER_PRICE_ID");
if (!priceId) throw new Error("Missing STRIPE_ENCOUNTER_PRICE_ID");
const successUrl = Deno.env.get("ENCOUNTER_SUCCESS_URL");
if (!successUrl) throw new Error("Missing ENCOUNTER_SUCCESS_URL");
const cancelUrl = Deno.env.get("ENCOUNTER_CANCEL_URL");
if (!cancelUrl) throw new Error("Missing ENCOUNTER_CANCEL_URL");
const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" } });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  try {
    const token = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
    if (!token) return Response.json({ error: "Authentication required" }, { status: 401 });
    const authClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
    const { data, error } = await authClient.auth.getUser(token);
    if (error || !data.user) return Response.json({ error: "Invalid session" }, { status: 401 });
    const user = data.user;

    const { data: current } = await admin.from("encounter_subscriptions")
      .select("stripe_customer_id,plan,status").eq("user_id", user.id).maybeSingle();
    if (current?.plan === "premium" && current.status === "active") {
      return Response.json({ error: "Premium is already active. Use the billing portal." }, { status: 409 });
    }

    const params: Stripe.Checkout.SessionCreateParams = {
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      client_reference_id: user.id,
      success_url: successUrl,
      cancel_url: cancelUrl,
      subscription_data: { metadata: { supabase_user_id: user.id, product: "sspace_rencontre" } },
      metadata: { supabase_user_id: user.id, product: "sspace_rencontre" },
      allow_promotion_codes: true,
    };
    if (current?.stripe_customer_id) params.customer = current.stripe_customer_id;
    else if (user.email) params.customer_email = user.email;
    const session = await stripe.checkout.sessions.create(params);
    return Response.json({ url: session.url });
  } catch (error) {
    console.error("Encounter checkout error:", error);
    return Response.json({ error: "Unable to start checkout" }, { status: 500 });
  }
});
