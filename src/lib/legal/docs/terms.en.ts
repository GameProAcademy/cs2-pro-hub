import type { LegalDoc } from "../legalTypes";

/** Terms of Use — en (version 2026-12-10). Reflects how CS2 PRO works today. */
export const termsEn: LegalDoc = {
  title: "Terms of Use",
  intro:
    "These Terms of Use govern access to and use of CS2 PRO, a performance analysis platform for Counter-Strike 2 players and teams available at gamepro.network, including its e-mails, public pages and the CS2 PRO — Match Importer browser extension. Please read them carefully: they explain what the service offers, what your responsibilities and ours are, and the rules that keep the platform safe and fair for everyone.",
  sections: [
    {
      h: "1. Introduction",
      p: [
        "CS2 PRO helps players and teams understand their own game. From match recordings (demos) uploaded or imported by users, the platform computes statistics, performance indicators and training recommendations, and offers an artificial intelligence coach and team organisation tools.",
        "These Terms form an agreement between you and CS2 PRO. They are complemented by the Privacy Policy, which explains how personal data is processed.",
      ],
    },
    {
      h: "2. Acceptance of the Terms",
      p: [
        "By creating an account, you state that you have read and agree to these Terms. On the sign-up form, agreement is recorded through the “I agree to the Terms of Use” option, separate from any communication preference, and is stored with the version of the Terms and the date and time of acceptance.",
        "If you do not agree with these Terms, do not create an account or use the service.",
      ],
    },
    {
      h: "3. Definitions",
      p: [
        "• Platform or service: CS2 PRO, including the web app, e-mails, public pages and the Match Importer extension.",
        "• User or you: the person who creates an account or uses the service.",
        "• Demo: a recording file of a Counter-Strike 2 match (.dem format, possibly compressed).",
        "• Analysis: the set of statistics, indicators and recommendations generated from demos.",
        "• Team: a group of users organised in the CS2 PRO teams feature.",
        "• External accounts: your accounts on third-party services such as Steam, FACEIT and Gamers Club.",
      ],
    },
    {
      h: "4. Eligibility",
      p: [
        "You must be at least 13 years old to use CS2 PRO. Anyone aged between 13 and 18 may only use the service with the consent and supervision of their parents or legal guardians, who are responsible for that use.",
        "You state that the information provided on sign-up is true and that you are not prevented from using the service by applicable law.",
      ],
    },
    {
      h: "5. Account creation",
      p: [
        "The account is created with a valid e-mail address and a password, or through the login options offered on the platform. Each person must keep a single personal account, which cannot be shared or transferred.",
        "You may be asked to confirm your e-mail and to link external accounts to use certain features, such as automatic identification of your matches.",
      ],
    },
    {
      h: "6. Responsibility for credentials",
      p: [
        "You are responsible for keeping your password confidential and for activity on your account. Do not share your credentials and do not reuse passwords from other services.",
        "CS2 PRO never asks for your Steam, FACEIT or Gamers Club password, and the Match Importer extension does not read or store passwords.",
      ],
    },
    {
      h: "7. Account security",
      p: [
        "If you suspect unauthorised access to your account, change your password immediately and let us know through the support channels. We may apply protective measures, such as temporary blocks, additional checks or access restrictions, when there are signs of misuse.",
        "Accounts without access for long periods may be deactivated, as described in the Privacy Policy, and reactivated by the user by uploading a new valid demo.",
      ],
    },
    {
      h: "8. Description of the CS2 PRO services",
      p: [
        "CS2 PRO offers, among other features:",
        "• upload and import of demos of your matches;",
        "• per-match and per-period statistics, heatmaps and round and duel analyses;",
        "• performance indicators such as the CS2 PRO Score, the Player DNA and the Arsenal;",
        "• training recommendations and the AI Coach;",
        "• an optional public player profile;",
        "• team tools: members, calendar, tactical boards, review, technical assistant and public team profile.",
        "Features may evolve, change or be discontinued over time, as described in section 31.",
      ],
    },
    {
      h: "9. Uploading demos",
      p: [
        "You may only upload demos of matches you are entitled to use. Files are validated before processing (format, size and Counter-Strike 2 demo header), and repeated files are detected to avoid duplicates.",
        "Uploading does not guarantee that the demo will be processed: corrupted, incomplete, oversized files or files from another game may be refused.",
      ],
    },
    {
      h: "10. Match processing",
      p: [
        "After upload, the demo is read by a dedicated service that extracts the match events. Processing may take a few minutes and depends on the availability of the infrastructure.",
        "Identifying which player in the match is you relies on the verified SteamID of your account, never on the nickname alone. If your account has no verified identity, some analyses may be unavailable.",
      ],
    },
    {
      h: "11. Statistics and analyses",
      p: [
        "Statistics and analyses are computed automatically from the data present in the demos. They are tools to support the player and may not reflect aspects of the game that are not recorded.",
        "We do not guarantee absolute accuracy of the analyses. Recording errors, game versions or technical limitations may affect the results.",
      ],
    },
    {
      h: "12. CS2 PRO Score",
      p: [
        "The CS2 PRO Score is a proprietary indicator computed from your matches with a versioned heuristic methodology. It serves to track your progress and is not an official or professional ranking, nor that of any league or third-party platform.",
      ],
    },
    {
      h: "13. Player DNA",
      p: [
        "The Player DNA describes your play style in internal dimensions from 0 to 100. The values are comparisons with your own history and with internal platform rules; they are not calibrated against professional populations and do not certify a player's level.",
      ],
    },
    {
      h: "14. Arsenal and performance metrics",
      p: [
        "The Arsenal and the other metrics show your performance by weapon, map, side and game situation. These metrics depend on the number and quality of the matches uploaded and should be read as trends, not as definitive measures.",
      ],
    },
    {
      h: "15. AI Coach",
      p: [
        "The AI Coach and the team Technical Assistant answer questions based on your metrics using language models. The coaches are fictional characters with no connection to real people. Conversations stay in your account and can be deleted by you.",
        "Do not use the AI Coach to request illegal or offensive content or content that breaches these Terms.",
      ],
    },
    {
      h: "16. Limitations of artificial intelligence",
      p: [
        "Answers generated by artificial intelligence may contain errors, inaccuracies or recommendations unsuited to your case. They are training suggestions and should be assessed critically.",
        "No AI Coach answer constitutes professional, medical, psychological, financial or legal advice, nor does it guarantee improved performance or competitive results.",
      ],
    },
    {
      h: "17. External integrations",
      p: [
        "CS2 PRO may integrate with third-party services to identify your game account and import your matches. CS2 PRO does not control those services, is not affiliated with them and is not responsible for their availability, rules or changes.",
        "When you use an integration, you are also subject to the terms of the corresponding third-party service.",
      ],
    },
    {
      h: "18. Steam",
      p: [
        "Linking with Steam uses the official Steam login to confirm your SteamID. The linked SteamID identifies you in matches and, for security, cannot be changed by the user once linked; changes are only made in exceptional situations, upon request to support.",
      ],
    },
    {
      h: "19. FACEIT",
      p: [
        "FACEIT login and the import of FACEIT demos through the extension only use what you yourself authorise or download on the FACEIT website. CS2 PRO does not use private FACEIT APIs, does not automate logins and does not bypass the website's protection mechanisms.",
      ],
    },
    {
      h: "20. Gamers Club",
      p: [
        "Importing Gamers Club matches happens within your session on the website, through the extension, and is only completed when the account identity matches yours. CS2 PRO does not bypass the website's protections or access other players' data.",
      ],
    },
    {
      h: "21. Match Importer extension",
      p: [
        "The CS2 PRO — Match Importer extension is optional and free. It works only on the addresses it needs, always following an action of yours, and sends files through the same flow as the upload page. It does not read passwords, store cookies or send session tokens.",
        "You are responsible for installing the extension only from the official sources indicated by CS2 PRO.",
      ],
    },
    {
      h: "22. Intellectual property",
      p: [
        "The software, design, texts, trademarks and other elements of CS2 PRO are protected by intellectual property rights. These Terms do not transfer to you any right over them, except the personal, non-exclusive right to use the service under these Terms.",
        "Counter-Strike, Steam, FACEIT and Gamers Club are trademarks of their respective owners. CS2 PRO is not affiliated with, sponsored or endorsed by them.",
      ],
    },
    {
      h: "23. User-submitted content",
      p: [
        "You remain the owner of the content you submit, such as demos, messages, team descriptions, comments and images. You are responsible for that content and warrant that you are entitled to use it and to submit it to CS2 PRO.",
        "Do not submit content that is illegal, offensive, discriminatory, infringes third-party rights or contains other people's personal data without a legal basis.",
      ],
    },
    {
      h: "24. Licence needed to process submitted files",
      p: [
        "To provide the service, you grant CS2 PRO a non-exclusive, royalty-free and limited licence to store, copy, process and display the content you submit, only to the extent needed to generate the analyses, show them to you and, when you enable it, to the people who visit your public pages or your team.",
        "This licence ends when the content is deleted, except for copies that must be kept by legal obligation or for the integrity reasons described in the Privacy Policy.",
      ],
    },
    {
      h: "25. Prohibited conduct",
      p: [
        "When using CS2 PRO, you may not:",
        "• use the service to develop, test or distribute cheats or to harm other players;",
        "• impersonate another person or link game accounts that are not yours;",
        "• upload malicious files or files that are not legitimate demos;",
        "• harass, threaten or discriminate against other users;",
        "• publish illegal or offensive content or content that infringes third-party rights.",
      ],
    },
    {
      h: "26. Misuse of the platform",
      p: [
        "It is also not permitted to attempt to access accounts, data or areas without authorisation; bypass limits, security or access controls; automate access to the service (scraping, bots) without authorisation; overload the infrastructure; or reverse-engineer the service, except where the law expressly allows it.",
      ],
    },
    {
      h: "27. Privacy and data processing",
      p: [
        "The processing of personal data follows the Privacy Policy, which forms part of these Terms. There you will find the data processed, the purposes, the retention periods, the service providers and how to exercise your rights.",
      ],
    },
    {
      h: "28. E-mail communications",
      p: [
        "You will receive service e-mails needed for the account to work, such as confirmations and security, inactivity and team notices. News e-mails are sent only to those who turned this option on, which can be turned off at any time on the profile.",
      ],
    },
    {
      h: "29. Subscriptions and payments, where applicable",
      p: [
        "CS2 PRO currently does not charge for the features described in these Terms and does not process payments. If paid plans are created in the future, the price, billing, cancellation and refund conditions will be clearly presented before any purchase and will depend on your express acceptance.",
      ],
    },
    {
      h: "30. Service availability",
      p: [
        "We make reasonable efforts to keep the service available, but we do not guarantee uninterrupted or error-free operation. The service may be unavailable due to maintenance, technical failures, provider issues or causes beyond our control.",
      ],
    },
    {
      h: "31. Maintenance and updates",
      p: [
        "We may update, change, add or remove features to improve the service, fix problems or meet legal and technical requirements. Whenever a change significantly affects the use of the service, we will try to give advance notice.",
      ],
    },
    {
      h: "32. Technical limitations",
      p: [
        "Analyses depend on the content of the demos and on game versions. Changes made by the game developers or by third-party platforms may temporarily prevent some recordings from being read or some matches from being imported.",
        "There are limits on file size and number of files, set to protect the stability of the service.",
      ],
    },
    {
      h: "33. Limitation of liability",
      p: [
        "To the extent permitted by applicable law, CS2 PRO is not liable for indirect damages, loss of profits or loss of opportunities arising from the use of the analyses, recommendations or the AI Coach, nor for unavailability caused by third parties.",
        "Nothing in these Terms excludes or limits liability that the law does not allow to be excluded or limited, nor the rights that consumer protection law grants you.",
      ],
    },
    {
      h: "34. Third-party services",
      p: [
        "CS2 PRO may contain links to third-party services, such as course websites, Steam, FACEIT and Gamers Club. Those services are independent and governed by their own terms and policies.",
      ],
    },
    {
      h: "35. Suspension and termination of accounts",
      p: [
        "We may suspend or terminate accounts that breach these Terms, endanger the security of the service or of other users, or when required by law. Whenever possible, we will give prior notice and explain the reason.",
        "You may stop using the service at any time and request deletion of your account through the support channels.",
      ],
    },
    {
      h: "36. Data deletion",
      p: [
        "When the account is deleted, the personal data linked to it is deleted or anonymised, as described in the Privacy Policy. Matches shared with other players remain available to them without identifying the deleted account.",
      ],
    },
    {
      h: "37. Changes to the Terms",
      p: [
        "These Terms may be updated from time to time to reflect changes in the service or in applicable law. The current version will be published on this page, and we recommend that you review it regularly. If you do not agree with the updated terms, you may stop using the service and request deletion of your account.",
      ],
    },
    {
      h: "38. Governing law",
      p: [
        "These Terms are governed by Portuguese law, without prejudice to the mandatory consumer protection rules of the user's country of residence.",
      ],
    },
    {
      h: "39. Dispute resolution",
      p: [
        "Before taking any legal action, please contact CS2 PRO support so that we can try to resolve the matter amicably. For disputes, the courts of Lisbon, Portugal, have jurisdiction, without prejudice to the consumer's right to the courts of their domicile and to the alternative dispute resolution mechanisms provided for by law.",
      ],
    },
    {
      h: "40. Final provisions",
      p: [
        "If any provision of these Terms is held invalid, the remaining provisions stay in force. Tolerating a breach of any rule does not mean waiving the right to enforce it. The versions of these Terms in the five CS2 PRO languages have the same content.",
      ],
    },
  ],
};
