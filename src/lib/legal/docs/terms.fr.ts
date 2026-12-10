import type { LegalDoc } from "../legalTypes";

/** Conditions d'utilisation — fr (version 2026-12-10). Reflètent le fonctionnement actuel de CS2 PRO. */
export const termsFr: LegalDoc = {
  title: "Conditions d'utilisation",
  intro:
    "Les présentes Conditions d'utilisation régissent l'accès à CS2 PRO et son utilisation. CS2 PRO est une plateforme d'analyse de performance pour les joueurs et les équipes de Counter-Strike 2 disponible sur gamepro.network, y compris ses e-mails, ses pages publiques et l'extension de navigateur CS2 PRO — Match Importer. Lis-les attentivement : elles expliquent ce que propose le service, quelles sont tes responsabilités et les nôtres, et les règles qui rendent la plateforme sûre et équitable pour tous.",
  sections: [
    {
      h: "1. Introduction",
      p: [
        "CS2 PRO aide les joueurs et les équipes à comprendre leur propre jeu. À partir des enregistrements de matchs (démos) envoyés ou importés par les utilisateurs, la plateforme calcule des statistiques, des indicateurs de performance et des recommandations d'entraînement, et propose un coach d'intelligence artificielle ainsi que des outils d'organisation d'équipe.",
        "Ces Conditions constituent un accord entre toi et CS2 PRO. Elles sont complétées par la Politique de confidentialité, qui explique comment les données personnelles sont traitées.",
      ],
    },
    {
      h: "2. Acceptation des Conditions",
      p: [
        "En créant un compte, tu déclares avoir lu et accepté ces Conditions. Sur le formulaire d'inscription, l'acceptation est enregistrée par l'option « J'accepte les Conditions d'utilisation », distincte de toute préférence de communication, et conservée avec la version des Conditions ainsi que la date et l'heure d'acceptation.",
        "Si tu n'acceptes pas ces Conditions, ne crée pas de compte et n'utilise pas le service.",
      ],
    },
    {
      h: "3. Définitions",
      p: [
        "• Plateforme ou service : CS2 PRO, y compris l'application web, les e-mails, les pages publiques et l'extension Match Importer.",
        "• Utilisateur ou toi : la personne qui crée un compte ou utilise le service.",
        "• Démo : fichier d'enregistrement d'un match de Counter-Strike 2 (format .dem, éventuellement compressé).",
        "• Analyse : l'ensemble des statistiques, indicateurs et recommandations générés à partir des démos.",
        "• Équipe : groupe d'utilisateurs organisé dans la fonctionnalité d'équipes de CS2 PRO.",
        "• Comptes externes : tes comptes sur des services tiers, comme Steam, FACEIT et Gamers Club.",
      ],
    },
    {
      h: "4. Conditions d'éligibilité",
      p: [
        "Pour utiliser CS2 PRO, tu dois avoir au moins 13 ans. Les personnes âgées de 13 à 18 ans ne peuvent utiliser le service qu'avec le consentement et sous la supervision de leurs parents ou représentants légaux, qui répondent de cette utilisation.",
        "Tu déclares que les informations fournies lors de l'inscription sont exactes et que la législation applicable ne t'interdit pas d'utiliser le service.",
      ],
    },
    {
      h: "5. Création de compte",
      p: [
        "Le compte est créé avec une adresse e-mail valide et un mot de passe, ou au moyen des options de connexion proposées sur la plateforme. Chaque personne doit conserver un compte personnel unique, qui ne peut être ni partagé ni cédé.",
        "Il peut t'être demandé de confirmer ton e-mail et de lier des comptes externes pour utiliser certaines fonctionnalités, comme l'identification automatique de tes matchs.",
      ],
    },
    {
      h: "6. Responsabilité des identifiants",
      p: [
        "Tu es responsable de la confidentialité de ton mot de passe et de l'activité de ton compte. Ne partage pas tes identifiants et ne réutilise pas de mots de passe d'autres services.",
        "CS2 PRO ne te demande jamais ton mot de passe Steam, FACEIT ou Gamers Club, et l'extension Match Importer ne lit ni ne conserve de mots de passe.",
      ],
    },
    {
      h: "7. Sécurité du compte",
      p: [
        "Si tu soupçonnes un accès non autorisé à ton compte, change immédiatement ton mot de passe et préviens-nous via les canaux de support. Nous pouvons appliquer des mesures de protection, comme des blocages temporaires, des vérifications supplémentaires ou des restrictions d'accès, en cas d'indices d'utilisation abusive.",
        "Les comptes sans accès pendant de longues périodes peuvent être désactivés, comme décrit dans la Politique de confidentialité, et réactivés par l'utilisateur en envoyant une nouvelle démo valide.",
      ],
    },
    {
      h: "8. Description des services CS2 PRO",
      p: [
        "CS2 PRO propose notamment :",
        "• l'envoi et l'import des démos de tes matchs ;",
        "• des statistiques par match et par période, des cartes de chaleur et des analyses de rounds et de duels ;",
        "• des indicateurs de performance comme le CS2 PRO Score, le Player DNA et l'Arsenal ;",
        "• des recommandations d'entraînement et l'AI Coach ;",
        "• un profil public de joueur facultatif ;",
        "• des outils d'équipe : membres, calendrier, tableaux tactiques, revue, assistant technique et profil public d'équipe.",
        "Les fonctionnalités peuvent évoluer, être modifiées ou supprimées au fil du temps, comme indiqué à la section 31.",
      ],
    },
    {
      h: "9. Envoi de démos",
      p: [
        "Tu ne peux envoyer que des démos de matchs que tu as le droit d'utiliser. Les fichiers sont validés avant le traitement (format, taille et en-tête de démo Counter-Strike 2), et les fichiers en double sont détectés.",
        "L'envoi ne garantit pas le traitement de la démo : les fichiers corrompus, incomplets, d'un autre jeu ou dépassant les limites peuvent être refusés.",
      ],
    },
    {
      h: "10. Traitement des matchs",
      p: [
        "Après l'envoi, la démo est lue par un service dédié qui extrait les événements du match. Le traitement peut prendre quelques minutes et dépend de la disponibilité de l'infrastructure.",
        "L'identification du joueur qui est toi repose sur le SteamID vérifié de ton compte, jamais sur le seul pseudo. Si ton compte n'a pas d'identité vérifiée, certaines analyses peuvent être indisponibles.",
      ],
    },
    {
      h: "11. Statistiques et analyses",
      p: [
        "Les statistiques et analyses sont calculées automatiquement à partir des données présentes dans les démos. Ce sont des outils d'aide au joueur, qui peuvent ne pas refléter des aspects du jeu non enregistrés.",
        "Nous ne garantissons pas une précision absolue des analyses. Des erreurs d'enregistrement, des versions du jeu ou des limites techniques peuvent affecter les résultats.",
      ],
    },
    {
      h: "12. CS2 PRO Score",
      p: [
        "Le CS2 PRO Score est un indicateur propre, calculé à partir de tes matchs selon une méthodologie heuristique versionnée. Il sert à suivre ta progression et ne constitue pas un classement officiel ou professionnel, ni celui d'une ligue ou d'une plateforme tierce.",
      ],
    },
    {
      h: "13. Player DNA",
      p: [
        "Le Player DNA décrit ton style de jeu selon des dimensions internes de 0 à 100. Les valeurs sont des comparaisons avec ton propre historique et avec des règles internes de la plateforme ; elles ne sont pas calibrées sur des populations professionnelles et ne certifient pas le niveau d'un joueur.",
      ],
    },
    {
      h: "14. Arsenal et métriques de performance",
      p: [
        "L'Arsenal et les autres métriques montrent tes performances par arme, carte, camp et situation de jeu. Ces métriques dépendent du nombre et de la qualité des matchs envoyés et doivent être lues comme des tendances, non comme des mesures définitives.",
      ],
    },
    {
      h: "15. AI Coach",
      p: [
        "L'AI Coach et l'Assistant technique d'équipe répondent aux questions à partir de tes métriques, au moyen de modèles de langage. Les coachs sont des personnages fictifs sans lien avec des personnes réelles. Les conversations restent dans ton compte et tu peux les supprimer.",
        "N'utilise pas l'AI Coach pour demander des contenus illégaux, offensants ou contraires aux présentes Conditions.",
      ],
    },
    {
      h: "16. Limites de l'intelligence artificielle",
      p: [
        "Les réponses générées par l'intelligence artificielle peuvent contenir des erreurs, des imprécisions ou des recommandations inadaptées à ton cas. Ce sont des suggestions d'entraînement, à apprécier avec esprit critique.",
        "Aucune réponse de l'AI Coach ne constitue un conseil professionnel, médical, psychologique, financier ou juridique, ni ne garantit une amélioration des performances ou des résultats compétitifs.",
      ],
    },
    {
      h: "17. Intégrations externes",
      p: [
        "CS2 PRO peut s'intégrer à des services tiers pour identifier ton compte de jeu et importer tes matchs. CS2 PRO ne contrôle pas ces services, n'y est pas affilié et ne répond ni de leur disponibilité, ni de leurs règles, ni de leurs modifications.",
        "Lorsque tu utilises une intégration, tu es également soumis aux conditions du service tiers concerné.",
      ],
    },
    {
      h: "18. Steam",
      p: [
        "La liaison avec Steam utilise la connexion officielle de Steam pour confirmer ton SteamID. Le SteamID lié t'identifie dans les matchs et, pour des raisons de sécurité, l'utilisateur ne peut pas le modifier une fois lié ; les changements ne sont effectués que dans des situations exceptionnelles, sur demande au support.",
      ],
    },
    {
      h: "19. FACEIT",
      p: [
        "La connexion FACEIT et l'import de démos FACEIT via l'extension n'utilisent que ce que tu autorises ou télécharges toi-même sur le site de FACEIT. CS2 PRO n'utilise pas d'API privées de FACEIT, n'automatise pas les connexions et ne contourne pas les mécanismes de protection du site.",
      ],
    },
    {
      h: "20. Gamers Club",
      p: [
        "L'import des matchs Gamers Club se fait dans ta session sur le site, via l'extension, et n'aboutit que lorsque l'identité du compte correspond à la tienne. CS2 PRO ne contourne pas les protections du site et n'accède pas aux données d'autres joueurs.",
      ],
    },
    {
      h: "21. Extension Match Importer",
      p: [
        "L'extension CS2 PRO — Match Importer est facultative et gratuite. Elle fonctionne uniquement sur les adresses nécessaires, toujours à la suite d'une action de ta part, et envoie les fichiers par le même flux que la page d'envoi. Elle ne lit pas les mots de passe, ne conserve pas de cookies et n'envoie pas de jetons de session.",
        "Tu es responsable de n'installer l'extension qu'à partir des sources officielles indiquées par CS2 PRO.",
      ],
    },
    {
      h: "22. Propriété intellectuelle",
      p: [
        "Le logiciel, le design, les textes, les marques et les autres éléments de CS2 PRO sont protégés par des droits de propriété intellectuelle. Ces Conditions ne te transfèrent aucun droit sur eux, hormis le droit personnel et non exclusif d'utiliser le service conformément aux présentes Conditions.",
        "Counter-Strike, Steam, FACEIT et Gamers Club sont des marques de leurs titulaires respectifs. CS2 PRO n'est ni affilié à eux, ni sponsorisé ni approuvé par eux.",
      ],
    },
    {
      h: "23. Contenus envoyés par les utilisateurs",
      p: [
        "Tu restes titulaire des contenus que tu envoies, comme les démos, messages, descriptions d'équipe, commentaires et images. Tu es responsable de ces contenus et garantis avoir le droit de les utiliser et de les envoyer à CS2 PRO.",
        "N'envoie pas de contenus illégaux, offensants, discriminatoires, portant atteinte aux droits de tiers ou contenant les données personnelles d'autres personnes sans base légale.",
      ],
    },
    {
      h: "24. Licence nécessaire au traitement des fichiers envoyés",
      p: [
        "Pour fournir le service, tu accordes à CS2 PRO une licence non exclusive, gratuite et limitée pour stocker, copier, traiter et afficher les contenus que tu envoies, uniquement dans la mesure nécessaire pour générer les analyses, te les présenter et, lorsque tu l'actives, les présenter aux personnes qui consultent tes pages publiques ou à ton équipe.",
        "Cette licence prend fin lorsque les contenus sont supprimés, à l'exception des copies devant être conservées en vertu d'une obligation légale ou pour les raisons d'intégrité décrites dans la Politique de confidentialité.",
      ],
    },
    {
      h: "25. Comportements interdits",
      p: [
        "En utilisant CS2 PRO, tu ne peux pas :",
        "• utiliser le service pour développer, tester ou diffuser des triches (cheats) ou pour nuire à d'autres joueurs ;",
        "• usurper l'identité d'une autre personne ou lier des comptes de jeu qui ne sont pas les tiens ;",
        "• envoyer des fichiers malveillants ou qui ne sont pas des démos légitimes ;",
        "• harceler, menacer ou discriminer d'autres utilisateurs ;",
        "• publier des contenus illégaux, offensants ou portant atteinte aux droits de tiers.",
      ],
    },
    {
      h: "26. Utilisation abusive de la plateforme",
      p: [
        "Il est également interdit de tenter d'accéder à des comptes, données ou zones sans autorisation ; de contourner des limites, des contrôles de sécurité ou d'accès ; d'automatiser l'accès au service (scraping, bots) sans autorisation ; de surcharger l'infrastructure ; ou de faire de l'ingénierie inverse du service, sauf lorsque la loi l'autorise expressément.",
      ],
    },
    {
      h: "27. Confidentialité et traitement des données",
      p: [
        "Le traitement des données personnelles suit la Politique de confidentialité, qui fait partie des présentes Conditions. Tu y trouveras les données traitées, les finalités, les durées de conservation, les prestataires et la manière d'exercer tes droits.",
      ],
    },
    {
      h: "28. Communications par e-mail",
      p: [
        "Tu recevras les e-mails de service nécessaires au fonctionnement du compte, comme les confirmations et les avis de sécurité, d'inactivité et d'équipe. Les e-mails de nouveautés ne sont envoyés qu'à ceux qui ont activé cette option, désactivable à tout moment sur le profil.",
      ],
    },
    {
      h: "29. Abonnements et paiements, le cas échéant",
      p: [
        "Actuellement, CS2 PRO ne facture pas les fonctionnalités décrites dans ces Conditions et ne traite aucun paiement. Si des offres payantes sont créées à l'avenir, les conditions de prix, de facturation, de résiliation et de remboursement seront présentées clairement avant tout achat et dépendront de ton acceptation expresse.",
      ],
    },
    {
      h: "30. Disponibilité du service",
      p: [
        "Nous faisons des efforts raisonnables pour maintenir le service disponible, mais nous ne garantissons pas un fonctionnement ininterrompu ou exempt d'erreurs. Le service peut être indisponible pour cause de maintenance, de pannes techniques, de problèmes chez des fournisseurs ou de causes indépendantes de notre volonté.",
      ],
    },
    {
      h: "31. Maintenance et mises à jour",
      p: [
        "Nous pouvons mettre à jour, modifier, ajouter ou retirer des fonctionnalités pour améliorer le service, corriger des problèmes ou répondre à des exigences légales et techniques. Lorsqu'un changement affecte significativement l'utilisation du service, nous nous efforcerons de prévenir à l'avance.",
      ],
    },
    {
      h: "32. Limites techniques",
      p: [
        "Les analyses dépendent du contenu des démos et des versions du jeu. Des modifications apportées par les développeurs du jeu ou par des plateformes tierces peuvent empêcher temporairement la lecture de certains enregistrements ou l'import de certains matchs.",
        "Il existe des limites de taille et de nombre de fichiers, fixées pour protéger la stabilité du service.",
      ],
    },
    {
      h: "33. Limitation de responsabilité",
      p: [
        "Dans la mesure permise par la loi applicable, CS2 PRO n'est pas responsable des dommages indirects, manques à gagner ou pertes d'opportunités résultant de l'utilisation des analyses, des recommandations ou de l'AI Coach, ni des indisponibilités causées par des tiers.",
        "Rien dans ces Conditions n'exclut ni ne limite les responsabilités que la loi ne permet pas d'exclure ou de limiter, ni les droits que te garantit la législation sur la protection des consommateurs.",
      ],
    },
    {
      h: "34. Services tiers",
      p: [
        "CS2 PRO peut contenir des liens vers des services tiers, comme des sites de cours, Steam, FACEIT et Gamers Club. Ces services sont indépendants et régis par leurs propres conditions et politiques.",
      ],
    },
    {
      h: "35. Suspension et résiliation des comptes",
      p: [
        "Nous pouvons suspendre ou résilier les comptes qui enfreignent ces Conditions, qui mettent en danger la sécurité du service ou d'autres utilisateurs, ou lorsque la loi l'exige. Dans la mesure du possible, nous préviendrons à l'avance et expliquerons le motif.",
        "Tu peux cesser d'utiliser le service à tout moment et demander la suppression de ton compte via les canaux de support.",
      ],
    },
    {
      h: "36. Suppression des données",
      p: [
        "Lorsque le compte est supprimé, les données personnelles qui y sont liées sont supprimées ou anonymisées, comme décrit dans la Politique de confidentialité. Les matchs partagés avec d'autres joueurs restent disponibles pour eux sans identifier le compte supprimé.",
      ],
    },
    {
      h: "37. Modifications des Conditions",
      p: [
        "Ces Conditions peuvent être mises à jour périodiquement afin de refléter des évolutions du service ou de la législation applicable. La version en vigueur est publiée sur cette page, et nous te recommandons de la consulter régulièrement. Si tu n'acceptes pas les conditions mises à jour, tu peux cesser d'utiliser le service et demander la suppression de ton compte.",
      ],
    },
    {
      h: "38. Droit applicable",
      p: [
        "Les présentes Conditions sont régies par le droit portugais, sans préjudice des règles impératives de protection des consommateurs du pays de résidence de l'utilisateur.",
      ],
    },
    {
      h: "39. Règlement des litiges",
      p: [
        "Avant toute action en justice, contacte le support de CS2 PRO afin que nous tentions de résoudre la question à l'amiable. Pour les litiges, les tribunaux de Lisbonne (Portugal) sont compétents, sans préjudice du droit du consommateur de saisir les tribunaux de son domicile et de recourir aux modes alternatifs de règlement des litiges prévus par la loi.",
      ],
    },
    {
      h: "40. Dispositions finales",
      p: [
        "Si une disposition de ces Conditions est jugée invalide, les autres dispositions restent en vigueur. La tolérance d'un manquement à une règle ne vaut pas renonciation au droit d'en exiger le respect. Les versions de ces Conditions dans les cinq langues de CS2 PRO ont le même contenu.",
      ],
    },
  ],
};
