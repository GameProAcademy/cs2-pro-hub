/**
 * Security Program Phase 5 — account-takeover alerts, in the account's own language. Sent to the
 * account's own e-mail after a security change made from a signed-in session. They state only facts
 * read on the server (current MFA state, number of active sessions) and never contain a token, a
 * password, an IP address or a sign-in link.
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
import type { EmailLocale } from "./email.locale";

export const SECURITY_ALERT_EVENTS = [
  "password_changed",
  "mfa_enabled",
  "mfa_disabled",
  "sessions_ended",
] as const;
export type SecurityAlertEvent = (typeof SECURITY_ALERT_EVENTS)[number];

const SECURITY_URL = "https://gamepro.network/settings/security";
const RESET_URL = "https://gamepro.network/login";

type L5<T> = Record<EmailLocale, T>;

const WHAT: Record<SecurityAlertEvent, L5<string>> = {
  password_changed: {
    "pt-BR": "A senha da sua conta foi alterada.",
    "pt-PT": "A palavra-passe da sua conta foi alterada.",
    en: "Your account password was changed.",
    es: "Se cambió la contraseña de tu cuenta.",
    fr: "Le mot de passe de votre compte a été modifié.",
  },
  mfa_enabled: {
    "pt-BR": "A verificação em duas etapas (código por e-mail) foi ativada.",
    "pt-PT": "A verificação em dois passos (código por e-mail) foi ativada.",
    en: "Two-step verification (email code) was turned on.",
    es: "Se activó la verificación en dos pasos (código por correo).",
    fr: "La vérification en deux étapes (code par e-mail) a été activée.",
  },
  mfa_disabled: {
    "pt-BR": "A verificação em duas etapas foi desativada.",
    "pt-PT": "A verificação em dois passos foi desativada.",
    en: "Two-step verification was turned off.",
    es: "Se desactivó la verificación en dos pasos.",
    fr: "La vérification en deux étapes a été désactivée.",
  },
  sessions_ended: {
    "pt-BR": "Sessões da sua conta foram encerradas em outros dispositivos.",
    "pt-PT": "Foram terminadas sessões da sua conta noutros dispositivos.",
    en: "Sessions of your account were ended on other devices.",
    es: "Se cerraron sesiones de tu cuenta en otros dispositivos.",
    fr: "Des sessions de votre compte ont été fermées sur d'autres appareils.",
  },
};

const C: L5<{
  subject: string;
  title: string;
  hello: string;
  state: (on: boolean, sessions: number | null) => string;
  notYou: string;
  cta: string;
  fallback: string;
  footer: string;
}> = {
  "pt-BR": {
    subject: "Alerta de segurança da sua conta GamePro",
    title: "Alteração de segurança na sua conta",
    hello: "Olá",
    state: (m, s) =>
      `Estado atual: verificação em duas etapas ${m ? "ativada" : "desativada"}${s === null ? "." : ` · ${s} sessão(ões) ativa(s).`}`,
    notYou: `Não foi você? Redefina sua senha agora em ${RESET_URL} ("Esqueci minha senha"), encerre as outras sessões na página de segurança e fale com o suporte.`,
    cta: "Revisar segurança da conta",
    fallback: "Se o botão não funcionar, copie este endereço:",
    footer:
      "Você recebe este aviso porque ele é sobre a segurança da sua conta. Ele não pode ser desativado.",
  },
  "pt-PT": {
    subject: "Alerta de segurança da sua conta GamePro",
    title: "Alteração de segurança na sua conta",
    hello: "Olá",
    state: (m, s) =>
      `Estado atual: verificação em dois passos ${m ? "ativada" : "desativada"}${s === null ? "." : ` · ${s} sessão(ões) ativa(s).`}`,
    notYou: `Não foi você? Redefina a palavra-passe agora em ${RESET_URL} ("Esqueci-me da palavra-passe"), termine as outras sessões na página de segurança e contacte o suporte.`,
    cta: "Rever a segurança da conta",
    fallback: "Se o botão não funcionar, copie este endereço:",
    footer:
      "Recebe este aviso porque diz respeito à segurança da sua conta. Não pode ser desativado.",
  },
  en: {
    subject: "Security alert for your GamePro account",
    title: "A security change on your account",
    hello: "Hi",
    state: (m, s) =>
      `Current state: two-step verification ${m ? "on" : "off"}${s === null ? "." : ` · ${s} active session(s).`}`,
    notYou: `Wasn't you? Reset your password now at ${RESET_URL} ("Forgot password"), end the other sessions on the security page and contact support.`,
    cta: "Review account security",
    fallback: "If the button does not work, copy this address:",
    footer:
      "You receive this notice because it concerns your account's security. It cannot be turned off.",
  },
  es: {
    subject: "Alerta de seguridad de tu cuenta GamePro",
    title: "Un cambio de seguridad en tu cuenta",
    hello: "Hola",
    state: (m, s) =>
      `Estado actual: verificación en dos pasos ${m ? "activada" : "desactivada"}${s === null ? "." : ` · ${s} sesión(es) activa(s).`}`,
    notYou: `¿No fuiste tú? Restablece tu contraseña ahora en ${RESET_URL} ("Olvidé mi contraseña"), cierra las otras sesiones en la página de seguridad y contacta con soporte.`,
    cta: "Revisar la seguridad de la cuenta",
    fallback: "Si el botón no funciona, copia esta dirección:",
    footer: "Recibes este aviso porque trata de la seguridad de tu cuenta. No se puede desactivar.",
  },
  fr: {
    subject: "Alerte de sécurité de votre compte GamePro",
    title: "Un changement de sécurité sur votre compte",
    hello: "Bonjour",
    state: (m, s) =>
      `État actuel : vérification en deux étapes ${m ? "activée" : "désactivée"}${s === null ? "." : ` · ${s} session(s) active(s).`}`,
    notYou: `Ce n'était pas vous ? Réinitialisez votre mot de passe sur ${RESET_URL} (« Mot de passe oublié »), fermez les autres sessions sur la page de sécurité et contactez le support.`,
    cta: "Vérifier la sécurité du compte",
    fallback: "Si le bouton ne fonctionne pas, copiez cette adresse :",
    footer:
      "Vous recevez cet avis car il concerne la sécurité de votre compte. Il ne peut pas être désactivé.",
  },
};

export function renderSecurityAlert(input: {
  event: SecurityAlertEvent;
  locale: EmailLocale;
  name: string | null;
  at: Date;
  /** Two-step verification on (e-mail code, or a legacy authenticator). */
  secondFactorOn: boolean;
  /** Omitted from the e-mail when unknown. */
  activeSessions: number | null;
}): { subject: string; html: string; text: string } {
  const c = C[input.locale];
  const who = (input.name ?? "")
    .replace(/[\r\n<>]/g, "")
    .slice(0, 60)
    .trim();
  const when = input.at.toISOString().replace("T", " ").slice(0, 16) + " UTC";
  const what = `${WHAT[input.event][input.locale]} (${when})`;
  const state = c.state(input.secondFactorOn, input.activeSessions);
  const greet = who ? `${c.hello}, ${who}!` : `${c.hello}!`;
  const body = [
    heading(c.title),
    paragraph(greet),
    paragraph(what),
    paragraph(state),
    notice(c.notYou, "warning"),
    button(c.cta, SECURITY_URL),
    fallbackLink(c.fallback, SECURITY_URL),
    divider(),
    muted(c.footer),
  ].join("\n");
  return {
    subject: c.subject,
    html: renderEmailLayout({
      subject: c.subject,
      preheader: what,
      body,
      footerNote: c.footer,
      lang: input.locale,
    }),
    text: [c.title, greet, what, state, c.notYou, `${c.cta}: ${SECURITY_URL}`, c.footer].join(
      "\n\n",
    ),
  };
}
