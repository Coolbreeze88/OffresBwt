import PDFDocument from 'pdfkit';
import { ChartJSNodeCanvas } from 'chartjs-node-canvas';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import db from '../database.js';

// ---------- Color palette ----------
const COLORS = {
  blue:    '#1E5AA8',
  green:   '#16a34a',
  red:     '#dc2626',
  amber:   '#d97706',
  gray:    '#6b7280',
  light:   '#e5e7eb',
  text:    '#1f2937',
  muted:   '#6b7280',
};

const PIE_COLORS = ['#16a34a', '#d97706', '#dc2626', '#1E5AA8', '#7c3aed', '#0891b2'];
const BAR_COLORS = ['#1E5AA8', '#3b82f6', '#60a5fa', '#93c5fd', '#bfdbfe', '#dbeafe', '#0891b2', '#0e7490'];

const chartCanvas = new ChartJSNodeCanvas({
  width: 700,
  height: 350,
  backgroundColour: 'white',
  chartCallback: (ChartJS) => {
    ChartJS.defaults.font.family = 'sans-serif';
    ChartJS.defaults.color = '#1f2937';
    ChartJS.register(ChartDataLabels);
    // Disable datalabels by default; each chart opts in
    ChartJS.defaults.set('plugins.datalabels', { display: false });
  },
});

// Format manuel pour ne pas dépendre d'ICU full sur Alpine
function thousands(intStr) {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
const fmt = (n) => {
  const v = Number(n) || 0;
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v).toFixed(2);
  const [intPart, decPart] = abs.split('.');
  return `${sign}${thousands(intPart)},${decPart} €`;
};
const fmtInt = (n) => {
  const v = Math.round(Number(n) || 0);
  const sign = v < 0 ? '-' : '';
  return `${sign}${thousands(String(Math.abs(v)))}`;
};

// ---------- SQL helpers ----------
const LATEST_REVISION_SQL = `
  SELECT o.* FROM offers o
  INNER JOIN (
    SELECT offer_number, MAX(CAST(revision AS INTEGER)) as max_rev
    FROM offers GROUP BY offer_number
  ) latest ON o.offer_number = latest.offer_number
    AND CAST(o.revision AS INTEGER) = latest.max_rev
`;

function fetchFilteredOffers(filters) {
  const offers = db.prepare(`
    SELECT o.*, c.name as client_name
    FROM (${LATEST_REVISION_SQL}) o
    LEFT JOIN clients c ON o.client_id = c.id
  `).all();

  return offers.filter(o => {
    if (filters.status && o.status !== filters.status) return false;
    if (filters.type && (o.offer_type || 'offre') !== filters.type) return false;
    if (filters.client_id && String(o.client_id) !== String(filters.client_id)) return false;
    if (filters.month && !(o.date || '').startsWith(filters.month)) return false;
    if (filters.date_from && (o.date || '') < filters.date_from) return false;
    if (filters.date_to && (o.date || '') > filters.date_to) return false;
    return true;
  });
}

// ---------- Aggregations ----------
function computeKpis(offers) {
  let gagne = 0, perdu = 0, encours = 0, partielGagne = 0, partielPerdu = 0;
  const counts = { 'Gagne': 0, 'Perdu': 0, 'En cours': 0, 'Partiel': 0 };
  for (const o of offers) {
    counts[o.status] = (counts[o.status] || 0) + 1;
    if (o.status === 'Gagne') gagne += o.won_amount || 0;
    else if (o.status === 'Perdu') perdu += o.total_ht || 0;
    else if (o.status === 'En cours') encours += o.total_ht || 0;
    else if (o.status === 'Partiel') {
      partielGagne += o.won_amount || 0;
      partielPerdu += Math.max(0, (o.total_ht || 0) - (o.won_amount || 0));
    }
  }
  const totalGagne = gagne + partielGagne;
  const totalPerdu = perdu + partielPerdu;
  const decided = totalGagne + totalPerdu;
  const transformRate = decided > 0 ? (totalGagne / decided) * 100 : 0;
  return {
    counts, gagne, perdu, encours, partielGagne, partielPerdu,
    totalGagne, totalPerdu, transformRate,
    totalHT: offers.reduce((s, o) => s + (o.total_ht || 0), 0),
    nbOffers: offers.length,
  };
}

