# CRM Glaura — fonctionnement et mise en service

## Espaces et confidentialité

- **Aujourd’hui** présente les prochaines tâches, les retards et les salons. Les administrateurs voient aussi le stock non attribué. Le compteur Instagram n’apparaît que pour le propriétaire de la messagerie.
- **Prospection** conserve la base existante, paginée par 50 lignes. Recherche, zone, responsable, statut et comptes Instagram à confirmer sont filtrables. L’administrateur attribue une sélection avec une action et une échéance. Les commerciaux voient seulement leurs prospects, y compris les anciennes attributions par tournée.
- **Mes tâches** conserve les actions jusqu’à leur clôture, avec un résultat obligatoire. Les rappels existants restent visibles. Les tournées anciennes inachevées restent accessibles.
- **Salons et suivi** conserve les fiches et l’historique existants. Le tableau est la vue par défaut ; les fiches restent disponibles. Les listes sont paginées.
- **Provenance** affiche la source de découverte du prospect converti et son lien, ou le libellé de source enregistré sur le salon. Un import Airtable reste indiqué séparément du canal d’acquisition. Aucun canal n’est déduit du simple renseignement d’un compte Instagram ou d’un logiciel de réservation.
- **Équipe et accès** permet d’autoriser des comptes Google, de désactiver un membre et de transférer son travail ouvert. Les activités historiques conservent leur auteur. Le contrôle de membre actif et du rôle est refait pour chaque session.
- **Messagerie Instagram** est réservée à un seul compte administrateur, défini ci-dessous. Les autres administrateurs et commerciaux ne peuvent pas accéder à ses pages ou actions. Les tâches ne donnent accès qu’au contexte explicitement saisi par l’administrateur ; elles n’exposent ni messages ni référence privée de conversation.

Les utilisateurs historiques ne sont pas automatiquement approuvés du seul fait de leur présence dans la base : Google nécessite l’adresse dans `ALLOWED_GOOGLE_EMAILS` ou une autorisation explicite dans l’administration. Un compte désactivé est refusé dans tous les cas. La liste réelle des anciens collaborateurs doit être vérifiée par l’administrateur : cette modification ne désactive nominativement personne.

## Déploiement

1. Sauvegarder la base selon la procédure habituelle du serveur.
2. Utiliser la nouvelle image pour exécuter `npx prisma migrate deploy` **avant** de démarrer la nouvelle application et ses services. La migration ajoute des tables et colonnes ; elle ne supprime aucun prospect ou salon. Elle reprend les propriétaires et crée une tâche pour chaque prospect encore en tournée attribuée.
3. Démarrer l’application et le nouveau service `prospection-worker` défini dans `docker-compose.yml`, en plus des services existants. `npm run prospect:jobs` traite la file une fois ; `npm run prospect:worker` la surveille en continu.
4. Vérifier les connexions administrateur/commercial et désactiver les anciens membres dans **Équipe et accès**. Retirer aussi leurs adresses de la configuration initiale `ALLOWED_GOOGLE_EMAILS`, puis réattribuer leur travail.
5. Configurer Meta et vérifier un vrai message entrant et une réponse avant d’utiliser la messagerie au quotidien.

Les tests et la compilation locale ne valident pas les permissions Meta du compte de production. Aucune migration, collecte payante, réponse Instagram ou modification de membre n’est exécutée sur la production par les tests.

## Collectes et enrichissements

Les traitements sont mis en file depuis **Prospection → Collecte et enrichissement** et exécutés hors des requêtes web. Une interruption du service rend le traitement en échec après expiration de son signal de vie ; les résultats déjà enregistrés sont conservés.

