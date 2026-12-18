/**
 * CS2 INSIGHTS TIMES — transactional e-mails of the Times feature (T1: activation decision, suspension,
 * reactivation). Five locales; every recipient gets the e-mail in the language of HIS account
 * (`resolveRecipient`). No template carries an e-mail address, a SteamID or an internal id of
 * another user — only the team name, the reason written by the admin master and a link.
 */
import { button, detailList, divider, heading, muted, notice, paragraph } from "./email.components";
import { renderEmailLayout } from "./email.layout";
import type { EmailLocale } from "./email.locale";

export type TeamEmailEvent =
  | "request_approved"
  | "request_rejected"
  | "request_changes"
  | "team_suspended"
  | "team_reactivated"
  | "request_received"
  | "team_dissolved";

export interface TeamEmailInput {
  event: TeamEmailEvent;
  locale: EmailLocale;
  name: string | null;
  teamName: string;
  /** Reason written by the admin master (rejection, changes, suspension). */
  reason: string | null;
  /** Absolute https link to the relevant page. */
  link: string;
}

export interface RenderedTeamEmail {
  subject: string;
  html: string;
  text: string;
}

interface Copy {
  subject: string;
  title: string;
  body: string;
  state: string;
  cta: string;
}

interface Common {
  greeting: string;
  labelTeam: string;
  labelState: string;
  labelReason: string;
  footer: string;
}

const COMMON: Record<EmailLocale, Common> = {
  "pt-BR": {
    greeting: "Olá",
    labelTeam: "Time",
    labelState: "Situação atual",
    labelReason: "Motivo",
    footer:
      "Você recebeu este aviso porque faz parte de um time ou solicitou a função Times no CS2 INSIGHTS.",
  },
  "pt-PT": {
    greeting: "Olá",
    labelTeam: "Equipa",
    labelState: "Situação atual",
    labelReason: "Motivo",
    footer:
      "Recebeu este aviso porque faz parte de uma equipa ou pediu a função Equipas no CS2 INSIGHTS.",
  },
  en: {
    greeting: "Hi",
    labelTeam: "Team",
    labelState: "Current status",
    labelReason: "Reason",
    footer:
      "You received this notice because you are part of a team or requested Teams on CS2 INSIGHTS.",
  },
  es: {
    greeting: "Hola",
    labelTeam: "Equipo",
    labelState: "Estado actual",
    labelReason: "Motivo",
    footer:
      "Recibiste este aviso porque formas parte de un equipo o solicitaste Equipos en CS2 INSIGHTS.",
  },
  fr: {
    greeting: "Bonjour",
    labelTeam: "Équipe",
    labelState: "Statut actuel",
    labelReason: "Motif",
    footer:
      "Vous recevez cet avis parce que vous faites partie d'une équipe ou avez demandé Équipes sur CS2 INSIGHTS.",
  },
};

