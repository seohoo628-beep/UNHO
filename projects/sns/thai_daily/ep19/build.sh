#!/usr/bin/env bash
# EP19 조립: raw.mp4(뮤즈 720p 24fps) → 펀치인 2번 + 1080x1920 30fps → 태국어 ASS(shaping=complex) → 최종 오디오(mix.wav) 붙이기
# 오디오 mix.wav: raw.mp4 오디오에서 7.92~8.22초 ×0.18, 13.67~13.77초 ×0.25, +4.5 dB, alimiter limit=0.8 level=0, 15.00초
set -euo pipefail
cd "$(dirname "$0")"
ffmpeg -v error -y -i raw.mp4 -filter_complex "\
[0:v]fps=30,split=5[a][b][c][d][e];\
[a]trim=0:3.73,setpts=PTS-STARTPTS,scale=1080:1920:flags=lanczos[v1];\
[b]trim=3.73:6.33,setpts=PTS-STARTPTS,crop=514:914:206:150,scale=1080:1920:flags=lanczos[v2];\
[c]trim=6.33:9.69,setpts=PTS-STARTPTS,scale=1080:1920:flags=lanczos[v3];\
[d]trim=9.69:11.40,setpts=PTS-STARTPTS,crop=514:914:0:150,scale=1080:1920:flags=lanczos[v4];\
[e]trim=11.40:15,setpts=PTS-STARTPTS,scale=1080:1920:flags=lanczos[v5];\
[v1][v2][v3][v4][v5]concat=n=5:v=1:a=0,setsar=1,ass=sub.ass:fontsdir=/root/.fonts:shaping=complex[v]" \
  -map "[v]" -c:v libx264 -crf 16 -preset medium -an vid.mp4
ffmpeg -v error -y -i vid.mp4 -i mix.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 192k -ar 48000 -shortest -movflags +faststart 태국EP19_라인카톡논쟁.mp4
