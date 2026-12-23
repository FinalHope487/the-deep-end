#!/usr/bin/env bash
# Rebuild the sounds of places (amb_hum/drain/vent/pump, far_*) from the CC0 previews listed in audio/CREDITS.md.
# usage: bash tools/build-audio-places.sh <dir with the downloaded freesound previews, named <sound>_<user>.mp3>
# Needs ffmpeg. A loop is one period whose end runs into its start over 2 s, then 0.35 s of the start again: the game loops 0.1 .. 0.1 + period.
set -euo pipefail
SRC="$1"; OUT="$(cd "$(dirname "$0")/../audio" && pwd)"; W="$(mktemp -d)"
enc() { ffmpeg -v error -y "$@"; }
loop() {   # file, start, period, name, filters, bitrate
  enc -ss "$2" -t $(($3 + 2)) -i "$SRC/$1" -ac 1 -ar 44100 -af "$5" "$W/a.wav"
  enc -i "$W/a.wav" -filter_complex "[0]atrim=2:$(($3 + 2)),asetpts=PTS-STARTPTS,afade=t=out:st=$(($3 - 2)):d=2:curve=qsin[t];[0]atrim=0:2,asetpts=PTS-STARTPTS,afade=t=in:d=2:curve=qsin,adelay=$((($3 - 2) * 1000))[h];[t][h]amix=inputs=2:normalize=0[m]" -map "[m]" -t "$3" "$W/b.wav"
  enc -i "$W/b.wav" -i "$W/b.wav" -filter_complex "[1]atrim=0:0.35[s];[0][s]concat=n=2:v=0:a=1,loudnorm=I=-22:TP=-3:LRA=20:linear=true" -ar 44100 -b:a "$6" "$OUT/$4.mp3"
}
loop 650535_13558226.mp3 0.5 12 amb_drain "highpass=f=120" 56k
loop 658155_1224849.mp3 60 9 amb_pump "highpass=f=35,lowpass=f=3500" 40k
loop 166014_2907016.mp3 22 14 amb_vent "highpass=f=50,lowpass=f=6000" 40k
loop 776265_10924423.mp3 6 6 amb_hum "highpass=f=80" 48k
k=1
while read -r at len out; do
  enc -ss "$at" -t "$len" -i "$SRC/207240_850742.mp3" -ac 1 -af "afade=t=in:d=0.02,afade=t=out:st=$out:d=0.4,loudnorm=I=-22:TP=-3" -ar 44100 -b:a 56k "$OUT/far_splash_$k.mp3" < /dev/null
  k=$((k + 1))
done <<< $'1.45 1.7 1.3\n6.3 1.9 1.5\n10.4 1.5 1.1\n25.3 2.0 1.6'
enc -i "$SRC/478076_4965320.mp3" -ac 1 -af "afade=t=in:d=0.05,afade=t=out:st=3.4:d=0.6,loudnorm=I=-24:TP=-3" -ar 44100 -b:a 56k "$OUT/far_door.mp3"
rm -r "$W"