const COPY: Record<TeamEmailEvent, Record<EmailLocale, Copy>> = {
  request_approved: {
    "pt-BR": {
      subject: "Função Times aprovada — CS2 INSIGHTS",
      title: "Sua solicitação foi aprovada",
      body: "Você já pode criar e configurar o seu time no CS2 INSIGHTS. Conclua a criação para se tornar o dono do time.",
      state: "Aprovado — aguardando a criação do time",
      cta: "Criar meu time",
    },
    "pt-PT": {
      subject: "Função Equipas aprovada — CS2 INSIGHTS",
      title: "O seu pedido foi aprovado",
      body: "Já pode criar e configurar a sua equipa no CS2 INSIGHTS. Conclua a criação para se tornar o dono da equipa.",
      state: "Aprovado — a aguardar a criação da equipa",
      cta: "Criar a minha equipa",
    },
    en: {
      subject: "Teams approved — CS2 INSIGHTS",
      title: "Your request was approved",
      body: "You can now create and set up your team on CS2 INSIGHTS. Finish the creation to become the team owner.",
      state: "Approved — waiting for the team to be created",
      cta: "Create my team",
    },
    es: {
      subject: "Equipos aprobado — CS2 INSIGHTS",
      title: "Tu solicitud fue aprobada",
      body: "Ya puedes crear y configurar tu equipo en CS2 INSIGHTS. Completa la creación para convertirte en el dueño del equipo.",
      state: "Aprobado — esperando la creación del equipo",
      cta: "Crear mi equipo",
    },
    fr: {
      subject: "Équipes approuvé — CS2 INSIGHTS",
      title: "Votre demande a été approuvée",
      body: "Vous pouvez maintenant créer et configurer votre équipe sur CS2 INSIGHTS. Terminez la création pour devenir propriétaire de l'équipe.",
      state: "Approuvé — en attente de la création de l'équipe",
      cta: "Créer mon équipe",
    },
  },
  request_rejected: {
    "pt-BR": {
      subject: "Solicitação da função Times — CS2 INSIGHTS",
      title: "Sua solicitação não foi aprovada",
      body: "A administração analisou o pedido e não o aprovou desta vez. Você pode consultar o status e enviar uma nova solicitação.",
      state: "Não aprovado",
      cta: "Ver solicitação",
    },
    "pt-PT": {
      subject: "Pedido da função Equipas — CS2 INSIGHTS",
      title: "O seu pedido não foi aprovado",
      body: "A administração analisou o pedido e não o aprovou desta vez. Pode consultar o estado e enviar um novo pedido.",
      state: "Não aprovado",
      cta: "Ver pedido",
    },
    en: {
      subject: "Your Teams request — CS2 INSIGHTS",
      title: "Your request was not approved",
      body: "The administration reviewed your request and did not approve it this time. You can check its status and send a new request.",
      state: "Not approved",
      cta: "View request",
    },
    es: {
      subject: "Solicitud de Equipos — CS2 INSIGHTS",
      title: "Tu solicitud no fue aprobada",
      body: "La administración revisó la solicitud y no la aprobó esta vez. Puedes consultar el estado y enviar una nueva solicitud.",
      state: "No aprobado",
      cta: "Ver solicitud",
    },
    fr: {
      subject: "Votre demande Équipes — CS2 INSIGHTS",
      title: "Votre demande n'a pas été approuvée",
      body: "L'administration a examiné la demande et ne l'a pas approuvée cette fois. Vous pouvez consulter son statut et envoyer une nouvelle demande.",
      state: "Non approuvé",
      cta: "Voir la demande",
    },
  },
  request_changes: {
    "pt-BR": {
      subject: "Ajuste necessário na solicitação de Times — CS2 INSIGHTS",
      title: "Sua solicitação precisa de um ajuste",
      body: "A administração pediu uma correção antes de decidir. Atualize as informações e reenvie.",
      state: "Aguardando correção",
      cta: "Corrigir solicitação",
    },
    "pt-PT": {
      subject: "Ajuste necessário no pedido de Equipas — CS2 INSIGHTS",
      title: "O seu pedido precisa de um ajuste",
      body: "A administração pediu uma correção antes de decidir. Atualize as informações e volte a enviar.",
      state: "A aguardar correção",
      cta: "Corrigir pedido",
    },
    en: {
      subject: "Your Teams request needs a change — CS2 INSIGHTS",
      title: "Your request needs a change",
      body: "The administration asked for a correction before deciding. Update the information and send it again.",
      state: "Waiting for your correction",
      cta: "Edit request",
    },
    es: {
      subject: "Tu solicitud de Equipos necesita un ajuste — CS2 INSIGHTS",
      title: "Tu solicitud necesita un ajuste",
      body: "La administración pidió una corrección antes de decidir. Actualiza la información y vuelve a enviarla.",
      state: "Esperando corrección",
      cta: "Corregir solicitud",
    },
    fr: {
      subject: "Votre demande Équipes doit être corrigée — CS2 INSIGHTS",
      title: "Votre demande doit être corrigée",
      body: "L'administration a demandé une correction avant de décider. Mettez les informations à jour et renvoyez la demande.",
      state: "En attente de correction",
      cta: "Corriger la demande",
    },
  },
  team_suspended: {
    "pt-BR": {
      subject: "Time suspenso — CS2 INSIGHTS",
      title: "O time foi suspenso pela administração",
      body: "Enquanto durar a suspensão, o perfil público, o recrutamento, os convites, o envio de demos e as edições ficam bloqueados. Nenhum dado foi apagado: partidas, estatísticas e estratégias continuam guardadas.",
      state: "Suspenso",
      cta: "Abrir o time",
    },
    "pt-PT": {
      subject: "Equipa suspensa — CS2 INSIGHTS",
      title: "A equipa foi suspensa pela administração",
      body: "Enquanto durar a suspensão, o perfil público, o recrutamento, os convites, o envio de demos e as edições ficam bloqueados. Nenhum dado foi eliminado: partidas, estatísticas e estratégias continuam guardadas.",
      state: "Suspensa",
      cta: "Abrir a equipa",
    },
    en: {
      subject: "Team suspended — CS2 INSIGHTS",
      title: "The team was suspended by the administration",
      body: "While the suspension lasts, the public profile, recruiting, invites, demo uploads and edits are blocked. Nothing was deleted: matches, statistics and strategies are kept.",
      state: "Suspended",
      cta: "Open the team",
    },
    es: {
      subject: "Equipo suspendido — CS2 INSIGHTS",
      title: "El equipo fue suspendido por la administración",
      body: "Mientras dure la suspensión, el perfil público, el reclutamiento, las invitaciones, el envío de demos y las ediciones quedan bloqueados. No se eliminó nada: partidas, estadísticas y estrategias siguen guardadas.",
      state: "Suspendido",
      cta: "Abrir el equipo",
    },
    fr: {
      subject: "Équipe suspendue — CS2 INSIGHTS",
      title: "L'équipe a été suspendue par l'administration",
      body: "Pendant la suspension, le profil public, le recrutement, les invitations, l'envoi de démos et les modifications sont bloqués. Rien n'a été supprimé : matchs, statistiques et stratégies sont conservés.",
      state: "Suspendue",
      cta: "Ouvrir l'équipe",
    },
  },
  team_reactivated: {
    "pt-BR": {
      subject: "Time reativado — CS2 INSIGHTS",
      title: "O time foi reativado",
      body: "A suspensão terminou. Todas as funções do time voltaram a funcionar normalmente.",
      state: "Ativo",
      cta: "Abrir o time",
    },
    "pt-PT": {
      subject: "Equipa reativada — CS2 INSIGHTS",
      title: "A equipa foi reativada",
      body: "A suspensão terminou. Todas as funções da equipa voltaram a funcionar normalmente.",
      state: "Ativa",
      cta: "Abrir a equipa",
    },
    en: {
      subject: "Team reactivated — CS2 INSIGHTS",
      title: "The team was reactivated",
      body: "The suspension is over. Every team feature works normally again.",
      state: "Active",
      cta: "Open the team",
    },
    es: {
      subject: "Equipo reactivado — CS2 INSIGHTS",
      title: "El equipo fue reactivado",
      body: "La suspensión terminó. Todas las funciones del equipo vuelven a funcionar con normalidad.",
      state: "Activo",
      cta: "Abrir el equipo",
    },
    fr: {
      subject: "Équipe réactivée — CS2 INSIGHTS",
      title: "L'équipe a été réactivée",
      body: "La suspension est terminée. Toutes les fonctions de l'équipe fonctionnent de nouveau normalement.",
      state: "Active",
      cta: "Ouvrir l'équipe",
    },
  },
  request_received: {
    "pt-BR": {
      subject: "Pedido de equipe recebido — CS2 INSIGHTS",
      title: "Recebemos o seu pedido de equipe",
      body: "Um administrador vai analisar o pedido. Enquanto isso, você continua usando Times como jogador: encontrar equipes, LFT, candidaturas e convites.",
      state: "Aguardando aprovação de um administrador",
      cta: "Acompanhar pedido",
    },
    "pt-PT": {
      subject: "Pedido de equipa recebido — CS2 INSIGHTS",
      title: "Recebemos o seu pedido de equipa",
      body: "Um administrador vai analisar o pedido. Entretanto, continua a usar Equipas como jogador: procurar equipas, LFT, candidaturas e convites.",
      state: "A aguardar aprovação de um administrador",
      cta: "Acompanhar pedido",
    },
    en: {
      subject: "Team request received — CS2 INSIGHTS",
      title: "We received your team request",
      body: "An administrator will review it. Meanwhile you keep using Teams as a player: find teams, LFT, applications and invites.",
      state: "Waiting for an administrator",
      cta: "Follow the request",
    },
    es: {
      subject: "Solicitud de equipo recibida — CS2 INSIGHTS",
      title: "Recibimos tu solicitud de equipo",
      body: "Un administrador la revisará. Mientras tanto sigues usando Equipos como jugador: buscar equipos, LFT, candidaturas e invitaciones.",
      state: "Esperando a un administrador",
      cta: "Seguir la solicitud",
    },
    fr: {
      subject: "Demande d'équipe reçue — CS2 INSIGHTS",
      title: "Nous avons reçu votre demande d'équipe",
      body: "Un administrateur va l'examiner. En attendant, vous utilisez Équipes en tant que joueur : trouver une équipe, LFT, candidatures et invitations.",
      state: "En attente d'un administrateur",
      cta: "Suivre la demande",
    },
  },
  team_dissolved: {
    "pt-BR": {
      subject: "Equipe dissolvida — CS2 INSIGHTS",
      title: "A equipe foi dissolvida",
      body: "O dono dissolveu a equipe. Você voltou para Times como jogador e mantém todo o seu histórico individual. Os dados da equipe são apagados em 30 dias.",
      state: "Dissolvida",
      cta: "Encontrar um time",
    },
    "pt-PT": {
      subject: "Equipa dissolvida — CS2 INSIGHTS",
      title: "A equipa foi dissolvida",
      body: "O dono dissolveu a equipa. Voltou a Equipas como jogador e mantém todo o seu histórico individual. Os dados da equipa são apagados em 30 dias.",
      state: "Dissolvida",
      cta: "Encontrar uma equipa",
    },
    en: {
      subject: "Team dissolved — CS2 INSIGHTS",
      title: "The team was dissolved",
      body: "The owner dissolved the team. You are back in Teams as a player and keep all your individual history. Team data is deleted after 30 days.",
      state: "Dissolved",
      cta: "Find a team",
    },
    es: {
      subject: "Equipo disuelto — CS2 INSIGHTS",
      title: "El equipo fue disuelto",
      body: "El dueño disolvió el equipo. Vuelves a Equipos como jugador y conservas todo tu historial individual. Los datos del equipo se borran en 30 días.",
      state: "Disuelto",
      cta: "Encontrar un equipo",
    },
    fr: {
      subject: "Équipe dissoute — CS2 INSIGHTS",
      title: "L'équipe a été dissoute",
      body: "Le propriétaire a dissous l'équipe. Vous revenez à Équipes en tant que joueur et gardez tout votre historique individuel. Les données de l'équipe sont supprimées après 30 jours.",
      state: "Dissoute",
      cta: "Trouver une équipe",
    },
  },
};

