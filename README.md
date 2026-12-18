# Song Ranker

A Chrome extension for ranking the songs you hear on the [Spotify web player](https://open.spotify.com) and [YouTube Music](https://music.youtube.com). Answer a few "which do you prefer?" questions and each song slots into your personal list. Artists are ranked from your songs.

No Spotify or YouTube API, no login. It reads the now-playing bar, and all data stays in your browser.

## Features

- **Rank from the player.** Click the floating button to rank or re-rank the current song. The ranking panel has a pencil to fix the song's title or artist.
- **One list for both sites.** A song is identified by its title plus its artists, so ranking it on one site ranks it on the other.
- **songs & stats page.** Click the toolbar icon: sort, search and drag songs (reordering keeps an undo copy; or show only songs added in the last 7 or 30 days), browse and sort artists (with listening time), light or dark theme.
- **Listening log.** Plays (30 seconds each) summarised by week (the default), month or year: listening time (plays over a minute), top songs, artists, calendar. Click a day to see its time of day. **Share** turns the period into one image card (plays, top 3 repeated, top 2 rated, artists, new songs, bottom 2) to download or copy.
- **Export.** CSV or a full JSON backup, including play history.

## Install

1. Go to `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Play a song on Spotify or YouTube Music and click **Rank**.

No build step. After editing the code, reload the extension and refresh the player tab.

## How ranking works

Inspired by [Beli](https://beliapp.com), which ranks restaurants the same way.

1. **Pick a bucket.** Loved it (6.7–10), It was fine (3.4–6.6), or Didn't like it (0–3.3). Higher buckets always rank above lower ones.
2. **Compare.** You're shown the new song against one in that bucket and pick the one you prefer. Each answer halves the options, so it takes about log₂(*n*) + 1 questions. A song by the same artist is the first comparison.
3. **Score.** The best song in a bucket gets the top of its range, the worst the bottom, and the rest are spread evenly:

```
score = hi − (index / (n − 1)) × (hi − lo)
```

## How artist scores work

An artist needs at least 5 ranked songs. Their score is the average of their song scores, pulled toward your overall average by 10 phantom songs, so more ranked songs earns a higher score.

Songs you've listened to for longer count more: each hour of listening adds one song's worth of weight (up to 2 extra per song).

```
artist score = (Σ weight × song score + 10 × overall average) / (Σ weight + 10),  weight = 1 + hours listened (max +2)
```

A collab counts fully for every artist on it.

## Limitations

- Song info comes from the web players' markup. If a site changes it, update `readSpotify` and `readYtm` in `content.js`.
- Web players only, not the desktop or mobile apps.
- Data lives in the browser profile, so export a backup to keep it safe.
