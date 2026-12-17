# Song Ranker

A Chrome extension for ranking the songs you hear on the [Spotify web player](https://open.spotify.com) and [YouTube Music](https://music.youtube.com). You answer a few "which do you prefer?" questions and each song slots into your personal ranked list. Artists are ranked automatically from your song rankings.

It doesn't use the Spotify or YouTube APIs, so there's no login or API key. It reads the song title and artists from the now-playing bar on the page. All data stays in your browser, and nothing is sent anywhere.

## Features

- **Rank from the player.** A floating button appears while a song plays, themed to match each site (green on Spotify, red on YouTube Music). Click it to rank the song, or to re-rank it if it already has a score.
- **One ranking across both sites.** A song is matched by its title plus its artists, so ranking it on one site ranks it on the other. A cover by a different artist is a separate song.
- **songs & stats page.** Click the toolbar icon to open it. Songs are sortable and searchable, and you can drag them to reorder or move them between buckets. Artists open to their songs, and you can merge two spellings of the same artist. There's a light, dark or automatic theme.
- **Listening log.** A play counts after 30 seconds of listening, and each play is timestamped. The **Listening** tab is a short log instead of a list. It starts on the last 30 days, and once you have more than one month of plays you can step through calendar months with the arrows or the dropdown. It shows totals, your five most-played songs, expandable to ten (with where each sits in your ranking), the songs you added to your rankings in that period (best by score), your artists as a name cloud sized by plays, a calendar of the month (hover a day to see how many songs you played), when in the day you listen, and a few notes (a favourite you skipped, a song on repeat that you rank low, played songs you haven't ranked). Plays are timestamped from the day you update, so older plays only count toward all-time totals.
- **Export and import.** Songs CSV (rank, score, bucket, total plays, plays in the last 30 days, last played, date added, last ranked, including played-but-unranked songs), artists CSV (rank, score, average, songs ranked, plays), and a full JSON backup with rankings, matching answers and play history.

## Install

1. Go to `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and select this folder.
3. Open [open.spotify.com](https://open.spotify.com) or [music.youtube.com](https://music.youtube.com), play a song, and click **Rank**.

There is no build step. After editing the code, reload the extension and refresh the player tab.

## How ranking works

The ranking flow is inspired by [Beli](https://beliapp.com), which ranks restaurants with the same bucket-then-compare approach.

A song is identified by its title plus its artists, so the same song on Spotify and YouTube Music is ranked once, while a cover by someone else is a separate song.

**1. Pick a bucket.** Say how you felt about the song. Every song in a higher bucket ranks above every song in a lower one.

| Bucket | Score range |
| --- | --- |
| Loved it | 6.7 – 10.0 |
| It was fine | 3.4 – 6.6 |
| Didn't like it | 0.0 – 3.3 |

**2. Compare.** The extension shows the new song against one already in that bucket and asks which you prefer. Each answer halves the remaining options, so placing a song takes about log₂(*n*) + 1 questions at most. "Too close to call" puts the new song just below the one it was compared with. If the bucket has a song by the same artist, that song is the first comparison.

**3. Score.** A song's score depends on its position in its bucket: the best song gets the top of the range, the worst gets the bottom, and the rest are spread evenly between them. Scores are relative, so they shift as you rank more songs.

```
score = hi − (index / (n − 1)) × (hi − lo)
```

`index` is 0 for the best song in the bucket and `n` is the number of songs in it. A bucket with one song gets the midpoint.

## How artist scores work

- Each ranked song counts toward every artist credited on it, so a collab counts fully for each of them.
- An artist needs at least **5 ranked songs** to get a score.
- The score is the average of their song scores, pulled toward your overall average by 10 "phantom" songs scored at that average:

```
artist score = (sum of song scores + 10 × overall average) / (number of songs + 10)
```

This rewards volume. With an overall average of 5.0, an artist with 5 songs averaging 9.0 scores about 6.33, while one with 30 songs averaging 9.0 scores 8.00. Ties are broken by number of songs, then by name.

## Limitations

- Song info is read from the web player's markup. If Spotify changes it, update the selectors in `content.js` (`readSpotify` and `readYtm`).
- Only the Spotify and YouTube Music web players are supported, not the desktop or mobile apps.
- On YouTube Music, a video is detected by the "views" text under the title, so it may misjudge some uploads. The Check this song step is the safety net.
- Data lives in the browser profile where the extension is installed, so export a JSON backup to keep it safe.
- The Traditional-to-Simplified table in `lib/tradsimp.js` comes from OpenCC's character data, and the pinyin table in `lib/pinyin.js` was generated with pypinyin. Both are only used to compare names.
