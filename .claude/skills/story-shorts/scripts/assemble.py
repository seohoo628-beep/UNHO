#!/usr/bin/env python3
"""사연 숏폼 조립기: 장면 이미지 + 문장별 내레이션 -> 1080x1920 세로 영상.

사용법: python3 assemble.py episode.json out.mp4

episode.json
{
  "title": "상단 고정 제목 (선택)",
  "scenes": [ {"image": "s01.png", "audio": "s01.mp3", "text": "자막 문장"} , ...],
  "bgm": "bgm.mp3 (선택)", "bgm_db": -22,
  "progress_bar": true
}
경로는 episode.json 기준 상대경로. 장면 길이 = 내레이션 길이 + 0.12초.
"""
import json, os, subprocess, sys, tempfile, math

ROOT = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.normpath(os.path.join(ROOT, "../../ppt-master/assets/fonts/Pretendard"))
W, H, FPS = 1080, 1920, 30
GAP = 0.12


def dur(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                                   "-of", "default=nk=1:nw=1", path])
    return float(out.strip())


def ts(t):
    h = int(t // 3600); m = int(t % 3600 // 60); s = t % 60
    return f"{h}:{m:02d}:{s:05.2f}"


def chunks(text, n=15):
    """자막을 한 줄 n자 안팎, 어절 단위로 나눈다."""
    words, out, cur = text.split(), [], ""
    for w in words:
        if cur and len(cur) + 1 + len(w) > n:
            out.append(cur); cur = w
        else:
            cur = f"{cur} {w}".strip()
    if cur:
        out.append(cur)
    return out


def main(ep_path, out_path):
    base = os.path.dirname(os.path.abspath(ep_path))
    ep = json.load(open(ep_path, encoding="utf-8"))
    p = lambda x: x if os.path.isabs(x) else os.path.join(base, x)
    tmp = tempfile.mkdtemp(prefix="story_")
    clips, t0, events = [], 0.0, []
    for i, sc in enumerate(ep["scenes"]):
        d = dur(p(sc["audio"])) + GAP
        frames = math.ceil(d * FPS)
        clip = os.path.join(tmp, f"c{i:02d}.mp4")
        # 천천히 확대(켄 번스). 짝수 장면은 확대, 홀수 장면은 축소.
        z = f"min(1+0.0009*on,1.12)" if i % 2 == 0 else f"max(1.12-0.0009*on,1.0)"
        vf = (f"scale={W*2}:{H*2}:force_original_aspect_ratio=increase,crop={W*2}:{H*2},"
              f"zoompan=z='{z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d={frames}:s={W}x{H}:fps={FPS},"
              f"format=yuv420p")
        af = f"apad=pad_dur={GAP},aresample=48000,aformat=channel_layouts=stereo"
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-loop", "1", "-i", p(sc["image"]), "-i", p(sc["audio"]),
                        "-vf", vf, "-af", af, "-t", f"{d:.3f}", "-r", str(FPS),
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-c:a", "aac", "-b:a", "192k", clip],
                       check=True)
        clips.append(clip)
        parts = chunks(sc["text"])
        total = sum(len(x) for x in parts) or 1
        speak = d - GAP
        tt = t0
        for x in parts:
            seg = speak * len(x) / total
            events.append((tt, tt + seg, x)); tt += seg
        t0 += d

    lst = os.path.join(tmp, "list.txt")
    open(lst, "w").write("".join(f"file '{c}'\n" for c in clips))
    joined = os.path.join(tmp, "joined.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", joined], check=True)

    title = ep.get("title", "")
    ass = os.path.join(tmp, "sub.ass")
    with open(ass, "w", encoding="utf-8") as f:
        f.write(f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Pretendard ExtraBold,78,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,6,0,2,80,80,620,1
Style: Title,Pretendard ExtraBold,62,&H0000E5FF,&H00FFFFFF,&H00000000,&H96000000,1,0,0,0,100,100,0,0,3,18,0,8,70,70,230,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
""")
        if title:
            f.write(f"Dialogue: 1,{ts(0)},{ts(t0)},Title,,0,0,0,,{title}\n")
        for a, b, x in events:
            f.write(f"Dialogue: 0,{ts(a)},{ts(b)},Sub,,0,0,0,,{{\\fad(60,0)}}{x}\n")

    vf = f"subtitles={ass}:fontsdir={FONT_DIR}"
    if ep.get("progress_bar", True):
        vf += f",drawbox=x=0:y={H-14}:w='iw*t/{t0:.3f}':h=14:color=0xFFE500@0.95:t=fill"
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", joined]
    if ep.get("bgm"):
        cmd += ["-stream_loop", "-1", "-i", p(ep["bgm"])]
        afc = (f"[1:a]volume={ep.get('bgm_db', -22)}dB,atrim=0:{t0:.3f}[m];"
               f"[0:a][m]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-15:TP=-1.5:LRA=11[a]")
    else:
        afc = "[0:a]loudnorm=I=-15:TP=-1.5:LRA=11[a]"
    cmd += ["-filter_complex", f"[0:v]{vf}[v];{afc}", "-map", "[v]", "-map", "[a]",
            "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", out_path]
    subprocess.run(cmd, check=True)
    print(f"done {out_path} {t0:.1f}s scenes={len(clips)}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
