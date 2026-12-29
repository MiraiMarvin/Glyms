# Glyms — Normes du projet

Glyms est un SaaS B2B d'organisation d'événements d'entreprise (préférences, votes, propositions de lieux). Il manipule des données personnelles de salariés et des paiements.

Ce fichier est la référence unique pour toute personne et tout agent IA qui contribue. En cas de conflit entre deux règles, la section au plus petit numéro l'emporte.

## 1. Interdits absolus

- Aucun push direct sur `main` ou `dev`. Tout passe par une pull request.
- Aucun agent IA ne fusionne une PR, ne contourne une protection de branche, ni ne commit ou push sans demande explicite.
- Aucun secret dans le dépôt, y compris en valeur de repli : jamais de `process.env.X || "valeur"` pour un secret. Une variable manquante doit faire échouer l'application.
- Aucune donnée réelle (client, salarié, export de base) dans le code, les tests, les logs ou les PR.
- Aucune commande contre la base de production depuis un poste de développement.
- Une faille de sécurité se signale en privé au responsable du projet, jamais dans une issue ou une PR publique.

## 2. Branches et environnements

| Branche | Rôle | Environnement | Qui fusionne |
| --- | --- | --- | --- |
| `main` | Production, pas encore en ligne | Futur projet Vercel dédié, base et clés de production | Responsable du projet uniquement |
| `dev` | Preprod | Projet Vercel `glyms` (`glyms-preprod.vercel.app`), base Supabase preprod, Stripe en mode test | Après une approbation |
| `type/sujet` | Travail en cours | Local | Libre |

Parcours d'un changement :

1. Partir de `dev` à jour : `git switch dev && git pull && git switch -c feat/mon-sujet`.
2. Ouvrir une PR vers `dev`. Une PR = un sujet.
3. Une fois `dev` validée, ouvrir une PR `dev` → `main`. Elle exige l'accord du responsable du projet.

Correctif urgent : branche `hotfix/sujet` depuis `main`, PR vers `main`, puis report immédiat dans `dev`.

Toute fusion dans `dev` redéploie la preprod. En local, `.env.local` pointe sur la base preprod : une modification faite en local s'y voit aussi.

La preprod est le déploiement « Production » de son projet Vercel : `NODE_ENV` et `VERCEL_ENV` y valent tous deux `production`. Aucun des deux ne distingue la preprod de la future production.

## 3. Sécurité

### Routes API

Le middleware ne couvre pas `/api`. Chaque route se protège elle-même, dans cet ordre :

1. **Authentifier** avec `requireAuthUser` de `lib/server-auth.ts`.
2. **Autoriser** l'accès à la ressource avec `lib/event-access.ts` (créateur, participant) ou `lib/company-access.ts` (même entreprise).
3. **Valider** les entrées.
4. **Exécuter**, puis renvoyer uniquement les champs utiles.

```ts
const auth = await requireAuthUser(request);
if (!auth.ok) {
  return NextResponse.json({ error: auth.error }, { status: auth.status });
}

const access = await assertEventCreator(eventId, auth.userId.toString());
if (!access.ok) {
  return NextResponse.json({ error: "Accès refusé" }, { status: access.status });
}
```

- L'identité vient de la session. Un `userId` ou `companyId` reçu du client n'est jamais une preuve d'identité.
- Le rôle `ADMIN` vaut pour une seule entreprise : toujours vérifier aussi l'entreprise.
- Une route volontairement publique doit être justifiée dans la PR.
- Une route de cron refuse toute requête sans `Authorization: Bearer <CRON_SECRET>`, y compris quand l'en-tête est absent. Vercel Cron appelle en `GET`.

### Données

- Prisma : `select` explicite sur `User`. Ne jamais faire `include: { users: true }`, qui embarque le hash du mot de passe.
- Ne pas renvoyer `error.message` au client. Le détail reste dans les logs serveur, sans donnée personnelle ni jeton.
- Une variable `NEXT_PUBLIC_*` est publique. `SUPABASE_SERVICE_ROLE_KEY` ne s'utilise que côté serveur.
- Paiement : la source de vérité est le webhook Stripe signé. Un traitement qui échoue renvoie une erreur 5xx pour que Stripe le rejoue.
- Toute nouvelle donnée personnelle ou tout nouveau sous-traitant est signalé dans la PR, pour mise à jour de la politique de confidentialité.

## 4. Architecture

Next.js (App Router), React, TypeScript strict, Tailwind CSS 4, Prisma, PostgreSQL et Storage Supabase, Stripe, Brevo, Google Places, Vercel.

| Dossier | Contenu |
| --- | --- |
| `app/` | Pages et layouts |
| `app/api/` | Routes API |
| `components/ui/` | Composants génériques |
| `components/forms/`, `components/event/`, `components/layout/` | Composants métier |
| `context/` | Contextes React (`UserContext`, `ToastContext`) |
| `hooks/` | Hooks partagés |
| `lib/` | Logique serveur et utilitaires |
| `prisma/schema.prisma` | Modèle de données |
| `supabase/migrations/` | Migrations SQL |

- Client Prisma : importer `prisma` depuis `@/lib/prisma`, jamais en créer un autre.
- Changement de schéma : modifier `prisma/schema.prisma` **et** ajouter `supabase/migrations/<horodatage>_<sujet>.sql` dans la même PR. Aucune modification manuelle de la base.
- Cache HTTP : utiliser `lib/cache-utils.ts` et suivre [CACHE_STRATEGY.md](CACHE_STRATEGY.md). Jamais de cache `public` sur une donnée d'utilisateur ou d'entreprise.

## 5. Code

- Chercher un composant, un hook ou un utilitaire existant avant d'en créer un.
- Faire le plus petit changement qui répond au besoin. Pas de refactorisation hors sujet : la signaler dans la PR.
- Aucune dépendance ajoutée sans accord préalable.
- Identifiants en anglais, textes d'interface en français.
- Pas de `any`, de `@ts-ignore` ni de règle ESLint désactivée pour faire passer le code.
- Composants fonctionnels et hooks uniquement. Imports avec l'alias `@/`.
- Styles : classes Tailwind et variables de `app/globals.css` (`var(--color-main)`, `text-h1`, `text-body-small`). Pas de couleur en dur.
- Erreurs d'API : `{ error: "message en français" }` avec le code HTTP exact.
- Identifiants `BigInt` : les convertir en `string` avant de les renvoyer en JSON.
- Pas de commentaire qui paraphrase le code. Le pourquoi d'un choix va dans la description de la PR.

## 6. Tests et vérifications

À lancer avant d'ouvrir une PR :

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

- Un changement n'ajoute aucune erreur à celles déjà présentes sur `dev`. Un échec préexistant est signalé, jamais masqué.
- Les tests vivent dans `__tests__/`, avec la même arborescence que le code testé.
- Une route API nouvelle ou modifiée est testée dans cet ordre : non authentifié (401), accès interdit (403), entrée invalide (400), ressource absente ou conflit (404, 409), succès.
- Un bug corrigé s'accompagne d'un test qui échouait avant le correctif.

## 7. Commits et pull requests

- Commit : `type(scope): sujet`, sur une seule ligne. Types : `feat`, `fix`, `refactor`, `style`, `test`, `docs`, `chore`.
- Branche : `type/sujet-court`, par exemple `fix/reset-password`.
- Pas d'attribution à une IA dans les commits ni les PR.
- La description de PR indique le problème, la solution, la façon de tester et, s'il y a lieu, les migrations et variables d'environnement à ajouter.
- L'auteur relit et comprend tout son diff, y compris le code généré par une IA.
