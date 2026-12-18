/**
 * Account reengagement and account-status e-mails (2026-12-10), in the account's own language.
 *
 *  - Reminders at 7 / 14 / 21 / 28 days without access (stages 1–4). Persuasive but honest: only
 *    real product facts, no invented numbers. Each has a one-click sign-in button and a link to
 *    stop receiving the reminders.
 *  - Final notice (stage 4 for accounts that opted out): plain service notice before deactivation.
 *  - Status notices: deactivated for inactivity (sign-in button → reactivation flow), deactivated
 *    by an administrator (support button), reactivated by an administrator or by a new demo
 *    (sign-in button).
 */
import {
  button,
  divider,
  fallbackLink,
  heading,
  muted,
  notice,
  paragraph,
} from "./email.components";
import { renderEmailLayout } from "./email.layout";
import { EMAIL_THEME as T, escapeHtml } from "./email.theme";
import type { EmailLocale } from "./email.locale";

export type ReminderStage = 1 | 2 | 3 | 4;
export type AccountNoticeEvent =
  | "final_notice"
  | "deactivated_inactivity"
  | "deactivated_admin"
  | "reactivated_admin"
  | "reactivated_demo";

type Copy = {
  subject: string;
  preheader: string;
  title: string;
  paragraphs: string[];
  highlight?: string;
  cta: string;
};

