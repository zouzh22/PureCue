# Third-Party Open-Source & Creative Commons Asset Notices

PureCue Simulator is released under the **MIT License**. Its bundled 3D models, PBR materials, HDRIs, and real-recorded acoustic samples are derived from the following permissive open-source, CC-BY 4.0, and CC0 / Public-Domain works:

## 1. Studio & Tournament Acoustic Recordings (`public/assets/audio/*.wav`)
- **`KVV_Audio` 96 kHz Indoor Billiards Studio Foley Pack** (Freesound.org, licensed under **CC BY 4.0** — https://creativecommons.org/licenses/by/4.0/)
  - `851086` (*SPRTIndor-BILLIARDS_Billiard Ball Cue Hit 01_KVV AUDIO_FREE* by KVV_Audio — https://freesound.org/s/851086/)
  - `830221` (*SPRTIndor_Billiard Cue Ball Strike 01_KVV AUDIO_FREE* by KVV_Audio — https://freesound.org/s/830221/)
  - `851087` (*SPRTIndor-BILLIARDS_Billiard Ball Impact 01_KVV AUDIO_FREE* by KVV_Audio — https://freesound.org/s/851087/)
  - `851088` (*SPRTIndor-BILLIARDS_Billiard Ball Impact Multiple 01_KVV AUDIO_FREE* by KVV_Audio — https://freesound.org/s/851088/)
  - `851089` (*SPRTIndor-BILLIARDS_Dropping Ball In Full Pocket 01_KVV AUDIO_FREE* by KVV_Audio — https://freesound.org/s/851089/)
  - `851090` (*SPRTIndor-BILLIARDS_Dropping Ball In Pocket 01_KVV AUDIO_FREE* by KVV_Audio — https://freesound.org/s/851090/)
  - Modifications: Downsampled to 48 kHz, onset-trimmed (< 0.30 ms), and dynamically mastered into multi-velocity cue, ball, and pocket WAV layers via `scripts/build_real_audio_bank.py`.
- **`ekiefl/pooltool` Table Recordings** (`ball.ogg`, `cue.ogg`, `cushion.ogg`, `pocket.ogg`)
  - Repository: https://github.com/ekiefl/pooltool
  - Author: Evan Kiefl & contributors
  - License: **Apache License, Version 2.0** (https://www.apache.org/licenses/LICENSE-2.0)
- **Freesound.org CC0 1.0 Public Domain Recordings**:
  - `218168` (*snooker.wav* real 12ft Snooker match recording by huubjeroen) — CC0 1.0 Universal
  - `147578` (*8 ball - billiard.wav* by allberto) — CC0 1.0 Universal
  - `204187` (*pool_break.wav*) — CC0 1.0 Universal
  - `441857` (*B_1 pool ball falling.wav*) — CC0 1.0 Universal
  - `365477` (*Adding chalk to a snooker cue*) — CC0 1.0 Universal

## 2. 3D Hall Furniture, 4K PBR Textures & 32-bit HDRIs (`public/assets/`)
- **Poly Haven** (https://polyhaven.com) — All 3D furniture models, 4K wood/leather/plaster/fabric PBR texture maps, and 32-bit `.hdr` environment lighting maps are licensed under **CC0 1.0 Universal (Public Domain)**.
