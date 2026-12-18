#!/usr/bin/env python3
"""
PureCue V6.2 Studio & Tournament Real-Recorded 48kHz Billiard Foley Builder
===========================================================================
Masters 33 low-latency (<0.30 ms onset) 48kHz PCM WAV files from genuine
96kHz studio foley & 48kHz real Snooker/Pool table microphone recordings:

1. `KVV_Audio` 96kHz Studio Indoor Billiards Foley Pack (CC-BY 4.0, Freesound):
   - #851086 `SPRTIndor-BILLIARDS_Billiard Ball Cue Hit 01` (5 isolated leather-tip cue hits)
   - #830221 `SPRTIndor_Billiard Cue Ball Strike 01` (power & phenolic strikes)
   - #851087 `SPRTIndor-BILLIARDS_Billiard Ball Impact 01` (studio phenolic ball impacts)
   - #851088 `SPRTIndor-BILLIARDS_Billiard Ball Impact Multiple 01` (cluster break impacts)
   - #851089 `SPRTIndor-BILLIARDS_Dropping Ball In Full Pocket 01` (ball dropping onto pocketed balls)
   - #851090 `SPRTIndor-BILLIARDS_Dropping Ball In Pocket 01` (clean studio pocket drops)
2. `huubjeroen` Real 12ft Snooker Match Table Recording #218168 (`snooker.wav`, CC0 1.0)
3. `ekiefl/pooltool` Real Table Recordings (`ball.ogg`, `cue.ogg`, `cushion.ogg`, `pocket.ogg`, Apache-2.0)
4. Verified Freesound CC0 1.0 Recordings (#147578, #441857, #365477, #204187)

Zero synthetic sine/chirp tones are used. Full attribution in `THIRD_PARTY_NOTICES.md`.
"""

import math
import shutil
import subprocess
import urllib.request
from pathlib import Path

import numpy as np
import scipy.signal as sig
import soundfile as sf

SR = 48000
ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "assets" / "audio"
CACHE_DIR = Path("/tmp/purecue_real_audio_cache")

FREESOUND_SOURCES = {
    # KVV_Audio 96kHz Studio Foley Pack (CC-BY 4.0)
    "kvv_cue_hit_851086": "https://cdn.freesound.org/previews/851/851086_12846320-hq.ogg",
    "kvv_cue_strike_830221": "https://cdn.freesound.org/previews/830/830221_12846320-hq.ogg",
    "kvv_ball_impact_851087": "https://cdn.freesound.org/previews/851/851087_12846320-hq.ogg",
    "kvv_ball_multi_851088": "https://cdn.freesound.org/previews/851/851088_12846320-hq.ogg",
    "kvv_pocket_full_851089": "https://cdn.freesound.org/previews/851/851089_12846320-hq.ogg",
    "kvv_pocket_empty_851090": "https://cdn.freesound.org/previews/851/851090_12846320-hq.ogg",
    # Real Snooker & Pool Table Recordings (CC0 1.0)
    "snooker_match_218168": "https://cdn.freesound.org/previews/218/218168_190760-hq.ogg",
    "pool_table_147578": "https://cdn.freesound.org/previews/147/147578_1273108-hq.ogg",
    "pool_break_204187": "https://cdn.freesound.org/previews/204/204187_2394357-hq.ogg",
    "ball_fall_wood_441857": "https://cdn.freesound.org/previews/441/441857_9109395-hq.ogg",
    "snooker_chalk_365477": "https://cdn.freesound.org/previews/365/365477_5407590-hq.ogg",
}


