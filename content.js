// Runs on open.spotify.com and music.youtube.com. Reads the "now playing" bar and offers a
// Beli-style ranking flow in a small floating panel. Songs are matched across the two sites
// by normalized title + artist names (see rank.js), so a song is ranked once.
(() => {
  const R = window.SongRanker;
  const STORE_KEY = 'songRankerData';
  if (window.__songRankerLoaded) return;
  window.__songRankerLoaded = true;

  const SITE = location.hostname === 'music.youtube.com' ? 'ytm' : 'spotify';
  const SITE_NAME = { spotify: 'Spotify', ytm: 'YouTube Music' }[SITE];
  const THEME = {
    spotify: { accent: '#1ed760', hover: '#3be477', on: '#000', bg: '#181818', card: '#262626', cardHover: '#333', border: '#3a3a3a', bottom: 104 },
    ytm:     { accent: '#ff1a3c', hover: '#ff4d66', on: '#fff', bg: '#212121', card: '#2d2d2d', cardHover: '#3a3a3a', border: '#424242', bottom: 88 },
  }[SITE];

  // ---------- storage ----------
  let nameOf = (a) => a.name;                          // how artists are shown (your preferred names); refreshed on every load
  async function load() {
    const o = await chrome.storage.local.get(STORE_KEY);
    const d = R.normalizeData(o[STORE_KEY]);
    nameOf = R.nameResolver(d);
    return d;
  }
  const save = (d) => chrome.storage.local.set({ [STORE_KEY]: d });
  const PLAYS_KEY = 'songRankerPlays';
  async function loadPlays() {
    const o = await chrome.storage.local.get(PLAYS_KEY);
    return o[PLAYS_KEY] || { since: null, counts: {} };
  }
  const SETTINGS_KEY = 'songRankerSettings';
  async function loadSettings() {
    const o = await chrome.storage.local.get(SETTINGS_KEY);
    return { hideButton: false, ...(o[SETTINGS_KEY] || {}) };
  }

  // Runs once per page load: clean up saved titles/duplicates after the matching rules changed (see R.tidy),
  // so it doesn't wait for the rankings page to be opened. A copy of the previous data is kept first.
  async function tidyOnce() {
    const o = await chrome.storage.local.get([STORE_KEY, PLAYS_KEY]);
    const snapshot = JSON.stringify({ data: o[STORE_KEY] || null, plays: o[PLAYS_KEY] || null });   // before anything is modified
    const data = R.normalizeData(o[STORE_KEY]), plays = o[PLAYS_KEY] || { since: null, counts: {} };
    if (!Object.keys(data.songs).length || !R.tidy(data, plays).changed) return;
    await chrome.storage.local.set({ songRankerBackupBeforeTidy: { at: Date.now(), ...JSON.parse(snapshot) }, [STORE_KEY]: data, [PLAYS_KEY]: plays });
  }
  tidyOnce().catch(() => {});

  // ---------- reading the page ----------
  // These selectors are the fragile part: if a site changes its markup, fix them here.
  const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

  function readSpotify() {
    const w = document.querySelector('[data-testid="now-playing-widget-v2"], [data-testid="now-playing-widget"], [data-testid="now-playing-bar"]');
    if (!w) return null;
    const titleEl = w.querySelector('[data-testid="context-item-link"]') || w.querySelector('a[href*="/track/"]');
    const title = titleEl && titleEl.textContent.trim();
    if (!title || title === 'Advertisement') return null;
    const seen = new Set(), artists = [];
    w.querySelectorAll('a[href*="/artist/"]').forEach((a) => {
      const name = a.textContent.trim();
      if (!name || seen.has(norm(name))) return;
      seen.add(norm(name));
      artists.push({ name });
    });
    const trackLink = w.querySelector('a[href*="/track/"]') || titleEl;
    const m = ((trackLink && trackLink.getAttribute('href')) || '').match(/\/track\/(\w+)/);
    return { src: m ? 'sp:' + m[1] : null, title, artists, isVideo: false, channel: null };
  }

  // YouTube Music: songs show "Artist • Album • Year" under the title; music videos show
  // "Channel • 1.2M views • 2 years ago", and that channel is not the artist.
  const VIEWS = /\b(views?|plays?)\b|次观看|次觀看|观看次数|觀看次數|次播放/i;
  function readYtm() {
    const bar = document.querySelector('ytmusic-player-bar');
    if (!bar) return null;
    const titleEl = bar.querySelector('.title');
    const title = titleEl && (titleEl.getAttribute('title') || titleEl.textContent).trim();
    if (!title) return null;
    const byline = bar.querySelector('.byline');
    const text = byline ? byline.textContent.replace(/\s+/g, ' ').trim() : '';
    const isVideo = VIEWS.test(text);
    const seen = new Set(), artists = [];
    const add = (name) => { name = name.trim(); if (name && !seen.has(norm(name))) { seen.add(norm(name)); artists.push({ name }); } };
    if (byline) byline.querySelectorAll('a[href*="channel/"]').forEach((a) => add(a.textContent));
    if (!artists.length) text.split(/\s[•·]\s/)[0].split(/\s*(?:&|,|、|，)\s*/).forEach(add);   // artist isn't a link (uploads, various artists)
    const v = new URLSearchParams(location.search).get('v');
    return { src: v ? 'yt:' + v : null, title, artists, isVideo, channel: artists.length ? artists[0].name : null };
  }
  function readDurationSeconds() {
    const el = SITE === 'ytm'
      ? document.querySelector('ytmusic-player-bar .time-info')
      : document.querySelector('[data-testid="playback-duration"]');
    if (!el) return null;
    const txt = SITE === 'ytm' ? (el.textContent.split('/')[1] || '') : el.textContent;
    const parts = txt.trim().split(':').map(Number);
    if (!parts.length || parts.some((n) => Number.isNaN(n))) return null;
    const sec = parts.reduce((t, n) => t * 60 + n, 0);
    return sec > 0 ? sec : null;
  }
  const readNowPlaying = () => (SITE === 'ytm' ? readYtm() : readSpotify());

  function readPositionSeconds() {
    const el = SITE === 'ytm'
      ? document.querySelector('ytmusic-player-bar .time-info')
      : document.querySelector('[data-testid="playback-position"]');
    if (!el) return null;
    const first = el.textContent.trim().split('/')[0].trim();
    const parts = first.split(':').map(Number);
    if (!parts.length || parts.some((n) => Number.isNaN(n))) return null;
    return parts.reduce((t, n) => t * 60 + n, 0);
  }

  // pencil with its tip at the lower left (same icon as the rankings page)
  const PENCIL = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" style="display:block"><path d="M11 2.5l2.5 2.5L5.5 13 2 14l1-3.5z"/></svg>';
  const artistLine = (s) => (s.artists && s.artists.length ? s.artists.map(nameOf).join(', ') : 'Unknown artist');
  const parseArtists = (str) => str.split(/\s*[,，、;；&]\s*/).map((n) => n.trim()).filter(Boolean).map((name) => ({ name }));

  // What the current page item is: the interpreted title/artists, the ranked song it
  // matches (if any) and the id plays are counted under.
  function identify(np, data) {
    const info = R.interpret(np, SITE);
    const id = R.findSong(data, { src: np.src, title: info.title, artists: info.artists });
    const playId = id || (info.artists.length ? 'k:' + R.songKey(info.title, info.artists, data.aliases) : 'src:' + (np.src || norm(np.title)));
    return { info, id, playId };
  }

  // ---------- UI ----------
  const host = document.createElement('div');
  host.id = 'song-ranker-host';
  host.style.cssText = `position:fixed;right:16px;bottom:${THEME.bottom}px;z-index:2147483647;`;
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>
      :host{all:initial}
      *{box-sizing:border-box;font-family:${SITE === 'ytm' ? 'Roboto,' : ''}system-ui,-apple-system,Segoe UI,sans-serif}
      .fab{background:${THEME.accent};color:${THEME.on};border:0;border-radius:999px;padding:10px 16px;font-weight:700;font-size:13px;cursor:pointer;box-shadow:0 4px 16px #0008;max-width:300px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .fab:hover{background:${THEME.hover}}
      .wrap{position:relative;display:inline-block}
      .dismiss{position:absolute;top:-7px;right:-7px;width:20px;height:20px;border-radius:50%;border:1px solid #555;background:#222;color:#ddd;font-size:12px;line-height:1;cursor:pointer;padding:0;display:none}
      .dismiss:hover{background:#444;color:#fff}
      .iconlink{background:none;border:0;color:#a7a7a7;cursor:pointer;font-size:14px;padding:2px 6px;border-radius:6px}
      .iconlink:hover{background:#333;color:#fff}
      .panel{width:340px;background:${THEME.bg};color:#fff;border:1px solid ${THEME.border};border-radius:14px;padding:16px;box-shadow:0 8px 32px #000a}
      h3{margin:0 0 4px;font-size:15px} .sub{color:#a7a7a7;font-size:12px;margin-bottom:12px}
      .btn{display:block;width:100%;text-align:left;background:${THEME.card};color:#fff;border:1px solid ${THEME.border};border-radius:10px;padding:10px 12px;margin-top:8px;cursor:pointer;font-size:13px}
      .btn:hover{background:${THEME.cardHover};border-color:${THEME.accent}}
      .btn.primary{background:${THEME.accent};color:${THEME.on};border-color:${THEME.accent};font-weight:700;text-align:center}
      .btn.primary:hover{background:${THEME.hover}}
      .btn b{display:block;font-size:14px;margin-bottom:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .btn span{color:#b3b3b3;font-size:12px}
      .vs{text-align:center;color:#777;font-size:11px;margin:6px 0 -2px}
      .link{background:none;border:0;color:#a7a7a7;font-size:12px;cursor:pointer;margin-top:10px;padding:2px;text-decoration:underline}
      .backbtn{background:none;border:0;color:#a7a7a7;font-size:12px;cursor:pointer;padding:0 0 8px}
      .backbtn:hover{color:#fff}
      .row{display:flex;justify-content:space-between;align-items:center}
      .big{font-size:34px;font-weight:800;color:${THEME.accent};margin:6px 0}
      label{display:block;color:#a7a7a7;font-size:11px;margin:10px 0 4px}
      input{width:100%;background:#111;color:#fff;border:1px solid ${THEME.border};border-radius:8px;padding:8px 10px;font-size:13px;outline:none}
      input:focus{border-color:${THEME.accent}}
      .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
      .chip{background:${THEME.card};color:#ddd;border:1px solid ${THEME.border};border-radius:999px;padding:4px 10px;font-size:12px;cursor:pointer;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .chip:hover{border-color:${THEME.accent};color:#fff}
      .sugg{max-height:150px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#555 transparent;margin-top:4px;background:#111;border:1px solid ${THEME.border};border-radius:10px;padding:4px}
      .sugg[hidden]{display:none}
      .sugg div{padding:7px 10px;border-radius:7px;font-size:13px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .sugg div:hover,.sugg div.on{background:${THEME.card};color:${THEME.accent}}
      .err{color:#ff8a8a;font-size:12px;margin-top:6px}
      .poly{width:100%;height:auto;display:block;touch-action:none;user-select:none;margin:0 0 2px}
      .poly .ring,.poly .spoke{fill:none;stroke:#3a3a3a} .poly .spoke{stroke:#3a3a3a}
      .poly .shape{fill:${THEME.accent}33;stroke:${THEME.accent};stroke-width:2;stroke-linejoin:round}
      .poly.unrated .shape{stroke-dasharray:5 4;fill:${THEME.accent}14}
      .poly .dot{fill:${THEME.accent};stroke:#222;stroke-width:2.5;cursor:grab}
      .poly text{fill:#a7a7a7} .poly .val{fill:#fff;font-weight:700}
      .next{background:none;border:0;color:${THEME.accent};font-size:14px;font-weight:700;cursor:pointer;padding:4px 2px} .next:hover{color:#fff}
      .bk{background:none;border:0;color:inherit;font:inherit;cursor:pointer;padding:0;text-decoration:underline dotted;text-underline-offset:3px} .bk:hover{color:#fff}
      .prof{text-align:center;color:#a7a7a7;font-size:13px;margin:0 0 8px} .prof b{color:#fff}
    </style>
    <div id="ui"></div>`;
  const ui = root.getElementById('ui');
  document.documentElement.appendChild(host);
  // Typing in our fields must not trigger the site's keyboard shortcuts (space = play/pause).
  window.addEventListener('keydown', (e) => { if (e.composedPath().includes(host)) e.stopImmediatePropagation(); }, true);
  window.addEventListener('keyup', (e) => { if (e.composedPath().includes(host)) e.stopImmediatePropagation(); }, true);
  window.addEventListener('keypress', (e) => { if (e.composedPath().includes(host)) e.stopImmediatePropagation(); }, true);

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cardHtml = (action, s, scoreText) =>
    `<button class="btn" data-a="${action}"><b>${esc(s.title)}</b><span>${esc(artistLine(s))}${scoreText ? ' · ' + scoreText : ''}</span></button>`;

  // ---------- flow state ----------
  let flow = null; // { np, info, data, song, bucket, state, list, hints, cands, draft, seen, distinct, preId }
  let lastShownId = undefined;
  let dismissed = false;       // user clicked the x: stay hidden until this page is reloaded
  let toastUntil = 0;

  async function renderIdle() {
    const np = readNowPlaying();
    if (!np) { ui.innerHTML = ''; lastShownId = null; return; }
    let data, settings, plays;
    try { data = await load(); settings = await loadSettings(); plays = await loadPlays(); } catch (e) { return; } // extension was reloaded; stale script
    if (settings.hideButton || dismissed) { if (ui.innerHTML) ui.innerHTML = ''; lastShownId = undefined; return; }
    const { info, id, playId } = identify(np, data);
    const sc = id ? R.scoresOf(data)[id] : null;
    const n = (plays.counts[playId] || {}).n || 0;
    const key = playId + '|' + (sc ? sc.score + '|' + sc.rank : '') + '|' + n;
    if (key === lastShownId) return;
    lastShownId = key;
    const btn = sc
      ? `<button class="fab ranked" data-a="start" title="Click to re-rank this song · played ${n} time${n === 1 ? '' : 's'}"><b>${sc.score.toFixed(2)} · #${sc.rank}</b>${n ? ` · ▶ ${n}` : ''} · ${esc(data.songs[id].title)}</button>`
      : `<button class="fab" data-a="start">Rank “${esc(info.title)}”</button>`;
    ui.innerHTML = `<div class="wrap">${btn}<button class="dismiss" data-a="dismiss" title="Hide until you reload the page">✕</button></div>`;
  }

  function renderBucketPick() {
    const s = flow.song;
    ui.innerHTML = `<div class="panel">
      ${flow.fromConfirm ? '<button class="backbtn" data-a="back">← Back</button>' : ''}   <!-- nothing to go back to unless the check step came first -->
      <div class="row"><h3>${esc(s.title)}</h3><button class="iconlink" data-a="editsong" title="Edit title or artist">${PENCIL}</button></div><div class="sub">${esc(artistLine(s))}</div>
      <div class="sub" style="color:#fff;font-size:13px">How did you feel about it?</div>
      ${R.BUCKET_ORDER.map((b) => `<button class="btn" data-a="bucket:${b}"><b>${R.BUCKETS[b].label}</b></button>`).join('')}
      <button class="link" data-a="cancel">Cancel</button></div>`;
  }

  // First step of ranking: rate the song by dragging the corners of the polygon (one per axis). The shape gives its score
  // and so its bucket, so there is no separate "how did you feel" question. With no axis that counts, fall back to that question.
  const MAX_QUESTIONS = 4;                                  // head-to-head questions at most; the shape places it from there
  const hasProfile = () => R.useProfile(flow.data) && flow.data.axes.some((a) => a.counts);
  function initRatings() {
    const rt = flow.song.ratings;
    flow.rated = !!rt;
    flow.ratings = Object.fromEntries(flow.data.axes.map((a) => [a.id, rt && typeof rt[a.id] === 'number' ? rt[a.id] : 3]));
  }
  function renderStart() {
    if (!hasProfile()) return renderBucketPick();
    if (!flow.ratings) initRatings();
    renderProfile();
  }
  function profileInfo() {
    const p = R.profileScore({ ratings: flow.ratings }, flow.data.axes);
    return { p, bucket: flow.bucketPick || R.bucketForScore(p), auto: !flow.bucketPick };
  }
  function drawProfile() {
    SongPolygon.draw(root.getElementById('poly'), flow.data.axes, flow.ratings, flow.rated);
    const { p, bucket } = profileInfo();
    root.getElementById('prof').innerHTML = `<button class="bk" data-a="cyclebucket" title="Tap to choose a different bucket">${esc(R.BUCKETS[bucket].label)}</button> · <b>${p.toFixed(1)}</b>`;
  }
  function renderProfile() {
    const s = flow.song;
    ui.innerHTML = `<div class="panel">
      ${flow.fromConfirm ? '<button class="backbtn" data-a="back">← Back</button>' : ''}
      <div class="row"><h3>${esc(s.title)}</h3><button class="iconlink" data-a="editsong" title="Edit title or artist">${PENCIL}</button></div><div class="sub">${esc(artistLine(s))}</div>
      <svg class="poly" id="poly"></svg>
      <div class="prof" id="prof"></div>
      <div class="row"><button class="link" data-a="cancel" style="margin-top:0">Cancel</button><button class="next" data-a="rankit">Next →</button></div></div>`;
    drawProfile();
    SongPolygon.attach(root.getElementById('poly'), () => flow.data.axes, (i, v) => { flow.ratings[flow.data.axes[i].id] = v; flow.rated = true; flow.bucketPick = undefined; drawProfile(); }, drawProfile);
  }

  // Shown when we aren't sure what the song is (messy YouTube title, or the same title is
  // already ranked under other artists): fix title/artist, or link it to a ranked song.
  function renderConfirm(error) {
    const { info, data, hints } = flow;
    const d = flow.draft || { title: info.title, artists: hints.prefill };
    const reason = flow.cands.length && !info.needsConfirm
      ? 'You already ranked a song with this title.'
      : info.needsConfirm ? 'This title looks like a video, so check the song and artist.' : '';
    const chips = [];
    flow.chipValues = [];
    const addChip = (label, value) => { flow.chipValues.push(value); chips.push(`<button class="chip" data-a="chip:${flow.chipValues.length - 1}" title="${esc(value)}">${esc(label)}</button>`); };
    hints.inText.forEach((a) => addChip(a.name, a.name));
    if (hints.artistHint && !hints.inText.some((a) => R.normText(a.name) === R.normText(hints.artistHint))) addChip(hints.artistHint, hints.artistHint);
    if (info.channel) addChip('Channel: ' + info.channel, info.channel);
    ui.innerHTML = `<div class="panel">
      <h3>Check this song</h3><div class="sub">${esc(reason)}</div>
      ${flow.cands.map((id) => `<button class="btn" data-a="same:${esc(id)}"><b>Same as “${esc(data.songs[id].title)}”</b><span>${esc(artistLine(data.songs[id]))} · already ranked</span></button>`).join('')}
      <label>Title</label><input id="f-title" value="${esc(d.title)}">
      <label>Artist (separate several with commas)</label><input id="f-artist" value="${esc(d.artists)}" autocomplete="off">
      <div class="sugg" id="f-sugg" hidden></div>
      ${chips.length ? `<div class="chips">${chips.join('')}</div>` : ''}
      ${error ? `<div class="err">${esc(error)}</div>` : ''}
      <button class="btn primary" data-a="confirm">${flow.cands.length ? 'Different song, continue' : 'Continue'}</button>
      <button class="link" data-a="cancel">Cancel</button></div>`;
  }

  // Why this song is being compared with: the same song by someone else, the same artist, or a similar profile.
  function relation(other) {
    if (R.titleKey(other.title) === R.titleKey(flow.song.title)) return ' · same song, other artist';
    const mine = new Set((flow.song.artists || []).map((a) => R.artistKey(a, flow.data.aliases)));
    if ((other.artists || []).some((a) => mine.has(R.artistKey(a, flow.data.aliases)))) return ' · same artist';
    return flow.useProfile ? ' · similar feel' : '';
  }
  function renderCompare() {
    const other = flow.data.songs[flow.list[R.midIndex(flow.state)]];
    const steps = R.remainingSteps(flow.state);
    ui.innerHTML = `<div class="panel">
      <button class="backbtn" data-a="back">← Back</button>
      <div class="row"><h3>Which do you prefer?</h3><span class="sub">~${steps} left</span></div>
      <div class="sub">${esc(R.BUCKETS[flow.bucket].label)} pile${relation(other)}</div>
      ${cardHtml('new', flow.song, '')}
      <div class="vs">vs</div>
      ${cardHtml('old', other, '')}
      <button class="link" data-a="tie">Too close to call</button> <button class="link" data-a="skip" title="Don't remember it? Compare with a different song">Skip</button>
      <button class="link" data-a="cancel" style="float:right">Cancel</button></div>`;
  }

  function toast(html, ms = 3500) {
    ui.innerHTML = `<div class="panel">${html}</div>`;
    toastUntil = Date.now() + ms;
    setTimeout(() => { lastShownId = undefined; renderIdle(); }, ms + 100);
  }

  // Plays counted before the song had its final id (or before it was linked) move over to it.
  async function movePlays(from, to) {
    if (!from || from === to) return;
    const p = await loadPlays();
    if (!p.counts[from]) return;
    R.mergePlayEntries(p, from, to);
    await chrome.storage.local.set({ [PLAYS_KEY]: p });
  }

  async function finish() {
    const { song, bucket, state, list, data, np } = flow;
    list.splice(state.pos, 0, song.id);
    data.order[bucket] = list;
    const prev = data.songs[song.id] || song;                // keep what you wrote about it
    data.songs[song.id] = { id: song.id, title: song.title, artists: song.artists, bucket, rankedAt: Date.now(), addedAt: song.addedAt || Date.now() };   // addedAt: when it first entered your rankings
    if (flow.useProfile) data.songs[song.id].ratings = flow.ratings; else if (prev.ratings) data.songs[song.id].ratings = prev.ratings;
    if (prev.note) data.songs[song.id].note = prev.note;
    if (np.src) data.sources[np.src] = song.id;
    if (flow.info && flow.info.artists.length) R.linkSong(data, np.src, song.id, flow.info.artists);   // remember how the player spells the artist
    const key = R.songKey(song.title, song.artists, data.aliases);
    (flow.distinct || []).forEach((cid) => { data.distinct[cid + '|' + key] = true; });
    await save(data);
    await movePlays(flow.preId, song.id);
    for (const id of flow.absorbed || []) await movePlays(id, song.id);
    const sc = R.scoresOf(data)[song.id];
    flow = null;
    toast(`<div class="sub">Ranked</div><h3>${esc(song.title)}</h3>
      <div class="big">${sc.score.toFixed(2)}</div><div class="sub">#${sc.rank} of ${Object.keys(data.songs).length} songs</div>`);
  }

  // The pencil in the ranking panel: fix the title/artist of the song being ranked. It is saved together with the ranking
  // (for a song you already ranked, that edits the saved song; its score comes from this re-ranking).
  function renderEdit(error) {
    const d = flow.editDraft;
    ui.innerHTML = `<div class="panel">
      <h3>Edit song</h3><div class="sub">Fix how this song is saved.</div>
      <label>Title</label><input id="f-title" value="${esc(d.title)}">
      <label>Artist (separate several with commas)</label><input id="f-artist" value="${esc(d.artists)}" autocomplete="off">
      <div class="sugg" id="f-sugg" hidden></div>
      ${error ? `<div class="err">${esc(error)}</div>` : ''}
      <button class="btn primary" data-a="saveedit">Save</button>
      <button class="link" data-a="editcancel">Cancel</button></div>`;
  }
  function startEdit() {
    flow.mode = 'edit';
    flow.editDraft = { title: flow.song.title, artists: (flow.song.artists || []).map((a) => a.name).join(', ') };
    renderEdit();
  }
  function saveEdit() {
    const typed = root.getElementById('f-title').value.trim(), title = R.displayTitle(typed);
    const artists = parseArtists(root.getElementById('f-artist').value);
    flow.editDraft = { title: typed, artists: artists.map((a) => a.name).join(', ') };
    if (!title) return renderEdit('Enter a title.');
    if (!artists.length) return renderEdit('Enter the artist.');
    const s = flow.song;                                    // for a ranked song this is the saved record itself
    s.title = title; s.artists = artists;
    flow.mode = null;
    renderStart();
  }

  async function startFlow(forceCheck = false) {
    const np = readNowPlaying();
    if (!np) return;
    const data = await load();
    const { info, id, playId } = identify(np, data);
    flow = { np, info, data, song: null, bucket: null, state: null, list: null, cands: [], draft: null, seen: new Set(), distinct: [], preId: playId, history: [], fromConfirm: false };
    if (id) {                                              // already ranked (maybe on the other site): re-rank it
      for (const b of R.BUCKET_ORDER) data.order[b] = data.order[b].filter((x) => x !== id);
      flow.song = data.songs[id];
      return renderStart();
    }
    flow.cands = R.sameTitleSongs(data, info.title, info.artists);
    const inText = R.artistsInText(data, np.title);
    flow.hints = {
      inText, artistHint: info.artistHint,
      prefill: info.artists.length ? info.artists.map((a) => a.name).join(', ')
        : info.artistHint || (inText[0] ? inText[0].name : ''),
    };
    if (info.needsConfirm || flow.cands.length || forceCheck) return renderConfirm();
    beginRanking(info.title, info.artists);
  }

  function beginRanking(title, artists) {
    const key = R.songKey(title, artists, flow.data.aliases);
    flow.song = { id: 'k:' + key, title, artists };
    renderStart();
  }

  // The user confirmed a title and artists.
  function confirmSong() {
    const title = root.getElementById('f-title').value.trim();
    const artists = parseArtists(root.getElementById('f-artist').value);
    flow.draft = { title, artists: artists.map((a) => a.name).join(', ') };
    if (!title) return renderConfirm('Enter a title.');
    if (!artists.length) return renderConfirm('Enter the artist.');
    const data = flow.data;
    const found = R.findSong(data, { src: flow.np.src, title, artists });
    if (found) return linkTo(found, artists);
    const key = R.songKey(title, artists, data.aliases);
    const cands = R.sameTitleSongs(data, title, artists);
    if (cands.length && !flow.seen.has(key)) {             // edited into a title that exists under other artists: ask once
      flow.seen.add(key); flow.cands = cands;
      return renderConfirm();
    }
    flow.cands = []; flow.distinct = cands; flow.fromConfirm = true;
    beginRanking(title, artists);
  }

  // This item is a song you already ranked (e.g. on the other site): remember the link.
  async function linkTo(id, artists) {
    const { data, np, preId } = flow;
    if (!R.scoresOf(data)[id]) {                          // a song waiting to be ranked again after a reset: rank it now
      R.linkSong(data, np.src, id, artists); flow.song = data.songs[id]; flow.preId = preId;
      return renderStart();
    }
    R.linkSong(data, np.src, id, artists);
    await movePlays(preId, id);
    const s = data.songs[id];
    await save(data);
    const sc = R.scoresOf(data)[id];
    flow = null;
    toast(`<div class="sub">Linked to your ranking</div><h3>${esc(s.title)}</h3>
      <div class="big">${sc.score.toFixed(2)}</div><div class="sub">#${sc.rank} · ${esc(artistLine(s))}</div>`);
  }

  // The pile may already hold this very song (same title and artists) under another id, e.g. saved before the artist names
  // matched up. Comparing a song with itself is pointless, so fold those records into this one before ranking: they leave
  // the pile, their links point here, and their plays move over when the ranking is saved.
  function absorbDuplicates() {
    const d = flow.data, key = R.songKey(flow.song.title, flow.song.artists, d.aliases);
    flow.absorbed = flow.absorbed || [];
    for (const b of R.BUCKET_ORDER) for (const id of d.order[b].slice()) {
      const s = d.songs[id];
      if (!s || id === flow.song.id || (flow.distinct || []).includes(id)) continue;
      if (R.songKey(s.title, s.artists, d.aliases) !== key) continue;
      d.order[b] = d.order[b].filter((x) => x !== id);
      for (const k of Object.keys(d.sources)) if (d.sources[k] === id) d.sources[k] = flow.song.id;
      for (const k of Object.keys(d.songAliases)) if (d.songAliases[k] === id) d.songAliases[k] = flow.song.id;
      if (!flow.song.note && s.note) flow.song.note = s.note;
      flow.absorbed.push(id); delete d.songs[id];
    }
  }

  // The polygon is rated: its score picks the bucket, and the new song is compared mostly with songs that feel like it.
  async function startRanking() {
    absorbDuplicates();
    const { p, bucket } = profileInfo(), data = flow.data, rt = flow.ratings, scores = R.scoresOf(data);
    flow.useProfile = true; flow.bucket = bucket; flow.history = [];
    flow.list = data.order[bucket].slice();
    const choose = (lo, hi, skipped) => R.pickSimilar(flow.list, data.songs, rt, data.axes, lo, hi, skipped);
    const fit = (lo, hi) => { let i = lo; while (i < hi && ((scores[flow.list[i]] || {}).score || 0) >= p) i++; return i; };   // below the songs that score at least as high
    flow.state = R.startInsertion(flow.list.length, R.pickPivot(flow.list, data.songs, flow.song, data.aliases), { max: MAX_QUESTIONS, choose, fit });
    if (flow.state.done) return finish();
    renderCompare();
  }

  async function pickBucket(bucket) {
    absorbDuplicates();
    flow.useProfile = false;
    flow.bucket = bucket;
    flow.history = [];
    flow.list = flow.data.order[bucket].slice();
    // First question: the same song by another artist, else a song by the same artist (if the pile has one), then normal binary search.
    flow.state = R.startInsertion(flow.list.length, R.pickPivot(flow.list, flow.data.songs, flow.song, flow.data.aliases));
    if (flow.state.done) return finish();
    renderCompare();
  }

  // Skip: I don't know the other song, so compare with a different one (not counted as a question).
  function skipSong() {
    flow.history.push(flow.state);
    flow.state = R.skip(flow.state);
    if (flow.state.done) return finish();
    renderCompare();
  }

  async function respond(ans) {
    flow.history.push(flow.state);
    flow.state = R.answer(flow.state, ans);
    if (flow.state.done) return finish();
    renderCompare();
  }

  // One step back: undo the last answer, or return from the first comparison to the bucket
  // choice, or from the bucket choice to the title/artist check (or out, if there was none).
  function goBack() {
    if (!flow) return;
    if (flow.bucket && flow.history.length) { flow.state = flow.history.pop(); return renderCompare(); }
    if (flow.bucket) { flow.bucket = null; flow.state = null; return renderStart(); }
    if (flow.fromConfirm) { flow.fromConfirm = false; flow.song = null; return renderConfirm(); }
    flow = null; lastShownId = undefined; renderIdle();
  }

  ui.addEventListener('click', (e) => {
    const el = e.target.closest('[data-a]');
    if (!el) return;
    const a = el.dataset.a;
    if (a === 'start') startFlow();
    else if (a === 'editsong') startEdit();
    else if (a === 'saveedit') saveEdit();
    else if (a === 'editcancel') { flow.mode = null; renderStart(); }
    else if (a === 'dismiss') { dismissed = true; ui.innerHTML = ''; lastShownId = undefined; }
    else if (a === 'back') goBack();
    else if (a === 'cancel') { flow = null; lastShownId = undefined; renderIdle(); }
    else if (a.startsWith('bucket:')) pickBucket(a.slice(7));
    else if (a === 'rankit') startRanking();
    else if (a === 'cyclebucket') { flow.bucketPick = R.BUCKET_ORDER[(R.BUCKET_ORDER.indexOf(profileInfo().bucket) + 1) % R.BUCKET_ORDER.length]; drawProfile(); }   // tap: Loved -> Fine -> Disliked -> ...
    else if (a === 'confirm') confirmSong();
    else if (a.startsWith('same:')) {
      const artists = parseArtists(root.getElementById('f-artist').value);
      linkTo(a.slice(5), artists);
    } else if (a.startsWith('chip:')) {
      root.getElementById('f-artist').value = flow.chipValues[Number(a.slice(5))];
    } else if (a === 'skip') skipSong();
    else if (a === 'new' || a === 'old' || a === 'tie') respond(a);
  });
  // Artist suggestions: up to 5 names from your library, matched against the name being typed (after the last comma).
  let suggIdx = -1;
  function showSugg() {
    const input = root.getElementById('f-artist'), box = root.getElementById('f-sugg');
    if (!input || !box || !flow) return;
    const parts = input.value.split(/[,，、]/), typed = parts[parts.length - 1].trim();
    const q = R.normText(typed), qp = R.nameText(typed);
    const all = [...R.knownArtists(flow.data).values()];
    const hits = (typed ? all.filter((n) => R.normText(n).includes(q) || R.nameText(n).includes(qp)) : all).filter((n) => R.normText(n) !== q);
    box.innerHTML = hits.map((n, i) => `<div data-v="${esc(n)}" class="${i === suggIdx ? 'on' : ''}">${esc(n)}</div>`).join('');
    box.hidden = !hits.length;
  }
  function pickSugg(v) {
    const input = root.getElementById('f-artist'), parts = input.value.split(/[,，、]/);
    parts[parts.length - 1] = v;
    input.value = parts.map((p) => p.trim()).filter(Boolean).join(', ');
    root.getElementById('f-sugg').hidden = true; suggIdx = -1; input.focus();
  }
  ui.addEventListener('input', (e) => { if (e.target.id === 'f-artist') { suggIdx = -1; showSugg(); } });
  ui.addEventListener('focusin', (e) => { if (e.target.id === 'f-artist') { suggIdx = -1; showSugg(); } });
  ui.addEventListener('mousedown', (e) => { const it = e.target.closest('#f-sugg [data-v]'); if (it) { e.preventDefault(); pickSugg(it.dataset.v); } });
  ui.addEventListener('keydown', (e) => {
    if (e.target.tagName !== 'INPUT') return;
    const box = root.getElementById('f-sugg');
    if (e.target.id === 'f-artist' && box && !box.hidden) {         // arrow keys / enter pick a suggestion
      const items = [...box.children];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); suggIdx = (suggIdx + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items.forEach((el, i) => el.classList.toggle('on', i === suggIdx)); items[suggIdx].scrollIntoView({ block: 'nearest' }); return;
      }
      if (e.key === 'Enter' && suggIdx >= 0) { e.preventDefault(); pickSugg(items[suggIdx].dataset.v); return; }
      if (e.key === 'Escape') { box.hidden = true; return; }
    }
    if (e.key === 'Enter' && flow) { if (flow.mode === 'edit') saveEdit(); else confirmSong(); }
  });

  // ---------- play counting ----------
  // A play counts once you've actually listened for 30 seconds (the same bar Spotify uses).
  // We measure listening by watching the progress timer tick forward, so pauses and
  // skipping ahead don't count, and a song that restarts from the top (repeat) counts again.
  const COUNT_AFTER_SECONDS = 30;
  const MAX_TICK = 5;                  // a forward jump bigger than this between checks is a seek, not listening
  let session = null;                  // { id, lastPos, listened, counted, playId, ts, saved }

  async function recordPlay(np, listened) {
    let result = null;
    const work = async () => {
      const { info, id, playId } = identify(np, await load());
      const d = await loadPlays();
      const e = d.counts[playId] || { n: 0, last: 0 };
      const now = Date.now();
      if (now - e.last < 5000) return;                 // two open player tabs would both see this play; count it once
      d.since = d.since || now;
      d.logSince = d.logSince || now;                  // plays before this have no timestamp, so "last 30 days" starts here
      d.counts[playId] = { n: e.n + 1, last: now, log: (e.log || []).concat(now), ls: (e.ls || []).concat([[now, Math.round(listened)]]) };   // history is kept for good (small data), so yearly views work   // ls: seconds listened per play, for "time listened"
      const du = readDurationSeconds();
      if (du) { d.dur = d.dur || {}; d.dur[playId] = du; }   // song length
      d.meta = d.meta || {};
      if (!id) d.meta[playId] = { title: info.title, artists: info.artists.map((a) => a.name) };   // so unranked songs can be listed
      await chrome.storage.local.set({ [PLAYS_KEY]: d });
      result = { playId, ts: now };
    };
    if (navigator.locks) await navigator.locks.request('song-ranker-plays', work); else await work();
    return result;
  }

  // Keep the seconds listened for this play up to date (every ~10 s, and when the song ends).
  async function saveListened(playId, ts, secs) {
    const work = async () => {
      const d = await loadPlays(), e = d.counts[playId];
      if (!e) return;
      const ls = e.ls || (e.ls = []), row = ls.find((x) => x[0] === ts);
      if (row) row[1] = Math.round(secs); else ls.push([ts, Math.round(secs)]);
      await chrome.storage.local.set({ [PLAYS_KEY]: d });
    };
    if (navigator.locks) await navigator.locks.request('song-ranker-plays', work); else await work();
  }
  function endSession() {
    if (session && session.ts && session.listened > session.saved) saveListened(session.playId, session.ts, session.listened).catch(() => {});
  }
  window.addEventListener('pagehide', endSession);

  function trackPlays() {
    const np = readNowPlaying();
    if (!np) { endSession(); session = null; return; }   // nothing playing
    const pos = readPositionSeconds();
    if (pos === null) return;
    const id = np.src || 'k:' + norm(np.title + '|' + np.artists.map((a) => a.name).join(','));
    if (!session || session.id !== id) { endSession(); session = { id, lastPos: pos, listened: 0, counted: false, playId: null, ts: null, saved: 0 }; return; }
    const delta = pos - session.lastPos;
    if (delta < -3 && pos < 5) { endSession(); session = { id, lastPos: pos, listened: 0, counted: false, playId: null, ts: null, saved: 0 }; return; }  // restarted
    if (delta > 0 && delta <= MAX_TICK) session.listened += delta;
    session.lastPos = pos;
    if (!session.counted && session.listened >= COUNT_AFTER_SECONDS) {
      session.counted = true;
      const s = session;
      recordPlay(np, s.listened).then((r) => { if (r) { s.playId = r.playId; s.ts = r.ts; s.saved = s.listened; } }).catch(() => {});   // errors: extension was reloaded; ignore
    } else if (session.ts && session.listened - session.saved >= 10) {
      session.saved = session.listened;
      saveListened(session.playId, session.ts, session.listened).catch(() => {});
    }
  }
  setInterval(() => { try { trackPlays(); } catch (e) { /* stale script after reload */ } }, 1000);

  // Poll: both sites are single-page apps and the now-playing bar updates in place.
  setInterval(() => { if (!flow && Date.now() > toastUntil) renderIdle(); }, 1000);
  renderIdle();
})();
