// Campagna email (DEM) a chi ha dato il consenso alle offerte.
// Lanciata dal database all'orario programmato (pg_cron) con l'header x-cron-secret.
// { campaign, test_to? }: con test_to manda solo un'anteprima a quell'indirizzo.
// Ogni destinatario la riceve una sola volta (tabella campaign_sends).
import { admin } from '../_shared/clients.ts';
import { handler, HttpError, json } from '../_shared/http.ts';
import { normEmail, unsubscribeLink, validEmail } from '../_shared/marketing.ts';
import { esc, eur, FROM, SITE } from '../_shared/orderEmail.ts';

type Cfg = { code: string; percent: number; kind?: 'sconto' | 'panettoncini' | 'apertura' | 'grazie' | 'novita' | 'regalo' | 'stasera' | 'ultima' | 'buonanno' };
const CAMPAIGNS: Record<string, Cfg> = {
  'riapertura-21-12': { code: 'VOGLIADIDOLCE10', percent: 10 },
  'panettoncini-22-12': { code: '', percent: 0, kind: 'panettoncini' },
  'apertura-26-12': { code: '', percent: 0, kind: 'apertura' },
  'grazie-26-12': { code: '', percent: 0, kind: 'grazie' },
  'cornetti-novita-27-12': { code: '', percent: 0, kind: 'novita' },
  'consegna-gratis-29-12': { code: '', percent: 0, kind: 'stasera' },
  'ultima-sera-30-12': { code: '', percent: 0, kind: 'ultima' },
  'buon-anno-2027': { code: '', percent: 0, kind: 'buonanno' },
  // email personale (solo con user_id): consegna gratis a chi ha lasciato i cornetti nel carrello
  'regalo-consegna-28-12': { code: '', percent: 0, kind: 'regalo' },
};
const PANETTONCINO = 'a1dd9786-0ca8-4956-9ca6-8cef25c3b588';