function aggregateByClient(offers) {
  const map = new Map();
  for (const o of offers) {
    const key = o.client_name || '(inconnu)';
    if (!map.has(key)) map.set(key, { client: key, count: 0, gagne: 0, perdu: 0, encours: 0 });
    const row = map.get(key);
    row.count++;
    if (o.status === 'Gagne') row.gagne += o.won_amount || 0;
    else if (o.status === 'Perdu') row.perdu += o.total_ht || 0;
    else if (o.status === 'En cours') row.encours += o.total_ht || 0;
    else if (o.status === 'Partiel') {
      row.gagne += o.won_amount || 0;
      row.perdu += Math.max(0, (o.total_ht || 0) - (o.won_amount || 0));
    }
  }
  for (const r of map.values()) {
    const decided = r.gagne + r.perdu;
    r.transform = decided > 0 ? (r.gagne / decided) * 100 : 0;
  }
  return Array.from(map.values()).sort((a, b) => b.gagne - a.gagne);
}

// Top articles : lignes des offres Gagné (toutes) + Partiel (lignes acceptées seulement)
function aggregateByArticle(offers) {
  const map = new Map();
  for (const o of offers) {
    const isWon = o.status === 'Gagne';
    const isPartial = o.status === 'Partiel';
    if (!isWon && !isPartial) continue;

    const lines = db.prepare('SELECT * FROM offer_lines WHERE offer_id = ? ORDER BY position').all(o.id);
    let acceptedSet = null;
    if (isPartial) {
      try { acceptedSet = new Set((JSON.parse(o.accepted_line_ids || '[]') || []).map(String)); }
      catch { acceptedSet = new Set(); }
    }

    for (const l of lines) {
      if (l.is_discount) continue;
      if (isPartial && !acceptedSet.has(String(l.id))) continue;

      // Use article_ref + description as key (some lines have empty ref)
      const key = `${l.article_ref || ''}||${l.description || ''}`;
      if (!map.has(key)) {
        map.set(key, {
          ref: l.article_ref || '',
          desc: l.description || '',
          qty: 0,
          ca: 0,
        });
      }
      const row = map.get(key);
      const qty = l.quantity || 0;
      const lineTotal = qty * (l.unit_price || 0);
      row.qty += qty;
      row.ca += lineTotal;
    }
  }
  return Array.from(map.values());
}

function aggregateByMonth(offers) {
  const map = new Map();
  for (const o of offers) {
    const m = (o.date || '').slice(0, 7); // YYYY-MM
    if (!m) continue;
    if (!map.has(m)) map.set(m, { month: m, gagne: 0, perdu: 0, encours: 0 });
    const row = map.get(m);
    if (o.status === 'Gagne') row.gagne += o.won_amount || 0;
    else if (o.status === 'Perdu') row.perdu += o.total_ht || 0;
    else if (o.status === 'En cours') row.encours += o.total_ht || 0;
    else if (o.status === 'Partiel') {
      row.gagne += o.won_amount || 0;
      row.perdu += Math.max(0, (o.total_ht || 0) - (o.won_amount || 0));
    }
  }
  return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
}

// ---------- Chart rendering ----------
async function renderPie(labels, data, title) {
  const total = data.reduce((s, v) => s + v, 0);
  return await chartCanvas.renderToBuffer({
    type: 'pie',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: PIE_COLORS,
        borderWidth: 2,
        borderColor: '#ffffff',
      }],
    },
    options: {
      responsive: false,
      layout: { padding: 24 },
      plugins: {
        legend: { position: 'right', labels: { font: { size: 13 } } },
        title: { display: !!title, text: title, font: { size: 16, weight: 'bold' }, color: COLORS.text },
        tooltip: { enabled: false },
        datalabels: {
          display: (ctx) => ctx.dataset.data[ctx.dataIndex] / total >= 0.04,
          color: '#ffffff',
          font: { weight: 'bold', size: 11 },
          textStrokeColor: 'rgba(0,0,0,0.45)',
          textStrokeWidth: 3,
          formatter: (value) => {
            const pct = total > 0 ? (value / total) * 100 : 0;
            return `${fmt(value)}\n(${pct.toFixed(1)} %)`;
          },
          textAlign: 'center',
        },
      },
    },
  }, 'image/png');
}