- **Collecte Google** : `GOOGLE_PLACES_KEY`, avec Places API (New) Text Search activée. Saisir un métier ou une recherche et choisir la zone. Seuls les résultats dont le code postal correspond à la zone sont importés. Limite de 200 résultats par lancement, sans demande de notes ou de nombre d’avis. Les appels peuvent être facturés par Google selon la configuration du projet.
- **Annuaires** : réutilise les collecteurs Planity, Treatwell, Booksy et Fresha et leurs seuils existants. La limite de résultats Google/Instagram du formulaire ne limite pas un parcours d’annuaire. Les pages sont bornées par `PROSPECT_MAX_PAGES`.
- **Enrichissement Google** : retrouve le profil Google d’un prospect déjà présent.
- **Enrichissement Instagram** : `IG_GRAPH_TOKEN` et `IG_GRAPH_USER_ID`. Retrouve et vérifie le compte professionnel d’un prospect existant. Les résultats ambigus sont à confirmer depuis la base.
- **Import Instagram** : importer des comptes professionnels connus (`@salon1, @salon2` ou URLs de profils). Maximum 50 comptes par lancement. La connexion officielle Meta ne fournit pas une recherche libre de tous les comptes. La zone choisie est une attribution manuelle, pas une localisation vérifiée par Meta.

La déduplication compare les URLs, les identifiants Google, les comptes Instagram et les noms normalisés avec code postal lorsqu’ils sont disponibles. Elle évite les doublons détectables lors des nouvelles collectes ; elle ne fusionne pas automatiquement les anciennes fiches ambiguës.

## Connexion Firebase existante de Glaura

La connexion recommandée réutilise le compte prestataire Glaura de Firebase :

```dotenv
CRM_INSTAGRAM_PROVIDER_ID=<UID du prestataire Glaura connecté à glaura.app>
```

Le CRM vérifie que ce profil est connecté à `glaura.app`, lit son jeton dans le coffre privé `prod-eu/instagramCredentials/{providerId}` et utilise `graph.instagram.com`, comme le backend Firebase. Le renouvellement du jeton et le webhook existant restent gérés par Firebase. Aucun jeton n’est copié dans la configuration du CRM, aucun nouveau webhook Meta n’est nécessaire. L’accès au coffre utilise le compte de service Firebase déjà monté sur le serveur ; aucune règle cliente Firestore n’est modifiée.

`npm run instagram:sync` importe l’historique disponible via Meta puis les messages déjà enregistrés dans Firebase. Le service de prospection récupère ensuite les nouvelles réceptions toutes les 30 secondes, uniquement pour ce prestataire. Les fils WhatsApp et Glaura présents dans la même collection sont exclus. L’écran privé se rafraîchit toutes les 30 secondes. L’accès reste réservé au compte défini par `CRM_INSTAGRAM_ADMIN_EMAIL`.

## Autre connexion : Facebook Login


Cette intégration utilise **Instagram API avec Facebook Login**, compatible avec le compte professionnel déjà utilisé pour l’enrichissement. La connexion de découverte de profils seule n’accorde pas les permissions de messages.

Configurer dans l’environnement serveur :

```dotenv
# Un seul compte CRM, qui doit aussi avoir le rôle ADMIN.
CRM_INSTAGRAM_ADMIN_EMAIL=admin@glaura.fr
# À défaut, utilise CRM_ADMIN_EMAIL, puis admin@glaura.fr.

IG_GRAPH_USER_ID=<identifiant du compte Instagram professionnel Glaura>
IG_GRAPH_VERSION=v25.0
IG_MESSAGING_TOKEN=<jeton de Page autorisé pour la messagerie Instagram>
META_APP_SECRET=<secret de l’application Meta>
IG_WEBHOOK_VERIFY_TOKEN=<secret aléatoire pour vérifier l’abonnement>
```

Dans Meta, vérifier le lien Page/compte Instagram, les permissions `instagram_basic`, `instagram_manage_messages`, `pages_manage_metadata`, le niveau d’accès requis pour les conversations réelles et les abonnements de messagerie du compte. La configuration des jetons reste côté serveur, jamais dans les formulaires du CRM.