/** Exposed for the parity test. */
export const TEAM_EMAIL_COPY = COPY;
export const TEAM_EMAIL_COMMON = COMMON;

export function renderTeamEmail(input: TeamEmailInput): RenderedTeamEmail {
  const copy = COPY[input.event][input.locale];
  const common = COMMON[input.locale];
  const rows = [
    { label: common.labelTeam, value: input.teamName },
    { label: common.labelState, value: copy.state },
    ...(input.reason ? [{ label: common.labelReason, value: input.reason }] : []),
  ];
  const tone =
    input.event === "team_suspended" || input.event === "request_rejected" ? "danger" : "info";
  const body = [
    heading(copy.title),
    paragraph(input.name ? `${common.greeting}, ${input.name}.` : `${common.greeting}.`),
    notice(copy.body, tone),
    detailList(rows),
    button(copy.cta, input.link),
    divider(),
    muted(common.footer),
  ].join("\n");
  return {
    subject: copy.subject,
    html: renderEmailLayout({
      subject: copy.subject,
      preheader: copy.title,
      body,
      footerNote: common.footer,
      lang: input.locale,
    }),
    text: [
      copy.title,
      copy.body,
      rows.map((r) => `${r.label}: ${r.value}`).join("\n"),
      `${copy.cta}: ${input.link}`,
      common.footer,
    ].join("\n\n"),
  };
}

