// Pure ranking logic. No DOM / chrome.* here so it can be unit-tested in node.
(function (root) {
  const isNode = typeof module !== 'undefined' && module.exports;
  const T = isNode ? require('./tradsimp.js') : root.TradSimp;
  const P = isNode ? require('./pinyin.js') : root.Pinyin;
  const NAMES = isNode ? require('./artist-names.js') : root.ArtistNames;

  // Score ranges per bucket (same idea as Beli's red / yellow / green bands).
  const BUCKETS = {
    love:    { label: 'Loved it',        lo: 6.7, hi: 10.0 },
    fine:    { label: 'It was fine',     lo: 3.4, hi: 6.6 },
    dislike: { label: "Didn't like it",  lo: 0.0, hi: 3.3 },
  };
  const BUCKET_ORDER = ['love', 'fine', 'dislike'];

  const round2 = (x) => Math.round(x * 100) / 100;

  // Score for the song at `index` (0 = best) in a bucket holding n songs.
  function scoreAt(bucket, index, n) {
    const { lo, hi } = BUCKETS[bucket];
    if (n <= 1) return round2((lo + hi) / 2);
    return round2(hi - (index / (n - 1)) * (hi - lo));
  }

  // ---- Names, keys and matching ------------------------------------------
  // A song is identified by its normalized title plus its normalized artist names, so
  // the same song on Spotify and YouTube Music is one song, while a cover by someone
  // else is a different one. Artist IDs are ignored: they differ between the sites.

  // Compare-only form of a string: full-width -> half-width, Traditional -> Simplified,
  // lower case, accents and punctuation/spaces dropped. Never used for display.
  function normText(s) {
    let x = T.toSimplified(String(s || '').normalize('NFKC')).toLowerCase();
    x = x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
    return x.replace(/[^\p{L}\p{N}]+/gu, '');
  }
  // Spotify often adds an English translation to a Chinese title: "晴天 - Sunny Day",
  // "晴天 (Sunny Day)". YouTube Music shows just the Chinese. Drop a trailing all-English part when
  // the title has Chinese (or Japanese/Korean) text, unless it's a version marker (remix, acoustic, ...).
  const CJK_ANY = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/;
  const VERSION_WORD = /remix|\bmix\b|cover|acoustic|instrumental|demo|\bver\b|version|\bedit\b|piano|karaoke|live|feat|\bft\b|\bvs\b|remaster|slowed|sped|reprise/i;
  // "(某某概念专辑《某专辑》作品)", "(《某剧》插曲)": a trailing note naming an album or show.
  function stripSourceNote(t) {
    const s = t.replace(/\s*[\(（][^()（）]*《[^》]*》[^()（）]*[\)）]\s*$/, '').trim();
    return s || t;
  }
  function stripTranslation(t) {
    if (!CJK_ANY.test(t)) return t;
    const s = t
      .replace(/\s+[-–—]\s+([A-Za-z0-9][^\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]*)$/, (m, g) => (VERSION_WORD.test(g) ? m : ''))
      .replace(/\s*[\(（]\s*([A-Za-z0-9][^\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af()（）]*?)\s*[\)）]\s*$/, (m, g) => (VERSION_WORD.test(g) ? m : ''))
      .trim();
    return CJK_ANY.test(s) ? s : t;
  }

  // Drop "(feat. X)", "- Remastered 2011" and "- Live" / "(Live)" / "(现场)" suffixes, so the studio and live
  // versions of a song (and the two sites' ways of writing it) are one song. Covers and remixes stay.
  function cleanTitle(t) {
    return stripTranslation(stripSourceNote(String(t || '')))
      .replace(/\s*[-–—]\s*(?:live|现场|現場)\b.*$/i, ' ')
      .replace(/\s*[-–—]\s*(?:现场|現場).*$/, ' ')
      .replace(/[\(\[（【]\s*(?:live|现场|現場)[^\)\]）】]*[\)\]）】]/gi, ' ')
      .replace(/[\(\[（【]\s*(?:feat\.?|ft\.?|featuring)\s[^\)\]）】]*[\)\]）】]/gi, ' ')
      .replace(/\s[-–—]\s*(?:\d{4}\s*)?(?:digital\s*)?remaster(?:ed)?(?:\s*\d{4})?(?:\s*version)?\s*$/i, ' ')
      .replace(/[\(\[（]\s*(?:\d{4}\s*)?(?:digital\s*)?remaster(?:ed)?[^\)\]）]*[\)\]）]/gi, ' ');
  }
  // The title as shown and stored: same as the page's, minus "- Live" / "(Live)" / "(现场)", since a live
  // and studio version count as one song here. (Remaster and feat. notes are kept for display.)
  function displayTitle(t) {
    const out = stripTranslation(stripSourceNote(String(t || '')))
      .replace(/\s*[-–—]\s*live\b.*$/i, '')
      .replace(/\s*[-–—]\s*(?:现场|現場).*$/, '')
      .replace(/\s*[\(\[（【]\s*(?:live|现场|現場)[^\)\]）】]*[\)\]）】]/gi, '')
      .replace(/\s+/g, ' ').trim();
    return out || String(t || '').trim();
  }
  // Chinese characters are compared as pinyin too, so a romanized "Qing Tian" matches "晴天".
  const titleKey = (t) => P.toPinyin(normText(cleanTitle(t)) || normText(t)) || String(t || '').toLowerCase();
  // aliases = { artistKey: artistKey } from "same artist" answers; follow the chain.
  function resolveKey(key, aliases) {
    let k = key, i = 0;
    for (;;) {
      const next = (aliases && aliases[k]) || BUILTIN[k];     // your answers win over the built-in list
      if (!next || next === k || i++ >= 20) return k;
      k = next;
    }
  }
  // Artist names are compared as toneless pinyin when Chinese, so 张三 = Zhang San = zhang san.
  const nameText = (name) => P.toPinyin(normText(name));
  const rawArtistKey = (a) => 'n:' + (nameText(a.name) || String(a.name || '').toLowerCase());
  // Built-in groups of names for one artist (stage names): every name maps to the group's first.
  const BUILTIN = {};
  for (const g of (NAMES && NAMES.GROUPS) || []) {
    const keys = g.map((n) => 'n:' + nameText(n));
    keys.slice(1).forEach((k) => { if (k !== keys[0]) BUILTIN[k] = keys[0]; });
  }
  // Other spellings of a name: Western vs Chinese order ("San Zhang" / 张三 = "Zhang San").
  function nameVariants(name) {
    const plain = String(name || '').normalize('NFKC');
    const base = nameText(name), out = new Set();
    const latinPart = plain.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const cjkPart = Array.from(T.toSimplified(plain)).filter((c) => /[\u3400-\u9fff]/.test(c)).join('');
    if (cjkPart.length >= 2 && latinPart.length >= 3) { out.add(latinPart); out.add(P.toPinyin(cjkPart)); }   // "乐队123" -> "123", "乐队"
    if (/[\u3400-\u9fff]/.test(plain)) {
      const chars = Array.from(T.toSimplified(plain).replace(/[^\p{L}\p{N}]+/gu, ''));
      if (chars.length >= 3 && chars.length <= 4) out.add(P.toPinyin(chars.slice(1).join('')) + P.toPinyin(chars[0]));
    } else {
      const toks = plain.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      if (toks.length >= 2 && toks.length <= 4) {
        out.add([toks[toks.length - 1], ...toks.slice(0, -1)].join(''));
        out.add([...toks.slice(1), toks[0]].join(''));
      }
    }
    // "某某乐队" / "某某": a trailing band word (乐队, 樂團, 组合, band, ...) doesn't change who it is
    const bare = T.toSimplified(plain).replace(/[^\p{L}\p{N}]+/gu, '').replace(/(乐队|樂隊|乐团|樂團|组合|組合|乐團|樂队)$/u, '');
    if (bare && bare !== T.toSimplified(plain).replace(/[^\p{L}\p{N}]+/gu, '')) out.add(P.toPinyin(bare.toLowerCase()));
    const bareLatin = plain.toLowerCase().replace(/\s+(band|official)$/, '').replace(/[^a-z0-9]+/g, '');
    if (/\s(band|official)$/i.test(plain) && bareLatin) out.add(bareLatin);
    out.delete(base);
    return [...out];
  }
  const rekey = (k) => (k.startsWith('n:') ? 'n:' + P.toPinyin(k.slice(2)) : k);   // keys saved before pinyin matching
  // Base keys of the artists in the library last passed to normalizeData; lets a new name be matched to
  // one of them through its variants (乐队123 -> 123) without knowing about it in advance.
  let LIB = new Set();
  function artistKey(a, aliases) {
    const raw = rawArtistKey(a);
    let k = resolveKey(raw, aliases);
    if (k === raw && !LIB.has(raw)) for (const v of nameVariants(a.name)) if (LIB.has('n:' + v)) { k = resolveKey('n:' + v, aliases); break; }
    return k;
  }
  function songKey(title, artists, aliases) {
    const ks = [...new Set((artists || []).map((a) => artistKey(a, aliases)))].sort();
    return titleKey(title) + '|' + ks.join(',');
  }

  // data = { songs, order, aliases, sources, songAliases, distinct }
  //   sources:     'sp:<trackId>' / 'yt:<videoId>' -> song id (a confirmed link, wins over matching)
  //   songAliases: song key -> song id (answers to "is this the same song?")
  //   distinct:    '<songId>|<songKey>' -> true (answers of "different song")
  // Safe to call on old data; it only fills in what is missing.
  function normalizeData(d) {
    d = d || {};
    const out = {
      songs: d.songs || {}, order: { love: [], fine: [], dislike: [], ...(d.order || {}) },
      aliases: d.aliases || {}, sources: d.sources || {}, songAliases: d.songAliases || {}, distinct: d.distinct || {},
      names: d.names || {}, prefs: d.prefs || {},      // names: artist key -> the name you want shown; prefs.names: 'native' (own script first, default) or 'as-saved'
    };
    const al = {};
    for (const [k, v] of Object.entries(out.aliases)) { const nk = rekey(k), nv = rekey(v); if (nk !== nv) al[nk] = nv; }
    out.aliases = al;
    // Link artists in your library that are the same name in another order. Recomputed each time; never overrides your answers.
    const names = new Map();
    for (const s of Object.values(out.songs)) for (const a of s.artists || []) { const k = rawArtistKey(a); if (!names.has(k)) names.set(k, a.name); }
    LIB = new Set(names.keys());
    for (const [k, name] of names) for (const v of nameVariants(name)) {
      const vk = 'n:' + v;
      if (out.aliases[vk] || out.aliases[k] || BUILTIN[vk]) continue;
      if (names.has(vk)) { const [hi, lo] = k > vk ? [k, vk] : [vk, k]; if (!out.aliases[hi]) out.aliases[hi] = lo; }   // both are in your library: same artist
      else out.aliases[vk] = k;                                                                                     // not seen yet: point it at this one
    }
    for (const id of Object.keys(out.songs))               // songs ranked before YouTube Music support used Spotify track ids
      if (/^[A-Za-z0-9]{22}$/.test(id) && !out.sources['sp:' + id]) out.sources['sp:' + id] = id;
    return out;
  }

  // Id of the ranked song this is, or null. Needs known artists to match by name.
  function findSong(data, { src, title, artists }) {
    if (src && data.sources[src] && data.songs[data.sources[src]]) return data.sources[src];
    if (!artists || !artists.length) return null;
    const key = songKey(title, artists, data.aliases);
    const al = data.songAliases[key];
    if (al && data.songs[al]) return al;
    for (const id of Object.keys(data.songs)) {
      const s = data.songs[id];
      if (s.artists && s.artists.length && songKey(s.title, s.artists, data.aliases) === key) return id;
    }
    return null;
  }

  // Ranked songs with the same title but other artists: possibly the same song under
  // a different spelling of the artist (张三 / Zhang San), possibly a cover.
  function sameTitleSongs(data, title, artists) {
    const tk = titleKey(title), key = songKey(title, artists, data.aliases);
    return Object.keys(data.songs).filter((id) => {
      const s = data.songs[id];
      return titleKey(s.title) === tk && !data.distinct[id + '|' + key] && songKey(s.title, s.artists || [], data.aliases) !== key;
    });
  }

  // Artists already in your library: Map(resolved key -> display name).
  function knownArtists(data) {
    const m = new Map();
    for (const id of Object.keys(data.songs))
      for (const a of data.songs[id].artists || []) {
        const k = artistKey(a, data.aliases);
        if (!m.has(k)) m.set(k, a.name);
      }
    return m;
  }
  // How an artist is shown. Your own choice for that artist wins; otherwise, unless prefs.names is 'as-saved',
  // a spelling in the artist's own script (Chinese, Korean, Japanese, ...) is used when we know one (seen on another song, or in the built-in stage-name list).
  const hasNative = (n) => [...String(n)].some((ch) => /\p{L}/u.test(ch) && !/\p{Script=Latin}/u.test(ch));   // a letter that isn't Latin (Chinese, Korean, Japanese, Cyrillic, ...)
  function nameResolver(data) {
    const nativeFirst = !(data.prefs && data.prefs.names === 'as-saved');
    const seen = new Map(), groups = new Map();
    for (const s of Object.values(data.songs)) for (const a of s.artists || []) {
      const k = artistKey(a, data.aliases), m = seen.get(k) || new Map();
      m.set(a.name, (m.get(a.name) || 0) + 1); seen.set(k, m);
    }
    for (const g of (NAMES && NAMES.GROUPS) || []) {
      const k = resolveKey(rawArtistKey({ name: g[0] }), data.aliases), list = groups.get(k) || [];
      groups.set(k, list.concat(g)); 
    }
    const cache = new Map();
    return (a) => {
      const k = artistKey(a, data.aliases);
      if (data.names && data.names[k]) return data.names[k];
      if (!cache.has(k)) {
        // one name per artist everywhere: native-first picks a native spelling if any is known, "as saved" the most-used spelling
        const saved = [...(seen.get(k) || new Map()).entries()].sort((x, y) => y[1] - x[1]).map((e) => e[0]);
        cache.set(k, nativeFirst ? saved.concat(groups.get(k) || []).find(hasNative) || null : saved[0] || null);
      }
      return cache.get(k) || a.name;
    };
  }

  // Library artists whose name appears inside a (messy) title.
  function artistsInText(data, text) {
    const t = normText(text), found = [];
    for (const [key, name] of knownArtists(data)) {
      const n = normText(name);
      const min = /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(n) ? 2 : 4;
      if (n.length >= min && t.includes(n)) found.push({ key, name });
    }
    return found;
  }

  // Record that `artists` on `src` is the already-ranked song `id`.
  function linkSong(data, src, id, artists) {
    if (src) data.sources[src] = id;
    const song = data.songs[id];
    if (!song || !artists || !artists.length) return;
    data.songAliases[songKey(song.title, artists, data.aliases)] = id;
    // "Zhang San" vs "张三": if the same number of artists differ on each side, pair them in credit order.
    const mine = new Map((artists || []).map((a) => [artistKey(a, data.aliases), a]));
    const theirs = new Map((song.artists || []).map((a) => [artistKey(a, data.aliases), a]));
    const onlyMine = [...mine.keys()].filter((k) => !theirs.has(k));
    const onlyTheirs = [...theirs.keys()].filter((k) => !mine.has(k));
    if (onlyMine.length && onlyMine.length === onlyTheirs.length)         // same credits in the same order: pair them up
      onlyMine.forEach((k, i) => { data.aliases[rawArtistKey(mine.get(k))] = onlyTheirs[i]; });
  }

  // Songs that are really the same song (same title and artists once normalized) are folded into
  // the best-ranked copy. Returns { removed id: kept id }.
  function foldDuplicates(data) {
    const seen = new Map(), folded = {};
    for (const b of BUCKET_ORDER) for (const id of data.order[b].slice()) {
      const s = data.songs[id];
      if (!s || !s.artists || !s.artists.length) continue;     // unknown artists can't be matched safely
      const key = songKey(s.title, s.artists, data.aliases);
      if (!seen.has(key)) { seen.set(key, id); continue; }
      const keep = seen.get(key);
      folded[id] = keep;
      data.order[b] = data.order[b].filter((x) => x !== id);
      delete data.songs[id];
      for (const k of Object.keys(data.sources)) if (data.sources[k] === id) data.sources[k] = keep;
      for (const k of Object.keys(data.songAliases)) if (data.songAliases[k] === id) data.songAliases[k] = keep;
    }
    return folded;
  }

  // Merge artist `fromKey` into `toKey`, then fold together songs that became identical.
  // Returns { old song id: kept song id } for the songs that were folded.
  function mergeArtists(data, fromKey, toKey) {
    const from = resolveKey(fromKey, data.aliases), to = resolveKey(toKey, data.aliases);
    if (from === to) return {};
    for (const k of Object.keys(data.aliases)) if (data.aliases[k] === from) data.aliases[k] = to;
    data.aliases[from] = to;
    return foldDuplicates(data);
  }

  // Plays recorded under an old-style id ("k:title|artists") that no longer names a song: if a ranked
  // song has the same title and artists under today's matching rules, move the plays onto it.
  function relinkPlays(data, plays) {
    let moved = 0;
    const byKey = new Map();
    for (const id of Object.keys(data.songs)) { const s = data.songs[id]; if (s.artists && s.artists.length) byKey.set(songKey(s.title, s.artists, data.aliases), id); }
    for (const id of Object.keys(plays.counts || {})) {
      if (data.songs[id] || !id.startsWith('k:')) continue;
      const cut = id.lastIndexOf('|');
      if (cut < 0) continue;
      const title = id.slice(2, cut), arts = id.slice(cut + 1).split(',').filter(Boolean);
      if (!arts.length) continue;
      const key = titleKey(title) + '|' + [...new Set(arts.map((k) => resolveKey(rekey(k.startsWith('n:') ? k : 'n:' + P.toPinyin(normText(k))), data.aliases)))].sort().join(',');
      const target = byKey.get(key);
      if (target) { mergePlayEntries(plays, id, target); moved++; }
    }
    return moved;
  }

  // ---- Reading titles from the players ----------------------------------------
  const NOISE = /official|\bm\/?v\b|music video|lyrics?|audio|\bhd\b|4k|visuali[sz]er|纯享|純享|完整版|官方|歌词|歌詞|高清|正式版|首播/i;
  // Pull the song title out of a YouTube-style title. messy = it needed cleaning, so a
  // person should look at it. artistHint = text before " - " ("Artist - Title").
  function parseTrackTitle(raw) {
    const orig = String(raw || '').trim();
    const q = orig.match(/《([^《》]+)》/);                    // 【纯享版】某某…一首《某歌》甜到爆表 -> 某歌
    // ...but not a 《》 inside brackets: "某歌 (某某概念专辑《某专辑》作品)" is a song with an album note
    const open = q ? (orig.slice(0, q.index).match(/[\(（]/g) || []).length - (orig.slice(0, q.index).match(/[\)）]/g) || []).length : 0;
    if (q && open <= 0) return { title: q[1].trim(), artistHint: null, messy: true };
    let messy = false;
    let s = orig.replace(/【[^】]*】|\[[^\]]*\]|（[^）]*）|\([^)]*\)/g, (g) => {
      if (g[0] === '【' || NOISE.test(g)) { messy = true; return ' '; }
      return g;
    });
    s = s.replace(/\s*(?:official\s*)?(?:m\/?v|music video|lyric video|audio)\s*$/i, () => { messy = true; return ''; })
      .replace(/\s+/g, ' ').trim();
    if (NOISE.test(s) || [...s].length > 40) messy = true;
    const parts = cleanTitle(s).trim().split(/\s+[-–—|｜]\s+/);
    if (parts.length === 2 && parts[0] && parts[1]) return { title: parts[1].trim(), artistHint: parts[0].trim(), messy };
    return { title: s || orig, artistHint: null, messy };
  }
  const cleanChannel = (n) => String(n || '').replace(/\s*-\s*Topic\s*$/i, '').trim();

  // np = { title, artists:[{name}], isVideo, channel } as read from the page.
  // Returns what we think the song is, and whether a person should confirm it.
  // On YouTube Music a video's "artist" is the uploader's channel, so it is never used as the artist.
  function interpret(np, site) {
    if (site !== 'ytm') return { title: displayTitle(np.title), artists: np.artists, needsConfirm: false, artistHint: null, channel: null };
    const p = parseTrackTitle(np.title);
    const needsConfirm = !!np.isVideo || p.messy;
    return {
      title: displayTitle(needsConfirm ? p.title : np.title.trim()),
      artists: np.isVideo ? [] : np.artists,
      needsConfirm, artistHint: p.artistHint, channel: np.channel ? cleanChannel(np.channel) : null,
    };
  }

  // ---- Play log ---------------------------------------------------------
  // plays = { since, logSince, counts: { id: { n, last, log: [timestamps] } }, meta: { id: { title, artists: [names] } } }
  // `log` is what makes "last N days" possible; `meta` keeps title/artists for songs you
  // played but never ranked.
  const DAY = 864e5;
  // Plays with a timestamp in [start, end), per song, most recent timestamp included.
  function playsBetween(plays, start, end) {
    const out = [];
    for (const [id, e] of Object.entries((plays && plays.counts) || {})) {
      const hits = (e.log || []).filter((t) => t >= start && t < end);
      if (hits.length) out.push({ id, n: hits.length, last: Math.max(...hits) });
    }
    return out;
  }
  const recentPlays = (plays, days = 30, now = Date.now()) => playsBetween(plays, now - days * DAY, Infinity);
  // Listening time in [start, end), from plays.counts[id].ls = [[timestamp, seconds listened], ...].
  // A play you listened to for at least `minSecs` (a minute) counts as the song's full length (plays.dur, saved from
  // the player); if the length isn't known, the seconds actually listened. Shorter plays add nothing.
  // Plays from before seconds were recorded have no `ls` entry, so they can't be counted.
  function listenedBySong(plays, start, end, minSecs = 60) {
    const dur = (plays && plays.dur) || {}, out = {};
    for (const [id, e] of Object.entries((plays && plays.counts) || {}))
      for (const [ts, secs] of e.ls || []) if (ts >= start && ts < end && secs >= minSecs) out[id] = (out[id] || 0) + (dur[id] > 0 ? dur[id] : secs);
    return out;
  }
  const listenedBetween = (plays, start, end, minSecs = 60) =>
    Object.values(listenedBySong(plays, start, end, minSecs)).reduce((t, x) => t + x, 0);
  // Fold the plays of `from` into `to` (same song under two ids).
  function mergePlayEntries(plays, from, to) {
    const o = plays.counts[from];
    if (!o || from === to) return;
    const c = plays.counts[to] || { n: 0, last: 0 };
    plays.counts[to] = { n: c.n + o.n, last: Math.max(c.last, o.last), log: (c.log || []).concat(o.log || []).sort((a, b) => a - b), ls: (c.ls || []).concat(o.ls || []) };
    delete plays.counts[from];
    if (plays.meta) delete plays.meta[from];
    if (plays.dur && plays.dur[from]) { plays.dur[to] = plays.dur[to] || plays.dur[from]; delete plays.dur[from]; }
  }

  // One-off cleanup of saved data when the matching rules change: clean titles, merge songs that are now
  // the same song, re-attach plays recorded under old ids, fill in "added" dates. Mutates data and plays.
  function tidy(data, plays) {
    // Songs that are saved but missing from every ranking list can't be seen anywhere: put them back at the end
    // of the bucket they were in (their position is lost, but the song is not).
    let restored = 0;
    const listed = new Set(BUCKET_ORDER.flatMap((b) => data.order[b]));
    for (const id of Object.keys(data.songs)) {
      if (listed.has(id)) continue;
      const b = BUCKET_ORDER.includes(data.songs[id].bucket) ? data.songs[id].bucket : 'fine';
      data.order[b].push(id); restored++;
    }
    const folded = foldDuplicates(data);
    for (const [oldId, keep] of Object.entries(folded)) mergePlayEntries(plays, oldId, keep);
    const moved = relinkPlays(data, plays);
    let retitled = 0, addedFilled = 0;
    for (const s of Object.values(data.songs)) {
      const t = displayTitle(s.title);
      if (t !== s.title) { s.title = t; retitled++; }
      if (!s.addedAt && s.rankedAt) { s.addedAt = s.rankedAt; addedFilled++; }   // best guess for songs ranked before addedAt existed
    }
    for (const m of Object.values(plays.meta || {})) if (m && m.title) m.title = displayTitle(m.title);
    const merged = Object.keys(folded).length;
    return { retitled, merged, moved, addedFilled, restored, changed: !!(retitled || merged || moved || addedFilled || restored) };
  }

  // ---- Binary insertion -------------------------------------------------
  // state = { lo, hi, done, pos, pivot }. The new song belongs at an index in [lo, hi].
  // `pivot` (optional) forces the FIRST comparison to be against the song at that
  // index instead of the middle one; after the first answer it is dropped and the
  // search continues as a normal binary search.
  function startInsertion(n, pivot = null) {
    if (n === 0) return { lo: 0, hi: 0, done: true, pos: 0, pivot: null };
    const ok = pivot != null && pivot >= 0 && pivot < n;
    return { lo: 0, hi: n, done: false, pos: null, pivot: ok ? pivot : null };
  }
  const midIndex = (s) => (s.pivot != null ? s.pivot : Math.floor((s.lo + s.hi) / 2));

  // answer: 'new' (new song is better), 'old' (existing song is better), 'tie'
  function answer(s, ans) {
    const mid = midIndex(s);
    let lo = s.lo, hi = s.hi;
    if (ans === 'new') hi = mid;
    else if (ans === 'old') lo = mid + 1;
    else if (ans === 'tie') { lo = hi = mid + 1; } // slot just below the one it tied with
    else throw new Error('bad answer ' + ans);
    return lo >= hi ? { lo, hi, done: true, pos: lo, pivot: null } : { lo, hi, done: false, pos: null, pivot: null };
  }
  // Worst-case number of questions still to come (including the current one).
  function remainingSteps(s) {
    if (s.done) return 0;
    if (s.pivot != null) {
      const slots = Math.max(s.pivot + 1 - s.lo, s.hi - s.pivot);
      return 1 + Math.ceil(Math.log2(slots));
    }
    return Math.ceil(Math.log2(s.hi - s.lo + 1));
  }

  // First-question choice, so the new song is compared with its closest relatives first:
  //  1. the same song by another artist (a cover or the original), if the pile has one;
  //  2. otherwise a song by the same artist.
  // Either way the one closest to the middle, so the search stays efficient.
  // Returns an index into `list`, or null if there is no relative in this pile.
  function pickPivot(list, songs, song, aliases) {
    if (!song) return null;
    const middle = Math.floor(list.length / 2);
    const closest = (pred) => {
      let best = null;
      list.forEach((id, i) => {
        const s = songs[id];
        if (!s || !pred(s)) return;
        if (best === null || Math.abs(i - middle) < Math.abs(best - middle)) best = i;
      });
      return best;
    };
    const tk = titleKey(song.title);
    const sameSong = closest((s) => titleKey(s.title) === tk);
    if (sameSong !== null) return sameSong;
    const mine = new Set((song.artists || []).map((a) => artistKey(a, aliases)));
    if (!mine.size) return null;
    return closest((s) => (s.artists || []).some((a) => mine.has(artistKey(a, aliases))));
  }

  // ---- Scores -----------------------------------------------------------
  // order = { love: [ids], fine: [ids], dislike: [ids] }  (best first in each)
  // returns { [id]: { score, bucket, rank } }, rank is 1-based overall.
  function computeScores(order) {
    const out = {};
    let rank = 1;
    for (const b of BUCKET_ORDER) {
      const list = order[b] || [];
      list.forEach((id, i) => {
        out[id] = { score: scoreAt(b, i, list.length), bucket: b, rank: rank++ };
      });
    }
    return out;
  }

  // An artist only gets a rank/score once enough of their songs are ranked.
  const MIN_ARTIST_SONGS = 5;

  // How strongly artist scores lean on volume. The score behaves like an average
  // that includes this many extra "phantom" songs at your overall average, so an
  // artist has to rank many songs to pull far from that average. Bigger number =
  // more reward for having more ranked songs; smaller = closer to the plain average.
  const ARTIST_PRIOR_WEIGHT = 10;

  // Artist score = average of their songs' scores (a collab counts fully for
  // every credited artist), pulled toward your overall average by `k` phantom
  // songs, so artists with more ranked songs earn more of their average. Artists with fewer than `minSongs`
  // ranked songs come back unranked (rank: null, score: null), listed after
  // the ranked ones.
  // `secs` (optional, id -> seconds listened) adds weight: each hour listened to a song counts as one more song of
  // evidence for its artists, up to +TIME_WEIGHT_CAP per song, so songs you actually listen to count more.
  const TIME_WEIGHT_CAP = 2;
  function artistScores(songs, scores, aliases = {}, k = ARTIST_PRIOR_WEIGHT, minSongs = MIN_ARTIST_SONGS, secs = {}) {
    const ids = Object.keys(scores);
    if (!ids.length) return [];
    const prior = ids.reduce((a, id) => a + scores[id].score, 0) / ids.length;
    const map = new Map();
    for (const id of ids) {
      const song = songs[id];
      if (!song) continue;
      const list = song.artists && song.artists.length ? song.artists : [{ name: 'Unknown artist' }];
      const uniq = new Map();
      for (const a of list) {
        const key = artistKey(a, aliases);
        if (!uniq.has(key)) uniq.set(key, a);
      }
      for (const [key, a] of uniq) {
        if (!map.has(key)) map.set(key, { key, name: a.name, sum: 0, wsum: 0, w: 0, n: 0, songIds: [] });
        const e = map.get(key);
        if (rawArtistKey(a) === key) e.name = a.name;      // show the name the merged artists were merged into
        const w = 1 + Math.min(TIME_WEIGHT_CAP, (secs[id] || 0) / 3600);
        e.sum += scores[id].score; e.wsum += w * scores[id].score; e.w += w; e.n += 1; e.songIds.push(id);
      }
    }
    const all = [...map.values()].map((e) => {
      const ranked = e.n >= minSongs;
      return {
        key: e.key, name: e.name, n: e.n, songIds: e.songIds, ranked,
        avg: round2(e.sum / e.n),
        score: ranked ? round2((e.wsum + k * prior) / (e.w + k)) : null,
        rank: null,
      };
    });
    const ranked = all.filter((e) => e.ranked)
      .sort((a, b) => b.score - a.score || b.n - a.n || a.name.localeCompare(b.name));
    ranked.forEach((e, i) => { e.rank = i + 1; });
    const unranked = all.filter((e) => !e.ranked)
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    return ranked.concat(unranked);
  }

  const api = { nameResolver, listenedBetween, listenedBySong, tidy, nameText, displayTitle, playsBetween, foldDuplicates, relinkPlays, recentPlays, mergePlayEntries, normText, titleKey, artistKey, songKey, normalizeData, findSong, sameTitleSongs, knownArtists, artistsInText, linkSong, mergeArtists, parseTrackTitle, interpret, BUCKETS, BUCKET_ORDER, scoreAt, startInsertion, midIndex, answer, remainingSteps, pickPivot, computeScores, artistScores, TIME_WEIGHT_CAP, MIN_ARTIST_SONGS, ARTIST_PRIOR_WEIGHT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SongRanker = api;
})(typeof window !== 'undefined' ? window : globalThis);
