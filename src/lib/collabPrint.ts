// Materiale stampabile per i locali Collab: QR del link con il codice del locale.
// - Locandina A4 (vetrina, bancone)
// - Cartoncini da tavolo: 4 per foglio A4, da ritagliare
// - QR singolo in PNG ad alta risoluzione (per la grafica del locale)
import QRCode from 'qrcode';
import { collabLink } from '@/lib/collab';

type P = { name: string; code: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** QR in SVG: correzione d'errore alta, così resta leggibile anche se stampato piccolo o rovinato. */
export const collabQrSvg = (code: string) =>
  QRCode.toString(collabLink(code), { type: 'svg', errorCorrectionLevel: 'H', margin: 2, color: { dark: '#2B1611', light: '#FFFFFF' } });

function card(p: P, qr: string, logo: string, big: boolean) {
  return `<div class="card ${big ? 'big' : 'small'}">
    <img class="logo" src="${logo}" alt="Cor Duls">
    <div class="title">Ordina i dolci<br>di Cor Duls</div>
    <div class="sub">Inquadra il QR e ordina dal telefono</div>
    <div class="qr">${qr}</div>
    <div class="code">Codice <b>${esc(p.code)}</b></div>
    <div class="partner">in collaborazione con <b>${esc(p.name)}</b></div>
    <div class="url">corduls.it</div>
  </div>`;
}

// logo incorporato nella pagina: si stampa sempre, anche se la nuova finestra non lo scarica in tempo
async function logoDataUrl() {
  const url = `${window.location.origin}/icons/icon-512.png`;
  try {
    const blob = await (await fetch(url)).blob();
    return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob); });
  } catch {
    return url;
  }
}

export async function openCollabPrint(p: P, layout: 'poster' | 'tables') {
  // la finestra va aperta subito (nel gesto dell'utente) o il browser la blocca
  const w = window.open('', '_blank');
  if (!w) throw new Error('Il browser ha bloccato la nuova finestra: consenti i popup per corduls.it e riprova.');
  const qr = await collabQrSvg(p.code);
  const logo = await logoDataUrl();
  const body = layout === 'poster'
    ? card(p, qr, logo, true)
    : `<div class="grid">${[0, 1, 2, 3].map(() => card(p, qr, logo, false)).join('')}</div>`;
  w.document.write(`<!doctype html><html lang="it"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>QR Collab ${esc(p.name)} – ${layout === 'poster' ? 'locandina A4' : 'cartoncini da tavolo'}</title>
<style>
  @page { size: A4 portrait; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; background: #eee; font-family: Helvetica, Arial, sans-serif; color: #2B1611; }
  .bar { position: sticky; top: 0; background: #A9458F; color: #fff; padding: 12px 16px; display: flex; gap: 12px; align-items: center; justify-content: space-between; font-size: 14px; }
  .bar button { background: #fff; color: #A9458F; border: 0; border-radius: 999px; padding: 10px 20px; font-weight: bold; font-size: 15px; cursor: pointer; }
  .sheet { width: 210mm; height: 297mm; margin: 16px auto; background: #FBF8F2; overflow: hidden; }
  .card { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; background: #FBF8F2; }
  .card .qr svg { display: block; width: 100%; height: 100%; }
  .card .qr { background: #fff; border-radius: 6mm; border: 0.6mm solid #A9458F; }
  .card .title { font-weight: 900; color: #A9458F; line-height: 1.05; }
  .card .sub, .card .partner, .card .url { color: #76605A; }
  .card .code b { letter-spacing: 0.15em; color: #2B1611; }
  .big { height: 297mm; padding: 18mm; }
  .big .logo { width: 55mm; height: 55mm; }
  .big .title { font-size: 46pt; margin: 6mm 0 3mm; }
  .big .sub { font-size: 17pt; margin-bottom: 9mm; }
  .big .qr { width: 110mm; height: 110mm; padding: 4mm; }
  .big .code { font-size: 20pt; margin-top: 8mm; }
  .big .partner { font-size: 14pt; margin-top: 3mm; }
  .big .url { font-size: 13pt; margin-top: 6mm; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: 1fr 1fr; height: 297mm; }
  .small { padding: 7mm; border: 0.2mm dashed #c9b8ae; }
  .small .logo { width: 22mm; height: 22mm; }
  .small .title { font-size: 19pt; margin: 2mm 0 1mm; }
  .small .sub { font-size: 8.5pt; margin-bottom: 3mm; }
  .small .qr { width: 58mm; height: 58mm; padding: 2mm; border-radius: 4mm; }
  .small .code { font-size: 11pt; margin-top: 3mm; }
  .small .partner { font-size: 8pt; margin-top: 1mm; }
  .small .url { font-size: 8pt; margin-top: 2mm; }
  @media print { html, body { background: #FBF8F2; } .bar { display: none; } .sheet { margin: 0; } }
</style></head><body>
<div class="bar"><span>${layout === 'poster' ? 'Locandina A4' : 'Cartoncini da tavolo: 4 per foglio A4, da ritagliare lungo il tratteggio'}. Stampa su A4, scala 100%.</span><button onclick="window.print()">Stampa / Salva PDF</button></div>
<div class="sheet">${body}</div>
<script>
  // stampa quando il logo è caricato
  var imgs = Array.prototype.slice.call(document.images), left = imgs.length;
  function done() { if (--left <= 0) setTimeout(function () { window.print(); }, 300); }
  if (!left) done(); imgs.forEach(function (i) { if (i.complete) done(); else { i.onload = done; i.onerror = done; } });
</script>
</body></html>`);
  w.document.close();
}

/** Scarica il solo QR in PNG 1600×1600 (per inserirlo in menu o grafiche del locale). */
export async function downloadCollabQrPng(p: P) {
  const url = await QRCode.toDataURL(collabLink(p.code), {
    errorCorrectionLevel: 'H', margin: 2, width: 1600, color: { dark: '#2B1611', light: '#FFFFFF' },
  });
  const a = document.createElement('a');
  a.href = url;
  a.download = `QR-Collab-${p.code}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
