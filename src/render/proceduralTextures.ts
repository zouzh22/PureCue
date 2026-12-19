import * as THREE from 'three';
import { CLOTH_COLORS } from '../core/equipment';
import {
  BallVisualSpec,
  ButtWood,
  ClothColorPreset,
  CueInlayStyle,
  CueSpec,
  DisciplineId,
  ShaftMaterial,
  TableBlueprint,
} from '../core/types';

/**
 * PureCue V3 Artisan Procedural Material & Detail Map Generator.
 * Replaces coarse mismatched wallpaper textures with cohesive, cabinetmaker-grade
 * longitudinal hardwood grain, fine worsted wool baize micro-normals, Aramith phenolic
 * ball maps, and 8 distinct hand-inlaid cue stick UV maps (abalone diamonds, 4-point
 * butterfly flame veneers, 3K carbon twill weave, tulipwood floating points, etc.).
 */
export class ProceduralTextureFactory {
  private static ballCache = new Map<string, THREE.CanvasTexture>();
  private static clothCache = new Map<string, THREE.CanvasTexture>();
  private static ballRoughCache: THREE.CanvasTexture | null = null;
  private static cueSpliceCache = new Map<string, THREE.CanvasTexture>();
  private static woodCache = new Map<string, THREE.CanvasTexture>();
  private static baizeNormalCache: THREE.CanvasTexture | null = null;
  private static baizeRoughCache: THREE.CanvasTexture | null = null;
  private static woodPoreNormalCache: THREE.CanvasTexture | null = null;
  private static leatherAlbedoCache: THREE.CanvasTexture | null = null;
  private static leatherNormalCache: THREE.CanvasTexture | null = null;
  private static leatherRoughCache: THREE.CanvasTexture | null = null;
  private static contactShadowTex: THREE.CanvasTexture | null = null;

  public static getBallTexture(spec: BallVisualSpec, discipline: DisciplineId): THREE.CanvasTexture {
    const key = `v4_${discipline}_${spec.id}_${spec.primaryColor}_${spec.secondaryColor ?? ''}_${spec.label ?? ''}_${spec.isStripe ? 1 : 0}_${spec.hasDots ? 1 : 0}`;
    const cached = this.ballCache.get(key);
    if (cached) return cached;

    const W = 2048;
    const H = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    const phenolicIvory = '#f3ebd9';

    if (spec.isStripe && spec.secondaryColor) {
      ctx.fillStyle = phenolicIvory;
      ctx.fillRect(0, 0, W, H);
      const bandTop = Math.round(H * 0.235);
      const bandH = Math.round(H * 0.53);
      ctx.fillStyle = spec.primaryColor;
      ctx.fillRect(0, bandTop, W, bandH);
    } else {
      const baseCol =
        spec.group === 'cue' && spec.id === 0 && discipline !== 'pyramid'
          ? phenolicIvory
          : spec.primaryColor;
      ctx.fillStyle = baseCol;
      ctx.fillRect(0, 0, W, H);
    }

    let rng = (spec.id * 9781 + 137) >>> 0;
    for (let i = 0; i < 140; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const rx = rng % W;
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const ry = rng % H;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.01)' : 'rgba(0,0,0,0.012)';
      ctx.beginPath();
      ctx.arc(rx, ry, 22 + (i % 40), 0, Math.PI * 2);
      ctx.fill();
    }

    if (spec.hasDots) {
      const dotColor = spec.secondaryColor ?? '#b91c1c';
      ctx.fillStyle = dotColor;
      const rEq = H * 0.066;
      for (const u of [0.125, 0.375, 0.625, 0.875]) {
        ctx.beginPath();
        ctx.arc(u * W, H * 0.5, rEq, 0, Math.PI * 2);
        ctx.fill();
      }
      const poleBand = H * 0.066;
      ctx.fillRect(0, 0, W, poleBand);
      ctx.fillRect(0, H - poleBand, W, poleBand);
    }