// ───────────────────────────────────────────── T2: invite by e-mail ─────────────────────────────

export interface TeamInviteEmailInput {
  locale: EmailLocale;
  teamName: string;
  inviterName: string | null;
  role: "player" | "coach";
  link: string;
}

interface InviteCopy {
  subject: string;
  title: string;
  body: string;
  rolePlayer: string;
  roleCoach: string;
  labelRole: string;
  cta: string;
  expiry: string;
  noAccount: string;
  footer: string;
}

const INVITE_COPY: Record<EmailLocale, InviteCopy> = {
  "pt-BR": {
    subject: "Convite para o time {team} — CS2 INSIGHTS",
    title: "Você foi convidado para um time",
    body: "{inviter} convidou você para entrar no time {team} no CS2 INSIGHTS.",
    rolePlayer: "Jogador",
    roleCoach: "Técnico",
    labelRole: "Função",
    cta: "Ver convite",
    expiry: "O convite vale por 7 dias e só pode ser usado uma vez.",
    noAccount:
      "Ainda não tem conta? Crie seu perfil CS2 INSIGHTS pelo mesmo link e depois aceite o convite.",
    footer: "Se você não conhece este time, ignore este e-mail. Nada acontece sem o seu aceite.",
  },
  "pt-PT": {
    subject: "Convite para a equipa {team} — CS2 INSIGHTS",
    title: "Foi convidado para uma equipa",
    body: "{inviter} convidou-o para entrar na equipa {team} no CS2 INSIGHTS.",
    rolePlayer: "Jogador",
    roleCoach: "Treinador",
    labelRole: "Função",
    cta: "Ver convite",
    expiry: "O convite é válido durante 7 dias e só pode ser usado uma vez.",
    noAccount:
      "Ainda não tem conta? Crie o seu perfil CS2 INSIGHTS pela mesma ligação e depois aceite o convite.",
    footer: "Se não conhece esta equipa, ignore este e-mail. Nada acontece sem a sua aceitação.",
  },
  en: {
    subject: "Invitation to join {team} — CS2 INSIGHTS",
    title: "You were invited to a team",
    body: "{inviter} invited you to join the team {team} on CS2 INSIGHTS.",
    rolePlayer: "Player",
    roleCoach: "Coach",
    labelRole: "Role",
    cta: "View invitation",
    expiry: "The invitation is valid for 7 days and can be used only once.",
    noAccount:
      "No account yet? Create your CS2 INSIGHTS profile from the same link, then accept the invitation.",
    footer: "If you don't know this team, ignore this e-mail. Nothing happens unless you accept.",
  },
  es: {
    subject: "Invitación al equipo {team} — CS2 INSIGHTS",
    title: "Te invitaron a un equipo",
    body: "{inviter} te invitó a unirte al equipo {team} en CS2 INSIGHTS.",
    rolePlayer: "Jugador",
    roleCoach: "Entrenador",
    labelRole: "Función",
    cta: "Ver invitación",
    expiry: "La invitación es válida 7 días y solo se puede usar una vez.",
    noAccount:
      "¿Aún no tienes cuenta? Crea tu perfil de CS2 INSIGHTS desde el mismo enlace y luego acepta la invitación.",
    footer: "Si no conoces este equipo, ignora este correo. No pasa nada sin tu aceptación.",
  },
  fr: {
    subject: "Invitation à rejoindre {team} — CS2 INSIGHTS",
    title: "Vous avez été invité dans une équipe",
    body: "{inviter} vous a invité à rejoindre l'équipe {team} sur CS2 INSIGHTS.",
    rolePlayer: "Joueur",
    roleCoach: "Coach",
    labelRole: "Rôle",
    cta: "Voir l'invitation",
    expiry: "L'invitation est valable 7 jours et ne peut être utilisée qu'une fois.",
    noAccount:
      "Pas encore de compte ? Créez votre profil CS2 INSIGHTS avec le même lien, puis acceptez l'invitation.",
    footer:
      "Si vous ne connaissez pas cette équipe, ignorez cet e-mail. Rien ne se passe sans votre accord.",
  },
};

export const TEAM_INVITE_COPY = INVITE_COPY;

function fillCopy(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "");
}

export function renderTeamInviteEmail(input: TeamInviteEmailInput): RenderedTeamEmail {
  const c = INVITE_COPY[input.locale];
  const vars = { team: input.teamName, inviter: input.inviterName ?? "CS2 INSIGHTS" };
  const subject = fillCopy(c.subject, vars);
  const role = input.role === "coach" ? c.roleCoach : c.rolePlayer;
  const body = [
    heading(c.title),
    paragraph(fillCopy(c.body, vars)),
    detailList([{ label: c.labelRole, value: role }]),
    button(c.cta, input.link),
    notice(c.expiry, "info"),
    paragraph(c.noAccount),
    divider(),
    muted(c.footer),
  ].join("\n");
  return {
    subject,
    html: renderEmailLayout({
      subject,
      preheader: c.title,
      body,
      footerNote: c.footer,
      lang: input.locale,
    }),
    text: [
      c.title,
      fillCopy(c.body, vars),
      `${c.labelRole}: ${role}`,
      `${c.cta}: ${input.link}`,
      c.expiry,
      c.noAccount,
      c.footer,
    ].join("\n\n"),
  };
}