export const REMINDER_COPY: Record<ReminderStage, Record<EmailLocale, Copy>> = {
  1: {
    "pt-BR": {
      subject: "{name}, sua próxima partida pode mudar seu Score",
      preheader: "Seu CS2 INSIGHTS está pronto para a próxima análise.",
      title: "Seu progresso está te esperando",
      paragraphs: [
        "Faz uma semana que você não aparece por aqui — e o seu CS2 INSIGHTS Score, o seu Player DNA e o seu plano de treino continuam exatamente onde você deixou.",
        "Cada demo nova deixa o seu diagnóstico mais preciso: mostra o que melhorou, o que ainda custa rounds e qual é o próximo passo do seu treino. Quem analisa partidas com frequência enxerga padrões que passam despercebidos jogando no automático.",
      ],
      highlight:
        "Leva menos de um minuto: entre, envie a demo da última partida e veja o que ela revela.",
      cta: "Voltar para o meu painel",
    },
    "pt-PT": {
      subject: "{name}, a sua próxima partida pode mudar o seu Score",
      preheader: "O seu CS2 INSIGHTS está pronto para a próxima análise.",
      title: "O seu progresso está à sua espera",
      paragraphs: [
        "Há uma semana que não aparece por cá — e o seu CS2 INSIGHTS Score, o seu Player DNA e o seu plano de treino continuam exatamente onde os deixou.",
        "Cada demo nova torna o seu diagnóstico mais preciso: mostra o que melhorou, o que ainda custa rondas e qual é o próximo passo do seu treino. Quem analisa partidas com frequência vê padrões que passam despercebidos a jogar em piloto automático.",
      ],
      highlight:
        "Demora menos de um minuto: entre, envie a demo da última partida e veja o que ela revela.",
      cta: "Voltar ao meu painel",
    },
    en: {
      subject: "{name}, your next match could move your Score",
      preheader: "Your CS2 INSIGHTS is ready for the next analysis.",
      title: "Your progress is waiting for you",
      paragraphs: [
        "It's been a week since your last visit — and your CS2 INSIGHTS Score, your Player DNA and your training plan are exactly where you left them.",
        "Every new demo makes your diagnosis sharper: it shows what improved, what still costs you rounds and what the next step of your training is. Players who review their matches regularly spot patterns that go unnoticed on autopilot.",
      ],
      highlight:
        "It takes less than a minute: sign in, upload your latest demo and see what it reveals.",
      cta: "Back to my dashboard",
    },
    es: {
      subject: "{name}, tu próxima partida puede cambiar tu Score",
      preheader: "Tu CS2 INSIGHTS está listo para el próximo análisis.",
      title: "Tu progreso te está esperando",
      paragraphs: [
        "Hace una semana que no pasas por aquí — y tu CS2 INSIGHTS Score, tu Player DNA y tu plan de entrenamiento siguen exactamente donde los dejaste.",
        "Cada demo nueva hace tu diagnóstico más preciso: muestra lo que mejoró, lo que todavía te cuesta rondas y cuál es el siguiente paso de tu entrenamiento. Quien analiza sus partidas con frecuencia ve patrones que pasan desapercibidos jugando en automático.",
      ],
      highlight:
        "Te lleva menos de un minuto: entra, sube la demo de tu última partida y mira lo que revela.",
      cta: "Volver a mi panel",
    },
    fr: {
      subject: "{name}, ton prochain match peut faire bouger ton Score",
      preheader: "Ton CS2 INSIGHTS est prêt pour la prochaine analyse.",
      title: "Ta progression t'attend",
      paragraphs: [
        "Ça fait une semaine que tu n'es pas passé — et ton CS2 INSIGHTS Score, ton Player DNA et ton plan d'entraînement sont exactement là où tu les as laissés.",
        "Chaque nouvelle démo rend ton diagnostic plus précis : elle montre ce qui s'est amélioré, ce qui te coûte encore des rounds et la prochaine étape de ton entraînement. Ceux qui analysent leurs matchs régulièrement repèrent des schémas qui passent inaperçus en pilote automatique.",
      ],
      highlight:
        "Ça prend moins d'une minute : connecte-toi, envoie la démo de ton dernier match et découvre ce qu'elle révèle.",
      cta: "Retour à mon tableau de bord",
    },
  },
  2: {
    "pt-BR": {
      subject: "Duas semanas sem treino: o que isso está custando no seu jogo",
      preheader: "Evolução no CS2 é constância. Retome de onde parou.",
      title: "Quem evolui no CS2 não para",
      paragraphs: [
        "Faz duas semanas que você não analisa uma partida. No CS2, evolução vem de constância: os mesmos erros de posicionamento, de utilitária e de timing se repetem até alguém apontar.",
        "Seu plano de treino foi montado a partir das SUAS partidas. Ele continua aí, pronto para mostrar exatamente onde você está perdendo rounds — e o que fazer na próxima sessão.",
      ],
      highlight: "Não deixe o ritmo cair: uma demo agora já atualiza seu diagnóstico.",
      cta: "Retomar meu treino",
    },
    "pt-PT": {
      subject: "Duas semanas sem treino: o que isso está a custar ao seu jogo",
      preheader: "Evoluir no CS2 é constância. Retome de onde parou.",
      title: "Quem evolui no CS2 não para",
      paragraphs: [
        "Há duas semanas que não analisa uma partida. No CS2, a evolução vem da constância: os mesmos erros de posicionamento, de utilitários e de timing repetem-se até alguém os apontar.",
        "O seu plano de treino foi construído a partir das SUAS partidas. Continua aí, pronto para mostrar exatamente onde está a perder rondas — e o que fazer na próxima sessão.",
      ],
      highlight: "Não deixe o ritmo cair: uma demo agora já atualiza o seu diagnóstico.",
      cta: "Retomar o meu treino",
    },
    en: {
      subject: "Two weeks off: what it's costing your game",
      preheader: "Improving at CS2 is about consistency. Pick up where you left off.",
      title: "Players who improve don't stop",
      paragraphs: [
        "It's been two weeks since you last reviewed a match. In CS2, improvement comes from consistency: the same positioning, utility and timing mistakes repeat until someone points them out.",
        "Your training plan was built from YOUR matches. It's still there, ready to show you exactly where you're losing rounds — and what to do in your next session.",
      ],
      highlight: "Don't lose your rhythm: one demo now already updates your diagnosis.",
      cta: "Resume my training",
    },
    es: {
      subject: "Dos semanas sin entrenar: lo que le está costando a tu juego",
      preheader: "Mejorar en CS2 es constancia. Retoma donde lo dejaste.",
      title: "Quien mejora en CS2 no se detiene",
      paragraphs: [
        "Hace dos semanas que no analizas una partida. En CS2, la mejora viene de la constancia: los mismos errores de posicionamiento, de utilidad y de timing se repiten hasta que alguien los señala.",
        "Tu plan de entrenamiento se construyó a partir de TUS partidas. Sigue ahí, listo para mostrarte exactamente dónde pierdes rondas — y qué hacer en tu próxima sesión.",
      ],
      highlight: "No pierdas el ritmo: una demo ahora ya actualiza tu diagnóstico.",
      cta: "Retomar mi entrenamiento",
    },
    fr: {
      subject: "Deux semaines sans entraînement : ce que ça coûte à ton jeu",
      preheader: "Progresser sur CS2, c'est de la régularité. Reprends là où tu t'es arrêté.",
      title: "Ceux qui progressent ne s'arrêtent pas",
      paragraphs: [
        "Ça fait deux semaines que tu n'as pas analysé de match. Sur CS2, la progression vient de la régularité : les mêmes erreurs de placement, d'utilitaires et de timing se répètent tant que personne ne les signale.",
        "Ton plan d'entraînement a été construit à partir de TES matchs. Il est toujours là, prêt à te montrer exactement où tu perds des rounds — et quoi faire à ta prochaine session.",
      ],
      highlight:
        "Ne casse pas ton rythme : une démo maintenant suffit à mettre ton diagnostic à jour.",
      cta: "Reprendre mon entraînement",
    },
  },
  3: {
    "pt-BR": {
      subject: "Seu Coach separou o próximo passo — só falta você",
      preheader: "Seu AI Coach conhece o seu jogo. Ele está pronto quando você estiver.",
      title: "Seu Coach está pronto quando você estiver",
      paragraphs: [
        "Três semanas longe. Nesse tempo, seu AI Coach continua com todo o histórico do seu jogo: seus pontos fortes, os erros que mais se repetem e o plano que vocês montaram juntos.",
        "Pergunte o que quiser sobre as suas partidas — por que perdeu aquele round, como melhorar no seu mapa mais fraco, o que treinar hoje. As respostas partem dos SEUS dados, não de dicas genéricas.",
      ],
      highlight:
        "Volte agora e faça uma pergunta ao seu Coach: em segundos você sabe o que treinar.",
      cta: "Falar com o meu Coach",
    },
    "pt-PT": {
      subject: "O seu Coach preparou o próximo passo — só falta voltar",
      preheader: "O seu AI Coach conhece o seu jogo. Está pronto quando estiver.",
      title: "O seu Coach está pronto quando estiver",
      paragraphs: [
        "Três semanas longe. Durante este tempo, o seu AI Coach mantém todo o histórico do seu jogo: os seus pontos fortes, os erros que mais se repetem e o plano que construíram juntos.",
        "Pergunte o que quiser sobre as suas partidas — porque perdeu aquela ronda, como melhorar no seu mapa mais fraco, o que treinar hoje. As respostas partem dos SEUS dados, não de dicas genéricas.",
      ],
      highlight: "Volte agora e faça uma pergunta ao seu Coach: em segundos sabe o que treinar.",
      cta: "Falar com o meu Coach",
    },
    en: {
      subject: "Your Coach has your next step ready — it just needs you",
      preheader: "Your AI Coach knows your game. It's ready when you are.",
      title: "Your Coach is ready when you are",
      paragraphs: [
        "Three weeks away. All this time, your AI Coach has kept your whole history: your strengths, the mistakes you repeat most and the plan you built together.",
        "Ask anything about your matches — why you lost that round, how to improve on your weakest map, what to practise today. The answers come from YOUR data, not generic tips.",
      ],
      highlight:
        "Come back now and ask your Coach one question: in seconds you'll know what to practise.",
      cta: "Talk to my Coach",
    },
    es: {
      subject: "Tu Coach preparó tu próximo paso — solo faltas tú",
      preheader: "Tu AI Coach conoce tu juego. Está listo cuando tú lo estés.",
      title: "Tu Coach está listo cuando tú lo estés",
      paragraphs: [
        "Tres semanas fuera. Durante este tiempo, tu AI Coach conserva todo tu historial: tus puntos fuertes, los errores que más repites y el plan que armaron juntos.",
        "Pregunta lo que quieras sobre tus partidas — por qué perdiste esa ronda, cómo mejorar en tu peor mapa, qué entrenar hoy. Las respuestas salen de TUS datos, no de consejos genéricos.",
      ],
      highlight: "Vuelve ahora y hazle una pregunta a tu Coach: en segundos sabrás qué entrenar.",
      cta: "Hablar con mi Coach",
    },
    fr: {
      subject: "Ton Coach a préparé ta prochaine étape — il ne manque que toi",
      preheader: "Ton AI Coach connaît ton jeu. Il est prêt quand tu l'es.",
      title: "Ton Coach est prêt quand tu l'es",
      paragraphs: [
        "Trois semaines d'absence. Pendant ce temps, ton AI Coach a gardé tout ton historique : tes points forts, les erreurs que tu répètes le plus et le plan que vous avez construit ensemble.",
        "Pose-lui n'importe quelle question sur tes matchs — pourquoi tu as perdu ce round, comment progresser sur ta pire map, quoi travailler aujourd'hui. Les réponses viennent de TES données, pas de conseils génériques.",
      ],
      highlight:
        "Reviens maintenant et pose une question à ton Coach : en quelques secondes, tu sauras quoi travailler.",
      cta: "Parler à mon Coach",
    },
  },
  4: {
    "pt-BR": {
      subject: "Última chamada: sua conta CS2 INSIGHTS será desativada em 2 dias",
      preheader: "Um clique mantém sua conta, seu Score e seu histórico ativos.",
      title: "Não perca o que você construiu",
      paragraphs: [
        "Faz quase 30 dias que você não entra. Pelas regras da plataforma, contas sem acesso por 30 dias são desativadas — e a sua chega lá em 2 dias.",
        "Tudo o que você construiu continua guardado: partidas analisadas, CS2 INSIGHTS Score, Player DNA, plano de treino e conversas com o Coach. Para manter a conta ativa, basta entrar uma vez — o botão abaixo já te leva direto, sem senha.",
      ],
      highlight: "Um clique agora e nada muda. Depois do prazo, voltar exige enviar uma demo nova.",
      cta: "Manter minha conta ativa",
    },
    "pt-PT": {
      subject: "Último aviso: a sua conta CS2 INSIGHTS será desativada dentro de 2 dias",
      preheader: "Um clique mantém a sua conta, o seu Score e o seu histórico ativos.",
      title: "Não perca o que construiu",
      paragraphs: [
        "Há quase 30 dias que não entra. Pelas regras da plataforma, as contas sem acesso durante 30 dias são desativadas — e a sua chega lá dentro de 2 dias.",
        "Tudo o que construiu continua guardado: partidas analisadas, CS2 INSIGHTS Score, Player DNA, plano de treino e conversas com o Coach. Para manter a conta ativa, basta entrar uma vez — o botão abaixo leva-o diretamente, sem palavra-passe.",
      ],
      highlight: "Um clique agora e nada muda. Depois do prazo, voltar exige enviar uma demo nova.",
      cta: "Manter a minha conta ativa",
    },
    en: {
      subject: "Last call: your CS2 INSIGHTS account will be deactivated in 2 days",
      preheader: "One click keeps your account, your Score and your history active.",
      title: "Don't lose what you've built",
      paragraphs: [
        "You haven't signed in for almost 30 days. Under the platform rules, accounts without access for 30 days are deactivated — and yours gets there in 2 days.",
        "Everything you've built is still stored: analysed matches, CS2 INSIGHTS Score, Player DNA, training plan and Coach conversations. To keep the account active, just sign in once — the button below takes you straight in, no password needed.",
      ],
      highlight:
        "One click now and nothing changes. After the deadline, coming back requires uploading a new demo.",
      cta: "Keep my account active",
    },
    es: {
      subject: "Último aviso: tu cuenta de CS2 INSIGHTS se desactivará en 2 días",
      preheader: "Un clic mantiene activos tu cuenta, tu Score y tu historial.",
      title: "No pierdas lo que construiste",
      paragraphs: [
        "Hace casi 30 días que no entras. Según las reglas de la plataforma, las cuentas sin acceso durante 30 días se desactivan — y la tuya llega en 2 días.",
        "Todo lo que construiste sigue guardado: partidas analizadas, CS2 INSIGHTS Score, Player DNA, plan de entrenamiento y conversaciones con el Coach. Para mantener la cuenta activa, basta con entrar una vez — el botón de abajo te lleva directo, sin contraseña.",
      ],
      highlight:
        "Un clic ahora y nada cambia. Después del plazo, volver exige subir una demo nueva.",
      cta: "Mantener mi cuenta activa",
    },
    fr: {
      subject: "Dernier rappel : ton compte CS2 INSIGHTS sera désactivé dans 2 jours",
      preheader: "Un clic garde ton compte, ton Score et ton historique actifs.",
      title: "Ne perds pas ce que tu as construit",
      paragraphs: [
        "Ça fait presque 30 jours que tu ne t'es pas connecté. Selon les règles de la plateforme, les comptes sans accès pendant 30 jours sont désactivés — et le tien y arrive dans 2 jours.",
        "Tout ce que tu as construit est conservé : matchs analysés, CS2 INSIGHTS Score, Player DNA, plan d'entraînement et conversations avec le Coach. Pour garder ton compte actif, il suffit de te connecter une fois — le bouton ci-dessous te connecte directement, sans mot de passe.",
      ],
      highlight:
        "Un clic maintenant et rien ne change. Après l'échéance, revenir demandera d'envoyer une nouvelle démo.",
      cta: "Garder mon compte actif",
    },
  },
};

