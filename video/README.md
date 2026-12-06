# Vouch demo video

A narrated 1080p30 MP4 (2:26) of the live app at https://vouch.mdloglabs.org, produced by a pipeline:
no screen recorder and no human voice, so it can be re-shot in about 15 minutes.

The app is one page that streams a live testnet audit, so the take is **one continuous recording** of that
page. The recorder clicks *Commission audit* on camera; every later beat is a window cut out of the same
recording around a live event (settlement, the leaked key, the stamp, the MCP record). The narration is
the clock: each window is placed so its anchor phrase is spoken just after the event appears, and only
the waiting in between is cut. Nothing is replayed, staged or simulated.

```
node --experimental-strip-types video/select.ts        # live API + chain → out/take.json (refuses a take the narration contradicts)
video/.venv/bin/python video/tts.py                    # narration per beat (edge-tts, en-US-AndrewNeural) + word timings
node --experimental-strip-types video/record.ts --probe   # every static selector resolves (no recording, no audit)
node --experimental-strip-types video/record.ts        # THE TAKE: one live audit (5 testnet CCD), ~4 min
python3 video/captions.py && python3 video/build.py    # captions, cut, mux, burn, loudnorm → out/vouch-demo.mp4
video/verify.sh                                        # duration, captions, numbers vs take, verdict signature on chain
```

Setup, once: `npm --prefix video install` (Playwright 1.61.1, drives the installed Google Chrome via
`channel: "chrome"`) and `python3 -m venv video/.venv && video/.venv/bin/pip install edge-tts`; ffmpeg
in `~/.local/bin`.

Dry run without spending CCD: start `scripts/ui-rehearsal.ts` (simulated chain on :8094) and run
`record.ts --rehearsal --base=http://127.0.0.1:8094`, then `build.py --rehearsal`. A rehearsal cut is
for timing only and is never published (its pages say REHEARSAL).

| File | Role |
|---|---|
| `script.ts` | The nine beats: narration (the only copy), actions, live anchors |
| `select.ts` | Reads every narrated number from `/api/*` and the chain |
| `record.ts` | Films the take; sync mark, anchored windows, off-camera CCDExplorer captures |
| `cards.html` | Title and end cards in the app's palette |
| `tts.py` / `captions.py` / `build.py` / `verify.sh` | Narration, captions + route chip, assembly, final checks |
| `youtube.md` | Upload title, description, chapters |

Outputs (git-ignored) land in `video/out/`: `vouch-demo.mp4`, `vouch-demo.srt`, `contact.png`,
`take.json`, `live.json` (the filmed run's settlement and record transactions).

Live timings measured on 6 Dec 2026, from the click: badge checks 25 s (outbound calls from this
machine are slow), settled 32 s, leaked key 40 s, stamp 54 s, MCP record 69 s.
