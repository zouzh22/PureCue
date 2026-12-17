#!/usr/bin/env python3
"""
PureCue High-Definition 48kHz Acoustic Sample & Stereo Image-Source Room IR Baker.
Synthesizes physical Hertzian elastodynamic sphere impacts, layered leather/phenolic cue strikes,
seamless baize rolling rumble loops, cushion/pocket samples, and 3D Image-Source Room IRs.
"""

import math
import os
import random
import struct
import wave

SR = 48000
OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "public", "assets", "audio")


def write_wav_mono(filename: str, samples: list[float], peak_norm: float = 0.88) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, filename)
    mx = max((abs(x) for x in samples), default=1e-9)
    scale = (peak_norm / mx) if mx > 1e-8 else 1.0
    buf = bytearray()
    for s in samples:
        v = max(-1.0, min(1.0, s * scale))
        buf.extend(struct.pack("<h", int(v * 32767.0)))
    with wave.open(path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(bytes(buf))


def write_wav_stereo(filename: str, left: list[float], right: list[float], peak_norm: float = 0.75) -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    path = os.path.join(OUT_DIR, filename)
    mx = max(max((abs(x) for x in left), default=1e-9), max((abs(x) for x in right), default=1e-9))
    scale = (peak_norm / mx) if mx > 1e-8 else 1.0
    buf = bytearray()
    for l_val, r_val in zip(left, right):
        lv = max(-1.0, min(1.0, l_val * scale))
        rv = max(-1.0, min(1.0, r_val * scale))
        buf.extend(struct.pack("<hh", int(lv * 32767.0), int(rv * 32767.0)))
    with wave.open(path, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(bytes(buf))


def biquad_bandpass(signal: list[float], freq: float, q: float) -> list[float]:
    w0 = 2.0 * math.pi * freq / SR
    alpha = math.sin(w0) / (2.0 * q)
    b0 = alpha
    b1 = 0.0
    b2 = -alpha
    a0 = 1.0 + alpha
    a1 = -2.0 * math.cos(w0)
    a2 = 1.0 - alpha
    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0
    out = [0.0] * len(signal)
    x1 = x2 = y1 = y2 = 0.0
    for i, x0 in enumerate(signal):
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out


def biquad_lowpass(signal: list[float], freq: float, q: float = 0.707) -> list[float]:
    w0 = 2.0 * math.pi * freq / SR
    cosw = math.cos(w0)
    alpha = math.sin(w0) / (2.0 * q)
    b0 = (1.0 - cosw) * 0.5
    b1 = 1.0 - cosw
    b2 = (1.0 - cosw) * 0.5
    a0 = 1.0 + alpha
    a1 = -2.0 * cosw
    a2 = 1.0 - alpha
    b0 /= a0
    b1 /= a0
    b2 /= a0
    a1 /= a0
    a2 /= a0
    out = [0.0] * len(signal)
    x1 = x2 = y1 = y2 = 0.0
    for i, x0 in enumerate(signal):
        y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out


def synth_phenolic_ball_hit(impact_speed: float, seed: int) -> list[float]:
    """
    Hertzian elastic phenolic sphere collision:
    Contact duration tau ~ 0.19 ms * (v ^ -0.2).
    Excites air-expulsion dipole pulse + 18 spheroidal & torsional phenolic resin modes
    + subtle slate coupling thump.
    """
    rng = random.Random(seed)
    dur = 0.22
    n = int(SR * dur)
    out = [0.0] * n

    # Hertzian contact duration (seconds)
    tau = max(0.00011, 0.00024 * (impact_speed ** -0.22))
    tau_samples = max(4, int(tau * SR))

    # 1. Air-squeeze dipole shockwave + Hertzian acceleration derivative (the ultra-crisp phenolic 'crack'!)
    for i in range(min(n, tau_samples * 3)):
        u = i / tau_samples
        if u <= 1.0:
            force = math.sin(math.pi * u) ** 1.5
            # Second derivative dipole radiation
            dipole = math.cos(2.0 * math.pi * u) * (force ** 0.4)
            out[i] += 1.35 * dipole
        else:
            # Immediate acoustic wake
            out[i] += -0.25 * math.exp(-(u - 1.0) * 3.5) * math.sin((u - 1.0) * 9.0)

    # 2. Solid Phenolic Sphere Elastic Modes (Aramith 57.15mm c_shear ~ 1420 m/s -> fundamental spheroidal ~2450 Hz)
    base_modes = [
        (2390, 1.00, 145.0),
        (2465, 0.72, 155.0),  # Slight asphericity doublet beating!
        (3680, 0.64, 190.0),
        (4340, 0.82, 210.0),
        (5190, 0.45, 250.0),
        (6420, 0.52, 290.0),
        (7580, 0.36, 340.0),
        (9120, 0.28, 410.0),
        (11400, 0.19, 520.0),
        (13850, 0.12, 650.0),
    ]
    bright = min(1.35, 0.55 + 0.22 * math.sqrt(impact_speed))
    for freq0, amp, decay in base_modes:
        f = freq0 * (1.0 + rng.uniform(-0.012, 0.012))
        # Modes above 1/(1.5*tau) roll off naturally for soft hits and bloom on hard hits!
        spectral_env = 1.0 / (1.0 + (f * tau * 0.65) ** 2.2)
        a = amp * spectral_env * bright
        ph = rng.uniform(0, 0.25)
        w = 2.0 * math.pi * f / SR
        d = decay * (1.0 + rng.uniform(-0.08, 0.08)) / SR
        for i in range(min(n, int(SR * 0.075))):
            out[i] += a * math.exp(-d * i) * math.sin(w * i + ph)

    # 3. Micro-roughness frictional chirp + slate structural bounce (~190 Hz)
    noise = [rng.gauss(0, 1) * math.exp(-i / (SR * 0.0035)) for i in range(n)]
    crisp_noise = biquad_bandpass(noise, 4800 + impact_speed * 220, 1.4)
    slate_coupling = [
        0.16 * math.exp(-i / (SR * 0.016)) * math.sin(2.0 * math.pi * 195.0 * i / SR)
        for i in range(n)
    ]
    for i in range(n):
        out[i] += crisp_noise[i] * 0.48 * bright + slate_coupling[i]

    return out


def synth_cue_tip_strike(hardness: str, speed: float, seed: int) -> list[float]:
    rng = random.Random(seed)
    dur = 0.20
    n = int(SR * dur)
    out = [0.0] * n

    profiles = {
        "soft": (0.0019, 0.28, 310.0),
        "med": (0.0014, 0.52, 420.0),
        "hard": (0.0010, 0.76, 540.0),
        "phenolic": (0.00045, 1.15, 820.0),
    }
    tau, bright, body_freq = profiles[hardness]
    tau_s = max(6, int(tau * SR))

    # Leather compression pulse
    for i in range(min(n, tau_s * 2)):
        u = i / tau_s
        if u <= 1.0:
            out[i] += 0.95 * (math.sin(math.pi * u) ** 1.3)

    # Cue wood/carbon shaft longitudinal & flexural resonances
    shaft_modes = [
        (body_freq, 0.65, 65.0),
        (body_freq * 1.82, 0.42, 90.0),
        (1340.0, 0.35 * bright, 140.0),
        (2420.0, 0.48 * bright, 175.0),  # Cue ball response mode!
        (4350.0, 0.28 * bright, 230.0),
    ]
    for f0, amp, dec in shaft_modes:
        f = f0 * (1.0 + rng.uniform(-0.015, 0.015))
        for i in range(min(n, int(SR * 0.09))):
            t = i / SR
            out[i] += amp * math.exp(-dec * t) * math.sin(2.0 * math.pi * f * t)

    # Chalked leather grain snap
    noise = [rng.gauss(0, 1) * math.exp(-i / (SR * (0.005 - 0.002 * min(1.0, bright)))) for i in range(n)]
    bp = biquad_bandpass(noise, 1500 + bright * 2600, 1.3)
    for i in range(n):
        out[i] += bp[i] * (0.45 + 0.35 * bright) * min(1.3, 0.6 + speed * 0.1)

    return out


def synth_miscue_slip() -> list[float]:
    rng = random.Random(77)
    n = int(SR * 0.24)
    raw = [rng.gauss(0, 1) for _ in range(n)]
    bp1 = biquad_bandpass(raw, 2350.0, 5.5)
    bp2 = biquad_bandpass(raw, 3920.0, 7.0)
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        env = math.sin(min(1.0, t / 0.012) * math.pi * 0.5) * math.exp(-t / 0.042)
        chirp = math.sin(2.0 * math.pi * (1750.0 + 1100.0 * (t / 0.1)) * t)
        out[i] = env * (0.65 * bp1[i] + 0.5 * bp2[i] + 0.28 * chirp)
    return out


def synth_seamless_cloth_roll_loop() -> list[float]:
    """
    Seamless 3.0-second loop of a heavy phenolic sphere rolling over stretched wool baize
    atop a 45mm stone slate slab (low slate resonance ~75-185 Hz + fine worsted nap brush ~320-900 Hz).
    Uses circular Fourier synthesis so sample[0] and sample[N-1] join with zero click!
    """
    rng = random.Random(2026)
    dur = 3.0
    n = int(SR * dur)
    out = [0.0] * n

    # Sum 240 periodic harmonics in [55 Hz .. 1150 Hz] shaped to slate + wool nap spectrum
    for k in range(165, 3450, 7):
        freq = k / dur
        # Dual-lobe spectral envelope: stone slate bed around 115 Hz + wool nap hiss around 460 Hz
        slate_lobe = math.exp(-((freq - 112.0) / 62.0) ** 2)
        wool_lobe = 0.32 * math.exp(-((freq - 470.0) / 260.0) ** 2)
        amp = (slate_lobe + wool_lobe) * rng.uniform(0.5, 1.4)
        phase = rng.uniform(0.0, 2.0 * math.pi)
        w = 2.0 * math.pi * k / n
        for i in range(n):
            out[i] += amp * math.sin(w * i + phase)

    return out


def synth_cushion_impact(is_jaw: bool, hard: bool) -> list[float]:
    rng = random.Random(303 if is_jaw else 101)
    n = int(SR * 0.22)
    out = [0.0] * n
    f0 = 215.0 if is_jaw else (152.0 if hard else 124.0)
    for i in range(n):
        t = i / SR
        f_inst = f0 * (0.55 + 0.75 * math.exp(-t / 0.018))
        env = math.exp(-t / (0.028 if is_jaw else 0.042))
        out[i] = env * math.sin(2.0 * math.pi * f_inst * t)
        # Wood rail frame secondary resonance
        out[i] += 0.35 * math.exp(-t / 0.022) * math.sin(2.0 * math.pi * (340.0 if is_jaw else 265.0) * t)

    cloth_scrub = [rng.gauss(0, 1) * math.exp(-i / (SR * 0.015)) for i in range(n)]
    cloth_scrub = biquad_bandpass(cloth_scrub, 920.0, 1.1)
    for i in range(n):
        out[i] += cloth_scrub[i] * (0.35 if hard else 0.20)
    return out


def synth_pocket_drop(fast: bool) -> list[float]:
    rng = random.Random(509 if fast else 501)
    n = int(SR * 0.46)
    out = [0.0] * n

    # 1. Leather pocket shield impact at t = 0
    for i in range(int(SR * 0.14)):
        t = i / SR
        out[i] += (1.0 if fast else 0.65) * math.exp(-t / 0.026) * math.sin(2.0 * math.pi * (185.0 * math.exp(-t * 9.0) + 72.0) * t)

    leather_slap = biquad_bandpass([rng.gauss(0, 1) * math.exp(-i / (SR * 0.012)) for i in range(n)], 1150.0, 1.2)
    for i in range(n):
        out[i] += leather_slap[i] * (0.65 if fast else 0.32)

    # 2. Net / Gully bottom settle clunk at t = 0.11s (fast) or 0.14s (soft) + micro rattle
    t_drop = int(SR * (0.105 if fast else 0.135))
    for i in range(t_drop, min(n, t_drop + int(SR * 0.22))):
        t = (i - t_drop) / SR
        out[i] += 0.78 * math.exp(-t / 0.034) * math.sin(2.0 * math.pi * (295.0 * math.exp(-t * 11.0) + 96.0) * t)
        out[i] += 0.25 * math.exp(-t / 0.018) * math.sin(2.0 * math.pi * 640.0 * t)

    return out


def synth_chalk_brush() -> list[float]:
    rng = random.Random(808)
    n = int(SR * 0.42)
    raw = [rng.gauss(0, 1) for _ in range(n)]
    grit = biquad_bandpass(raw, 2150.0, 2.2)
    body = biquad_bandpass(raw, 880.0, 1.8)
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        # Two crisp rotational chalk twists
        e1 = math.exp(-((t - 0.085) / 0.048) ** 2)
        e2 = 0.88 * math.exp(-((t - 0.265) / 0.052) ** 2)
        env = e1 + e2
        out[i] = env * (0.72 * grit[i] + 0.34 * body[i])
    return out


def synth_room_ir(rt60: float, room_dims: tuple[float, float, float], warmth_lp: float, seed: int) -> tuple[list[float], list[float]]:
    """
    3D Shoebox Image-Source Early Reflections + Decorrelated Stereo Diffuse Velvet Tail.
    """
    rng = random.Random(seed)
    dur = min(1.35, rt60 * 1.15)
    n = int(SR * dur)
    left = [0.0] * n
    right = [0.0] * n

    lx, ly, lz = room_dims
    c_sound = 343.0
    decay_rate = 6.9078 / rt60

    # 1st & 2nd order 3D image-source wall/ceiling/floor reflections
    for ix in range(-2, 3):
        for iy in range(-2, 3):
            for iz in range(-2, 3):
                if ix == 0 and iy == 0 and iz == 0:
                    continue
                dist = math.sqrt((ix * lx) ** 2 + (iy * ly) ** 2 + (iz * lz) ** 2)
                delay_s = dist / c_sound
                idx = int(delay_s * SR)
                if idx >= n:
                    continue
                order = abs(ix) + abs(iy) + abs(iz)
                atten = (0.74 ** order) / max(1.0, dist * 0.45)
                pan = max(-0.9, min(0.9, (iz * lz) / max(1.0, dist)))
                gain_l = atten * math.sqrt(0.5 * (1.0 - pan))
                gain_r = atten * math.sqrt(0.5 * (1.0 + pan))
                sign = -1.0 if (order % 2 == 1) else 1.0
                left[idx] += sign * gain_l
                right[idx] += sign * gain_r

    # Diffuse late reverberation tail starting after 18 ms
    tail_start = int(0.018 * SR)
    for i in range(tail_start, n):
        t = i / SR
        env = 0.28 * math.exp(-decay_rate * t) * (1.0 - math.exp(-(t - 0.018) / 0.02))
        left[i] += env * rng.gauss(0, 1)
        right[i] += env * rng.gauss(0, 1)

    left = biquad_lowpass(left, warmth_lp)
    right = biquad_lowpass(right, warmth_lp)
    return left, right


def main() -> None:
    print("Baking 48kHz High-Definition Billiard Acoustic Sample Bank...")
    for v_name, spd, count in [("soft", 0.55, 3), ("med", 1.85, 3), ("hard", 4.2, 3), ("break", 8.8, 2)]:
        for k in range(1, count + 1):
            write_wav_mono(f"ball_hit_{v_name}_{k}.wav", synth_phenolic_ball_hit(spd, 100 + k * 37 + int(spd * 10)))

    for h in ["soft", "med", "hard"]:
        write_wav_mono(f"tip_{h}_low.wav", synth_cue_tip_strike(h, 1.4, hash(h + "l") & 0xFFFF))
        write_wav_mono(f"tip_{h}_high.wav", synth_cue_tip_strike(h, 5.0, hash(h + "h") & 0xFFFF))
    write_wav_mono("tip_phenolic_break.wav", synth_cue_tip_strike("phenolic", 9.5, 999))
    write_wav_mono("miscue_slip.wav", synth_miscue_slip())

    write_wav_mono("cloth_roll_loop.wav", synth_seamless_cloth_roll_loop(), peak_norm=0.45)

    write_wav_mono("cushion_soft.wav", synth_cushion_impact(False, False))
    write_wav_mono("cushion_hard.wav", synth_cushion_impact(False, True))
    write_wav_mono("jaw_rattle.wav", synth_cushion_impact(True, True))

    write_wav_mono("pocket_drop_soft.wav", synth_pocket_drop(False))
    write_wav_mono("pocket_drop_fast.wav", synth_pocket_drop(True))
    write_wav_mono("chalk_apply.wav", synth_chalk_brush())

    ir_l, ir_r = synth_room_ir(1.05, (16.0, 5.2, 14.0), 4200.0, 11)
    write_wav_stereo("ir_arena.wav", ir_l, ir_r)

    ir_l, ir_r = synth_room_ir(0.62, (11.5, 3.6, 9.5), 3400.0, 22)
    write_wav_stereo("ir_club.wav", ir_l, ir_r)

    ir_l, ir_r = synth_room_ir(0.42, (9.2, 3.4, 7.8), 5100.0, 33)
    write_wav_stereo("ir_studio.wav", ir_l, ir_r)

    total_bytes = sum(
        os.path.getsize(os.path.join(OUT_DIR, f))
        for f in os.listdir(OUT_DIR)
        if f.endswith(".wav")
    )
    print(f"Done! Generated {len(os.listdir(OUT_DIR))} studio 48kHz WAV files ({total_bytes / 1024:.1f} KB) in {OUT_DIR}")


if __name__ == "__main__":
    main()