/** 28-day reminder while the 30-day deactivation is switched OFF: no deactivation is announced. */
export const REMINDER_NO_DEACTIVATION_COPY: Record<EmailLocale, Copy> = {
  "pt-BR": {
    subject: "Um mês sem você, {name} — seu jogo ainda tem muito a mostrar",
    preheader: "Seu histórico, seu Score e seu Coach continuam aqui.",
    title: "Faz um mês. Bora retomar?",
    paragraphs: [
      "Já são quase 30 dias desde o seu último acesso. Tudo o que você construiu continua guardado: partidas analisadas, CS2 INSIGHTS Score, Player DNA, plano de treino e conversas com o Coach.",
      "Voltar é simples: entre, envie a demo da sua última partida e veja na hora o que mudou no seu jogo desde a última vez. Um mês de partidas sem análise é um mês de erros que ninguém apontou.",
    ],
    highlight: "Um clique no botão abaixo e você está de volta — sem senha.",
    cta: "Voltar ao CS2 INSIGHTS",
  },
  "pt-PT": {
    subject: "Um mês sem si, {name} — o seu jogo ainda tem muito para mostrar",
    preheader: "O seu histórico, o seu Score e o seu Coach continuam aqui.",
    title: "Passou um mês. Vamos retomar?",
    paragraphs: [
      "Já são quase 30 dias desde o seu último acesso. Tudo o que construiu continua guardado: partidas analisadas, CS2 INSIGHTS Score, Player DNA, plano de treino e conversas com o Coach.",
      "Voltar é simples: entre, envie a demo da sua última partida e veja logo o que mudou no seu jogo desde a última vez. Um mês de partidas sem análise é um mês de erros que ninguém apontou.",
    ],
    highlight: "Um clique no botão abaixo e está de volta — sem palavra-passe.",
    cta: "Voltar ao CS2 INSIGHTS",
  },
  en: {
    subject: "A month without you, {name} — your game still has a lot to show",
    preheader: "Your history, your Score and your Coach are still here.",
    title: "It's been a month. Ready to pick it up?",
    paragraphs: [
      "It's been almost 30 days since your last visit. Everything you built is still stored: analysed matches, CS2 INSIGHTS Score, Player DNA, training plan and Coach conversations.",
      "Coming back is simple: sign in, upload your latest demo and instantly see what changed in your game since last time. A month of matches without review is a month of mistakes nobody pointed out.",
    ],
    highlight: "One click on the button below and you're back — no password needed.",
    cta: "Back to CS2 INSIGHTS",
  },
  es: {
    subject: "Un mes sin ti, {name} — tu juego todavía tiene mucho que mostrar",
    preheader: "Tu historial, tu Score y tu Coach siguen aquí.",
    title: "Ya pasó un mes. ¿Retomamos?",
    paragraphs: [
      "Ya son casi 30 días desde tu último acceso. Todo lo que construiste sigue guardado: partidas analizadas, CS2 INSIGHTS Score, Player DNA, plan de entrenamiento y conversaciones con el Coach.",
      "Volver es simple: entra, sube la demo de tu última partida y mira al instante qué cambió en tu juego desde la última vez. Un mes de partidas sin análisis es un mes de errores que nadie señaló.",
    ],
    highlight: "Un clic en el botón de abajo y estás de vuelta — sin contraseña.",
    cta: "Volver a CS2 INSIGHTS",
  },
  fr: {
    subject: "Un mois sans toi, {name} — ton jeu a encore beaucoup à montrer",
    preheader: "Ton historique, ton Score et ton Coach sont toujours là.",
    title: "Ça fait un mois. On reprend ?",
    paragraphs: [
      "Ça fait presque 30 jours depuis ta dernière visite. Tout ce que tu as construit est conservé : matchs analysés, CS2 INSIGHTS Score, Player DNA, plan d'entraînement et conversations avec le Coach.",
      "Revenir est simple : connecte-toi, envoie la démo de ton dernier match et vois tout de suite ce qui a changé dans ton jeu depuis la dernière fois. Un mois de matchs sans analyse, c'est un mois d'erreurs que personne n'a signalées.",
    ],
    highlight: "Un clic sur le bouton ci-dessous et tu es de retour — sans mot de passe.",
    cta: "Revenir sur CS2 INSIGHTS",
  },
};

