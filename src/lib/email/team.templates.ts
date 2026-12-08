/**
 * CS2 PRO TIMES — transactional e-mails of the Times feature (T1: activation decision, suspension,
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
  | "team_reactivated";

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
      "Você recebeu este aviso porque faz parte de um time ou solicitou a função Times no CS2 PRO.",
  },
  "pt-PT": {
    greeting: "Olá",
    labelTeam: "Equipa",
    labelState: "Situação atual",
    labelReason: "Motivo",
    footer:
      "Recebeu este aviso porque faz parte de uma equipa ou pediu a função Equipas no CS2 PRO.",
  },
  en: {
    greeting: "Hi",
    labelTeam: "Team",
    labelState: "Current status",
    labelReason: "Reason",
    footer:
      "You received this notice because you are part of a team or requested Teams on CS2 PRO.",
  },
  es: {
    greeting: "Hola",
    labelTeam: "Equipo",
    labelState: "Estado actual",
    labelReason: "Motivo",
    footer:
      "Recibiste este aviso porque formas parte de un equipo o solicitaste Equipos en CS2 PRO.",
  },
  fr: {
    greeting: "Bonjour",
    labelTeam: "Équipe",
    labelState: "Statut actuel",
    labelReason: "Motif",
    footer:
      "Vous recevez cet avis parce que vous faites partie d'une équipe ou avez demandé Équipes sur CS2 PRO.",
  },
};

const COPY: Record<TeamEmailEvent, Record<EmailLocale, Copy>> = {
  request_approved: {
    "pt-BR": {
      subject: "Função Times aprovada — CS2 PRO",
      title: "Sua solicitação foi aprovada",
      body: "Você já pode criar e configurar o seu time no CS2 PRO. Conclua a criação para se tornar o dono do time.",
      state: "Aprovado — aguardando a criação do time",
      cta: "Criar meu time",
    },
    "pt-PT": {
      subject: "Função Equipas aprovada — CS2 PRO",
      title: "O seu pedido foi aprovado",
      body: "Já pode criar e configurar a sua equipa no CS2 PRO. Conclua a criação para se tornar o dono da equipa.",
      state: "Aprovado — a aguardar a criação da equipa",
      cta: "Criar a minha equipa",
    },
    en: {
      subject: "Teams approved — CS2 PRO",
      title: "Your request was approved",
      body: "You can now create and set up your team on CS2 PRO. Finish the creation to become the team owner.",
      state: "Approved — waiting for the team to be created",
      cta: "Create my team",
    },
    es: {
      subject: "Equipos aprobado — CS2 PRO",
      title: "Tu solicitud fue aprobada",
      body: "Ya puedes crear y configurar tu equipo en CS2 PRO. Completa la creación para convertirte en el dueño del equipo.",
      state: "Aprobado — esperando la creación del equipo",
      cta: "Crear mi equipo",
    },
    fr: {
      subject: "Équipes approuvé — CS2 PRO",
      title: "Votre demande a été approuvée",
      body: "Vous pouvez maintenant créer et configurer votre équipe sur CS2 PRO. Terminez la création pour devenir propriétaire de l'équipe.",
      state: "Approuvé — en attente de la création de l'équipe",
      cta: "Créer mon équipe",
    },
  },
  request_rejected: {
    "pt-BR": {
      subject: "Solicitação da função Times — CS2 PRO",
      title: "Sua solicitação não foi aprovada",
      body: "A administração analisou o pedido e não o aprovou desta vez. Você pode consultar o status e enviar uma nova solicitação.",
      state: "Não aprovado",
      cta: "Ver solicitação",
    },
    "pt-PT": {
      subject: "Pedido da função Equipas — CS2 PRO",
      title: "O seu pedido não foi aprovado",
      body: "A administração analisou o pedido e não o aprovou desta vez. Pode consultar o estado e enviar um novo pedido.",
      state: "Não aprovado",
      cta: "Ver pedido",
    },
    en: {
      subject: "Your Teams request — CS2 PRO",
      title: "Your request was not approved",
      body: "The administration reviewed your request and did not approve it this time. You can check its status and send a new request.",
      state: "Not approved",
      cta: "View request",
    },
    es: {
      subject: "Solicitud de Equipos — CS2 PRO",
      title: "Tu solicitud no fue aprobada",
      body: "La administración revisó la solicitud y no la aprobó esta vez. Puedes consultar el estado y enviar una nueva solicitud.",
      state: "No aprobado",
      cta: "Ver solicitud",
    },
    fr: {
      subject: "Votre demande Équipes — CS2 PRO",
      title: "Votre demande n'a pas été approuvée",
      body: "L'administration a examiné la demande et ne l'a pas approuvée cette fois. Vous pouvez consulter son statut et envoyer une nouvelle demande.",
      state: "Non approuvé",
      cta: "Voir la demande",
    },
  },
  request_changes: {
    "pt-BR": {
      subject: "Ajuste necessário na solicitação de Times — CS2 PRO",
      title: "Sua solicitação precisa de um ajuste",
      body: "A administração pediu uma correção antes de decidir. Atualize as informações e reenvie.",
      state: "Aguardando correção",
      cta: "Corrigir solicitação",
    },
    "pt-PT": {
      subject: "Ajuste necessário no pedido de Equipas — CS2 PRO",
      title: "O seu pedido precisa de um ajuste",
      body: "A administração pediu uma correção antes de decidir. Atualize as informações e volte a enviar.",
      state: "A aguardar correção",
      cta: "Corrigir pedido",
    },
    en: {
      subject: "Your Teams request needs a change — CS2 PRO",
      title: "Your request needs a change",
      body: "The administration asked for a correction before deciding. Update the information and send it again.",
      state: "Waiting for your correction",
      cta: "Edit request",
    },
    es: {
      subject: "Tu solicitud de Equipos necesita un ajuste — CS2 PRO",
      title: "Tu solicitud necesita un ajuste",
      body: "La administración pidió una corrección antes de decidir. Actualiza la información y vuelve a enviarla.",
      state: "Esperando corrección",
      cta: "Corregir solicitud",
    },
    fr: {
      subject: "Votre demande Équipes doit être corrigée — CS2 PRO",
      title: "Votre demande doit être corrigée",
      body: "L'administration a demandé une correction avant de décider. Mettez les informations à jour et renvoyez la demande.",
      state: "En attente de correction",
      cta: "Corriger la demande",
    },
  },
  team_suspended: {
    "pt-BR": {
      subject: "Time suspenso — CS2 PRO",
      title: "O time foi suspenso pela administração",
      body: "Enquanto durar a suspensão, o perfil público, o recrutamento, os convites, o envio de demos e as edições ficam bloqueados. Nenhum dado foi apagado: partidas, estatísticas e estratégias continuam guardadas.",
      state: "Suspenso",
      cta: "Abrir o time",
    },
    "pt-PT": {
      subject: "Equipa suspensa — CS2 PRO",
      title: "A equipa foi suspensa pela administração",
      body: "Enquanto durar a suspensão, o perfil público, o recrutamento, os convites, o envio de demos e as edições ficam bloqueados. Nenhum dado foi eliminado: partidas, estatísticas e estratégias continuam guardadas.",
      state: "Suspensa",
      cta: "Abrir a equipa",
    },
    en: {
      subject: "Team suspended — CS2 PRO",
      title: "The team was suspended by the administration",
      body: "While the suspension lasts, the public profile, recruiting, invites, demo uploads and edits are blocked. Nothing was deleted: matches, statistics and strategies are kept.",
      state: "Suspended",
      cta: "Open the team",
    },
    es: {
      subject: "Equipo suspendido — CS2 PRO",
      title: "El equipo fue suspendido por la administración",
      body: "Mientras dure la suspensión, el perfil público, el reclutamiento, las invitaciones, el envío de demos y las ediciones quedan bloqueados. No se eliminó nada: partidas, estadísticas y estrategias siguen guardadas.",
      state: "Suspendido",
      cta: "Abrir el equipo",
    },
    fr: {
      subject: "Équipe suspendue — CS2 PRO",
      title: "L'équipe a été suspendue par l'administration",
      body: "Pendant la suspension, le profil public, le recrutement, les invitations, l'envoi de démos et les modifications sont bloqués. Rien n'a été supprimé : matchs, statistiques et stratégies sont conservés.",
      state: "Suspendue",
      cta: "Ouvrir l'équipe",
    },
  },
  team_reactivated: {
    "pt-BR": {
      subject: "Time reativado — CS2 PRO",
      title: "O time foi reativado",
      body: "A suspensão terminou. Todas as funções do time voltaram a funcionar normalmente.",
      state: "Ativo",
      cta: "Abrir o time",
    },
    "pt-PT": {
      subject: "Equipa reativada — CS2 PRO",
      title: "A equipa foi reativada",
      body: "A suspensão terminou. Todas as funções da equipa voltaram a funcionar normalmente.",
      state: "Ativa",
      cta: "Abrir a equipa",
    },
    en: {
      subject: "Team reactivated — CS2 PRO",
      title: "The team was reactivated",
      body: "The suspension is over. Every team feature works normally again.",
      state: "Active",
      cta: "Open the team",
    },
    es: {
      subject: "Equipo reactivado — CS2 PRO",
      title: "El equipo fue reactivado",
      body: "La suspensión terminó. Todas las funciones del equipo vuelven a funcionar con normalidad.",
      state: "Activo",
      cta: "Abrir el equipo",
    },
    fr: {
      subject: "Équipe réactivée — CS2 PRO",
      title: "L'équipe a été réactivée",
      body: "La suspension est terminée. Toutes les fonctions de l'équipe fonctionnent de nouveau normalement.",
      state: "Active",
      cta: "Ouvrir l'équipe",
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