async function renderHorizontalBar(labels, data, title, color = COLORS.blue) {
  const maxVal = Math.max(...data, 0);
  return await chartCanvas.renderToBuffer({
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: color,
        borderRadius: 4,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: false,
      layout: { padding: { right: 90 } },
      plugins: {
        legend: { display: false },
        title: { display: !!title, text: title, font: { size: 16, weight: 'bold' }, color: COLORS.text },
        datalabels: {
          display: true,
          anchor: 'end',
          align: 'end',
          color: COLORS.text,
          font: { weight: 'bold', size: 10 },
          formatter: (value) => fmt(value),
        },
      },
      scales: {
        x: {
          ticks: { font: { size: 11 } },
          grid: { color: '#f3f4f6' },
          suggestedMax: maxVal * 1.18,
        },
        y: { ticks: { font: { size: 11 } }, grid: { display: false } },
      },
    },
  }, 'image/png');
}

async function renderStackedBar(labels, datasets, title) {
  // Compute max stack height for threshold of label visibility
  const stackTotals = labels.map((_, i) => datasets.reduce((s, d) => s + (d.data[i] || 0), 0));
  const maxStack = Math.max(...stackTotals, 0);
  return await chartCanvas.renderToBuffer({
    type: 'bar',
    data: { labels, datasets },
    options: {
      responsive: false,
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 12 } } },
        title: { display: !!title, text: title, font: { size: 16, weight: 'bold' }, color: COLORS.text },
        datalabels: {
          display: (ctx) => {
            const v = ctx.dataset.data[ctx.dataIndex] || 0;
            // Hide labels for tiny segments (<6% of tallest stack)
            return maxStack > 0 ? (v / maxStack) >= 0.06 : false;
          },
          color: '#ffffff',
          font: { weight: 'bold', size: 10 },
          textStrokeColor: 'rgba(0,0,0,0.45)',
          textStrokeWidth: 2,
          formatter: (value) => fmt(value),
        },
      },
      scales: {
        x: { stacked: true, ticks: { font: { size: 11 } }, grid: { display: false } },
        y: { stacked: true, ticks: { font: { size: 11 } }, grid: { color: '#f3f4f6' } },
      },
    },
  }, 'image/png');
}

// ---------- PDF rendering ----------
function drawHeader(doc, title, subtitle) {
  doc.fillColor(COLORS.blue).fontSize(20).font('Helvetica-Bold').text(title, { align: 'left' });
  if (subtitle) {
    doc.fillColor(COLORS.muted).fontSize(10).font('Helvetica').text(subtitle);
  }
  doc.moveDown(0.5);
  doc.strokeColor(COLORS.blue).lineWidth(1.5).moveTo(doc.x, doc.y).lineTo(doc.page.width - doc.page.margins.right, doc.y).stroke();
  doc.moveDown(0.7);
  doc.fillColor(COLORS.text);
}

function drawSectionTitle(doc, text) {
  doc.moveDown(0.5);
  doc.fillColor(COLORS.blue).fontSize(14).font('Helvetica-Bold').text(text);
  doc.moveDown(0.3);
  doc.fillColor(COLORS.text).font('Helvetica').fontSize(10);
}

