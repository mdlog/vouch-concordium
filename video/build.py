#!/usr/bin/env python3
"""Cuts each beat's window out of the one continuous take, muxes its narration, concatenates, burns the
captions and the route chip, and refuses to emit anything over 3:00.

The recorder's window starts are wall-clock seconds after its sync mark (1.5 s of black, then white);
here the end of that black is found in the video, so every cut lands on the right frame."""
import json
import pathlib
import re
import shutil
import subprocess
import sys

VIDEO = pathlib.Path(__file__).resolve().parent
OUT = VIDEO / "out"
SEG = OUT / "seg"
FINAL = OUT / "vouch-demo.mp4"
LIMIT_S = 180.0


def run(*args, cwd=None):
    subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *args], check=True, cwd=cwd)


def probe(path, entries="format=duration"):
    return subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", entries, "-of", "csv=p=0", str(path)], text=True
    ).strip()


def sync_offset(raw):
    """Video time of the first frame after the sync mark's black."""
    err = subprocess.run(
        ["ffmpeg", "-hide_banner", "-t", "20", "-i", str(raw), "-vf", "blackdetect=d=0.5:pix_th=0.10", "-an", "-f", "null", "-"],
        capture_output=True, text=True,
    ).stderr
    m = re.search(r"black_start:([\d.]+) black_end:([\d.]+)", err)
    if not m:
        sys.exit("no sync mark (black) found in the first 20 s of the take")
    print(f"  sync: black {m.group(1)}s → {m.group(2)}s")
    return float(m.group(2))


def main():
    timeline = json.loads((OUT / "timeline.json").read_text())
    audio = {a["id"]: a for a in json.loads((OUT / "audio" / "index.json").read_text())}
    clips = json.loads((OUT / "clips" / "index.json").read_text())
    if clips.get("rehearsal") and "--rehearsal" not in sys.argv:
        sys.exit("this take is a rehearsal (simulated chain); pass --rehearsal to build it anyway, never publish it")
    windows = {w["id"]: w for w in clips["windows"]}
    raw = OUT / clips["raw"]
    raw_s = float(probe(raw))
    offset = sync_offset(raw)
    SEG.mkdir(exist_ok=True)
    parts = []
    for row in timeline:
        i, seg_s = row["id"], row["segmentS"]
        w = windows[i]
        start = offset + w["startS"]
        if start + seg_s > raw_s + 0.05:
            sys.exit(f"{i}: window ends at {start + seg_s:.2f}s but the take is {raw_s:.2f}s")
        delay_ms = audio[i]["delayMs"]
        out = SEG / f"{i}.mp4"
        run(
            "-ss", f"{start:.3f}", "-i", str(raw), "-i", str(OUT / "audio" / audio[i]["mp3"]),
            "-filter_complex",
            f"[0:v]fps=30,scale=1920:1080:flags=lanczos,setsar=1,trim=duration={seg_s},setpts=PTS-STARTPTS[v];"
            f"[1:a]aresample=48000,adelay={delay_ms}|{delay_ms},apad,atrim=duration={seg_s},asetpts=PTS-STARTPTS[a]",
            "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2", str(out),
        )
        parts.append(out)
        print(f"  {i}: {w['startS']:8.2f}s +{seg_s:.2f}s  (cut {w['cutBeforeS']:.1f}s before)")
    lst = SEG / "list.txt"
    lst.write_text("".join(f"file '{p.name}'\n" for p in parts))
    concat = SEG / "concat.mp4"
    run("-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(concat))
    # burn captions (run from OUT so the ass filter gets a plain relative path) and normalise the voice to -16 LUFS
    run("-i", str(concat.relative_to(OUT)), "-vf", "ass=captions.ass",
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-c:a", "aac", "-b:a", "160k", "-ar", "48000",
        "-movflags", "+faststart", FINAL.name, cwd=OUT)
    shutil.copy(OUT / "captions.srt", FINAL.with_suffix(".srt"))
    total = float(probe(FINAL))
    wh = probe(FINAL, "stream=width,height,r_frame_rate")
    run("-i", str(FINAL), "-vf", "fps=1/5,scale=480:-1,tile=6x6", str(OUT / "contact.png"))
    print(f"\n{FINAL.name}: {total:.1f}s, {wh}")
    if total > LIMIT_S:
        sys.exit(f"over the 3:00 ceiling by {total - LIMIT_S:.1f}s — apply the cut list in video/tts.py and re-run tts → record → captions → build")
    print("ok: under 3:00. Contact sheet:", OUT / "contact.png")


if __name__ == "__main__":
    main()