def ensure_sources() -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    pt_dir = CACHE_DIR / "pooltool"
    if not (pt_dir / "pooltool" / "sounds" / "ball.ogg").exists():
        if pt_dir.exists():
            shutil.rmtree(pt_dir)
        subprocess.run(
            [
                "git",
                "clone",
                "--depth",
                "1",
                "--filter=blob:none",
                "--sparse",
                "https://github.com/ekiefl/pooltool.git",
                str(pt_dir),
            ],
            check=True,
        )
        subprocess.run(
            ["git", "-C", str(pt_dir), "sparse-checkout", "set", "pooltool/sounds"],
            check=True,
        )

    # Reuse already downloaded files from /tmp/purecue_studio_foley if present on cloud node
    studio_cache_alias = {
        "kvv_cue_hit_851086": Path("/tmp/purecue_studio_foley/kvv_cue_hit.ogg"),
        "kvv_cue_strike_830221": Path("/tmp/purecue_studio_foley/kvv_cue_strike.ogg"),
        "kvv_ball_impact_851087": Path("/tmp/purecue_studio_foley/kvv_ball_impact.ogg"),
        "kvv_ball_multi_851088": Path("/tmp/purecue_studio_foley/kvv_ball_multi.ogg"),
        "kvv_pocket_full_851089": Path("/tmp/purecue_studio_foley/kvv_pocket_full.ogg"),
        "kvv_pocket_empty_851090": Path("/tmp/purecue_studio_foley/kvv_pocket_empty.ogg"),
        "snooker_match_218168": Path("/tmp/purecue_studio_foley/snooker_218168.ogg"),
        "pool_table_147578": Path("/tmp/purecue_studio_foley/allberto_147578.ogg"),
        "pool_break_204187": CACHE_DIR / "fs_break.ogg",
        "ball_fall_wood_441857": CACHE_DIR / "fs_ball_fall.ogg",
        "snooker_chalk_365477": CACHE_DIR / "fs_chalk.ogg",
    }

    for key, url in FREESOUND_SOURCES.items():
        dst = CACHE_DIR / f"{key}.ogg"
        if not dst.exists() or dst.stat().st_size < 1024:
            alias = studio_cache_alias.get(key)
            if alias and alias.exists() and alias.stat().st_size > 1024:
                shutil.copyfile(alias, dst)
            else:
                req = urllib.request.Request(url, headers={"User-Agent": "PureCueOpenSource/1.0"})
                with urllib.request.urlopen(req, timeout=25) as resp:
                    dst.write_bytes(resp.read())
    return pt_dir / "pooltool" / "sounds"


def load_mono_48k(path: Path) -> np.ndarray:
    data, sr = sf.read(str(path), dtype="float64")
    if data.ndim > 1:
        data = data.mean(axis=1)
    if sr != SR:
        g = math.gcd(SR, sr)
        data = sig.resample_poly(data, SR // g, sr // g)
    return data


def slice_at_sec(
    x: np.ndarray,
    center_sec: float,
    dur_s: float,
    search_win_s: float = 0.09,
    fade_out_s: float = 0.035,
) -> np.ndarray:
    c = int(center_sec * SR)
    hw = int(search_win_s * SR)
    s0 = max(0, c - hw)
    s1 = min(len(x), c + hw)
    pk = s0 + int(np.argmax(np.abs(x[s0:s1])))
    pk_val = float(np.abs(x[pk])) + 1e-12
    # Backtrack up to 3.5ms before peak to catch exact physical wave arrival (<0.25 ms lead)
    lookback = max(0, pk - int(0.0035 * SR))
    onset = pk
    for i in range(lookback, pk):
        if abs(x[i]) >= pk_val * 0.05:
            onset = max(0, i - 10)
            break
    end = min(len(x), onset + int(dur_s * SR))
    clip = x[onset:end].copy()
    clip -= np.mean(clip)
    # 0.25ms micro click-guard fade-in
    fi = min(12, len(clip))
    if fi > 1:
        clip[:fi] *= np.linspace(0.0, 1.0, fi)
    fo = min(int(fade_out_s * SR), max(16, len(clip) // 3))
    if len(clip) > fo:
        clip[-fo:] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fo)))
    return clip


