# Song Ranker

A Chrome extension for ranking the songs you hear on the [Spotify web player](https://open.spotify.com) and [YouTube Music](https://music.youtube.com). Rate a song, answer a few "which do you prefer?" questions, and it slots into your personal list. Artists are ranked from your songs.

No Spotify or YouTube API, no login. It reads the now-playing bar, and all data stays in your browser.

## Features

- **Rank from the player.** Click the floating button to rank or re-rank the current song. A pencil fixes its title or artist.
- **One list for both sites.** A song is its title plus its artists, so ranking it on one site ranks it on the other.
- **Song profiles.** Drag a polygon's corners (1–5 per axis: lyrics, singing, melody by default; **set axes** for your own). Click a song on the songs page to edit its profile, notes, title and artists (a match offers to merge) or open it on Spotify or YouTube Music.
- **Songs & stats page** (toolbar icon). Sort, search, drag to reorder, filter recently added; browse artists with listening time and an average polygon.
- **Suggest.** A record player picks five loved songs you haven't played lately. Tap an axis tag ("more energy") to steer it; ✕ hides a song for 7 days, then 14, 28… up to 128.
- **Listening log.** Plays (30 s each) by week, month or year: listening time, top songs and artists, calendar. **Share** makes an image card.
- **Export and reset.** CSV or a full JSON backup with play history. **data ▾ → re-rank everything** clears rankings but keeps listening history; songs stay listed to rank again one by one (undoable).

## Install

1. Go to `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Play a song on Spotify or YouTube Music and click **Rank**.

No build step. After editing the code, reload the extension and refresh the player tab.

## How ranking works

Inspired by [Beli](https://beliapp.com), which ranks restaurants the same way.

1. **Rate.** The polygon's average suggests a bucket: Loved it (3.5 or more), It was fine (2.25 or more), Didn't like it. Tap the bucket name to change it. Scores per bucket: 6.7–10, 3.4–6.6, 0–3.3, and higher buckets always rank above lower ones.
2. **Compare.** Pick the song you prefer, at most 4 times (**skip** if you don't remember one): first the same song by another artist or a song by the same artist, then songs with a similar polygon. It lands where its profile fits in what's left.
3. **Score.** Songs are spread evenly by position within a bucket; a rated song is three quarters that and a quarter its profile score (1 is 0, 3 is 5, 5 is 10). Scores never rise down the list, so songs whose profile disagrees with your order are averaged together.

```
score = ¾ × (hi − (index / (n − 1)) × (hi − lo)) + ¼ × profile score
```

Unrated songs use position only. Untick **rate with profile** to rank by comparisons alone (bucket question, full search); ratings are kept.

## How artist scores work

An artist needs at least 5 ranked songs. Their score is the average of their song scores, pulled toward your overall average by 10 phantom songs. Songs you've listened to longer count more (each hour adds one song's weight, up to 2 extra):

```
artist score = (Σ weight × song score + 10 × overall average) / (Σ weight + 10)
```

A collab counts fully for every artist on it.

## Limitations

- Song info comes from the web players' markup. If a site changes it, update `readSpotify` and `readYtm` in `content.js`.
- Web players only, not the desktop or mobile apps.
- Data lives in the browser profile, so export a backup to keep it safe.
