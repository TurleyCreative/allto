// A service's section of the place appraisal as an email: what we need from the team first, then the ambition, the
// site at a glance and the evidence, in tables. Email clients (Outlook above all) ignore stylesheets, so every style
// is inline and the layout is tables. It goes on the clipboard as HTML, to paste into a new email, or into an .eml file
// that Outlook opens as a draft ready to send.
import type { Blk, Module } from './appraisal';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const FONT = 'font-family:Arial,Helvetica,sans-serif;';
const INK = '#1f2a2e', MUTED = '#5b6b70', RED = '#c8102e', RULE = '#d5dcde', TINT = '#f2f5f6', ASK = '#fff6d6';

// Outlook (Word underneath) drops margins and type set on paragraphs when an email is pasted in, but keeps what is
// set on table cells. So every heading and paragraph is its own cell, styled there and again on a span inside it, and
// space between them comes from spacer rows of a fixed height.
const span = (style: string, html: string) => `<span style="${FONT}${style}">${html}</span>`;
const cell = (style: string, inner: string, html: string) => `<tr><td style="${FONT}${style}">${span(inner, html)}</td></tr>`;
const gap = (px: number) => `<tr><td style="height:${px}px;line-height:${px}px;font-size:1px;mso-line-height-rule:exactly;">&nbsp;</td></tr>`;
const TYPE = { body: `font-size:15px;line-height:23px;color:${INK};`, note: `font-size:13px;line-height:20px;color:${MUTED};font-style:italic;`, h3: `font-size:16px;line-height:22px;font-weight:bold;color:${INK};`, h2: `font-size:19px;line-height:26px;font-weight:bold;color:${INK};` };
const para = (html: string) => cell(`${TYPE.body}padding:0 0 12px 0;`, TYPE.body, html);
const note = (html: string) => cell(`${TYPE.note}padding:0 0 12px 0;`, TYPE.note, html);
const h3 = (html: string) => gap(10) + cell(`${TYPE.h3}padding:0 0 10px 0;`, TYPE.h3, html);
const h2 = (html: string) => gap(26) + cell(`${TYPE.h2}padding:0 0 8px 0;border-bottom:2px solid ${RED};`, TYPE.h2, html) + gap(14);
const TD = `${FONT}font-size:14px;line-height:21px;color:${INK};padding:9px 12px;border-bottom:1px solid ${RULE};vertical-align:top;`;
const TH = `${TD}background:${TINT};font-weight:bold;text-align:left;`;
const grid = (rows: string) => `<tr><td style="padding:0 0 16px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;border-top:1px solid ${RULE};">${rows}</table></td></tr>`;

/** One block of evidence as rows of the email's table. */
export function blkEmail(b: Blk): string {
  if (b.k === 'p') return para(esc(b.t));
  if (b.k === 'note' || b.k === 'see') return note(esc(b.t));
  if (b.k === 'h') return h3(esc(b.t));
  if (b.k === 'facts') {
    const rows = b.rows.filter(([, v]) => v && v !== '–');
    return rows.length ? grid(rows.map(([k, v]) => `<tr><td width="34%" style="${TH}width:34%;">${span('font-weight:bold;', esc(k))}</td><td style="${TD}">${esc(v)}</td></tr>`).join('')) : '';
  }
  if (b.k === 'table') return grid(`<tr>${b.head.map((h, i) => `<td${b.widths?.[i] ? ` width="${b.widths[i]}%"` : ''} style="${TH}">${span('font-weight:bold;', esc(h))}</td>`).join('')}</tr>${b.rows.map((r) => `<tr>${r.map((x) => `<td style="${TD}">${esc(x)}</td>`).join('')}</tr>`).join('')}`);
  if (b.k === 'bullets') return b.items.map((x) => cell(`${TYPE.body}padding:0 0 8px 14px;`, TYPE.body, `•&nbsp;&nbsp;${esc(x)}`)).join('') + gap(4);
  return '';
}

export interface ServiceEmail {
  project: string; client: string; type: string; ambition: string;
  service: string; lead: string; questions: string[]; input: string;
  glance: [string, string][]; evidence: Module[]; landstack: boolean;
}

const lines = (s: string) => s.split(/\n+/).map((x) => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean);