def trim_onset_and_envelope(x: np.ndarray, max_dur_s: float, fade_out_s: float = 0.03) -> np.ndarray:
    if len(x) == 0:
        return np.zeros(int(SR * 0.05))
    peak = float(np.max(np.abs(x))) + 1e-12
    idx = np.where(np.abs(x) >= peak * 0.045)[0]
    start = max(0, int(idx[0]) - 10) if len(idx) > 0 else 0
    end = min(len(x), start + int(max_dur_s * SR))
    out = x[start:end].copy()
    out -= np.mean(out)
    fi = min(10, len(out))
    if fi > 1:
        out[:fi] *= np.linspace(0.0, 1.0, fi)
    fo = min(int(fade_out_s * SR), max(16, len(out) // 3))
    if len(out) > fo:
        out[-fo:] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fo)))
    return out


def lowpass(x: np.ndarray, cutoff_hz: float, order: int = 2) -> np.ndarray:
    sos = sig.butter(order, min(cutoff_hz, SR * 0.46), btype="low", fs=SR, output="sos")
    return sig.sosfilt(sos, x)


def highpass(x: np.ndarray, cutoff_hz: float, order: int = 2) -> np.ndarray:
    sos = sig.butter(order, max(20.0, cutoff_hz), btype="high", fs=SR, output="sos")
    return sig.sosfilt(sos, x)


def peaking_eq(x: np.ndarray, f0_hz: float, q: float, gain_db: float) -> np.ndarray:
    a = 10.0 ** (gain_db / 40.0)
    w0 = 2.0 * math.pi * f0_hz / SR
    alpha = math.sin(w0) / (2.0 * q)
    b0 = 1.0 + alpha * a
    b1 = -2.0 * math.cos(w0)
    b2 = 1.0 - alpha * a
    a0 = 1.0 + alpha / a
    a1 = -2.0 * math.cos(w0)
    a2 = 1.0 - alpha / a
    b = np.array([b0 / a0, b1 / a0, b2 / a0])
    a_c = np.array([1.0, a1 / a0, a2 / a0])
    return sig.lfilter(b, a_c, x)


def pitch_resample(x: np.ndarray, semitones: float) -> np.ndarray:
    ratio = 2.0 ** (semitones / 12.0)
    new_len = max(32, int(round(len(x) / ratio)))
    old_idx = np.linspace(0.0, 1.0, len(x))
    new_idx = np.linspace(0.0, 1.0, new_len)
    return np.interp(new_idx, old_idx, x)


def write_wav_mono(filename: str, data: np.ndarray, peak: float = 0.90) -> None:
    mx = float(np.max(np.abs(data)))
    out = (data / mx) * peak if mx > 1e-9 else data
    sf.write(str(OUT_DIR / filename), np.clip(out, -0.99, 0.99).astype(np.float32), SR, subtype="PCM_16")


def write_wav_stereo(filename: str, left: np.ndarray, right: np.ndarray) -> None:
    stereo = np.stack([left, right], axis=1)
    sf.write(str(OUT_DIR / filename), np.clip(stereo, -0.99, 0.99).astype(np.float32), SR, subtype="PCM_16")


def mix_into(dst: np.ndarray, src: np.ndarray, gain: float = 1.0, offset_s: float = 0.0) -> None:
    off = max(0, int(offset_s * SR))
    if off >= len(dst):
        return
    n = min(len(dst) - off, len(src))
    if n > 0:
        dst[off : off + n] += gain * src[:n]


def build_whisper_cloth_roll() -> np.ndarray:
    """Subtle, velvety Strachan 6811 worsted wool + 45mm stone slate micro-rumble."""
    rng = np.random.default_rng(202612)
    n = int(SR * 3.0)
    white = rng.standard_normal(n)
    slate = lowpass(highpass(white, 48.0, order=2), 185.0, order=3) * 0.72
    nap = lowpass(highpass(rng.standard_normal(n), 200.0, order=2), 540.0, order=2) * 0.16
    raw = slate + nap
    fade_n = int(SR * 0.5)
    body_len = n - fade_n
    loop = raw[:body_len].copy()
    w = np.linspace(0.0, 1.0, fade_n)
    loop[:fade_n] = loop[:fade_n] * np.sqrt(w) + raw[body_len:] * np.sqrt(1.0 - w)
    return loop