URL du webhook : `https://crm.glaura.ai/api/instagram/webhook`. La vérification GET utilise le secret d’abonnement ; les notifications POST exigent une signature HMAC SHA-256 valide sur le corps exact et l’identifiant du compte Glaura. Les notifications sont enregistrées par identifiant de message, donc les répétitions ne créent pas de doublons. Une erreur de stockage renvoie un statut permettant à Meta de réessayer.

Les nouveaux messages arrivent dans Firebase par le webhook existant. Le CRM récupère automatiquement les mises à jour toutes les 30 secondes et la page s’actualise automatiquement ; aucune action manuelle n’est nécessaire. L’action facultative « Importer l’historique » parcourt jusqu’à 100 conversations Meta et leurs 100 derniers messages, puis les archives Firebase disponibles. Ce premier import est borné ; ce n’est pas une garantie d’archive historique exhaustive. Les demandes inactives depuis plus de 30 jours, les groupes et certains contenus ne sont pas accessibles. Les pièces jointes sont signalées avec un renvoi vers Instagram. Les réponses depuis le CRM sont limitées à 24 heures après le dernier message entrant ; aucun envoi automatique n’est effectué.

Pour transmettre une action aux commerciaux : lier ou créer un salon, choisir son responsable, saisir une action et le contexte à partager. Le CRM conserve le fil complet dans l’espace privé de l’administrateur.

