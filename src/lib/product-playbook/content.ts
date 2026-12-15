import type { Differentiator, ProductModule } from "./types";

// Product playbook content. Source: product inventory of the pro app
// (goglow-serviceprovider-next main v1.158), client app (goglow-mobileapp main
// 3.9), site (goglow-website-next main) and backend (goglow-firebase), 2026-12-15.
// Rules: no euro amounts here (prices come from the pricing catalog), and any
// feature not on main is BETA or SOON — reps must not sell SOON features.

const ALL = ["essentiel_v3", "salon_solo", "salon_v3"] as const;
const SOLO_PLUS = ["salon_solo", "salon_v3"] as const;

export const PRODUCT_MODULES: readonly ProductModule[] = [
  {
    id: "visibilite",
    num: "01",
    title: "Visibilité & acquisition",
    hero: "Ses vidéos deviennent des rendez-vous.",
    pitch:
      "Sur Glaura, les clientes découvrent les salons en vidéo et réservent directement depuis la vidéo. Vous postez déjà sur Instagram : on transforme ces vues en rendez-vous, avec votre page de réservation et le bouton Réserver sur Google.",
    whenToPitch: ["Instagram actif avec de belles vidéos", "Utilise Planity (angle acquisition et conversion)", "Peu visible sur Google Maps"],
    features: [
      { id: "app-cliente", name: "App cliente Glaura", what: "Les clientes découvrent les salons dans un flux vidéo, sur une carte ou par recherche, et réservent.", benefit: "Une vitrine supplémentaire auprès de nouvelles clientes du quartier.", where: "App Glaura (iOS / Android) — flux Lumière", plans: ALL, status: "LIVE" },
      { id: "videos-reservables", name: "Vidéos réservables", what: "Chaque vidéo est reliée à la prestation et ouvre directement les créneaux disponibles.", benefit: "La cliente passe de « j'aime » à « j'ai réservé » sans quitter la vidéo.", where: "App pro → Vidéos", plans: ALL, status: "LIVE" },
      { id: "page-salon", name: "Page salon & lien en bio", what: "Une page de réservation glaura.ai/nom-du-salon à mettre en bio Instagram.", benefit: "Un seul lien pour réserver depuis les réseaux sociaux.", where: "glaura.ai/<slug> — App pro → Site web", plans: ALL, status: "LIVE" },
      { id: "site-premium", name: "Site personnalisé", what: "Un site à la marque du salon (avec blog SEO), offert avec l'engagement annuel sur les offres salon.", benefit: "Un vrai site sans payer d'agence.", where: "App pro → Site web", plans: SOLO_PLUS, status: "LIVE", caveat: "Offert uniquement en annuel." },
      { id: "google-reserve", name: "Bouton « Réserver » sur Google", what: "Le bouton de réservation apparaît sur la fiche Google Search / Maps du salon.", benefit: "Capte les clientes qui cherchent un salon sur Google.", where: "App pro → Admin → Google", plans: ALL, status: "LIVE", caveat: "Activation sous ~24 h côté Google." },
      { id: "widget", name: "Widget sur site existant", what: "Le module de réservation Glaura s'intègre au site actuel du salon.", benefit: "Garder son site tout en encaissant les réservations Glaura.", where: "App pro → Admin → Intégration site", plans: ALL, status: "LIVE" },
      { id: "derniere-minute", name: "Dernière minute", what: "Mettre en avant les créneaux libres du jour avec une remise.", benefit: "Remplir les trous de l'agenda.", where: "App pro → Marketing → Dernière minute", plans: ALL, status: "LIVE" },
    ],
    demo: [
      "Ouvrir l'app Glaura côté cliente et faire défiler le flux vidéo.",
      "Toucher une vidéo du compte démo : la prestation et les créneaux s'ouvrent.",
      "Passer au compte du salon : ses vidéos sont déjà reliées à ses prestations.",
      "Montrer sa page glaura.ai et le lien à mettre en bio.",
    ],
    objections: [
      { q: "J'ai déjà assez de visibilité sur Instagram.", a: "Justement : vous avez l'attention, Glaura transforme ces vues en rendez-vous, directement depuis la vidéo." },
      { q: "Combien de clientes ça va m'apporter ?", a: "Je ne vous promets pas de chiffre. Je vous montre comment vos vidéos deviennent réservables, et vous jugez sur votre propre compte." },
    ],
    dontPromise: ["Un nombre de nouvelles clientes ou de réservations.", "Une position garantie sur Google.", "Le site personnalisé avec l'offre Indépendante (Essentiel) : il n'y est pas inclus."],
  },
  {
    id: "agenda",
    num: "02",
    title: "Réservation & agenda",
    hero: "Un agenda qui encaisse l'acompte pour elle.",
    pitch:
      "Toutes vos réservations arrivent dans un seul agenda, avec la source de chaque rendez-vous. Vous pouvez demander un acompte en ligne et les rappels partent tout seuls : moins de lapins, moins de temps au téléphone.",
    whenToPitch: ["Souffre des absences / lapins", "Prend encore les RDV par téléphone ou DM", "Petit salon sans outil"],
    features: [
      { id: "agenda", name: "Agenda en ligne", what: "Créer, déplacer, annuler, marquer venu / pas venu ; voir la source de chaque RDV (Glaura, Google, Instagram, Laura, site).", benefit: "Tout au même endroit, et on sait d'où viennent les clientes.", where: "App pro → Accueil (agenda)", plans: ALL, status: "LIVE" },
      { id: "prestations", name: "Catalogue de prestations", what: "Prestations par catégorie avec durées, tarifs et lien de réservation par catégorie.", benefit: "Tarifs et durées à jour partout (app, site, Laura).", where: "App pro → Catégories", plans: ALL, status: "LIVE" },
      { id: "fiche-client", name: "Fiche client", what: "Historique des RDV, fiche technique, photos, messages et statistiques par cliente ; import de la clientèle par fichier CSV.", benefit: "Retrouver en un clic la couleur ou la technique de la dernière fois.", where: "App pro → Clients", plans: ALL, status: "LIVE", caveat: "Import par fichier CSV : pas d'import automatique depuis un autre logiciel." },
      { id: "equipements", name: "Cabines & équipements", what: "Cabines, salles ou machines partagées, reliées aux prestations.", benefit: "Pas deux soins réservés dans la même cabine.", where: "App pro → Équipements", plans: ALL, status: "LIVE" },
      { id: "acompte", name: "Acompte en ligne", what: "Acompte en % ou montant fixe, délai d'annulation gratuite, lien de paiement par SMS / e-mail, virements via Stripe.", benefit: "Les clientes qui paient un acompte viennent.", where: "App pro → Admin → Conditions de réservation", plans: ALL, status: "LIVE" },
      { id: "rappels", name: "Rappels automatiques", what: "Rappel envoyé à la cliente avant son rendez-vous.", benefit: "Moins d'oublis sans y penser.", where: "Automatique", plans: ALL, status: "LIVE" },
      { id: "liste-attente", name: "Liste d'attente", what: "La cliente est prévenue si un créneau se libère.", benefit: "Les annulations se remplissent seules.", where: "App pro → Admin (réglage)", plans: ALL, status: "BETA", caveat: "Côté app cliente pas encore publié." },
      { id: "empreinte", name: "Empreinte bancaire", what: "Carte enregistrée, frais prélevés seulement en cas d'absence.", benefit: "Alternative à l'acompte pour les clientes réticentes.", where: "—", plans: ALL, status: "SOON" },
    ],
    demo: [
      "Ouvrir l'agenda du compte démo : montrer un RDV et sa source (Instagram, Google…).",
      "Ouvrir les conditions de réservation : activer un acompte de 30 % en direct.",
      "Passer au compte du salon : ses prestations et tarifs sont déjà là.",
    ],
    objections: [
      { q: "J'ai déjà l'acompte et les rappels sur Planity.", a: "Parfait, gardez Planity. Glaura ajoute ce que Planity ne fait pas : les réservations depuis vos vidéos et Laura dans vos messages. La synchro évite les doubles rendez-vous." },
      { q: "Mes clientes n'aiment pas payer un acompte.", a: "L'acompte est réglable : pourcentage, montant fixe ou désactivé, et vous choisissez le délai d'annulation gratuite." },
    ],
    dontPromise: ["L'empreinte bancaire (pas encore disponible).", "La liste d'attente côté cliente.", "Le paiement en 3× pour les clientes (à vérifier avant d'en parler)."],
  },
  {
    id: "laura",
    num: "03",
    title: "Laura IA",
    hero: "Elle travaille, Laura répond.",
    pitch:
      "Laura répond à vos messages Instagram et WhatsApp jour et nuit : elle donne les tarifs, regarde votre agenda en temps réel, réserve avec le lien d'acompte, déplace ou annule. Quand elle ne sait pas, elle vous passe la main.",
    whenToPitch: ["Beaucoup de DM Instagram / WhatsApp sans réponse", "La gérante répond le soir après sa journée", "Instagram actif (angle vidéos réservables et Laura)"],
    features: [
      { id: "laura-dm", name: "Laura sur Instagram & WhatsApp", what: "Répond 24 h/24, donne les prix, propose les créneaux réels, réserve avec lien d'acompte, déplace et annule.", benefit: "Plus aucun message perdu le soir ou pendant une prestation.", where: "App pro → Laura / Messagerie", plans: ["option_laura"], status: "LIVE" },
      { id: "laura-relai", name: "Passage de main à la gérante", what: "Laura transfère la conversation quand elle n'est pas sûre, et pose la question à la gérante.", benefit: "La gérante garde le contrôle.", where: "App pro → Laura", plans: ["option_laura"], status: "LIVE" },
      { id: "laura-apprentissage", name: "Ma Laura (connaissances)", what: "La gérante complète ce que Laura sait du salon ; Laura transcrit aussi les vocaux.", benefit: "Des réponses fidèles au salon.", where: "App pro → Laura → Connaissances", plans: ["option_laura"], status: "LIVE" },
      { id: "laura-briefing", name: "Briefing du matin & relance de paiement", what: "Résumé de la journée et relance automatique des acomptes non payés.", benefit: "Moins de suivi manuel.", where: "Automatique", plans: ["option_laura"], status: "LIVE" },
      { id: "laura-tel", name: "Laura au téléphone", what: "Laura décroche les appels (en annonçant qu'elle est une IA).", benefit: "Ne plus rater d'appels pendant une prestation.", where: "Pilote sur liste restreinte", plans: ["option_laura"], status: "BETA", caveat: "Pilote : vérifier avec les fondateurs avant de la proposer." },
      { id: "ig-studio", name: "Studio Instagram (publication & statistiques)", what: "Publier et suivre ses statistiques Instagram depuis Glaura.", benefit: "—", where: "Liste restreinte (validation Meta en cours)", plans: ["option_laura"], status: "BETA", caveat: "En attente de validation Meta : ne pas le vendre." },
      { id: "laura-commentaires", name: "Commentaires Instagram → DM", what: "Un commentaire sous une publication déclenche un message privé.", benefit: "Convertir les commentaires en conversations.", where: "Derrière un flag", plans: ["option_laura"], status: "BETA" },
    ],
    demo: [
      "Envoyer un DM « Bonjour, c'est combien un balayage ? » au compte démo depuis ton téléphone.",
      "Montrer la réponse de Laura avec les créneaux réels et le lien d'acompte.",
      "Ouvrir l'agenda : le RDV apparaît avec la source Laura.",
    ],
    objections: [
      { q: "Je ne veux pas d'IA, mes clientes veulent me parler.", a: "Laura ne vous remplace pas : elle répond quand vous êtes occupée et vous passe la main dès qu'elle a un doute. Vous gardez la conversation." },
      { q: "Et si Laura dit une bêtise ?", a: "Elle ne répond qu'avec vos tarifs et votre agenda réel. Si elle ne sait pas, elle vous pose la question au lieu d'inventer." },
    ],
    dontPromise: ["Un essai gratuit : Laura est uniquement sur abonnement payant.", "Un volume de réservations ou un chiffre de conversion.", "Laura au téléphone pour tous les salons (pilote seulement).", "Que Laura remplace la gérante sur toutes les conversations."],
  },
  {
    id: "fidelisation",
    num: "04",
    title: "Fidélisation & marketing",
    hero: "Ses clientes reviennent sans qu'elle y pense.",
    pitch:
      "Glaura relance automatiquement vos clientes quand c'est le moment de revenir, selon la prestation. Vous pouvez aussi envoyer des campagnes ciblées, lancer des promos sur une prestation précise et demander des avis après chaque rendez-vous.",
    whenToPitch: ["Clientèle existante importante (angle relances marketing)", "Utilise Treatwell (angle acquisition et fidélisation)", "Fait déjà des promos sur Planity / Treatwell"],
    features: [
      { id: "relance", name: "Relance automatique", what: "Chaque prestation a un cycle ; la cliente est relancée quelques jours avant l'échéance.", benefit: "Des clientes qui reviennent sans effort.", where: "App pro → Marketing → Relance", plans: SOLO_PLUS, status: "LIVE" },
      { id: "promos", name: "Promotions ciblées", what: "Promo sur une prestation ou un créneau précis, avec prix barré, et codes promo.", benefit: "Remplir un créneau sans brader tout le salon.", where: "App pro → Marketing → Promotions", plans: ALL, status: "LIVE" },
      { id: "avis", name: "Demande d'avis", what: "Invitation à laisser un avis après le rendez-vous.", benefit: "Plus d'avis, meilleure image.", where: "Automatique", plans: ALL, status: "LIVE" },
      { id: "tendances", name: "Glaura Intelligence", what: "Tendances du mois et recommandations marketing.", benefit: "Savoir quoi mettre en avant.", where: "App pro → Marketing → Tendance", plans: SOLO_PLUS, status: "LIVE" },
      { id: "fidelite", name: "Carte de fidélité", what: "Programme de points et liste des membres.", benefit: "—", where: "App pro → Admin → Fidélité (écran prêt)", plans: SOLO_PLUS, status: "SOON", caveat: "L'écran existe mais le moteur n'est pas encore en production : ne pas vendre avant l'annonce de l'équipe." },
      { id: "parrainage", name: "Parrainage salon", what: "Un salon en recommande un autre.", benefit: "—", where: "—", plans: ALL, status: "SOON" },
    ],
    demo: [
      "Ouvrir Marketing → Relance sur le compte démo : montrer le cycle d'une prestation.",
      "Créer une promo sur une seule prestation avec prix barré.",
      "Ouvrir Marketing → Tendance pour montrer les recommandations du mois.",
    ],
    objections: [
      { q: "Je fais déjà mes promos sur Planity ou Treatwell.", a: "Ici la promo cible une prestation ou un créneau précis, avec prix barré, sans baisser vos prix partout. Et les relances ramènent vos propres clientes." },
    ],
    dontPromise: ["La carte de fidélité (moteur pas encore en production).", "Le parrainage entre salons.", "Un taux de retour client chiffré.", "Le marketing avec l'offre Indépendante (Essentiel) : il n'y est pas inclus."],
  },
  {
    id: "flows",
    num: "05",
    title: "Flows & campagnes",
    hero: "Des messages qui partent tout seuls, au bon moment.",
    pitch:
      "Les flows sont des messages automatiques : un e-mail de bienvenue après la première visite, une demande d'avis, une relance si la cliente n'est pas revenue depuis deux mois. Vous choisissez un modèle, il tourne tout seul, par e-mail, SMS ou WhatsApp.",
    whenToPitch: ["Clientèle existante qui ne revient pas assez", "Gérante qui n'a pas le temps de faire du marketing", "Période de fêtes (plan de fin d'année en un clic)"],
    features: [
      { id: "flows", name: "Flows (parcours automatiques)", what: "Un déclencheur (RDV pris, première visite, annulation, cliente inactive, date du calendrier…) suivi d'étapes e-mail, SMS, WhatsApp, délais et conditions.", benefit: "Le marketing tourne sans qu'elle y pense.", where: "App pro → Marketing → Flows", plans: SOLO_PLUS, status: "LIVE" },
      { id: "flows-modeles", name: "Modèles prêts à l'emploi", what: "Bienvenue après la 1re visite, avis après visite, win-back 60 jours, nouveau créneau après annulation, réservation non payée, promo jour calme, Black Friday, Noël…", benefit: "Rien à écrire : on active un modèle.", where: "App pro → Marketing → Flows → Modèles", plans: SOLO_PLUS, status: "LIVE", caveat: "La liste exacte des modèles peut évoluer : la vérifier dans l'app avant la démo." },
      { id: "plan-saison", name: "Plan de fin d'année en un clic", what: "Black Friday, Noël, fêtes et nouvel an programmés d'un coup, avec la remise choisie.", benefit: "Toute la saison des fêtes préparée en une minute.", where: "Marketing → Flows (carte visible de début novembre à mi-janvier)", plans: SOLO_PLUS, status: "LIVE" },
      { id: "campagnes", name: "Campagnes ponctuelles", what: "Envoi unique par e-mail, SMS ou WhatsApp à un segment (VIP, dormantes…).", benefit: "Remplir une semaine creuse avec ses propres clientes.", where: "App pro → Marketing → Campagnes / Clientes", plans: SOLO_PLUS, status: "LIVE" },
      { id: "consommation", name: "Consommation & portefeuille", what: "Jauges des envois inclus par canal et recharge d'un portefeuille prépayé.", benefit: "Elle voit ce qu'elle consomme, pas de surprise.", where: "App pro → Marketing → Consommation", plans: SOLO_PLUS, status: "LIVE", caveat: "Volume inclus plafonné ; au-delà, facturé ou débité du portefeuille." },
      { id: "whatsapp-salon", name: "WhatsApp du salon", what: "Le salon connecte son propre numéro WhatsApp Business : les flows et campagnes WhatsApp partent de son numéro, et elle peut garder l'app WhatsApp Business.", benefit: "Les clientes reçoivent les messages du numéro qu'elles connaissent.", where: "App pro → Marketing → Intégrations → WhatsApp", plans: SOLO_PLUS, status: "LIVE", caveat: "Le salon doit d'abord faire la configuration : connecter son numéro, ajouter un moyen de paiement Meta et faire valider ses modèles. Les envois sont facturés par Meta au salon." },
    ],
    demo: [
      "Ouvrir Marketing → Flows → Modèles sur le compte démo.",
      "Activer « Bienvenue après la 1re visite » et montrer les étapes.",
      "Entre novembre et janvier : montrer la carte « plan de fin d'année ».",
    ],
    objections: [
      { q: "Je n'ai pas le temps de faire du marketing.", a: "Justement, vous ne le faites pas : vous activez un modèle une fois et il tourne tout seul." },
      { q: "Je ne veux pas spammer mes clientes.", a: "Chaque flow a une règle de fréquence, et seules les clientes qui ont accepté de recevoir des messages sont contactées." },
    ],
    dontPromise: ["Des envois illimités (volume inclus puis payant).", "Des envois WhatsApp gratuits : Meta facture le salon.", "WhatsApp opérationnel le jour même (validation Meta des modèles).", "Flows et campagnes avec l'offre Indépendante (Essentiel)."],
  },
  {
    id: "boutique",
    num: "06",
    title: "Boutique & produits",
    hero: "Elle vend ses produits même quand elle coiffe.",
    pitch:
      "Vos produits sont en vente dans l'app Glaura : la cliente paie en ligne et vient les récupérer au salon. Elle peut aussi les ajouter à sa réservation. Votre stock se met à jour tout seul.",
    whenToPitch: ["Salon qui revend des produits (soins, colorations, cosmétiques)", "A déjà une boutique Shopify"],
    features: [
      { id: "produits-stock", name: "Produits & stock", what: "Catalogue produits, stock suivi ou illimité, alertes stock bas / rupture, historique des ajustements.", benefit: "Savoir quoi recommander avant la rupture.", where: "App pro → Produits / Inventaire", plans: ALL, status: "LIVE" },
      { id: "click-collect", name: "Boutique click & collect", what: "Les clientes achètent les produits dans l'app Glaura, paient en ligne et les récupèrent au salon ; les commandes s'affichent dans l'agenda.", benefit: "Des ventes en plus sans vendeuse dédiée.", where: "App cliente → Boutique ; App pro → Produits → Commandes", plans: ALL, status: "LIVE", caveat: "Retrait au salon uniquement, pas de livraison." },
      { id: "produits-reservation", name: "Produits ajoutés à la réservation", what: "La cliente ajoute un produit en réservant sa prestation.", benefit: "Panier moyen plus élevé.", where: "Parcours de réservation", plans: ALL, status: "LIVE" },
      { id: "shopify", name: "Connexion Shopify", what: "Le salon connecte sa boutique Shopify : clientes, commandes et produits sont importés, et les flows Shopify (panier abandonné, merci pour ta commande, avis + rendez-vous après achat) deviennent disponibles.", benefit: "Transformer les acheteuses en ligne en clientes du salon.", where: "App pro → Marketing → Intégrations → Shopify", plans: SOLO_PLUS, status: "LIVE", caveat: "Activé sur demande par l'équipe pour le salon. Pas de synchro du stock avec les produits Glaura." },
    ],
    demo: [
      "Montrer la boutique d'un salon dans l'app cliente et le panier.",
      "Ouvrir Produits → Commandes dans l'app pro : une commande payée à préparer.",
      "Montrer l'alerte stock bas dans l'inventaire.",
    ],
    objections: [
      { q: "J'ai déjà un site Shopify.", a: "On peut le connecter : vos acheteuses en ligne reçoivent des messages automatiques et peuvent prendre rendez-vous au salon. On l'active pour votre salon sur simple demande." },
    ],
    dontPromise: ["La livraison à domicile.", "La synchronisation du stock Shopify ↔ Glaura.", "Shopify actif sans demande d'activation à l'équipe.", "Un panier avec plusieurs salons."],
  },
  {
    id: "caisse",
    num: "07",
    title: "Caisse & paiement",
    hero: "Encaisser sans terminal, en pilote.",
    pitch:
      "La caisse Glaura est en pilote avec quelques salons : tickets, plusieurs moyens de paiement, clôtures et export comptable. L'encaissement par carte se fait sur iPhone, sans terminal à acheter. Si ça l'intéresse, on la note pour le pilote.",
    whenToPitch: ["Salon équipe qui cherche à tout regrouper", "Gérante qui veut se passer d'un TPE"],
    features: [
      { id: "caisse", name: "Caisse", what: "Tickets multi-TVA, multi-règlements, avoirs, clôtures jour / mois / année, export CSV comptable, factures.", benefit: "Agenda et encaissement dans le même outil.", where: "App pro → Caisse (pilote)", plans: ["salon_v3"], status: "BETA", caveat: "Accès sur liste pilote." },
      { id: "tap-to-pay", name: "Paiement sans contact sur iPhone", what: "L'iPhone devient terminal de paiement.", benefit: "Pas de TPE à louer.", where: "App Glaura pro sur iPhone (iOS 18+)", plans: ALL, status: "BETA", caveat: "iPhone récent uniquement, pas Android." },
    ],
    demo: ["Ne pas démontrer en rendez-vous standard : proposer l'inscription au pilote et la noter dans le CRM."],
    objections: [
      { q: "Votre caisse est certifiée NF525 ?", a: "Je ne vais pas vous affirmer une certification que je ne peux pas vous montrer. Je note votre question et l'équipe vous répond précisément." },
    ],
    dontPromise: ["« Caisse certifiée NF525 ».", "Tap to Pay sur Android ou ancien iPhone.", "Une caisse disponible immédiatement pour tous."],
  },
  {
    id: "equipe",
    num: "08",
    title: "Équipe & pilotage",
    hero: "Chaque praticienne a son agenda, la gérante voit tout.",
    pitch:
      "Chaque collaboratrice a son agenda et son accès. Vous suivez l'activité, le taux d'occupation et le chiffre d'affaires par personne, et si vous avez plusieurs salons, tout est réuni sous un seul compte.",
    whenToPitch: ["Salon de 2 à 10 praticiennes", "Gérante qui ne sait pas qui fait quoi", "Plusieurs établissements"],
    features: [
      { id: "multi-agendas", name: "Multi-agendas & accès employés", what: "Un agenda par collaboratrice, accès personnels et codes.", benefit: "Chacune gère ses RDV, la gérante garde la main.", where: "App pro → Équipe", plans: ["salon_v3"], status: "LIVE" },
      { id: "rapports", name: "Rapports & statistiques", what: "Activité, occupation, revenus, performance par collaboratrice.", benefit: "Piloter avec des chiffres, pas au feeling.", where: "App pro → Rapports / Pilotage", plans: SOLO_PLUS, status: "LIVE" },
      { id: "chaine", name: "Multi-salons", what: "Plusieurs établissements sous un compte et un abonnement chaîne.", benefit: "Une seule vue pour tous les salons.", where: "App pro → Admin → Chaîne", plans: ["salon_v3"], status: "LIVE", caveat: "Tarif chaîne à valider avec les fondateurs." },
    ],
    demo: ["Ouvrir l'agenda multi-colonnes du compte démo.", "Montrer le rapport d'occupation par collaboratrice."],
    objections: [
      { q: "Mes employées ne sont pas à l'aise avec les applis.", a: "Chacune voit seulement son agenda, sur son téléphone. On configure les accès ensemble pendant le rendez-vous." },
    ],
    dontPromise: ["La gestion de la paie ou des plannings RH."],
  },
  {
    id: "synchro",
    num: "09",
    title: "Synchronisation Planity / Treatwell",
    hero: "Elle garde Planity, Glaura s'ajoute sans doublon.",
    pitch:
      "Vous n'avez pas à quitter Planity ou Treatwell. On connecte votre compte : vos rendez-vous existants bloquent automatiquement les créneaux sur Glaura, donc pas de double réservation.",
    whenToPitch: ["Utilise Planity et Treatwell (angle synchronisation des agendas)", "Peur de changer de logiciel"],
    features: [
      { id: "sync", name: "Synchro des agendas externes", what: "Les RDV et absences Planity, Treatwell, Booksy, Kalendes ou iCal bloquent les créneaux Glaura (mise à jour toutes les ~30 min).", benefit: "Zéro double réservation sans changer d'outil.", where: "App pro → Synchronisation externe", plans: ["option_sync"], status: "LIVE", caveat: "Si la gérante change son mot de passe Planity, il faut reconnecter." },
    ],
    demo: ["Montrer sur le compte démo un bloc importé depuis Planity dans l'agenda.", "Expliquer la connexion : identifiants du compte Planity, saisis par la gérante."],
    objections: [
      { q: "Je ne veux pas changer de logiciel.", a: "Vous n'en changez pas : Glaura se branche à côté et bloque les créneaux déjà pris." },
    ],
    dontPromise: ["Une synchro instantanée (délai d'environ 30 min).", "Que les RDV Glaura s'écrivent dans Planity ou Treatwell (non vérifié : à confirmer avant de l'affirmer)."],
  },
  {
    id: "onboarding",
    num: "10",
    title: "Compte préparé & mise en route",
    hero: "Son salon est déjà sur Glaura.",
    pitch:
      "Notre équipe a déjà préparé votre compte à partir de vos informations publiques : prestations, tarifs, vidéos. Il ne reste qu'à le vérifier ensemble et à l'activer.",
    whenToPitch: ["Toujours : c'est l'effet waouh du rendez-vous", "Gérante qui craint la mise en place"],
    features: [
      { id: "compte-prepare", name: "Compte préparé en 24 h", what: "L'équipe crée le compte avec prestations, tarifs et vidéos, et envoie un lien d'aperçu avec activation.", benefit: "Aucune saisie pour la gérante.", where: "CRM → Création de comptes salons ; lien d'aperçu pro", plans: ALL, status: "LIVE" },
      { id: "self-serve", name: "Inscription autonome avec essai", what: "Le salon s'inscrit seul avec vérification SMS et période d'essai.", benefit: "Pour les salons qu'on ne visite pas.", where: "glaura.ai (en cours)", plans: ALL, status: "BETA" },
    ],
    demo: ["Montrer le compte démo, puis basculer sur le compte du salon déjà rempli.", "Connecter la gérante à son compte pendant le rendez-vous."],
    objections: [
      { q: "Comment avez-vous préparé mon compte ?", a: "Uniquement avec vos informations publiques : Google, réseaux sociaux et votre page de réservation." },
    ],
    dontPromise: ["Un compte préparé sans vérification des prestations et tarifs."],
  },
];

