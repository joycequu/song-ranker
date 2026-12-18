(() => {
  const R = window.SongRanker;
  const STORE_KEY = 'songRankerData';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let tab = 'songs';
  let sortKey = 'rank';     // Songs tab: which column the list is sorted by
  let sortDir = 'asc';
  let aSortKey = 'rank', aSortDir = 'asc';   // Artists tab sort
  let reordering = false;
  let dragEl = null;
  let selectedArtist = null; // artist key while viewing one artist's songs
  let data = { songs: {}, order: { love: [], fine: [], dislike: [] } };
  let plays = { since: null, counts: {} };
  let nameOf = (a) => a.name;                            // how an artist is shown (your chosen name, or a Chinese spelling when known)

  const SETTINGS_KEY = 'songRankerSettings';
  const PLAYS_KEY = 'songRankerPlays';
  async function load() {
    const o = await chrome.storage.local.get([STORE_KEY, SETTINGS_KEY, PLAYS_KEY]);
    const snapshot = JSON.stringify({ data: o[STORE_KEY] || null, plays: o[PLAYS_KEY] || null });   // for the safety copy below
    plays = o[PLAYS_KEY] || { since: null, counts: {} };
    const d = o[STORE_KEY] || {};
    $('showBtn').checked = !(o[SETTINGS_KEY] && o[SETTINGS_KEY].hideButton);
    data = R.normalizeData(d);
    let dirty = false;                                   // drop leftover flags from the removed "tied songs" feature
    for (const id of Object.keys(data.songs)) if (data.songs[id] && 'tiedWithPrev' in data.songs[id]) { delete data.songs[id].tiedWithPrev; dirty = true; }
    if (dirty) save();
    // Tidy-up (see R.tidy). A copy of the previous data is kept first.
    const t = R.tidy(data, plays);
    if (t.changed) {
      await chrome.storage.local.set({ songRankerBackupBeforeTidy: { at: Date.now(), ...JSON.parse(snapshot) } });
      await save();
      await chrome.storage.local.set({ [PLAYS_KEY]: plays });
      tidyNote = `tidied: ${t.restored ? `${t.restored} missing songs restored, ` : ''}${t.retitled} titles cleaned, ${t.merged} duplicates merged, ${t.moved} play records re-attached`;
    }
    render();
  }
  let tidyNote = '';
  const save = () => chrome.storage.local.set({ [STORE_KEY]: data });

  const artistLine = (s) => (s.artists && s.artists.length ? s.artists.map(nameOf).join(', ') : 'Unknown artist');
  const shown = (name) => nameOf({ name });
  const bucketName = (b) => R.BUCKETS[b].label;
  const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
  const playsOf = (id) => (plays.counts[id] && plays.counts[id].n) || 0;
  const playsTip = (id) => {
    const e = plays.counts[id];
    return e ? `Last played ${new Date(e.last).toLocaleString()}` : 'No plays counted yet';
  };
  const fmtFull = (ts) => (ts ? new Date(ts).toLocaleString() : 'Unknown (ranked before dates were saved)');

  let addedWithin = 0;                                   // Songs tab filter: only songs added in the last N days (0 = all)
  let editing = false;                                   // Artists tab: edit mode (checkboxes to merge, pencils to rename)
  let editingArtist = null;                              // artist key whose name is being edited inline
  const picked = new Set();                              // artist keys ticked for merging
  const PENCIL = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M11 2.5l2.5 2.5L5.5 13 2 14l1-3.5z"/></svg>';
  // The artist's name, or (while editing) a small form to change how it is shown.
  const nameCell = (a) => (editingArtist === a.key
    ? `<span class="rename"><input id="renameInput" value="${esc(shown(a.name))}" autocomplete="off"><button class="act" data-rename="${esc(a.key)}">save</button><button class="act" data-canceledit>cancel</button></span>`
    : `${esc(shown(a.name))}${editing ? `<button class="iconbtn" data-edit="${esc(a.key)}" title="Change how this name is shown">${PENCIL}</button>` : ''}`);
  const podium = (rank) => (rank >= 1 && rank <= 3 ? ' top' + rank : '');

  function songRows() {
    const scores = R.computeScores(data.order);
    return Object.keys(scores)
      .map((id) => ({ id, ...data.songs[id], ...scores[id] }))
      .sort((a, b) => a.rank - b.rank);
  }

  function updateBar() {
    $('reorder').style.display = tab === 'songs' ? '' : 'none';
    $('reorder').textContent = reordering ? 'done' : 'reorder';
    $('reorder').classList.toggle('on', reordering);
    $('editArtists').style.display = tab === 'artists' ? '' : 'none';
    $('editArtists').textContent = editing ? 'done' : 'edit';
    $('editArtists').classList.toggle('on', editing);
    $('shareBtn').style.display = tab === 'recent' ? '' : 'none';
    $('addedFilter').style.display = tab === 'songs' && !reordering ? '' : 'none';
  }

  function setTab(t) {
    tab = t;
    try { localStorage.setItem('songRankerTab', t); } catch (e) { /* storage unavailable: just don't remember it */ }
    if (t !== 'songs') reordering = false;
    if (t !== 'artists') { editing = false; editingArtist = null; picked.clear(); }
    updateBar();
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x.dataset.tab === t));
  }

  function renderArtistDetail(artist, scores, total) {
    const rows = artist.songIds
      .map((id) => ({ id, ...data.songs[id], ...scores[id] }))
      .sort((a, b) => a.rank - b.rank);
    return `<div class="back" data-back>← All artists</div>
      <h2>${nameCell(artist)}</h2>
      <div class="sub">${artist.ranked ? `Artist #${artist.rank} · score ${artist.score.toFixed(2)} · ` : `Not ranked yet (needs ${R.MIN_ARTIST_SONGS} songs) · `}${artist.n} song${artist.n === 1 ? '' : 's'} ranked (average ${artist.avg.toFixed(2)})</div>
      <table style="margin-top:14px"><tr><th>#</th><th>Score</th><th>Song</th><th>Overall</th></tr>${rows
        .map((s, i) => `<tr><td class="n">${i + 1}</td><td class="s ${s.bucket}"><span>${s.score.toFixed(2)}</span></td>
          <td>${esc(s.title)}<div class="artist">${esc(artistLine(s))}</div></td>
          <td class="n" style="width:90px">#${s.rank} of ${total}</td></tr>`).join('')}</table>`;
  }

  function renderReorder(songs) {
    if (!songs.length) return '<div class="empty">Nothing ranked yet.</div>';
    const by = { love: [], fine: [], dislike: [] };
    songs.forEach((s) => by[s.bucket].push(s));
    const body = R.BUCKET_ORDER.map((b) => {
      const { label, lo, hi } = R.BUCKETS[b];
      const rows = by[b].map((s) => `<tr draggable="true" data-id="${esc(s.id)}"><td class="n">${s.rank}</td>
        <td class="s ${s.bucket}"><span>${s.score.toFixed(2)}</span></td>
        <td>${esc(s.title)}<div class="artist">${esc(artistLine(s))}</div></td><td class="n" style="text-align:right">⋮⋮</td></tr>`).join('');
      return `<tbody class="reorder" data-bucket="${b}"><tr class="sec"><td colspan="4">${esc(label)}<span>scores ${lo.toFixed(1)}–${hi.toFixed(1)}</span></td></tr>${rows}
        <tr class="ph"><td colspan="4">Drop songs here</td></tr></tbody>`;
    }).join('');
    return `<p class="hint">Drag songs to reorder. Dropping one into a different section changes how you rated it. Changes save automatically.</p>
      <table>${body}</table>`;
  }

  // The last 30 days as a short log: a summary, not a list of everything played.
  const DAY_MS = 864e5;
  // Artist scores also weigh how long you've listened to each song (all time).
  const artistScoresNow = (scores) => R.artistScores(data.songs, scores, data.aliases, undefined, undefined, R.listenedBySong(plays, 0, Infinity));
  let selDay = null;                                    // Listening: start of the day clicked in the calendar
  let recentView = 'last7';                             // 'last30', a month ('2026-11'), 'last12', or a year ('y2026')
  const midnight = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  // What the dropdown offers, newest first within each group. Months appear once plays span more than one month;
  // years and "last 12 months" as soon as there are plays with dates.
  function periodChoices(now) {
    let first = Infinity;
    for (const e of Object.values(plays.counts)) for (const t of e.log || []) if (t < first) first = t;
    if (!isFinite(first)) return [];
    const f = new Date(first), n = new Date(now);
    const out = [{ key: 'last7', label: 'last 7 days', long: 'the last 7 days', start: midnight(now - 6 * DAY_MS), end: now + 1 },
      { key: 'last30', label: 'last 30 days', long: 'the last 30 days', start: midnight(now - 29 * DAY_MS), end: now + 1 }];
    const months = [];
    for (let d = new Date(f.getFullYear(), f.getMonth(), 1); d.getTime() <= now; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      const label = d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      months.push({ key: `${d.getFullYear()}-${d.getMonth() + 1}`, label, long: label, start: d.getTime(), end: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() });
    }
    if (months.length > 1) out.push(...months.reverse());
    out.push({ key: 'last12', label: 'last 12 months', long: 'the last 12 months', start: new Date(n.getFullYear(), n.getMonth() - 11, 1).getTime(), end: now + 1 });
    for (let y = n.getFullYear(); y >= f.getFullYear(); y--)
      out.push({ key: 'y' + y, label: String(y), long: String(y), start: new Date(y, 0, 1).getTime(), end: new Date(y + 1, 0, 1).getTime() });
    return out;
  }

  // The period being looked at on Listening and New. Returns the window, its length in days and the ‹ dropdown › control.
  function periodInfo(now) {
    const choices = periodChoices(now);
    let cur = choices.find((c) => c.key === recentView);
    if (!cur) { recentView = 'last7'; cur = choices.find((c) => c.key === 'last7') || { key: 'last7', label: 'last 7 days', long: 'the last 7 days', start: midnight(now - 6 * DAY_MS), end: now + 1 }; }
    const w = { start: cur.start, end: cur.end, label: cur.long, name: cur.label };
    const days = Math.round((w.end - w.start) / DAY_MS) || 30;
    // The arrows step to the previous / next month, or the previous / next year. They do nothing on "last 30 days" or
    // "last 12 months" (those are always relative to today); use the dropdown to switch kind.
    const kind = (k) => (/^\d{4}-\d+$/.test(k) ? 'month' : /^y\d{4}$/.test(k) ? 'year' : null);
    const idx = choices.findIndex((c) => c.key === recentView), same = choices.map((c, i) => (kind(c.key) === kind(recentView) ? i : -1)).filter((i) => i >= 0);
    const older = kind(recentView) ? choices[same.find((i) => i > idx)] : null, newer = kind(recentView) ? choices[[...same].reverse().find((i) => i < idx)] : null;
    const nav = choices.length ? `<div class="monthnav"><button class="act" ${older ? `data-navto="${esc(older.key)}"` : 'disabled'} title="${older ? esc(older.label) : 'Earlier'}">‹</button>
      <select id="viewSel">${choices.map((c) => `<option value="${esc(c.key)}"${c.key === recentView ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
      <button class="act" ${newer ? `data-navto="${esc(newer.key)}"` : 'disabled'} title="${newer ? esc(newer.label) : 'Later'}">›</button></div>` : '';
    return { w, days, nav };
  }
    const fmtDur = (sec) => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} m` : `${m} m`; };

  // Songs played in the period, most played first (ties: the one you rank higher), with title, artists and your rank/score.
  function periodSongs(scores, w) {
    const meta = plays.meta || {};
    const songs = R.playsBetween(plays, w.start, w.end).map((r) => {
      const s = data.songs[r.id], m = meta[r.id], sc = scores[r.id];
      const names = s ? (s.artists || []).map((a) => a.name) : (m && m.artists) || [];
      return { ...r, title: s ? s.title : m && m.title, names, artistsText: names.map(shown).join(', ') || 'Unknown artist', rank: sc ? sc.rank : null, score: sc ? sc.score : null };
    }).filter((r) => r.title);
    songs.sort((a, b) => b.n - a.n || (a.rank ?? 1e9) - (b.rank ?? 1e9) || b.last - a.last);
    return songs;
  }
  // Plays per artist (same name matching as the artist ranking): Map(key -> { name, n }).
  function artistTotals(songs, secsById = {}) {
    const arts = new Map();
    for (const r of songs) for (const n of r.names) {
      const k = R.artistKey({ name: n }, data.aliases), e = arts.get(k) || { name: shown(n), n: 0, secs: 0 };
      e.n += r.n; e.secs += secsById[r.id] || 0; arts.set(k, e);
    }
    return arts;
  }

  // All-time listening seconds per artist key (ranked or not), same counting rule as the Listening tab.
  function artistListenTime() {
    const out = new Map(), meta = plays.meta || {};
    for (const [id, secs] of Object.entries(R.listenedBySong(plays, 0, Infinity))) {
      const sg = data.songs[id], names = sg ? (sg.artists || []).map((a) => a.name) : (meta[id] && meta[id].artists) || [];
      for (const k of new Set(names.map((n) => R.artistKey({ name: n }, data.aliases)))) out.set(k, (out.get(k) || 0) + secs);
    }
    return out;
  }

  function renderRecent(scores) {
    const now = Date.now();
    const { w, days, nav } = periodInfo(now);
    const periodAll = periodSongs(scores, w);
    // Clicking a day in the calendar scopes the stats (not the calendar itself) to that day.
    const dayEnd = selDay === null ? 0 : new Date(new Date(selDay).getFullYear(), new Date(selDay).getMonth(), new Date(selDay).getDate() + 1).getTime();
    const oneDay = days <= 40 && selDay !== null && selDay >= w.start && selDay < w.end;
    const sw = oneDay ? { start: selDay, end: dayEnd } : w;
    const songs = periodAll;
    const since = plays.logSince ? new Date(plays.logSince).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : null;
    if (!periodAll.length) {
      return `${nav}<div class="empty">Nothing played in ${esc(w.label)} yet.<br>A play counts after 30 seconds of listening${since ? `, and dates are recorded from ${esc(since)}` : ''}.</div>`;
    }
    const total = songs.reduce((t, r) => t + r.n, 0), top = songs[0];
    const listenSecs = R.listenedBetween(plays, w.start, w.end);
    const totalRanked = Object.keys(scores).length;

    // artists by plays (same name matching as the artist ranking)
    const arts = artistTotals(songs, R.listenedBySong(plays, w.start, w.end));
    const val = (a) => a.n;
    const artRank = new Map(artistScoresNow(scores).filter((a) => a.ranked).map((a) => [a.key, a.rank]));
    const topArtists = [...arts.entries()].sort((a, b) => val(b[1]) - val(a[1]) || b[1].n - a[1].n).slice(0, 12);

    // plays per day, and per part of the day
    const startDay = new Date(w.start);
    const perDay = new Array(days).fill(0), daySongs = Array.from({ length: days }, () => new Set());
    const parts = { morning: 0, afternoon: 0, evening: 0, night: 0 };
    for (const [id, e] of Object.entries(plays.counts)) for (const t of e.log || []) {
      const d = Math.round((midnight(t) - w.start) / DAY_MS);
      if (d < 0 || d >= days) continue;
      perDay[d]++; daySongs[d].add(id);
      if (t < sw.start || t >= sw.end) continue;
      const h = new Date(t).getHours();
      parts[h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 22 ? 'evening' : 'night']++;
    }
    const maxDay = Math.max(...perDay), busiest = perDay.indexOf(maxDay), activeDays = perDay.filter(Boolean).length;
    const dayLabel = (d) => new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const peak = Object.entries(parts).sort((a, b) => b[1] - a[1])[0][0];
    const peakLine = { morning: 'a morning listener', afternoon: 'an afternoon listener', evening: 'an evening listener', night: 'a night owl' }[peak];

    const facts = [];
    const onRepeat = songs.filter((r) => r.rank && r.n >= 3).sort((a, b) => b.rank - a.rank)[0];
    if (onRepeat && onRepeat.rank > totalRanked / 2) facts.push(`on repeat but ranked low: <b>${esc(onRepeat.title)}</b> (${onRepeat.n} plays, #${onRepeat.rank})`);
    const playedIds = new Set(songs.map((r) => r.id));
    const neglected = Object.entries(scores).filter(([id]) => !playedIds.has(id)).sort((a, b) => a[1].rank - b[1].rank)[0];
    if (neglected && neglected[1].rank <= 10 && data.songs[neglected[0]]) facts.push(`a favourite you skipped: <b>${esc(data.songs[neglected[0]].title)}</b> (#${neglected[1].rank}) wasn't played at all`);
    const unranked = songs.filter((r) => !r.rank);
    if (unranked.length) facts.push(`<b>${unranked.length}</b> song${unranked.length === 1 ? '' : 's'} you played ${unranked.length === 1 ? "isn't" : "aren't"} ranked yet, most played: <b>${esc(unranked[0].title)}</b> (${unranked[0].n}×)`);

    const tint = ['c1', 'c2', 'c3'];
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    const list = songs.slice(0, 5).map((r, i) => `<li><i class="${i < 3 ? 'top' + (i + 1) : ''}">${i + 1}</i><span>${esc(r.title)}<small>${esc(r.artistsText)}</small></span>
        <em>${r.n}×<small>${r.rank ? `#${r.rank} · ${r.score.toFixed(2)}` : 'not ranked'}</small></em></li>`).join('');
    const maxArt = topArtists.length ? val(topArtists[0][1]) || 1 : 1;
    const cloud = topArtists.map(([k, a], i) => {                // names sized by plays; there's no artist artwork to show
      const px = 13 + Math.sqrt(val(a) / maxArt) * 19;
      return `<span class="nm ${tint[i % 3]}" style="font-size:${px.toFixed(1)}px" title="${esc(a.name)}: ${plural(a.n, 'play')}${a.secs ? `, ${fmtDur(a.secs)}` : ''}${artRank.has(k) ? `, artist #${artRank.get(k)}` : ''}">${esc(a.name)}<sup>${a.n}</sup></span>`;
    }).join('');
    const long = days > 40;                                     // a year: show the months instead of every day
    const monthCells = [];
    if (long) {
      const m0 = new Date(w.start), perM = new Map();
      for (const [id, e] of Object.entries(plays.counts)) for (const t of e.log || []) {
        if (t < w.start || t >= w.end) continue;
        const d = new Date(t), k = (d.getFullYear() - m0.getFullYear()) * 12 + d.getMonth() - m0.getMonth(), c = perM.get(k) || { plays: 0, songs: new Set() };
        c.plays++; c.songs.add(id); perM.set(k, c);
      }
      const nMonths = (new Date(w.end - 1).getFullYear() - m0.getFullYear()) * 12 + new Date(w.end - 1).getMonth() - m0.getMonth() + 1;
      const maxM = Math.max(1, ...[...perM.values()].map((c) => c.plays));
      for (let k = 0; k < nMonths; k++) {
        const d = new Date(m0.getFullYear(), m0.getMonth() + k, 1), c = perM.get(k) || { plays: 0, songs: new Set() };
        monthCells.push({ label: d.toLocaleDateString(undefined, { month: 'short' }), full: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }), plays: c.plays, songs: c.songs.size, l: c.plays ? 0.25 + 0.75 * c.plays / maxM : 0 });
      }
    }
    const busiestMonth = monthCells.slice().sort((a, b) => b.plays - a.plays)[0];
    const lead = startDay.getDay();                             // blank cells so columns line up with weekdays
    const cells = '<i class="blank"></i>'.repeat(lead) + perDay.map((c, d) => {
      const n = daySongs[d].size;
      const tip = c ? `${dayLabel(d)}: ${plural(n, 'song')}${c !== n ? ` (${plural(c, 'play')})` : ''}` : `${dayLabel(d)}: nothing played`;
      const ds = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate() + d).getTime();
      return `<i class="cell${selDay === ds ? ' sel' : ''}" data-day="${ds}" style="--l:${c ? (0.25 + 0.75 * c / maxDay).toFixed(2) : 0}" title="${esc(tip)}"></i>`;
    }).join('');
    const partsRow = Object.entries(parts).map(([k, n]) =>
      `<div class="part ${k === peak ? 'peak' : ''}"><b>${n}</b><span>${k}</span></div>`).join('');

    return `<div class="log">
      ${nav}
      <div class="tally">
        <span><b>${total}</b> plays</span><span><b>${songs.length}</b> songs</span>
        <span><b>${arts.size}</b> artists</span><span><b>${activeDays}</b> days</span>
        <span><b>${fmtDur(listenSecs)}</b> listening</span>
      </div>

      <h3>most played</h3>
      <div class="mp">
        <div class="record"><span></span></div>
        <ol>${list}</ol>
      </div>

      <h3>artists</h3>
      <div class="cloud">${cloud}</div>

      <div class="duo">
        ${long
          ? `<div><h3>the year <small>busiest month: ${esc(busiestMonth ? busiestMonth.full : '')}, ${plural(busiestMonth ? busiestMonth.songs : 0, 'song')}</small></h3>
              <div class="year">${monthCells.map((m) => `<div class="mcell" style="--l:${m.l.toFixed(2)}" title="${esc(m.full)}: ${plural(m.songs, 'song')}${m.plays !== m.songs ? ` (${plural(m.plays, 'play')})` : ''}"><span>${esc(m.label)}</span><b>${m.plays || ''}</b></div>`).join('')}</div></div>`
          : `<div><h3>${days <= 8 ? 'the week' : 'the month'} <small>busiest day: ${esc(dayLabel(busiest))}, ${plural(daySongs[busiest].size, 'song')}</small></h3>
          <div class="week"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span>${cells}</div></div>`}
        <div><h3>time of day <small>${oneDay ? esc(new Date(selDay).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })) + ' · ' : ''}${esc(peakLine)}</small></h3><div class="parts">${partsRow}</div></div>
      </div>

      ${facts.length ? `<h3>notes</h3><ul class="facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>` : ''}
    </div>`;
  }

  // When two or more artists are ticked: offer to merge them into the one with the most songs.
  function mergeBar(rows) {
    const sel = rows.filter((a) => picked.has(a.key));
    if (sel.length < 2) return '';
    const keep = sel.slice().sort((a, b) => b.n - a.n || (a.rank ?? 1e9) - (b.rank ?? 1e9))[0];
    return `<div class="mergebar"><b>${sel.length}</b> selected <button class="act on" data-mergepicked="${esc(keep.key)}">merge into “${esc(shown(keep.name))}”</button><button class="act" data-clearpicked>clear</button></div>`;
  }

  function setArtistName(key, value) {
    const v = value.trim();
    if (v) data.names[key] = v; else delete data.names[key];
  }

  async function mergeInto(from, to) {                   // fold artist `from` into `to`, plus any songs that became duplicates
    const folded = R.mergeArtists(data, from, to);
    const p = (await chrome.storage.local.get(PLAYS_KEY))[PLAYS_KEY];
    if (p) {                                              // songs that became duplicates: add their plays together
      for (const [oldId, keep] of Object.entries(folded)) R.mergePlayEntries(p, oldId, keep);
      await chrome.storage.local.set({ [PLAYS_KEY]: p });
    }
    await save();
  }
  const artistName = (k) => shown((artistScoresNow(R.computeScores(data.order)).find((a) => a.key === k) || {}).name || k);

  // ---------- the shareable wrap: one image card for the period, drawn on a canvas (nothing leaves your computer) ----------
  const palette = () => { const cs = getComputedStyle(document.documentElement), v = (n) => cs.getPropertyValue(n).trim();
    return { bg: v('--bg'), soft: v('--soft'), line: v('--line'), ink: v('--ink'), muted: v('--muted'), c: [v('--c1'), v('--c2'), v('--c3')] }; };

  function buildWrap(scores) {
    const now = Date.now(), { w, days } = periodInfo(now);
    const songs = periodSongs(scores, w);
    if (!songs.length) return null;
    const arts = artistTotals(songs), plural = (n, x) => `${n} ${x}${n === 1 ? '' : 's'}`;
    const perDay = new Array(days).fill(0), daySongs = Array.from({ length: days }, () => new Set()), parts = { morning: 0, afternoon: 0, evening: 0, night: 0 };
    for (const [id, e] of Object.entries(plays.counts)) for (const t of e.log || []) {
      const d = Math.round((midnight(t) - w.start) / DAY_MS);
      if (d < 0 || d >= days) continue;
      perDay[d]++; daySongs[d].add(id);
      const h = new Date(t).getHours();
      parts[h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 17 ? 'afternoon' : h >= 17 && h < 22 ? 'evening' : 'night']++;
    }
    const busy = perDay.indexOf(Math.max(...perDay)), peak = Object.entries(parts).sort((a, b) => b[1] - a[1])[0][0];
    const fmt = (t, withYear) => new Date(t).toLocaleDateString(undefined, withYear ? { month: 'short', day: 'numeric', year: 'numeric' } : { month: 'short', day: 'numeric' });
    const added = Object.values(data.songs).filter((s) => { const t = s.addedAt || s.rankedAt || 0; return t >= w.start && t < w.end; })
      .map((s) => ({ ...s, ...scores[s.id] })).filter((s) => s.score != null).sort((a, b) => b.score - a.score);
    const worst = songs.filter((r) => r.rank).sort((a, b) => a.score - b.score).slice(0, 2);     // the lowest-scored songs you played
    return {
      title: `my ${w.name}`, range: `${fmt(w.start, days > 40)} – ${fmt(Math.min(w.end - 1, now), days > 40)}`,
      plays: songs.reduce((t, r) => t + r.n, 0), songCount: songs.length, artistCount: arts.size, listen: fmtDur(R.listenedBetween(plays, w.start, w.end)),
      repeats: songs.slice(0, 3), rated: songs.filter((r) => r.rank).sort((a, b) => b.score - a.score).slice(0, 2), topArtists: [...arts.values()].sort((a, b) => b.n - a.n).slice(0, 3),
      added: { count: added.length, best: added[0] || null },
      busiest: `${new Date(new Date(w.start).getFullYear(), new Date(w.start).getMonth(), new Date(w.start).getDate() + busy).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${plural(daySongs[busy].size, 'song')}`,
      peakLine: { morning: 'a morning listener', afternoon: 'an afternoon listener', evening: 'an evening listener', night: 'a night owl' }[peak],
      worst,
    };
  }

  function drawWrap(canvas, a) {
    const W = 1080, H = 1920, P = 84, pal = palette(), ctx = canvas.getContext('2d');
    canvas.width = W; canvas.height = H;
    const font = (wt, px) => `${wt} ${px}px system-ui, -apple-system, "Segoe UI", "PingFang SC", "Noto Sans CJK SC", sans-serif`;
    const text = (t, x, y, px, wt, col, align = 'left', max = W - 2 * P) => {         // one line, shortened with … if too wide
      ctx.font = font(wt, px); ctx.fillStyle = col; ctx.textAlign = align;
      let u = String(t); while (u.length > 1 && ctx.measureText(u).width > max) u = u.slice(0, -1);
      ctx.fillText(u === String(t) ? u : u + '…', x, y); ctx.textAlign = 'left';
    };
    const label = (t, x, y, col = pal.muted) => text(t.toUpperCase().split('').join(String.fromCharCode(8202)), x, y, 24, 600, col);
    ctx.fillStyle = pal.bg; ctx.fillRect(0, 0, W, H);

    text('songs & stats', P, 120, 30, 600, pal.muted);
    text(a.title, P, 215, 92, 800, pal.ink);
    text(a.range, P, 268, 30, 400, pal.muted);

    const stats = [[a.plays, 'plays, repeats included', pal.c[0]], [a.songCount, 'different songs', pal.c[1]], [a.artistCount, 'artists', pal.c[2]], [a.listen, 'listening time', pal.ink]];
    stats.forEach(([n, l, col], i) => {
      const x = P + (i % 2) * 470, y = 395 + Math.floor(i / 2) * 200;
      text(n, x, y, 104, 800, col, 'left', 440); text(l, x, y + 46, 30, 400, pal.muted, 'left', 440);
    });
    ctx.fillStyle = pal.line; ctx.fillRect(P, 705, W - 2 * P, 3);

    // a small list of songs: title with the artist under it, and a figure on the right
    const rows = (list, y0, step, right, { numbered = false, col = pal.ink } = {}) => list.forEach((r, i) => {
      const y = y0 + i * step, x = numbered ? P + 62 : P;
      if (numbered) text(String(i + 1), P, y, 38, 800, i < 3 ? pal.c[i] : pal.muted);
      text(r.title, x, y, 40, 600, pal.ink, 'left', 700 - (numbered ? 62 : 0)); text(r.artistsText, x, y + 33, 26, 400, pal.muted, 'left', 700 - (numbered ? 62 : 0));
      text(right(r), W - P, y, 40, 700, col, 'right', 200);
    });
    label('on repeat', P, 770);
    rows(a.repeats, 840, 86, (r) => `${r.n}×`, { numbered: true });

    label('top artists', P, 1115);
    {                                                    // like the page: names in different colours, sized by plays, with the count raised after each
      const max = a.topArtists[0] ? a.topArtists[0].n : 1, gap = 44, avail = W - 2 * P;
      const items = a.topArtists.map((x, i) => ({ x, px: 36 + 22 * Math.sqrt(x.n / max), col: pal.c[i % 3] }));
      const width = (k) => items.reduce((t, it) => { ctx.font = font(700, it.px * k); const nw = ctx.measureText(it.x.name).width; ctx.font = font(500, it.px * k * 0.46); return t + nw + 6 + ctx.measureText(String(it.x.n)).width + gap; }, -gap);
      const k = Math.min(1, avail / width(1));           // shrink everything together if three long names don't fit
      let cx = P;
      for (const it of items) {
        const px = it.px * k; ctx.font = font(700, px); ctx.fillStyle = it.col; ctx.textAlign = 'left';
        ctx.fillText(it.x.name, cx, 1194); cx += ctx.measureText(it.x.name).width + 6;
        ctx.font = font(500, px * 0.46); ctx.fillStyle = pal.muted;
        ctx.fillText(String(it.x.n), cx, 1194 - px * 0.5); cx += ctx.measureText(String(it.x.n)).width + gap;
      }
    }

    const col2 = P + 470;
    label('new', P, 1250);
    text(a.added.count ? `${a.added.count} song${a.added.count === 1 ? '' : 's'} added` : 'nothing new', P, 1297, 34, 600, pal.ink, 'left', 440);
    if (a.added.best) text(`best: ${a.added.best.title} ${a.added.best.score.toFixed(1)}`, P, 1337, 26, 400, pal.muted, 'left', 440);
    label('busiest day', col2, 1250);
    text(a.busiest, col2, 1297, 34, 600, pal.ink, 'left', 440); text(a.peakLine, col2, 1337, 26, 400, pal.muted, 'left', 440);

    ctx.fillStyle = pal.line; ctx.fillRect(P, 1382, W - 2 * P, 3);
    // the two ends of your ranking, in the same style: best and worst of what you played
    label('top rated', P, 1432, pal.c[0]);
    rows(a.rated, 1502, 82, (r) => r.score.toFixed(1), { col: pal.c[0] });
    if (a.worst.length) {
      label('bottom of the barrel', P, 1677, pal.c[1]);
      rows(a.worst, 1747, 82, (r) => r.score.toFixed(1), { col: pal.c[1] });
    }
  }

  function render() {
    if ($('nameMode')) $('nameMode').textContent = (data.prefs || {}).names === 'as-saved' ? 'names: as saved' : 'names: native';
    nameOf = R.nameResolver(data);
    const q = $('q').value.trim().toLowerCase();
    const songs = songRows();
    const scores = R.computeScores(data.order);
    const artists = artistScoresNow(scores);
    $('summary').innerHTML = `<b>${songs.length}</b> songs · <b>${artists.length}</b> artists · local only${tidyNote ? ' · ' + tidyNote : ''}`;
    const out = $('out');
    $('q').style.visibility = (tab === 'artists' && selectedArtist) || tab === 'recent' || reordering ? 'hidden' : 'visible';
    updateBar();

    if (tab === 'songs' && reordering) { out.innerHTML = renderReorder(songs); return; }

    if (tab === 'songs') {
      const since = addedWithin ? Date.now() - addedWithin * DAY_MS : 0;
      const rows = songs.filter((s) => (!q || (s.title + ' ' + artistLine(s)).toLowerCase().includes(q)) && (!since || (s.addedAt || s.rankedAt || 0) >= since));
      const value = {
        rank: (s) => s.rank, score: (s) => s.score, plays: (s) => playsOf(s.id), date: (s) => s.rankedAt || 0,
        title: (s) => s.title.toLowerCase(), artist: (s) => artistLine(s).toLowerCase(),
      }[sortKey];
      rows.sort((a, b) => {
        const x = value(a), y = value(b);
        let c = typeof x === 'string' ? x.localeCompare(y) : x - y;
        if (sortDir === 'desc') c = -c;
        return c || a.rank - b.rank;                      // ties always fall back to your ranking order
      });
      const head = (key, label, tip) =>
        `<th class="sortable${sortKey === key ? ' sorted' : ''}" data-sort="${key}"${tip ? ` title="${esc(tip)}"` : ''}>${label}${sortKey === key ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ''}</th>`;
      const playsTip2 = `A play counts after 30 seconds of listening. Counting started ${plays.since ? new Date(plays.since).toLocaleDateString() : 'when you next play a song'}; earlier plays aren't included.`;
      out.innerHTML = rows.length
        ? `<table><tr>${head('rank', '#')}${head('score', 'Score')}${head('title', 'Song')}${head('artist', 'Artist')}${head('plays', 'Plays', playsTip2)}${head('date', 'Last ranked')}<th></th></tr>${rows
            .map((s) => `<tr><td class="n${podium(s.rank)}">${s.rank}</td><td class="s ${s.bucket}"><span>${s.score.toFixed(2)}</span></td>
              <td>${esc(s.title)}</td>
              <td class="artistcol">${esc(artistLine(s))}</td>
              <td class="plays" title="${esc(playsTip(s.id))}">${playsOf(s.id) || '—'}</td>
              <td class="date" title="${esc(fmtFull(s.rankedAt))}">${esc(fmtDate(s.rankedAt))}</td>
              <td><button class="x" data-del="${esc(s.id)}" title="Remove">✕</button></td></tr>`).join('')}</table>`
        : `<div class="empty">${songs.length ? (addedWithin && !q ? `No songs added in the last ${addedWithin} days.` : 'No matches.') : 'Nothing ranked yet. Play a song on Spotify or YouTube Music and click “Rank”.'}</div>`;
      return;
    }

    if (tab === 'recent') { out.innerHTML = renderRecent(scores); return; }

    if (selectedArtist) {
      const artist = artists.find((a) => a.key === selectedArtist);
      if (artist) { out.innerHTML = renderArtistDetail(artist, scores, songs.length); return; }
      selectedArtist = null; // artist no longer exists (songs removed)
      $('q').style.visibility = 'visible';
    }

    const listenT = artistListenTime();
    const rows = artists.filter((a) => !q || (a.name + ' ' + shown(a.name)).toLowerCase().includes(q));
    if (aSortKey !== 'rank' || aSortDir !== 'asc') {      // default order is the ranking (ranked artists first, then by songs)
      const val = { rank: (a) => (a.ranked ? a.rank : null), score: (a) => (a.ranked ? a.score : null), name: (a) => shown(a.name).toLowerCase(),
        n: (a) => a.n, time: (a) => listenT.get(a.key) || 0 }[aSortKey];
      const dir = aSortDir === 'asc' ? 1 : -1;
      rows.sort((x, y) => {
        const a = val(x), b = val(y);
        if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;   // unranked always last
        return (a < b ? -1 : a > b ? 1 : 0) * dir || x.n - y.n;
      });
    }
    const ath = (key, label) => `<th class="sortable${aSortKey === key ? ' sorted' : ''}" data-asort="${key}">${label}${aSortKey === key ? (aSortDir === 'asc' ? ' ▲' : ' ▼') : ''}</th>`;
    out.innerHTML = rows.length
      ? `<p class="hint">Artists need ${R.MIN_ARTIST_SONGS} ranked songs to get a rank. ${editing ? 'Tick two or more to merge them (e.g. 周杰倫 and Jay Chou), or click a pencil to rename.' : 'Press edit to rename an artist or merge duplicates.'}</p>
        ${editing ? mergeBar(rows) : ''}<table><tr>${editing ? '<th></th>' : ''}${ath('rank', '#')}${ath('score', 'Score')}${ath('name', 'Artist')}${ath('n', 'Songs ranked')}${ath('time', 'Listened')}</tr>${rows
          .map((a) => {
            const top = a.songIds.slice().sort((x, y) => scores[x].rank - scores[y].rank)[0];
            return `<tr class="click" data-artist="${esc(a.key)}">${editing ? `<td class="pick"><input type="checkbox" data-pick="${esc(a.key)}"${picked.has(a.key) ? ' checked' : ''} title="Select to merge"></td>` : ''}<td class="n${a.ranked ? podium(a.rank) : ''}">${a.ranked ? a.rank : '-'}</td><td class="s"><span>${a.ranked ? a.score.toFixed(2) : '-'}</span></td>
              <td>${nameCell(a)}<div class="artist">top: ${esc(data.songs[top].title)}</div></td>
              <td>${a.n} <span class="artist">(avg ${a.avg.toFixed(2)})</span></td>
              <td class="n" style="white-space:nowrap">${listenT.get(a.key) ? fmtDur(listenT.get(a.key)) : '-'}</td></tr>`;
          }).join('')}</table>`
      : `<div class="empty">${q ? 'No matches.' : 'Artists show up here once you rank songs.'}</div>`;
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const csvCell = (v) => '"' + String(v).replace(/"/g, '""') + '"';

  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    selectedArtist = null; editingArtist = null; picked.clear(); // switching tabs always returns to the list
    setTab(b.dataset.tab);
    render();
  }));
  $('q').addEventListener('input', render);

  $('out').addEventListener('click', async (e) => {
    const ath = e.target.closest('th[data-asort]');
    if (ath) {
      const key = ath.dataset.asort;
      if (aSortKey === key) aSortDir = aSortDir === 'asc' ? 'desc' : 'asc';
      else { aSortKey = key; aSortDir = ['score', 'n', 'time'].includes(key) ? 'desc' : 'asc'; }
      render(); return;
    }
    const sth = e.target.closest('th[data-sort]');
    if (sth) {                                            // click a column heading to sort; click again to flip
      const key = sth.dataset.sort;
      if (sortKey === key) sortDir = sortDir === 'asc' ? 'desc' : 'asc';
      else { sortKey = key; sortDir = ['score', 'plays', 'date'].includes(key) ? 'desc' : 'asc'; }  // best / most / newest first
      render();
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const id = del.dataset.del;
      const s = data.songs[id];
      if (!confirm(`Remove “${s ? s.title : id}” from your rankings?`)) return;
      for (const b of R.BUCKET_ORDER) data.order[b] = data.order[b].filter((x) => x !== id);
      if (s && plays.counts[id]) {                        // keep its plays: they stay listed as an unranked song
        plays.meta = plays.meta || {};
        plays.meta[id] = { title: s.title, artists: (s.artists || []).map((a) => a.name) };
        await chrome.storage.local.set({ [PLAYS_KEY]: plays });
      }
      delete data.songs[id];
      for (const k of Object.keys(data.sources)) if (data.sources[k] === id) delete data.sources[k];
      for (const k of Object.keys(data.songAliases)) if (data.songAliases[k] === id) delete data.songAliases[k];
      await save(); render();
      return;
    }
    const rn = e.target.closest('[data-rename]');          // set how one artist is shown (blank = back to automatic)
    if (rn) { setArtistName(rn.dataset.rename, $('renameInput').value); editingArtist = null; await save(); render(); return; }
    const dc = e.target.closest('[data-day]');
    if (dc) { const t = Number(dc.dataset.day); selDay = selDay === t ? null : t; render(); return; }
    const nv = e.target.closest('[data-navto]');
    if (nv && !nv.disabled) { recentView = nv.dataset.navto; selDay = null; render(); return; }
    const pk = e.target.closest('[data-pick]');            // tick an artist for merging (don't open the artist)
    if (pk) { const st = $('out').scrollTop; if (pk.checked) picked.add(pk.dataset.pick); else picked.delete(pk.dataset.pick); render(); $('out').scrollTop = st; return; }
    if (e.target.closest('[data-clearpicked]')) { picked.clear(); render(); return; }
    const mp = e.target.closest('[data-mergepicked]');
    if (mp) {
      const all = artistScoresNow(R.computeScores(data.order));
      const keep = mp.dataset.mergepicked, others = [...picked].filter((k) => k !== keep);
      if (!confirm(`Count every selected artist's songs as “${artistName(keep)}”?`)) return;
      for (const k of others) if (all.some((a) => a.key === k)) await mergeInto(k, keep);
      picked.clear(); render();
      return;
    }
    const ed = e.target.closest('[data-edit]');            // pencil: edit the name in place
    if (ed) { editingArtist = ed.dataset.edit; render(); const i = $('renameInput'); if (i) { i.focus(); i.select(); } return; }
    if (e.target.closest('[data-canceledit]')) { editingArtist = null; render(); return; }
    if (e.target.closest('#renameInput')) return;
    if (e.target.closest('[data-back]')) { selectedArtist = null; render(); return; }
    const art = e.target.closest('[data-artist]');
    if (art) { selectedArtist = art.dataset.artist; setTab('artists'); render(); window.scrollTo(0, 0); }
  });

  $('out').addEventListener('keydown', (e) => {
    if (e.target.id !== 'renameInput') return;
    if (e.key === 'Enter') e.target.parentNode.querySelector('[data-rename]').click();
    else if (e.key === 'Escape') { editingArtist = null; render(); }
  });
  $('out').addEventListener('change', (e) => { if (e.target.id === 'viewSel') { recentView = e.target.value; selDay = null; render(); } });

  $('showBtn').addEventListener('change', (e) =>
    chrome.storage.local.set({ [SETTINGS_KEY]: { hideButton: !e.target.checked } }));

  const THEMES = ['auto', 'light', 'dark'];
  const themeLabel = { auto: 'theme: auto', light: 'theme: light', dark: 'theme: dark' };
  let theme = localStorage.getItem('songRankerTheme');
  if (!THEMES.includes(theme)) theme = 'auto';
  $('theme').textContent = themeLabel[theme];
  $('theme').addEventListener('click', () => {            // auto -> light -> dark
    theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    if (theme === 'auto') { localStorage.removeItem('songRankerTheme'); delete document.documentElement.dataset.theme; }
    else { localStorage.setItem('songRankerTheme', theme); document.documentElement.dataset.theme = theme; }
    $('theme').textContent = themeLabel[theme];
  });

  $('nameMode').addEventListener('click', async () => {
    data.prefs.names = data.prefs.names === 'as-saved' ? 'native' : 'as-saved';
    await save(); render();
  });

  document.addEventListener('click', (e) => {            // close the data menu after choosing something or clicking elsewhere
    const m = $('dataMenu');
    if (m.open && (!m.contains(e.target) || e.target.closest('.menubox button'))) m.open = false;
  });

  $('addedFilter').addEventListener('change', (e) => { addedWithin = Number(e.target.value); render(); });
  $('shareBtn').addEventListener('click', () => {
    const wrap = buildWrap(R.computeScores(data.order));
    if (!wrap) { alert('Nothing played in this period yet.'); return; }
    drawWrap($('shareCanvas'), wrap);
    $('shareCopy').textContent = 'copy image';
    $('shareModal').hidden = false;
  });
  const canvasBlob = () => new Promise((res) => $('shareCanvas').toBlob(res, 'image/png'));
  $('shareClose').addEventListener('click', () => { $('shareModal').hidden = true; });
  $('shareModal').addEventListener('click', (e) => { if (e.target.id === 'shareModal') $('shareModal').hidden = true; });
  $('shareDownload').addEventListener('click', async () => download('songs-and-stats-wrap.png', await canvasBlob(), 'image/png'));
  $('shareCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': await canvasBlob() })]); $('shareCopy').textContent = 'copied'; }
    catch (err) { alert('Could not copy the image; use download instead.'); }
  });

  $('editArtists').addEventListener('click', () => {
    editing = !editing;
    if (!editing) { editingArtist = null; picked.clear(); }
    render();
  });

  $('reorder').addEventListener('click', () => { reordering = !reordering; render(); });

  const outEl = $('out');
  outEl.addEventListener('dragstart', (e) => {
    const tr = e.target.closest && e.target.closest('tr[data-id]');
    if (!reordering || !tr) return;
    dragEl = tr;
    tr.classList.add('dragging');
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', tr.dataset.id); }
  });
  outEl.addEventListener('dragover', (e) => {
    if (!dragEl) return;
    e.preventDefault();
    const tb = e.target.closest('tbody[data-bucket]');
    if (!tb) return;
    const row = e.target.closest('tr[data-id]');
    if (row) {
      if (row === dragEl) return;
      const r = row.getBoundingClientRect();
      row.parentNode.insertBefore(dragEl, e.clientY > r.top + r.height / 2 ? row.nextSibling : row);
    } else if (e.target.closest('tr.sec')) {
      tb.querySelector('tr.sec').after(dragEl);      // dropped on the section header -> top of that section
    } else {
      const ph = tb.querySelector('tr.ph');
      if (ph) tb.insertBefore(dragEl, ph); else tb.appendChild(dragEl);
    }
  });
  outEl.addEventListener('dragend', async () => {
    if (!dragEl) return;
    dragEl.classList.remove('dragging');
    const movedId = dragEl.dataset.id;
    dragEl = null;
    const tbodies = outEl.querySelectorAll('tbody[data-bucket]');
    if (!tbodies.length) return;                           // the list isn't on screen any more (page re-rendered): change nothing
    const before = data.order, undoCopy = JSON.parse(JSON.stringify(data));   // taken before anything changes
    const order = { love: [], fine: [], dislike: [] }, seen = new Set();
    tbodies.forEach((tb) => tb.querySelectorAll('tr[data-id]').forEach((tr) => {
      const id = tr.dataset.id;
      if (!data.songs[id] || seen.has(id)) return;
      seen.add(id); order[tb.dataset.bucket].push(id);
      data.songs[id].bucket = tb.dataset.bucket;
    }));
    // Never lose a song: anything that was ranked but isn't in the list we read (e.g. the page refreshed mid-drag)
    // stays in the bucket it was in.
    for (const b of R.BUCKET_ORDER) for (const id of before[b] || []) if (data.songs[id] && !seen.has(id)) { order[b].push(id); seen.add(id); }
    await chrome.storage.local.set({ songRankerBackupBeforeReorder: { at: Date.now(), data: undoCopy } });   // one-step undo copy
    data.order = order;
    if (data.songs[movedId]) data.songs[movedId].rankedAt = Date.now(); // a manual move counts as re-ranking it
    await save();
    render();
  });

  // ---------- export / import: everything we store ----------
  const iso = (ts) => (ts ? new Date(ts).toISOString() : '');
  const csvSafe = (v) => { const t = String(v); return /^[=+\-@\t\r]/.test(t) ? "'" + t : t; };   // spreadsheets treat a leading = as a formula
  const csvLine = (cells) => cells.map((v) => (typeof v === 'number' ? v : csvCell(csvSafe(v)))).join(',');

  // One row per song: ranked ones, plus songs you played but never ranked.
  function songStats() {
    const scores = R.computeScores(data.order), recent = new Map(R.recentPlays(plays, 30).map((r) => [r.id, r.n]));
    const meta = plays.meta || {};
    const ids = new Set([...Object.keys(data.songs), ...Object.keys(plays.counts)]);
    const rows = [];
    for (const id of ids) {
      const s = data.songs[id], m = meta[id], sc = scores[id];
      const title = s ? s.title : m && m.title;
      if (!title) continue;
      const artistNames = (s ? (s.artists || []).map((a) => a.name) : (m.artists || [])).map(shown);
      const pe = plays.counts[id] || {};
      rows.push({ id, title, artistNames, ranked: !!sc, rank: sc ? sc.rank : '', score: sc ? sc.score : '', bucket: sc ? sc.bucket : '',
        plays: pe.n || 0, plays30: recent.get(id) || 0, lastPlayed: pe.last || 0, rankedAt: s ? s.rankedAt || 0 : 0, addedAt: s ? s.addedAt || s.rankedAt || 0 : 0, duration: (plays.dur && plays.dur[id]) || 0 });
    }
    return rows.sort((a, b) => (a.ranked === b.ranked ? 0 : a.ranked ? -1 : 1) || (a.rank || 0) - (b.rank || 0) || b.plays - a.plays);
  }

  $('csv').addEventListener('click', () => {
    const head = 'rank,score,bucket,title,artists,plays_total,plays_last_30_days,last_played,added,last_ranked,duration_seconds';
    const lines = songStats().map((r) => csvLine([r.rank === '' ? '' : r.rank, r.score === '' ? '' : r.score.toFixed(2), r.bucket, r.title, r.artistNames.join(', ') || 'Unknown artist', r.plays, r.plays30, iso(r.lastPlayed), iso(r.addedAt), iso(r.rankedAt), r.duration || '']));
    download('song-rankings.csv', [head, ...lines].join('\n'), 'text/csv');
  });
  $('csvArtists').addEventListener('click', () => {
    const rows = songStats(), per = new Map();           // plays per artist, from every song they appear on
    for (const r of rows) for (const n of new Set(r.artistNames.map((x) => R.artistKey({ name: x }, data.aliases)))) {
      const e = per.get(n) || { plays: 0, plays30: 0 };
      e.plays += r.plays; e.plays30 += r.plays30; per.set(n, e);
    }
    const arts = artistScoresNow(R.computeScores(data.order));
    const head = 'rank,score,average_score,songs_ranked,plays_total,plays_last_30_days,artist';
    const lines = arts.map((a) => { const p = per.get(a.key) || { plays: 0, plays30: 0 };
      return csvLine([a.ranked ? a.rank : '', a.ranked ? a.score.toFixed(2) : '', a.avg.toFixed(2), a.n, p.plays, p.plays30, shown(a.name)]); });
    download('artist-rankings.csv', [head, ...lines].join('\n'), 'text/csv');
  });
  // The backup holds everything: rankings, matching answers (aliases, links) and the play log.
  $('json').addEventListener('click', () => download('song-ranker-backup.json',
    JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), ...data, plays }, null, 2), 'application/json'));
  $('import').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!d.songs || !d.order) throw new Error('not a Song Ranker backup');
      if (!confirm('This replaces your current rankings' + (d.plays ? ' and play history' : '') + ' with the backup. Continue?')) return;
      data = R.normalizeData(d);
      selectedArtist = null;
      await save();
      if (d.plays && d.plays.counts) { plays = d.plays; await chrome.storage.local.set({ [PLAYS_KEY]: plays }); }   // older backups have no plays: keep the current ones
      render();
    } catch (err) { alert('Import failed: ' + err.message); }
    e.target.value = '';
  });

  chrome.storage.onChanged.addListener((_c, area) => { if (area === 'local') load(); });
  const savedTab = (() => { try { return localStorage.getItem('songRankerTab'); } catch (e) { return null; } })();
  if (['songs', 'artists', 'recent'].includes(savedTab)) setTab(savedTab);    // stay on the tab you were on after a refresh
  load();
})();