Références : [Meta, Conversations API](https://www.postman.com/meta/messenger-platform-api/folder/22794852-255610cd-47f5-4f4d-b3fa-71aec360be9a), [Meta, Instagram API](https://www.postman.com/meta/instagram/documentation/6yqw8pt/instagram-api), [Google, Text Search](https://developers.google.com/maps/documentation/places/web-service/text-search).

## Ciblage Treatwell + Planity

Le bloc **Cibler les salons Treatwell + Planity** lance une collecte des deux annuaires sur une zone. Seuls les établissements dont le nom est compatible et dont l’adresse complète (numéro, rue et code postal) concorde sont retenus. Les deux liens sont conservés sur le prospect et restent accessibles après sa conversion en salon. Aucun seuil minimal d’avis n’est appliqué à ce ciblage.

Le filtre **Treatwell + Planity confirmés** affiche les correspondances vérifiées et leur date de vérification. Les rapprochements ambigus ou deux prospects déjà distincts ne sont pas fusionnés automatiquement : le bilan les signale. Une limite de résultats borne les fiches importées ; elle ne réduit pas le nombre de pages nécessaire pour comparer les annuaires. Les limites de pagination ou les erreurs de lecture peuvent laisser des établissements non détectés ; une absence de correspondance n’est pas une preuve d’absence de Planity.

La migration `20261108140000_prospect_dual_platform` conserve les liens des anciennes fiches et ajoute les champs nécessaires à la double présence. Elle ne marque pas les anciens prospects comme confirmés sur les deux plateformes sans rapprochement.

### Suivi commercial depuis la messagerie

Chaque conversation peut être liée à une fiche salon existante ou à un nouveau salon. La liste et le panneau « Salon lié » affichent le statut commercial de cette fiche, son responsable et sa prochaine tâche non terminée. Si aucune tâche n’existe, la date de prochaine action de la fiche est utilisée. Les échéances dépassées apparaissent en rouge. Le lien « Voir les tâches du salon » ouvre le suivi commercial ; le statut se modifie depuis la fiche salon.

Les vues « À traiter », « En attente », « Traitées » et « Toutes » concernent uniquement le traitement de la conversation. Le menu « Traitement » permet de changer de vue, sans modifier le statut commercial. Un nouveau message entrant rouvre la conversation ; rejouer un ancien message ne la rouvre pas.

Les filtres « Sans lead », « Sans responsable » et « Relance en retard » se combinent avec le statut commercial, le commercial et la vue de traitement. Les filtres sont conservés pendant la pagination et après les actions. Les informations affichées concernent le salon lié, y compris les tâches créées depuis un autre canal. L’accès à la messagerie reste limité au compte administrateur configuré.

Vérification locale des requêtes et transitions avec des données temporaires : `npx tsx scripts/verify-instagram-tracking.ts`. Ce script refuse toute base distante et nettoie ses propres données.

### Import facultatif de l’historique Instagram

L’import manuel est mis en file dans `InstagramSync` puis exécuté par le service de prospection en arrière-plan. Le navigateur est libéré dès la mise en file. Une seule demande peut être en file ou en cours ; les doubles clics ne lancent pas plusieurs imports. La page affiche les compteurs de conversations et messages vérifiés pour Meta et Firebase, l’étape et la dernière progression. Les compteurs comprennent les messages déjà présents et ne désignent pas uniquement de nouveaux messages.

Le traitement émet un signal de vie toutes les 15 secondes. Un traitement abandonné est marqué interrompu après cinq minutes sans signal de vie ; la durée maximale d’un import est de 20 minutes. Les messages déjà enregistrés restent disponibles en cas d’échec. Les erreurs affichées ne contiennent aucun jeton, contenu de message ou réponse brute de fournisseur. Ce mécanisme est distinct de la réception automatique, qui continue par le webhook Firebase existant.

### Qualification des leads Instagram

La messagerie privée affiche quatre qualifications : **Chaud** (accord explicite sur un rendez-vous, une démo ou une prochaine étape), **Tiède** (intérêt exploratoire), **À recontacter plus tard** (report demandé ou informations à vérifier), **Froid** (refus explicite). La qualification est distincte du statut commercial et du traitement de la conversation.

Les nouveaux messages entrants récents sont automatiquement mis en file pour qualification. Les conversations existantes se qualifient avec « Qualifier le dernier message » ; aucun lot de conversations historiques n’est envoyé automatiquement à l’IA. Par défaut, la qualification utilise des règles locales et ne transmet aucun contenu à un fournisseur externe. Le mode IA optionnel (`CRM_LEAD_QUALIFIER_AI_ENABLED=true`) exige l’autorisation explicite de transmettre le dernier message et jusqu’à six messages de contexte à Anthropic ; il reste désactivé en production. Les messages sortants ne sont pas une preuve d’intérêt. Les messages supprimés ou sans texte exploitable sont orientés vers une vérification humaine sans appel à l’IA. Un intérêt exprimé il y a plus de 30 jours est à revalider ; un refus explicite reste froid même ancien. Une décision IA de faible confiance est également orientée vers une vérification.

L’analyse conserve son message source et l’empreinte de son contenu. Un nouveau message ou une modification du message invalide l’analyse précédente. Les traitements concurrents sont contrôlés par une prise en charge conditionnelle ; une réponse IA arrivée après une correction manuelle ou un message plus récent est ignorée. Les erreurs de fournisseur ne sont pas affichées brutes.

Le panneau présente la raison et l’action proposée et permet une correction manuelle. Seule la température est reportée sur le salon lié ; les messages et la justification restent réservés au compte administrateur de la messagerie. Les tâches préremplissent l’action proposée et enregistrent le message entrant source. La création refuse un formulaire dont le message ou le salon lié a changé. Le contexte partagé reste celui explicitement saisi par l’administrateur. Aucun message Instagram ni tâche n’est envoyé ou créé automatiquement par le qualificateur.

### Tableau de bord simplifié

La vue « Aujourd’hui » conserve le filtre des commerciaux actifs, les prochaines tâches, les compteurs de tâches en retard/prospects à attribuer/messages Instagram et la vue d’ensemble des salons. Les anciennes priorités de visite automatiques, relances historiques, objectifs de visites et graphiques de conversion sont retirés du tableau de bord.

Les anciens rappels peuvent être archivés avec `Reminder.archivedAt`, sans les marquer réalisés ni supprimer leur historique. Ils restent visibles comme « Archivé » sur la fiche salon et ne figurent plus dans les tâches ouvertes. Les statuts commerciaux, les activités et les conversations Instagram sont conservés.

### Commentaires Instagram → DM (déclencheurs de mots-clés)

Idée portée d’OpenReply (MIT). Livré **désactivé** : rien n’est enregistré ni envoyé tant que `COMMENT_TRIGGERS_ENABLED=true` n’est pas défini sur l’hôte, puis qu’un déclencheur n’est pas activé dans `/automatisations` (« Commentaires → DM »). Les déclencheurs sont créés désactivés.

- **Permissions Meta** : `instagram_business_manage_comments` (lecture des commentaires, réponse publique) et `instagram_business_manage_messages` (réponse privée). Abonner le champ webhook `comments` du compte @glaura.app, en plus de `messages`, vers `/api/instagram/webhook`.
- **Comportement** : un commentaire de premier niveau contenant un mot-clé (casse et accents ignorés, mot entier ou partiel, filtre facultatif par post) crée une ligne `CommentReply` (idempotente par `commentId`). Le service de prospection envoie alors **une seule** réponse privée Meta (`recipient.comment_id`), la range dans la messagerie Instagram, puis publie la réponse publique facultative (un échec n’annule pas le DM). Commentaires de plus de 7 jours ignorés ; 3 tentatives maximum ; plafond de 700 envois par heure (au-delà, les lignes restent en attente).
- **Lien et séquence** : le lien `{lien_demo}` du message est un lien suivi `/demo/<jeton>`. Aucune `OutreachSequence` n’existe avant la réponse du contact (Meta interdit un second message avant). Dès qu’il répond, il est inscrit (si « inscrire à la réponse » est coché) avec le même jeton, et la séquence de démo habituelle prend le relais ; elle ne tourne que si les relances sont activées. Les clics avant inscription sont comptés sur `CommentReply.linkClicks`.
- **Relève (poller)** : si le webhook `comments` arrive sur une autre application Meta, le service relit toutes les 2 minutes les commentaires des 10 derniers posts (moins de 7 jours). Les deux voies sont idempotentes.
- Migration `20261213120000_comment_triggers`. Supprimer un déclencheur conserve l’historique (`onDelete: SetNull`) pour ne jamais renvoyer un DM à un commentaire déjà traité.

## Instagram des commerciaux

Chaque membre connecte son propre compte Instagram professionnel depuis `/instagram/compte` (même app Meta et Instagram Login que le portail salon). Le flux : le CRM redirige vers `api.instagram.com/oauth/authorize` (scopes `instagram_business_basic`, `instagram_business_manage_messages`) avec un `state` aléatoire stocké dans un cookie httpOnly de 10 minutes lié à l’utilisateur ; Meta revient sur `/instagram/callback`, le CRM vérifie le `state`, puis appelle `POST {GLAURA_API_URL}/crm/instagram/connect` (en-tête `X-Crm-Secret`). Le backend échange le code et garde le jeton dans Firestore (`instagramCredentials/crm_<userId>`) : **aucun jeton n’est stocké dans Postgres**, seule l’identité publique (`InstagramAccount`) l’est.

- Les messages de chaque compte sont lus par la boucle Firebase de 30 s (`instagram_threads/crm_<userId>`) et rattachés à `InstagramConversation.ownerUserId`/`providerKey` (NULL = compte principal Glaura).
- `/instagram` est ouvert à tous : un commercial voit ses conversations et celles des salons qui lui sont assignés ; manager/admin voient tout et filtrent par compte. Les réponses revérifient l’accès côté serveur et partent du compte de la conversation.
- Compte principal : l’admin connecte `@glaura.pro` via ce même flux, puis fait pointer `CRM_INSTAGRAM_PROVIDER_ID` vers `crm_<userId>`. Les séquences outreach et déclencheurs de commentaires restent sur le compte principal.
- Variables : `INSTAGRAM_APP_ID`, `CRM_INSTAGRAM_REDIRECT_URI` (défaut `https://crm.glaura.ai/instagram/callback`, à déclarer dans l’app Meta), `CRM_INSTAGRAM_SECRET`, `GLAURA_API_URL`.