    if (spec.label) {
      const isPyramid = discipline === 'pyramid';
      const medRadius = isPyramid ? H * 0.142 : H * 0.148;

      for (const u of [0.25, 0.75]) {
        const cx = u * W;
        const cy = H * 0.5;

        ctx.fillStyle = phenolicIvory;
        ctx.beginPath();
        ctx.arc(cx, cy, medRadius, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = isPyramid ? 'rgba(20,20,24,0.85)' : 'rgba(20,20,24,0.22)';
        ctx.lineWidth = isPyramid ? 5.5 : 3.0;
        ctx.beginPath();
        ctx.arc(cx, cy, medRadius * 0.87, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#111216';
        ctx.font = `800 ${Math.round(H * 0.168)}px "Georgia", "Times New Roman", "SF Pro Display", serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(spec.label, cx, cy + H * 0.006);

        if (spec.label === '6' || spec.label === '9') {
          ctx.fillRect(cx - medRadius * 0.28, cy + medRadius * 0.52, medRadius * 0.56, 7);
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    this.ballCache.set(key, tex);
    return tex;
  }

  public static getBallMicroRoughnessTexture(): THREE.CanvasTexture {
    if (this.ballRoughCache) return this.ballRoughCache;
    const W = 512;
    const H = 256;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#101010';
    ctx.fillRect(0, 0, W, H);

    let rng = 4242;
    for (let i = 0; i < 180; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const x = rng % W;
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const y = rng % H;
      const g = ctx.createRadialGradient(x, y, 1, x, y, 8 + (i % 12));
      g.addColorStop(0, 'rgba(62, 62, 62, 0.3)');
      g.addColorStop(1, 'rgba(16, 16, 16, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 22, y - 22, 44, 44);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    this.ballRoughCache = tex;
    return tex;
  }

  /**
   * Cabinetmaker-grade straight longitudinal hardwood grain texture (ZERO distorted plank knots).
   * Used on straight tournament rail beams, wainscoting stiles/panels, and furniture frames.
   */
  public static getFineHardwoodTexture(
    tone: 'mahogany' | 'dark_walnut' | 'warm_oak' | 'ebony_stain' | 'parquet_strip'
  ): THREE.CanvasTexture {
    const cached = this.woodCache.get(tone);
    if (cached) return cached;

    const W = 1024;
    const H = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    const palettes: Record<typeof tone, [string, string, string]> = {
      mahogany: ['#462117', '#5b2c1e', '#2d140d'],
      dark_walnut: ['#38261b', '#4b3425', '#241710'],
      warm_oak: ['#7c5738', '#916845', '#5e4028'],
      ebony_stain: ['#1d1c20', '#29282e', '#121114'],
      parquet_strip: ['#5a3e29', '#6b4b33', '#3d291a'],
    };
    const [base, light, dark] = palettes[tone];
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, W, H);

    if (tone === 'parquet_strip') {
      // Clean architectural multi-strip hardwood flooring planks with subtle micro-bevel seams
      const strips = 8;
      const stripH = H / strips;
      let rng = 7719;
      for (let s = 0; s < strips; s++) {
        const y0 = s * stripH;
        const joints = [0, ((s * 317 + 190) % 620) + 180, W];
        for (let j = 0; j < joints.length - 1; j++) {
          rng = (rng * 1664525 + 1013904223) >>> 0;
          const v = ((rng % 20) - 10) * 0.004;
          ctx.fillStyle = v > 0 ? light : base;
          ctx.globalAlpha = 0.25 + Math.abs(v) * 8;
          ctx.fillRect(joints[j], y0, joints[j + 1] - joints[j], stripH);
          ctx.globalAlpha = 1.0;

          // Vertical plank end-seam
          if (j > 0) {
            ctx.fillStyle = 'rgba(15, 9, 5, 0.55)';
            ctx.fillRect(joints[j], y0, 2, stripH);
          }
        }
        // Horizontal plank V-groove seam
        ctx.fillStyle = 'rgba(15, 9, 5, 0.62)';
        ctx.fillRect(0, y0, W, 2);
        ctx.fillStyle = 'rgba(255, 230, 195, 0.06)';
        ctx.fillRect(0, y0 + 2, W, 1.5);
      }
    }

    // Fine straight longitudinal wood pores & silky ray flecks along X
    let rng = 1337;
    for (let i = 0; i < 650; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const y = (rng % (H * 10)) * 0.1;
      const waveAmp = 1.2 + (i % 4) * 0.5;
      const freq = 0.004 + (i % 5) * 0.0015;
      ctx.strokeStyle = i % 3 === 0 ? light : dark;
      ctx.globalAlpha = i % 3 === 0 ? 0.08 : 0.14;
      ctx.lineWidth = 0.8 + (i % 3) * 0.5;
      ctx.beginPath();
      for (let x = 0; x <= W; x += 32) {
        const py = y + Math.sin(x * freq + i) * waveAmp;
        if (x === 0) ctx.moveTo(x, py);
        else ctx.lineTo(x, py);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1.0;

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    this.woodCache.set(tone, tex);
    return tex;
  }

  /**
   * Sub-0.06 mm Macro Worsted Wool Baize Twill Normal Map (Strachan 6811 / Simonis 860).
   * Bound to `tex.channel = 1` (`uv1` metric coordinates at 16 tiles/m -> ~0.95 mm yarn pitch!)
   * so zooming practically flush against the cloth reveals crisp intertwined wool threads.
   */
  public static getWorstedBaizeNormalTexture(): THREE.CanvasTexture {
    if (this.baizeNormalCache) return this.baizeNormalCache;
    const S = 512;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(S, S);
    const d = img.data;

    // Generate heightfield first, then take central differences for physically accurate OpenGL normals!
    const h = new Float32Array(S * S);
    const tau = Math.PI * 2;
    // Period = 8 px (512 / 8 = 64 seamlessly tiled threads per 6.25 cm tile -> 0.97 mm true yarn pitch!)
    const kYarn = tau / 8.0;
    const kTwist = tau / 3.2;

    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        // 2x2 diagonal worsted twill weave + warp/weft crowns + spun wool micro-fuzz
        const diagTwill = Math.cos((x + y) * (kYarn * 0.5));
        const warpCrown = Math.cos(x * kYarn);
        const weftCrown = Math.cos(y * kYarn);
        const yarnSelect = diagTwill >= 0 ? warpCrown * 0.62 + weftCrown * 0.25 : weftCrown * 0.62 + warpCrown * 0.25;
        const fiberTwist = Math.sin((x * 0.7 - y * 1.1) * kTwist) * 0.16;
        const h1 = (((x * 73856093) ^ (y * 19349663)) & 1023) / 1023 - 0.5;
        const h2 = ((((x + 3) * 83492791) ^ ((y + 7) * 2971215073)) & 1023) / 1023 - 0.5;
        h[y * S + x] = diagTwill * 0.42 + yarnSelect * 0.48 + fiberTwist + (h1 * 0.22 + h2 * 0.12);
      }
    }

    const strength = 38.0;
    for (let y = 0; y < S; y++) {
      const ym = ((y - 1 + S) % S) * S;
      const yp = ((y + 1) % S) * S;
      const y0 = y * S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) % S;
        const xp = (x + 1) % S;
        const dhdx = (h[y0 + xp] - h[y0 + xm]) * 0.5;
        const dhdy = (h[yp + x] - h[ym + x]) * 0.5;
        const nx = Math.max(0, Math.min(255, Math.round(128 - dhdx * strength)));
        const ny = Math.max(0, Math.min(255, Math.round(128 + dhdy * strength)));
        const idx = (y0 + x) * 4;
        d[idx] = nx;
        d[idx + 1] = ny;
        d[idx + 2] = 244;
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.channel = 1; // Bound to metric UV1!
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    this.baizeNormalCache = tex;
    return tex;
  }

  /**
   * Sub-0.06 mm Macro Worsted Wool Micro-Roughness Map (`tex.channel = 1` / `uv1`).
   */
  public static getWorstedBaizeRoughnessTexture(): THREE.CanvasTexture {
    if (this.baizeRoughCache) return this.baizeRoughCache;
    const S = 512;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(S, S);
    const d = img.data;
    const kYarn = (Math.PI * 2) / 8.0;

    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const twill = Math.cos((x + y) * (kYarn * 0.5));
        const crown = Math.max(Math.cos(x * kYarn), Math.cos(y * kYarn));
        const fuzz = (((x * 19349663) ^ (y * 83492791)) & 255) / 255 - 0.5;
        // High matte wool roughness [208..252] -> [0.81..0.99]: yarn crowns catch subtle light, valleys stay deep matte!
        const val = Math.max(204, Math.min(254, Math.round(232 - crown * 15 - twill * 8 + fuzz * 12)));
        const idx = (y * S + x) * 4;
        d[idx] = val;
        d[idx + 1] = val;
        d[idx + 2] = val;
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.channel = 1;
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    this.baizeRoughCache = tex;
    return tex;
  }

  /**
   * Cabinetmaker Hardwood Open-Pore Micro-Normal Map (`tex.channel = 1` / `uv1` at 10 tiles/m).
   */
  public static getHardwoodPoreNormalTexture(): THREE.CanvasTexture {
    if (this.woodPoreNormalCache) return this.woodPoreNormalCache;
    const S = 512;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    // Build heightfield canvas with elongated dark wood vessel pores along U
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);
    let rng = 918273;
    for (let i = 0; i < 1400; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const px = rng % S;
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const py = rng % S;
      const len = 10 + (rng % 26);
      ctx.strokeStyle = i % 5 === 0 ? 'rgba(155,155,155,0.28)' : 'rgba(55,55,55,0.45)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + len, py + ((i % 3) - 1) * 0.4);
      ctx.stroke();
      if (px + len > S) {
        ctx.beginPath();
        ctx.moveTo(px - S, py);
        ctx.lineTo(px - S + len, py);
        ctx.stroke();
      }
    }

    const src = ctx.getImageData(0, 0, S, S).data;
    const out = ctx.createImageData(S, S);
    const od = out.data;
    for (let y = 0; y < S; y++) {
      const ym = ((y - 1 + S) % S) * S;
      const yp = ((y + 1) % S) * S;
      const y0 = y * S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) % S;
        const xp = (x + 1) % S;
        const dx = (src[(y0 + xp) * 4] - src[(y0 + xm) * 4]) * 0.45;
        const dy = (src[(yp + x) * 4] - src[(ym + x) * 4]) * 0.85;
        const idx = (y0 + x) * 4;
        od[idx] = Math.max(0, Math.min(255, Math.round(128 - dx)));
        od[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dy)));
        od[idx + 2] = 248;
        od[idx + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.channel = 1;
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    this.woodPoreNormalCache = tex;
    return tex;
  }

  /**
   * Top-Grain Pebble Cowhide Saddle-Leather Maps (`albedo`, `normalMap`, `roughnessMap` on `UV1` / `channel = 1`).
   * Uses a seamless cellular Voronoi pebble heightfield + fine hide pores so pocket leather rims
   * have genuine matte waxed cowhide grain instead of smooth glossy plastic.
   */
  public static getSaddleLeatherTextures(): {
    map: THREE.CanvasTexture;
    normalMap: THREE.CanvasTexture;
    roughnessMap: THREE.CanvasTexture;
  } {
    if (this.leatherAlbedoCache && this.leatherNormalCache && this.leatherRoughCache) {
      return {
        map: this.leatherAlbedoCache,
        normalMap: this.leatherNormalCache,
        roughnessMap: this.leatherRoughCache,
      };
    }

    const S = 256;
    const cells = 24; // 24x24 toroidal Voronoi cells per tile -> crisp natural ~1.1mm pebble grain
    const jitterX = new Float32Array(cells * cells);
    const jitterY = new Float32Array(cells * cells);
    let rng = 615243;
    for (let i = 0; i < cells * cells; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      jitterX[i] = 0.14 + ((rng & 1023) / 1023) * 0.72;
      rng = (rng * 1664525 + 1013904223) >>> 0;
      jitterY[i] = 0.14 + ((rng & 1023) / 1023) * 0.72;
    }

    const h = new Float32Array(S * S);
    const cellScale = cells / S;
    for (let y = 0; y < S; y++) {
      const gy = y * cellScale;
      const cy0 = Math.floor(gy);
      for (let x = 0; x < S; x++) {
        const gx = x * cellScale;
        const cx0 = Math.floor(gx);
        let d1 = 99.0;
        let d2 = 99.0;
        for (let oy = -1; oy <= 1; oy++) {
          const nyCell = (cy0 + oy + cells) % cells;
          for (let ox = -1; ox <= 1; ox++) {
            const nxCell = (cx0 + ox + cells) % cells;
            const cIdx = nyCell * cells + nxCell;
            const px = cx0 + ox + jitterX[cIdx];
            const py = cy0 + oy + jitterY[cIdx];
            const dx = px - gx;
            const dy = py - gy;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < d1) {
              d2 = d1;
              d1 = dist;
            } else if (dist < d2) {
              d2 = dist;
            }
          }
        }
        // Rounded leather pebble dome with crisp crease valley (d2 - d1 -> 0 at pebble boundary)
        const edgeGap = Math.min(1.0, (d2 - d1) * 2.35);
        const dome = Math.pow(edgeGap, 0.52) * (1.0 - 0.18 * d1 * d1);
        const poreHash = (((x * 73856093) ^ (y * 19349663)) & 1023) / 1023;
        const porePit = poreHash < 0.09 ? -0.22 * (1 - poreHash / 0.09) : (poreHash - 0.5) * 0.06;
        const macroCrease =
          Math.sin(((x * 2 + y) * Math.PI * 2) / S) *
          Math.cos(((x - y * 2) * Math.PI * 2) / S) *
          0.1;
        h[y * S + x] = Math.max(0, Math.min(1, dome * 0.85 + 0.12 + porePit + macroCrease));
      }
    }

    const cAlb = document.createElement('canvas');
    const cNrm = document.createElement('canvas');
    const cRgh = document.createElement('canvas');
    cAlb.width = cNrm.width = cRgh.width = S;
    cAlb.height = cNrm.height = cRgh.height = S;

    const ctxAlb = cAlb.getContext('2d')!;
    const ctxNrm = cNrm.getContext('2d')!;
    const ctxRgh = cRgh.getContext('2d')!;
    const imgAlb = ctxAlb.createImageData(S, S);
    const imgNrm = ctxNrm.createImageData(S, S);
    const imgRgh = ctxRgh.createImageData(S, S);
    const dAlb = imgAlb.data;
    const dNrm = imgNrm.data;
    const dRgh = imgRgh.data;

    const strength = 95.0;
    for (let y = 0; y < S; y++) {
      const ym = ((y - 1 + S) % S) * S;
      const yp = ((y + 1) % S) * S;
      const y0 = y * S;
      for (let x = 0; x < S; x++) {
        const xm = (x - 1 + S) % S;
        const xp = (x + 1) % S;
        const hv = h[y0 + x];
        const dhdx = (h[y0 + xp] - h[y0 + xm]) * 0.5;
        const dhdy = (h[yp + x] - h[ym + x]) * 0.5;
        const idx = (y0 + x) * 4;

        // Warm chestnut saddle-tan cowhide: darker oil-tanned creases, rich warm pebble crowns
        const shade = 0.68 + 0.36 * hv;
        dAlb[idx] = Math.min(255, Math.round(146 * shade));
        dAlb[idx + 1] = Math.min(255, Math.round(80 * shade));
        dAlb[idx + 2] = Math.min(255, Math.round(42 * shade));
        dAlb[idx + 3] = 255;

        dNrm[idx] = Math.max(0, Math.min(255, Math.round(128 - dhdx * strength)));
        dNrm[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + dhdy * strength)));
        dNrm[idx + 2] = 242;
        dNrm[idx + 3] = 255;

        // Roughness: pebble crowns ~0.58 waxed satin, crease valleys ~0.88 matte
        const rVal = Math.max(138, Math.min(236, Math.round(226 - hv * 76)));
        dRgh[idx] = rVal;
        dRgh[idx + 1] = rVal;
        dRgh[idx + 2] = rVal;
        dRgh[idx + 3] = 255;
      }
    }
    ctxAlb.putImageData(imgAlb, 0, 0);
    ctxNrm.putImageData(imgNrm, 0, 0);
    ctxRgh.putImageData(imgRgh, 0, 0);

    const makeTex = (cv: HTMLCanvasElement, isColor: boolean) => {
      const t = new THREE.CanvasTexture(cv);
      if (isColor) t.colorSpace = THREE.SRGBColorSpace;
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.channel = 0;
      t.anisotropy = 16;
      t.needsUpdate = true;
      return t;
    };

    this.leatherAlbedoCache = makeTex(cAlb, true);
    this.leatherNormalCache = makeTex(cNrm, false);
    this.leatherRoughCache = makeTex(cRgh, false);
    return {
      map: this.leatherAlbedoCache,
      normalMap: this.leatherNormalCache,
      roughnessMap: this.leatherRoughCache,
    };
  }

  public static createTableClothTexture(
    table: TableBlueprint,
    colorPreset: ClothColorPreset,
    discipline: DisciplineId
  ): THREE.CanvasTexture {
    const mouthSig = table.pockets[0] ? table.pockets[0].mouthWidth.toFixed(4) : '0';
    const cacheKey = `cloth_v4_${table.id}_${colorPreset}_${discipline}_${mouthSig}`;
    const cached = this.clothCache.get(cacheKey);
    if (cached) {
      // Refresh LRU order
      this.clothCache.delete(cacheKey);
      this.clothCache.set(cacheKey, cached);
      return cached;
    }
    const W = 4096;
    const H = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    const baseHex = CLOTH_COLORS[colorPreset].mainHex;
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, W, H);

    // Subtle natural border AO near cushion banks (no painted white spots — 3D SpotLights light the cloth!)
    const edgeVig = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.34, W * 0.5, H * 0.5, W * 0.72);
    edgeVig.addColorStop(0, 'rgba(0, 0, 0, 0.0)');
    edgeVig.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
    ctx.fillStyle = edgeVig;
    ctx.fillRect(0, 0, W, H);

    // Fine directional brushed worsted wool nap lines + subtle micro-grain
    ctx.strokeStyle = 'rgba(255,255,255,0.016)';
    ctx.lineWidth = 1;
    for (let y = 0; y < H; y += 3) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.024)';
    for (let y = 1; y < H; y += 3) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    const toPxX = (x: number) => ((x + table.playLength * 0.5) / table.playLength) * W;
    const toPxY = (z: number) => ((z + table.playWidth * 0.5) / table.playWidth) * H;
    const scalePxPerMX = W / table.playLength;
    const scalePxPerMZ = H / table.playWidth;

    // Deep K-66 Cushion-Nose Overhang Soft Contact AO Skirt
    const aoMarginX = Math.round(0.058 * scalePxPerMX);
    const aoMarginY = Math.round(0.058 * scalePxPerMZ);

    const drawEdgeAO = (x0: number, y0: number, x1: number, y1: number, rx: number, ry: number, rw: number, rh: number) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
      g.addColorStop(0.38, 'rgba(0, 0, 0, 0.20)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(rx, ry, rw, rh);
    };
    drawEdgeAO(0, 0, 0, aoMarginY, 0, 0, W, aoMarginY);
    drawEdgeAO(0, H, 0, H - aoMarginY, 0, H - aoMarginY, W, aoMarginY);
    drawEdgeAO(0, 0, aoMarginX, 0, 0, 0, aoMarginX, H);
    drawEdgeAO(W, 0, W - aoMarginX, 0, W - aoMarginX, 0, aoMarginX, H);

    // Subtle natural cloth lip contour around pockets (zero dark black-hole ring!)
    if (table.hasPockets) {
      for (const p of table.pockets) {
        const px = toPxX(p.fallCenterX);
        const py = toPxY(p.fallCenterZ);
        const pr = p.fallRadius * scalePxPerMX * 1.42;
        const pg = ctx.createRadialGradient(px, py, pr * 0.55, px, py, pr);
        pg.addColorStop(0, 'rgba(0, 0, 0, 0.14)');
        pg.addColorStop(0.7, 'rgba(0, 0, 0, 0.05)');
        pg.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Regulation Cloth Lines & Spots (4096px razor-sharp crispness)
    ctx.strokeStyle = 'rgba(242, 244, 236, 0.52)';
    ctx.fillStyle = 'rgba(242, 244, 236, 0.66)';
    ctx.lineWidth = 3.4;

    if (discipline === 'snooker15' || discipline === 'snooker6') {
      const bx = toPxX(table.headStringX);
      ctx.beginPath();
      ctx.moveTo(bx, 2);
      ctx.lineTo(bx, H - 2);
      ctx.stroke();

      const rx = table.dZoneRadius * scalePxPerMX;
      const rz = table.dZoneRadius * scalePxPerMZ;
      ctx.beginPath();
      ctx.ellipse(bx, toPxY(0), rx, rz, 0, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();

      const spotCoords = [
        { x: table.headStringX, z: 0 },
        { x: table.headStringX, z: -table.dZoneRadius },
        { x: table.headStringX, z: table.dZoneRadius },
        { x: 0, z: 0 },
        { x: table.playLength * 0.25, z: 0 },
        { x: table.playLength * 0.5 - 0.324, z: 0 },
      ];
      for (const sp of spotCoords) {
        this.drawSpotCross(ctx, toPxX(sp.x), toPxY(sp.z), 8);
      }
    } else if (discipline === 'carom3' || discipline === 'carom1') {
      const spots = [
        { x: table.headStringX, z: 0 },
        { x: table.headStringX, z: 0.1825 },
        { x: table.headStringX, z: -0.1825 },
        { x: 0, z: 0 },
        { x: table.footSpotX, z: 0 },
      ];
      for (const sp of spots) {
        this.drawSpotCross(ctx, toPxX(sp.x), toPxY(sp.z), 6.5);
      }
    } else if (discipline === 'pyramid') {
      // Official ICP Russian Pyramid cloth markings: baulk line, head cross, center cross, foot cross & 15-ball triangle
      const hx = toPxX(table.headStringX);
      ctx.strokeStyle = 'rgba(242, 244, 236, 0.42)';
      ctx.beginPath();
      ctx.moveTo(hx, 2);
      ctx.lineTo(hx, H - 2);
      ctx.stroke();

      for (const sp of [
        { x: table.headStringX, z: 0 },
        { x: 0, z: 0 },
        { x: table.footSpotX, z: 0 },
      ]) {
        this.drawSpotCross(ctx, toPxX(sp.x), toPxY(sp.z), 7.5);
      }

      this.drawTriangleRackOutline(ctx, table, toPxX, toPxY, 5);
    } else {
      const hx = toPxX(table.headStringX);
      ctx.strokeStyle = 'rgba(242, 244, 236, 0.38)';
      ctx.beginPath();
      ctx.moveTo(hx, 2);
      ctx.lineTo(hx, H - 2);
      ctx.stroke();

      // Tournament penciled rack outline (9-ball diamond vs 15-ball triangle)
      if (discipline === 'american9') {
        this.drawNineBallDiamondOutline(ctx, table, toPxX, toPxY);
      } else {
        this.drawTriangleRackOutline(ctx, table, toPxX, toPxY, 5);
      }

      const fx = toPxX(table.footSpotX);
      const fy = toPxY(0);
      ctx.fillStyle = '#15171a';
      ctx.beginPath();
      ctx.arc(fx, fy, 8.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f2f0e6';
      ctx.beginPath();
      ctx.arc(fx, fy, 3.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(242, 244, 236, 0.55)';
      ctx.beginPath();
      ctx.arc(hx, fy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    tex.needsUpdate = true;

    // 6-entry LRU cache to prevent 44.7 MB VRAM leaks across room/table rebuilds!
    if (this.clothCache.size >= 6) {
      const oldestKey = this.clothCache.keys().next().value;
      if (oldestKey !== undefined) {
        const evicted = this.clothCache.get(oldestKey);
        this.clothCache.delete(oldestKey);
        evicted?.dispose();
      }
    }
    this.clothCache.set(cacheKey, tex);
    return tex;
  }

  /**
   * Generates a 1024x2048 Artisan Hand-Inlaid Cue Stick Texture!
   * Cylinder UV convention:
   * - X (0..W) wraps around circumference (0..2π)
   * - Y (0..H): Y=0 is Tip/Shaft end, Y=H is Butt end!
   */
  public static getArtisanCueTexture(
    shaft: ShaftMaterial,
    butt: ButtWood,
    inlayStyle: CueInlayStyle = 'classic_4pt_flame'
  ): THREE.CanvasTexture {
    const key = `v3_cue_${shaft}_${butt}_${inlayStyle}`;
    const cached = this.cueSpliceCache.get(key);
    if (cached) return cached;

    const W = 1024;
    const H = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    // 1. Shaft Base (Y = 0 .. 0.52 H)
    if (shaft === 'carbon') {
      ctx.fillStyle = '#1a1d24';
      ctx.fillRect(0, 0, W, H);
      // Crisp 3K diagonal carbon-fiber twill micro-weave
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
      ctx.lineWidth = 2;
      for (let k = -H; k < W + H; k += 8) {
        ctx.beginPath();
        ctx.moveTo(k, 0);
        ctx.lineTo(k + H * 0.4, H);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      for (let k = -H; k < W + H; k += 8) {
        ctx.beginPath();
        ctx.moveTo(k + 4, 0);
        ctx.lineTo(k + 4 - H * 0.4, H);
        ctx.stroke();
      }
    } else if (shaft === 'ash') {
      ctx.fillStyle = '#e7cf9e';
      ctx.fillRect(0, 0, W, H);
      // Authentic English Ash dark arrow-chevron cathedrals pointing toward tip!
      ctx.strokeStyle = 'rgba(112, 78, 38, 0.34)';
      ctx.lineWidth = 2.2;
      for (let p = 0; p < 2; p++) {
        const cx = (p + 0.5) * (W / 2);
        for (let r = 16; r < H * 0.9; r += 24) {
          ctx.beginPath();
          for (let dx = -W * 0.24; dx <= W * 0.24; dx += 8) {
            const norm = dx / (W * 0.24);
            const y = r + norm * norm * 165;
            if (dx === -W * 0.24) ctx.moveTo(cx + dx, y);
            else ctx.lineTo(cx + dx, y);
          }
          ctx.stroke();
        }
      }
    } else {
      // Silky North American Grade-AAA Hard Maple shaft
      ctx.fillStyle = '#f2dec0';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(176, 128, 76, 0.12)';
      for (let i = 0; i < 240; i++) {
        const x = (i * 73) % W;
        ctx.fillRect(x, 0, 1.5, H);
      }
    }

    // 2. Forearm & Butt Wood Sleeve (Y = 0.46 H .. H)
    const buttColors: Record<ButtWood, { base: string; grain: string }> = {
      ebony: { base: '#141215', grain: '#262126' },
      rosewood: { base: '#4a1e16', grain: '#290d08' },
      walnut: { base: '#473020', grain: '#2b1b10' },
      birdseye: { base: '#d9ad6f', grain: '#a8793d' },
      carbon_matte: { base: '#15181e', grain: '#222731' },
      purpleheart: { base: '#4c183d', grain: '#2f0b25' },
      tulipwood: { base: '#8c332b', grain: '#c96655' },
    };
    const bc = buttColors[butt] ?? buttColors.ebony;
    const spliceStartY = Math.round(H * 0.44);

    if (
      inlayStyle === 'classic_4pt_flame' ||
      inlayStyle === 'royal_crown_8pt' ||
      inlayStyle === 'french_butterfly'
    ) {
      // Hand-spliced sharp V-points rising from butt wood into the ash/maple forearm!
      const numPts = inlayStyle === 'royal_crown_8pt' ? 8 : 4;
      const veneers =
        inlayStyle === 'french_butterfly'
          ? ['#f97316', '#fde047', '#06b6d4', '#18181b', bc.base]
          : inlayStyle === 'royal_crown_8pt'
            ? ['#fcd34d', '#b91c1c', '#f5f5f4', bc.base]
            : ['#d97706', '#dc2626', '#fef3c7', bc.base];

      const ptW = W / numPts;
      veneers.forEach((col, vIdx) => {
        const inset = vIdx * 5.5;
        const tipY = spliceStartY + vIdx * 36;
        ctx.fillStyle = col;
        for (let p = 0; p < numPts; p++) {
          const x0 = p * ptW;
          const xm = x0 + ptW * 0.5;
          const x1 = x0 + ptW;
          ctx.beginPath();
          ctx.moveTo(x0 + inset, H);
          ctx.lineTo(xm, tipY);
          ctx.lineTo(x1 - inset, H);
          ctx.closePath();
          ctx.fill();
        }
      });

      // Lower second tier butterfly crown for French / Russian cues
      if (inlayStyle === 'french_butterfly' || inlayStyle === 'royal_crown_8pt') {
        const tier2Y = Math.round(H * 0.72);
        const tierCols = ['#eab308', '#ef4444', '#111827'];
        tierCols.forEach((col, idx) => {
          ctx.fillStyle = col;
          for (let p = 0; p < 4; p++) {
            const x0 = p * (W / 4);
            const xm = x0 + W / 8;
            const x1 = x0 + W / 4;
            ctx.beginPath();
            ctx.moveTo(x0 + idx * 7, H);
            ctx.lineTo(xm, tier2Y + idx * 34);
            ctx.lineTo(x1 - idx * 7, H);
            ctx.closePath();
            ctx.fill();
          }
        });
      }
    } else {
      // Clean Collar Joint Pool / Break / Jump Cue Forearm Transition at Y = 0.49 H
      const collarY = Math.round(H * 0.49);
      ctx.fillStyle = bc.base;
      ctx.fillRect(0, collarY, W, H - collarY);

      // Subtle wood grain streaks or birdseye spots on forearm & butt sleeve
      ctx.fillStyle = bc.grain;
      if (butt === 'birdseye') {
        for (let i = 0; i < 160; i++) {
          const bx = (i * 197) % W;
          const by = collarY + ((i * 353) % (H - collarY));
          ctx.globalAlpha = 0.25;
          ctx.beginPath();
          ctx.arc(bx, by, 4 + (i % 5), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1.0;
      } else {
        ctx.globalAlpha = 0.28;
        for (let i = 0; i < 120; i++) {
          const gx = (i * 89) % W;
          ctx.fillRect(gx, collarY, 3, H - collarY);
        }
        ctx.globalAlpha = 1.0;
      }

      // Draw Signature Inlays per Archetype!
      if (inlayStyle === 'dragon_gold_abalone') {
        // 4 Floating Gold-Trimmed Abalone Spearheads + Abalone Diamonds on Forearm & Butt Sleeve!
        const drawDiamond = (cx: number, cy: number, rx: number, ry: number) => {
          ctx.fillStyle = '#eab308'; // 24K Gold bezel
          ctx.beginPath();
          ctx.moveTo(cx, cy - ry - 4);
          ctx.lineTo(cx + rx + 4, cy);
          ctx.lineTo(cx, cy + ry + 4);
          ctx.lineTo(cx - rx - 4, cy);
          ctx.closePath();
          ctx.fill();

          const abGrad = ctx.createLinearGradient(cx - rx, cy - ry, cx + rx, cy + ry);
          abGrad.addColorStop(0, '#2dd4bf');
          abGrad.addColorStop(0.5, '#38bdf8');
          abGrad.addColorStop(1, '#a78bfa');
          ctx.fillStyle = abGrad;
          ctx.beginPath();
          ctx.moveTo(cx, cy - ry);
          ctx.lineTo(cx + rx, cy);
          ctx.lineTo(cx, cy + ry);
          ctx.lineTo(cx - rx, cy);
          ctx.closePath();
          ctx.fill();
        };

        for (let p = 0; p < 4; p++) {
          const cx = (p + 0.5) * (W / 4);
          // Forearm long golden dagger point + abalone diamond
          ctx.fillStyle = '#ca8a04';
          ctx.beginPath();
          ctx.moveTo(cx - 26, H * 0.68);
          ctx.lineTo(cx, H * 0.525);
          ctx.lineTo(cx + 26, H * 0.68);
          ctx.closePath();
          ctx.fill();

          drawDiamond(cx, H * 0.62, 13, 34);
          // Butt sleeve matching abalone crown diamonds
          drawDiamond(cx, H * 0.91, 18, 42);
        }

        // Precision Silver/Gold Railroad Check Rings!
        for (const ry of [H * 0.495, H * 0.685, H * 0.855, H * 0.965]) {
          ctx.fillStyle = '#d4af37';
          ctx.fillRect(0, ry - 4, W, 8);
          ctx.fillStyle = '#111113';
          for (let rx = 0; rx < W; rx += 32) {
            ctx.fillRect(rx, ry - 2.5, 14, 5);
          }
        }
      } else if (inlayStyle === 'tulip_6pt_pearl') {
        // Birdseye Maple Forearm with 6 Floating Brazilian Tulipwood Points & Mother-of-Pearl Inlays!
        ctx.fillStyle = '#e5be82';
        ctx.fillRect(0, collarY, W, Math.round(H * 0.21));
        for (let p = 0; p < 6; p++) {
          const cx = (p + 0.5) * (W / 6);
          ctx.fillStyle = '#992b24';
          ctx.beginPath();
          ctx.moveTo(cx - 24, H * 0.69);
          ctx.lineTo(cx, H * 0.52);
          ctx.lineTo(cx + 24, H * 0.69);
          ctx.closePath();
          ctx.fill();

          // Mother-of-pearl oval dot inside each point & butt sleeve
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.ellipse(cx, H * 0.63, 8, 18, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(cx, H * 0.915, 11, 24, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (inlayStyle === 'stealth_carbon_rings') {
        // Cobalt-Blue & Brushed Titanium Double Accent Bands
        for (const ry of [H * 0.495, H * 0.675, H * 0.915]) {
          ctx.fillStyle = '#0ea5e9';
          ctx.fillRect(0, ry - 5, W, 10);
          ctx.fillStyle = '#e2e8f0';
          ctx.fillRect(0, ry - 9, W, 3);
          ctx.fillRect(0, ry + 6, W, 3);
        }
      } else if (inlayStyle === 'thunder_break_bands') {
        // Gloss Black & Metallic Violet Power Chevrons on Purpleheart Break Forearm
        for (const ry of [H * 0.51, H * 0.66, H * 0.92]) {
          ctx.fillStyle = '#111216';
          ctx.fillRect(0, ry - 12, W, 24);
          ctx.fillStyle = '#c084fc';
          ctx.fillRect(0, ry - 3, W, 6);
        }
      } else if (inlayStyle === 'feather_jump_minimal') {
        ctx.fillStyle = '#34d399';
        ctx.fillRect(0, H * 0.5 - 4, W, 8);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 16;
    tex.needsUpdate = true;
    this.cueSpliceCache.set(key, tex);
    return tex;
  }

  public static getBallContactShadowTexture(): THREE.CanvasTexture {
    if (this.contactShadowTex) return this.contactShadowTex;
    const S = 128;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S * 0.48);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
    grad.addColorStop(0.38, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.1)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    this.contactShadowTex = tex;
    return tex;
  }

  private static drawSpotCross(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.save();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = 'rgba(240, 245, 235, 0.65)';
    ctx.beginPath();
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
    ctx.restore();
  }

  private static drawTriangleRackOutline(
    ctx: CanvasRenderingContext2D,
    table: TableBlueprint,
    toPxX: (x: number) => number,
    toPxY: (z: number) => number,
    rows: number
  ): void {
    const D = table.ballDiameter;
    const R = D * 0.5;
    const rowStep = D * (Math.sqrt(3) / 2);
    // Outer tangent triangle enclosing `rows` tightly racked spheres
    const apexX = table.footSpotX - D;
    const backX = table.footSpotX + (rows - 1) * rowStep + R;
    const backHalfZ = ((rows - 1) * 0.5) * D + R * Math.sqrt(3);

    ctx.save();
    ctx.strokeStyle = 'rgba(242, 244, 236, 0.24)';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(toPxX(apexX), toPxY(0));
    ctx.lineTo(toPxX(backX), toPxY(-backHalfZ));
    ctx.lineTo(toPxX(backX), toPxY(backHalfZ));
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  private static drawNineBallDiamondOutline(
    ctx: CanvasRenderingContext2D,
    table: TableBlueprint,
    toPxX: (x: number) => number,
    toPxY: (z: number) => number
  ): void {
    const D = table.ballDiameter;
    const R = D * 0.5;
    const rowStep = D * (Math.sqrt(3) / 2);
    const frontX = table.footSpotX - D;
    const midX = table.footSpotX + 2 * rowStep;
    const backX = table.footSpotX + 4 * rowStep + D;
    const wingZ = D + R * (2 / Math.sqrt(3));

    ctx.save();
    ctx.strokeStyle = 'rgba(242, 244, 236, 0.24)';
    ctx.lineWidth = 2.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(toPxX(frontX), toPxY(0));
    ctx.lineTo(toPxX(midX), toPxY(-wingZ));
    ctx.lineTo(toPxX(backX), toPxY(0));
    ctx.lineTo(toPxX(midX), toPxY(wingZ));
    ctx.closePath();
    ctx.stroke();
    this.drawSpotCross(ctx, toPxX(midX), toPxY(0), 5.5);
    ctx.restore();
  }
}
