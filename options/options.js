(() => {
  const R = window.SongRanker;
  const STORE_KEY = 'songRankerData';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let tab = 'songs';
  let sortKey = 'rank';     // Songs tab: which column the list is sorted by
  let sortDir = 'asc';
  let reordering = false;
  let dragEl = null;
  let selectedArtist = null; // artist key while viewing one artist's songs
  let data = { songs: {}, order: { love: [], fine: [], dislike: [] } };
  let plays = { since: null, counts: {} };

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
      tidyNote = `tidied: ${t.retitled} titles cleaned, ${t.merged} duplicates merged, ${t.moved} play records re-attached`;
    }
    render();
  }
  let tidyNote = '';
  const save = () => chrome.storage.local.set({ [STORE_KEY]: data });

  const artistLine = (s) => (s.artists && s.artists.length ? s.artists.map((a) => a.name).join(', ') : 'Unknown artist');
  const bucketName = (b) => R.BUCKETS[b].label;
  const fmtDate = (ts) => (ts ? new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
  const playsOf = (id) => (plays.counts[id] && plays.counts[id].n) || 0;
  const playsTip = (id) => {
    const e = plays.counts[id];
    return e ? `Last played ${new Date(e.last).toLocaleString()}` : 'No plays counted yet';
  };
  const fmtFull = (ts) => (ts ? new Date(ts).toLocaleString() : 'Unknown (ranked before dates were saved)');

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
  }

  function setTab(t) {
    tab = t;
    if (t !== 'songs') reordering = false;
    updateBar();
    document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x.dataset.tab === t));
  }

  function renderArtistDetail(artist, scores, total, others) {
    const rows = artist.songIds
      .map((id) => ({ id, ...data.songs[id], ...scores[id] }))
      .sort((a, b) => a.rank - b.rank);
    return `<div class="back" data-back>← All artists</div>
      <h2>${esc(artist.name)}</h2>
      <div class="sub">Artist #${artist.rank} · score ${artist.score.toFixed(2)} · ${artist.n} songs ranked (average ${artist.avg.toFixed(2)})</div>
      <table style="margin-top:14px"><tr><th>#</th><th>Score</th><th>Song</th><th>Overall</th></tr>${rows
        .map((s, i) => `<tr><td class="n">${i + 1}</td><td class="s ${s.bucket}"><span>${s.score.toFixed(2)}</span></td>
          <td>${esc(s.title)}<div class="artist">${esc(artistLine(s))} · ${esc(bucketName(s.bucket))}</div></td>
          <td class="n" style="width:90px">#${s.rank} of ${total}</td></tr>`).join('')}</table>
      ${others.length ? `<div class="merge">Same artist under another spelling (e.g. Zhang San / 张三)?
        <select id="mergeFrom">${others.map((o) => `<option value="${esc(o.key)}">${esc(o.name)} (${o.n})</option>`).join('')}</select>
        <button class="act" data-merge="${esc(artist.key)}">Merge into ${esc(artist.name)}</button></div>` : ''}`;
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
  const expanded = { mp: false, added: false };      // lists on the Listening tab that show 10 instead of 5
  const showN = (k) => (expanded[k] ? 10 : 5);
  const moreBtn = (k, total) => (total > 5 ? `<button class="act more" data-more="${k}">${expanded[k] ? 'show less' : `show top ${Math.min(10, total)}`}</button>` : '');
  let recentView = 'last30';                            // 'last30' or a month key like '2026-11'
  const midnight = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  // Calendar months that have plays, oldest first. Only offered when plays span more than one month.
  function logMonths(now) {
    let first = Infinity;
    for (const e of Object.values(plays.counts)) for (const t of e.log || []) if (t < first) first = t;
    if (!isFinite(first)) return [];
    const out = [];
    for (let d = new Date(new Date(first).getFullYear(), new Date(first).getMonth(), 1); d.getTime() <= now; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
      out.push({ key: `${d.getFullYear()}-${d.getMonth() + 1}`, start: d.getTime(), end: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime(),
        label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) });
    }
    return out.length > 1 ? out : [];
  }

  function renderRecent(scores) {
    const now = Date.now(), meta = plays.meta || {};
    const months = logMonths(now);
    const choices = [{ key: 'last30', label: 'last 30 days' }, ...months.slice().reverse()];     // newest first
    const month = months.find((m) => m.key === recentView);
    if (!month) recentView = 'last30';
    const w = month || { start: midnight(now - 29 * DAY_MS), end: now + 1, label: 'the last 30 days' };
    const days = Math.round((w.end - w.start) / DAY_MS) || 30;
    const idx = choices.findIndex((c) => c.key === recentView);
    const nav = months.length ? `<div class="monthnav"><button class="act" data-nav="1" ${idx >= choices.length - 1 ? 'disabled' : ''} title="Older">‹</button>
      <select id="viewSel">${choices.map((c) => `<option value="${esc(c.key)}"${c.key === recentView ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select>
      <button class="act" data-nav="-1" ${idx <= 0 ? 'disabled' : ''} title="Newer">›</button></div>` : '';
    const songs = R.playsBetween(plays, w.start, w.end).map((r) => {
      const s = data.songs[r.id], m = meta[r.id], sc = scores[r.id];
      const names = s ? (s.artists || []).map((a) => a.name) : (m && m.artists) || [];
      return { ...r, title: s ? s.title : m && m.title, names, artistsText: names.join(', ') || 'Unknown artist', rank: sc ? sc.rank : null, score: sc ? sc.score : null };
    }).filter((r) => r.title);
    songs.sort((a, b) => b.n - a.n || (a.rank ?? 1e9) - (b.rank ?? 1e9) || b.last - a.last);   // ties: the one you rank higher first
    const since = plays.logSince ? new Date(plays.logSince).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : null;
    if (!songs.length) {
      return `${nav}<div class="empty">Nothing played in ${esc(w.label)} yet.<br>A play counts after 30 seconds of listening${since ? `, and dates are recorded from ${esc(since)}` : ''}.</div>`;
    }
    const total = songs.reduce((t, r) => t + r.n, 0), top = songs[0];
    const totalRanked = Object.keys(scores).length;

    // artists by plays (same name matching as the artist ranking)
    const arts = new Map();
    for (const r of songs) for (const n of r.names) {
      const k = R.artistKey({ name: n }, data.aliases);
      const e = arts.get(k) || { name: n, n: 0 };
      e.n += r.n; arts.set(k, e);
    }
    const artRank = new Map(R.artistScores(data.songs, scores, data.aliases).filter((a) => a.ranked).map((a) => [a.key, a.rank]));
    const topArtists = [...arts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 12);

    // plays per day, and per part of the day
    const startDay = new Date(w.start);
    const perDay = new Array(days).fill(0), daySongs = Array.from({ length: days }, () => new Set());
    const parts = { morning: 0, afternoon: 0, evening: 0, night: 0 };
    for (const [id, e] of Object.entries(plays.counts)) for (const t of e.log || []) {
      const d = Math.round((midnight(t) - w.start) / DAY_MS);
      if (d < 0 || d >= days) continue;
      perDay[d]++; daySongs[d].add(id);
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
    const list = songs.slice(0, showN('mp')).map((r, i) => `<li><i class="${i < 3 ? 'top' + (i + 1) : ''}">${i + 1}</i><span>${esc(r.title)}<small>${esc(r.artistsText)}</small></span>
        <em>${r.n}×<small>${r.rank ? `#${r.rank} · ${r.score.toFixed(2)}` : 'not ranked'}</small></em></li>`).join('');
    // songs that entered your rankings in this period, best first
    const added = Object.values(data.songs).filter((s) => { const t = s.addedAt || s.rankedAt || 0; return t >= w.start && t < w.end; })
      .map((s) => ({ ...s, ...scores[s.id] })).filter((s) => s.score != null).sort((a, b) => b.score - a.score || a.rank - b.rank);
    const addedLi = added.slice(0, showN('added')).map((s, i) => `<li><i class="${i < 3 ? 'top' + (i + 1) : ''}">${i + 1}</i><span>${esc(s.title)}<small>${esc(artistLine(s))}</small></span>
        <em>${s.score.toFixed(2)}<small>#${s.rank} overall</small></em></li>`).join('');
    const maxArt = topArtists[0][1].n;
    const cloud = topArtists.map(([k, a], i) => {                // names sized by plays; there's no artist artwork to show
      const px = 13 + Math.sqrt(a.n / maxArt) * 19;
      return `<span class="nm ${tint[i % 3]}" style="font-size:${px.toFixed(1)}px" title="${esc(a.name)}: ${plural(a.n, 'play')}${artRank.has(k) ? `, artist #${artRank.get(k)}` : ''}">${esc(a.name)}<sup>${a.n}</sup></span>`;
    }).join('');
    const lead = startDay.getDay();                             // blank cells so columns line up with weekdays
    const cells = '<i class="blank"></i>'.repeat(lead) + perDay.map((c, d) => {
      const n = daySongs[d].size;
      const tip = c ? `${dayLabel(d)}: ${plural(n, 'song')}${c !== n ? ` (${plural(c, 'play')})` : ''}` : `${dayLabel(d)}: nothing played`;
      return `<i class="cell" style="--l:${c ? (0.25 + 0.75 * c / maxDay).toFixed(2) : 0}" title="${esc(tip)}"></i>`;
    }).join('');
    const partsRow = Object.entries(parts).map(([k, n]) =>
      `<div class="part ${k === peak ? 'peak' : ''}"><b>${n}</b><span>${k}</span></div>`).join('');

    return `<div class="log">
      ${nav}
      <div class="tally">
        <span><b>${total}</b> plays</span><span><b>${songs.length}</b> songs</span>
        <span><b>${arts.size}</b> artists</span><span><b>${activeDays}</b> days</span>
      </div>

      <h3>most played</h3>
      <div class="mp">
        <div class="record"><span></span></div>
        <ol>${list}</ol>
      </div>${moreBtn('mp', songs.length)}

      ${added.length ? `<h3>new in your rankings <small>${plural(added.length, 'song')} added${added.length > 5 ? `, top ${showN('added')} by score` : ''}</small></h3>
        <div class="mp"><ol>${addedLi}</ol></div>${moreBtn('added', added.length)}` : ''}

      <h3>artists</h3>
      <div class="cloud">${cloud}</div>

      <div class="duo">
        <div><h3>the month <small>busiest day: ${esc(dayLabel(busiest))}, ${plural(daySongs[busiest].size, 'song')}</small></h3>
          <div class="week"><span>S</span><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span>${cells}</div></div>
        <div><h3>time of day <small>${esc(peakLine)}</small></h3><div class="parts">${partsRow}</div></div>
      </div>

      ${facts.length ? `<h3>notes</h3><ul class="facts">${facts.map((f) => `<li>${f}</li>`).join('')}</ul>` : ''}
      ${since ? `<p class="hint">Dates are recorded from ${esc(since)}; earlier plays only count toward all-time totals.</p>` : ''}
    </div>`;
  }

  // ---------- name suggestions: a short, styled list instead of the browser's long native dropdown ----------
  const sugg = document.createElement('div');
  sugg.id = 'suggest'; sugg.hidden = true;
  document.body.appendChild(sugg);
  let suggInput = null, suggIdx = -1;
  function hideSuggest() { sugg.hidden = true; suggIdx = -1; }
  function showSuggest(input) {
    suggInput = input;
    const typed = input.value.trim(), q = R.normText(typed), qp = R.nameText(typed);
    const all = R.artistScores(data.songs, R.computeScores(data.order), data.aliases)
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((a) => a.name);
    const hits = (typed ? all.filter((n) => R.normText(n).includes(q) || R.nameText(n).includes(qp)) : all);
    if (!hits.length) return hideSuggest();
    sugg.innerHTML = hits.map((n, i) => `<div data-v="${esc(n)}" class="${i === suggIdx ? 'on' : ''}">${esc(n)}</div>`).join('');
    const r = input.getBoundingClientRect();
    sugg.style.left = r.left + 'px'; sugg.style.top = r.bottom + 4 + 'px'; sugg.style.minWidth = Math.max(180, r.width) + 'px';
    sugg.hidden = false;
  }
  const pickSuggest = (v) => { suggInput.value = v; hideSuggest(); };
  sugg.addEventListener('mousedown', (e) => { const it = e.target.closest('[data-v]'); if (it) { e.preventDefault(); pickSuggest(it.dataset.v); } });
  document.addEventListener('mousedown', (e) => { if (e.target !== suggInput && !sugg.contains(e.target)) hideSuggest(); });
  const isSuggestInput = (el) => el && el.dataset && el.dataset.suggest !== undefined;
  $('out').addEventListener('focusin', (e) => { if (isSuggestInput(e.target)) { suggIdx = -1; showSuggest(e.target); } });
  $('out').addEventListener('input', (e) => { if (isSuggestInput(e.target)) { suggIdx = -1; showSuggest(e.target); } });
  $('out').addEventListener('keydown', (e) => {
    if (!isSuggestInput(e.target) || sugg.hidden) return;
    const items = [...sugg.children];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      suggIdx = (suggIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      items.forEach((el, i) => el.classList.toggle('on', i === suggIdx));
      items[suggIdx].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && suggIdx >= 0) { e.preventDefault(); pickSuggest(items[suggIdx].dataset.v); }
    else if (e.key === 'Escape') hideSuggest();
  });

  // "These two names are the same artist": works for any artist, including ones with fewer than 5 songs.
  function mergeAllHtml(artists) {
    if (artists.length < 2) return '';
    return `<div class="merge">Same artist under two names (e.g. 周杰倫 and Jay Chou)?
      <input id="mergeA" data-suggest placeholder="name" autocomplete="off"> = <input id="mergeB" data-suggest placeholder="name" autocomplete="off">
      <button class="act" data-mergeall>merge</button></div>`;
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
  const artistName = (k) => (R.artistScores(data.songs, R.computeScores(data.order), data.aliases).find((a) => a.key === k) || {}).name || k;

  function render() {
    hideSuggest();
    const q = $('q').value.trim().toLowerCase();
    const songs = songRows();
    const scores = R.computeScores(data.order);
    const artists = R.artistScores(data.songs, scores, data.aliases);
    $('summary').innerHTML = `<b>${songs.length}</b> songs · <b>${artists.filter((a) => a.ranked).length}</b> artists · local only${tidyNote ? ' · ' + tidyNote : ''}`;
    const out = $('out');
    $('q').style.visibility = (tab === 'artists' && selectedArtist) || tab === 'recent' || reordering ? 'hidden' : 'visible';
    updateBar();

    if (tab === 'songs' && reordering) { out.innerHTML = renderReorder(songs); return; }

    if (tab === 'songs') {
      const rows = songs.filter((s) => !q || (s.title + ' ' + artistLine(s)).toLowerCase().includes(q));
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
        : `<div class="empty">${songs.length ? 'No matches.' : 'Nothing ranked yet. Play a song on Spotify or YouTube Music and click “Rank”.'}</div>`;
      return;
    }

    if (tab === 'recent') { out.innerHTML = renderRecent(scores); return; }

    if (selectedArtist) {
      const artist = artists.find((a) => a.key === selectedArtist && a.ranked);
      if (artist) { out.innerHTML = renderArtistDetail(artist, scores, songs.length, artists.filter((a) => a.key !== artist.key)); return; }
      selectedArtist = null; // artist no longer exists (songs removed)
      $('q').style.visibility = 'visible';
    }

    const rows = artists.filter((a) => a.ranked && (!q || a.name.toLowerCase().includes(q)));
    out.innerHTML = rows.length
      ? `<p class="hint">Artist score is your average for their songs, adjusted so artists with more ranked songs rank higher.</p>
        <table><tr><th>#</th><th>Score</th><th>Artist</th><th>Songs ranked</th></tr>${rows
          .map((a) => {
            const top = a.songIds.slice().sort((x, y) => scores[x].rank - scores[y].rank)[0];
            return `<tr class="click" data-artist="${esc(a.key)}"><td class="n${podium(a.rank)}">${a.rank}</td><td class="s"><span>${a.score.toFixed(2)}</span></td>
              <td>${esc(a.name)}<div class="artist">top: ${esc(data.songs[top].title)}</div></td>
              <td>${a.n} <span class="artist">(avg ${a.avg.toFixed(2)})</span></td></tr>`;
          }).join('')}</table>${mergeAllHtml(artists)}`
      : `<div class="empty">${q ? 'No matches.' : `Artists show up here once you've ranked at least ${R.MIN_ARTIST_SONGS} of their songs.`}</div>${mergeAllHtml(artists)}`;
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  const csvCell = (v) => '"' + String(v).replace(/"/g, '""') + '"';

  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    selectedArtist = null; // switching tabs always returns to the list
    setTab(b.dataset.tab);
    render();
  }));
  $('q').addEventListener('input', render);

  $('out').addEventListener('click', async (e) => {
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
    const mb = e.target.closest('[data-more]');
    if (mb) { expanded[mb.dataset.more] = !expanded[mb.dataset.more]; render(); return; }
    const nv = e.target.closest('[data-nav]');
    if (nv && !nv.disabled) {                             // step through months: older (+1) / newer (-1)
      const keys = ['last30', ...logMonths(Date.now()).reverse().map((m) => m.key)];
      recentView = keys[Math.min(keys.length - 1, Math.max(0, keys.indexOf(recentView) + Number(nv.dataset.nav)))];
      render();
      return;
    }
    const mg = e.target.closest('[data-merge]');
    if (mg) {                                             // fold another artist into this one
      const from = $('mergeFrom').value, to = mg.dataset.merge;
      if (!confirm(`Count every “${artistName(from)}” song as “${artistName(to)}”?`)) return;
      await mergeInto(from, to);
      selectedArtist = R.artistKey({ name: artistName(to) }, data.aliases);
      render();
      return;
    }
    if (e.target.closest('[data-mergeall]')) {
      const all = R.artistScores(data.songs, R.computeScores(data.order), data.aliases);
      const find = (v) => all.find((a) => a.name.toLowerCase() === v.trim().toLowerCase());
      const a = find($('mergeA').value), b = find($('mergeB').value);
      if (!a || !b) { alert('Pick two artist names from the list.'); return; }
      if (a.key === b.key) { alert('Those are already the same artist.'); return; }
      if (!confirm(`Count every “${a.name}” song as “${b.name}”?`)) return;
      await mergeInto(a.key, b.key);
      render();
      return;
    }
    if (e.target.closest('[data-back]')) { selectedArtist = null; render(); return; }
    const art = e.target.closest('[data-artist]');
    if (art) { selectedArtist = art.dataset.artist; setTab('artists'); render(); window.scrollTo(0, 0); }
  });

  $('out').addEventListener('change', (e) => { if (e.target.id === 'viewSel') { recentView = e.target.value; render(); } });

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
    const order = { love: [], fine: [], dislike: [] };
    outEl.querySelectorAll('tbody[data-bucket]').forEach((tb) =>
      tb.querySelectorAll('tr[data-id]').forEach((tr) => {
        order[tb.dataset.bucket].push(tr.dataset.id);
        if (data.songs[tr.dataset.id]) data.songs[tr.dataset.id].bucket = tb.dataset.bucket;
      }));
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
      const artistNames = s ? (s.artists || []).map((a) => a.name) : (m.artists || []);
      const pe = plays.counts[id] || {};
      rows.push({ id, title, artistNames, ranked: !!sc, rank: sc ? sc.rank : '', score: sc ? sc.score : '', bucket: sc ? sc.bucket : '',
        plays: pe.n || 0, plays30: recent.get(id) || 0, lastPlayed: pe.last || 0, rankedAt: s ? s.rankedAt || 0 : 0, addedAt: s ? s.addedAt || s.rankedAt || 0 : 0 });
    }
    return rows.sort((a, b) => (a.ranked === b.ranked ? 0 : a.ranked ? -1 : 1) || (a.rank || 0) - (b.rank || 0) || b.plays - a.plays);
  }

  $('csv').addEventListener('click', () => {
    const head = 'rank,score,bucket,title,artists,plays_total,plays_last_30_days,last_played,added,last_ranked';
    const lines = songStats().map((r) => csvLine([r.rank === '' ? '' : r.rank, r.score === '' ? '' : r.score.toFixed(2), r.bucket, r.title, r.artistNames.join(', ') || 'Unknown artist', r.plays, r.plays30, iso(r.lastPlayed), iso(r.addedAt), iso(r.rankedAt)]));
    download('song-rankings.csv', [head, ...lines].join('\n'), 'text/csv');
  });
  $('csvArtists').addEventListener('click', () => {
    const rows = songStats(), per = new Map();           // plays per artist, from every song they appear on
    for (const r of rows) for (const n of new Set(r.artistNames.map((x) => R.artistKey({ name: x }, data.aliases)))) {
      const e = per.get(n) || { plays: 0, plays30: 0 };
      e.plays += r.plays; e.plays30 += r.plays30; per.set(n, e);
    }
    const arts = R.artistScores(data.songs, R.computeScores(data.order), data.aliases);
    const head = 'rank,score,average_score,songs_ranked,plays_total,plays_last_30_days,artist';
    const lines = arts.map((a) => { const p = per.get(a.key) || { plays: 0, plays30: 0 };
      return csvLine([a.ranked ? a.rank : '', a.ranked ? a.score.toFixed(2) : '', a.avg.toFixed(2), a.n, p.plays, p.plays30, a.name]); });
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
  load();
})();
