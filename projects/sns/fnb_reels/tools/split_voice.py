"""주간 녹음 파일 하나를 편별 음성으로 자른다.

사용: python3 -I split_voice.py <녹음파일> <주간대본.json> <출력폴더>
- 녹음을 받아쓰기(faster-whisper)해 각 편 대본과 가장 비슷한 구간을 찾는다.
- 같은 편을 여러 번 읽었으면 대본과 가장 비슷한 것, 비슷하면 나중 것을 쓴다.
- 문장 사이 0.6초 넘는 쉼은 0.35초로 줄이고 음량을 -16 LUFS로 맞춘다.
- 출력: voice_NN.mp3, words_NN.json(편 안 기준 단어 시각), split_report.json
"""
import json, os, re, subprocess, sys, tempfile
from difflib import SequenceMatcher
import numpy as np
from faster_whisper import WhisperModel

def norm(s): return re.sub(r"[^0-9A-Za-z가-힣]", "", s)

def transcribe(path):
    raw = tempfile.mktemp(suffix=".raw")
    subprocess.run(["ffmpeg","-y","-v","error","-i",path,"-ac","1","-ar","16000","-f","f32le",raw],check=True)
    a = np.fromfile(raw, dtype=np.float32); os.remove(raw)
    m = WhisperModel("small", device="cpu", compute_type="int8")
    segs,_ = m.transcribe(a, language="ko", beam_size=5, word_timestamps=True)
    words=[]
    for s in segs:
        for w in s.words:
            t=norm(w.word)
            if t: words.append({"w":w.word.strip(),"n":t,"s":float(w.start),"e":float(w.end)})
    return words

def find_spans(words, scripts):
    chars=[]; owner=[]
    for i,w in enumerate(words):
        for c in w["n"]: chars.append(c); owner.append(i)
    T="".join(chars); cursor=0; out=[]
    for sc in scripts:
        S=norm("".join("".join(u) for u in sc["units"]))
        L=len(S)
        hi=min(len(T), cursor+4*L+20)
        scores=[(SequenceMatcher(None, T[st:st+L], S, autojunk=False).ratio(), st) for st in range(cursor, max(cursor+1, hi-int(L*0.7)+1))]
        if not scores: out.append({"no":sc["no"],"ok":False,"ratio":0}); continue
        r,st=max(scores)
        # 같은 편을 다시 읽은 테이크가 뒤에 있으면(겹치지 않고 점수 비슷) 나중 것을 쓴다
        while True:
            later=[(rr,ss) for rr,ss in scores if ss>=st+int(L*0.6) and rr>=r-0.03]
            if not later: break
            r,st=max(later)
        if r<0.55: out.append({"no":sc["no"],"ok":False,"ratio":round(r,3)}); continue
        en=min(st+L,len(T))-1
        out.append({"no":sc["no"],"ok":True,"ratio":round(r,3),"w0":owner[st],"w1":owner[en]})
        cursor=en+1
    return out

def cut(path, words, span, outdir, no):
    ws=words[span["w0"]:span["w1"]+1]
    # 쉼 기준으로 덩어리를 만들고 긴 쉼은 0.35초로 줄인다
    pieces=[]; cur=[ws[0]]
    for a,b in zip(ws,ws[1:]):
        if b["s"]-a["e"]>0.6: pieces.append(cur); cur=[b]
        else: cur.append(b)
    pieces.append(cur)
    filt=[]; labels=[]; t_out=0.0; remap=[]
    for k,p in enumerate(pieces):
        s=max(0,p[0]["s"]-0.12); e=p[-1]["e"]+0.18
        filt.append(f"[0:a]atrim={s:.3f}:{e:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.03,afade=t=out:st={max(0,e-s-0.05):.3f}:d=0.05[p{k}]")
        labels.append(f"[p{k}]")
        for w in p: remap.append({"w":w["w"],"n":w["n"],"s":round(w["s"]-s+t_out,3),"e":round(w["e"]-s+t_out,3)})
        t_out+=e-s
        if k<len(pieces)-1:
            filt.append(f"anullsrc=r=48000:cl=mono,atrim=0:0.35[g{k}]"); labels.append(f"[g{k}]"); t_out+=0.35
    filt.append("".join(labels)+f"concat=n={len(labels)}:v=0:a=1,highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11,aresample=44100[o]")
    mp3=os.path.join(outdir,f"voice_{no:02d}.mp3")
    subprocess.run(["ffmpeg","-y","-v","error","-i",path,"-filter_complex",";".join(filt),"-map","[o]","-ac","1","-c:a","libmp3lame","-b:a","160k",mp3],check=True)
    json.dump(remap,open(os.path.join(outdir,f"words_{no:02d}.json"),"w"),ensure_ascii=False,indent=1)
    return mp3, round(t_out,2)

if __name__=="__main__":
    rec, week, outdir = sys.argv[1:4]
    os.makedirs(outdir, exist_ok=True)
    scripts=json.load(open(week))["episodes"]
    words=transcribe(rec)
    spans=find_spans(words, scripts)
    report=[]
    for sp in spans:
        if not sp["ok"]: report.append(sp); continue
        mp3,dur=cut(rec, words, sp, outdir, sp["no"])
        report.append({**sp,"file":os.path.basename(mp3),"sec":dur,"heard":" ".join(w["w"] for w in words[sp["w0"]:sp["w1"]+1])})
    json.dump(report,open(os.path.join(outdir,"split_report.json"),"w"),ensure_ascii=False,indent=1)
    for r in report: print(json.dumps(r,ensure_ascii=False))