export const NOTICE_COPY: Record<AccountNoticeEvent, Record<EmailLocale, Copy>> = {
  final_notice: {
    "pt-BR": {
      subject: "Sua conta CS2 INSIGHTS será desativada em 2 dias",
      preheader: "Aviso de inatividade.",
      title: "Aviso de inatividade",
      paragraphs: [
        "Sua conta está há quase 30 dias sem acesso. Contas sem acesso por 30 dias são desativadas por inatividade; a sua será desativada em 2 dias.",
        "Seus dados continuam guardados. Para manter a conta ativa, basta entrar uma vez antes do prazo.",
      ],
      cta: "Entrar na minha conta",
    },
    "pt-PT": {
      subject: "A sua conta CS2 INSIGHTS será desativada dentro de 2 dias",
      preheader: "Aviso de inatividade.",
      title: "Aviso de inatividade",
      paragraphs: [
        "A sua conta está há quase 30 dias sem acesso. As contas sem acesso durante 30 dias são desativadas por inatividade; a sua será desativada dentro de 2 dias.",
        "Os seus dados continuam guardados. Para manter a conta ativa, basta entrar uma vez antes do prazo.",
      ],
      cta: "Entrar na minha conta",
    },
    en: {
      subject: "Your CS2 INSIGHTS account will be deactivated in 2 days",
      preheader: "Inactivity notice.",
      title: "Inactivity notice",
      paragraphs: [
        "Your account has had no access for almost 30 days. Accounts without access for 30 days are deactivated for inactivity; yours will be deactivated in 2 days.",
        "Your data is still stored. To keep the account active, just sign in once before the deadline.",
      ],
      cta: "Sign in to my account",
    },
    es: {
      subject: "Tu cuenta de CS2 INSIGHTS se desactivará en 2 días",
      preheader: "Aviso de inactividad.",
      title: "Aviso de inactividad",
      paragraphs: [
        "Tu cuenta lleva casi 30 días sin acceso. Las cuentas sin acceso durante 30 días se desactivan por inactividad; la tuya se desactivará en 2 días.",
        "Tus datos siguen guardados. Para mantener la cuenta activa, basta con entrar una vez antes del plazo.",
      ],
      cta: "Entrar en mi cuenta",
    },
    fr: {
      subject: "Ton compte CS2 INSIGHTS sera désactivé dans 2 jours",
      preheader: "Avis d'inactivité.",
      title: "Avis d'inactivité",
      paragraphs: [
        "Ton compte n'a pas été utilisé depuis presque 30 jours. Les comptes sans accès pendant 30 jours sont désactivés pour inactivité ; le tien le sera dans 2 jours.",
        "Tes données sont conservées. Pour garder ton compte actif, il suffit de te connecter une fois avant l'échéance.",
      ],
      cta: "Me connecter à mon compte",
    },
  },
  deactivated_inactivity: {
    "pt-BR": {
      subject: "Sua conta CS2 INSIGHTS foi desativada por inatividade",
      preheader: "Seus dados estão guardados. Veja como reativar.",
      title: "Conta desativada por inatividade",
      paragraphs: [
        "O que aconteceu: sua conta foi desativada.",
        "Por quê: ela ficou 30 dias sem nenhum acesso, mesmo depois dos nossos lembretes. Desativamos contas paradas para proteger os dados de quem não está usando a plataforma.",
        "Seus dados continuam guardados: partidas, CS2 INSIGHTS Score, Player DNA, plano de treino e conversas com o Coach.",
        "Como reativar: clique no botão abaixo (ele já te conecta, sem senha) e envie uma demo nova de uma partida sua. Assim que ela for processada, a conta volta ao normal, com tudo no lugar.",
      ],
      cta: "Reativar minha conta",
    },
    "pt-PT": {
      subject: "A sua conta CS2 INSIGHTS foi desativada por inatividade",
      preheader: "Os seus dados estão guardados. Veja como reativar.",
      title: "Conta desativada por inatividade",
      paragraphs: [
        "O que aconteceu: a sua conta foi desativada.",
        "Porquê: esteve 30 dias sem qualquer acesso, mesmo depois dos nossos lembretes. Desativamos contas paradas para proteger os dados de quem não está a usar a plataforma.",
        "Os seus dados continuam guardados: partidas, CS2 INSIGHTS Score, Player DNA, plano de treino e conversas com o Coach.",
        "Como reativar: clique no botão abaixo (já o liga à conta, sem palavra-passe) e envie uma demo nova de uma partida sua. Assim que for processada, a conta volta ao normal, com tudo no lugar.",
      ],
      cta: "Reativar a minha conta",
    },
    en: {
      subject: "Your CS2 INSIGHTS account was deactivated for inactivity",
      preheader: "Your data is safe. Here's how to reactivate.",
      title: "Account deactivated for inactivity",
      paragraphs: [
        "What happened: your account was deactivated.",
        "Why: it had no access for 30 days, even after our reminders. We deactivate idle accounts to protect the data of people who aren't using the platform.",
        "Your data is still stored: matches, CS2 INSIGHTS Score, Player DNA, training plan and Coach conversations.",
        "How to reactivate: click the button below (it signs you in, no password needed) and upload a new demo of one of your matches. As soon as it's processed, your account is back to normal, with everything in place.",
      ],
      cta: "Reactivate my account",
    },
    es: {
      subject: "Tu cuenta de CS2 INSIGHTS se desactivó por inactividad",
      preheader: "Tus datos están guardados. Así puedes reactivarla.",
      title: "Cuenta desactivada por inactividad",
      paragraphs: [
        "Qué pasó: tu cuenta se desactivó.",
        "Por qué: estuvo 30 días sin ningún acceso, incluso después de nuestros recordatorios. Desactivamos las cuentas inactivas para proteger los datos de quien no está usando la plataforma.",
        "Tus datos siguen guardados: partidas, CS2 INSIGHTS Score, Player DNA, plan de entrenamiento y conversaciones con el Coach.",
        "Cómo reactivarla: haz clic en el botón de abajo (te conecta sin contraseña) y sube una demo nueva de una partida tuya. En cuanto se procese, la cuenta vuelve a la normalidad, con todo en su lugar.",
      ],
      cta: "Reactivar mi cuenta",
    },
    fr: {
      subject: "Ton compte CS2 INSIGHTS a été désactivé pour inactivité",
      preheader: "Tes données sont conservées. Voici comment le réactiver.",
      title: "Compte désactivé pour inactivité",
      paragraphs: [
        "Ce qui s'est passé : ton compte a été désactivé.",
        "Pourquoi : il est resté 30 jours sans aucun accès, malgré nos rappels. Nous désactivons les comptes inactifs pour protéger les données de ceux qui n'utilisent pas la plateforme.",
        "Tes données sont conservées : matchs, CS2 INSIGHTS Score, Player DNA, plan d'entraînement et conversations avec le Coach.",
        "Comment le réactiver : clique sur le bouton ci-dessous (il te connecte sans mot de passe) et envoie une nouvelle démo d'un de tes matchs. Dès qu'elle est traitée, ton compte revient à la normale, avec tout en place.",
      ],
      cta: "Réactiver mon compte",
    },
  },
  deactivated_admin: {
    "pt-BR": {
      subject: "Sua conta CS2 INSIGHTS foi desativada",
      preheader: "Saiba o que aconteceu e como pedir a reativação.",
      title: "Conta desativada pela equipe GamePro",
      paragraphs: [
        "O que aconteceu: sua conta foi desativada por um administrador da plataforma.",
        "Por quê: foi uma decisão da equipe GamePro, por exemplo após uma verificação de segurança ou dos Termos de Uso. Enquanto a conta estiver desativada, não é possível entrar.",
        "Seus dados continuam guardados.",
        "Como reativar: fale com o nosso suporte pelo botão abaixo. Explique o seu caso — a equipe analisa e responde por e-mail.",
      ],
      cta: "Falar com o suporte",
    },
    "pt-PT": {
      subject: "A sua conta CS2 INSIGHTS foi desativada",
      preheader: "Saiba o que aconteceu e como pedir a reativação.",
      title: "Conta desativada pela equipa GamePro",
      paragraphs: [
        "O que aconteceu: a sua conta foi desativada por um administrador da plataforma.",
        "Porquê: foi uma decisão da equipa GamePro, por exemplo após uma verificação de segurança ou dos Termos de Utilização. Enquanto a conta estiver desativada, não é possível entrar.",
        "Os seus dados continuam guardados.",
        "Como reativar: fale com o nosso suporte através do botão abaixo. Explique o seu caso — a equipa analisa e responde por e-mail.",
      ],
      cta: "Falar com o suporte",
    },
    en: {
      subject: "Your CS2 INSIGHTS account was deactivated",
      preheader: "What happened and how to request reactivation.",
      title: "Account deactivated by the GamePro team",
      paragraphs: [
        "What happened: your account was deactivated by a platform administrator.",
        "Why: it was a decision of the GamePro team, for example after a security or Terms of Use review. While the account is deactivated, signing in is not possible.",
        "Your data is still stored.",
        "How to reactivate: contact our support with the button below. Explain your case — the team reviews it and replies by e-mail.",
      ],
      cta: "Contact support",
    },
    es: {
      subject: "Tu cuenta de CS2 INSIGHTS fue desactivada",
      preheader: "Qué pasó y cómo pedir la reactivación.",
      title: "Cuenta desactivada por el equipo GamePro",
      paragraphs: [
        "Qué pasó: un administrador de la plataforma desactivó tu cuenta.",
        "Por qué: fue una decisión del equipo GamePro, por ejemplo tras una revisión de seguridad o de los Términos de Uso. Mientras la cuenta esté desactivada, no es posible entrar.",
        "Tus datos siguen guardados.",
        "Cómo reactivarla: habla con nuestro soporte con el botón de abajo. Explica tu caso — el equipo lo analiza y responde por e-mail.",
      ],
      cta: "Hablar con soporte",
    },
    fr: {
      subject: "Ton compte CS2 INSIGHTS a été désactivé",
      preheader: "Ce qui s'est passé et comment demander la réactivation.",
      title: "Compte désactivé par l'équipe GamePro",
      paragraphs: [
        "Ce qui s'est passé : ton compte a été désactivé par un administrateur de la plateforme.",
        "Pourquoi : c'est une décision de l'équipe GamePro, par exemple après une vérification de sécurité ou des Conditions d'utilisation. Tant que le compte est désactivé, la connexion est impossible.",
        "Tes données sont conservées.",
        "Comment le réactiver : contacte notre support avec le bouton ci-dessous. Explique ta situation — l'équipe l'examine et répond par e-mail.",
      ],
      cta: "Contacter le support",
    },
  },
  reactivated_admin: {
    "pt-BR": {
      subject: "Sua conta CS2 INSIGHTS foi reativada",
      preheader: "Tudo de volta: entre com um clique.",
      title: "Conta reativada",
      paragraphs: [
        "O que aconteceu: a equipe GamePro reativou a sua conta.",
        "Tudo voltou ao normal: suas partidas, CS2 INSIGHTS Score, Player DNA, plano de treino e Coach estão disponíveis de novo.",
        "O botão abaixo já te conecta, sem senha.",
      ],
      cta: "Entrar na minha conta",
    },
    "pt-PT": {
      subject: "A sua conta CS2 INSIGHTS foi reativada",
      preheader: "Tudo de volta: entre com um clique.",
      title: "Conta reativada",
      paragraphs: [
        "O que aconteceu: a equipa GamePro reativou a sua conta.",
        "Tudo voltou ao normal: as suas partidas, CS2 INSIGHTS Score, Player DNA, plano de treino e Coach estão novamente disponíveis.",
        "O botão abaixo liga-o diretamente, sem palavra-passe.",
      ],
      cta: "Entrar na minha conta",
    },
    en: {
      subject: "Your CS2 INSIGHTS account was reactivated",
      preheader: "Everything is back: sign in with one click.",
      title: "Account reactivated",
      paragraphs: [
        "What happened: the GamePro team reactivated your account.",
        "Everything is back to normal: your matches, CS2 INSIGHTS Score, Player DNA, training plan and Coach are available again.",
        "The button below signs you in, no password needed.",
      ],
      cta: "Sign in to my account",
    },
    es: {
      subject: "Tu cuenta de CS2 INSIGHTS fue reactivada",
      preheader: "Todo de vuelta: entra con un clic.",
      title: "Cuenta reactivada",
      paragraphs: [
        "Qué pasó: el equipo GamePro reactivó tu cuenta.",
        "Todo volvió a la normalidad: tus partidas, CS2 INSIGHTS Score, Player DNA, plan de entrenamiento y Coach están disponibles de nuevo.",
        "El botón de abajo te conecta sin contraseña.",
      ],
      cta: "Entrar en mi cuenta",
    },
    fr: {
      subject: "Ton compte CS2 INSIGHTS a été réactivé",
      preheader: "Tout est de retour : connecte-toi en un clic.",
      title: "Compte réactivé",
      paragraphs: [
        "Ce qui s'est passé : l'équipe GamePro a réactivé ton compte.",
        "Tout est revenu à la normale : tes matchs, ton CS2 INSIGHTS Score, ton Player DNA, ton plan d'entraînement et ton Coach sont à nouveau disponibles.",
        "Le bouton ci-dessous te connecte sans mot de passe.",
      ],
      cta: "Me connecter à mon compte",
    },
  },
  reactivated_demo: {
    "pt-BR": {
      subject: "Bem-vindo de volta: sua conta CS2 INSIGHTS foi reativada",
      preheader: "Sua demo nova reativou a conta.",
      title: "Conta reativada",
      paragraphs: [
        "O que aconteceu: a demo que você enviou foi processada e a sua conta foi reativada automaticamente.",
        "Tudo está de volta: partidas, CS2 INSIGHTS Score, Player DNA, plano de treino e Coach — já atualizados com a partida nova.",
      ],
      cta: "Ver meu painel",
    },
    "pt-PT": {
      subject: "Bem-vindo de volta: a sua conta CS2 INSIGHTS foi reativada",
      preheader: "A sua demo nova reativou a conta.",
      title: "Conta reativada",
      paragraphs: [
        "O que aconteceu: a demo que enviou foi processada e a sua conta foi reativada automaticamente.",
        "Tudo está de volta: partidas, CS2 INSIGHTS Score, Player DNA, plano de treino e Coach — já atualizados com a partida nova.",
      ],
      cta: "Ver o meu painel",
    },
    en: {
      subject: "Welcome back: your CS2 INSIGHTS account was reactivated",
      preheader: "Your new demo reactivated the account.",
      title: "Account reactivated",
      paragraphs: [
        "What happened: the demo you uploaded was processed and your account was reactivated automatically.",
        "Everything is back: matches, CS2 INSIGHTS Score, Player DNA, training plan and Coach — already updated with the new match.",
      ],
      cta: "See my dashboard",
    },
    es: {
      subject: "Bienvenido de nuevo: tu cuenta de CS2 INSIGHTS fue reactivada",
      preheader: "Tu demo nueva reactivó la cuenta.",
      title: "Cuenta reactivada",
      paragraphs: [
        "Qué pasó: la demo que subiste se procesó y tu cuenta se reactivó automáticamente.",
        "Todo está de vuelta: partidas, CS2 INSIGHTS Score, Player DNA, plan de entrenamiento y Coach — ya actualizados con la partida nueva.",
      ],
      cta: "Ver mi panel",
    },
    fr: {
      subject: "Bon retour : ton compte CS2 INSIGHTS a été réactivé",
      preheader: "Ta nouvelle démo a réactivé le compte.",
      title: "Compte réactivé",
      paragraphs: [
        "Ce qui s'est passé : la démo que tu as envoyée a été traitée et ton compte a été réactivé automatiquement.",
        "Tout est de retour : matchs, CS2 INSIGHTS Score, Player DNA, plan d'entraînement et Coach — déjà mis à jour avec le nouveau match.",
      ],
      cta: "Voir mon tableau de bord",
    },
  },
};

