#!/usr/bin/env bash
# The final checks, in one place. Exit non-zero on the first failure.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:$PATH"
MP4=out/vouch-demo.mp4
echo "1. streams + duration"
ffprobe -v error -show_entries stream=codec_type,codec_name,width,height,r_frame_rate:format=duration -of csv=p=0 "$MP4"
dur=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$MP4")
python3 -c "import sys; d=float('$dur'); print(f'   {d:.1f}s'); sys.exit(0 if d <= 180 else 1)"
echo "2. caption cue counts (ass == srt)"
python3 - <<'PY'
import sys
a = open("out/captions.ass").read().count(",Cap,")
b = open("out/vouch-demo.srt").read().count("-->")
print(f"   ass={a} srt={b}"); sys.exit(0 if a == b and a > 0 else 1)
PY
echo "3. narrated numbers match the take"
python3 - <<'PY'
import json, subprocess, sys
t = json.load(open("out/take.json"))
n = {x["id"]: x["text"] for x in json.loads(subprocess.check_output(["node", "--experimental-strip-types", "--no-warnings", "script.ts", "--narration"], text=True))}
d = t["defended"]
checks = [
    ("02-two-agents", f"tokens {t['naive']['token']} and {d['token']}"),
    ("03-commission", f"{t['price']} CCD"),
    ("08-hardened", f"grade {d['grade']}, {d['score']} out of 100"),
    ("08-hardened", f"got an {d['firstGrade']}" if d["firstGrade"] in "AEFHILMNORSX" else f"got a {d['firstGrade']}"),
]
bad = [(i, s) for i, s in checks if s not in n[i]]
print("   ", "ok" if not bad else f"MISMATCH {bad}"); sys.exit(1 if bad else 0)
PY
echo "4. the filmed audit is real and on record"
python3 - <<'PY'
import json, sys, urllib.request
live = json.load(open("out/live.json")); clips = json.load(open("out/clips/index.json"))
ok = not live["rehearsal"] and not clips["rehearsal"] and live["grade"] == "F" and live["settlementTx"] and len(live["recordTxs"]) == 2 and "g=F" in (live["mcp"] or "")
print("    settlement", live["settlementTx"]); print("    records   ", *live["recordTxs"])
r = json.load(urllib.request.urlopen("http://127.0.0.1:8093" + live["verify"], timeout=90))
print(f"    verdict signature valid={r['valid']} grade={r['grade']} score={r['score']} paid by {(r.get('commission') or {}).get('payer','?')[:10]}…")
sys.exit(0 if ok and r["valid"] else 1)
PY
echo "5. nothing large staged"
git -C .. status --short | grep -E "\.(mp4|webm|mp3|png|srt)$" && { echo "   media staged!"; exit 1; } || echo "   ok"
echo "all checks passed"
