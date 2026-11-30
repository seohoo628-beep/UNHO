"""말하는 영상(런웨이 출력)을 세로 릴스 완성본으로 조립한다.

사용: python3 -I assemble.py <presenter.png> <talk.mp4> <words.json> <episode.json> <out.mp4> [--hook hook.mp4]
- talk.mp4 는 presenter.png 의 가운데를 잘라 말하게 만든 가로 영상이다. 원래 세로 이미지 위에
  같은 자리로 되돌려 붙여 1080x1920을 만든다(경계는 부드럽게 섞는다).
- 자막 단위(episode.json 의 units)는 단어 시각(words.json)에 맞춰 띄운다.
- 짝수 번째 자막 구간은 1.12배로 당겨 화면에 리듬을 준다(점프컷).
- --hook 을 주면 그 영상(1080x1920, 30fps, 자막 포함)을 맨 앞에 붙인다.
"""
import json, os, re, subprocess, sys, tempfile
import numpy as np
from PIL import Image

HERE=os.path.dirname(os.path.abspath(__file__))
def norm(s): return re.sub(r"[^0-9A-Za-z가-힣]","",s)
def sh(*a): subprocess.run(list(a),check=True)

def crop_offset(still, talk, tmp):
    f0=os.path.join(tmp,"f0.png"); sh("ffmpeg","-y","-v","error","-i",talk,"-frames:v","1",f0)
    t=Image.open(f0).convert("L"); s=Image.open(still).convert("L")
    s=s.resize((t.width, round(s.height*t.width/s.width)))
    S=np.asarray(s,np.float32); T=np.asarray(t,np.float32)
    best=min((np.abs(S[y:y+T.shape[0]:8,::8]-T[::8,::8]).mean(),y) for y in range(0,S.shape[0]-T.shape[0]+1,2))
    rs=os.path.join(tmp,"still_w.png"); s.convert("L"); Image.open(still).convert("RGB").resize(s.size,Image.LANCZOS).save(rs)
    return rs, best[1], t.size, best[0]

def unit_times(words, units, total):
    flat="".join(w["n"] for w in words); bounds=[]; ci=0; wi=0
    starts=[]
    for u in units:
        need=len(norm("".join(u)))
        starts.append(words[min(wi,len(words)-1)]["s"])
        got=0
        while wi<len(words) and got<need: got+=len(words[wi]["n"]); wi+=1
    ends=starts[1:]+[total]
    return [(max(0,s-0.05), e) for s,e in zip(starts,ends)]

def main():
    args=sys.argv[1:]; hook=None
    if "--hook" in args: i=args.index("--hook"); hook=args[i+1]; del args[i:i+2]
    still,talk,words_p,ep_p,out=args
    ep=json.load(open(ep_p)); words=json.load(open(words_p)); units=ep["units"]
    tmp=tempfile.mkdtemp()
    rs,y,(tw,th),err=crop_offset(still,talk,tmp)
    # 경계 마스크
    a=np.full((th,tw),255,np.uint8); f=46
    for i in range(f): v=int(255*i/f); a[i,:]=v; a[th-1-i,:]=v
    mask=os.path.join(tmp,"mask.png"); Image.fromarray(a,"L").save(mask)
    full=os.path.join(tmp,"full.mp4")
    sh("ffmpeg","-y","-v","error","-loop","1","-framerate","24","-i",rs,"-i",talk,"-loop","1","-framerate","24","-i",mask,"-filter_complex",
       f"[1:v]format=rgba[t];[2:v]format=gray[m];[t][m]alphamerge[ta];[0:v][ta]overlay=0:{y}:shortest=1,scale=1080:1920:flags=lanczos,fps=30,format=yuv420p[v]",
       "-map","[v]","-map","1:a","-c:v","libx264","-crf","14","-c:a","aac","-b:a","192k","-shortest",full)
    total=float(subprocess.run(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",full],capture_output=True,text=True).stdout)
    times=unit_times(words,units,total)
    uj=os.path.join(tmp,"units.json"); json.dump(units,open(uj,"w"),ensure_ascii=False)
    sh("node",os.path.join(HERE,"sub_render.js"),uj,tmp)
    Z="scale=1210:2150:flags=lanczos,crop=1080:1920:65:70"
    fc=[]; segs=[]
    for k,(s,e) in enumerate(times):
        e2=min(e+(0.4 if k==len(times)-1 else 0),total)
        z=(","+Z) if k%2==1 else ""
        fc.append(f"[0:v]trim={s if k else 0:.3f}:{e2:.3f},setpts=PTS-STARTPTS{z}[v{k}]"); segs.append(f"[v{k}]")
    fc.append("".join(segs)+f"concat=n={len(segs)}:v=1:a=0,format=yuv420p[base]")
    ins=["-i",full]; cur="base"
    for k,(s,e) in enumerate(times):
        ins+=["-loop","1","-t",f"{total+1:.2f}","-i",os.path.join(tmp,f"sub_{k+1:02d}.png")]
        st=0 if k==0 else s
        fc.append(f"[{k+1}:v]format=rgba,fade=t=in:st={st:.3f}:d=0.18:alpha=1[s{k}]")
        fc.append(f"[{cur}][s{k}]overlay=enable='between(t,{st:.3f},{e-0.02:.3f})'[o{k}]"); cur=f"o{k}"
    fc.append(f"[{cur}]fade=t=out:st={total-0.25:.3f}:d=0.25[vout]")
    fc.append("[0:a]loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000[aout]")
    body=os.path.join(tmp,"body.mp4") if hook else out
    sh("ffmpeg","-y","-v","error",*ins,"-filter_complex",";".join(fc),"-map","[vout]","-map","[aout]","-t",f"{total:.3f}",
       "-c:v","libx264","-crf","17","-preset","medium","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-ac","2","-movflags","+faststart",body)
    if hook:
        sh("ffmpeg","-y","-v","error","-i",hook,"-i",body,"-filter_complex","[0:v]fps=30,format=yuv420p[a];[1:v]fps=30,format=yuv420p[b];[0:a]aresample=48000,aformat=channel_layouts=stereo[x];[1:a]aresample=48000,aformat=channel_layouts=stereo[y];[a][x][b][y]concat=n=2:v=1:a=1[v][au]",
           "-map","[v]","-map","[au]","-c:v","libx264","-crf","17","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-movflags","+faststart",out)
    print(json.dumps({"out":out,"sec":round(total,2),"crop_y":y,"match_err":round(float(err),2),"units":[(round(s,2),round(e,2)) for s,e in times]},ensure_ascii=False))

if __name__=="__main__": main()
