/**
 * Missão 3 (Frente 8) — Privacy Policy and Terms of Use, in the five languages of the app.
 *
 * The texts describe what the platform actually does (sources: auth/identity functions, demo
 * pipeline, AI Coach provider, team retention, e-mail transport). Company registration data that
 * the owner has not provided yet is NOT invented: `LEGAL_PENDING` lists it and the pages show it
 * as pending (docs/mission3/KNOWN_LIMITATIONS.md).
 *
 * Paragraph syntax: a string starting with "• " is a list item.
 */
export const LEGAL_LOCALES = ["pt-BR", "pt-PT", "en", "es", "fr"] as const;
export type LegalLocale = (typeof LEGAL_LOCALES)[number];
export type LegalDocId = "privacy" | "terms";

export const LEGAL_VERSION = "2026-12-09";
export const LEGAL_CONTROLLER = "GamePro Academy Portugal";
export const LEGAL_PRIVACY_EMAIL = "site@gamepro.academy";
export const LEGAL_SUPPORT_EMAIL = "support@gamepro.academy";
/** Registration data still to be supplied by the owner — never invented. */
export const LEGAL_PENDING = ["NIF", "registered_address"] as const;

export type LegalSection = { h: string; p: string[] };
export type LegalDoc = { title: string; intro: string; sections: LegalSection[] };
type Ui = {
  updated: string;
  controller: string;
  contact: string;
  pending: string;
  language: string;
  privacy: string;
  terms: string;
  back: string;
};

export const LEGAL_UI: Record<LegalLocale, Ui> = {
  "pt-BR": {
    updated: "Atualizado em",
    controller: "Responsável",
    contact: "Contato de privacidade",
    pending: "NIF e endereço da sede: em publicação",
    language: "Idioma",
    privacy: "Política de Privacidade",
    terms: "Termos de Uso",
    back: "Voltar ao início",
  },
  "pt-PT": {
    updated: "Atualizado em",
    controller: "Responsável",
    contact: "Contacto de privacidade",
    pending: "NIF e morada da sede: em publicação",
    language: "Idioma",
    privacy: "Política de Privacidade",
    terms: "Termos de Utilização",
    back: "Voltar ao início",
  },
  en: {
    updated: "Last updated",
    controller: "Controller",
    contact: "Privacy contact",
    pending: "Tax ID (NIF) and registered address: being published",
    language: "Language",
    privacy: "Privacy Policy",
    terms: "Terms of Use",
    back: "Back to home",
  },
  es: {
    updated: "Actualizado el",
    controller: "Responsable",
    contact: "Contacto de privacidad",
    pending: "NIF y domicilio social: en publicación",
    language: "Idioma",
    privacy: "Política de Privacidad",
    terms: "Términos de Uso",
    back: "Volver al inicio",
  },
  fr: {
    updated: "Mis à jour le",
    controller: "Responsable du traitement",
    contact: "Contact confidentialité",
    pending: "NIF et adresse du siège : en cours de publication",
    language: "Langue",
    privacy: "Politique de confidentialité",
    terms: "Conditions d'utilisation",
    back: "Retour à l'accueil",
  },
};

const C = LEGAL_CONTROLLER;
const PE = LEGAL_PRIVACY_EMAIL;
const SE = LEGAL_SUPPORT_EMAIL;