/** The section as an email body (HTML), its subject line and a plain-text version. */
export function serviceEmail(e: ServiceEmail): { subject: string; html: string; text: string } {
  const subject = `${e.project}: place appraisal, ${e.service} input`;
  const ask = e.questions.length
    ? `<tr><td style="background:${ASK};border-left:5px solid ${RED};padding:18px 20px 10px 20px;${FONT}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
          ${cell(`${TYPE.h3}padding:0 0 12px 0;`, TYPE.h3, `What we need from ${esc(e.service)}`)}
          ${e.questions.map((q, i) => `<tr><td style="${FONT}${TYPE.body}padding:0 0 12px 0;">${span(TYPE.body, `<b>${i + 1}.</b>&nbsp;&nbsp;${esc(q)}`)}</td></tr>`).join('')}
        </table></td></tr>`
    : '';
  const meta = [e.type, e.client && `for ${e.client}`, e.lead && `${e.service} lead: ${e.lead}`].filter(Boolean).join('&nbsp;&nbsp;·&nbsp;&nbsp;');
  const rows = [
    cell(`font-size:12px;line-height:18px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${RED};padding:0 0 6px 0;`, `font-size:12px;font-weight:bold;letter-spacing:1px;color:${RED};`, `PLACE APPRAISAL&nbsp;&nbsp;·&nbsp;&nbsp;${esc(e.service.toUpperCase())}`),
    cell(`font-size:26px;line-height:32px;font-weight:bold;color:${INK};padding:0 0 8px 0;`, `font-size:26px;font-weight:bold;color:${INK};`, esc(e.project)),
    meta ? cell(`font-size:14px;line-height:21px;color:${MUTED};padding:0 0 4px 0;`, `font-size:14px;color:${MUTED};`, meta.split('&nbsp;&nbsp;·&nbsp;&nbsp;').map(esc).join('&nbsp;&nbsp;·&nbsp;&nbsp;')) : '',
    gap(22),
    ask,
    e.ambition.trim() ? h2('The ambition') + lines(e.ambition).map((x) => para(esc(x))).join('') : '',
    e.glance.length ? h2('The site at a glance') + blkEmail({ k: 'facts', rows: e.glance }) : '',
    e.input.trim() ? h2('What we have so far') + lines(e.input).map((x) => para(esc(x))).join('') : '',
    e.evidence.length ? h2('The evidence') + note('From allto’s analysis of the site: a starting point to check, not a conclusion.') : '',
    ...e.evidence.map((m) => gap(8) + cell(`${TYPE.h3}font-size:17px;padding:0 0 10px 0;`, `${TYPE.h3}font-size:17px;`, esc(m.title)) + m.blocks.map(blkEmail).join('')),
    gap(24),
    cell(`${TYPE.note}border-top:1px solid ${RULE};padding:12px 0 0 0;`, TYPE.note, `Internal: for the place team.${e.landstack ? ' Landstack figures are licensed for internal use; check before using them in client documents.' : ''}`),
  ];
  const html = `<table role="presentation" width="680" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;width:100%;max-width:680px;${FONT}color:${INK};">${rows.join('')}</table>`;
  const text = [
    `${e.project}: place appraisal, ${e.service}`,
    e.questions.length ? `\nWHAT WE NEED FROM ${e.service.toUpperCase()}\n${e.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}` : '',
    e.ambition.trim() ? `\nTHE AMBITION\n${e.ambition.trim()}` : '',
    e.glance.length ? `\nTHE SITE AT A GLANCE\n${e.glance.map(([k, v]) => `${k}: ${v}`).join('\n')}` : '',
    e.input.trim() ? `\nWHAT WE HAVE SO FAR\n${e.input.trim()}` : '',
    ...e.evidence.map((m) => `\n${m.title.toUpperCase()}\n${m.blocks.map(blkText).filter(Boolean).join('\n')}`),
    '\nInternal: for the place team.',
  ].filter(Boolean).join('\n');
  return { subject, html, text };
}

function blkText(b: Blk): string {
  if (b.k === 'p' || b.k === 'note' || b.k === 'see') return b.t;
  if (b.k === 'h') return `\n${b.t}`;
  if (b.k === 'facts') return b.rows.filter(([, v]) => v && v !== '–').map(([k, v]) => `${k}: ${v}`).join('\n');
  if (b.k === 'table') return [b.head.join(' | '), ...b.rows.map((r) => r.join(' | '))].join('\n');
  if (b.k === 'bullets') return b.items.map((x) => `- ${x}`).join('\n');
  return '';
}

/** Put the email on the clipboard as formatted HTML (with plain text for anything that can't take it). */
export async function copyEmail(m: { html: string; text: string }): Promise<'html' | 'text'> {
  const C = (window as any).ClipboardItem;
  if (C && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new C({ 'text/html': new Blob([m.html], { type: 'text/html' }), 'text/plain': new Blob([m.text], { type: 'text/plain' }) })]);
      return 'html';
    } catch { /* fall through to plain text */ }
  }
  await navigator.clipboard.writeText(m.text);
  return 'text';
}

/** An .eml file that Outlook opens as an unsent draft (X-Unsent), with the HTML body and a plain-text part. */
export function emlFile(m: { subject: string; html: string; text: string }): Blob {
  const b64 = (s: string) => {
    const bytes = new TextEncoder().encode(s);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/.{76}/g, '$&\r\n');
  };
  const subj = `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(m.subject)))}?=`;
  const boundary = 'allto-' + Date.now().toString(36);
  const doc = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:16px;">${m.html}</body></html>`;
  const eml = [
    'X-Unsent: 1', `Subject: ${subj}`, 'MIME-Version: 1.0', `Content-Type: multipart/alternative; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(m.text), '',
    `--${boundary}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(doc), '',
    `--${boundary}--`, '',
  ].join('\r\n');
  return new Blob([eml], { type: 'message/rfc822' });
}