function drawKpiBox(doc, x, y, w, h, label, value, sub, color) {
  doc.save();
  doc.roundedRect(x, y, w, h, 6).fillAndStroke(color.bg, color.border);
  doc.fillColor(color.text).font('Helvetica').fontSize(9).text(label, x + 8, y + 6, { width: w - 16 });
  doc.fillColor(color.value).font('Helvetica-Bold').fontSize(14).text(value, x + 8, y + 22, { width: w - 16 });
  if (sub) doc.fillColor(color.text).font('Helvetica').fontSize(8).text(sub, x + 8, y + h - 16, { width: w - 16 });
  doc.restore();
}

function drawTable(doc, columns, rows, options = {}) {
  const startX = doc.x;
  let y = doc.y;
  const rowH = options.rowH || 16;
  const headerH = options.headerH || 18;
  const totalW = columns.reduce((s, c) => s + c.w, 0);

  // Header
  doc.save();
  doc.rect(startX, y, totalW, headerH).fill(COLORS.blue);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
  let x = startX;
  for (const c of columns) {
    doc.text(c.label, x + 4, y + 5, { width: c.w - 8, align: c.align || 'left', lineBreak: false });
    x += c.w;
  }
  doc.restore();
  y += headerH;

  // Rows
  doc.font('Helvetica').fontSize(9).fillColor(COLORS.text);
  for (let i = 0; i < rows.length; i++) {
    if (y + rowH > doc.page.height - doc.page.margins.bottom - 20) {
      doc.addPage();
      y = doc.page.margins.top;
      // redraw header
      doc.save();
      doc.rect(startX, y, totalW, headerH).fill(COLORS.blue);
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
      let xx = startX;
      for (const c of columns) {
        doc.text(c.label, xx + 4, y + 5, { width: c.w - 8, align: c.align || 'left', lineBreak: false });
        xx += c.w;
      }
      doc.restore();
      y += headerH;
      doc.font('Helvetica').fontSize(9).fillColor(COLORS.text);
    }
    if (i % 2 === 1) {
      doc.save();
      doc.rect(startX, y, totalW, rowH).fill('#f9fafb');
      doc.restore();
    }
    let xx = startX;
    const row = rows[i];
    for (const c of columns) {
      const v = row[c.key];
      const text = v === null || v === undefined ? '' : String(v);
      doc.fillColor(COLORS.text).text(text, xx + 4, y + 4, {
        width: c.w - 8, align: c.align || 'left', lineBreak: false, ellipsis: true,
      });
      xx += c.w;
    }
    y += rowH;
  }
  doc.x = startX;
  doc.y = y + 4;
}

function describeFilters(filters) {
  const parts = [];
  if (filters.status) parts.push(`Statut: ${filters.status}`);
  if (filters.type) parts.push(`Type: ${filters.type === 'bon_commande' ? 'Bon de commande' : "Demande d'offre"}`);
  if (filters.client_name) parts.push(`Client: ${filters.client_name}`);
  if (filters.month) parts.push(`Mois: ${filters.month}`);
  if (filters.date_from || filters.date_to) {
    parts.push(`Periode: ${filters.date_from || '...'} a ${filters.date_to || '...'}`);
  }
  return parts.length > 0 ? parts.join(' | ') : 'Tous les filtres';
}

