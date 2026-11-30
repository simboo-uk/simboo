// Reads an iSAMS "Timetable Manager" teacher timetable PDF (one page per week) into plain data.
// Result: { initials, name, weeks: { A: { Mon: { '1': cell, ... }, ... }, B: {...} }, times: { '1': '08:55', ... } }
// A cell is { entries: [{ title, room, mine }] }.

const DAY = /^(Mon|Tue|Wed|Thu|Fri|Sat)_([AB])$/;
const ROWLAB = /^(Period|Break|Long|Tea|Prep)$/;

export async function parseTimetablePdf(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data }).promise;
  const out = { initials: '', name: '', weeks: {}, times: {} };
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const tc = await page.getTextContent();
    const items = tc.items.filter(it => it.str && it.str.trim()).map(it => ({ s: it.str.trim(), x: it.transform[4], y: it.transform[5], w: it.width, cx: it.transform[4] + it.width / 2 }));
    if (!out.initials) {
      // the heading reads "RDM - Ruth Moore" (sometimes split into several items on one line)
      const head = items.find(it => /^[A-Z]{1,6}\s*-/.test(it.s));
      if (head) {
        const lineText = items.filter(it => Math.abs(it.y - head.y) < 1).sort((a, b) => a.x - b.x).map(it => it.s).join(' ');
        const m = lineText.match(/^([A-Z]{1,6})\s*-\s*(.*)$/);
        if (m) { out.initials = m[1]; out.name = m[2].replace(/\s+/g, ' ').trim(); }
      }
    }
    const cols = items.filter(it => DAY.test(it.s)).map(it => { const m = it.s.match(DAY); return { day: m[1], week: m[2], cx: it.cx, y: it.y }; });
    if (!cols.length) continue;
    const headY = Math.max(...cols.map(c => c.y));
    const left = items.filter(it => it.x < 85 && it.y < headY - 2);
    const starts = left.filter(it => ROWLAB.test(it.s)).map(it => ({ y: it.y, kind: it.s })).sort((a, b) => b.y - a.y);
    const rows = [];
    starts.forEach((st, i) => {
      if (st.kind !== 'Period') return;
      const below = left.filter(it => it.y < st.y - 1 && it.y > st.y - 30).sort((a, b) => b.y - a.y);
      const label = below[0] && below[0].s, time = below[1] && below[1].s;
      if (!label) return;
      rows.push({ label, time, top: st.y + 2, bottom: i + 1 < starts.length ? starts[i + 1].y + 2 : -1e9 });
      if (time && /^\d\d:\d\d$/.test(time)) out.times[label] = time;
    });
    for (const c of cols) { out.weeks[c.week] = out.weeks[c.week] || {}; out.weeks[c.week][c.day] = {}; }
    const content = items.filter(it => it.x >= 85 && it.y < headY - 2);
    for (const r of rows) {
      for (const c of cols) {
        const near = content.filter(it => it.y <= r.top && it.y > r.bottom && nearestCol(cols, it.cx) === c).sort((a, b) => b.y - a.y || a.x - b.x);
        // join items that sit on the same line
        const lines = [];
        for (const it of near) { const L = lines[lines.length - 1]; if (L && Math.abs(L.y - it.y) < 1) L.s += ' ' + it.s; else lines.push({ y: it.y, s: it.s }); }
        out.weeks[c.week][c.day][r.label] = { entries: toEntries(lines.map(l => l.s), out.initials) };
      }
    }
  }
  if (!out.initials || !Object.keys(out.weeks).length) throw new Error('This does not look like a Timetable Manager teacher timetable.');
  return out;
}

function nearestCol(cols, cx) { let best = null, d = 1e9; for (const c of cols) { const dd = Math.abs(c.cx - cx); if (dd < d) { d = dd; best = c; } } return best; }

function toEntries(L, init) {
  const out = [];
  for (let i = 0; i < L.length;) {
    const e = { title: L[i], room: '', mine: false }; i++;
    while (i < L.length && /^R_/.test(L[i])) i++;
    if (i < L.length && L[i] === init) { e.mine = true; i++; if (i < L.length && !isTitle(L[i])) { e.room = L[i]; i++; } }
    const prev = out[out.length - 1];
    if (prev && !prev.mine && !e.mine && prev.title === 'Academic' && e.title === 'Enrichment') prev.title = 'Academic Enrichment';
    else out.push(e);
  }
  return out;
}
// a room code is short (P2, LS4, FO, RE); a new entry starts with a subject code and a space
function isTitle(s) { return /\s/.test(s) || /^(MENTOR|MOON|Unavailable|XX|Academic)$/.test(s); }