const GREETING: Record<EmailLocale, string> = {
  "pt-BR": "Olá",
  "pt-PT": "Olá",
  en: "Hi",
  es: "Hola",
  fr: "Salut",
};
const FRIEND: Record<EmailLocale, string> = {
  "pt-BR": "jogador",
  "pt-PT": "jogador",
  en: "player",
  es: "jugador",
  fr: "joueur",
};
const FALLBACK: Record<EmailLocale, string> = {
  "pt-BR": "Se o botão não funcionar, copie este endereço no navegador:",
  "pt-PT": "Se o botão não funcionar, copie este endereço para o navegador:",
  en: "If the button doesn't work, copy this address into your browser:",
  es: "Si el botón no funciona, copia esta dirección en el navegador:",
  fr: "Si le bouton ne fonctionne pas, copie cette adresse dans ton navigateur :",
};
const LINK_NOTE: Record<EmailLocale, string> = {
  "pt-BR":
    "Por segurança, o botão de acesso funciona uma única vez e vale por 7 dias. Não encaminhe este e-mail.",
  "pt-PT":
    "Por segurança, o botão de acesso funciona uma única vez e é válido durante 7 dias. Não reencaminhe este e-mail.",
  en: "For your security, the sign-in button works only once and is valid for 7 days. Don't forward this e-mail.",
  es: "Por seguridad, el botón de acceso funciona una sola vez y vale por 7 días. No reenvíes este e-mail.",
  fr: "Pour ta sécurité, le bouton de connexion ne fonctionne qu'une fois et reste valable 7 jours. Ne transfère pas cet e-mail.",
};
const UNSUBSCRIBE: Record<EmailLocale, string> = {
  "pt-BR": "Não quer mais receber estes lembretes? Pare de receber aqui:",
  "pt-PT": "Não quer receber mais estes lembretes? Deixe de receber aqui:",
  en: "Don't want these reminders anymore? Stop receiving them here:",
  es: "¿No quieres recibir más estos recordatorios? Deja de recibirlos aquí:",
  fr: "Tu ne veux plus recevoir ces rappels ? Arrête de les recevoir ici :",
};
const FOOTER: Record<EmailLocale, string> = {
  "pt-BR": "Você recebe este e-mail porque tem uma conta no CS2 INSIGHTS.",
  "pt-PT": "Recebe este e-mail porque tem uma conta no CS2 INSIGHTS.",
  en: "You receive this e-mail because you have a CS2 INSIGHTS account.",
  es: "Recibes este e-mail porque tienes una cuenta en CS2 INSIGHTS.",
  fr: "Tu reçois cet e-mail parce que tu as un compte CS2 INSIGHTS.",
};