// ---------- Public entry ----------
export async function generateStatsPdf(filters) {
  const offers = fetchFilteredOffers(filters);
  const kpis = computeKpis(offers);
  const byClient = aggregateByClient(offers);
  const byArticle = aggregateByArticle(offers);
  const byMonth = aggregateByMonth(offers);

  // Resolve client name if filter is set
  if (filters.client_id) {
    const c = db.prepare('SELECT name FROM clients WHERE id = ?').get(filters.client_id);
    if (c) filters.client_name = c.name;
  }

  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
  const chunks = [];
  doc.on('data', c => chunks.push(c));
  const finished = new Promise(resolve => doc.on('end', () => resolve(Buffer.concat(chunks))));

  // ============ PAGE 1 - SYNTHESE ============
  drawHeader(doc, 'Rapport statistiques', `Genere le ${new Date().toLocaleDateString('fr-FR')} | ${describeFilters(filters)}`);

  drawSectionTitle(doc, 'Synthese');
  doc.fillColor(COLORS.text).font('Helvetica').fontSize(10);
  doc.text(`${kpis.nbOffers} offre${kpis.nbOffers > 1 ? 's' : ''} | Montant total HT : ${fmt(kpis.totalHT)} | Taux de transformation : ${kpis.transformRate.toFixed(1)} %`);
  doc.moveDown(0.6);

  // KPI boxes
  const margin = doc.page.margins.left;
  const pageW = doc.page.width - margin * 2;
  const kpiW = (pageW - 12) / 4;
  const kpiH = 56;
  let kpiY = doc.y;
  drawKpiBox(doc, margin, kpiY, kpiW, kpiH, 'Gagne', fmt(kpis.totalGagne), `${kpis.counts['Gagne'] || 0} gagne${(kpis.counts['Gagne'] || 0) > 1 ? 's' : ''}`,
    { bg: '#ecfdf5', border: '#a7f3d0', text: '#065f46', value: '#065f46' });
  drawKpiBox(doc, margin + (kpiW + 4), kpiY, kpiW, kpiH, 'Partiel (gagne)', fmt(kpis.partielGagne), `${kpis.counts['Partiel'] || 0} partiel${(kpis.counts['Partiel'] || 0) > 1 ? 's' : ''}`,
    { bg: '#fffbeb', border: '#fde68a', text: '#92400e', value: '#92400e' });
  drawKpiBox(doc, margin + (kpiW + 4) * 2, kpiY, kpiW, kpiH, 'Perdu', fmt(kpis.totalPerdu), `${kpis.counts['Perdu'] || 0} perdu${(kpis.counts['Perdu'] || 0) > 1 ? 's' : ''}`,
    { bg: '#fef2f2', border: '#fecaca', text: '#991b1b', value: '#991b1b' });
  drawKpiBox(doc, margin + (kpiW + 4) * 3, kpiY, kpiW, kpiH, 'En cours', fmt(kpis.encours), `${kpis.counts['En cours'] || 0} en cours`,
    { bg: '#eff6ff', border: '#bfdbfe', text: '#1e40af', value: '#1e40af' });
  doc.y = kpiY + kpiH + 16;
  doc.x = margin;

  // Pie chart - répartition en valeur
  drawSectionTitle(doc, 'Repartition par statut (en valeur €)');
  const pieData = [
    { label: 'Gagne', value: kpis.totalGagne },
    { label: 'Partiel (gagne)', value: kpis.partielGagne },
    { label: 'Perdu', value: kpis.totalPerdu },
    { label: 'En cours', value: kpis.encours },
  ].filter(d => d.value > 0);

  if (pieData.length > 0) {
    const pieBuf = await renderPie(pieData.map(d => d.label), pieData.map(d => d.value), null);
    doc.image(pieBuf, doc.x, doc.y, { width: 400 });
    doc.y += 220;
  } else {
    doc.fillColor(COLORS.muted).text('Aucune donnee a representer.');
  }

  // ============ PAGE 2 - CLIENTS ============
  doc.addPage();
  drawHeader(doc, 'Analyse par client', describeFilters(filters));

  if (byClient.length > 0) {
    drawSectionTitle(doc, 'Top clients par CA gagne');
    const top = byClient.slice(0, 8).filter(c => c.gagne > 0);
    if (top.length > 0) {
      const barBuf = await renderHorizontalBar(top.map(c => c.client), top.map(c => c.gagne), null, COLORS.green);
      doc.image(barBuf, doc.x, doc.y, { width: 500 });
      doc.y += 270;
    }

    drawSectionTitle(doc, 'Detail par client');
    drawTable(doc, [
      { key: 'client',    label: 'Client',         w: 140, align: 'left' },
      { key: 'count',     label: 'Nb offres',      w: 55,  align: 'right' },
      { key: 'gagne',     label: 'Gagne',          w: 85,  align: 'right' },
      { key: 'perdu',     label: 'Perdu',          w: 85,  align: 'right' },
      { key: 'encours',   label: 'En cours',       w: 85,  align: 'right' },
      { key: 'transform', label: 'Taux transfo',   w: 65,  align: 'right' },
    ], byClient.map(c => ({
      client: c.client,
      count: fmtInt(c.count),
      gagne: fmt(c.gagne),
      perdu: fmt(c.perdu),
      encours: fmt(c.encours),
      transform: c.transform.toFixed(1) + ' %',
    })));
  } else {
    doc.fillColor(COLORS.muted).text('Aucune donnee client.');
  }

  // ============ PAGE 3 - ARTICLES ============
  doc.addPage();
  drawHeader(doc, 'Pieces vendues', describeFilters(filters));
  doc.fillColor(COLORS.muted).fontSize(9).text(
    'Inclut les lignes des offres "Gagne" et les lignes effectivement acceptees des "Partiel". Hors remises.'
  );
  doc.moveDown(0.5);

  if (byArticle.length === 0) {
    doc.fillColor(COLORS.muted).fontSize(10).text('Aucune piece vendue sur cette periode.');
  } else {
    // Top 8 par CA - chart
    const topCa = [...byArticle].sort((a, b) => b.ca - a.ca).slice(0, 8);
    drawSectionTitle(doc, 'Top 8 pieces par CA');
    const labels = topCa.map(a => (a.desc || a.ref || '').substring(0, 35));
    const caBuf = await renderHorizontalBar(labels, topCa.map(a => a.ca), null, COLORS.blue);
    doc.image(caBuf, doc.x, doc.y, { width: 500 });
    doc.y += 270;

    // Top 15 par quantité - new page if needed
    if (doc.y > doc.page.height - 250) doc.addPage();
    drawSectionTitle(doc, 'Top 15 pieces par quantite');
    const topQty15 = [...byArticle].sort((a, b) => b.qty - a.qty).slice(0, 15);
    drawTable(doc, [
      { key: 'ref',  label: 'Reference',   w: 85,  align: 'left' },
      { key: 'desc', label: 'Designation', w: 280, align: 'left' },
      { key: 'qty',  label: 'Qte',         w: 60,  align: 'right' },
      { key: 'ca',   label: 'CA',          w: 90,  align: 'right' },
    ], topQty15.map(a => ({
      ref: a.ref,
      desc: a.desc,
      qty: fmtInt(a.qty),
      ca: fmt(a.ca),
    })));
  }

  // ============ PAGE OPTIONNELLE - EVOLUTION MENSUELLE ============
  if (byMonth.length > 1) {
    doc.addPage();
    drawHeader(doc, 'Evolution mensuelle', describeFilters(filters));
    drawSectionTitle(doc, 'Repartition par mois (gagne / perdu / en cours)');
    const labels = byMonth.map(m => m.month);
    const stackedBuf = await renderStackedBar(labels, [
      { label: 'Gagne',   data: byMonth.map(m => m.gagne),   backgroundColor: COLORS.green },
      { label: 'Perdu',   data: byMonth.map(m => m.perdu),   backgroundColor: COLORS.red },
      { label: 'En cours', data: byMonth.map(m => m.encours), backgroundColor: COLORS.blue },
    ], null);
    doc.image(stackedBuf, doc.x, doc.y, { width: 500 });
    doc.y += 280;
  }

  // Footer on each page - capture range BEFORE the loop to avoid switchToPage triggering new pages
  const range = doc.bufferedPageRange();
  const totalPages = range.count;
  for (let i = 0; i < totalPages; i++) {
    doc.switchToPage(range.start + i);
    // Reset the page bottom margin temporarily so writing at the bottom doesn't create a new page
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fontSize(8).fillColor(COLORS.muted).font('Helvetica');
    doc.text(
      `Page ${i + 1} / ${totalPages}`,
      doc.page.margins.left,
      doc.page.height - 22,
      {
        width: doc.page.width - doc.page.margins.left - doc.page.margins.right,
        align: 'right',
        lineBreak: false,
      }
    );
    doc.page.margins.bottom = oldBottom;
  }

  doc.end();
  return finished;
}