// ---- DEM panettoncini: limited edition, 1 in omaggio ogni 5, consegne fino al 24 alle 20:00 ----
async function renderPanettoncini(campaign: string, first: string, email: string, p: { stock: number | null; image_url: string | null; gallery: { url: string; caption?: string; option_id?: string }[] | null }) {
  const page = `${SITE}/product/${PANETTONCINO}?${utm(campaign, 'bottone')}`;
  const unsub = await unsubscribeLink(email);
  const gal = (p.gallery ?? []).slice(0, 6);
  const cell = (g: { url: string; caption?: string }) => `<td class="col" width="33%" valign="top" style="padding:5px">
    <a href="${esc(`${SITE}/product/${PANETTONCINO}?${utm(campaign, 'gusto')}`)}" style="text-decoration:none;color:#2B1611;display:block;background:#fff;border:1px solid #EADFD6;border-radius:14px;overflow:hidden">
      <img src="${esc(g.url)}" width="170" alt="${esc(g.caption ?? '')}" class="gimg" style="display:block;width:100%;height:150px;object-fit:cover;border:0">
      <div style="padding:7px 6px;font-size:13px;font-weight:bold;text-align:center;line-height:1.2">${esc(g.caption ?? '')}</div>
    </a></td>`;
  const rows: string[] = [];
  for (let i = 0; i < gal.length; i += 3) rows.push(`<tr>${gal.slice(i, i + 3).map(cell).join('')}</tr>`);
  const hello = first ? `Ciao ${esc(first)},` : 'Ciao,';
  const left = p.stock != null && p.stock > 0 && p.stock <= 40 ? `Ne abbiamo solo <b>${p.stock}</b>: quando finiscono, finiscono.` : 'Pochi pezzi: quando finiscono, finiscono.';
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>Panettoncini limited edition</title>
<style>@media (max-width:520px){ .col{padding:3px!important} .hero h1{font-size:28px!important} .gimg{height:105px!important} }</style></head>
<body style="margin:0;padding:0;background:#FBF8F2">
<div style="display:none;max-height:0;overflow:hidden;color:#FBF8F2">Panettoncini artigianali in 9 gusti: ogni 5, uno te lo regaliamo noi. Consegne fino al 24 dicembre alle 20:00.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F2"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <tr><td align="center" style="padding:4px 0 14px">
    <img src="${SITE}/icons/icon-192.png" width="64" height="64" alt="Cor Duls" style="display:block;border-radius:16px;border:0">
    <div style="font-size:12px;letter-spacing:2px;color:#A9458F;font-weight:bold;margin-top:8px">COR DULS · LODI</div>
  </td></tr>
  <tr><td style="background:#2B1611;border-radius:22px;overflow:hidden;padding:0">
    ${p.image_url ? `<a href="${esc(page)}"><img src="${esc(p.image_url)}" width="560" alt="Panettoncino" style="display:block;width:100%;height:auto;border:0;border-radius:22px 22px 0 0"></a>` : ''}
    <div class="hero" style="padding:22px 24px 26px;text-align:center;color:#fff">
      <div style="display:inline-block;background:#F5D27A;color:#2B1611;font-weight:900;font-size:12px;letter-spacing:2px;padding:6px 14px;border-radius:999px">✨ LIMITED EDITION</div>
      <div style="font-size:14px;margin-top:14px;opacity:.85">${hello}</div>
      <h1 style="margin:6px 0 10px;font-size:32px;line-height:1.15;color:#fff">Sono arrivati<br>i Panettoncini 🎄</h1>
      <p style="margin:0;font-size:16px;line-height:1.45;color:#F3E6DE">Artigianali, glassati e decorati a mano in 9 gusti.<br>Mixali come vuoi: <b style="color:#F5D27A">10 € l'uno</b>.</p>
    </div>
  </td></tr>
  <tr><td style="padding:16px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:2px dashed #A9458F;border-radius:18px"><tr><td align="center" style="padding:18px 16px">
      <div style="font-size:12px;letter-spacing:2px;color:#76605A;font-weight:bold">IL NOSTRO REGALO</div>
      <div style="font-size:30px;font-weight:900;color:#A9458F;line-height:1.15;margin:6px 0">Ogni 5, 1 è in omaggio 🎁</div>
      <div style="font-size:14px;color:#76605A;line-height:1.45">Ne prendi 5, te ne portiamo 6. Ne prendi 10, te ne portiamo 12.<br>Lo aggiungiamo noi in automatico.</div>
    </td></tr></table>
  </td></tr>
  <tr><td style="padding:14px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#A9458F;border-radius:18px"><tr><td align="center" style="padding:16px;color:#fff">
      <div style="font-size:20px;font-weight:900">🛵 Consegniamo fino al 24 dicembre alle 20:00</div>
      <div style="font-size:14px;margin-top:4px;opacity:.95">Il regalo perfetto per la Vigilia, direttamente a casa tua. ${left}</div>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:22px 0 6px">
    <a href="${esc(page)}" style="background:#A9458F;color:#fff;text-decoration:none;font-weight:bold;font-size:18px;padding:16px 40px;border-radius:999px;display:inline-block">Scegli i tuoi gusti</a>
  </td></tr>
  <tr><td style="padding:20px 0 6px"><div style="font-size:20px;font-weight:bold">I gusti</div>
    <div style="font-size:14px;color:#76605A;margin-top:2px">Happy Hippo · Kinder Bueno White · Kinder Bueno Classico · Nutella Cookies · Oreo · Tortionata Lodigiana · Raffaello · Pistacchio · Lotus</div></td></tr>
  <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table></td></tr>
  <tr><td style="padding:16px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #EADFD6;border-radius:16px"><tr><td style="padding:14px 16px;font-size:14px;line-height:1.6">
      🛵 Consegna a Lodi e dintorni: <b>1 €</b>, <b>gratis sopra 30 €</b><br>
      💳 Paghi con carta, Apple Pay o Google Pay<br>
      🎄 Ultime consegne: <b>giovedì 24 dicembre entro le 20:00</b>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:20px 10px 6px;font-size:12px;color:#76605A;line-height:1.5">
    Cor Duls di Vitale Raffelina e C. S.n.c. · Via Volturno 31, 26900 Lodi · P.IVA 14985920967<br>
    Ricevi questa email perché hai acconsentito a ricevere offerte da Cor Duls.<br>
    <a href="${esc(unsub)}" style="color:#76605A">Non voglio più ricevere queste email</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

interface Best { product_id: string; product_name: string; option_id: string | null; option_name: string | null; image_url: string | null; price_cents: number; sold: number }

const utm = (campaign: string, content: string) => `utm_source=email&utm_medium=dem&utm_campaign=${campaign}&utm_content=${content}`;

function pickBest(list: Best[], n = 4) {
  // al massimo 2 gusti dello stesso prodotto, così si vedono sia bubble waffle sia cornetti
  const out: Best[] = []; const per = new Map<string, number>();
  for (const b of list) {
    if ((per.get(b.product_id) ?? 0) >= 2) continue;
    per.set(b.product_id, (per.get(b.product_id) ?? 0) + 1); out.push(b);
    if (out.length === n) break;
  }
  return out;
}

function card(b: Best, campaign: string, code: string, percent: number) {
  const href = `${SITE}/ordina?p=${b.product_id}${b.option_id ? `&o=${b.option_id}` : ''}${code ? `&code=${code}` : ''}&${utm(campaign, 'prodotto')}`;
  const discounted = Math.round(b.price_cents * (100 - percent) / 100);
  const price = percent > 0
    ? `<span style="text-decoration:line-through;color:#A08F89">${eur(b.price_cents)}</span>
          <b style="color:#A9458F;font-size:17px;margin-left:4px">${eur(discounted)}</b>`
    : `<b style="color:#A9458F;font-size:17px">${eur(b.price_cents)}</b>`;
  return `<td class="col" width="50%" valign="top" style="padding:6px">
    <a href="${esc(href)}" style="text-decoration:none;color:#2B1611;display:block;background:#fff;border:1px solid #EADFD6;border-radius:16px;overflow:hidden">
      ${b.image_url ? `<img src="${esc(b.image_url)}" width="260" alt="${esc(b.product_name)}" class="pimg" style="display:block;width:100%;height:150px;object-fit:cover;border:0">` : ''}
      <div style="padding:10px 12px 12px">
        <div style="font-size:17px;font-weight:bold;line-height:1.2">${esc(b.option_name ?? b.product_name)}</div>
        ${b.option_name ? `<div style="font-size:13px;color:#76605A;margin-top:2px">${esc(b.product_name)}</div>` : ''}
        <div style="margin-top:8px;font-size:14px">${price}</div>
        <div style="margin-top:10px;background:#A9458F;color:#fff;font-weight:bold;font-size:14px;text-align:center;padding:9px 0;border-radius:999px">Ordina questo →</div>
      </div>
    </a>
  </td>`;
}

// ---- DEM apertura speciale di oggi 26 dicembre, 15:00–23:00 ----
async function renderApertura(campaign: string, best: Best[], first: string, email: string, pan: { stock: number | null; image_url: string | null } | null) {
  const main = `${SITE}/?${utm(campaign, 'bottone')}`;
  const unsub = await unsubscribeLink(email);
  const rows: string[] = [];
  for (let i = 0; i < best.length; i += 2) rows.push(`<tr>${best.slice(i, i + 2).map((b) => card(b, campaign, '', 0)).join('')}</tr>`);
  const hello = first ? `Ciao ${esc(first)},` : 'Ciao,';
  const panLink = `${SITE}/product/${PANETTONCINO}?${utm(campaign, 'panettoncini')}`;
  const panBox = pan && pan.stock !== 0 ? `
  <tr><td style="padding:18px 0 0">
    <a href="${esc(panLink)}" style="text-decoration:none;color:#fff;display:block;background:#2B1611;border-radius:18px;overflow:hidden">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        ${pan.image_url ? `<td width="38%" valign="middle" style="padding:0"><img src="${esc(pan.image_url)}" width="200" alt="Panettoncino" style="display:block;width:100%;height:150px;object-fit:cover;border:0"></td>` : ''}
        <td valign="middle" style="padding:14px 16px">
          <div style="display:inline-block;background:#F5D27A;color:#2B1611;font-weight:900;font-size:11px;letter-spacing:2px;padding:4px 10px;border-radius:999px">✨ LIMITED EDITION</div>
          <div style="font-size:19px;font-weight:bold;margin-top:8px">Panettoncini artigianali</div>
          <div style="font-size:14px;color:#F3E6DE;margin-top:2px">9 gusti, 10 € l'uno.${pan.stock != null && pan.stock <= 40 ? ` Ne restano solo <b style="color:#F5D27A">${pan.stock}</b>.` : ''}</div>
          <div style="font-size:14px;color:#F5D27A;font-weight:bold;margin-top:8px">Scegli i gusti →</div>
        </td>
      </tr></table>
    </a>
  </td></tr>` : '';
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>Oggi aperti fino alle 23:00</title>
<style>@media (max-width:520px){ .col{padding:4px!important} .hero h1{font-size:28px!important} .pimg{height:120px!important} }</style></head>
<body style="margin:0;padding:0;background:#FBF8F2">
<div style="display:none;max-height:0;overflow:hidden;color:#FBF8F2">Oggi, sabato 26 dicembre, siamo aperti fino alle 23:00: ordina e te lo portiamo caldo a casa.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F2"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <tr><td align="center" style="padding:4px 0 14px">
    <img src="${SITE}/icons/icon-192.png" width="64" height="64" alt="Cor Duls" style="display:block;border-radius:16px;border:0">
    <div style="font-size:12px;letter-spacing:2px;color:#A9458F;font-weight:bold;margin-top:8px">COR DULS · LODI</div>
  </td></tr>
  <tr><td class="hero" style="background:#A9458F;border-radius:22px;padding:30px 24px;text-align:center;color:#fff">
    <div style="display:inline-block;background:#fff;color:#A9458F;font-weight:900;font-size:12px;letter-spacing:2px;padding:6px 14px;border-radius:999px">🎄 APERTURA SPECIALE</div>
    <div style="font-size:14px;letter-spacing:1px;opacity:.9;margin-top:14px">${hello}</div>
    <h1 style="margin:8px 0 10px;font-size:32px;line-height:1.15;color:#fff">Oggi siamo aperti<br>fino alle 23:00 🧇</h1>
    <p style="margin:0;font-size:16px;line-height:1.45;opacity:.95">Santo Stefano è più dolce: bubble waffle e cornetti ischitani preparati al momento, consegnati caldi a casa tua.</p>
  </td></tr>
  <tr><td style="padding:16px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:2px dashed #A9458F;border-radius:18px"><tr><td align="center" style="padding:18px 16px">
      <div style="font-size:12px;letter-spacing:2px;color:#76605A;font-weight:bold">SOLO OGGI · SABATO 26 DICEMBRE</div>
      <div style="font-size:40px;font-weight:900;color:#A9458F;line-height:1.1;margin:6px 0">fino alle 23:00</div>
      <div style="font-size:14px;color:#76605A;line-height:1.45">Merenda, dopocena o voglia improvvisa: ordina quando vuoi.<br>Puoi anche scegliere tu l'orario di consegna.</div>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:22px 0 6px">
    <a href="${esc(main)}" style="background:#A9458F;color:#fff;text-decoration:none;font-weight:bold;font-size:18px;padding:16px 40px;border-radius:999px;display:inline-block">Ordina ora</a>
  </td></tr>
  ${panBox}
  <tr><td style="padding:22px 0 6px"><div style="font-size:20px;font-weight:bold">🔥 I più ordinati</div>
    <div style="font-size:14px;color:#76605A;margin-top:2px">Tocca un dolce: lo mettiamo nel carrello e vai dritto alla cassa.</div></td></tr>
  <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table></td></tr>
  <tr><td style="padding:16px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #EADFD6;border-radius:16px"><tr><td style="padding:14px 16px;font-size:14px;line-height:1.6">
      🛵 Consegna a Lodi e dintorni: <b>1 €</b>, <b>gratis sopra 30 €</b><br>
      💳 Paghi con carta, Apple Pay o Google Pay<br>
      🕒 Oggi ordini aperti <b>fino alle 23:00</b>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:20px 10px 6px;font-size:12px;color:#76605A;line-height:1.5">
    Cor Duls di Vitale Raffelina e C. S.n.c. · Via Volturno 31, 26900 Lodi · P.IVA 14985920967<br>
    Ricevi questa email perché hai acconsentito a ricevere offerte da Cor Duls.<br>
    <a href="${esc(unsub)}" style="color:#76605A">Non voglio più ricevere queste email</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

// ---- DEM di ringraziamento: grazie per oggi, ci vediamo domani 27 dicembre 19:00–23:00 ----
async function renderGrazie(campaign: string, first: string, email: string) {
  const main = `${SITE}/?${utm(campaign, 'bottone')}`;
  const insta = `https://www.instagram.com/cor.duls`;
  const unsub = await unsubscribeLink(email);
  const hello = first ? `${esc(first)}, grazie di cuore` : 'Grazie di cuore';
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>Grazie da Cor Duls</title>
<style>@media (max-width:520px){ .hero h1{font-size:28px!important} }</style></head>
<body style="margin:0;padding:0;background:#FBF8F2">
<div style="display:none;max-height:0;overflow:hidden;color:#FBF8F2">Grazie per questo Santo Stefano insieme! Domani, domenica 27 dicembre, ci vediamo dalle 19:00 alle 23:00.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F2"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <tr><td align="center" style="padding:4px 0 14px">
    <img src="${SITE}/icons/icon-192.png" width="64" height="64" alt="Cor Duls" style="display:block;border-radius:16px;border:0">
    <div style="font-size:12px;letter-spacing:2px;color:#A9458F;font-weight:bold;margin-top:8px">COR DULS · LODI</div>
  </td></tr>
  <tr><td class="hero" style="background:#A9458F;border-radius:22px;padding:30px 24px;text-align:center;color:#fff">
    <div style="font-size:44px;line-height:1">❤️</div>
    <h1 style="margin:12px 0 10px;font-size:32px;line-height:1.15;color:#fff">${hello}!</h1>
    <p style="margin:0;font-size:16px;line-height:1.5;opacity:.95">Per noi queste feste sono state dolcissime grazie a voi: ogni ordine, ogni messaggio e ogni sorriso ci hanno fatto sentire a casa. Per stasera le ordinazioni sono chiuse: ora ci riposiamo un attimo 😊</p>
  </td></tr>
  <tr><td style="padding:16px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:2px dashed #A9458F;border-radius:18px"><tr><td align="center" style="padding:18px 16px">
      <div style="font-size:12px;letter-spacing:2px;color:#76605A;font-weight:bold">CI VEDIAMO DOMANI · DOMENICA 27 DICEMBRE</div>
      <div style="font-size:40px;font-weight:900;color:#A9458F;line-height:1.1;margin:6px 0">19:00 – 23:00 🥐</div>
      <div style="font-size:14px;color:#76605A;line-height:1.45">Bubble waffle, cornetti ischitani e panettoncini, preparati al momento e consegnati caldi a casa tua.</div>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:22px 0 6px">
    <a href="${esc(main)}" style="background:#A9458F;color:#fff;text-decoration:none;font-weight:bold;font-size:18px;padding:16px 40px;border-radius:999px;display:inline-block">Guarda il menu</a>
  </td></tr>
  <tr><td align="center" style="padding:14px 0 0;font-size:15px;line-height:1.5">
    Seguici su Instagram per novità e gusti nuovi:<br>
    <a href="${esc(insta)}" style="color:#A9458F;font-weight:bold;text-decoration:none">📸 @cor.duls</a>
  </td></tr>
  <tr><td align="center" style="padding:24px 10px 6px;font-size:12px;color:#76605A;line-height:1.5">
    Cor Duls di Vitale Raffelina e C. S.n.c. · Via Volturno 31, 26900 Lodi · P.IVA 14985920967<br>
    Ricevi questa email perché hai acconsentito a ricevere offerte da Cor Duls.<br>
    <a href="${esc(unsub)}" style="color:#76605A">Non voglio più ricevere queste email</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

// ---- DEM di buon anno (parte a mezzanotte del 1° gennaio) ----
async function renderBuonanno(campaign: string, first: string, email: string) {
  const d = await loadNovita();
  const main = `${SITE}/product/${CORNETTO}?${utm(campaign, 'bottone')}`;
  const unsub = await unsubscribeLink(email);
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>Buon 2027 da Cor Duls</title>
<style>@media (max-width:520px){ .y{font-size:64px!important} }</style></head>
<body style="margin:0;padding:0;background:#FBF8F2">
<div style="display:none;max-height:0;overflow:hidden;color:#FBF8F2">Grazie per aver addolcito il 2026 con noi. Ci vediamo stasera dalle 19:00, e il secondo cornetto lo paghi ancora la metà.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F2"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <tr><td align="center" style="padding:4px 0 14px">
    <img src="${SITE}/icons/icon-192.png" width="64" height="64" alt="Cor Duls" style="display:block;border-radius:16px;border:0">
    <div style="font-size:12px;letter-spacing:2px;color:#A9458F;font-weight:bold;margin-top:8px">COR DULS · LODI</div>
  </td></tr>
  <tr><td style="background:#12061A;background-image:radial-gradient(ellipse at 50% 40%,#5B1E52 0%,#2A0E2B 55%,#12061A 100%);border-radius:22px;padding:30px 22px;text-align:center;color:#fff">
    <div style="font-size:34px;line-height:1;letter-spacing:6px">🎆 🥂 🎇</div>
    <div style="margin-top:14px;font-size:16px;opacity:.9">${first ? `${esc(first)}, è` : 'È'} mezzanotte:</div>
    <div style="font-size:30px;font-weight:900;margin-top:6px">Buon anno!</div>
    <div class="y" style="font-size:84px;font-weight:900;line-height:1;margin-top:6px;color:#F5D27A;letter-spacing:-2px">2027</div>
    <p style="margin:16px 0 0;font-size:16px;line-height:1.5;opacity:.95">Grazie per aver reso dolce il nostro 2026: ogni ordine, ogni messaggio e ogni sorriso ci hanno fatto sentire a casa. Che il nuovo anno sia pieno di dolcezza, per voi e per chi amate ❤️</p>
  </td></tr>
  <tr><td style="padding:16px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:2px dashed #A9458F;border-radius:18px"><tr><td align="center" style="padding:18px 16px">
      <div style="font-size:12px;letter-spacing:2px;color:#76605A;font-weight:bold">CI VEDIAMO STASERA, 1° GENNAIO</div>
      <div style="font-size:38px;font-weight:900;color:#A9458F;line-height:1.1;margin:6px 0">dalle 19:00 🥐</div>
      <div style="font-size:15px;color:#2B1611;line-height:1.5">Il primo dolce del 2027 te lo portiamo a casa: <b>il secondo cornetto lo paghi la metà</b>.<br><span style="color:#76605A;font-size:14px">2 cornetti: <s>${eur(d.price * 2)}</s> <b style="color:#A9458F">${eur(Math.round(d.price * 1.5))}</b> · qualsiasi gusto</span></div>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:22px 0 6px">
    <a href="${esc(main)}" style="background:#A9458F;color:#fff;text-decoration:none;font-weight:bold;font-size:18px;padding:16px 40px;border-radius:999px;display:inline-block">Prenota per stasera →</a>
    <div style="margin-top:10px;font-size:13px;color:#76605A">Puoi ordinare già adesso: te lo portiamo all'orario che scegli</div>
  </td></tr>
  <tr><td align="center" style="padding:14px 0 0;font-size:14px">
    <a href="https://www.instagram.com/cor.duls" style="color:#A9458F;font-weight:bold;text-decoration:none">📸 Seguici su Instagram @cor.duls</a>
  </td></tr>
  <tr><td align="center" style="padding:22px 10px 6px;font-size:12px;color:#76605A;line-height:1.5">
    Lo sconto sul secondo si applica da solo al checkout, una volta per ordine, sul meno caro degli altri articoli. Non si somma ad altri codici sconto.<br><br>
    Cor Duls di Vitale Raffelina e C. S.n.c. · Via Volturno 31, 26900 Lodi · P.IVA 14985920967<br>
    Ricevi questa email perché hai acconsentito a ricevere offerte da Cor Duls.<br>
    <a href="${esc(unsub)}" style="color:#76605A">Non voglio più ricevere queste email</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

// ---- DEM novità cornetti: Raffaello e Caramella Mou senza lattosio, il secondo a metà prezzo ----
const CORNETTO = 'db25d7ca-eb83-4e21-9211-12c71348d9d0';
const NOVITA = [
  { id: '74b2cd5c-fc52-47d5-a95f-8557c4838906', title: 'Cornetto Raffaello', tag: '' },
  { id: '0631b49b-9ecb-4a2f-bc4e-c66956ef4135', title: 'Cornetto Caramella Mou', tag: 'SENZA LATTOSIO' },
];
let novitaData: { image: string | null; price: number; desc: Record<string, string> } | null = null;
async function loadNovita() {
  if (novitaData) return novitaData;
  const [{ data: p }, { data: o }] = await Promise.all([
    admin.from('products').select('image_url, price_cents').eq('id', CORNETTO).single(),
    admin.from('modifier_options').select('id, description, price_cents').in('id', NOVITA.map((n) => n.id)),
  ]);
  novitaData = {
    image: p?.image_url ?? null,
    price: p?.price_cents ?? 750,
    desc: Object.fromEntries((o ?? []).map((x) => [x.id, String(x.description ?? '').replace(/^Novità:\s*/i, '')])),
  };
  return novitaData;
}

async function renderNovita(campaign: string, first: string, email: string, stasera = false, ultima = false) {
  const d = await loadNovita();
  const unsub = await unsubscribeLink(email);
  const hello = first ? `Ciao ${esc(first)},` : 'Ciao,';
  const cards = NOVITA.map((n, i) => {
    const href = `${SITE}/ordina?p=${CORNETTO}&o=${n.id}&then=product&${utm(campaign, i === 0 ? 'raffaello' : 'caramella-mou')}`;
    return `<td class="col" width="50%" valign="top" style="padding:6px">
      <a href="${esc(href)}" style="text-decoration:none;color:#2B1611;display:block;background:#fff;border:2px solid #A9458F;border-radius:18px;overflow:hidden">
        ${d.image ? `<img class="pimg" src="${esc(d.image)}" width="260" alt="${esc(n.title)}" style="display:block;width:100%;height:170px;object-fit:cover;border:0">` : ''}
        <div style="padding:12px 12px 14px">
          <div style="display:inline-block;background:#A9458F;color:#fff;font-weight:900;font-size:10px;letter-spacing:1.5px;padding:3px 8px;border-radius:999px">🆕 NOVITÀ</div>
          ${n.tag ? `<div style="display:inline-block;background:#E3F3E8;color:#2E8B57;font-weight:900;font-size:10px;letter-spacing:1px;padding:3px 8px;border-radius:999px;margin-left:4px">${n.tag}</div>` : ''}
          <div style="font-weight:bold;font-size:17px;margin-top:8px;line-height:1.2">${esc(n.title)}</div>
          <div style="font-size:13px;color:#76605A;margin-top:4px;line-height:1.35;min-height:36px">${esc(d.desc[n.id] ?? '')}</div>
          <div style="margin-top:8px;font-size:16px"><b style="color:#A9458F">${eur(d.price)}</b></div>
          <div style="margin-top:10px;background:#A9458F;color:#fff;font-weight:bold;font-size:15px;text-align:center;padding:11px 8px;border-radius:999px">Scelgo questo →</div>
        </div>
      </a>
    </td>`;
  }).join('');
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>${ultima ? 'Ultima occasione di dolcezza del 2026' : stasera ? 'Stasera consegna gratis' : 'Due cornetti nuovi'}</title>
<style>@media (max-width:520px){ .col{padding:4px!important} .hero h1{font-size:28px!important} .pimg{height:130px!important} }</style></head>
<body style="margin:0;padding:0;background:#FBF8F2">
<div style="display:none;max-height:0;overflow:hidden;color:#FBF8F2">${ultima ? 'Stasera aperti fino a mezzanotte: su tutti i cornetti il secondo lo paghi la metà, e ora puoi pagare in contanti.' : stasera ? 'Solo stasera consegna gratis per tutti, e il secondo cornetto lo paghi la metà.' : 'Cornetto Raffaello e Caramella Mou senza lattosio: prendine uno e il secondo lo paghi la metà.'}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F2"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <tr><td align="center" style="padding:4px 0 14px">
    <img src="${SITE}/icons/icon-192.png" width="64" height="64" alt="Cor Duls" style="display:block;border-radius:16px;border:0">
    <div style="font-size:12px;letter-spacing:2px;color:#A9458F;font-weight:bold;margin-top:8px">COR DULS · LODI</div>
  </td></tr>
  <tr><td class="hero" style="background:#A9458F;border-radius:22px;padding:28px 22px;text-align:center;color:#fff">
    <div style="display:inline-block;background:#fff;color:#A9458F;font-weight:900;font-size:12px;letter-spacing:2px;padding:6px 14px;border-radius:999px">${ultima ? '🥂 SOLO STASERA' : stasera ? '⭐ SOLO STASERA' : '🆕 DUE NOVITÀ'}</div>
    <div style="font-size:14px;opacity:.9;margin-top:14px">${hello}</div>
    <h1 style="margin:8px 0 10px;font-size:32px;line-height:1.15;color:#fff">${ultima ? 'Ultima occasione<br>di dolcezza del 2026 🥐' : stasera ? 'Consegna gratis 🛵<br>per tutti, senza codice' : 'Prova i nuovi cornetti 🥐'}</h1>
    <p style="margin:0;font-size:17px;line-height:1.45">${ultima ? 'Stasera siamo aperti fino a mezzanotte. Prendi un cornetto, <b>di qualsiasi gusto</b>, e ' : stasera ? 'E in più: prendi un cornetto Raffaello o Caramella Mou senza lattosio e ' : 'Prendine almeno uno e '}<b style="display:inline-block;background:#fff;color:#A9458F;padding:2px 8px;border-radius:8px;margin-top:4px">il secondo lo paghi la metà!</b><br><span style="font-size:14px;opacity:.9">Il secondo lo scegli tu, da tutto il menu.</span></p>
    ${ultima ? `<div style="margin-top:14px;font-size:16px">2 cornetti: <s style="opacity:.75">${eur(d.price * 2)}</s> <b style="font-size:22px;color:#F5D27A">${eur(Math.round(d.price * 1.5))}</b></div>
    <a href="${esc(`${SITE}/product/${CORNETTO}?${utm(campaign, 'hero')}`)}" style="display:inline-block;margin-top:14px;background:#fff;color:#A9458F;font-weight:900;font-size:18px;padding:14px 34px;border-radius:999px;text-decoration:none">Ordina ora →</a>
    <div style="margin-top:10px;font-size:13px;opacity:.9">Senza registrazione · paghi anche in contanti alla consegna</div>` : ''}
  </td></tr>
  ${ultima ? `<tr><td align="center" style="padding:18px 10px 0;font-size:16px;color:#2B1611"><b>Vale su tutti i cornetti.</b> Non sai quale scegliere? Prova le nostre novità 👇</td></tr>` : ''}
  <tr><td style="padding:16px 0 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cards}</tr></table></td></tr>
  <tr><td style="padding:12px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:2px dashed #A9458F;border-radius:18px"><tr><td style="padding:14px 18px;font-size:15px;line-height:1.7">
      <b style="color:#A9458F">Come funziona</b><br>
      1️⃣ ${ultima ? 'Scegli un cornetto, di qualsiasi gusto' : 'Tocca il cornetto che vuoi provare'}<br>
      2️⃣ Lo mettiamo noi nel carrello<br>
      3️⃣ Scegli il secondo gusto: <b>lo paghi la metà</b>
    </td></tr></table>
  </td></tr>
  ${ultima ? `<tr><td style="padding:12px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#2B1611;border-radius:18px"><tr><td style="padding:16px 18px;font-size:15px;line-height:1.6;color:#fff">
      <b style="color:#F5D27A">🆕 Novità nell'app</b><br>
      💶 Ora puoi <b>pagare in contanti alla consegna</b>, anche senza account<br>
      📍 Quando l'ordine parte, <b>vedi sulla mappa dove si trova</b> il fattorino
    </td></tr></table>
  </td></tr>` : ''}
  <tr><td align="center" style="padding:16px 10px 0;font-size:14px;color:#76605A;line-height:1.6">
    🕒 Stasera siamo aperti <b style="color:#2B1611">${ultima ? 'dalle 19:00 a mezzanotte' : stasera ? 'dalle 19:00 alle 23:30' : 'dalle 19:00 alle 23:00'}</b><br>
    🛵 ${stasera ? 'Consegna a Lodi e dintorni: <b style="color:#2B1611">gratis solo stasera</b>' : 'Consegna a Lodi e dintorni: 1 €, gratis sopra 30 €'}${ultima ? '<br>🎆 Domani, 31 dicembre, siamo chiusi: ci vediamo nel 2027!' : ''}
  </td></tr>
  <tr><td align="center" style="padding:14px 0 0;font-size:14px">
    <a href="https://www.instagram.com/cor.duls" style="color:#A9458F;font-weight:bold;text-decoration:none">📸 Seguici su Instagram @cor.duls</a>
  </td></tr>
  <tr><td align="center" style="padding:22px 10px 6px;font-size:12px;color:#76605A;line-height:1.5">
    ${stasera ? 'Consegna gratis per gli ordini fatti entro le 23:30 di stasera, in automatico alla cassa. ' : ''}Lo sconto sul secondo si applica da solo al checkout, una volta per ordine, sul meno caro degli altri articoli. Non si somma ad altri codici sconto.<br><br>
    Cor Duls di Vitale Raffelina e C. S.n.c. · Via Volturno 31, 26900 Lodi · P.IVA 14985920967<br>
    Ricevi questa email perché hai acconsentito a ricevere offerte da Cor Duls.<br>
    <a href="${esc(unsub)}" style="color:#76605A">Non voglio più ricevere queste email</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

// ---- email personale: consegna gratis + secondo a metà ----
async function renderRegalo(campaign: string, first: string, email: string) {
  const d = await loadNovita();
  const unsub = await unsubscribeLink(email);
  const hello = first ? `Ciao ${esc(first)},` : 'Ciao,';
  const href = (id: string, c: string) => `${SITE}/ordina?p=${CORNETTO}&o=${id}&then=product&${utm(campaign, c)}`;
  const btn = (id: string, label: string, c: string) => `<a href="${esc(href(id, c))}" style="display:block;background:#A9458F;color:#fff;font-weight:bold;font-size:16px;text-align:center;padding:14px 10px;border-radius:999px;text-decoration:none;margin-top:10px">${label}</a>`;
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>Un regalo per te</title></head>
<body style="margin:0;padding:0;background:#FBF8F2">
<div style="display:none;max-height:0;overflow:hidden;color:#FBF8F2">I tuoi cornetti ti aspettano: per te la consegna è gratis, e il secondo lo paghi la metà.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F2"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <tr><td align="center" style="padding:4px 0 14px">
    <img src="${SITE}/icons/icon-192.png" width="64" height="64" alt="Cor Duls" style="display:block;border-radius:16px;border:0">
  </td></tr>
  <tr><td style="background:#fff;border-radius:22px;overflow:hidden;border:2px solid #A9458F">
    ${d.image ? `<img src="${esc(d.image)}" width="520" alt="Cornetto ischitano" style="display:block;width:100%;height:220px;object-fit:cover;border:0">` : ''}
    <div style="padding:22px 22px 24px">
      <div style="font-size:16px">${hello}</div>
      <h1 style="margin:8px 0 10px;font-size:26px;line-height:1.2;color:#2B1611">I tuoi cornetti ti aspettano 🥐</h1>
      <p style="margin:0 0 14px;font-size:16px;line-height:1.5;color:#4A3530">Ieri sera avevi scelto il <b>Raffaello</b> e il <b>Caramella Mou senza lattosio</b>. Per il tuo primo ordine abbiamo pensato a un regalo:</p>
      <div style="background:#F5E3EF;border:2px dashed #A9458F;border-radius:16px;padding:16px;text-align:center">
        <div style="font-size:22px;font-weight:900;color:#A9458F">🛵 Consegna gratis per te</div>
        <div style="font-size:15px;margin-top:6px">+ il secondo cornetto lo paghi la metà</div>
        <div style="font-size:13px;color:#76605A;margin-top:8px">Si applica da solo alla cassa, con il tuo account. Valido fino a domenica 3 gennaio.</div>
      </div>
      <p style="margin:16px 0 0;font-size:15px;line-height:1.5;color:#4A3530">Oggi siamo chiusi, ma puoi già ordinare per <b>domani, martedì, dalle 19:00</b>.</p>
      ${btn('74b2cd5c-fc52-47d5-a95f-8557c4838906', 'Inizia dal Raffaello →', 'raffaello')}
      ${btn('0631b49b-9ecb-4a2f-bc4e-c66956ef4135', 'Inizia dal Caramella Mou →', 'caramella-mou')}
      <p style="margin:16px 0 0;font-size:14px;color:#76605A">A presto,<br>Raffaella di Cor Duls</p>
    </div>
  </td></tr>
  <tr><td align="center" style="padding:20px 10px 6px;font-size:12px;color:#76605A;line-height:1.5">
    Cor Duls di Vitale Raffelina e C. S.n.c. · Via Volturno 31, 26900 Lodi · P.IVA 14985920967<br>
    <a href="${esc(unsub)}" style="color:#76605A">Non voglio più ricevere queste email</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

async function render(campaign: string, cfg: { code: string; percent: number }, best: Best[], first: string, email: string) {
  const main = `${SITE}/ordina?code=${cfg.code}&${utm(campaign, 'bottone')}`;
  const unsub = await unsubscribeLink(email);
  const rows: string[] = [];
  for (let i = 0; i < best.length; i += 2) rows.push(`<tr>${best.slice(i, i + 2).map((b) => card(b, campaign, cfg.code, cfg.percent)).join('')}</tr>`);
  const hello = first ? `Ciao ${esc(first)},` : 'Ciao,';
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>Stasera si riapre</title>
<style>@media (max-width:520px){ .col{padding:4px!important} .hero h1{font-size:27px!important} .pimg{height:120px!important} }</style></head>
<body style="margin:0;padding:0;background:#FBF8F2">
<div style="display:none;max-height:0;overflow:hidden;color:#FBF8F2">Dalle 19:00 puoi ordinare di nuovo: per te il ${cfg.percent}% di sconto con il codice ${cfg.code}.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FBF8F2"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Helvetica,Arial,sans-serif;color:#2B1611">
  <tr><td align="center" style="padding:4px 0 14px">
    <img src="${SITE}/icons/icon-192.png" width="64" height="64" alt="Cor Duls" style="display:block;border-radius:16px;border:0">
    <div style="font-size:12px;letter-spacing:2px;color:#A9458F;font-weight:bold;margin-top:8px">COR DULS · LODI</div>
  </td></tr>
  <tr><td class="hero" style="background:#A9458F;border-radius:22px;padding:30px 24px;text-align:center;color:#fff">
    <div style="font-size:14px;letter-spacing:1px;opacity:.9">${hello}</div>
    <h1 style="margin:8px 0 10px;font-size:32px;line-height:1.15;color:#fff">Stasera alle 19:00<br>riapriamo gli ordini 🧇</h1>
    <p style="margin:0;font-size:16px;line-height:1.45;opacity:.95">Bubble waffle e cornetti ischitani preparati al momento e consegnati caldi a casa tua.</p>
  </td></tr>
  <tr><td style="padding:16px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:2px dashed #A9458F;border-radius:18px"><tr><td align="center" style="padding:18px 16px">
      <div style="font-size:12px;letter-spacing:2px;color:#76605A;font-weight:bold">IL NOSTRO REGALO PER TE</div>
      <div style="font-size:44px;font-weight:900;color:#A9458F;line-height:1.1;margin:4px 0">-${cfg.percent}%</div>
      <div style="display:inline-block;background:#F6E9F1;color:#7A2D66;font-weight:900;font-size:20px;letter-spacing:2px;padding:8px 16px;border-radius:10px">${cfg.code}</div>
      <div style="font-size:13px;color:#76605A;margin-top:10px;line-height:1.4">Valido stasera fino alla chiusura, una volta per cliente.<br>Se ordini da questa email il codice è già inserito.</div>
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:22px 0 6px">
    <a href="${esc(main)}" style="background:#A9458F;color:#fff;text-decoration:none;font-weight:bold;font-size:18px;padding:16px 40px;border-radius:999px;display:inline-block">Ordina ora</a>
    <div style="font-size:13px;color:#76605A;margin-top:8px">Prepara il carrello adesso: dalle 19:00 premi “Paga con carta” e arriva.</div>
  </td></tr>
  <tr><td style="padding:22px 0 6px"><div style="font-size:20px;font-weight:bold">🔥 I più ordinati</div>
    <div style="font-size:14px;color:#76605A;margin-top:2px">Tocca un dolce: lo mettiamo nel carrello e vai dritto alla cassa.</div></td></tr>
  <tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.join('')}</table></td></tr>
  <tr><td style="padding:16px 0 0">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #EADFD6;border-radius:16px"><tr><td style="padding:14px 16px;font-size:14px;line-height:1.6">
      🛵 Consegna a Lodi e dintorni: <b>1 €</b>, <b>gratis sopra 30 €</b><br>
      💳 Paghi con carta, Apple Pay o Google Pay<br>
      🕖 Ordini aperti dalle 19:00 fino alle 2:00
    </td></tr></table>
  </td></tr>
  <tr><td align="center" style="padding:20px 10px 6px;font-size:12px;color:#76605A;line-height:1.5">
    Cor Duls di Vitale Raffelina e C. S.n.c. · Via Volturno 31, 26900 Lodi · P.IVA 14985920967<br>
    Ricevi questa email perché hai acconsentito a ricevere offerte da Cor Duls.<br>
    <a href="${esc(unsub)}" style="color:#76605A">Non voglio più ricevere queste email</a>
  </td></tr>
</table></td></tr></table></body></html>`;
}

Deno.serve(handler(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) throw new HttpError('Non autorizzato', 401);
  const body = await req.json().catch(() => ({}));
  const campaign = String(body.campaign ?? '');
  const cfg = CAMPAIGNS[campaign];
  if (!cfg) throw new HttpError('Campagna sconosciuta', 400);
  const apiKey = Deno.env.get('RESEND_API_KEY');
  if (!apiKey) throw new HttpError('Email non configurate', 500);

  const { data: bestRaw } = cfg.kind === 'panettoncini' ? { data: [] } : await admin.rpc('best_sellers', { p_limit: 12 });
  // nella DEM dell'apertura i panettoncini hanno il loro riquadro: fuori dalla griglia
  if (cfg.kind === 'apertura' && Array.isArray(bestRaw)) (bestRaw as Best[]).splice(0, bestRaw.length, ...(bestRaw as Best[]).filter((b) => b.product_id !== PANETTONCINO));
  const best = pickBest((bestRaw ?? []) as Best[]);
  const { data: pan } = cfg.kind === 'panettoncini' || cfg.kind === 'apertura'
    ? await admin.from('products').select('stock,image_url,gallery').eq('id', PANETTONCINO).maybeSingle()
    : { data: null };

  // destinatari: iscritti con il consenso + ospiti con il consenso non disiscritti
  type R = { email: string; name: string | null };
  let recipients: R[] = [];
  const testTo = normEmail(body.test_to);
  if (cfg.kind === 'regalo' && !testTo) {
    // email personale: solo al cliente indicato, e solo se ha dato il consenso
    const uid = String(body.user_id ?? '');
    if (!uid) throw new HttpError('Serve user_id per questa campagna', 400);
    const { data: p } = await admin.from('profiles').select('email, full_name').eq('id', uid).eq('marketing_consent', true).maybeSingle();
    const e = normEmail(p?.email);
    const { data: done } = await admin.from('campaign_sends').select('email').eq('campaign', campaign).eq('email', e);
    recipients = p && validEmail(e) && !done?.length ? [{ email: e, name: p.full_name }] : [];
  } else if (testTo) {
    if (!validEmail(testTo)) throw new HttpError('Email di prova non valida', 400);
    recipients = [{ email: testTo, name: String(body.test_name ?? '') || null }];
  } else {
    const { data: profiles } = await admin.from('profiles').select('email, full_name').eq('marketing_consent', true).not('email', 'is', null);
    const { data: guests } = await admin.from('guest_contacts').select('email, name').eq('marketing_consent', true).is('unsubscribed_at', null);
    const map = new Map<string, R>();
    for (const p of profiles ?? []) { const e = normEmail(p.email); if (validEmail(e)) map.set(e, { email: e, name: p.full_name }); }
    for (const g of guests ?? []) { const e = normEmail(g.email); if (validEmail(e) && !map.has(e)) map.set(e, { email: e, name: g.name }); }
    const { data: done } = await admin.from('campaign_sends').select('email').eq('campaign', campaign);
    const sent = new Set((done ?? []).map((d) => d.email));
    recipients = [...map.values()].filter((r) => !sent.has(r.email));
  }

  let ok = 0; const errors: string[] = [];
  for (let i = 0; i < recipients.length; i += 50) {
    const chunk = recipients.slice(i, i + 50);
    const emails = await Promise.all(chunk.map(async (r) => {
      const first = (r.name ?? '').trim().split(/\s+/)[0].slice(0, 30);
      const unsub = await unsubscribeLink(r.email);
      return {
        from: FROM, to: [r.email],
        subject: `${testTo ? '[PROVA] ' : ''}` + (cfg.kind === 'buonanno'
          ? `${first ? `Buon 2027, ${first}!` : 'Buon 2027!'} 🎆 Grazie per un anno dolcissimo`
          : cfg.kind === 'ultima'
          ? `${first ? `${first}, u` : 'U'}ltima occasione di dolcezza del 2026: il 2° cornetto a metà 🥐`
          : cfg.kind === 'stasera'
          ? `${first ? `${first}, s` : 'S'}olo stasera consegna gratis 🛵 + il secondo cornetto a metà`
          : cfg.kind === 'regalo'
          ? `${first ? `${first}, u` : 'U'}n regalo per te: consegna gratis 🛵`
          : cfg.kind === 'novita'
          ? `${first ? `${first}, d` : 'D'}ue cornetti nuovi 🥐 il secondo lo paghi la metà`
          : cfg.kind === 'grazie'
          ? `${first ? `${first}, g` : 'G'}razie di cuore ❤️ ci vediamo domani dalle 19:00`
          : cfg.kind === 'apertura'
          ? `${first ? `${first}, o` : 'O'}ggi siamo aperti fino alle 23:00 🎄`
          : cfg.kind === 'panettoncini'
          ? `${first ? `${first}, s` : 'S'}ono arrivati i Panettoncini 🎄 ogni 5 uno è in regalo`
          : `${first ? `${first}, s` : 'S'}tasera alle 19:00 si riapre: -${cfg.percent}% per te 🧇`),
        html: cfg.kind === 'buonanno'
          ? await renderBuonanno(campaign, first, r.email)
          : cfg.kind === 'ultima'
          ? await renderNovita(campaign, first, r.email, false, true)
          : cfg.kind === 'stasera'
          ? await renderNovita(campaign, first, r.email, true)
          : cfg.kind === 'regalo'
          ? await renderRegalo(campaign, first, r.email)
          : cfg.kind === 'novita'
          ? await renderNovita(campaign, first, r.email)
          : cfg.kind === 'grazie'
          ? await renderGrazie(campaign, first, r.email)
          : cfg.kind === 'apertura'
          ? await renderApertura(campaign, best, first, r.email, pan as { stock: number | null; image_url: string | null } | null)
          : cfg.kind === 'panettoncini' && pan
          ? await renderPanettoncini(campaign, first, r.email, pan as Parameters<typeof renderPanettoncini>[3])
          : await render(campaign, cfg, best, first, r.email),
        headers: { 'List-Unsubscribe': `<${unsub}>` },
      };
    }));
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(emails),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { errors.push(`${res.status} ${JSON.stringify(out).slice(0, 200)}`); continue; }
    ok += chunk.length;
    if (!testTo) {
      const ids = (out.data ?? []) as { id: string }[];
      await admin.from('campaign_sends').upsert(chunk.map((r, j) => ({ campaign, email: r.email, resend_id: ids[j]?.id ?? null })), { onConflict: 'campaign,email' });
    }
  }
  console.log('campagna', campaign, testTo ? 'prova' : 'invio', ok, errors);
  return json({ sent: ok, recipients: recipients.length, errors });
}));
