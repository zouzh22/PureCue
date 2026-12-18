# Third-Party Open-Source & Public-Domain Asset Notices

PureCue Simulator is released under the **MIT License**. Its bundled 3D models, PBR materials, HDRIs, and real-recorded acoustic samples are derived from the following permissive open-source and CC0 / Public-Domain works:

## 1. Acoustic Recordings (`public/assets/audio/*.wav`)
- **`ekiefl/pooltool` Sound Assets** (`ball.ogg`, `cue.ogg`, `cushion.ogg`, `pocket.ogg`)
  - Repository: https://github.com/ekiefl/pooltool
  - Author: Evan Kiefl & contributors
  - License: **Apache License, Version 2.0** (https://www.apache.org/licenses/LICENSE-2.0)
  - Modifications: Resampled to 48 kHz, onset-trimmed, and dynamically EQ-layered into multi-velocity WAV variations via `scripts/build_real_audio_bank.py`.
- **Freesound.org CC0 1.0 Public Domain Recordings**:
  - `539854` (*billiard ball clack* by Za-Games) — CC0 1.0 Universal
  - `531226` (*Pool balls hitting together*) — CC0 1.0 Universal
  - `443067` (*Pool_Table_Ball_Hit*) — CC0 1.0 Universal
  - `886454` (*SPRTIndor_Billiards Cue Strike x 3*) — CC0 1.0 Universal
  - `675330` (*S02-22 Billiards cue stick hits ball*) — CC0 1.0 Universal
  - `204187` (*pool_break*) — CC0 1.0 Universal
  - `365525` (*Potting snooker balls*) — CC0 1.0 Universal
  - `441857` (*B_1 pool ball falling*) — CC0 1.0 Universal
  - `365477` (*Adding chalk to a snooker cue*) — CC0 1.0 Universal

## 2. 3D Hall Furniture, 4K PBR Textures & 32-bit HDRIs (`public/assets/`)
- **Poly Haven** (https://polyhaven.com) — All 3D furniture models, 4K wood/leather/plaster/fabric PBR texture maps, and 32-bit `.hdr` environment lighting maps are licensed under **CC0 1.0 Universal (Public Domain)**.
