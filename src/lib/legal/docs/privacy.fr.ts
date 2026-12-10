import type { LegalDoc } from "../legalTypes";

/** Politique de confidentialité — fr (version 2026-12-10). Décrit uniquement ce que fait CS2 PRO. */
export const privacyFr: LegalDoc = {
  title: "Politique de confidentialité",
  intro:
    "Cette Politique de confidentialité explique, de manière détaillée et transparente, comment CS2 PRO traite les informations des personnes qui utilisent la plateforme : quelles données sont traitées, à quoi elles servent, comment elles sont traitées, avec qui elles peuvent être partagées, combien de temps elles sont conservées et comment tu peux exercer tes droits. Elle a été rédigée pour refléter le fonctionnement réel du service et suit le Règlement général sur la protection des données de l'Union européenne (RGPD) et, pour les utilisateurs au Brésil, la Loi générale de protection des données (LGPD, loi n° 13.709/2018).",
  sections: [
    {
      h: "1. Introduction et finalité de cette politique",
      p: [
        "CS2 PRO est une plateforme d'analyse de performance pour les joueurs et les équipes de Counter-Strike 2. Pour fournir des analyses, des statistiques, des recommandations d'entraînement et des outils d'équipe, nous devons traiter certaines données personnelles. Cette politique existe pour que tu saches exactement ce qu'il advient de ces données.",
        "Nous veillons à ne traiter que ce qui est nécessaire à chaque finalité, à protéger les données et à te donner le contrôle sur tes informations. Lorsqu'un traitement repose sur ton consentement, tu peux le retirer à tout moment, sans incidence sur l'utilisation du reste du service.",
        "Si une partie de cette politique n'est pas claire, nous te recommandons de nous contacter par les canaux indiqués à la section 27 avant de continuer à utiliser le service.",
      ],
    },
    {
      h: "2. Identification du service et champ d'application",
      p: [
        "Cette politique s'applique à l'application web CS2 PRO, disponible sur gamepro.network, aux e-mails envoyés par le service et à l'extension de navigateur CS2 PRO — Match Importer. Elle s'applique aussi aux pages publiques que tu choisis d'activer, comme le profil public de joueur et le profil public d'équipe.",
        "Elle ne s'applique pas aux sites et services tiers, même lorsqu'ils sont accessibles depuis CS2 PRO, comme Steam, FACEIT, Gamers Club ou des sites de cours. Ces services ont leurs propres politiques, que nous te recommandons de lire.",
      ],
    },
    {
      h: "3. Données personnelles susceptibles d'être traitées",
      p: [
        "Les données traitées dépendent des fonctionnalités que tu utilises. En résumé, peuvent être traitées :",
        "• les données d'inscription et d'identification du compte ;",
        "• les données d'utilisation de la plateforme et les données techniques de sécurité ;",
        "• les données des matchs de Counter-Strike 2 que tu envoies ou importes, y compris les fichiers de démo (.dem) ;",
        "• les données dérivées des analyses, comme les statistiques, le CS2 PRO Score, le Player DNA et les métriques d'armes et de cartes ;",
        "• les données des comptes externes que tu choisis de lier (Steam, FACEIT, Gamers Club) ;",
        "• les contenus que tu rédiges, comme les messages à l'AI Coach, les commentaires et les informations d'équipe ;",
        "• les préférences de communication, y compris le consentement à recevoir des e-mails de nouveautés.",
        "Nous ne demandons pas et ne traitons pas intentionnellement de données sensibles, comme l'origine raciale ou ethnique, les convictions religieuses, les opinions politiques, les données de santé ou l'orientation sexuelle. Merci de ne pas inclure ce type d'informations dans les champs libres, comme les messages au Coach ou les descriptions d'équipe.",
      ],
    },
    {
      h: "4. Données d'inscription et d'identification",
      p: [
        "Pour créer un compte, tu indiques une adresse e-mail et un mot de passe. Le mot de passe est conservé par le service d'authentification uniquement sous forme de hachage cryptographique ; nous n'avons pas accès à sa valeur d'origine.",
        "Tu peux aussi indiquer un nom d'affichage, un pseudo, ton pays, ton niveau actuel, ta plateforme principale, ton objectif compétitif, ta langue et une photo de profil. Ces données servent à personnaliser ton expérience, à présenter ton profil et, lorsque tu l'actives, à afficher ton profil public.",
        "### Données d'accès",
        "Pour la sécurité du compte et la prévention des abus, nous enregistrons l'adresse IP utilisée lors de la création du compte et celle du dernier accès. L'adresse IP est obtenue uniquement à partir de l'en-tête fourni par notre infrastructure réseau et n'est jamais affichée publiquement.",
      ],
    },
    {
      h: "5. Données d'utilisation de la plateforme",
      p: [
        "L'utilisation du service génère des journaux techniques, comme les dates d'accès, les envois de fichiers, les états de traitement, les événements d'envoi d'e-mails, les notifications affichées dans le centre de notifications et les journaux d'audit des actions administratives.",
        "Ces journaux servent à exploiter le service, à diagnostiquer les pannes, à protéger les comptes contre les usages abusifs et à respecter les obligations légales. Nous n'utilisons pas d'outils de publicité comportementale et nous ne vendons pas de données d'utilisation.",
        "### Inactivité",
        "Les comptes sans accès pendant de longues périodes peuvent être marqués comme inactifs : nous envoyons un e-mail d'avertissement après 23 jours sans accès et le compte est désactivé après 30 jours. Un compte désactivé peut être réactivé par le joueur en envoyant une nouvelle démo valide. Les comptes créés depuis moins de 30 jours et les comptes d'administration ne sont pas concernés par cette règle.",
      ],
    },
    {
      h: "6. Données des matchs de Counter-Strike 2",
      p: [
        "Le cœur de CS2 PRO est l'analyse des matchs. Lorsque tu envoies ou importes un match, nous traitons les données contenues dans l'enregistrement, comme la carte, le score, les rounds, les événements de combat, les positions, les utilitaires et l'équipement.",
        "Un match implique d'autres joueurs. L'enregistrement contient les pseudos et les identifiants Steam (SteamID) de tous les participants. Ces données servent uniquement à reconstruire le match et à identifier lequel des joueurs est toi ; nous ne créons pas de profils de tiers à partir de matchs envoyés par quelqu'un d'autre.",
        "L'identification du joueur dans un match repose sur le SteamID vérifié de ton compte, jamais sur le seul pseudo.",
      ],
    },
    {
      h: "7. Fichiers de démo (.dem) envoyés par les utilisateurs",
      p: [
        "Les fichiers .dem sont envoyés par toi, directement sur la page d'envoi ou via l'extension Match Importer, qui ne fait que transférer les fichiers de tes propres matchs vers le flux d'envoi normal de CS2 PRO.",
        "Avant traitement, le fichier est validé (format, taille et en-tête de démo Counter-Strike 2) et identifié par une empreinte SHA-256, ce qui évite les doublons. Les fichiers sont conservés dans un stockage privé et traités par un service dédié de lecture des démos.",
        "N'envoie que des enregistrements que tu as le droit d'utiliser. Les fichiers compressés ne sont décompressés que pour la lecture et dans des limites de taille.",
      ],
    },
    {
      h: "8. Données dérivées des analyses de matchs",
      p: [
        "À partir des matchs traités, CS2 PRO calcule des données dérivées : statistiques par match et par période, tendances, points forts et axes d'amélioration, recommandations d'entraînement et comparaisons avec tes propres matchs précédents.",
        "Ces données dérivées sont liées à ton compte et ne sont visibles par d'autres personnes que lorsque tu actives le profil public ou lorsqu'elles font partie des fonctionnalités d'équipe auxquelles tu participes.",
      ],
    },
    {
      h: "9. Statistiques, performance et Player DNA",
      p: [
        "Le CS2 PRO Score et le Player DNA sont des indicateurs internes calculés à partir de tes matchs. Ce sont des outils d'aide à l'entraînement : ils ne constituent pas des évaluations professionnelles, ne sont pas calibrés sur des populations externes et ne produisent aucun effet juridique à ton égard.",
        "Tu décides si ces indicateurs apparaissent sur ton profil public. Lorsque le profil public est désactivé, ils restent visibles uniquement par toi.",
      ],
    },
    {
      h: "10. Informations sur les armes, cartes, rounds et joueurs",
      p: [
        "Les analyses incluent des informations sur les armes utilisées, les performances par carte, les résultats par round et les duels avec d'autres joueurs du match. Ces données proviennent exclusivement des enregistrements envoyés et servent à construire les écrans d'analyse, les cartes de chaleur et l'Arsenal.",
        "Lorsqu'un autre joueur apparaît dans l'une de tes analyses, il n'est identifié que par les données présentes dans l'enregistrement lui-même (comme son pseudo dans ce match).",
      ],
    },
    {
      h: "11. Données des comptes externes : Steam, FACEIT et Gamers Club",
      p: [
        "### Steam",
        "La liaison avec Steam utilise la connexion officielle de Steam (OpenID). Nous recevons ton SteamID confirmé et les données publiques du profil. Nous ne recevons ni ne conservons jamais ton mot de passe Steam. Le SteamID lié est l'identifiant principal de ton identité dans les matchs et, par règle du service, l'utilisateur ne peut pas le modifier une fois lié.",
        "### FACEIT",
        "Si tu utilises la connexion FACEIT, nous recevons les données d'identification que tu autorises lors de cette connexion. L'import de démos FACEIT via l'extension n'utilise ni API privées, ni cookies, ni mots de passe : il exploite uniquement le téléchargement que tu as toi-même lancé sur le site de FACEIT.",
        "### Gamers Club",
        "L'import des matchs Gamers Club se fait via l'extension, dans ta propre session sur le site, et seuls ton identifiant et ton SteamID sur cette plateforme sortent de l'extension, pour confirmer que les matchs sont bien les tiens.",
      ],
    },
    {
      h: "12. Fonctionnement de l'extension Chrome Match Importer",
      p: [
        "L'extension CS2 PRO — Match Importer est facultative. Elle aide à importer dans CS2 PRO les démos de tes matchs Steam, Gamers Club et FACEIT, toujours à la suite d'une action de ta part.",
        "• Elle ne lit pas les mots de passe, ne conserve pas de cookies et n'envoie pas de jetons de session à CS2 PRO.",
        "• Elle fonctionne uniquement sur les adresses nécessaires à chaque plateforme et sur CS2 PRO lui-même.",
        "• Les offres de téléchargement FACEIT sont conservées uniquement dans la mémoire de session du navigateur, pendant 15 minutes au maximum.",
        "• Les fichiers suivent le même flux d'envoi que la page d'envoi, avec les mêmes contrôles.",
        "La politique propre à l'extension est disponible sur gamepro.network/extension-privacy.",
      ],
    },
    {
      h: "13. Données traitées par l'AI Coach",
      p: [
        "L'AI Coach et l'Assistant technique de l'équipe répondent à tes questions à partir de tes métriques (ou de celles de l'équipe). Pour cela, nous traitons le texte de tes messages, l'historique de la conversation et un résumé structuré de tes statistiques.",
        "Les conversations sont liées à ton compte et tu peux les supprimer à tout moment. Les coachs IA sont des personnages fictifs sans lien avec des personnes réelles.",
      ],
    },
    {
      h: "14. Traitement par des fournisseurs d'intelligence artificielle",
      p: [
        "Les réponses sont générées par un modèle de langage accessible via OpenRouter, qui achemine la requête vers des fournisseurs d'inférence. Nous envoyons la question et le résumé de métriques nécessaire à la réponse ; nous n'envoyons ni ton e-mail, ni ton mot de passe, ni les identifiants de ton compte.",
        "Les réponses peuvent contenir des erreurs et doivent être lues comme des suggestions d'entraînement. Nous ne prenons aucune décision automatisée produisant des effets juridiques à ton égard sur la base de ces réponses.",
      ],
    },
    {
      h: "15. Infrastructure, stockage et traitement",
      p: [
        "CS2 PRO fonctionne grâce à des fournisseurs d'infrastructure qui traitent des données pour notre compte :",
        "• Lovable Cloud : hébergement de l'application, base de données, authentification et stockage des fichiers ;",
        "• Cloudflare : réseau de diffusion et exécution de l'application ;",
        "• Railway : service dédié de lecture des démos ;",
        "• OpenRouter : accès aux modèles de langage de l'AI Coach ;",
        "• Hostinger : envoi des e-mails transactionnels (confirmations et avis) ;",
        "• Sender.net : envoi des e-mails de nouveautés, uniquement à ceux qui y ont consenti.",
      ],
    },
    {
      h: "16. Sécurité de l'information",
      p: [
        "Nous appliquons des mesures techniques et organisationnelles proportionnées au risque : connexions chiffrées, règles d'accès par ligne dans la base de données, fonctions serveur qui vérifient l'identité derrière chaque requête, secrets conservés hors du code, validation des fichiers envoyés et journaux d'audit des actions administratives.",
        "Aucun système n'est totalement à l'abri d'incidents. En cas d'incident de sécurité susceptible d'affecter tes données, nous prendrons les mesures nécessaires pour le contenir et procéderons aux notifications exigées par la législation applicable.",
      ],
    },
    {
      h: "17. Contrôle d'accès et autorisations",
      p: [
        "Chaque personne n'accède qu'à ses propres données privées. Les données d'équipe sont accessibles aux membres de l'équipe selon les rôles et autorisations définis par le propriétaire et le coach.",
        "L'accès administratif est limité à un petit nombre d'administrateurs, pour le support, la sécurité et la modération, et les actions administratives importantes sont journalisées.",
      ],
    },
    {
      h: "18. Cookies et technologies similaires",
      p: [
        "Nous utilisons uniquement le stockage strictement nécessaire : la session de connexion, la langue choisie et les préférences d'interface, conservées dans ton navigateur. Nous n'utilisons ni cookies publicitaires ni cookies de suivi tiers.",
        "Notre infrastructure réseau peut utiliser des cookies techniques de sécurité, nécessaires pour protéger le service contre le trafic abusif.",
      ],
    },
    {
      h: "19. Communications par e-mail",
      p: [
        "Nous envoyons les e-mails de service nécessaires au fonctionnement du compte, comme la confirmation d'inscription, la réinitialisation du mot de passe, les avis d'inactivité, les avis de compte et les notifications d'équipe. Ces e-mails font partie du service et ne dépendent pas du consentement marketing.",
        "Les e-mails de nouveautés, conseils d'entraînement et informations de CS2 PRO ne sont envoyés qu'à ceux qui ont activé cette option (section 21).",
      ],
    },
    {
      h: "20. Intégration avec Sender.net",
      p: [
        "La liste d'e-mails de nouveautés est gérée dans Sender.net. Lorsque tu actives l'option, ton e-mail et ta langue sont synchronisés avec un groupe de cette langue. Lorsque tu la désactives, ton contact est retiré de ces groupes au cycle de synchronisation suivant.",
        "La synchronisation ne déclenche à elle seule aucune automatisation ni campagne. Si ton compte est supprimé ou anonymisé, le consentement est effacé et le contact est retiré de Sender.net.",
      ],
    },
    {
      h: "21. Consentement et préférences marketing",
      p: [
        "À l'inscription, l'option « Recevoir les nouveautés par e-mail » est présentée déjà cochée ; tu peux la décocher avant de créer le compte. Sur le profil, la carte « Nouveautés par e-mail » te permet d'activer ou de désactiver l'option à tout moment et indique la date de la dernière décision.",
        "Chaque activation et désactivation est enregistrée avec la version du texte affiché et la date. Pour les comptes plus anciens qui n'ont encore fait aucun choix, rien n'est enregistré tant que la personne ne confirme pas ou ne désactive pas l'option sur le profil.",
        "Désactiver les nouveautés n'affecte ni le reste du service ni les e-mails de service.",
      ],
    },
    {
      h: "22. Partage de données avec des prestataires de services",
      p: [
        "Nous ne partageons des données qu'avec les prestataires listés à la section 15, dans la mesure nécessaire à la fourniture du service, et avec les plateformes externes lorsque tu utilises leur connexion ou y lies ton compte.",
        "Nous ne vendons pas de données personnelles. Nous pouvons divulguer des données lorsque la loi l'exige, sur ordre d'une autorité compétente ou pour protéger des droits ainsi que la sécurité du service et de ses utilisateurs.",
        "Les informations de ton profil public et du profil public de ton équipe ne sont visibles par des tiers que lorsque ces pages sont activées.",
      ],
    },
    {
      h: "23. Transferts internationaux de données",
      p: [
        "Certains prestataires peuvent traiter des données en dehors de l'Espace économique européen ou du Brésil. Dans ces cas, les transferts reposent sur les mécanismes prévus par le RGPD et la LGPD, comme des décisions d'adéquation ou des clauses contractuelles types adoptées par les prestataires eux-mêmes.",
      ],
    },
    {
      h: "24. Durées de conservation",
      p: [
        "Nous conservons les données uniquement pendant la durée nécessaire aux finalités décrites :",
        "• compte, profil, matchs, démos et analyses : tant que le compte existe ;",
        "• conversations avec le Coach : tant que le compte existe, ou jusqu'à ce que tu les supprimes ;",
        "• adresses IP de création et de dernier accès : jusqu'à 180 jours ;",
        "• données d'une équipe dissoute : supprimées 30 jours après la dissolution ;",
        "• avis de changements d'équipe déjà envoyés : supprimés après 30 jours ;",
        "• file de synchronisation des e-mails de nouveautés : éléments terminés supprimés après 90 jours ;",
        "• journaux de sécurité, d'audit et de consentement : pendant la durée exigée par la sécurité et les obligations légales.",
      ],
    },
    {
      h: "25. Suppression des données",
      p: [
        "Lorsqu'un compte est supprimé, les données personnelles qui y sont liées sont supprimées. Les matchs partagés avec d'autres joueurs restent disponibles pour eux, avec les références au compte supprimé anonymisées.",
        "Certains journaux d'intégrité du traitement des matchs ne peuvent pas être supprimés pour des raisons techniques et d'audit. Dans ces cas, le compte est anonymisé : l'e-mail est remplacé et le profil, les adresses IP et les consentements sont supprimés, de sorte que les journaux restants n'identifient plus la personne.",
      ],
    },
    {
      h: "26. Droits des personnes concernées",
      p: [
        "Conformément au RGPD et à la LGPD, tu as le droit de :",
        "• confirmer l'existence d'un traitement et accéder à tes données ;",
        "• rectifier des données incomplètes, inexactes ou obsolètes ;",
        "• demander l'effacement des données, le cas échéant ;",
        "• demander la portabilité des données ;",
        "• demander la limitation du traitement ou t'y opposer, le cas échéant ;",
        "• retirer tes consentements à tout moment ;",
        "• obtenir des informations sur les destinataires des données ;",
        "• introduire une réclamation auprès d'une autorité de protection des données : CNPD (Portugal) ou ANPD (Brésil).",
      ],
    },
    {
      h: "27. Comment exercer tes droits en matière de confidentialité",
      p: [
        "De nombreux choix peuvent être faits directement dans l'application : modifier ton profil, activer ou désactiver le profil public, activer ou désactiver les nouveautés par e-mail et supprimer les conversations avec le Coach.",
        "Pour les autres demandes, utilise le formulaire de la page Tutoriel et support de CS2 PRO ou écris à support@gamepro.academy depuis l'adresse e-mail de ton compte. Nous pouvons te demander des informations complémentaires pour confirmer ton identité avant de traiter une demande. Nous répondons dans les délais légaux.",
      ],
    },
    {
      h: "28. Protection des mineurs",
      p: [
        "CS2 PRO est destiné aux personnes âgées d'au moins 13 ans. Entre 13 et 18 ans, l'utilisation dépend du consentement et de la supervision des parents ou représentants légaux.",
        "Si nous apprenons qu'un compte appartient à un enfant n'ayant pas l'âge minimum, ou qu'un mineur utilise le service sans le consentement nécessaire, nous pouvons suspendre le compte et supprimer les données correspondantes.",
      ],
    },
    {
      h: "29. Modifications de cette politique",
      p: [
        "Cette Politique peut être mise à jour périodiquement afin de refléter des évolutions des services, des pratiques de traitement des données ou de la législation applicable. La version en vigueur est disponible sur cette page. Nous te recommandons de la consulter régulièrement pour suivre d'éventuelles modifications.",
      ],
    },
    {
      h: "30. Dispositions finales",
      p: [
        "Cette politique doit être lue conjointement avec les Conditions d'utilisation. Les versions de cette politique dans les cinq langues de CS2 PRO ont le même contenu.",
        "Si une disposition de cette politique est jugée invalide, les autres dispositions restent en vigueur.",
      ],
    },
  ],
};
