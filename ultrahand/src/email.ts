// A service's section of the place appraisal as an email: what we need from the team first, then the ambition, the
// site at a glance and the evidence, in tables. Email clients (Outlook above all) ignore stylesheets, so every style
// is inline and the layout is tables. It goes on the clipboard as HTML, to paste into a new email, or into an .eml file
// that Outlook opens as a draft ready to send.
import type { Blk, Module } from './appraisal';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const FONT = "font-family:Arial,Helvetica,sans-serif;";
const INK = '#1f2a2e', MUTED = '#5b6b70', RED = '#c8102e', RULE = '#d5dcde', TINT = '#f2f5f6', ASK = '#fff6d6';
const P = `${FONT}font-size:14px;line-height:1.5;color:${INK};margin:0 0 10px;`;
const NOTE = `${FONT}font-size:12px;line-height:1.45;color:${MUTED};font-style:italic;margin:0 0 10px;`;
const H2 = `${FONT}font-size:17px;font-weight:bold;color:${INK};margin:26px 0 8px;padding-bottom:5px;border-bottom:2px solid ${RED};`;
const H3 = `${FONT}font-size:14px;font-weight:bold;color:${INK};margin:16px 0 6px;`;
const TABLE = `border-collapse:collapse;width:100%;margin:0 0 12px;${FONT}font-size:13px;`;
const TD = `padding:6px 8px;border-top:1px solid ${RULE};border-bottom:1px solid ${RULE};vertical-align:top;color:${INK};${FONT}font-size:13px;line-height:1.4;`;
const TH = `${TD}background:${TINT};font-weight:bold;text-align:left;`;

/** One block of evidence as email-safe HTML. */
export function blkEmail(b: Blk): string {
  if (b.k === 'p') return `<p style="${P}">${esc(b.t)}</p>`;
  if (b.k === 'note' || b.k === 'see') return `<p style="${NOTE}">${esc(b.t)}</p>`;
  if (b.k === 'h') return `<p style="${H3}">${esc(b.t)}</p>`;
  if (b.k === 'facts') {
    const rows = b.rows.filter(([, v]) => v && v !== '–');
    return rows.length ? `<table role="presentation" cellpadding="0" cellspacing="0" style="${TABLE}">${rows.map(([k, v]) => `<tr><td style="${TH}width:34%;">${esc(k)}</td><td style="${TD}">${esc(v)}</td></tr>`).join('')}</table>` : '';
  }
  if (b.k === 'table') return `<table cellpadding="0" cellspacing="0" style="${TABLE}"><tr>${b.head.map((h, i) => `<th style="${TH}${b.widths?.[i] ? `width:${b.widths[i]}%;` : ''}">${esc(h)}</th>`).join('')}</tr>${b.rows.map((r) => `<tr>${r.map((x) => `<td style="${TD}">${esc(x)}</td>`).join('')}</tr>`).join('')}</table>`;
  if (b.k === 'bullets') return `<ul style="margin:0 0 10px;padding-left:20px;">${b.items.map((x) => `<li style="${P}margin:0 0 4px;">${esc(x)}</li>`).join('')}</ul>`;
  return '';
}

export interface ServiceEmail {
  project: string; client: string; type: string; ambition: string;
  service: string; lead: string; questions: string[]; input: string;
  glance: [string, string][]; evidence: Module[]; landstack: boolean;
}

/** The section as an email body (HTML) and its subject line. */
export function serviceEmail(e: ServiceEmail): { subject: string; html: string; text: string } {
  const subject = `${e.project}: place appraisal, ${e.service} input`;
  const ask = e.questions.length
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;margin:0 0 6px;"><tr><td style="background:${ASK};padding:14px 16px;border-left:4px solid ${RED};">
        <p style="${P}font-weight:bold;margin:0 0 8px;">What we need from ${esc(e.service)}</p>
        <ol style="margin:0;padding-left:20px;">${e.questions.map((q) => `<li style="${P}margin:0 0 6px;">${esc(q)}</li>`).join('')}</ol>
      </td></tr></table>`
    : '';
  const input = e.input.trim()
    ? `<p style="${H2}">What we have so far</p>${e.input.split(/\n+/).map((x) => x.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean).map((x) => `<p style="${P}">${esc(x)}</p>`).join('')}`
    : '';
  const html = `<div style="max-width:680px;${FONT}color:${INK};">
    <p style="${FONT}font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${RED};margin:0 0 4px;">Place appraisal · ${esc(e.service)}</p>
    <p style="${FONT}font-size:22px;font-weight:bold;color:${INK};margin:0 0 4px;line-height:1.2;">${esc(e.project)}</p>
    <p style="${FONT}font-size:13px;color:${MUTED};margin:0 0 18px;">${esc([e.type, e.client && `for ${e.client}`, e.lead && `${e.service} lead: ${e.lead}`].filter(Boolean).join(' · '))}</p>
    ${ask}
    ${e.ambition.trim() ? `<p style="${H2}">The ambition</p>${e.ambition.split(/\n+/).filter((x) => x.trim()).map((x) => `<p style="${P}">${esc(x.trim())}</p>`).join('')}` : ''}
    ${e.glance.length ? `<p style="${H2}">The site at a glance</p>${blkEmail({ k: 'facts', rows: e.glance })}` : ''}
    ${input}
    ${e.evidence.length ? `<p style="${H2}">The evidence</p><p style="${NOTE}">From allto’s analysis of the site: a starting point to check, not a conclusion.</p>` : ''}
    ${e.evidence.map((m) => `<p style="${H3}font-size:15px;margin-top:20px;">${esc(m.title)}</p>${m.blocks.map(blkEmail).join('')}`).join('')}
    <p style="${NOTE}margin-top:24px;border-top:1px solid ${RULE};padding-top:10px;">Internal: for the place team.${e.landstack ? ' Landstack figures are licensed for internal use; check before using them in client documents.' : ''}</p>
  </div>`;
  const text = [
    `${e.project}: place appraisal, ${e.service}`,
    e.questions.length ? `\nWHAT WE NEED FROM ${e.service.toUpperCase()}\n${e.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}` : '',
    e.ambition.trim() ? `\nTHE AMBITION\n${e.ambition.trim()}` : '',
    e.glance.length ? `\nTHE SITE AT A GLANCE\n${e.glance.map(([k, v]) => `${k}: ${v}`).join('\n')}` : '',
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
