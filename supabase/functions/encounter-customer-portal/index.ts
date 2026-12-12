import Stripe from "https://esm.sh/stripe@17.7.0?target=denonext";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY");
if (!stripeSecret) throw new Error("Missing STRIPE_SECRET_KEY");
const stripe = new Stripe(stripeSecret, { httpClient: Stripe.createFetchHttpClient() });
const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const returnUrl = Deno.env.get("ENCOUNTER_BILLING_RETURN_URL");
if (!returnUrl) throw new Error("Missing ENCOUNTER_BILLING_RETURN_URL");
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
    const { data: row } = await admin.from("encounter_subscriptions")
      .select("stripe_customer_id").eq("user_id", data.user.id).maybeSingle();
    if (!row?.stripe_customer_id) return Response.json({ error: "No billing customer found" }, { status: 404 });
    const session = await stripe.billingPortal.sessions.create({
      customer: row.stripe_customer_id,
      return_url: returnUrl,
    });
    return Response.json({ url: session.url });
  } catch (error) {
    console.error("Encounter billing portal error:", error);
    return Response.json({ error: "Unable to open billing portal" }, { status: 500 });
  }
});
