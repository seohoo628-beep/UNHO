# 효과음·배경음 합성 → mix.wav
import subprocess
ev=[('whoosh',t,-2) for t in [3.15,5.95,8.95,14.95,18.95,21.55,23.45,26.45]]
ev+=[('stamp',t,0) for t in [1.15,1.57,1.99,13.5]]
ev+=[('pop',t,0) for t in [0.1,0.32,3.3,3.55,4.55,7.0,9.1,19.15,21.65,23.6,24.05,24.5,26.6,27.5,16.9,17.12,17.34,17.56,17.95]]
ev+=[('hit',t,2) for t in [6.35,26.85,17.1]]
ev+=[('check',t,0) for t in [9.95,11.2,12.45]]
ev+=[('tick',15.4,-6)]
ins=['-i','sfx/bed.wav']; f=['[0]atrim=0:30,volume=-6dB,afade=t=out:st=28.8:d=1.2[b]']
for i,(n,t,g) in enumerate(ev,1):
    ins+=['-i',f'sfx/{n}.wav']; d=int(t*1000); f.append(f'[{i}]adelay={d}|{d},volume={g}dB[a{i}]')
f.append('[b]'+''.join(f'[a{i}]' for i in range(1,len(ev)+1))+f'amix=inputs={len(ev)+1}:normalize=0,loudnorm=I=-14:TP=-1.5,atrim=0:30[out]')
subprocess.run(['ffmpeg','-v','error','-y']+ins+['-filter_complex',';'.join(f),'-map','[out]','-ar','48000','mix.wav'],check=True)