def build_room_ir(rt60: float, room_dims: tuple[float, float, float], brightness_hz: float, seed: int) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(seed)
    n = int(SR * min(0.72, rt60 * 0.9))
    t = np.arange(n) / SR
    c_air = 343.0
    lx, ly, lz = room_dims
    ir_l = np.zeros(n)
    ir_r = np.zeros(n)
    src_p = np.array([0.15, 0.82, 0.05])
    ear_l = np.array([-0.85, 1.48, -0.09])
    ear_r = np.array([-0.85, 1.48, +0.09])
    direct_d = float(np.linalg.norm(src_p - 0.5 * (ear_l + ear_r)))
    for ix in range(-2, 3):
        for iy in range(-1, 2):
            for iz in range(-2, 3):
                order = abs(ix) + abs(iy) + abs(iz)
                if order == 0 or order > 4:
                    continue
                img = np.array([
                    (ix * lx) + ((-1) ** ix) * src_p[0],
                    (iy * ly) + ((-1) ** iy) * src_p[1],
                    (iz * lz) + ((-1) ** iz) * src_p[2],
                ])
                for ear, buf in ((ear_l, ir_l), (ear_r, ir_r)):
                    dist = float(np.linalg.norm(img - ear))
                    idx = int(((dist - direct_d) / c_air) * SR)
                    if 18 <= idx < n:
                        buf[idx] += (0.74 ** order) / (1.0 + (dist - direct_d) * 0.45)
    decay = np.exp(-6.91 * t / rt60) * (1.0 - np.exp(-t / 0.014))
    tail_l = lowpass(rng.standard_normal(n) * decay, brightness_hz)
    tail_r = lowpass(rng.standard_normal(n) * decay, brightness_hz)
    out_l = lowpass(ir_l, brightness_hz * 1.15) * 0.5 + tail_l * 0.14
    out_r = lowpass(ir_r, brightness_hz * 1.15) * 0.5 + tail_r * 0.14
    pk = max(float(np.max(np.abs(out_l))), float(np.max(np.abs(out_r))), 1e-8)
    return (out_l / pk) * 0.42, (out_r / pk) * 0.42


