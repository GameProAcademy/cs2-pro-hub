import type { LegalDoc } from "../legalTypes";

/** Privacy Policy — en (version 2027-01-02). Describes only what CS2 INSIGHTS does today. */
export const privacyEn: LegalDoc = {
  title: "Privacy Policy",
  intro:
    "This Privacy Policy explains, in detail and transparently, how CS2 INSIGHTS handles the information of the people who use the platform: which data is processed, what it is used for, how it is processed, with whom it may be shared, how long it is kept and how you can exercise your rights. It was written to reflect how the service actually works and follows the European Union General Data Protection Regulation (GDPR) and, for users in Brazil, the Brazilian General Data Protection Law (LGPD, Law No. 13,709/2018).",
  sections: [
    {
      h: "1. Introduction and purpose of this policy",
      p: [
        "CS2 INSIGHTS is a performance analysis platform for Counter-Strike 2 players and teams. To deliver analyses, statistics, training recommendations and team tools, we need to process some personal data. This policy exists so that you know exactly what happens to that data.",
        "We aim to process only what each purpose requires, to keep data secure and to give you control over your information. Whenever processing depends on your consent, you can withdraw it at any time without affecting your use of the rest of the service.",
        "If any part of this policy is unclear, we recommend contacting us through the channels listed in section 27 before continuing to use the service.",
      ],
    },
    {
      h: "2. Identification of the service and scope",
      p: [
        "This policy applies to the CS2 INSIGHTS web application available at gamepro.network, to the e-mails sent by the service and to the CS2 INSIGHTS — Match Importer browser extension. It also applies to the public pages you choose to enable, such as the public player profile and the public team profile.",
        "It does not apply to third-party websites and services, even when reached from CS2 INSIGHTS, such as Steam, FACEIT, Gamers Club or course websites. Those services have their own policies, which we recommend you read.",
        "This policy also applies to GamePro Academy (gamepro.academy), GamePro's courses and training platform, and to HUB ID, the global identity of the GamePro ecosystem (id.gamepro.gg), as described in sections 31 and 32.",
      ],
    },
    {
      h: "3. Personal data that may be processed",
      p: [
        "The data processed depends on the features you use. In short, the following may be processed:",
        "• account registration and identification data;",
        "• platform usage data and technical security data;",
        "• data from the Counter-Strike 2 matches you upload or import, including demo files (.dem);",
        "• data derived from the analyses, such as statistics, CS2 PRO Score, Player DNA and weapon and map metrics;",
        "• data from external accounts you choose to link (Steam, FACEIT, Gamers Club);",
        "• content you write, such as messages to the AI Coach, comments and team information;",
        "• communication preferences, including consent to receive news e-mails.",
        "We do not ask for, or intentionally process, sensitive data such as racial or ethnic origin, religious beliefs, political opinions, health data or sexual orientation. Please do not include this type of information in free-text fields, such as messages to the Coach or team descriptions.",
      ],
    },
    {
      h: "4. Registration and identification data",
      p: [
        "To create an account you provide an e-mail address and a password. The password is stored by the authentication service only as a cryptographic hash; we have no access to its original value.",
        "You may also provide a display name, nickname, country, current level, main platform, competitive goal, language and profile picture. This data is used to personalise your experience, present your profile and, when you enable it, show your public profile.",
        "### Access data",
        "For account security and abuse prevention, we record the IP address used to create the account and that of the last access. The IP address is taken only from the header provided by our network infrastructure and is never shown publicly.",
      ],
    },
    {
      h: "5. Platform usage data",
      p: [
        "Using the service generates technical records, such as access dates, file uploads, processing states, e-mail delivery events, notifications shown in the notification centre and audit records of administrative actions.",
        "These records are used to operate the service, diagnose failures, protect accounts against misuse and comply with legal obligations. We do not use behavioural advertising tools and we do not sell usage data.",
        "### Inactivity",
        "Accounts without access for long periods may be marked as inactive: we send a warning e-mail after 23 days without access and the account is deactivated after 30 days. A deactivated account can be reactivated by the player by uploading a new valid demo. Accounts created less than 30 days ago and administrator accounts are not affected by this rule.",
      ],
    },
    {
      h: "6. Counter-Strike 2 match data",
      p: [
        "The core of CS2 INSIGHTS is match analysis. When you upload or import a match, we process the data contained in the recording, such as map, score, rounds, combat events, positions, utility and equipment.",
        "A match involves other players. The recording contains the nicknames and Steam identifiers (SteamID) of all participants. This data is used only to rebuild the match and to identify which player is you; we do not build profiles of third parties from matches uploaded by someone else.",
        "Identifying the player in a match relies on the verified SteamID of your account, never on the nickname alone.",
      ],
    },
    {
      h: "7. Demo files (.dem) uploaded by users",
      p: [
        "Demo files are uploaded by you, directly on the upload page or through the Match Importer extension, which only transfers files of your own matches into CS2 INSIGHTS's normal upload flow.",
        "Before processing, the file is validated (format, size and Counter-Strike 2 demo header) and identified by a SHA-256 fingerprint, which avoids duplicates. Files are kept in private storage and processed by a dedicated demo-reading service.",
        "Upload only recordings you are entitled to use. Compressed files are decompressed only for reading and within size limits.",
      ],
    },
    {
      h: "8. Data derived from match analyses",
      p: [
        "From the processed matches, CS2 INSIGHTS computes derived data: per-match and per-period statistics, trends, strengths and areas to improve, training recommendations and comparisons with your own previous matches.",
        "This derived data is linked to your account and is only visible to other people when you enable the public profile or when it is part of team features you take part in.",
      ],
    },
    {
      h: "9. Statistics, performance and Player DNA",
      p: [
        "The CS2 PRO Score and the Player DNA are internal indicators computed from your matches. They are training aids: they are not professional assessments, they are not calibrated against external populations and they produce no legal effects on you.",
        "You decide whether these indicators appear on your public profile. When the public profile is off, they remain visible to you only.",
      ],
    },
    {
      h: "10. Weapon, map, round and player information",
      p: [
        "Analyses include information about weapons used, performance per map, results per round and duels with other players in the match. This data comes solely from the uploaded recordings and is used to build the analysis screens, heatmaps and the Arsenal.",
        "When another player appears in one of your analyses, they are identified only by the data present in the recording itself (such as their nickname in that match).",
      ],
    },
    {
      h: "11. External account data: Steam, FACEIT and Gamers Club",
      p: [
        "### Steam",
        "Linking with Steam uses the official Steam login (OpenID). We receive your confirmed SteamID and public profile data. We never receive or store your Steam password. The linked SteamID is the main identifier of your identity in matches and, by service rule, cannot be changed by the user once linked.",
        "### FACEIT",
        "If you use FACEIT login, we receive the identification data you authorise in that login. Importing FACEIT demos through the extension does not use private APIs, cookies or passwords: it only uses the download you started yourself on the FACEIT website.",
        "### Gamers Club",
        "Importing Gamers Club matches happens through the extension, within your own session on the website, and only your identifier and your SteamID on that platform leave the extension, to confirm that the matches are yours.",
      ],
    },
    {
      h: "12. How the Match Importer Chrome extension works",
      p: [
        "The CS2 INSIGHTS — Match Importer extension is optional. It helps bring demos of your matches from Steam, Gamers Club and FACEIT into CS2 INSIGHTS, always following an action of yours.",
        "• It does not read passwords, does not store cookies and does not send session tokens to CS2 INSIGHTS.",
        "• It works only on the addresses each platform requires and on CS2 INSIGHTS itself.",
        "• FACEIT download offers are kept only in the browser's session memory, for up to 15 minutes.",
        "• Files follow the same upload flow as the upload page, with the same validations.",
        "The extension's specific policy is available at gamepro.network/extension-privacy.",
      ],
    },
    {
      h: "13. Data processed by the AI Coach",
      p: [
        "The AI Coach and the team's Technical Assistant answer your questions based on your metrics (or the team's metrics). To do so we process the text of your messages, the conversation history and a structured summary of your statistics.",
        "Conversations are linked to your account and can be deleted by you at any time. The AI coaches are fictional characters with no connection to real people.",
      ],
    },
    {
      h: "14. Processing by artificial intelligence providers",
      p: [
        "Answers are generated by a language model from Anthropic (Claude). If Anthropic is unavailable, the request is answered by a model accessed through OpenRouter, which routes it to inference providers. We send the question and the metric summary the answer needs; we do not send your e-mail, your password or your account identifiers.",
        "Answers may contain errors and should be read as training suggestions. We make no automated decisions with legal effects on you based on these answers.",
      ],
    },
    {
      h: "15. Infrastructure, storage and processing",
      p: [
        "CS2 INSIGHTS runs on infrastructure providers that process data on our behalf:",
        "• Lovable Cloud: application hosting, database, authentication and file storage;",
        "• Cloudflare: delivery network and application runtime;",
        "• Railway: dedicated demo-reading service;",
        "• Anthropic: main language model of the AI Coach (Claude);",
        "• OpenRouter: access to the alternative AI Coach language model;",
        "• Hostinger: delivery of transactional e-mails (confirmations and notices);",
        "• Sender.net: delivery of news e-mails, only to those who consented.",
      ],
    },
    {
      h: "16. Information security",
      p: [
        "We apply technical and organisational measures proportionate to the risk: encrypted connections, row-level access rules in the database, server functions that check the identity behind every request, secrets kept outside the code, validation of uploaded files and audit records for administrative actions.",
        "No system is fully immune to incidents. If a security incident occurs that may affect your data, we will take the necessary measures to contain it and make the notifications required by applicable law.",
      ],
    },
    {
      h: "17. Access control and permissions",
      p: [
        "Each person only accesses their own private data. Team data is accessible to team members according to the roles and permissions set by the owner and the coach.",
        "Administrative access is restricted to a small number of administrators, for support, security and moderation, and relevant administrative actions are logged.",
      ],
    },
    {
      h: "18. Cookies and similar technologies",
      p: [
        "On CS2 INSIGHTS, GamePro Academy and HUB ID, we only use strictly necessary storage: the login session, the chosen language and interface preferences, kept in your browser. We do not use advertising cookies or third-party tracking cookies.",
        "Our network infrastructure may use technical security cookies needed to protect the service against abusive traffic.",
        "On gamepro.gg and lobby.gamepro.gg, we also use Google Analytics to learn which pages are visited and where visits come from. It stores cookies in your browser (with names starting with _ga) and sends Google technical data such as IP address, browser and page visited. This data is not used for advertising.",
        "In the European Union, the European Economic Area, the United Kingdom and Switzerland, or when we cannot identify the country, Google Analytics is only activated after you accept it. In other countries it is on by default, based on our legitimate interest in measuring our audience, and you can turn it off whenever you want.",
        "You can change your choice at any time in “Cookie preferences”, in the footer of gamepro.gg or on the Lobby rules page. The choice applies to both sites and is kept for six months in the gp_consent cookie. If you subscribe to the GamePro Pass from gamepro.gg with measurement on, the subscription steps are also counted in Google Analytics, without your name or email.",
      ],
    },
    {
      h: "19. E-mail communications",
      p: [
        "We send service e-mails that the account needs to work, such as sign-up confirmation, password reset, inactivity notices, account notices and team notifications. These e-mails are part of the service and do not depend on marketing consent.",
        "News e-mails, training tips and CS2 INSIGHTS information are sent only to those who turned this option on (section 21).",
      ],
    },
    {
      h: "20. Integration with Sender.net",
      p: [
        "The news mailing list is managed in Sender.net. When you turn the option on, your e-mail and language are synchronised to a group for that language. When you turn it off, your contact is removed from those groups in the next synchronisation cycle.",
        "Synchronisation does not trigger automations or campaigns by itself. If your account is deleted or anonymised, the consent is deleted and the contact is removed from Sender.net.",
      ],
    },
    {
      h: "21. Consent and marketing preferences",
      p: [
        "On sign-up, the “Receive the news by e-mail” option is shown already checked; you can uncheck it before creating the account. On the profile, the “News by e-mail” card lets you turn the option on or off at any time and shows the date of the last decision.",
        "Each opt-in and opt-out is recorded with the version of the text shown and the date. For older accounts that have not made any choice yet, nothing is recorded until the person confirms or turns off the option on the profile.",
        "Turning news off does not affect the rest of the service or the service e-mails.",
      ],
    },
    {
      h: "22. Sharing data with service providers",
      p: [
        "We share data only with the providers listed in section 15, to the extent needed to provide the service, and with external platforms when you use their login or link your account to them.",
        "We do not sell personal data. We may disclose data when required by law, by order of a competent authority or to protect rights and the security of the service and its users.",
        "Information on your public profile and on your team's public profile is visible to third parties only when those pages are enabled.",
      ],
    },
    {
      h: "23. International data transfers",
      p: [
        "Some providers may process data outside the European Economic Area or outside Brazil. In those cases, transfers rely on the mechanisms provided for by the GDPR and the LGPD, such as adequacy decisions or standard contractual clauses adopted by the providers themselves.",
      ],
    },
    {
      h: "24. Retention periods",
      p: [
        "We keep data only for as long as the purposes described require:",
        "• account, profile, matches, demos and analyses: while the account exists;",
        "• Coach conversations: while the account exists, or until you delete them;",
        "• IP addresses of creation and last access: up to 180 days;",
        "• data of a dissolved team: deleted 30 days after dissolution;",
        "• team change notices already sent: deleted after 30 days;",
        "• news e-mail synchronisation queue: completed items deleted after 90 days;",
        "• security, audit and consent records: for as long as security and legal obligations require.",
      ],
    },
    {
      h: "25. Data deletion",
      p: [
        "When an account is deleted, the personal data linked to it is deleted. Matches shared with other players remain available to them, with references to the deleted account anonymised.",
        "Some integrity records of match processing cannot be deleted for technical and audit reasons. In those cases the account is anonymised: the e-mail is replaced and the profile, IP addresses and consents are deleted, so the remaining records no longer identify the person.",
      ],
    },
    {
      h: "26. Data subject rights",
      p: [
        "Under the GDPR and the LGPD, you have the right to:",
        "• confirm whether processing takes place and access your data;",
        "• correct incomplete, inaccurate or outdated data;",
        "• request erasure of the data, where applicable;",
        "• request data portability;",
        "• request restriction of processing or object to it, where applicable;",
        "• withdraw consent at any time;",
        "• obtain information about with whom the data is shared;",
        "• lodge a complaint with a data protection authority: CNPD (Portugal) or ANPD (Brazil).",
      ],
    },
    {
      h: "27. How to exercise your privacy rights",
      p: [
        "Many choices can be made directly in the app: editing your profile, turning the public profile on or off, turning news e-mails on or off and deleting Coach conversations.",
        "For other requests, use the form on the CS2 INSIGHTS Tutorial and Support page or write to support@gamepro.network from your account's e-mail address. We may ask for additional information to confirm your identity before handling a request. We answer within the legal deadlines.",
      ],
    },
    {
      h: "28. Protection of minors",
      p: [
        "CS2 INSIGHTS is intended for people aged at least 13. Between 13 and 18, use depends on the consent and supervision of parents or legal guardians.",
        "If we learn that an account belongs to a child below the minimum age, or that a minor uses the service without the required consent, we may suspend the account and delete the corresponding data.",
      ],
    },
    {
      h: "29. Changes to this policy",
      p: [
        "This Policy may be updated from time to time to reflect changes in our services, in our data processing practices or in applicable law. The current version will always be available on this page. We recommend that you review it regularly to stay informed of any changes.",
      ],
    },
    {
      h: "30. Final provisions",
      p: [
        "This policy should be read together with the Terms of Use. The versions of this policy in the five CS2 INSIGHTS languages have the same content.",
        "If any provision of this policy is held invalid, the remaining provisions stay in force.",
      ],
    },
    {
      h: "31. GamePro Academy: data processed",
      p: [
        "GamePro Academy (gamepro.academy), the courses and training platform of the GamePro ecosystem, also follows this policy. It runs on its own infrastructure, with a database separate from CS2 INSIGHTS.",
        "The Academy may process:",
        "• account and registration data, such as name, e-mail address, preferred language and, when provided, country;",
        "• access and security data, such as sessions, sign-in records, e-mail confirmations and verifications;",
        "• study progress: courses and lessons started and completed, the point where you stopped and access dates;",
        "• platform preferences and messages sent to support.",
        "Purposes. We use this data to create and protect your account, unlock the courses you have access to, save and show your progress on any device, suggest your next lesson, send transactional e-mails (such as sign-up confirmation and password reset), provide support, prevent abuse and improve courses based on aggregated usage statistics.",
        "Videos. Video lessons may be shown through third-party players, such as Dailymotion. When a video loads or plays, the provider may receive technical data from your device (such as IP address, browser and playback data) and use cookies or similar technologies, under its own privacy policy.",
        "Kept apart from CS2 INSIGHTS. Academy progress and activity do not feed the CS2 PRO Score, the Player DNA, the metrics or the AI Coach context of CS2 INSIGHTS. Likewise, your CS2 INSIGHTS demos, statistics and analyses are not shared with the Academy; CS2 INSIGHTS may only recommend lessons and link to them.",
        "Retention and deletion. Academy data is kept while your account exists. When the account is deleted, registration data and progress are erased or anonymized, except what must be kept for legal obligations, security or the defense of rights, for as long as necessary. Backups are replaced in regular cycles.",
        "The rights described in sections 26 and 27 apply equally to Academy data and can be exercised through the same channels.",
      ],
    },
    {
      h: "32. HUB ID: the global GamePro identity",
      p: [
        "HUB ID is the single account of the GamePro ecosystem, managed at id.gamepro.gg and used to sign in to GamePro products — such as CS2 INSIGHTS, GamePro Academy and the Lobby — as each product adopts it. This section explains which data HUB ID processes and how it moves between products.",
        "HUB ID may process:",
        "• identification data: name, e-mail address, 6-character GamePro identifier, country and language;",
        "• authentication and security data: password (stored only in hashed form, never in readable text), two-step verification factors, passkeys, sessions, devices and sign-in records with date, time and IP address;",
        "• access data: products and features enabled for your account, roles and permissions;",
        "• plan and subscription data, where applicable: subscribed product, status, period and billing history.",
        "Purposes. We process this data to provide single sign-on, verify your identity, protect the account from unauthorized access and fraud, control access to each product, keep security and audit records, manage plans and subscriptions and meet legal obligations.",
        "What each product receives. When you sign in to a product with HUB ID, the product receives only what it needs to identify you and apply permissions: the account identifier, name, e-mail address, language, country and that product's access permissions. Your password and verification factors are never sent to the products.",
        "What does not move. Each product's own data stays in that product: CS2 INSIGHTS demos, statistics, analyses and AI Coach conversations are not sent to the Academy or to HUB ID, and Academy course progress is not sent to CS2 INSIGHTS. Accounts are never merged automatically just because they use the same e-mail address.",
        "Payments. When there is a charge, card details are entered directly with the payment provider (Stripe), which processes them under its own privacy policy. GamePro receives only what it needs to manage the subscription, such as payment status, amounts, dates, card brand and last digits.",
        "Retention. HUB ID data is kept while the account exists. Security and audit records may be kept longer, for as long as necessary to protect the account and the ecosystem, and billing data for the periods required by tax and accounting law. Deleting your HUB ID ends access to every product linked to it, and each product's data follows that product's deletion rules.",
        "You can view and correct your data in the HUB ID dashboard and exercise the other rights described in sections 26 and 27 through the same channels.",
      ],
    },
  ],
};
