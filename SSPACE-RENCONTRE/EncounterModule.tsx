"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import "./encounter.css";

type Profile = {
  user_id: string; display_name: string; age: number; bio: string;
  intent: string[]; interests: string[]; city: string; region: string;
  country: string; avatar_url: string | null; visible: boolean;
  verification_status: string;
};
type Match = { id: string; user_a: string; user_b: string; created_at: string };
type ChatMessage = { id: string; match_id: string; sender_id: string; body: string; created_at: string };
type EventItem = { id: string; owner_id: string; title: string; description: string; city: string; region: string; starts_at: string; ends_at: string; capacity: number | null };\ntype IncomingLike = { from_user_id: string; like_type: string; created_at: string };

const INTENTS = [
  ["dating", "Rencontres amoureuses"], ["friendship", "Amitié"],
  ["activities", "Sorties et activités"], ["networking", "Nouvelles connaissances"],
] as const;

export default function EncounterModule({ supabase, userId }: { supabase: SupabaseClient; userId: string }) {
  const [tab, setTab] = useState<"discover" | "likes" | "matches" | "events" | "profile">("discover");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [preferences, setPreferences] = useState({ age_min: 25, age_max: 45, max_distance_km: 50, intents: ["dating"], show_region: true });
  const [candidates, setCandidates] = useState<Profile[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [people, setPeople] = useState<Record<string, Profile>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeMatch, setActiveMatch] = useState<string | null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);\n  const [incomingLikes, setIncomingLikes] = useState<IncomingLike[]>([]);\n  const [premium, setPremium] = useState(false);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [profileForm, setProfileForm] = useState({ display_name: "", age: "30", bio: "", city: "", region: "Bas-Saint-Laurent", intent: ["dating"], interests: "", avatar_url: "" });
  const [eventForm, setEventForm] = useState({ title: "", description: "", city: "", region: "Bas-Saint-Laurent", starts_at: "" });

  const loadCore = useCallback(async () => {
    const [p, pref, m, e, sub] = await Promise.all([
      supabase.from("encounter_profiles").select("*").eq("user_id", userId).maybeSingle(),
      supabase.from("encounter_preferences").select("*").eq("user_id", userId).maybeSingle(),
      supabase.from("encounter_matches").select("*").or(`user_a.eq.${userId},user_b.eq.${userId}`).order("created_at", { ascending: false }),
      supabase.from("encounter_events").select("*").eq("status", "published").gte("starts_at", new Date().toISOString()).order("starts_at").limit(30),
    ]);
    if (p.error) setNotice(p.error.message);
    if (p.data) {
      const row = p.data as Profile; setProfile(row);
      setProfileForm({ display_name: row.display_name, age: String(row.age), bio: row.bio, city: row.city, region: row.region, intent: row.intent, interests: (row.interests || []).join(", "), avatar_url: row.avatar_url || "" });
    }
    if (pref.data) setPreferences({ age_min: pref.data.age_min, age_max: pref.data.age_max, max_distance_km: pref.data.max_distance_km, intents: pref.data.intents, show_region: pref.data.show_region });
    if (m.data) {
      const list = m.data as Match[]; setMatches(list);
      const ids = [...new Set(list.map(x => x.user_a === userId ? x.user_b : x.user_a))];
      if (ids.length) {
        const found = await supabase.from("encounter_profiles").select("*").in("user_id", ids);
        if (found.data) setPeople(Object.fromEntries((found.data as Profile[]).map(x => [x.user_id, x])));
      }
    }
    if (e.data) setEvents(e.data as EventItem[]);\n    setPremium(!!sub.data && sub.data.plan === "premium" && sub.data.status === "active" && (!sub.data.current_period_end || new Date(sub.data.current_period_end) > new Date()));
  }, [supabase, userId]);

  const loadCandidates = useCallback(async () => {
    const blocked = await supabase.from("encounter_blocks").select("blocked_id").eq("blocker_id", userId);
    const blockedIds = (blocked.data || []).map(x => x.blocked_id);
    let query = supabase.from("encounter_profiles").select("*").eq("visible", true)
      .neq("user_id", userId).gte("age", preferences.age_min).lte("age", preferences.age_max)
      .overlaps("intent", preferences.intents).order("updated_at", { ascending: false }).limit(40);
    if (blockedIds.length) query = query.not("user_id", "in", `(${blockedIds.join(",")})`);
    const result = await query;
    if (result.error) setNotice(result.error.message);
    else setCandidates((result.data || []) as Profile[]);
  }, [supabase, userId, preferences]);

  useEffect(() => { void loadCore(); }, [loadCore]);
  useEffect(() => { if (profile?.visible) void loadCandidates(); }, [profile?.visible, loadCandidates]);
  useEffect(() => {
    if (!activeMatch) { setMessages([]); return; }
    let alive = true;
    const load = async () => {
      const result = await supabase.from("encounter_messages").select("*").eq("match_id", activeMatch).order("created_at").limit(100);
      if (alive && result.data) setMessages(result.data as ChatMessage[]);
    };
    void load();
    const channel = supabase.channel(`encounter-chat-${activeMatch}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "encounter_messages", filter: `match_id=eq.${activeMatch}` }, payload => {
        const next = payload.new as ChatMessage;
        setMessages(old => old.some(x => x.id === next.id) ? old : [...old, next]);
      }).subscribe();
    return () => { alive = false; void supabase.removeChannel(channel); };
  }, [supabase, activeMatch]);

  const loadIncomingLikes = async () => {
    const result = await supabase.rpc("encounter_get_incoming_likes");
    if (result.error) { setNotice(result.error.message); return; }
    const likes = (result.data || []) as IncomingLike[];
    setIncomingLikes(likes);
    const ids = likes.map(x => x.from_user_id);
    if (ids.length) {
      const found = await supabase.from("encounter_profiles").select("*").in("user_id", ids);
      if (found.data) setPeople(old => ({ ...old, ...Object.fromEntries((found.data as Profile[]).map(x => [x.user_id, x])) }));
    }
  };

  const startPremiumCheckout = async () => {
    setBusy(true);
    const result = await supabase.functions.invoke("encounter-create-checkout", { body: {} });
    setBusy(false);
    if (result.error) { setNotice(result.error.message); return; }
    if (result.data?.url) window.location.assign(result.data.url);
    else setNotice("Lien de paiement indisponible.");
  };

  const openBillingPortal = async () => {
    setBusy(true);
    const result = await supabase.functions.invoke("encounter-customer-portal", { body: {} });
    setBusy(false);
    if (result.error) { setNotice(result.error.message); return; }
    if (result.data?.url) window.location.assign(result.data.url);
    else setNotice("Portail de facturation indisponible.");
  };

  const saveProfile = async () => {
    if (Number(profileForm.age) < 18) { setNotice("SSPACE RENCONTRE est réservé aux adultes de 18 ans et plus."); return; }
    if (!profileForm.display_name.trim()) { setNotice("Entre un nom d'affichage."); return; }
    setBusy(true); setNotice("");
    const payload = {
      user_id: userId, display_name: profileForm.display_name.trim(), age: Number(profileForm.age),
      bio: profileForm.bio, city: profileForm.city, region: profileForm.region, country: "Canada",
      intent: profileForm.intent, interests: profileForm.interests.split(",").map(x => x.trim()).filter(Boolean).slice(0, 30),
      avatar_url: profileForm.avatar_url || null, adult_confirmed_at: new Date().toISOString(),
      visible: profile?.visible ?? false, updated_at: new Date().toISOString(),
    };
    const result = await supabase.from("encounter_profiles").upsert(payload);
    setBusy(false); setNotice(result.error?.message || "Profil enregistré.");
    if (!result.error) await loadCore();
  };

  const savePreferences = async () => {
    setBusy(true);
    const result = await supabase.from("encounter_preferences").upsert({ user_id: userId, ...preferences, updated_at: new Date().toISOString() });
    setBusy(false); setNotice(result.error?.message || "Préférences enregistrées."); if (!result.error) await loadCandidates();
  };

  const setVisibility = async (visible: boolean) => {
    if (!profile) return;
    const result = await supabase.from("encounter_profiles").update({ visible, updated_at: new Date().toISOString() }).eq("user_id", userId);
    if (result.error) setNotice(result.error.message); else { setProfile({ ...profile, visible }); setNotice(visible ? "Ton profil est maintenant visible." : "Ton profil est masqué."); }
  };

  const sendLike = async (target: Profile, kind: "like" | "super_like" = "like") => {
    setBusy(true); setNotice("");
    const result = await supabase.rpc("encounter_send_like", { p_target_user_id: target.user_id, p_like_type: kind });
    setBusy(false);
    if (result.error) { setNotice(result.error.message); return; }
    setCandidates(old => old.filter(x => x.user_id !== target.user_id));
    if (result.data) { setNotice(`Nouveau match avec ${target.display_name} !`); await loadCore(); setTab("matches"); }
    else setNotice(`Like envoyé à ${target.display_name}.`);
  };

  const sendMessage = async () => {
    if (!activeMatch || !draft.trim()) return;
    const body = draft.trim(); setDraft("");
    const result = await supabase.from("encounter_messages").insert({ match_id: activeMatch, sender_id: userId, body });
    if (result.error) { setDraft(body); setNotice(result.error.message); }
  };

  const blockUser = async (targetId: string) => {
    const result = await supabase.from("encounter_blocks").insert({ blocker_id: userId, blocked_id: targetId });
    if (result.error) setNotice(result.error.message);
    else { setCandidates(old => old.filter(x => x.user_id !== targetId)); setNotice("Profil bloqué."); await loadCore(); }
  };

  const reportUser = async (targetId: string) => {
    const reason = window.prompt("Motif : fake_profile, harassment, spam, underage, inappropriate_content ou other", "other");
    if (!reason) return;
    const allowed = ["fake_profile","harassment","spam","underage","inappropriate_content","other"];
    const result = await supabase.from("encounter_reports").insert({ reporter_id: userId, reported_user_id: targetId, reason: allowed.includes(reason) ? reason : "other" });
    setNotice(result.error?.message || "Signalement transmis à la modération.");
  };

  const createEvent = async () => {
    if (!eventForm.title.trim() || !eventForm.starts_at) { setNotice("Ajoute un titre et une date."); return; }
    const start = new Date(eventForm.starts_at);
    const result = await supabase.from("encounter_events").insert({
      owner_id: userId, ...eventForm, starts_at: start.toISOString(),
      ends_at: new Date(start.getTime() + 2 * 60 * 60 * 1000).toISOString(), status: "published",
    });
    setNotice(result.error?.message || "Activité publiée.");
    if (!result.error) { setEventForm({ title: "", description: "", city: "", region: "Bas-Saint-Laurent", starts_at: "" }); await loadCore(); }
  };

  const activePersonId = useMemo(() => {
    const m = matches.find(x => x.id === activeMatch);
    return m ? (m.user_a === userId ? m.user_b : m.user_a) : null;
  }, [matches, activeMatch, userId]);

  if (!profile) return (
    <main className="encounter-shell">
      <header className="encounter-header"><span className="encounter-mark">SS</span><div><strong>SSPACE RENCONTRE</strong><small>Ton espace de nouvelles connexions</small></div></header>
      <section className="encounter-panel encounter-onboarding">
        <span className="encounter-kicker">ESPACE ADULTE · 18+</span><h1>Crée ton profil Rencontre</h1>
        <p>Utilise ton compte SSPACE existant. Ton profil social reste distinct de ton profil Rencontre.</p>
        <label>Nom affiché<input value={profileForm.display_name} onChange={e => setProfileForm({ ...profileForm, display_name: e.target.value })} maxLength={60} /></label>
        <label>Âge (18 ans minimum)<input type="number" min="18" max="99" value={profileForm.age} onChange={e => setProfileForm({ ...profileForm, age: e.target.value })} /></label>
        <label>Je recherche<select multiple value={profileForm.intent} onChange={e => setProfileForm({ ...profileForm, intent: Array.from(e.target.selectedOptions).map(x => x.value) })}>{INTENTS.map(x => <option key={x[0]} value={x[0]}>{x[1]}</option>)}</select></label>
        <label>Biographie<textarea value={profileForm.bio} onChange={e => setProfileForm({ ...profileForm, bio: e.target.value })} maxLength={1200} /></label>
        <label>Ville<input value={profileForm.city} onChange={e => setProfileForm({ ...profileForm, city: e.target.value })} /></label>
        <label>Région<input value={profileForm.region} onChange={e => setProfileForm({ ...profileForm, region: e.target.value })} /></label>
        <label>Passions séparées par des virgules<input value={profileForm.interests} onChange={e => setProfileForm({ ...profileForm, interests: e.target.value })} /></label>
        <label>URL HTTPS de ta photo (facultatif)<input value={profileForm.avatar_url} onChange={e => setProfileForm({ ...profileForm, avatar_url: e.target.value })} /></label>
        <p className="encounter-legal">En continuant, tu confirmes avoir au moins 18 ans et acceptes les règles de sécurité et de respect de SSPACE RENCONTRE.</p>
        <button className="encounter-primary" disabled={busy} onClick={() => void saveProfile()}>{busy ? "Enregistrement…" : "Créer mon profil"}</button>
        {notice && <p className="encounter-notice">{notice}</p>}
      </section>
    </main>
  );

  return (
    <main className="encounter-shell">
      <header className="encounter-header">
        <span className="encounter-mark">SS</span><div><strong>SSPACE RENCONTRE</strong><small>Des connexions qui commencent ici</small></div>
        <span className="encounter-pill">FREEMIUM</span>
      </header>
      <nav className="encounter-tabs">
        {([["discover","Découvrir"],["likes","J'aime"],["matches","Matchs"],["events","Activités"],["profile","Mon profil"]] as const).map(([key,label]) =>
          <button key={key} className={tab === key ? "active" : ""} onClick={() => setTab(key)}>{label}</button>)}
      </nav>
      {notice && <div className="encounter-notice" role="status">{notice}<button onClick={() => setNotice("")}>×</button></div>}

      {tab === "discover" && <section className="encounter-content"><div className="encounter-title-row"><div><span className="encounter-kicker">DÉCOUVERTE</span><h1>Des profils à découvrir</h1></div><button className="encounter-ghost" onClick={() => void loadCandidates()}>Actualiser</button></div>
        {!profile.visible && <div className="encounter-callout">Ton profil est masqué. Active sa visibilité dans « Mon profil » pour apparaître dans les découvertes.</div>}
        <div className="encounter-grid">{candidates.map(person => <article className="encounter-card" key={person.user_id}>
          <div className="encounter-avatar">{person.avatar_url ? <img src={person.avatar_url} alt="" /> : <span>{person.display_name.slice(0,1).toUpperCase()}</span>}<span className="encounter-age">{person.age}</span></div>
          <div className="encounter-card-body"><div className="encounter-title-row"><h2>{person.display_name}</h2>{person.verification_status === "verified" && <span title="Profil vérifié">✓</span>}</div>
            <p className="encounter-location">{person.city}{person.region ? `, ${person.region}` : ""}</p><p>{person.bio || "Ce membre n'a pas encore ajouté de biographie."}</p>
            <div className="encounter-tags">{person.intent.map(x => <span key={x}>{INTENTS.find(i => i[0] === x)?.[1] || x}</span>)}{(person.interests || []).slice(0,4).map(x => <span key={x}>{x}</span>)}</div>
            <div className="encounter-actions"><button className="encounter-primary" disabled={busy || !profile.visible} onClick={() => void sendLike(person)}>J'aime</button><button className="encounter-secondary" disabled={busy || !profile.visible} onClick={() => void sendLike(person,"super_like")}>Super Like</button></div>
            <div className="encounter-safety"><button onClick={() => void blockUser(person.user_id)}>Bloquer</button><button onClick={() => void reportUser(person.user_id)}>Signaler</button></div>
          </div></article>)}</div>
          {candidates.length === 0 && <div className="encounter-empty">Aucun profil correspondant pour le moment. Essaie d'élargir tes préférences.</div>}
      </section>}

      {tab === "likes" && <section className="encounter-content"><h1>Les intérêts reçus</h1><div className="encounter-callout">La liste « Qui m'aime » sera activée avec l'offre Premium après branchement du contrôle d'accès serveur. Les likes entrants restent privés jusqu'à cette étape.</div></section>}

      {tab === "matches" && <section className="encounter-content"><h1>Mes matchs</h1><div className="encounter-match-layout"><div className="encounter-match-list">{matches.map(m => { const id = m.user_a === userId ? m.user_b : m.user_a; const p = people[id]; return <button key={m.id} className={activeMatch === m.id ? "selected" : ""} onClick={() => setActiveMatch(m.id)}><span className="encounter-mini-avatar">{p?.display_name?.slice(0,1) || "?"}</span><span>{p?.display_name || "Membre SSPACE"}</span></button>; })}{matches.length === 0 && <p className="encounter-empty">Tes matchs apparaîtront ici après un intérêt réciproque.</p>}</div>
        <div className="encounter-chat">{activeMatch ? <><h2>Conversation avec {activePersonId ? people[activePersonId]?.display_name : "ton match"}</h2><div className="encounter-chat-messages">{messages.map(msg => <div key={msg.id} className={msg.sender_id === userId ? "mine" : "theirs"}>{msg.body}<small>{new Date(msg.created_at).toLocaleString("fr-CA")}</small></div>)}</div><form onSubmit={e => { e.preventDefault(); void sendMessage(); }}><input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Écris un message…" maxLength={4000}/><button className="encounter-primary">Envoyer</button></form></> : <div className="encounter-empty">Sélectionne un match pour commencer à discuter.</div>}</div></div></section>}

      {tab === "events" && <section className="encounter-content"><h1>Activités et sorties</h1><div className="encounter-panel"><h2>Créer une activité</h2><div className="encounter-form-grid"><label>Titre<input value={eventForm.title} onChange={e => setEventForm({ ...eventForm, title: e.target.value })}/></label><label>Ville<input value={eventForm.city} onChange={e => setEventForm({ ...eventForm, city: e.target.value })}/></label><label>Date et heure<input type="datetime-local" value={eventForm.starts_at} onChange={e => setEventForm({ ...eventForm, starts_at: e.target.value })}/></label><label>Description<textarea value={eventForm.description} onChange={e => setEventForm({ ...eventForm, description: e.target.value })}/></label></div><button className="encounter-primary" onClick={() => void createEvent()}>Publier l'activité</button></div><div className="encounter-event-grid">{events.map(ev => <article className="encounter-panel" key={ev.id}><span className="encounter-kicker">{new Date(ev.starts_at).toLocaleString("fr-CA")}</span><h2>{ev.title}</h2><p>{ev.description}</p><p className="encounter-location">{ev.city}{ev.region ? `, ${ev.region}` : ""}</p><button className="encounter-secondary" onClick={async () => { const r = await supabase.from("encounter_event_members").upsert({ event_id: ev.id, user_id: userId, status: "going" }); setNotice(r.error?.message || "Inscription confirmée."); }}>Participer</button></article>)}</div>{events.length === 0 && <div className="encounter-empty">Aucune activité annoncée pour le moment.</div>}</section>}

      {tab === "profile" && <section className="encounter-content"><h1>Mon profil et mes paramètres</h1><div className="encounter-panel"><h2>Visibilité</h2><p>Tu peux masquer ton profil sans supprimer ton compte.</p><label className="encounter-switch"><input type="checkbox" checked={profile.visible} onChange={e => void setVisibility(e.target.checked)}/>Afficher mon profil dans les découvertes</label></div>
        <div className="encounter-panel"><h2>Modifier mon profil</h2><div className="encounter-form-grid">
          <label>Nom affiché<input value={profileForm.display_name} onChange={e => setProfileForm({ ...profileForm, display_name: e.target.value })}/></label>
          <label>Âge<input type="number" min="18" max="99" value={profileForm.age} onChange={e => setProfileForm({ ...profileForm, age: e.target.value })}/></label>
          <label>Ville<input value={profileForm.city} onChange={e => setProfileForm({ ...profileForm, city: e.target.value })}/></label>
          <label>Région<input value={profileForm.region} onChange={e => setProfileForm({ ...profileForm, region: e.target.value })}/></label>
          <label>Biographie<textarea value={profileForm.bio} onChange={e => setProfileForm({ ...profileForm, bio: e.target.value })}/></label>
          <label>Passions<input value={profileForm.interests} onChange={e => setProfileForm({ ...profileForm, interests: e.target.value })}/></label>
        </div><button className="encounter-primary" disabled={busy} onClick={() => void saveProfile()}>Enregistrer le profil</button></div>
        <div className="encounter-panel"><h2>Filtres de découverte</h2><div className="encounter-form-grid">
          <label>Âge minimum<input type="number" min="18" max="99" value={preferences.age_min} onChange={e => setPreferences({ ...preferences, age_min: Number(e.target.value) })}/></label>
          <label>Âge maximum<input type="number" min="18" max="99" value={preferences.age_max} onChange={e => setPreferences({ ...preferences, age_max: Number(e.target.value) })}/></label>
          <label>Distance maximale (km)<input type="number" min="1" max="500" value={preferences.max_distance_km} onChange={e => setPreferences({ ...preferences, max_distance_km: Number(e.target.value) })}/></label>
          <label>Intentions<select multiple value={preferences.intents} onChange={e => setPreferences({ ...preferences, intents: Array.from(e.target.selectedOptions).map(x => x.value) })}>{INTENTS.map(x => <option key={x[0]} value={x[0]}>{x[1]}</option>)}</select></label>
        </div><label className="encounter-switch"><input type="checkbox" checked={preferences.show_region} onChange={e => setPreferences({ ...preferences, show_region: e.target.checked })}/>Afficher ma région</label><button className="encounter-primary" onClick={() => void savePreferences()}>Enregistrer les filtres</button></div>
        <div className="encounter-panel"><h2>Abonnement</h2><p>{premium ? "Ton abonnement Premium est actif." : "Les fonctions Premium sont attribuées après validation Stripe côté serveur."}</p><span className="encounter-pill">{premium ? "PREMIUM ACTIF" : "GRATUIT"}</span><div className="encounter-actions" style={{marginTop:14}}><button className="encounter-primary" disabled={busy} onClick={() => void startPremiumCheckout()}>Passer à Premium</button><button className="encounter-secondary" disabled={busy} onClick={() => void openBillingPortal()}>Gérer mon abonnement</button></div></div>
      </section>}
      <footer className="encounter-footer">SSPACE RENCONTRE · 18+ · Respect, consentement et sécurité.</footer>
    </main>
  );
}
