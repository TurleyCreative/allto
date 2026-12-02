// The place appraisal brief as a Word document: an internal briefing note that the place team reads, adds to, and
// places in the InDesign template. Every paragraph uses a named style (Kicker, Heading 1, Lead, Body, Caption, Team
// input…), so InDesign's Word import can map each one to the template's own styles. Built in the browser with docx,
// loaded only when a brief is exported.
import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, ImageRun, LineRuleType, Packer, PageNumber, Paragraph, ShadingType,
  Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';
import { activeServices, lines, type Blk, type BriefInput, type FigureKind, type Section } from './appraisal';
import type { Figure } from './placediag';

type Ctx = any;
type Out = Paragraph | Table;

const INK = '1F2A2E', MUTED = '5B6B70', RED = 'C8102E', RULE = 'D5DCDE', TINT = 'F2F5F6', INPUT = 'FFF6D6';
const FONT = 'Arial';

const para = (style: string, text: string, o: { keepNext?: boolean } = {}) =>
  new Paragraph({ style, keepNext: o.keepNext, children: [new TextRun(text)] });
const cellBorders = { top: { style: BorderStyle.SINGLE, size: 4, color: RULE }, bottom: { style: BorderStyle.SINGLE, size: 4, color: RULE }, left: { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' }, right: { style: BorderStyle.NIL, size: 0, color: 'FFFFFF' } };
const cell = (text: string, o: { head?: boolean; width?: number } = {}) =>
  new TableCell({
    borders: cellBorders,
    width: o.width ? { size: o.width, type: WidthType.PERCENTAGE } : undefined,
    shading: o.head ? { type: ShadingType.CLEAR, color: 'auto', fill: TINT } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [para(o.head ? 'TableLabel' : 'TableText', text)],
  });
function table(head: string[] | null, rows: string[][], widths?: number[], labelCol = false): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      ...(head ? [new TableRow({ tableHeader: true, children: head.map((h, i) => cell(h, { head: true, width: widths?.[i] })) })] : []),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((t, i) => cell(t, { width: widths?.[i], head: labelCol && i === 0 })) })),
    ],
  });
}
const spacer = () => new Paragraph({ style: 'Body', children: [] });

export function bytes(dataUrl: string): Uint8Array {
  const b = atob(dataUrl.split(',')[1]);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

/** Figures in the order they appear, so the zip's file names match the captions' numbers. */
export function figureOrder(sections: Section[], figs: Partial<Record<FigureKind, Figure>>): FigureKind[] {
  const out: FigureKind[] = [];
  for (const s of sections) for (const b of s.blocks) if (b.k === 'fig' && figs[b.id] && !out.includes(b.id)) out.push(b.id);
  return out;
}

function blocks(bs: Blk[], figs: Partial<Record<FigureKind, Figure>>, order: FigureKind[]): Out[] {
  const out: Out[] = [];
  for (const b of bs) {
    if (b.k === 'p') out.push(para('Body', b.t));
    else if (b.k === 'note') out.push(para('Note', b.t));
    else if (b.k === 'h') out.push(new Paragraph({ heading: HeadingLevel.HEADING_2, keepNext: true, children: [new TextRun(b.t)] }));
    else if (b.k === 'facts') {
      const r = b.rows.filter(([, v]) => v && v !== '–');
      if (r.length) out.push(table(null, r, [34, 66], true), spacer());
    } else if (b.k === 'table') out.push(table(b.head, b.rows, b.widths), spacer());
    else if (b.k === 'bullets') b.items.forEach((t) => out.push(new Paragraph({ style: 'Body', bullet: { level: 0 }, children: [new TextRun(t)] })));
    else if (b.k === 'see') out.push(para('CrossReference', b.t));
    else if (b.k === 'questions') b.items.forEach((t) => out.push(new Paragraph({ style: 'Question', bullet: { level: 0 }, children: [new TextRun(t)] })));
    else if (b.k === 'input') {
      const ls = lines(b.text);
      if (ls.length) ls.forEach((t) => out.push(para('TeamInput', t)));
      else out.push(para('Placeholder', `[${b.who} to add their findings, opportunities and constraints here.]`));
    } else if (b.k === 'fig') {
      const f = figs[b.id];
      if (!f) continue;
      const n = order.indexOf(b.id) + 1, w = 600, h = Math.round((w * f.h) / f.w);
      out.push(
        new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 60 }, children: [new ImageRun({ type: f.src.startsWith('data:image/png') ? 'png' : 'jpg', data: bytes(f.src), transformation: { width: w, height: Math.min(h, 760) } })] }),
        new Paragraph({ style: 'Caption', children: [new TextRun({ text: `Figure ${n}. `, bold: true }), new TextRun(`${b.caption}. `), new TextRun({ text: `Source: ${b.source}.`, italics: true })] }),
      );
    }
  }
  return out;
}