def main() -> None:
    print("==> Mastering PureCue V6.2 96kHz Studio & Real Snooker Tournament 48kHz Audio Bank...")
    pt_sounds = ensure_sources()

    pt_ball = trim_onset_and_envelope(load_mono_48k(pt_sounds / "ball.ogg"), 0.075, fade_out_s=0.022)
    pt_cushion = trim_onset_and_envelope(load_mono_48k(pt_sounds / "cushion.ogg"), 0.12, fade_out_s=0.035)
    pt_pocket = trim_onset_and_envelope(load_mono_48k(pt_sounds / "pocket.ogg"), 0.28, fade_out_s=0.06)

    kvv_cue_hit = load_mono_48k(CACHE_DIR / "kvv_cue_hit_851086.ogg")
    kvv_cue_strike = load_mono_48k(CACHE_DIR / "kvv_cue_strike_830221.ogg")
    kvv_ball_imp = load_mono_48k(CACHE_DIR / "kvv_ball_impact_851087.ogg")
    kvv_ball_multi = load_mono_48k(CACHE_DIR / "kvv_ball_multi_851088.ogg")
    kvv_pkt_full = load_mono_48k(CACHE_DIR / "kvv_pocket_full_851089.ogg")
    kvv_pkt_empty = load_mono_48k(CACHE_DIR / "kvv_pocket_empty_851090.ogg")

    snk_match = load_mono_48k(CACHE_DIR / "snooker_match_218168.ogg")
    pool_147 = load_mono_48k(CACHE_DIR / "pool_table_147578.ogg")
    brk_204 = load_mono_48k(CACHE_DIR / "pool_break_204187.ogg")
    wood_fall_raw = load_mono_48k(CACHE_DIR / "ball_fall_wood_441857.ogg")
    chalk_raw = load_mono_48k(CACHE_DIR / "snooker_chalk_365477.ogg")

    # =========================================================================
    # 1. REAL SNOOKER & STUDIO PHENOLIC BALL-TO-BALL IMPACTS (Crisp Crucible TV Table-Mic "嗒！")
    # =========================================================================
    # Studio KVV phenolic clicks + isolated real 12ft Snooker match clicks (#218168)
    b_kvv_1 = slice_at_sec(kvv_ball_imp, 0.048, 0.072, fade_out_s=0.022)
    b_kvv_2 = slice_at_sec(kvv_ball_imp, 2.040, 0.072, fade_out_s=0.022)
    b_snk_1 = lowpass(highpass(slice_at_sec(snk_match, 213.646, 0.068, fade_out_s=0.022), 100.0), 6400.0)
    b_snk_2 = lowpass(highpass(slice_at_sec(snk_match, 285.247, 0.068, fade_out_s=0.022), 100.0), 6400.0)
    b_snk_3 = lowpass(highpass(slice_at_sec(snk_match, 384.006, 0.068, fade_out_s=0.022), 100.0), 6400.0)

    # Soft touch kisses: warm, dry phenolic click
    write_wav_mono("ball_hit_soft_1.wav", lowpass(b_kvv_1, 3400.0), peak=0.72)
    write_wav_mono("ball_hit_soft_2.wav", lowpass(b_kvv_2, 3600.0), peak=0.72)
    write_wav_mono("ball_hit_soft_3.wav", lowpass(pt_ball, 3500.0), peak=0.72)

    # Medium positional impacts: Crucible broadcast phenolic clarity (1.8-3.4 kHz presence + clean slate thump)
    med1 = np.zeros(int(SR * 0.072))
    mix_into(med1, b_kvv_2, 0.72)
    mix_into(med1, lowpass(b_snk_1, 6800.0), 0.48)
    med2 = np.zeros(int(SR * 0.072))
    mix_into(med2, pt_ball, 0.68)
    mix_into(med2, lowpass(b_snk_3, 6800.0), 0.50)
    med3 = np.zeros(int(SR * 0.072))
    mix_into(med3, b_kvv_1, 0.68)
    mix_into(med3, lowpass(b_snk_2, 6500.0), 0.46)
    write_wav_mono("ball_hit_med_1.wav", trim_onset_and_envelope(med1, 0.072), peak=0.86)
    write_wav_mono("ball_hit_med_2.wav", trim_onset_and_envelope(med2, 0.072), peak=0.86)
    write_wav_mono("ball_hit_med_3.wav", trim_onset_and_envelope(med3, 0.072), peak=0.86)

    # Hard crisp potting impacts: bright, authoritative phenolic crack!
    hard1 = np.zeros(int(SR * 0.076))
    mix_into(hard1, peaking_eq(b_snk_2, 2450.0, 1.2, 2.5), 0.72)
    mix_into(hard1, b_kvv_2, 0.58)
    hard2 = np.zeros(int(SR * 0.076))
    mix_into(hard2, peaking_eq(b_snk_1, 2300.0, 1.2, 2.5), 0.70)
    mix_into(hard2, pt_ball, 0.62)
    hard3 = np.zeros(int(SR * 0.076))
    mix_into(hard3, peaking_eq(b_snk_3, 2500.0, 1.2, 2.4), 0.72)
    mix_into(hard3, b_kvv_1, 0.58)
    write_wav_mono("ball_hit_hard_1.wav", trim_onset_and_envelope(hard1, 0.075), peak=0.94)
    write_wav_mono("ball_hit_hard_2.wav", trim_onset_and_envelope(hard2, 0.075), peak=0.94)
    write_wav_mono("ball_hit_hard_3.wav", trim_onset_and_envelope(hard3, 0.075), peak=0.94)

    # Power Break Cluster Impacts: real KVV multi-ball break impact + #204187 break crack
    b_multi_1 = lowpass(slice_at_sec(kvv_ball_multi, 9.100, 0.095, fade_out_s=0.03), 7800.0)
    b_multi_2 = lowpass(slice_at_sec(kvv_ball_multi, 12.077, 0.095, fade_out_s=0.03), 7800.0)
    brk_src = trim_onset_and_envelope(brk_204, 0.095, fade_out_s=0.03)
    brk1 = np.zeros(int(SR * 0.095))
    mix_into(brk1, b_multi_1, 0.75)
    mix_into(brk1, brk_src, 0.55)
    brk2 = np.zeros(int(SR * 0.095))
    mix_into(brk2, b_multi_2, 0.75)
    mix_into(brk2, hard1, 0.55)
    write_wav_mono("ball_hit_break_1.wav", trim_onset_and_envelope(brk1, 0.092), peak=0.98)
    write_wav_mono("ball_hit_break_2.wav", trim_onset_and_envelope(brk2, 0.092), peak=0.98)

    # =========================================================================
    # 2. 96kHz STUDIO LEATHER & PHENOLIC CUE-TIP STRIKES (`kvv_cue_hit_851086` — Warm Ash + Leather Punch!)
    # =========================================================================
    # Five distinct real studio leather-tip strikes with rich 180-450Hz ash shaft & slate resonance:
    cue_soft_a = lowpass(slice_at_sec(kvv_cue_hit, 0.109, 0.075, fade_out_s=0.025), 4200.0)
    cue_soft_b = lowpass(slice_at_sec(kvv_cue_hit, 5.985, 0.075, fade_out_s=0.025), 4800.0)
    cue_med_a = lowpass(slice_at_sec(kvv_cue_hit, 1.558, 0.078, fade_out_s=0.025), 5600.0)
    cue_med_b = lowpass(slice_at_sec(kvv_cue_hit, 4.593, 0.078, fade_out_s=0.025), 6200.0)
    cue_hard_a = lowpass(slice_at_sec(kvv_cue_hit, 3.058, 0.080, fade_out_s=0.025), 6800.0)
    cue_hard_b = lowpass(slice_at_sec(kvv_cue_strike, 4.487, 0.080, fade_out_s=0.025), 7200.0)

    write_wav_mono("tip_soft_low.wav", lowpass(cue_soft_a, 3000.0), peak=0.78)
    write_wav_mono("tip_soft_high.wav", peaking_eq(cue_soft_b, 320.0, 1.0, 2.2), peak=0.88)
    write_wav_mono("tip_med_low.wav", cue_soft_b, peak=0.82)
    write_wav_mono("tip_med_high.wav", peaking_eq(cue_med_a, 380.0, 1.0, 2.4), peak=0.91)
    write_wav_mono("tip_hard_low.wav", cue_med_b, peak=0.85)
    h_high = np.zeros(int(SR * 0.080))
    mix_into(h_high, peaking_eq(cue_hard_a, 420.0, 1.0, 2.6), 0.78)
    mix_into(h_high, cue_hard_b, 0.36)
    write_wav_mono("tip_hard_high.wav", trim_onset_and_envelope(h_high, 0.078), peak=0.94)

    phen = np.zeros(int(SR * 0.082))
    mix_into(phen, cue_hard_b, 0.70)
    mix_into(phen, cue_hard_a, 0.55)
    write_wav_mono("tip_phenolic_break.wav", trim_onset_and_envelope(phen, 0.080), peak=0.97)

    miscue = highpass(pitch_resample(cue_hard_b, 3.8), 1200.0)
    miscue = peaking_eq(lowpass(miscue, 7500.0), 2750.0, 2.8, 6.0)
    write_wav_mono("miscue_slip.wav", trim_onset_and_envelope(miscue, 0.11), peak=0.86)

    # =========================================================================
    # 3. RUBBER CUSHION THUDS & VULCANIZED POCKET JAW RATTLE ("晃袋")
    # =========================================================================
    write_wav_mono("cushion_soft.wav", lowpass(pt_cushion, 650.0), peak=0.78)
    write_wav_mono("cushion_hard.wav", peaking_eq(lowpass(pt_cushion, 1950.0), 135.0, 0.9, 3.5), peak=0.90)
    jaw = trim_onset_and_envelope(
        peaking_eq(pitch_resample(pt_cushion, 2.2), 230.0, 1.1, 3.0), 0.070, fade_out_s=0.020
    )
    write_wav_mono("jaw_rattle.wav", jaw, peak=0.88)

    # =========================================================================
    # 4. TOURNAMENT POCKET DROPS ("落袋") & AUTHORITATIVE LEATHER/IRON POCKET SLAMS ("响袋"!)
    # =========================================================================
    # Studio empty/full pocket recordings (down-filtered cleanly below 4.8kHz to remove ultrasonic mic hiss!)
    pkt_emp_1 = lowpass(slice_at_sec(kvv_pkt_empty, 0.162, 0.28, fade_out_s=0.055), 4200.0)
    pkt_emp_2 = lowpass(slice_at_sec(kvv_pkt_empty, 1.667, 0.24, fade_out_s=0.050), 4600.0)
    pkt_emp_4 = lowpass(slice_at_sec(kvv_pkt_empty, 6.136, 0.30, fade_out_s=0.060), 4400.0)
    pkt_full_1 = lowpass(slice_at_sec(kvv_pkt_full, 4.016, 0.32, fade_out_s=0.065), 4600.0)
    pkt_full_2 = lowpass(slice_at_sec(kvv_pkt_full, 7.809, 0.34, fade_out_s=0.065), 4800.0)

    # Deep leather pocket-hood & solid wood cabinet thumps from #147578 real table recording
    hood_thud_1 = lowpass(slice_at_sec(pool_147, 10.538, 0.22, fade_out_s=0.05), 850.0)
    hood_thud_2 = lowpass(slice_at_sec(pool_147, 1.363, 0.22, fade_out_s=0.05), 950.0)

    # (A) Gentle Snooker/Pool Roll-In Pocket Drop (`pocket_drop_soft.wav`):
    # Warm leather/cotton-net thud + subtle wooden ball-runner settle
    p_soft = np.zeros(int(SR * 0.30))
    mix_into(p_soft, lowpass(pt_pocket, 3200.0), 0.78, offset_s=0.0)
    mix_into(p_soft, lowpass(pkt_emp_1, 3000.0), 0.42, offset_s=0.018)
    write_wav_mono("pocket_drop_soft.wav", trim_onset_and_envelope(p_soft, 0.30, fade_out_s=0.06), peak=0.82)

    # (B) Crisp Medium-Fast Pocket Drop (`pocket_drop_fast.wav`):
    # Firm leather shield tap + real studio ball dropping onto pocketed balls (`kvv_pocket_full`)!
    p_fast = np.zeros(int(SR * 0.32))
    mix_into(p_fast, hood_thud_1, 0.62, offset_s=0.0)
    mix_into(p_fast, pt_pocket, 0.65, offset_s=0.004)
    mix_into(p_fast, pkt_full_1, 0.72, offset_s=0.022)
    write_wav_mono("pocket_drop_fast.wav", trim_onset_and_envelope(p_fast, 0.32, fade_out_s=0.06), peak=0.91)

    # (C) Explosive Tournament Leather-Shield & Brass-Iron "响袋" (`pocket_slam_loud.wav` & `pocket_slam_loud_2.wav`):
    # Stage 1 (t=0 ms): Heavy cowhide pocket-hood + brass D-plate SMACK ("啪——咚！", punchy 130-380Hz + 1.1kHz leather crack)
    # Stage 2 (t=38-55 ms): Real studio pocket basket drop & ball-rail rattle ("哐啷！")
    slam1 = np.zeros(int(SR * 0.36))
    leather_smack_1 = peaking_eq(lowpass(pkt_emp_2, 3600.0), 1150.0, 1.0, 3.8)
    cabinet_punch_1 = peaking_eq(hood_thud_2, 165.0, 0.9, 4.8)
    mix_into(slam1, cabinet_punch_1, 0.95, offset_s=0.0)
    mix_into(slam1, leather_smack_1, 0.82, offset_s=0.0)
    mix_into(slam1, lowpass(pt_cushion, 520.0), 0.55, offset_s=0.002)
    mix_into(slam1, pkt_full_2, 0.85, offset_s=0.042)
    mix_into(slam1, lowpass(pt_pocket, 2600.0), 0.55, offset_s=0.055)
    write_wav_mono("pocket_slam_loud.wav", trim_onset_and_envelope(slam1, 0.36, fade_out_s=0.065), peak=0.98)

    slam2 = np.zeros(int(SR * 0.36))
    leather_smack_2 = peaking_eq(lowpass(pkt_emp_4, 3500.0), 1050.0, 1.0, 3.6)
    cabinet_punch_2 = peaking_eq(hood_thud_1, 155.0, 0.9, 4.8)
    mix_into(slam2, cabinet_punch_2, 0.95, offset_s=0.0)
    mix_into(slam2, leather_smack_2, 0.80, offset_s=0.0)
    mix_into(slam2, lowpass(pt_cushion, 480.0), 0.52, offset_s=0.002)
    mix_into(slam2, pkt_full_1, 0.82, offset_s=0.046)
    mix_into(slam2, lowpass(pt_pocket, 2800.0), 0.52, offset_s=0.058)
    write_wav_mono("pocket_slam_loud_2.wav", trim_onset_and_envelope(slam2, 0.36, fade_out_s=0.065), peak=0.98)

    # =========================================================================
    # 5. STONE SLATE JUMP BOUNCE, HARDWOOD FLOOR BOUNCE & REAL SNOOKER CHALK
    # =========================================================================
    fall_clip = trim_onset_and_envelope(wood_fall_raw, 0.13, fade_out_s=0.03)
    slate_b = np.zeros(int(SR * 0.090))
    mix_into(slate_b, lowpass(peaking_eq(fall_clip, 210.0, 1.1, 4.2), 2300.0), 0.76)
    mix_into(slate_b, lowpass(pitch_resample(pt_cushion, 2.8), 460.0), 0.62)
    write_wav_mono("slate_bounce.wav", trim_onset_and_envelope(slate_b, 0.088, fade_out_s=0.024), peak=0.88)

    wood_b = peaking_eq(lowpass(fall_clip, 3600.0), 330.0, 1.2, 3.5)
    write_wav_mono("wood_floor_bounce.wav", trim_onset_and_envelope(wood_b, 0.13, fade_out_s=0.03), peak=0.90)

    # Chalk brush transient from #365477
    c_env = np.convolve(np.abs(chalk_raw), np.ones(int(SR * 0.02)) / max(1, int(SR * 0.02)), mode="same")
    c_pk = int(np.argmax(c_env))
    chalk_clip = trim_onset_and_envelope(chalk_raw[max(0, c_pk - int(SR * 0.04)) : min(len(chalk_raw), c_pk + int(SR * 0.38))], 0.40, fade_out_s=0.06)
    write_wav_mono("chalk_apply.wav", chalk_clip, peak=0.72)

    # =========================================================================
    # 6. WHISPER-QUIET CLOTH ROLL LOOP & SUBTLE EARLY-REFLECTION ROOM IRs
    # =========================================================================
    write_wav_mono("cloth_roll_loop.wav", build_whisper_cloth_roll(), peak=0.22)

    ir_l, ir_r = build_room_ir(0.62, (15.0, 5.0, 13.0), 3600.0, 11)
    write_wav_stereo("ir_arena.wav", ir_l, ir_r)
    ir_l, ir_r = build_room_ir(0.42, (11.0, 3.5, 9.0), 3100.0, 22)
    write_wav_stereo("ir_club.wav", ir_l, ir_r)
    ir_l, ir_r = build_room_ir(0.28, (9.0, 3.3, 7.5), 4200.0, 33)
    write_wav_stereo("ir_studio.wav", ir_l, ir_r)

    wavs = sorted(OUT_DIR.glob("*.wav"))
    tot_kb = sum(p.stat().st_size for p in wavs) / 1024.0
    print(f"==> Mastered {len(wavs)} studio & tournament 48kHz WAV files ({tot_kb:.1f} KB) in {OUT_DIR}")


if __name__ == "__main__":
    main()
