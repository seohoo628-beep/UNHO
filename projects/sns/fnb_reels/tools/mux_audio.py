"""영상(무음)과 목소리를 합친다. 소리는 먼저 WAV로 완성한 뒤 붙인다.

영상 필터와 음량 보정을 한 명령에서 같이 돌리면 오디오가 몇 초 빠진 채 저장되는 일이 있었다(2026-12-01).
그래서 ① 음량 -14 LUFS·48kHz·영상 길이만큼 무음 채움으로 WAV를 만들고 ② 영상은 그대로 복사해 붙이고
③ 저장된 파일을 다시 풀어 소리 길이가 맞는지 확인한다. 길이가 0.3초 넘게 다르면 실패로 끝낸다.

사용: python3 -I mux_audio.py <영상.mp4> <소리 파일 또는 ffmpeg 필터 입력> <출력.mp4>
"""
import os, subprocess, sys, tempfile

def dur(path, stream=None):
    cmd = ["ffprobe", "-v", "error"] + (["-select_streams", stream] if stream else []) + ["-show_entries", "format=duration", "-of", "csv=p=0", path]
    return float(subprocess.run(cmd, capture_output=True, text=True).stdout.strip())

def mux(video, audio, out, pre_filter=""):
    tmp = tempfile.mkdtemp(); wav = os.path.join(tmp, "a.wav"); chk = os.path.join(tmp, "c.wav"); res = os.path.join(tmp, "o.mp4")
    total = dur(video)
    af = (pre_filter + "," if pre_filter else "") + f"loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000,apad=whole_dur={total:.3f}"
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", audio, "-af", af, "-t", f"{total:.3f}", "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", wav], check=True)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", video, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", res], check=True)
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", res, "-vn", "-ac", "1", "-ar", "16000", chk], check=True)
    got = dur(chk)
    if abs(got - total) > 0.3:
        raise SystemExit(f"소리 길이가 맞지 않습니다: 영상 {total:.2f}초, 소리 {got:.2f}초 ({out})")
    os.replace(res, out)
    subprocess.run(["rm", "-rf", tmp])
    return total, got

if __name__ == "__main__":
    v, a, o = sys.argv[1:4]
    print(o, "영상 %.2f초 · 소리 %.2f초" % mux(v, a, o))