export async function briefingNote(A: BriefInput, c: Ctx, sections: Section[], figs: Partial<Record<FigureKind, Figure>>): Promise<Blob> {
  const a = A.aspire, order = figureOrder(sections, figs);
  const date = a.date ? new Date(a.date + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const svc = activeServices(A);
  const body: Out[] = [];

  body.push(para('Kicker', 'Internal briefing note'));
  body.push(new Paragraph({ heading: HeadingLevel.TITLE, children: [new TextRun(`Place appraisal: ${a.project || c?.place || 'Site'}`)] }));
  body.push(table(null, ([['Client', a.client], ['Kind of place', a.type], ['Prepared by', a.preparedBy], ['Date', date], ['Services', svc.map((s) => s.ans.name + (s.ans.lead ? ` (${s.ans.lead})` : '')).join('; ')]] as [string, string][]).filter(([, v]) => v), [34, 66], true));
  body.push(spacer());
  body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Purpose')] }));
  body.push(para('Body', `This note starts the place appraisal for ${a.project || 'the site'}. It sets out what the client wants to achieve and what the evidence from allto: Place says about the site, then gives each service its own section: the evidence it needs, space for the team’s input, and questions to answer. It is for the place team, not the client, and is the starting point for the appraisal document.`));

  for (const s of sections) {
    body.push(para('Kicker', s.kicker, { keepNext: true }));
    body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, keepNext: true, children: [new TextRun(s.title)] }));
    if (s.lead) body.push(para('Lead', s.lead));
    body.push(...blocks(s.blocks, figs, order));
  }

  body.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun('Sources and limits')] }));
  const sources: string[] = [...(c?.sources || []), 'Census 2021 (ONS); English Indices of Deprivation 2019 (MHCLG)', 'Surface water flood risk: Environment Agency'];
  if (figs.imd || figs.flood) sources.push('Basemap © Mapbox © OpenStreetMap contributors');
  [...new Set(sources), ...(c?.caveats || [])].forEach((t: string) => body.push(new Paragraph({ style: 'Note', bullet: { level: 0 }, children: [new TextRun(t)] })));
  if (c?.planningAndMarket) body.push(para('Note', 'Landstack data is licensed for internal use: check the licence before any of it goes into a client document.'));

  const st = (id: string, name: string, run: Record<string, unknown>, paragraph: Record<string, unknown> = {}) => ({ id, name, basedOn: 'Normal', next: 'Body', quickFormat: true, run: { font: FONT, ...run }, paragraph });
  const doc = new Document({
    creator: a.preparedBy || 'allto: Place',
    title: `Place appraisal: ${a.project}`,
    description: 'Place appraisal brief from allto: Place',
    styles: {
      default: { document: { run: { font: FONT, size: 21, color: INK }, paragraph: { spacing: { line: 276, lineRule: LineRuleType.AUTO } } } },
      paragraphStyles: [
        { id: 'Title', name: 'Title', basedOn: 'Normal', next: 'Body', run: { font: FONT, size: 44, bold: true, color: INK }, paragraph: { spacing: { after: 160 } } },
        { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Body', quickFormat: true, run: { font: FONT, size: 32, bold: true, color: INK }, paragraph: { spacing: { before: 120, after: 120 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: RED, space: 4 } } } },
        { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Body', quickFormat: true, run: { font: FONT, size: 23, bold: true, color: INK }, paragraph: { spacing: { before: 220, after: 80 } } },
        st('Body', 'Body', { size: 21, color: INK }, { spacing: { after: 120 } }),
        st('Kicker', 'Kicker', { size: 17, bold: true, color: RED, allCaps: true, characterSpacing: 30 }, { spacing: { before: 360, after: 40 } }),
        st('Lead', 'Lead', { size: 25, color: INK }, { spacing: { after: 160 } }),
        st('Note', 'Note', { size: 18, italics: true, color: MUTED }, { spacing: { after: 100 } }),
        st('Caption', 'Caption', { size: 18, color: MUTED }, { spacing: { after: 200 } }),
        st('CrossReference', 'Cross reference', { size: 19, italics: true, color: MUTED }, { spacing: { after: 80 } }),
        st('Question', 'Question', { size: 21, color: INK }, { spacing: { after: 60 } }),
        st('TeamInput', 'Team input', { size: 21, color: INK }, { spacing: { after: 100 }, shading: { type: ShadingType.CLEAR, color: 'auto', fill: INPUT } }),
        st('Placeholder', 'Placeholder', { size: 21, italics: true, color: '8A6D00' }, { spacing: { after: 100 }, shading: { type: ShadingType.CLEAR, color: 'auto', fill: INPUT } }),
        st('TableText', 'Table text', { size: 19 }, { spacing: { before: 0, after: 0 } }),
        st('TableLabel', 'Table label', { size: 19, bold: true }, { spacing: { before: 0, after: 0 } }),
      ],
    },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
      footers: {
        default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `Place appraisal: ${a.project}  ·  Internal  ·  `, size: 16, color: MUTED }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: MUTED })] })] }),
      },
      children: body,
    }],
  });
  return Packer.toBlob(doc);
}

