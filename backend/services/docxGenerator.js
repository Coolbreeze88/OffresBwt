import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import JSZip from 'jszip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const templatesDir = path.join(__dirname, '..', 'data', 'templates');

const TEXTS = {
  fr: {
    dateLine: (date) => `Bruxelles, le ${fmtDate(date)}`,
    greeting: (title, name) => name ? `${title} ${name},` : `${title},`,
    bodyDefault: "Nous vous remercions de votre consultation et vous prions de trouver ci-apr\u00e8s notre offre de prix conform\u00e9ment \u00e0 votre demande report\u00e9e page suivante.",
    closing: (title) => `Souhaitant avoir r\u00e9pondu \u00e0 vos attentes, nous vous prions d\u2019agr\u00e9er, ${title}, nos sinc\u00e8res salutations.`,
  },
  nl: {
    dateLine: (date) => `Brussel, op ${fmtDate(date)}`,
    greeting: (title, name) => name ? `Beste ${name},` : `${title},`,
    bodyDefault: "Wij danken u voor uw aanvraag en bieden u hierbij onze prijsofferte aan in overeenstemming met uw verzoek op de volgende pagina.",
    closing: () => "In de hoop dat wij aan uw verwachtingen hebben voldaan, tekenen wij,\nMet vriendelijke groeten,",
  }
};

function fmtDate(dateStr) {
  const d = new Date(dateStr);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${d.getFullYear()}`;
}

function fmtPrice(num) {
  if (!num && num !== 0) return '0.00';
  const parts = Number(num).toFixed(2).split('.');
  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return parts.join('.');
}

// Escape XML special characters
function escXml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x2019;');
}

export async function generateOfferDocx(offer, client, lines) {
  const lang = client.language || 'fr';
  const t = TEXTS[lang];
  const fullNumber = `${offer.offer_number}-${offer.revision}`;

  // Load the appropriate template
  const templatePath = path.join(templatesDir, `template_${lang}.docx`);
  if (!fs.existsSync(templatePath)) {
    throw new Error(`Template not found: ${templatePath}`);
  }

  const templateData = fs.readFileSync(templatePath);
  const zip = await JSZip.loadAsync(templateData);

  // Read document.xml
  let docXml = await zip.file('word/document.xml').async('string');

  // ====== Replace simple placeholders ======
  const replacements = {
    '{{CLIENT_NAME}}': escXml(client.name),
    '{{CLIENT_ADDRESS}}': escXml(client.address || ''),
    '{{CLIENT_POSTAL_CITY}}': escXml(`${client.postal_code || ''} ${client.city || ''}`.trim()),
    '{{CLIENT_COUNTRY}}': escXml(client.country || 'BELGIQUE'),
    '{{DATE_LINE}}': escXml(t.dateLine(offer.date)),
    '{{CLIENT_REFERENCE}}': escXml(offer.client_reference || ''),
    '{{OFFER_FULL_NUMBER}}': escXml(fullNumber),
    '{{GREETING}}': escXml(t.greeting(client.contact_title || 'Monsieur', client.contact_name)),
    '{{BODY_TEXT}}': escXml(offer.custom_body || t.bodyDefault),
    '{{CLOSING}}': escXml(t.closing(client.contact_title || 'Monsieur')),
    '{{VALIDITY}}': escXml(offer.validity || '1 mois'),
    '{{DELIVERY_TIME}}': escXml(offer.delivery_time || '2-4 semaines'),
    '{{REMARKS}}': escXml(offer.remarks || 'NA'),
    '{{DELIVERY_LINE1}}': escXml(getAddrLine(client.delivery_address, 0) || client.name),
    '{{DELIVERY_LINE2}}': escXml(getAddrLine(client.delivery_address, 1) || client.address || ''),
    '{{DELIVERY_LINE3}}': escXml(getAddrLine(client.delivery_address, 2) || `${client.postal_code || ''} ${client.city || ''}`.trim()),
    '{{DELIVERY_LINE4}}': escXml(getAddrLine(client.delivery_address, 3) || client.country || 'BELGIQUE'),
  };

  for (const [placeholder, value] of Object.entries(replacements)) {
    docXml = docXml.replaceAll(placeholder, value);
  }

  // ====== Handle table rows ======
  // Extract the template row between markers
  const rowsStartMarker = '<!--ROWS_START-->';
  const rowsEndMarker = '<!--ROWS_END-->';
  const startIdx = docXml.indexOf(rowsStartMarker);
  const endIdx = docXml.indexOf(rowsEndMarker);

  if (startIdx !== -1 && endIdx !== -1) {
    const templateRow = docXml.substring(startIdx + rowsStartMarker.length, endIdx);

    // Generate rows for each line item (including discounts)
    let runningTotal = 0;
    const dataRows = lines.map(line => {
      let row = templateRow;
      if (line.is_discount) {
        let discountAmt;
        if (line.discount_type === 'percent') {
          discountAmt = runningTotal * (line.unit_price / 100);
        } else {
          discountAmt = line.unit_price || 0;
        }
        runningTotal -= discountAmt;
        const discountLabel = line.discount_type === 'percent' ? `${line.unit_price}%` : fmtPrice(line.unit_price);
        row = row.replaceAll('{{ROW_REF}}', '');
        row = row.replaceAll('{{ROW_DESC}}', escXml(line.description || 'Remise'));
        row = row.replaceAll('{{ROW_QTY}}', '');
        row = row.replaceAll('{{ROW_UNIT}}', escXml(discountLabel));
        row = row.replaceAll('{{ROW_TOTAL}}', escXml('-' + fmtPrice(discountAmt)));
      } else {
        const lineTotal = (line.quantity || 0) * (line.unit_price || 0);
        runningTotal += lineTotal;
        row = row.replaceAll('{{ROW_REF}}', escXml(line.article_ref || ''));
        row = row.replaceAll('{{ROW_DESC}}', escXml(line.description || ''));
        row = row.replaceAll('{{ROW_QTY}}', escXml(String(line.quantity || 0)));
        row = row.replaceAll('{{ROW_UNIT}}', escXml(fmtPrice(line.unit_price)));
        row = row.replaceAll('{{ROW_TOTAL}}', escXml(fmtPrice(lineTotal)));
      }
      return row;
    }).join('\n');

    // Replace template row with actual data rows
    docXml = docXml.substring(0, startIdx) + dataRows + docXml.substring(endIdx + rowsEndMarker.length);

    // Use the running total (which includes discounts)
    docXml = docXml.replaceAll('{{SUBTOTAL}}', escXml(fmtPrice(runningTotal)));
    docXml = docXml.replaceAll('{{TOTAL_HT}}', escXml(fmtPrice(runningTotal)));
  }

  // Write back to ZIP
  zip.file('word/document.xml', docXml);

  // Generate the final .docx buffer
  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  return buffer;
}

function getAddrLine(address, lineIndex) {
  if (!address) return '';
  const lines = address.split('\n');
  return lines[lineIndex] || '';
}
