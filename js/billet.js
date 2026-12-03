// Step 4/4 — the ticket with the personal QR code
import * as QRModule from 'https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm';
import { supabase, sectionById, el, formatDate, formatTime, ticketNumber, errorText } from './common.js';

const QRCode = QRModule.default || QRModule;
const token = location.hash.slice(1);
const errorBox = document.getElementById('error');
const showError = (text) => { errorBox.textContent = text; errorBox.classList.remove('hidden'); };

let ticket = null;

async function load() {
  if (!/^[0-9a-f]{32}$/.test(token)) return showError('Billet introuvable. Vérifie le lien.');

  const { data, error } = await supabase.rpc('get_ticket', { p_token: token });
  if (error) return showError(errorText(error));
  if (!data) return showError('Billet introuvable. Vérifie le lien.');
  ticket = data;

  const section = sectionById(data.section);
  document.getElementById('t-section').textContent = 'Bac ' + (section ? section.label : '');
  document.getElementById('t-name').textContent = `${data.prenom} ${data.nom}`;
  document.getElementById('t-no').textContent = 'N° ' + ticketNumber(data.ticket_no, data.section);
  document.getElementById('t-list').replaceChildren(...data.conferences.map((c) =>
    el('div', { class: 'ticket-line' },
      el('span', {}, c.title),
      el('span', {}, `${formatDate(c.conf_date)} · ${formatTime(c.conf_time)}`))));

  await QRCode.toCanvas(document.getElementById('qr'), token, {
    width: 376, margin: 1, color: { dark: '#1B2738', light: '#FFFFFF' }, errorCorrectionLevel: 'M',
  });
  document.getElementById('ticket').classList.remove('hidden');
  document.getElementById('download').disabled = false;
}

// Draws the ticket as an image and downloads it
async function download() {
  await document.fonts.ready;
  const W = 720, pad = 48;
  const lines = ticket.conferences;
  const H = 1040 + lines.length * 56;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const section = sectionById(ticket.section);

  g.fillStyle = '#1B2738'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#FFFFFF'; roundRect(g, pad, pad, W - pad * 2, H - pad * 2, 36); g.fill();
  g.save(); roundRect(g, pad, pad, W - pad * 2, H - pad * 2, 36); g.clip();
  g.fillStyle = '#1079BD'; g.fillRect(pad, pad, W - pad * 2, 96);
  g.restore();

  g.fillStyle = '#FFFFFF'; g.font = '700 34px "Barlow Condensed", sans-serif';
  g.textBaseline = 'middle'; g.fillText('FORUM BAC DJERBA', pad + 32, pad + 48);
  g.fillStyle = '#FCE909'; g.font = '700 20px Inter, sans-serif'; g.textAlign = 'right';
  g.fillText('Bac ' + (section ? section.label : ''), W - pad - 32, pad + 48);

  const qr = document.getElementById('qr');
  const size = 420;
  g.drawImage(qr, (W - size) / 2, pad + 140, size, size);

  g.textAlign = 'center'; g.fillStyle = '#1B2738';
  g.font = '700 34px Inter, sans-serif';
  g.fillText(`${ticket.prenom} ${ticket.nom}`, W / 2, pad + 620);
  g.fillStyle = '#4D5B6E'; g.font = '500 22px Inter, sans-serif';
  g.fillText('N° ' + ticketNumber(ticket.ticket_no, ticket.section), W / 2, pad + 664);

  g.strokeStyle = '#E1E6EE'; g.setLineDash([10, 8]); g.lineWidth = 3;
  g.beginPath(); g.moveTo(pad + 32, pad + 710); g.lineTo(W - pad - 32, pad + 710); g.stroke();

  let y = pad + 762;
  for (const c of lines) {
    g.textAlign = 'left'; g.fillStyle = '#1B2738'; g.font = '600 22px Inter, sans-serif';
    g.fillText(fit(g, c.title, 380), pad + 32, y);
    g.textAlign = 'right'; g.fillStyle = '#0B5E95';
    g.fillText(`${formatDate(c.conf_date)} · ${formatTime(c.conf_time)}`, W - pad - 32, y);
    y += 56;
  }
  g.textAlign = 'center'; g.fillStyle = '#4D5B6E'; g.font = '500 19px Inter, sans-serif';
  g.fillText('Valable une seule fois par conférence · à présenter avec ta CIN', W / 2, H - pad - 40);

  const a = document.createElement('a');
  a.download = `billet-forum-bac-${ticket.prenom}-${ticket.nom}.png`.replace(/\s+/g, '-');
  a.href = cv.toDataURL('image/png');
  a.click();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function fit(g, text, max) {
  if (g.measureText(text).width <= max) return text;
  while (text.length > 1 && g.measureText(text + '…').width > max) text = text.slice(0, -1);
  return text + '…';
}

document.getElementById('download').addEventListener('click', download);
load();
