/**
 * Missão 3 (F2) — 30-day inactivity e-mails in the account's own language: the warning (one
 * week before) and the deactivation notice (with how to reactivate: sign in and upload a demo).
 */
import { button, divider, heading, muted, notice, paragraph } from "./email.components";
import { renderEmailLayout } from "./email.layout";
import type { EmailLocale } from "./email.locale";

export type LifecycleEmailEvent = "inactivity_warning" | "inactivity_deactivated";

type Copy = { subject: string; title: string; body: string; cta: string };
const COPY: Record<LifecycleEmailEvent, Record<EmailLocale, Copy>> = {
  inactivity_warning: {
    "pt-BR": {
      subject: "Sua conta CS2 INSIGHTS será desativada em 7 dias",
      title: "Sentimos sua falta",
      body: "Sua conta está sem acesso há mais de 3 semanas. Se você não entrar nos próximos 7 dias, ela será desativada por inatividade. Para manter tudo como está, basta entrar.",
      cta: "Entrar no CS2 INSIGHTS",
    },
    "pt-PT": {
      subject: "A sua conta CS2 INSIGHTS será desativada dentro de 7 dias",
      title: "Sentimos a sua falta",
      body: "A sua conta está sem acesso há mais de 3 semanas. Se não entrar nos próximos 7 dias, será desativada por inatividade. Para manter tudo como está, basta entrar.",
      cta: "Entrar no CS2 INSIGHTS",
    },
    en: {
      subject: "Your CS2 INSIGHTS account will be deactivated in 7 days",
      title: "We miss you",
      body: "Your account has not been used for more than 3 weeks. If you do not sign in within the next 7 days, it will be deactivated for inactivity. To keep everything as it is, just sign in.",
      cta: "Sign in to CS2 INSIGHTS",
    },
    es: {
      subject: "Tu cuenta de CS2 INSIGHTS se desactivará en 7 días",
      title: "Te echamos de menos",
      body: "Tu cuenta no se usa desde hace más de 3 semanas. Si no inicias sesión en los próximos 7 días, se desactivará por inactividad. Para mantener todo como está, solo tienes que entrar.",
      cta: "Entrar en CS2 INSIGHTS",
    },
    fr: {
      subject: "Ton compte CS2 INSIGHTS sera désactivé dans 7 jours",
      title: "Tu nous manques",
      body: "Ton compte n'a pas été utilisé depuis plus de 3 semaines. Si tu ne te connectes pas dans les 7 prochains jours, il sera désactivé pour inactivité. Pour tout garder tel quel, il suffit de te connecter.",
      cta: "Se connecter à CS2 INSIGHTS",
    },
  },
  inactivity_deactivated: {
    "pt-BR": {
      subject: "Sua conta CS2 INSIGHTS foi desativada por inatividade",
      title: "Conta desativada",
      body: "Sua conta ficou 30 dias sem acesso e foi desativada. Seus dados continuam guardados. Para reativar, entre com seu e-mail e senha e envie uma demo nova: quando ela for processada, a conta volta ao normal.",
      cta: "Reativar minha conta",
    },
    "pt-PT": {
      subject: "A sua conta CS2 INSIGHTS foi desativada por inatividade",
      title: "Conta desativada",
      body: "A sua conta esteve 30 dias sem acesso e foi desativada. Os seus dados continuam guardados. Para reativar, entre com o seu e-mail e palavra-passe e envie uma demo nova: quando for processada, a conta volta ao normal.",
      cta: "Reativar a minha conta",
    },
    en: {
      subject: "Your CS2 INSIGHTS account was deactivated for inactivity",
      title: "Account deactivated",
      body: "Your account was not used for 30 days and was deactivated. Your data is kept. To reactivate it, sign in with your e-mail and password and upload a new demo: once it is processed, the account is back to normal.",
      cta: "Reactivate my account",
    },
    es: {
      subject: "Tu cuenta de CS2 INSIGHTS se desactivó por inactividad",
      title: "Cuenta desactivada",
      body: "Tu cuenta estuvo 30 días sin uso y se desactivó. Tus datos siguen guardados. Para reactivarla, inicia sesión con tu e-mail y contraseña y sube una demo nueva: cuando se procese, la cuenta vuelve a la normalidad.",
      cta: "Reactivar mi cuenta",
    },
    fr: {
      subject: "Ton compte CS2 INSIGHTS a été désactivé pour inactivité",
      title: "Compte désactivé",
      body: "Ton compte n'a pas été utilisé pendant 30 jours et a été désactivé. Tes données sont conservées. Pour le réactiver, connecte-toi avec ton e-mail et ton mot de passe et envoie une nouvelle démo : une fois traitée, le compte revient à la normale.",
      cta: "Réactiver mon compte",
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
const FOOTER: Record<EmailLocale, string> = {
  "pt-BR": "Você recebe este e-mail porque tem uma conta no CS2 INSIGHTS.",
  "pt-PT": "Recebe este e-mail porque tem uma conta no CS2 INSIGHTS.",
  en: "You receive this e-mail because you have a CS2 INSIGHTS account.",
  es: "Recibes este e-mail porque tienes una cuenta en CS2 INSIGHTS.",
  fr: "Tu reçois cet e-mail parce que tu as un compte CS2 INSIGHTS.",
};

export function renderLifecycleEmail(input: {
  event: LifecycleEmailEvent;
  locale: EmailLocale;
  name: string | null;
  link: string;
}) {
  const c = COPY[input.event][input.locale];
  const body = [
    heading(c.title),
    paragraph(
      input.name ? `${GREETING[input.locale]}, ${input.name}.` : `${GREETING[input.locale]}.`,
    ),
    notice(c.body, input.event === "inactivity_deactivated" ? "danger" : "info"),
    button(c.cta, input.link),
    divider(),
    muted(FOOTER[input.locale]),
  ].join("\n");
  return {
    subject: c.subject,
    html: renderEmailLayout({
      subject: c.subject,
      preheader: c.title,
      body,
      footerNote: FOOTER[input.locale],
      lang: input.locale,
    }),
    text: [c.title, c.body, `${c.cta}: ${input.link}`, FOOTER[input.locale]].join("\n\n"),
  };
}

export const LIFECYCLE_EMAIL_COPY = COPY;