export const DIFFERENTIATORS: readonly Differentiator[] = [
  { topic: "Découverte", glaura: "Les clientes découvrent les salons en vidéo et réservent depuis la vidéo.", competitors: "Annuaire avec photos et liste de prestations." },
  { topic: "Messages", glaura: "Laura répond et réserve dans les DM Instagram et WhatsApp.", competitors: "Pas d'agent de messagerie identifié (à revérifier régulièrement)." },
  { topic: "Promotions", glaura: "Promo ciblée sur une prestation ou un créneau, avec prix barré.", competitors: "Remise souvent appliquée plus largement (à vérifier sur le compte du salon)." },
  { topic: "Boutique", glaura: "Click & collect dans l'app et produits ajoutés à la réservation.", competitors: "Vente de produits souvent absente ou limitée (à vérifier)." },
  { topic: "Cohabitation", glaura: "Se branche à côté de Planity / Treatwell grâce à la synchro.", competitors: "Demandent en général d'être l'outil principal." },
  { topic: "Tout-en-un", glaura: "Agenda, page de réservation, marketing et Laura dans un seul outil.", competitors: "Fonctions marketing et IA en modules séparés ou absentes." },
];

export const NEVER_PROMISE: readonly string[] = [
  "Un nombre de clientes, de réservations ou un pourcentage de hausse.",
  "Les chiffres du site (« 70 % de RDV depuis la vidéo », « +25 % de clientes qui reviennent ») comme des engagements.",
  "Une caisse certifiée NF525.",
  "La carte de fidélité, le parrainage, l'empreinte bancaire, l'essayage virtuel ou les suppléments de prestation : pas encore disponibles.",
  "Le marketing (flows, campagnes, relances) avec l'offre Indépendante (Essentiel) : il commence à l'offre Salon solo.",
  "La livraison des produits, ou la synchro du stock avec Shopify.",
  "Le studio Instagram, la caisse ou Laura au téléphone sans accord de l'équipe : ouverts salon par salon.",
  "Un essai gratuit de Laura (même si le site en parle) : Laura est uniquement sur abonnement payant.",
  "Le site personnalisé avec l'offre Indépendante (Essentiel).",
  "Laura au téléphone pour tous les salons : c'est un pilote.",
  "Un taux de commission précis tant que les fondateurs ne l'ont pas validé par écrit.",
];
