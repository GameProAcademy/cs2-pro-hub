/**
 * FASE 2.5 — GamePro email layout.
 *
 * One shell for every message: dark background, centred card, official logo header (image only),
 * legal/contextual footer, preheader text for the inbox preview.
 */
import { EMAIL_THEME as T, escapeHtml } from "./email.theme";

export interface EmailLayoutInput {
  /** Inbox subject line (not rendered in the body). */
  subject: string;
  /** Short inbox preview line. */
  preheader: string;
  /** Pre-rendered body HTML (built with email.components). */
  body: string;
  /** Footer note, e.g. "you received this because…". */
  footerNote: string;
  /** BCP-47 tag for the `lang` attribute. */
  lang?: string;
}

export function renderEmailLayout({
  subject,
  preheader,
  body,
  footerNote,
  lang = "pt-BR",
}: EmailLayoutInput): string {
  // The footer note appears once: templates that already close the card with it are not repeated.
  const note = escapeHtml(footerNote);
  const footer = note && !body.includes(note) ? note : "";
  return `<!DOCTYPE html>
<html lang="${escapeHtml(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background-color:${T.background};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:${T.background};">
  <tr>
    <td align="center" style="padding:32px 16px;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:${T.maxWidth};">
        <tr>
          <td style="padding:0 4px 18px;">
            <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
              <tr>
                <td align="left" valign="middle" style="vertical-align:middle;">
                  <img src="${T.logoUrl}" width="${T.logoWidth}" height="${T.logoHeight}" alt="GamePro" style="display:block;border:0;outline:none;text-decoration:none;width:${T.logoWidth}px;height:${T.logoHeight}px;">
                </td>
                <td align="right" valign="middle" style="vertical-align:middle;font-family:${T.fontFamily};font-size:18px;line-height:${T.logoHeight}px;font-weight:800;letter-spacing:0.5px;color:${T.primary};white-space:nowrap;">${T.brandDomain}</td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td bgcolor="${T.surface}" style="border:1px solid ${T.border};border-radius:${T.radius};padding:28px 26px;">
${body}
          </td>
        </tr>
        <tr>
          <td style="padding:18px 6px 0;font-family:${T.fontFamily};font-size:11px;line-height:1.6;color:${T.textMuted};">
            ${footer}
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}