export const LEGAL_DOCS: Record<LegalLocale, Record<LegalDocId, LegalDoc>> = {
  "pt-BR": {
    privacy: {
      title: "Política de Privacidade",
      intro: `Esta política explica como a ${C} trata os seus dados pessoais no CS2 PRO (gamepro.network). Ela segue o Regulamento Geral sobre a Proteção de Dados da União Europeia (RGPD) e, para usuários no Brasil, a Lei Geral de Proteção de Dados (LGPD).`,
      sections: [
        {
          h: "1. Quem é o responsável",
          p: [
            `${C} é a responsável pelo tratamento. Para qualquer assunto de privacidade, escreva para ${PE}.`,
          ],
        },
        {
          h: "2. Quais dados tratamos",
          p: [
            "• Conta: e-mail, senha (guardada apenas como hash pelo serviço de autenticação), nickname, foto de perfil e idioma.",
            "• Identidades de jogo que você vincula: SteamID confirmado pelo login oficial da Steam (OpenID) e conta FACEIT, se usar o login FACEIT.",
            "• Demos que você envia ou importa e os dados extraídos delas (rounds, eventos, métricas). Uma demo contém nicknames e SteamIDs de todos os jogadores da partida; usamos esses dados só para montar a análise da partida.",
            "• Conversas com o AI Coach e com o Assistente Técnico do time.",
            "• Dados de times: participação, papéis, convites, calendário, quadros táticos e comentários.",
            "• Dados técnicos e de segurança: registros de acesso, endereço IP de criação da conta e do último acesso, eventos de envio de e-mail.",
          ],
        },
        {
          h: "3. Para que usamos e com que base legal",
          p: [
            "• Prestar o serviço que você pediu (conta, análise das suas partidas, Coach, times): execução do contrato.",
            "• Segurança, prevenção de fraude e abuso, auditoria: interesse legítimo e cumprimento de obrigações legais.",
            "• E-mails de serviço (confirmação, avisos de conta e de time): execução do contrato.",
            "• Comunicações de marketing: somente com o seu consentimento, que nunca vem pré-marcado e pode ser retirado a qualquer momento.",
          ],
        },
        {
          h: "4. Inteligência artificial",
          p: [
            "As respostas do AI Coach e do Assistente Técnico são geradas por modelos de linguagem acessados pela OpenRouter. Enviamos a sua pergunta e um resumo das suas métricas (ou das métricas do time); não enviamos o seu e-mail nem identificadores de conta. As respostas podem conter erros e não são decisões automatizadas com efeitos jurídicos sobre você.",
            "Os treinadores IA são personagens fictícios inspirados em figuras públicas do cenário; não têm ligação com essas pessoas.",
          ],
        },
        {
          h: "5. Com quem compartilhamos",
          p: [
            "Só com fornecedores que tratam dados em nosso nome, com contrato e medidas de segurança:",
            "• Lovable Cloud (hospedagem, banco de dados e armazenamento de arquivos);",
            "• Railway (processamento das demos);",
            "• OpenRouter (geração das respostas de IA);",
            "• Hostinger (envio de e-mails);",
            "• Valve/Steam e FACEIT, apenas quando você usa o login ou a vinculação com esses serviços.",
            "Não vendemos dados pessoais. Alguns fornecedores podem tratar dados fora do Espaço Económico Europeu; nesses casos usamos as garantias previstas no RGPD, como as cláusulas contratuais-tipo.",
          ],
        },
        {
          h: "6. Por quanto tempo guardamos",
          p: [
            "• Conta, partidas e conversas: enquanto a conta existir. Você pode apagar conversas do Coach a qualquer momento.",
            "• Times dissolvidos: os dados do time são apagados 30 dias após a dissolução.",
            "• Registros de segurança e de e-mail: pelo tempo necessário à segurança e às obrigações legais, e depois apagados ou anonimizados.",
            "Quando uma conta é excluída, os dados dela são apagados; partidas compartilhadas com outros jogadores são preservadas para eles, com as referências à conta excluída anonimizadas.",
          ],
        },
        {
          h: "7. Seus direitos",
          p: [
            `Você pode pedir acesso, correção, apagamento, portabilidade, limitação ou oposição ao tratamento, e retirar consentimentos, escrevendo para ${PE}. Respondemos no prazo legal.`,
            "Você também pode reclamar à autoridade de controlo: CNPD (Portugal) ou, no Brasil, ANPD.",
          ],
        },
        {
          h: "8. Cookies e armazenamento local",
          p: [
            "Usamos apenas o necessário para o funcionamento: a sessão de login, o idioma escolhido e preferências de interface. Não usamos cookies de publicidade nem de rastreamento de terceiros.",
          ],
        },
        {
          h: "9. Idade mínima",
          p: [
            "O serviço é destinado a maiores de 13 anos. Entre 13 e 18 anos, o uso depende do consentimento dos pais ou responsáveis.",
          ],
        },
        {
          h: "10. Segurança",
          p: [
            "Aplicamos controlo de acesso por linha no banco de dados, conexões cifradas, segredos fora do código e registros de auditoria das ações administrativas. Nenhum sistema é infalível; se houver um incidente que afete os seus dados, avisaremos conforme a lei.",
          ],
        },
        {
          h: "11. Alterações",
          p: [
            "Podemos atualizar esta política. A data no topo indica a versão em vigor; mudanças relevantes são avisadas no aplicativo ou por e-mail.",
          ],
        },
      ],
    },
    terms: {
      title: "Termos de Uso",
      intro: `Estes termos regem o uso do CS2 PRO (gamepro.network), oferecido pela ${C}. Ao criar uma conta ou usar o serviço, você concorda com eles.`,
      sections: [
        {
          h: "1. O serviço",
          p: [
            "O CS2 PRO analisa demos de Counter-Strike 2 enviadas ou importadas por você e oferece métricas, recomendações de treino, um AI Coach e ferramentas para times.",
          ],
        },
        {
          h: "2. Quem pode usar",
          p: [
            "É preciso ter pelo menos 13 anos. Menores de 18 anos só podem usar com o consentimento dos pais ou responsáveis, que respondem pelo uso.",
          ],
        },
        {
          h: "3. Sua conta",
          p: [
            "Você é responsável pela sua senha e pelo que acontece na sua conta. Avise-nos em " +
              SE +
              " se suspeitar de uso indevido. A conta Steam vinculada identifica você nas partidas e não pode ser trocada pelo próprio usuário.",
          ],
        },
        {
          h: "4. Conteúdo que você envia",
          p: [
            "Você só pode enviar demos e conteúdos que tenha o direito de usar. Você continua titular deles e nos autoriza a armazená-los e processá-los para prestar o serviço.",
          ],
        },
        {
          h: "5. Uso proibido",
          p: [
            "• Usar o serviço para trapaças, desenvolvimento de cheats ou para prejudicar outros jogadores;",
            "• Tentar acessar contas, dados ou áreas sem autorização, contornar limites ou automatizar o acesso (scraping);",
            "• Fingir ser outra pessoa ou vincular identidades de jogo que não são suas;",
            "• Publicar conteúdo ilegal, ofensivo ou que viole direitos de terceiros.",
          ],
        },
        {
          h: "6. AI Coach e Assistente Técnico",
          p: [
            "As respostas são geradas por inteligência artificial a partir dos seus dados e podem conter erros. São orientações de treino, não garantias de resultado. Os personagens de treinador são fictícios e não têm ligação com as pessoas reais em que se inspiram.",
          ],
        },
        {
          h: "7. Times",
          p: [
            "Quem cria ou administra um time é responsável pelos convites, pelos papéis e pelo conteúdo do time. Um time dissolvido tem os dados apagados após 30 dias.",
          ],
        },
        {
          h: "8. Marcas de terceiros",
          p: [
            "Counter-Strike, Steam, FACEIT e Gamers Club são marcas dos respetivos titulares. O CS2 PRO não é afiliado, patrocinado ou aprovado por eles.",
          ],
        },
        {
          h: "9. Suspensão e encerramento",
          p: [
            "Podemos suspender ou encerrar contas que violem estes termos ou ponham em risco a segurança do serviço, com aviso quando possível. Você pode deixar de usar o serviço e pedir a exclusão da conta a qualquer momento.",
          ],
        },
        {
          h: "10. Responsabilidade",
          p: [
            "O serviço é fornecido como está, com esforço razoável de disponibilidade e exatidão. Na medida permitida por lei, não respondemos por perdas indiretas. Nada nestes termos limita os direitos que a lei garante aos consumidores.",
          ],
        },
        {
          h: "11. Alterações",
          p: [
            "Podemos alterar estes termos; mudanças relevantes são avisadas com antecedência no aplicativo ou por e-mail.",
          ],
        },
        {
          h: "12. Lei aplicável e foro",
          p: [
            "Aplica-se a lei portuguesa. Fica eleito o foro da comarca de Lisboa, Portugal, sem prejuízo das regras imperativas que garantem aos consumidores o foro do seu domicílio.",
            `Contato: ${SE}.`,
          ],
        },
      ],
    },
  },
  "pt-PT": {
    privacy: {
      title: "Política de Privacidade",
      intro: `Esta política explica como a ${C} trata os seus dados pessoais no CS2 PRO (gamepro.network). Segue o Regulamento Geral sobre a Proteção de Dados da União Europeia (RGPD) e, para utilizadores no Brasil, a Lei Geral de Proteção de Dados (LGPD).`,
      sections: [
        {
          h: "1. Quem é o responsável",
          p: [
            `A ${C} é a responsável pelo tratamento. Para qualquer assunto de privacidade, escreva para ${PE}.`,
          ],
        },
        {
          h: "2. Que dados tratamos",
          p: [
            "• Conta: e-mail, palavra-passe (guardada apenas como hash pelo serviço de autenticação), nickname, fotografia de perfil e idioma.",
            "• Identidades de jogo que associa: SteamID confirmado pelo login oficial da Steam (OpenID) e conta FACEIT, se usar o login FACEIT.",
            "• Demos que envia ou importa e os dados extraídos delas (rondas, eventos, métricas). Uma demo contém os nicknames e SteamIDs de todos os jogadores do jogo; usamos esses dados apenas para construir a análise do jogo.",
            "• Conversas com o AI Coach e com o Assistente Técnico da equipa.",
            "• Dados de equipas: participação, funções, convites, calendário, quadros táticos e comentários.",
            "• Dados técnicos e de segurança: registos de acesso, endereço IP de criação da conta e do último acesso, eventos de envio de e-mail.",
          ],
        },
        {
          h: "3. Para que os usamos e com que fundamento",
          p: [
            "• Prestar o serviço que pediu (conta, análise dos seus jogos, Coach, equipas): execução do contrato.",
            "• Segurança, prevenção de fraude e abuso, auditoria: interesse legítimo e cumprimento de obrigações legais.",
            "• E-mails de serviço (confirmação, avisos de conta e de equipa): execução do contrato.",
            "• Comunicações de marketing: apenas com o seu consentimento, que nunca vem pré-assinalado e pode ser retirado a qualquer momento.",
          ],
        },
        {
          h: "4. Inteligência artificial",
          p: [
            "As respostas do AI Coach e do Assistente Técnico são geradas por modelos de linguagem acedidos através da OpenRouter. Enviamos a sua pergunta e um resumo das suas métricas (ou das da equipa); não enviamos o seu e-mail nem identificadores de conta. As respostas podem conter erros e não são decisões automatizadas com efeitos jurídicos sobre si.",
            "Os treinadores IA são personagens fictícios inspirados em figuras públicas do cenário; não têm ligação a essas pessoas.",
          ],
        },
        {
          h: "5. Com quem partilhamos",
          p: [
            "Apenas com fornecedores que tratam dados em nosso nome, com contrato e medidas de segurança:",
            "• Lovable Cloud (alojamento, base de dados e armazenamento de ficheiros);",
            "• Railway (processamento das demos);",
            "• OpenRouter (geração das respostas de IA);",
            "• Hostinger (envio de e-mails);",
            "• Valve/Steam e FACEIT, apenas quando usa o login ou a associação a esses serviços.",
            "Não vendemos dados pessoais. Alguns fornecedores podem tratar dados fora do Espaço Económico Europeu; nesses casos usamos as garantias previstas no RGPD, como as cláusulas contratuais-tipo.",
          ],
        },
        {
          h: "6. Durante quanto tempo os conservamos",
          p: [
            "• Conta, jogos e conversas: enquanto a conta existir. Pode apagar conversas do Coach a qualquer momento.",
            "• Equipas dissolvidas: os dados da equipa são apagados 30 dias após a dissolução.",
            "• Registos de segurança e de e-mail: pelo tempo necessário à segurança e às obrigações legais, sendo depois apagados ou anonimizados.",
            "Quando uma conta é eliminada, os seus dados são apagados; jogos partilhados com outros jogadores são preservados para estes, com as referências à conta eliminada anonimizadas.",
          ],
        },
        {
          h: "7. Os seus direitos",
          p: [
            `Pode pedir acesso, retificação, apagamento, portabilidade, limitação ou oposição ao tratamento, e retirar consentimentos, escrevendo para ${PE}. Respondemos no prazo legal.`,
            "Pode também apresentar reclamação à autoridade de controlo: CNPD (Portugal) ou, no Brasil, ANPD.",
          ],
        },
        {
          h: "8. Cookies e armazenamento local",
          p: [
            "Usamos apenas o necessário ao funcionamento: a sessão de início de sessão, o idioma escolhido e preferências de interface. Não usamos cookies de publicidade nem de rastreamento de terceiros.",
          ],
        },
        {
          h: "9. Idade mínima",
          p: [
            "O serviço destina-se a maiores de 13 anos. Entre os 13 e os 18 anos, a utilização depende do consentimento dos pais ou responsáveis.",
          ],
        },
        {
          h: "10. Segurança",
          p: [
            "Aplicamos controlo de acesso por linha na base de dados, ligações cifradas, segredos fora do código e registos de auditoria das ações administrativas. Nenhum sistema é infalível; se ocorrer um incidente que afete os seus dados, avisaremos nos termos da lei.",
          ],
        },
        {
          h: "11. Alterações",
          p: [
            "Podemos atualizar esta política. A data no topo indica a versão em vigor; alterações relevantes são comunicadas na aplicação ou por e-mail.",
          ],
        },
      ],
    },
    terms: {
      title: "Termos de Utilização",
      intro: `Estes termos regem a utilização do CS2 PRO (gamepro.network), disponibilizado pela ${C}. Ao criar uma conta ou usar o serviço, aceita-os.`,
      sections: [
        {
          h: "1. O serviço",
          p: [
            "O CS2 PRO analisa demos de Counter-Strike 2 enviadas ou importadas por si e disponibiliza métricas, recomendações de treino, um AI Coach e ferramentas para equipas.",
          ],
        },
        {
          h: "2. Quem pode utilizar",
          p: [
            "É necessário ter pelo menos 13 anos. Menores de 18 anos só podem utilizar com o consentimento dos pais ou responsáveis, que respondem pela utilização.",
          ],
        },
        {
          h: "3. A sua conta",
          p: [
            "É responsável pela sua palavra-passe e pelo que acontece na sua conta. Avise-nos em " +
              SE +
              " se suspeitar de utilização indevida. A conta Steam associada identifica-o nos jogos e não pode ser trocada pelo próprio utilizador.",
          ],
        },
        {
          h: "4. Conteúdo que envia",
          p: [
            "Só pode enviar demos e conteúdos que tenha o direito de usar. Continua titular deles e autoriza-nos a armazená-los e processá-los para prestar o serviço.",
          ],
        },
        {
          h: "5. Utilização proibida",
          p: [
            "• Usar o serviço para fazer batota, desenvolver cheats ou prejudicar outros jogadores;",
            "• Tentar aceder a contas, dados ou áreas sem autorização, contornar limites ou automatizar o acesso (scraping);",
            "• Fazer-se passar por outra pessoa ou associar identidades de jogo que não são suas;",
            "• Publicar conteúdo ilegal, ofensivo ou que viole direitos de terceiros.",
          ],
        },
        {
          h: "6. AI Coach e Assistente Técnico",
          p: [
            "As respostas são geradas por inteligência artificial a partir dos seus dados e podem conter erros. São orientações de treino, não garantias de resultado. Os personagens de treinador são fictícios e não têm ligação às pessoas reais em que se inspiram.",
          ],
        },
        {
          h: "7. Equipas",
          p: [
            "Quem cria ou administra uma equipa é responsável pelos convites, pelas funções e pelo conteúdo da equipa. Os dados de uma equipa dissolvida são apagados após 30 dias.",
          ],
        },
        {
          h: "8. Marcas de terceiros",
          p: [
            "Counter-Strike, Steam, FACEIT e Gamers Club são marcas dos respetivos titulares. O CS2 PRO não é afiliado, patrocinado nem aprovado por eles.",
          ],
        },
        {
          h: "9. Suspensão e cessação",
          p: [
            "Podemos suspender ou encerrar contas que violem estes termos ou ponham em risco a segurança do serviço, com aviso sempre que possível. Pode deixar de usar o serviço e pedir a eliminação da conta a qualquer momento.",
          ],
        },
        {
          h: "10. Responsabilidade",
          p: [
            "O serviço é fornecido tal como está, com esforço razoável de disponibilidade e exatidão. Na medida permitida por lei, não respondemos por danos indiretos. Nada nestes termos limita os direitos que a lei garante aos consumidores.",
          ],
        },
        {
          h: "11. Alterações",
          p: [
            "Podemos alterar estes termos; alterações relevantes são comunicadas com antecedência na aplicação ou por e-mail.",
          ],
        },
        {
          h: "12. Lei aplicável e foro",
          p: [
            "Aplica-se a lei portuguesa. É competente o foro da comarca de Lisboa, Portugal, sem prejuízo das normas imperativas que garantem aos consumidores o foro do seu domicílio.",
            `Contacto: ${SE}.`,
          ],
        },
      ],
    },
  },
  en: {
    privacy: {
      title: "Privacy Policy",
      intro: `This policy explains how ${C} processes your personal data in CS2 PRO (gamepro.network). It follows the EU General Data Protection Regulation (GDPR) and, for users in Brazil, the Brazilian General Data Protection Law (LGPD).`,
      sections: [
        {
          h: "1. Who is responsible",
          p: [`${C} is the controller. For any privacy matter, write to ${PE}.`],
        },
        {
          h: "2. What data we process",
          p: [
            "• Account: e-mail, password (stored only as a hash by the authentication service), nickname, profile picture and language.",
            "• Game identities you link: SteamID confirmed by Steam's official sign-in (OpenID) and your FACEIT account, if you use FACEIT sign-in.",
            "• Demos you upload or import and the data extracted from them (rounds, events, metrics). A demo contains the nicknames and SteamIDs of every player in the match; we use them only to build the match analysis.",
            "• Conversations with the AI Coach and the team's Team Assistant.",
            "• Team data: membership, roles, invites, calendar, tactical boards and comments.",
            "• Technical and security data: access logs, IP address at sign-up and at last access, e-mail delivery events.",
          ],
        },
        {
          h: "3. Why we use it and on what legal basis",
          p: [
            "• Providing the service you asked for (account, analysis of your matches, Coach, teams): performance of the contract.",
            "• Security, fraud and abuse prevention, auditing: legitimate interest and legal obligations.",
            "• Service e-mails (confirmation, account and team notices): performance of the contract.",
            "• Marketing communications: only with your consent, which is never pre-ticked and can be withdrawn at any time.",
          ],
        },
        {
          h: "4. Artificial intelligence",
          p: [
            "Answers from the AI Coach and the Team Assistant are generated by language models accessed through OpenRouter. We send your question and a summary of your metrics (or the team's); we do not send your e-mail or account identifiers. Answers may contain mistakes and are not automated decisions with legal effects on you.",
            "The AI coaches are fictional characters inspired by public figures of the scene; they have no connection with those people.",
          ],
        },
        {
          h: "5. Who we share it with",
          p: [
            "Only with providers that process data on our behalf, under contract and with security measures:",
            "• Lovable Cloud (hosting, database and file storage);",
            "• Railway (demo processing);",
            "• OpenRouter (AI answer generation);",
            "• Hostinger (e-mail delivery);",
            "• Valve/Steam and FACEIT, only when you use sign-in or account linking with them.",
            "We do not sell personal data. Some providers may process data outside the European Economic Area; in those cases we rely on GDPR safeguards such as standard contractual clauses.",
          ],
        },
        {
          h: "6. How long we keep it",
          p: [
            "• Account, matches and conversations: while the account exists. You can delete Coach conversations at any time.",
            "• Dissolved teams: team data is deleted 30 days after dissolution.",
            "• Security and e-mail logs: for as long as security and legal obligations require, then deleted or anonymised.",
            "When an account is deleted, its data is erased; matches shared with other players are kept for them, with references to the deleted account anonymised.",
          ],
        },
        {
          h: "7. Your rights",
          p: [
            `You can request access, rectification, erasure, portability, restriction or objection, and withdraw consent, by writing to ${PE}. We answer within the legal deadline.`,
            "You may also complain to a supervisory authority: CNPD (Portugal) or, in Brazil, ANPD.",
          ],
        },
        {
          h: "8. Cookies and local storage",
          p: [
            "We only use what the app needs to work: your sign-in session, your chosen language and interface preferences. We use no advertising or third-party tracking cookies.",
          ],
        },
        {
          h: "9. Minimum age",
          p: [
            "The service is intended for people aged 13 or over. Between 13 and 18, use requires the consent of a parent or guardian.",
          ],
        },
        {
          h: "10. Security",
          p: [
            "We apply row-level access control in the database, encrypted connections, secrets kept out of the code and audit logs of administrative actions. No system is infallible; if an incident affects your data, we will notify you as the law requires.",
          ],
        },
        {
          h: "11. Changes",
          p: [
            "We may update this policy. The date at the top shows the version in force; relevant changes are announced in the app or by e-mail.",
          ],
        },
      ],
    },
    terms: {
      title: "Terms of Use",
      intro: `These terms govern the use of CS2 PRO (gamepro.network), provided by ${C}. By creating an account or using the service, you agree to them.`,
      sections: [
        {
          h: "1. The service",
          p: [
            "CS2 PRO analyses Counter-Strike 2 demos you upload or import and provides metrics, training recommendations, an AI Coach and tools for teams.",
          ],
        },
        {
          h: "2. Who may use it",
          p: [
            "You must be at least 13. Under 18, you may only use the service with the consent of a parent or guardian, who is responsible for that use.",
          ],
        },
        {
          h: "3. Your account",
          p: [
            "You are responsible for your password and for what happens in your account. Tell us at " +
              SE +
              " if you suspect misuse. The linked Steam account identifies you in matches and cannot be swapped by the user.",
          ],
        },
        {
          h: "4. Content you upload",
          p: [
            "You may only upload demos and content you have the right to use. You keep ownership and allow us to store and process them to provide the service.",
          ],
        },
        {
          h: "5. Prohibited use",
          p: [
            "• Using the service for cheating, developing cheats or harming other players;",
            "• Trying to access accounts, data or areas without authorisation, bypassing limits or automating access (scraping);",
            "• Impersonating others or linking game identities that are not yours;",
            "• Posting illegal or offensive content or content that infringes third-party rights.",
          ],
        },
        {
          h: "6. AI Coach and Team Assistant",
          p: [
            "Answers are generated by artificial intelligence from your data and may contain mistakes. They are training guidance, not guarantees of results. The coach characters are fictional and have no connection with the real people who inspired them.",
          ],
        },
        {
          h: "7. Teams",
          p: [
            "Whoever creates or manages a team is responsible for its invites, roles and content. A dissolved team's data is deleted after 30 days.",
          ],
        },
        {
          h: "8. Third-party trademarks",
          p: [
            "Counter-Strike, Steam, FACEIT and Gamers Club are trademarks of their respective owners. CS2 PRO is not affiliated with, sponsored or endorsed by them.",
          ],
        },
        {
          h: "9. Suspension and termination",
          p: [
            "We may suspend or close accounts that breach these terms or put the security of the service at risk, with notice where possible. You may stop using the service and ask for account deletion at any time.",
          ],
        },
        {
          h: "10. Liability",
          p: [
            "The service is provided as is, with reasonable efforts on availability and accuracy. To the extent permitted by law, we are not liable for indirect losses. Nothing in these terms limits the rights the law grants consumers.",
          ],
        },
        {
          h: "11. Changes",
          p: [
            "We may change these terms; relevant changes are announced in advance in the app or by e-mail.",
          ],
        },
        {
          h: "12. Governing law and jurisdiction",
          p: [
            "Portuguese law applies. The courts of Lisbon, Portugal, have jurisdiction, without prejudice to mandatory rules that give consumers the right to sue in their place of residence.",
            `Contact: ${SE}.`,
          ],
        },
      ],
    },
  },
  es: {
    privacy: {
      title: "Política de Privacidad",
      intro: `Esta política explica cómo ${C} trata tus datos personales en CS2 PRO (gamepro.network). Sigue el Reglamento General de Protección de Datos de la Unión Europea (RGPD) y, para usuarios en Brasil, la Ley General de Protección de Datos (LGPD).`,
      sections: [
        {
          h: "1. Quién es el responsable",
          p: [
            `${C} es la responsable del tratamiento. Para cualquier asunto de privacidad, escribe a ${PE}.`,
          ],
        },
        {
          h: "2. Qué datos tratamos",
          p: [
            "• Cuenta: e-mail, contraseña (guardada solo como hash por el servicio de autenticación), nickname, foto de perfil e idioma.",
            "• Identidades de juego que vinculas: SteamID confirmado por el inicio de sesión oficial de Steam (OpenID) y tu cuenta FACEIT, si usas el inicio de sesión FACEIT.",
            "• Demos que subes o importas y los datos extraídos de ellas (rondas, eventos, métricas). Una demo contiene los nicknames y SteamIDs de todos los jugadores de la partida; los usamos solo para construir el análisis de la partida.",
            "• Conversaciones con el AI Coach y con el Asistente Técnico del equipo.",
            "• Datos de equipos: pertenencia, roles, invitaciones, calendario, pizarras tácticas y comentarios.",
            "• Datos técnicos y de seguridad: registros de acceso, dirección IP al crear la cuenta y en el último acceso, eventos de envío de e-mail.",
          ],
        },
        {
          h: "3. Para qué los usamos y con qué base legal",
          p: [
            "• Prestar el servicio que pediste (cuenta, análisis de tus partidas, Coach, equipos): ejecución del contrato.",
            "• Seguridad, prevención de fraude y abuso, auditoría: interés legítimo y obligaciones legales.",
            "• E-mails de servicio (confirmación, avisos de cuenta y de equipo): ejecución del contrato.",
            "• Comunicaciones de marketing: solo con tu consentimiento, que nunca viene premarcado y puedes retirar en cualquier momento.",
          ],
        },
        {
          h: "4. Inteligencia artificial",
          p: [
            "Las respuestas del AI Coach y del Asistente Técnico las generan modelos de lenguaje a los que accedemos mediante OpenRouter. Enviamos tu pregunta y un resumen de tus métricas (o de las del equipo); no enviamos tu e-mail ni identificadores de cuenta. Las respuestas pueden contener errores y no son decisiones automatizadas con efectos jurídicos sobre ti.",
            "Los entrenadores IA son personajes ficticios inspirados en figuras públicas de la escena; no tienen relación con esas personas.",
          ],
        },
        {
          h: "5. Con quién los compartimos",
          p: [
            "Solo con proveedores que tratan datos en nuestro nombre, con contrato y medidas de seguridad:",
            "• Lovable Cloud (alojamiento, base de datos y almacenamiento de archivos);",
            "• Railway (procesamiento de las demos);",
            "• OpenRouter (generación de las respuestas de IA);",
            "• Hostinger (envío de e-mails);",
            "• Valve/Steam y FACEIT, solo cuando usas el inicio de sesión o la vinculación con ellos.",
            "No vendemos datos personales. Algunos proveedores pueden tratar datos fuera del Espacio Económico Europeo; en esos casos usamos las garantías del RGPD, como las cláusulas contractuales tipo.",
          ],
        },
        {
          h: "6. Cuánto tiempo los conservamos",
          p: [
            "• Cuenta, partidas y conversaciones: mientras exista la cuenta. Puedes borrar conversaciones del Coach en cualquier momento.",
            "• Equipos disueltos: los datos del equipo se borran 30 días después de la disolución.",
            "• Registros de seguridad y de e-mail: el tiempo necesario para la seguridad y las obligaciones legales; después se borran o anonimizan.",
            "Cuando se elimina una cuenta, sus datos se borran; las partidas compartidas con otros jugadores se conservan para ellos, con las referencias a la cuenta eliminada anonimizadas.",
          ],
        },
        {
          h: "7. Tus derechos",
          p: [
            `Puedes solicitar acceso, rectificación, supresión, portabilidad, limitación u oposición, y retirar consentimientos, escribiendo a ${PE}. Respondemos en el plazo legal.`,
            "También puedes reclamar ante la autoridad de control: CNPD (Portugal) o, en Brasil, ANPD.",
          ],
        },
        {
          h: "8. Cookies y almacenamiento local",
          p: [
            "Solo usamos lo necesario para que la aplicación funcione: la sesión iniciada, el idioma elegido y preferencias de interfaz. No usamos cookies publicitarias ni de seguimiento de terceros.",
          ],
        },
        {
          h: "9. Edad mínima",
          p: [
            "El servicio está dirigido a mayores de 13 años. Entre 13 y 18 años, el uso requiere el consentimiento de los padres o tutores.",
          ],
        },
        {
          h: "10. Seguridad",
          p: [
            "Aplicamos control de acceso por fila en la base de datos, conexiones cifradas, secretos fuera del código y registros de auditoría de las acciones administrativas. Ningún sistema es infalible; si un incidente afecta a tus datos, te avisaremos según la ley.",
          ],
        },
        {
          h: "11. Cambios",
          p: [
            "Podemos actualizar esta política. La fecha de arriba indica la versión vigente; los cambios relevantes se avisan en la aplicación o por e-mail.",
          ],
        },
      ],
    },
    terms: {
      title: "Términos de Uso",
      intro: `Estos términos regulan el uso de CS2 PRO (gamepro.network), ofrecido por ${C}. Al crear una cuenta o usar el servicio, los aceptas.`,
      sections: [
        {
          h: "1. El servicio",
          p: [
            "CS2 PRO analiza demos de Counter-Strike 2 que subes o importas y ofrece métricas, recomendaciones de entrenamiento, un AI Coach y herramientas para equipos.",
          ],
        },
        {
          h: "2. Quién puede usarlo",
          p: [
            "Debes tener al menos 13 años. Los menores de 18 años solo pueden usarlo con el consentimiento de sus padres o tutores, que responden por ese uso.",
          ],
        },
        {
          h: "3. Tu cuenta",
          p: [
            "Eres responsable de tu contraseña y de lo que ocurra en tu cuenta. Avísanos en " +
              SE +
              " si sospechas un uso indebido. La cuenta de Steam vinculada te identifica en las partidas y el usuario no puede cambiarla.",
          ],
        },
        {
          h: "4. Contenido que subes",
          p: [
            "Solo puedes subir demos y contenidos que tengas derecho a usar. Sigues siendo su titular y nos autorizas a almacenarlos y procesarlos para prestar el servicio.",
          ],
        },
        {
          h: "5. Uso prohibido",
          p: [
            "• Usar el servicio para hacer trampas, desarrollar cheats o perjudicar a otros jugadores;",
            "• Intentar acceder a cuentas, datos o áreas sin autorización, eludir límites o automatizar el acceso (scraping);",
            "• Suplantar a otras personas o vincular identidades de juego que no son tuyas;",
            "• Publicar contenido ilegal, ofensivo o que vulnere derechos de terceros.",
          ],
        },
        {
          h: "6. AI Coach y Asistente Técnico",
          p: [
            "Las respuestas las genera una inteligencia artificial a partir de tus datos y pueden contener errores. Son orientaciones de entrenamiento, no garantías de resultados. Los personajes de entrenador son ficticios y no tienen relación con las personas reales que los inspiran.",
          ],
        },
        {
          h: "7. Equipos",
          p: [
            "Quien crea o administra un equipo es responsable de sus invitaciones, roles y contenido. Los datos de un equipo disuelto se borran a los 30 días.",
          ],
        },
        {
          h: "8. Marcas de terceros",
          p: [
            "Counter-Strike, Steam, FACEIT y Gamers Club son marcas de sus respectivos titulares. CS2 PRO no está afiliado, patrocinado ni aprobado por ellos.",
          ],
        },
        {
          h: "9. Suspensión y cierre",
          p: [
            "Podemos suspender o cerrar cuentas que incumplan estos términos o pongan en riesgo la seguridad del servicio, avisando cuando sea posible. Puedes dejar de usar el servicio y pedir la eliminación de tu cuenta en cualquier momento.",
          ],
        },
        {
          h: "10. Responsabilidad",
          p: [
            "El servicio se ofrece tal cual, con esfuerzos razonables de disponibilidad y exactitud. En la medida permitida por la ley, no respondemos de pérdidas indirectas. Nada en estos términos limita los derechos que la ley reconoce a los consumidores.",
          ],
        },
        {
          h: "11. Cambios",
          p: [
            "Podemos cambiar estos términos; los cambios relevantes se avisan con antelación en la aplicación o por e-mail.",
          ],
        },
        {
          h: "12. Ley aplicable y jurisdicción",
          p: [
            "Se aplica la ley portuguesa. Son competentes los tribunales de Lisboa, Portugal, sin perjuicio de las normas imperativas que permiten a los consumidores litigar en su domicilio.",
            `Contacto: ${SE}.`,
          ],
        },
      ],
    },
  },
  fr: {
    privacy: {
      title: "Politique de confidentialité",
      intro: `Cette politique explique comment ${C} traite tes données personnelles dans CS2 PRO (gamepro.network). Elle suit le Règlement général sur la protection des données de l'Union européenne (RGPD) et, pour les utilisateurs au Brésil, la loi générale de protection des données (LGPD).`,
      sections: [
        {
          h: "1. Qui est responsable",
          p: [
            `${C} est responsable du traitement. Pour toute question de confidentialité, écris à ${PE}.`,
          ],
        },
        {
          h: "2. Quelles données nous traitons",
          p: [
            "• Compte : e-mail, mot de passe (conservé uniquement sous forme de hash par le service d'authentification), pseudo, photo de profil et langue.",
            "• Identités de jeu que tu associes : SteamID confirmé par la connexion officielle Steam (OpenID) et ton compte FACEIT, si tu utilises la connexion FACEIT.",
            "• Les démos que tu envoies ou importes et les données qui en sont extraites (rounds, événements, statistiques). Une démo contient les pseudos et SteamIDs de tous les joueurs du match ; nous ne les utilisons que pour construire l'analyse du match.",
            "• Les conversations avec l'AI Coach et avec l'Assistant d'équipe.",
            "• Données d'équipe : appartenance, rôles, invitations, calendrier, tableaux tactiques et commentaires.",
            "• Données techniques et de sécurité : journaux d'accès, adresse IP à la création du compte et au dernier accès, événements d'envoi d'e-mails.",
          ],
        },
        {
          h: "3. Pourquoi nous les utilisons et sur quelle base légale",
          p: [
            "• Fournir le service demandé (compte, analyse de tes matchs, Coach, équipes) : exécution du contrat.",
            "• Sécurité, prévention de la fraude et des abus, audit : intérêt légitime et obligations légales.",
            "• E-mails de service (confirmation, avis de compte et d'équipe) : exécution du contrat.",
            "• Communications marketing : uniquement avec ton consentement, jamais pré-coché et révocable à tout moment.",
          ],
        },
        {
          h: "4. Intelligence artificielle",
          p: [
            "Les réponses de l'AI Coach et de l'Assistant d'équipe sont générées par des modèles de langage accessibles via OpenRouter. Nous envoyons ta question et un résumé de tes statistiques (ou de celles de l'équipe) ; nous n'envoyons ni ton e-mail ni tes identifiants de compte. Les réponses peuvent contenir des erreurs et ne sont pas des décisions automatisées produisant des effets juridiques à ton égard.",
            "Les coachs IA sont des personnages fictifs inspirés de figures publiques de la scène ; ils n'ont aucun lien avec ces personnes.",
          ],
        },
        {
          h: "5. Avec qui nous les partageons",
          p: [
            "Uniquement avec des prestataires qui traitent les données pour notre compte, sous contrat et avec des mesures de sécurité :",
            "• Lovable Cloud (hébergement, base de données et stockage de fichiers) ;",
            "• Railway (traitement des démos) ;",
            "• OpenRouter (génération des réponses d'IA) ;",
            "• Hostinger (envoi d'e-mails) ;",
            "• Valve/Steam et FACEIT, uniquement lorsque tu utilises la connexion ou l'association avec ces services.",
            "Nous ne vendons pas de données personnelles. Certains prestataires peuvent traiter des données hors de l'Espace économique européen ; nous nous appuyons alors sur les garanties du RGPD, comme les clauses contractuelles types.",
          ],
        },
        {
          h: "6. Combien de temps nous les conservons",
          p: [
            "• Compte, matchs et conversations : tant que le compte existe. Tu peux supprimer les conversations du Coach à tout moment.",
            "• Équipes dissoutes : les données de l'équipe sont supprimées 30 jours après la dissolution.",
            "• Journaux de sécurité et d'e-mails : le temps nécessaire à la sécurité et aux obligations légales, puis supprimés ou anonymisés.",
            "Lorsqu'un compte est supprimé, ses données sont effacées ; les matchs partagés avec d'autres joueurs sont conservés pour eux, avec les références au compte supprimé anonymisées.",
          ],
        },
        {
          h: "7. Tes droits",
          p: [
            `Tu peux demander l'accès, la rectification, l'effacement, la portabilité, la limitation ou l'opposition, et retirer ton consentement, en écrivant à ${PE}. Nous répondons dans le délai légal.`,
            "Tu peux aussi saisir une autorité de contrôle : la CNPD (Portugal) ou, au Brésil, l'ANPD.",
          ],
        },
        {
          h: "8. Cookies et stockage local",
          p: [
            "Nous n'utilisons que le nécessaire au fonctionnement : ta session de connexion, la langue choisie et des préférences d'interface. Nous n'utilisons aucun cookie publicitaire ni de suivi tiers.",
          ],
        },
        {
          h: "9. Âge minimum",
          p: [
            "Le service s'adresse aux personnes de 13 ans et plus. Entre 13 et 18 ans, l'utilisation nécessite le consentement des parents ou du représentant légal.",
          ],
        },
        {
          h: "10. Sécurité",
          p: [
            "Nous appliquons un contrôle d'accès par ligne dans la base de données, des connexions chiffrées, des secrets hors du code et des journaux d'audit des actions administratives. Aucun système n'est infaillible ; si un incident touche tes données, nous t'en informerons conformément à la loi.",
          ],
        },
        {
          h: "11. Modifications",
          p: [
            "Nous pouvons mettre à jour cette politique. La date en haut indique la version en vigueur ; les changements importants sont annoncés dans l'application ou par e-mail.",
          ],
        },
      ],
    },
    terms: {
      title: "Conditions d'utilisation",
      intro: `Ces conditions régissent l'utilisation de CS2 PRO (gamepro.network), fourni par ${C}. En créant un compte ou en utilisant le service, tu les acceptes.`,
      sections: [
        {
          h: "1. Le service",
          p: [
            "CS2 PRO analyse les démos Counter-Strike 2 que tu envoies ou importes et fournit des statistiques, des recommandations d'entraînement, un AI Coach et des outils pour les équipes.",
          ],
        },
        {
          h: "2. Qui peut l'utiliser",
          p: [
            "Tu dois avoir au moins 13 ans. Avant 18 ans, l'utilisation n'est possible qu'avec le consentement des parents ou du représentant légal, qui en répondent.",
          ],
        },
        {
          h: "3. Ton compte",
          p: [
            "Tu es responsable de ton mot de passe et de ce qui se passe sur ton compte. Préviens-nous à " +
              SE +
              " si tu soupçonnes une utilisation abusive. Le compte Steam associé t'identifie dans les matchs et ne peut pas être changé par l'utilisateur.",
          ],
        },
        {
          h: "4. Contenu que tu envoies",
          p: [
            "Tu ne peux envoyer que des démos et contenus que tu as le droit d'utiliser. Tu en restes titulaire et nous autorises à les stocker et les traiter pour fournir le service.",
          ],
        },
        {
          h: "5. Utilisations interdites",
          p: [
            "• Utiliser le service pour tricher, développer des cheats ou nuire à d'autres joueurs ;",
            "• Tenter d'accéder sans autorisation à des comptes, données ou zones, contourner des limites ou automatiser l'accès (scraping) ;",
            "• Usurper l'identité d'autrui ou associer des identités de jeu qui ne sont pas les tiennes ;",
            "• Publier un contenu illégal, offensant ou portant atteinte aux droits de tiers.",
          ],
        },
        {
          h: "6. AI Coach et Assistant d'équipe",
          p: [
            "Les réponses sont générées par une intelligence artificielle à partir de tes données et peuvent contenir des erreurs. Ce sont des conseils d'entraînement, pas des garanties de résultat. Les personnages de coach sont fictifs et n'ont aucun lien avec les personnes réelles qui les ont inspirés.",
          ],
        },
        {
          h: "7. Équipes",
          p: [
            "Qui crée ou gère une équipe est responsable de ses invitations, rôles et contenus. Les données d'une équipe dissoute sont supprimées après 30 jours.",
          ],
        },
        {
          h: "8. Marques de tiers",
          p: [
            "Counter-Strike, Steam, FACEIT et Gamers Club sont des marques de leurs titulaires respectifs. CS2 PRO n'est ni affilié, ni sponsorisé, ni approuvé par eux.",
          ],
        },
        {
          h: "9. Suspension et résiliation",
          p: [
            "Nous pouvons suspendre ou fermer les comptes qui enfreignent ces conditions ou mettent en danger la sécurité du service, avec préavis lorsque c'est possible. Tu peux cesser d'utiliser le service et demander la suppression de ton compte à tout moment.",
          ],
        },
        {
          h: "10. Responsabilité",
          p: [
            "Le service est fourni en l'état, avec des efforts raisonnables de disponibilité et d'exactitude. Dans la mesure permise par la loi, nous ne répondons pas des dommages indirects. Rien dans ces conditions ne limite les droits que la loi accorde aux consommateurs.",
          ],
        },
        {
          h: "11. Modifications",
          p: [
            "Nous pouvons modifier ces conditions ; les changements importants sont annoncés à l'avance dans l'application ou par e-mail.",
          ],
        },
        {
          h: "12. Droit applicable et juridiction",
          p: [
            "Le droit portugais s'applique. Les tribunaux de Lisbonne (Portugal) sont compétents, sans préjudice des règles impératives permettant aux consommateurs d'agir devant le tribunal de leur domicile.",
            `Contact : ${SE}.`,
          ],
        },
      ],
    },
  },
};

export function isLegalLocale(v: unknown): v is LegalLocale {
  return typeof v === "string" && (LEGAL_LOCALES as readonly string[]).includes(v);
}