/** The brief, its figures as full-size files, the axonometric as SVG and a note on the styles, in one zip for InDesign. */
export async function briefingPack(A: BriefInput, c: Ctx, sections: Section[], figs: Partial<Record<FigureKind, Figure>>, axoSVG: string | null, slug: string): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  zip.file(`${slug}-place-appraisal-brief.docx`, await briefingNote(A, c, sections, figs));
  const order = figureOrder(sections, figs);
  const NAMES: Record<FigureKind, string> = { axo: 'axonometric', plan: 'figure-ground', '3d': '3d-view', imd: 'deprivation', flood: 'surface-water', walk: 'walking-reach' };
  const num = (k: FigureKind) => String(order.indexOf(k) + 1).padStart(2, '0');
  order.forEach((k) => zip.file(`figures/figure-${num(k)}-${NAMES[k]}.${figs[k]!.src.startsWith('data:image/png') ? 'png' : 'jpg'}`, bytes(figs[k]!.src)));
  if (axoSVG && order.includes('axo')) zip.file(`figures/figure-${num('axo')}-axonometric.svg`, axoSVG);
  zip.file('READ ME.txt', [
    `Place appraisal brief: ${A.aspire.project}`,
    '',
    'Into InDesign',
    '1. File > Place the .docx with "Show Import Options" ticked.',
    '2. Under Formatting choose "Preserve Styles and Formatting", then "Customize Style Import" to map each',
    '   Word style below to a style in the template (or "Use InDesign Style Definition" if the names match).',
    '3. Relink the pictures to the files in figures/: full size, and the axonometric also as SVG.',
    '',
    'Word paragraph styles in the brief',
    '  Title, Heading 1, Heading 2   the title, section headings and sub-headings',
    '  Kicker                         the small capitals above each section heading',
    '  Lead                           the opening line of a section',
    '  Body                           running text',
    '  Note                           sources, caveats and small print',
    '  Caption                        figure captions',
    '  Cross reference                pointers to evidence shown under another service',
    '  Question                       questions for each service team',
    '  Team input                     what each service team has written',
    '  Placeholder                    where a team still needs to add their input',
    '  Table text, Table label        table cells and their labels',
    '',
    'This is an internal note. Landstack figures are licensed for internal use: check before using them in client documents.',
  ].join('\r\n'));
  return zip.generateAsync({ type: 'blob' });
}
