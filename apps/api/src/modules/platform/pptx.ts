import { type Sheet, zip } from './files.js';

/**
 * A plain PowerPoint deck of tables: a title slide, then each sheet as a table, split over as many slides as it needs
 * (continued slides say so). Built from the Office Open XML parts directly, with no dependency. Cells are text exactly as
 * exported (amounts keep their decimal text); nothing is rounded, charted or summarised here.
 */
const ROWS_PER_SLIDE = 14;
const SLIDE_W = 12192000;
const SLIDE_H = 6858000;
const EMU_MARGIN = 457200;

const esc = (text: string) => text
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const cell = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const GROUP = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

const run = (text: string, size: number, bold = false) => `<a:r><a:rPr lang="en-GB" sz="${size}"${bold ? ' b="1"' : ''} dirty="0"/><a:t>${esc(text)}</a:t></a:r>`;

function textBox(id: number, name: string, y: number, h: number, text: string, size: number, bold: boolean) {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${EMU_MARGIN}" y="${y}"/><a:ext cx="${SLIDE_W - EMU_MARGIN * 2}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p>${run(text, size, bold)}</a:p></p:txBody></p:sp>`;
}

function table(rows: string[][], header: string[] | null) {
  const all = header ? [header, ...rows] : rows;
  const cols = Math.max(1, ...all.map((r) => r.length));
  const longest = Array.from({ length: cols }, (_, i) => Math.max(4, ...all.map((r) => Math.min(60, (r[i] ?? '').length))));
  const total = longest.reduce((a, b) => a + b, 0);
  const width = SLIDE_W - EMU_MARGIN * 2;
  const widths = longest.map((l) => Math.floor((width * l) / total));
  // The cover's rows (about 15) and a full slide of rows both fit between the title and the bottom edge.
  const rowH = 301752;
  const size = cols > 6 ? 900 : 1100;
  const tr = (r: string[], bold: boolean) => `<a:tr h="${rowH}">${Array.from({ length: cols }, (_, i) => {
    const v = r[i] ?? '';
    const right = /^\(?-?[\d,]+(\.\d+)?\)?%?$/.test(v);
    return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${right ? '<a:pPr algn="r"/>' : ''}${v ? run(v, size, bold) : `<a:endParaRPr lang="en-GB" sz="${size}"/>`}</a:p></a:txBody><a:tcPr/></a:tc>`;
  }).join('')}</a:tr>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="3" name="Table"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`
    + `<p:xfrm><a:off x="${EMU_MARGIN}" y="1280160"/><a:ext cx="${width}" cy="${rowH * all.length}"/></p:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="${header ? 1 : 0}" bandRow="1"/>`
    + `<a:tblGrid>${widths.map((w) => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>`
    + all.map((r, i) => tr(r, Boolean(header) && i === 0)).join('')
    + '</a:tbl></a:graphicData></a:graphic></p:graphicFrame>';
}

const slide = (shapes: string) => `${HEAD}<p:sld ${NS}><p:cSld><p:spTree>${GROUP}${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;

/** The first sheet is treated as the cover (label and value pairs, no header row); the rest as tables with a header row. */
export function toPptx(title: string, sheets: Sheet[]): Buffer {
  const slides: string[] = [];
  sheets.forEach((sheet, n) => {
    const rows = sheet.rows.map((r) => r.map(cell));
    // Leading one-cell rows (a pack section's commentary) are a note under the title, not the table's header.
    const notes: string[] = [];
    while (n > 0 && rows.length > 1 && rows[0]!.filter(Boolean).length <= 1) { const note = rows.shift()!.join(''); if (note) notes.push(note); }
    const header = n === 0 ? null : rows[0] ?? null;
    const body = n === 0 ? rows : rows.slice(1);
    const chunks = n === 0 ? [body] : body.length ?Array.from({ length: Math.ceil(body.length / ROWS_PER_SLIDE) }, (_, i) => body.slice(i * ROWS_PER_SLIDE, (i + 1) * ROWS_PER_SLIDE)) : [[]];
    chunks.forEach((chunk, i) => {
      const heading = n === 0 ? title : `${sheet.name}${chunks.length > 1 ? ` (${i + 1} of ${chunks.length})` : ''}`;
      const sub = n === 0 ? sheet.name : i > 0 ? 'Continued' : notes.join(' ');
      slides.push(slide(textBox(2, 'Title', 365760, 640080, heading, 2400, true) + (sub ? textBox(4, 'Subtitle', 914400, 320040, sub, 1200, false) : '')
        + (chunk.length || header ? table(chunk, header) : textBox(5, 'Empty', 1371600, 320040, 'No rows.', 1200, false))));
    });
  });

  const theme = `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="FinAI"><a:themeElements>`
    + '<a:clrScheme name="FinAI"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2>'
    + '<a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="059669"/></a:accent2><a:accent3><a:srgbClr val="D97706"/></a:accent3><a:accent4><a:srgbClr val="7C3AED"/></a:accent4>'
    + '<a:accent5><a:srgbClr val="DC2626"/></a:accent5><a:accent6><a:srgbClr val="0891B2"/></a:accent6><a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>'
    + '<a:fontScheme name="FinAI"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>'
    + '<a:fmtScheme name="FinAI"><a:fillStyleLst>' + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3) + '</a:fillStyleLst>'
    + '<a:lnStyleLst>' + '<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>'.repeat(3) + '</a:lnStyleLst>'
    + '<a:effectStyleLst>' + '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) + '</a:effectStyleLst>'
    + '<a:bgFillStyleLst>' + '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3) + '</a:bgFillStyleLst></a:fmtScheme>'
    + '</a:themeElements></a:theme>';
  const master = `${HEAD}<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree>${GROUP}</p:spTree></p:cSld>`
    + '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'
    + '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>';
  const layout = `${HEAD}<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${GROUP}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
  const rels = (items: [string, string][]) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.map(([type, target], i) => `<Relationship Id="rId${i + 1}" Type="${REL}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  const presentation = `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>`
    + `<p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst>`
    + `<p:sldSz cx="${SLIDE_W}" cy="${SLIDE_H}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`;
  const types = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
    + '<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>'
    + '<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>'
    + '<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>'
    + slides.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join('')
    + '</Types>';

  const files: { name: string; data: string }[] = [
    { name: '[Content_Types].xml', data: types },
    { name: '_rels/.rels', data: rels([['officeDocument', 'ppt/presentation.xml']]) },
    { name: 'ppt/presentation.xml', data: presentation },
    { name: 'ppt/_rels/presentation.xml.rels', data: rels([['slideMaster', 'slideMasters/slideMaster1.xml'], ['theme', 'theme/theme1.xml'], ...slides.map((_, i) => ['slide', `slides/slide${i + 1}.xml`] as [string, string])]) },
    { name: 'ppt/slideMasters/slideMaster1.xml', data: master },
    { name: 'ppt/slideMasters/_rels/slideMaster1.xml.rels', data: rels([['slideLayout', '../slideLayouts/slideLayout1.xml'], ['theme', '../theme/theme1.xml']]) },
    { name: 'ppt/slideLayouts/slideLayout1.xml', data: layout },
    { name: 'ppt/slideLayouts/_rels/slideLayout1.xml.rels', data: rels([['slideMaster', '../slideMasters/slideMaster1.xml']]) },
    { name: 'ppt/theme/theme1.xml', data: theme },
    ...slides.flatMap((data, i) => [
      { name: `ppt/slides/slide${i + 1}.xml`, data },
      { name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: rels([['slideLayout', '../slideLayouts/slideLayout1.xml']]) },
    ]),
  ];
  return zip(files.map((f) => ({ name: f.name, data: Buffer.from(f.data, 'utf8') })));
}
