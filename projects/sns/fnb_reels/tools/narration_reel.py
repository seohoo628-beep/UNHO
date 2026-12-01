"""대표 목소리 나레이션 릴스를 만든다(얼굴 없이, 말에 맞춰 자막 화면이 바뀜).

사용: python3 -I narration_reel.py <voice_NN.mp3> <words_NN.json> <주간대본.json> <편 번호> <출력.mp4>
- 편의 units(두 줄 묶음)를 단어 시각에 맞춰 장면으로 나눈다. 첫 줄은 묶음이 시작될 때, 둘째 줄은 그 말이 나올 때 뜬다.
- 첫 묶음은 훅(큰 글자), 마지막 묶음은 '진단' 댓글 유도 버튼과 함께 끝까지 남는다.
- 화면은 text/common.css 를 쓰고, 프레임은 tools/render_frames.js 로 굽는다. 음량은 -14 LUFS.
"""
import html, json, os, re, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
TEXT = os.path.join(os.path.dirname(HERE), "text")
NEG = ("안 ", "없", "손해", "지나갑", "싼", "막히", "비어", "밀려", "오래", "끝내")

def norm(s): return re.sub(r"[^0-9A-Za-z가-힣]", "", s)

def line_times(words, units):
    """각 줄이 시작되는 시각. 대본 글자 수만큼 받아쓴 단어를 소비하며 맞춘다(숫자 표기 차이는 길이 비율로 흡수)."""
    total_script = sum(len(norm(l)) for u in units for l in u)
    total_heard = sum(len(w["n"]) for w in words) or 1
    scale = total_heard / total_script
    out = []; wi = 0; used = 0.0; target = 0.0
    for u in units:
        row = []
        for l in u:
            row.append(words[min(wi, len(words) - 1)]["s"])
            target += len(norm(l)) * scale
            while wi < len(words) and used + len(words[wi]["n"]) / 2 <= target:
                used += len(words[wi]["n"]); wi += 1
        out.append(row)
    return out

def esc(s): return html.escape(s)

def build(ep, words, dur):
    units = ep["units"]; lt = line_times(words, units)
    starts = [max(0.0, r[0] - 0.08) for r in lt]; starts[0] = 0.0
    ends = starts[1:] + [dur]
    n = len(units); secs = []
    for i, u in enumerate(units):
        st, ln = starts[i], ends[i] - starts[i]
        last = i == n - 1; hook = i == 0
        d2 = max(0.25, lt[i][1] - st) if len(u) > 1 else 0
        c2 = "rd" if any(k in u[-1] for k in NEG) and not last else "y"
        big = "t0" if hook else "t1"
        top = 700 if hook else (600 if last else (660 if i % 2 else 760))
        body = f'<div class="t2 r" style="--d:.05s">{esc(u[0])}</div>' if not hook else f'<div class="t0 r" style="--d:0s">{esc(u[0])}</div>'
        if len(u) > 1:
            body += f'<div class="{big} r {c2}" style="--d:{d2:.2f}s;margin-top:26px">{esc(u[1])}</div>'
        extra = ""
        if last:
            extra = '<div class="cta pop" style="--d:%.2fs">댓글에 \'진단\'<small>팔로우하고 남기시면 점검표를 DM으로 보내드려요</small></div>' % (d2 + 0.9)
        elif not hook:
            extra = f'<div class="num pop" style="--d:.15s">{i}</div>'
        secs.append(f'<section class="s{" last" if last else ""}" style="--st:{st:.2f}s;--ln:{ln:.2f}s"><div class="cap" style="top:{top}px">{body}</div>{extra}</section>')
    return f'''<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="file://{TEXT}/common.css"><style>
.bg{{background-image:url(file://{TEXT}/bg.jpg)}}
.t0{{font-family:PX;font-size:104px;line-height:1.22;letter-spacing:-.03em;text-align:center}}
.t1{{font-size:88px}}.t2{{font-size:60px}}
.cap{{left:70px;right:70px;word-break:keep-all}}
.num{{position:absolute;left:50%;top:1260px;width:150px;height:150px;margin-left:-75px;border-radius:50%;border:6px solid rgba(255,217,112,.55);color:#FFD970;font-family:PX;font-size:84px;line-height:138px;text-align:center}}
.bar{{position:absolute;left:0;top:0;height:10px;background:#FFD970;width:0;animation:bar {dur:.2f}s linear both}}
@keyframes bar{{to{{width:100%}}}}
.ttl{{position:absolute;left:0;right:0;top:176px;text-align:center;font-family:PB;font-size:34px;color:#fff;opacity:.85}}
</style></head><body><div class="bg"></div><div class="shade"></div><div class="bar"></div>
<div class="brand">최운호 <b>|</b> 매장 매출 진단</div><div class="ttl">{esc(ep["title"])}</div>
{"".join(secs)}
</body></html>'''

def main():
    voice, words_p, week_p, no, out = sys.argv[1:6]
    ep = next(e for e in json.load(open(week_p))["episodes"] if e["no"] == int(no))
    words = json.load(open(words_p))
    vdur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", voice], capture_output=True, text=True).stdout)
    dur = round(vdur + 1.6, 2)
    tmp = tempfile.mkdtemp(); page = os.path.join(tmp, "p.html"); frames = os.path.join(tmp, "f"); os.mkdir(frames)
    open(page, "w").write(build(ep, words, dur))
    subprocess.run(["node", os.path.join(HERE, "render_frames.js"), page, frames, str(dur), "30"], check=True)
    silent = os.path.join(tmp, "v.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-framerate", "30", "-i", os.path.join(frames, "f%04d.png"), "-t", str(dur),
                    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-pix_fmt", "yuv420p", "-an", silent], check=True)
    # 소리는 따로 완성해 붙이고 길이를 검증한다(한 번에 합치면 오디오가 빠지는 일이 있었다).
    sys.path.insert(0, HERE)
    from mux_audio import mux
    mux(silent, voice, out)
    subprocess.run(["rm", "-rf", tmp])
    print(out, dur)

if __name__ == "__main__":
    main()