const UNSUBSCRIBE_LABEL: Record<EmailLocale, string> = {
  "pt-BR": "parar de receber",
  "pt-PT": "deixar de receber",
  en: "stop receiving",
  es: "dejar de recibir",
  fr: "ne plus recevoir",
};

/** Display name safe for a subject line and greeting: no control characters, at most 40 chars. */
export function safeName(name: string | null | undefined, locale: EmailLocale): string {
  const clean = (name ?? "")
    // eslint-disable-next-line no-control-regex -- removing control characters is the point
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  return clean || FRIEND[locale];
}

function unsubscribeLine(locale: EmailLocale, href: string): string {
  return `<p style="margin:0 0 8px;font-family:${T.fontFamily};font-size:12px;line-height:1.5;color:${T.textMuted};">${escapeHtml(UNSUBSCRIBE[locale])} <a href="${escapeHtml(href)}" style="color:${T.accent};">${escapeHtml(UNSUBSCRIBE_LABEL[locale])}</a></p>`;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

function render(
  c: Copy,
  input: {
    locale: EmailLocale;
    name: string | null;
    ctaUrl: string;
    signInLink: boolean;
    unsubscribeUrl?: string;
    tone: "info" | "warning" | "danger" | "success";
  },
): RenderedEmail {
  const L = input.locale;
  const who = safeName(input.name, L);
  const subject = c.subject.replace("{name}", who);
  const parts = [
    heading(c.title),
    paragraph(`${GREETING[L]}, ${who}!`),
    ...c.paragraphs.map((p) => paragraph(p)),
    ...(c.highlight ? [notice(c.highlight, input.tone)] : []),
    button(c.cta, input.ctaUrl),
    fallbackLink(FALLBACK[L], input.ctaUrl),
    ...(input.signInLink ? [muted(LINK_NOTE[L])] : []),
    divider(),
    ...(input.unsubscribeUrl ? [unsubscribeLine(L, input.unsubscribeUrl)] : []),
    muted(FOOTER[L]),
  ];
  const text = [
    c.title,
    `${GREETING[L]}, ${who}!`,
    ...c.paragraphs,
    ...(c.highlight ? [c.highlight] : []),
    `${c.cta}: ${input.ctaUrl}`,
    ...(input.signInLink ? [LINK_NOTE[L]] : []),
    ...(input.unsubscribeUrl ? [`${UNSUBSCRIBE[L]} ${input.unsubscribeUrl}`] : []),
    FOOTER[L],
  ].join("\n\n");
  return {
    subject,
    html: renderEmailLayout({
      subject,
      preheader: c.preheader,
      body: parts.join("\n"),
      footerNote: FOOTER[L],
      lang: L,
    }),
    text,
  };
}

export function renderReminderEmail(input: {
  stage: ReminderStage;
  locale: EmailLocale;
  name: string | null;
  signInUrl: string;
  unsubscribeUrl: string;
  /** Stage 4 while the 30-day deactivation is off: never announces a deactivation. */
  withoutDeactivation?: boolean;
}): RenderedEmail {
  const copy =
    input.stage === 4 && input.withoutDeactivation
      ? REMINDER_NO_DEACTIVATION_COPY[input.locale]
      : REMINDER_COPY[input.stage][input.locale];
  return render(copy, {
    locale: input.locale,
    name: input.name,
    ctaUrl: input.signInUrl,
    signInLink: true,
    unsubscribeUrl: input.unsubscribeUrl,
    tone: input.stage === 4 && !input.withoutDeactivation ? "warning" : "info",
  });
}

export function renderAccountNotice(input: {
  event: AccountNoticeEvent;
  locale: EmailLocale;
  name: string | null;
  /** One-click sign-in URL, or the support address for `deactivated_admin`. */
  ctaUrl: string;
}): RenderedEmail {
  const signInLink = input.event !== "deactivated_admin";
  const tone =
    input.event === "deactivated_admin" || input.event === "deactivated_inactivity"
      ? "danger"
      : input.event === "final_notice"
        ? "warning"
        : "success";
  return render(NOTICE_COPY[input.event][input.locale], {
    locale: input.locale,
    name: input.name,
    ctaUrl: input.ctaUrl,
    signInLink,
    tone,
  });
}
