// Druckansicht (PDF) der Friesenhallen-Belegung für den Adminbereich.
// Rechnet Termine wie der öffentliche Plan aus (Wiederholungen, "Täglich", Ausblenden)
// und öffnet den Druckdialog des Browsers – dort "Als PDF speichern" wählen.
(function () {
  const HALLE = 'Friesenhalle';
  const TAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const ART = { training: 'Training', game: 'Spiel', event: 'Veranstaltung' };
  const DAY_NUMBERS = { Sonntag: 0, Montag: 1, Dienstag: 2, Mittwoch: 3, Donnerstag: 4, Freitag: 5, Samstag: 6 };

  // ---------- Datum / Zeit ----------
  function startOfDay(date) { const d = new Date(date); d.setHours(0, 0, 0, 0); return d; }
  function addDays(date, n) { const d = new Date(date); d.setDate(d.getDate() + n); return d; }
  function weekStart(date) { const d = startOfDay(date); const day = d.getDay(); d.setDate(d.getDate() - (day === 0 ? 6 : day - 1)); return d; }
  function isoDate(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  function deDate(d, mitJahr = true) { return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${mitJahr ? d.getFullYear() : ''}`; }
  function kalenderwoche(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    return Math.ceil(((d - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400000 + 1) / 7);
  }
  function minutes(time) { const [h, m] = String(time || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); }
  function zeit(time) { const m = String(time || '').match(/(\d{1,2}):(\d{2})/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : String(time || ''); }
  function parseDatum(value) {
    const parts = String(value || '').trim().split(/[./-]/);
    if (parts.length !== 3) return '';
    if (parts[0].length === 4) return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    return `${parts[2].length === 2 ? `20${parts[2]}` : parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ---------- Termine wie im öffentlichen Plan berechnen ----------
  function zuTermin(row) {
    const wdh = String(row.Wiederholung || '').toLowerCase();
    const recurring = wdh.includes('woche');
    const artText = String(row.Art || '').toLowerCase();
    const vorrang = String(row['Überschreibt'] || '').toLowerCase();
    return {
      title: row.Termin || 'Termin', hall: row.Halle || '', date: parseDatum(row.Datum),
      start: zeit(row.Beginn) || '17:00', end: zeit(row.Ende) || '18:00',
      type: artText.includes('spiel') ? 'game' : artText.includes('veranstaltung') ? 'event' : 'training',
      recurring,
      days: recurring ? (/t(ä|ae)glich/i.test(row.Wochentag || '') ? [0, 1, 2, 3, 4, 5, 6] : [DAY_NUMBERS[row.Wochentag]]) : [],
      frequency: wdh.includes('2') ? 'biweekly' : 'weekly',
      until: parseDatum(row['Gültig bis']),
      override: vorrang.includes('tag') ? 'tag' : vorrang.includes('zeit') ? 'zeitraum' : ''
    };
  }
  function termineImZeitraum(rows, von, bis) {
    const events = rows.map(zuTermin).filter(e => e.date && e.hall === HALLE);
    const result = [];
    events.forEach(event => {
      const first = new Date(`${event.date}T00:00:00`);
      const limit = event.until ? new Date(`${event.until}T23:59:59`) : bis;
      for (let date = new Date(von); date <= bis && date <= limit; date = addDays(date, 1)) {
        const matches = event.recurring ? event.days.includes(date.getDay()) && date >= first : isoDate(date) === event.date;
        const weeks = Math.floor((date - first) / 604800000);
        if (matches && (!event.recurring || event.frequency !== 'biweekly' || weeks % 2 === 0)) result.push({ ...event, occurrenceDate: isoDate(date) });
      }
    });
    const overrides = result.filter(e => e.override);
    return result
      .filter(item => item.override || !overrides.some(o => o.occurrenceDate === item.occurrenceDate &&
        (o.override === 'tag' || (minutes(item.start) < minutes(o.end) && minutes(o.start) < minutes(item.end)))))
      .sort((a, b) => a.occurrenceDate.localeCompare(b.occurrenceDate) || minutes(a.start) - minutes(b.start));
  }

  // ---------- Seitenaufbau ----------
  function kopf(titel, unter) { return `<header><h1>${esc(titel)}</h1><p>${esc(unter)}</p></header>`; }
  // quer: Tage auf zwei Spalten verteilt (Querformat), sonst eine Liste untereinander (Hochformat)
  // Normal eine ganze Woche ab Montag; beim eigenen Zeitraum auch weniger Tage ab beliebigem Wochentag
  function wochenSeite(liste, montag, fuss, quer, anzahl = 7) {
    const letzter = addDays(montag, anzahl - 1);
    const wochen = [...new Set([kalenderwoche(montag), kalenderwoche(letzter)])].join('/');
    const tage = [...Array(anzahl)].map((_, i) => {
      const tag = addDays(montag, i);
      return { tag, termine: liste.filter(e => e.occurrenceDate === isoDate(tag)) };
    });
    const tabelle = auswahl => `<table class="liste">${auswahl.map(({ tag, termine }) => {
      const name = `<th rowspan="${Math.max(termine.length, 1)}">${TAGE[tag.getDay()]}<span>${deDate(tag, false)}</span></th>`;
      const art = e => e.type !== 'training' ? ART[e.type] : '';
      return '<tbody class="tag">' + (termine.length
        ? termine.map((e, n) => `<tr class="${e.type}">${n === 0 ? name : ''}<td class="zeit">${e.start} – ${e.end}</td>` +
            (quer ? `<td class="titel">${esc(e.title)}${art(e) ? ` <b class="art">${art(e)}</b>` : ''}</td>` : `<td class="titel">${esc(e.title)}</td><td class="art">${art(e)}</td>`) + '</tr>').join('')
        : `<tr>${name}<td colspan="${quer ? 2 : 3}" class="leer">Keine Termine</td></tr>`) + '</tbody>';
    }).join('')}</table>`;
    let inhalt;
    if (quer && anzahl > 1) {
      // Trennstelle so wählen, dass beide Spalten etwa gleich lang werden
      const hoehe = tage.map(t => Math.max(t.termine.length, 1) + 0.6);
      let teilung = 1, kleinste = Infinity;
      for (let k = 1; k < anzahl; k++) {
        const links = hoehe.slice(0, k).reduce((a, b) => a + b, 0), rechts = hoehe.slice(k).reduce((a, b) => a + b, 0);
        if (Math.max(links, rechts) < kleinste) { kleinste = Math.max(links, rechts); teilung = k; }
      }
      inhalt = `<div class="spalten">${tabelle(tage.slice(0, teilung))}${tabelle(tage.slice(teilung))}</div>`;
    } else {
      inhalt = tabelle(tage);
    }
    return `<section class="seite woche-seite${quer ? ' quer' : ''}">${kopf(`${HALLE} – Belegung`, `SV Frisia 03 · ${anzahl > 1 ? `${deDate(montag)} – ` : ''}${deDate(letzter)} (KW ${wochen})`)}${inhalt}${fuss}</section>`;
  }
  function monatsSeite(liste, ersterTag, fuss) {
    const letzterTag = new Date(ersterTag.getFullYear(), ersterTag.getMonth() + 1, 0);
    const start = weekStart(ersterTag), ende = addDays(weekStart(letzterTag), 6);
    let zellen = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => `<div class="wt">${d}</div>`).join('');
    for (let tag = new Date(start); tag <= ende; tag = addDays(tag, 1)) {
      const anders = tag.getMonth() !== ersterTag.getMonth();
      const t = anders ? [] : liste.filter(e => e.occurrenceDate === isoDate(tag));
      zellen += `<div class="mt${anders ? ' anders' : ''}"><div class="nr">${tag.getDate()}</div>` +
        t.map(e => `<div class="m ${e.type}">${e.start} ${esc(e.title)}</div>`).join('') + '</div>';
    }
    const reihen = Math.round((ende - start) / 604800000) + 1;
    return `<section class="seite monat-seite">${kopf(`${HALLE} – Belegung ${MONATE[ersterTag.getMonth()]} ${ersterTag.getFullYear()}`, `SV Frisia 03 · ${deDate(ersterTag)} – ${deDate(letzterTag)}`)}<div class="monat" style="grid-template-rows:auto repeat(${reihen},1fr)">${zellen}</div>${fuss}</section>`;
  }
  const CSS_BASIS = `*{box-sizing:border-box}body{font:12pt/1.3 "Segoe UI",Arial,sans-serif;color:#173b3f;margin:0}
.seite{break-after:page}.seite:last-of-type{break-after:auto}
header{background:#f4c400;padding:7px 14px;border-radius:6px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:baseline;-webkit-print-color-adjust:exact;print-color-adjust:exact}
header h1{margin:0;font-size:22pt;color:#000}header p{margin:0;font-size:13pt;color:#000}
.liste{width:100%;border-collapse:collapse}
.liste .tag{break-inside:avoid}
.liste th{width:38mm;text-align:left;vertical-align:top;font-size:16.5pt;line-height:1.15;padding:4px 8px;border-top:2px solid #f4c400}
.liste th span{display:block;font-size:13pt;font-weight:400;color:#6f8180}
.liste td{padding:3px 8px;border-top:1px solid #e5dfd5;font-size:15pt;line-height:1.2;vertical-align:top}
.liste tr:first-child td{border-top:2px solid #f4c400}
.liste td.zeit{width:40mm;white-space:nowrap;font-weight:700}
.liste td.art{width:30mm;text-align:right;font-size:11.5pt;font-weight:600;color:#9a6b00}
.liste tr.game td{background:#fdf3c4;-webkit-print-color-adjust:exact;print-color-adjust:exact}.liste tr.game td.art{color:#000}
.liste td.leer{color:#6f8180;font-style:italic}
.quer .spalten{display:grid;grid-template-columns:1fr 1fr;gap:6mm;align-items:start}
.quer .liste th{width:27mm;font-size:15pt;padding:4px 4px}.quer .liste td{font-size:14.5pt}.quer .liste td.zeit{width:35mm;padding-left:4px;padding-right:4px}
.quer .liste .art{font-size:10.5pt;margin-left:4px;color:#9a6b00}.quer .liste tr.game .art{color:#000}
.monat-seite{height:189mm;display:flex;flex-direction:column}
.monat{flex:1;display:grid;grid-template-columns:repeat(7,1fr);gap:3px;min-height:0}
.wt{font-weight:700;font-size:10pt;padding:2px 4px;border-bottom:2px solid #f4c400}
.mt{border:1px solid #e5dfd5;border-radius:4px;padding:2px 3px;overflow:hidden;min-height:0}.mt.anders{background:#f7f3ed}
.nr{font-weight:700;font-size:9.5pt}
.m{font-size:7.6pt;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:#fdf3c4;border-radius:2px;padding:0 2px;margin-top:1px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.m.game{background:#f4c400;font-weight:600}
footer{margin-top:8px;font-size:8.5pt;color:#6f8180}`;
  // Woche im Hochformat (Tage untereinander), Monat im Querformat (Kalender)
  function css(format) { return `@page{size:A4 ${format};margin:10mm}\n${CSS_BASIS}`; }

  const LEISTE_CSS = `body{padding:14px}.leiste{display:flex;gap:14px;align-items:center;margin-bottom:12px;font-size:15px}
.leiste button{font:600 18px Arial,sans-serif;padding:12px 20px;border:0;border-radius:8px;background:#173b3f;color:#fff}
.leiste a{font-size:16px;color:#173b3f}
@media print{body{padding:0}.leiste{display:none}}`;
  const MOBIL = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  // Eigener Zeitraum: bis 7 Tage auf eine Seite, sonst eine Seite je Kalenderwoche
  function abschnitte(von, bis) {
    const tageBis = (a, b) => Math.round((b - a) / 86400000) + 1;
    if (tageBis(von, bis) <= 7) return [{ start: von, anzahl: tageBis(von, bis) }];
    const result = [];
    for (let start = von; start <= bis; start = addDays(weekStart(start), 7)) {
      const sonntag = addDays(weekStart(start), 6);
      result.push({ start, anzahl: tageBis(start, sonntag < bis ? sonntag : bis) });
    }
    return result;
  }
  // Liefert eine Fehlermeldung oder '' (von/bis als JJJJ-MM-TT)
  function pruefeZeitraum(von, bis) {
    const a = new Date(`${von}T00:00:00`), b = new Date(`${bis}T00:00:00`);
    if (isNaN(a) || isNaN(b)) return 'Bitte Beginn und Ende auswählen.';
    if (b < a) return 'Das Ende darf nicht vor dem Beginn liegen.';
    if (b > addDays(a, 366)) return 'Bitte höchstens ein Jahr auswählen.';
    return '';
  }

  // modus: 'diese' | 'naechste' | 'zwei' | 'monat' | 'naechsterMonat' | 'eigener' (dann mit zeitraum { von, bis })
  function teile(rows, modus, heute = new Date(), ausrichtung = 'hoch', zeitraum = {}) {
    const quer = ausrichtung === 'quer';
    const montag = weekStart(heute);
    const fuss = `<footer>Stand: ${deDate(heute)} · Quelle: Hallenplan (frisiahallen-hallenplan.github.io/hallenplan) · Spiele sind gelb hervorgehoben</footer>`;
    let seiten = '', dateiname = '';
    if (modus === 'monat' || modus === 'naechsterMonat') {
      const erster = new Date(heute.getFullYear(), heute.getMonth() + (modus === 'monat' ? 0 : 1), 1);
      const letzter = new Date(erster.getFullYear(), erster.getMonth() + 1, 0);
      seiten = monatsSeite(termineImZeitraum(rows, erster, letzter), erster, fuss);
      dateiname = `Friesenhalle_${MONATE[erster.getMonth()]}_${erster.getFullYear()}`;
    } else if (modus === 'eigener') {
      const fehler = pruefeZeitraum(zeitraum.von, zeitraum.bis);
      if (fehler) throw new Error(fehler);
      const von = new Date(`${zeitraum.von}T00:00:00`), bis = new Date(`${zeitraum.bis}T00:00:00`);
      const liste = termineImZeitraum(rows, von, bis);
      seiten = abschnitte(von, bis).map(a => wochenSeite(liste, a.start, fuss, quer, a.anzahl)).join('');
      dateiname = `Friesenhalle_${zeitraum.von}_bis_${zeitraum.bis}`;
    } else {
      const wochen = modus === 'diese' ? [montag] : modus === 'naechste' ? [addDays(montag, 7)] : [montag, addDays(montag, 7)];
      seiten = wochen.map(m => wochenSeite(termineImZeitraum(rows, m, addDays(m, 6)), m, fuss, quer)).join('');
      dateiname = `Friesenhalle_KW${wochen.map(kalenderwoche).join('-')}`;
    }
    const format = quer || modus === 'monat' || modus === 'naechsterMonat' ? 'landscape' : 'portrait';
    return { dateiname, seiten, format };
  }
  function dokument(rows, modus, heute = new Date(), ausrichtung = 'hoch', zeitraum = {}) {
    const { dateiname, seiten, format } = teile(rows, modus, heute, ausrichtung, zeitraum);
    return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${dateiname}</title><style>${css(format)}</style></head><body>${seiten}</body></html>`;
  }

  function drucken(rows, modus, ausrichtung = 'hoch', zeitraum = {}) {
    // iOS-Safari druckt aus einem iframe die ganze Seite – auf Handy/Tablet zur eigenen Druckseite wechseln
    if (MOBIL) {
      const eigener = modus === 'eigener' ? { von: zeitraum.von, bis: zeitraum.bis } : {};
      location.href = `druck.html?${new URLSearchParams({ modus, format: ausrichtung, ...eigener })}`;
      return;
    }
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    frame.onload = () => {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      setTimeout(() => frame.remove(), 60000);
    };
    frame.srcdoc = dokument(rows, modus, new Date(), ausrichtung, zeitraum);
    document.body.append(frame);
  }

  window.friesenhallenDruck = { drucken, dokument, teile, termineImZeitraum, pruefeZeitraum, css: format => css(format) + LEISTE_CSS };
})();
