# SSPACE RENCONTRE — V194.1

## Livrables
- Le paquet intégré à l'archive V194.1 est fourni séparément sous le nom `SSPACE-V194.1-RENCONTRE-FREEMIUM.zip`. Il ajoute le menu et la page Rencontre directement dans le `index.html` V194, avec `sspace-rencontre.js` et `sspace-rencontre.css`. Il réutilise le client Supabase et la session SSPACE existants.
- Cette branche GitHub conserve la migration SQL additive, les Edge Functions Stripe et un adaptateur React de référence. L'archive V194 de 27 MB n'est pas ajoutée au dépôt pour éviter de pousser une archive binaire volumineuse dans Git.

## Fonctionnalités
- Profil Rencontre distinct (18+ par auto-déclaration), intentions hybrides, bio, intérêts, ville/région.
- Découverte, likes, Super Likes Premium, matchs réciproques et chat associé au match.
- Activités locales, inscriptions, blocage et signalements.
- Freemium : quota gratuit de 15 likes/24 h; Super Likes et likes entrants Premium.
- Stripe Checkout, portail client et webhook signé pour synchroniser l'abonnement.

## Migration
`supabase/migrations/202612110001_sspace_rencontre.sql` est additive. Elle ne modifie pas les tables Social/Messenger existantes. Elle crée des tables `encounter_*`, RLS et des RPC sécurisées. Appliquer d'abord sur une branche Supabase de test, puis vérifier les politiques avec deux comptes. Ne pas l'exécuter sur la production avant validation.

## Edge Functions et secrets
Déployer :
- `encounter-create-checkout`
- `encounter-customer-portal`
- `encounter-stripe-webhook`

Secrets requis : `STRIPE_SECRET_KEY`, `STRIPE_ENCOUNTER_PRICE_ID` (prix récurrent CAD), `STRIPE_ENCOUNTER_WEBHOOK_SECRET`, `ENCOUNTER_SUCCESS_URL`, `ENCOUNTER_CANCEL_URL`, `ENCOUNTER_BILLING_RETURN_URL`. Utiliser les secrets Supabase serveur fournis par le projet. Ne jamais exposer `SUPABASE_SERVICE_ROLE_KEY` au navigateur.

Événements Stripe : `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`.

## Limites avant lancement public
1. L'auto-déclaration 18+ ne remplace pas une assurance d'âge indépendante.
2. Le chat Rencontre est isolé de Messenger pour ne pas contourner les politiques existantes qui exigent une amitié acceptée. Une unification de boîte de réception exige un audit Messenger séparé.
3. La version V194 utilise ville/région déclarées, pas une distance GPS exacte.
4. Les photos utilisent une URL HTTPS; configurer un bucket Storage privé avant le téléversement direct.
5. Configurer modération humaine, procédures de signalement et vérification des profils.
6. Déployer les Edge Functions, configurer Stripe CAD et tester les parcours complets sur une Preview.

## Contrôles sur l'archive V194.1
- 99 blocs JavaScript inline vérifiés sans erreur de syntaxe.
- Module JS vérifié par `node --check`.
- 955 identifiants HTML vérifiés, aucun doublon.
- CSS Rencontre : aucune erreur de parse.
- ZIP vérifié sans erreur de compression.
- Aucun changement de production ni migration appliquée à la base active.

## Branche
`feature/sspace-rencontre-complete`
