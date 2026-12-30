"""대운목장 매일 릴스 조립기.

사용: python3 -I tools/build.py <epNN 폴더>
epNN/ep.json 예:
{
  "clips": ["c1.mp4", "c2.mp4", "c3.mp4"],          # 5초 클립 3개(480p 그대로)
  "captions": ["불판 위에 줄 세우고", "겉은 바싹", "속은 촉촉"],
  "end": ["굽는 건 대운목장", "마무리는 구도로통닭", "밀가루 NO 튀김 NO"],
  "music": "music.mp3",
  "out": "대운목장_EP03_통닭_15초.mp4",
  "first_instant": true,                              # 선택: 첫 자막 0.0초부터 페이드 없이
  "cut_sync": true,                                   # 선택: 자막을 컷 전환 프레임(0/5/10초)에 페이드 없이 시작·끝
  "end_top": true,                                    # 선택: 엔딩 박스를 화면 위쪽으로(가운데 음식이 보이게)
  "end_bottom": true,                                 # 선택: 엔딩 박스를 화면 아래쪽으로(음식이 위·가운데에 있을 때)
  "end_split": true,                                  # 선택: 엔딩 두 줄은 위, 메시지는 아래로 나눠 가운데 음식을 비움(EP19)
  "end_split_y": 150,                                 # 선택: end_split 위 상자의 y(기본 150). 상단 UI 때문에 100 아래로는 올리지 않는다(EP20 반려)
  "end_key_y": 1600                                   # 선택: end_split 아래 메시지 상자의 y(기본 1780). 릴스 하단 UI를 피해 1550~1620으로(EP20 반려)
}
결과: 1080x1920 30fps, 자막(컷마다 한 줄, ASS shaping=complex), 마지막 1.5초 엔딩, 음악 −15 LUFS·피크 −1.5dB.
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.abspath(os.path.join(ROOT, "../../../../.claude/skills/ppt-master/assets/fonts/Pretendard"))


def ass_time(t):
    h, r = divmod(t, 3600)
    m, s = divmod(r, 60)
    return f"{int(h)}:{int(m):02d}:{s:05.2f}"


def write_ass(path, caps, end, total, first_instant=False, cut_sync=False, end_top=False, end_bottom=False, end_split=False, end_split_y=150, end_key_y=1780):
    head = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Pretendard ExtraBold,78,&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,0,0,0,0,100,100,0,0,1,5,2,2,60,60,560,1
Style: End,Pretendard ExtraBold,84,&H00FFFFFF,&H00FFFFFF,&H00000000,&HA0000000,0,0,0,0,100,100,0,0,3,18,0,5,60,60,0,1
Style: Key,Pretendard ExtraBold,70,&H0037C4F6,&H0037C4F6,&H00000000,&HA0000000,0,0,0,0,100,100,0,0,3,14,0,2,60,60,520,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = []
    seg = 5.0
    for i, c in enumerate(caps):
        st, en = i * seg + 0.2, min((i + 1) * seg - 0.1, total - 1.5)
        fad = "{\\fad(150,150)}"
        if i == 0 and first_instant:  # 첫 자막 0.0초부터 페이드 없이(훅을 첫 프레임에)
            st, fad = 0.0, "{\\fad(0,150)}"
        if cut_sync:  # 컷 전환과 같은 프레임에 시작·끝, 페이드 없음(EP18 반려)
            st, en, fad = i * seg, min((i + 1) * seg, total - 1.5), ""
        if en > st:
            lines.append(f"Dialogue: 0,{ass_time(st)},{ass_time(en)},Cap,,0,0,0,,{fad}{c}")
    st = total - 1.5
    main = "\\N".join(end[:2])
    pos_end = pos_key = ""
    if end_top:  # 엔딩 박스를 위쪽으로: 가운데 음식 몸통을 가리지 않게
        pos_end, pos_key = "{\\an8\\pos(540,170)}", "{\\an8\\pos(540,450)}"
    if end_bottom:  # 엔딩 박스를 아래쪽으로: 위·가운데 음식을 가리지 않게(EP19)
        pos_end, pos_key = "{\\an2\\pos(540,1560)}", "{\\an2\\pos(540,1800)}"
    if end_split:  # 위아래로 나눔: 화면 가운데(통닭 속살)를 통째로 비운다(EP19)
        pos_end, pos_key = f"{{\\an8\\pos(540,{end_split_y})}}", f"{{\\an2\\pos(540,{end_key_y})}}"
    efad = "" if cut_sync else "{\\fad(200,0)}"  # cut_sync면 엔딩도 바로 뜬다(마지막 자막과 사이 빈 프레임 없음, EP19)
    lines.append(f"Dialogue: 1,{ass_time(st)},{ass_time(total)},End,,0,0,0,,{efad}{pos_end}{main}")
    if len(end) > 2:
        lines.append(f"Dialogue: 1,{ass_time(st)},{ass_time(total)},Key,,0,0,0,,{efad}{pos_key}{end[2]}")
    open(path, "w", encoding="utf-8").write(head + "\n".join(lines) + "\n")


def main():
    ep = os.path.abspath(sys.argv[1])
    cfg = json.load(open(os.path.join(ep, "ep.json"), encoding="utf-8"))
    clips = [os.path.join(ep, c) for c in cfg["clips"]]
    total = 5.0 * len(clips)
    ass = os.path.join(ep, "subs.ass")
    write_ass(ass, cfg["captions"], cfg["end"], total, cfg.get("first_instant", False),
              cfg.get("cut_sync", False), cfg.get("end_top", False), cfg.get("end_bottom", False),
              cfg.get("end_split", False), cfg.get("end_split_y", 150), cfg.get("end_key_y", 1780))
    inputs = sum([["-i", c] for c in clips], [])
    vf = []
    for i in range(len(clips)):
        vf.append(f"[{i}:v]trim=0:5,setpts=PTS-STARTPTS,fps=30,scale=1080:1920:flags=lanczos:force_original_aspect_ratio=increase,"
                  f"crop=1080:1920,unsharp=5:5:0.5,setsar=1[v{i}]")
    cat = "".join(f"[v{i}]" for i in range(len(clips)))
    vf.append(f"{cat}concat=n={len(clips)}:v=1:a=0[vc]")
    vf.append(f"[vc]ass={ass}:fontsdir={FONT_DIR}:shaping=complex[vout]")
    n = len(clips)
    music = os.path.join(ep, cfg["music"])
    af = (f"[{n}:a]atrim=0:{total},asetpts=PTS-STARTPTS,afade=t=out:st={total - 1.2}:d=1.2,"
          f"loudnorm=I=-15:TP=-2:LRA=11,alimiter=limit=0.72:level=0[aout]")
    out = os.path.join(ep, cfg["out"])
    cmd = ["ffmpeg", "-y", "-loglevel", "error", *inputs, "-i", music,
           "-filter_complex", ";".join(vf + [af]), "-map", "[vout]", "-map", "[aout]",
           "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", str(total), "-movflags", "+faststart", out]
    subprocess.run(cmd, check=True)
    print(out)


if __name__ == "__main__":
    main()
