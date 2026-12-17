import * as THREE from 'three';
import { CLOTH_COLORS } from '../core/equipment';
import {
  BallVisualSpec,
  ButtWood,
  ClothColorPreset,
  DisciplineId,
  ShaftMaterial,
  TableBlueprint,
} from '../core/types';

/**
 * High-Resolution (2048x1024) Procedural Detail & Overlay Map Generator.
 * Works alongside real 4K photographic PBR maps (PbrAssetLoader) to produce:
 * - Authentic warm phenolic resin Aramith Tournament ball maps + micro-chalk wear roughness maps
 * - Slate baize cloth albedo with baked K-66 cushion-overhang soft AO perimeter shadow & chalk burnish marks
 * - Hand-spliced 4-point butterfly veneer cue shaft/butt textures (Ash chevrons + Ebony/Rosewood flame veneers).
 */
export class ProceduralTextureFactory {
  private static ballCache = new Map<string, THREE.CanvasTexture>();
  private static ballRoughCache: THREE.CanvasTexture | null = null;
  private static cueSpliceCache = new Map<string, THREE.CanvasTexture>();
  private static contactShadowTex: THREE.CanvasTexture | null = null;

  public static getBallTexture(spec: BallVisualSpec, discipline: DisciplineId): THREE.CanvasTexture {
    const key = `v2_${discipline}_${spec.id}_${spec.primaryColor}_${spec.isStripe ? 1 : 0}_${spec.hasDots ? 1 : 0}`;
    const cached = this.ballCache.get(key);
    if (cached) return cached;

    const W = 2048;
    const H = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    // Warm authentic Aramith phenolic ivory cream (#f3ebd8) rather than sterile paper white
    const phenolicIvory = '#f2ead7';

    if (spec.isStripe && spec.secondaryColor) {
      ctx.fillStyle = phenolicIvory;
      ctx.fillRect(0, 0, W, H);

      // Rich pigmented resin stripe band with subtle subsurface border transition
      const bandTop = Math.round(H * 0.235);
      const bandH = Math.round(H * 0.53);
      ctx.fillStyle = spec.primaryColor;
      ctx.fillRect(0, bandTop, W, bandH);
    } else {
      const baseCol = spec.group === 'cue' && spec.id === 0 && discipline !== 'pyramid'
        ? phenolicIvory
        : spec.primaryColor;
      ctx.fillStyle = baseCol;
      ctx.fillRect(0, 0, W, H);
    }

    // Subtle organic resin depth & micro-chalk mottling
    let rng = (spec.id * 9781 + 137) >>> 0;
    for (let i = 0; i < 180; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const rx = (rng % W);
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const ry = (rng % H);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.012)' : 'rgba(0,0,0,0.014)';
      ctx.beginPath();
      ctx.arc(rx, ry, 24 + (i % 45), 0, Math.PI * 2);
      ctx.fill();
    }

    // 6-Red-Dot Aramith Pro-Cup Cue Ball / Dotted Carom Ball
    if (spec.hasDots) {
      const dotColor = spec.secondaryColor ?? '#b91c1c';
      ctx.fillStyle = dotColor;
      const rEq = H * 0.068;
      for (const u of [0.125, 0.375, 0.625, 0.875]) {
        ctx.beginPath();
        ctx.arc(u * W, H * 0.5, rEq, 0, Math.PI * 2);
        ctx.fill();
      }
      const poleBand = H * 0.068;
      ctx.fillRect(0, 0, W, poleBand);
      ctx.fillRect(0, H - poleBand, W, poleBand);
    }

    // Crisp Tournament Number Medallions on opposite equatorial faces (zero polar distortion)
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

        // Classic Aramith Tournament thin inner black trim ring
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

  /**
   * Subtle clearcoat micro-roughness & chalk-contact map so phenolic balls show ultra-realistic
   * specular surface character instead of sterile CG mirror perfection.
   */
  public static getBallMicroRoughnessTexture(): THREE.CanvasTexture {
    if (this.ballRoughCache) return this.ballRoughCache;
    const W = 512;
    const H = 256;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#121212'; // Base roughness ~0.07
    ctx.fillRect(0, 0, W, H);

    let rng = 4242;
    for (let i = 0; i < 220; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const x = rng % W;
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const y = rng % H;
      // Faint chalk dust micro-patches (slightly higher roughness ~0.22)
      const g = ctx.createRadialGradient(x, y, 1, x, y, 8 + (i % 14));
      g.addColorStop(0, 'rgba(68, 68, 68, 0.35)');
      g.addColorStop(1, 'rgba(18, 18, 18, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 24, y - 24, 48, 48);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    this.ballRoughCache = tex;
    return tex;
  }

  /**
   * Generates a 2048x1024 Tournament Slate Cloth Albedo Map featuring:
   * - Subtle directional wool nap sheen & center table illumination falloff
   * - Authentic chalk-burnish & break-line play marks
   * - Rich baked K-66 cushion-overhang soft Ambient Occlusion shadow skirt along all 4 rails & pocket throats
   * - Crisp regulation markings (Snooker Baulk + D-zone + 6 spots, Pool Head string + Foot rack, Carom spots).
   */
  public static createTableClothTexture(
    table: TableBlueprint,
    colorPreset: ClothColorPreset,
    discipline: DisciplineId
  ): THREE.CanvasTexture {
    const W = 2048;
    const H = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    const baseHex = CLOTH_COLORS[colorPreset].mainHex;
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, W, H);

    // 1. Subtle overhead competition canopy light falloff across the cloth
    const canopyGrad = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.06, W * 0.5, H * 0.5, W * 0.65);
    canopyGrad.addColorStop(0, 'rgba(255, 252, 240, 0.07)');
    canopyGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.0)');
    canopyGrad.addColorStop(1, 'rgba(0, 0, 0, 0.16)');
    ctx.fillStyle = canopyGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Directional wool baize brush fibers + subtle tournament ball-track / break-spot burnish
    ctx.strokeStyle = 'rgba(255,255,255,0.016)';
    ctx.lineWidth = 1;
    for (let y = 0; y < H; y += 2) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    const toPxX = (x: number) => ((x + table.playLength * 0.5) / table.playLength) * W;
    const toPxY = (z: number) => ((z + table.playWidth * 0.5) / table.playWidth) * H;
    const scalePxPerMX = W / table.playLength;
    const scalePxPerMZ = H / table.playWidth;

    // Subtle realistic chalk-dust & ball-strike burnish marks near break area and foot spot
    let rng = 9001;
    for (let i = 0; i < 65; i++) {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const bx = W * 0.15 + (rng % Math.floor(W * 0.7));
      rng = (rng * 1664525 + 1013904223) >>> 0;
      const by = H * 0.15 + (rng % Math.floor(H * 0.7));
      const g = ctx.createRadialGradient(bx, by, 1, bx, by, 12 + (i % 18));
      g.addColorStop(0, 'rgba(220, 245, 235, 0.026)');
      g.addColorStop(1, 'rgba(220, 245, 235, 0.0)');
      ctx.fillStyle = g;
      ctx.fillRect(bx - 32, by - 32, 64, 64);
    }

    // 3. Baked K-66 Cushion-Nose Overhang Ambient Occlusion Shadow Skirt along all 4 rails!
    const aoMarginX = Math.round(0.055 * scalePxPerMX);
    const aoMarginY = Math.round(0.055 * scalePxPerMZ);

    const topAO = ctx.createLinearGradient(0, 0, 0, aoMarginY);
    topAO.addColorStop(0, 'rgba(0, 0, 0, 0.48)');
    topAO.addColorStop(0.4, 'rgba(0, 0, 0, 0.16)');
    topAO.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = topAO;
    ctx.fillRect(0, 0, W, aoMarginY);

    const botAO = ctx.createLinearGradient(0, H, 0, H - aoMarginY);
    botAO.addColorStop(0, 'rgba(0, 0, 0, 0.48)');
    botAO.addColorStop(0.4, 'rgba(0, 0, 0, 0.16)');
    botAO.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = botAO;
    ctx.fillRect(0, H - aoMarginY, W, aoMarginY);

    const leftAO = ctx.createLinearGradient(0, 0, aoMarginX, 0);
    leftAO.addColorStop(0, 'rgba(0, 0, 0, 0.48)');
    leftAO.addColorStop(0.4, 'rgba(0, 0, 0, 0.16)');
    leftAO.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = leftAO;
    ctx.fillRect(0, 0, aoMarginX, H);

    const rightAO = ctx.createLinearGradient(W, 0, W - aoMarginX, 0);
    rightAO.addColorStop(0, 'rgba(0, 0, 0, 0.48)');
    rightAO.addColorStop(0.4, 'rgba(0, 0, 0, 0.16)');
    rightAO.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = rightAO;
    ctx.fillRect(W - aoMarginX, 0, aoMarginX, H);

    // 4. Crisp Regulation Cloth Markings
    ctx.strokeStyle = 'rgba(242, 244, 236, 0.56)';
    ctx.fillStyle = 'rgba(242, 244, 236, 0.68)';
    ctx.lineWidth = 2.5;

    if (discipline === 'snooker15' || discipline === 'snooker6') {
      const bx = toPxX(table.headStringX);
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx, H);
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
    } else {
      const hx = toPxX(table.headStringX);
      ctx.strokeStyle = 'rgba(242, 244, 236, 0.36)';
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, H);
      ctx.stroke();

      // Authentic black-ringed tournament paper spot sticker at Foot Spot!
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
    return tex;
  }

  /**
   * Generates a 1024x1024 Hand-Spliced Four-Point Ebony/Rosewood & Flame-Veneer Cue Texture!
   * When wrapped onto a cylinder along Y (u = circumference 0..1, v = length 0..1):
   * - Shaft region shows directional English Ash Chevron grain arrows / Hard Maple / 3K Carbon Twill
   * - Forearm & Butt region shows 4 sharp hand-spliced points with maple/amber/crimson butterfly veneers!
   */
  public static getHandSplicedCueTexture(
    shaft: ShaftMaterial,
    butt: ButtWood
  ): THREE.CanvasTexture {
    const key = `splice_${shaft}_${butt}`;
    const cached = this.cueSpliceCache.get(key);
    if (cached) return cached;

    const W = 1024;
    const H = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    // 1. Base Shaft Material across full canvas
    if (shaft === 'carbon') {
      ctx.fillStyle = '#17191d';
      ctx.fillRect(0, 0, W, H);
      const cell = 8;
      for (let y = 0; y < H; y += cell) {
        for (let x = 0; x < W; x += cell) {
          const d = ((x + y) / cell) % 2 === 0;
          ctx.fillStyle = d ? '#272b33' : '#111317';
          ctx.fillRect(x, y, cell - 1, cell - 1);
        }
      }
    } else if (shaft === 'ash') {
      ctx.fillStyle = '#dec28d';
      ctx.fillRect(0, 0, W, H);
      // Fine pores + iconic English Ash forward V-chevrons (2 opposing grain faces around circumference)
      ctx.strokeStyle = 'rgba(104, 68, 30, 0.46)';
      ctx.lineWidth = 2.0;
      for (const cx of [W * 0.25, W * 0.75]) {
        for (let k = -6; k < 28; k++) {
          const apexY = k * 38;
          ctx.beginPath();
          ctx.moveTo(cx - W * 0.21, apexY + 115);
          ctx.quadraticCurveTo(cx, apexY - 25, cx + W * 0.21, apexY + 115);
          ctx.stroke();
        }
      }
    } else {
      // North American Hard Rock Maple
      ctx.fillStyle = '#ead4a9';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(168, 126, 72, 0.24)';
      ctx.lineWidth = 1.4;
      for (let x = 0; x < W; x += 5) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + Math.sin(x * 0.04) * 5, H);
        ctx.stroke();
      }
    }

    // 2. Four-Point Hand-Spliced Butt & Flame Veneers on lower 48% of cue!
    const buttPalette: Record<ButtWood, { main: string; veneer1: string; veneer2: string }> = {
      ebony: { main: '#141212', veneer1: '#d97706', veneer2: '#f59e0b' },
      rosewood: { main: '#4a1b15', veneer1: '#b91c1c', veneer2: '#e7cba0' },
      walnut: { main: '#3f2818', veneer1: '#059669', veneer2: '#e7cba0' },
      birdseye: { main: '#c59b5f', veneer1: '#1e293b', veneer2: '#b45309' },
      carbon_matte: { main: '#101216', veneer1: '#0284c7', veneer2: '#38bdf8' },
    };
    const pal = buttPalette[butt];

    // Draw 4 sharp splices climbing from bottom (y = H) up to y = H * 0.44
    const drawSplices = (tipY: number, baseHalfW: number, color: string) => {
      ctx.fillStyle = color;
      for (let p = 0; p < 4; p++) {
        const cx = ((p + 0.5) / 4) * W;
        ctx.beginPath();
        ctx.moveTo(cx - baseHalfW, H);
        ctx.quadraticCurveTo(cx - baseHalfW * 0.35, (H + tipY) * 0.5, cx, tipY);
        ctx.quadraticCurveTo(cx + baseHalfW * 0.35, (H + tipY) * 0.5, cx + baseHalfW, H);
        ctx.closePath();
        ctx.fill();
      }
    };

    // Triple layered flame veneers + solid hardwood butt sleeve
    drawSplices(H * 0.42, W * 0.145, pal.veneer2);
    drawSplices(H * 0.435, W * 0.136, pal.veneer1);
    drawSplices(H * 0.45, W * 0.128, pal.main);
    ctx.fillStyle = pal.main;
    ctx.fillRect(0, Math.round(H * 0.78), W, Math.round(H * 0.22));

    // Mother-of-pearl / Brass maker's badge plaque near butt cap
    ctx.fillStyle = '#e6c875';
    ctx.fillRect(Math.round(W * 0.22), Math.round(H * 0.89), Math.round(W * 0.06), Math.round(H * 0.045));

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

    const grad = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.03, S * 0.5, S * 0.5, S * 0.48);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.88)');
    grad.addColorStop(0.38, 'rgba(0, 0, 0, 0.48)');
    grad.addColorStop(0.75, 'rgba(0, 0, 0, 0.11)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, S, S);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    this.contactShadowTex = tex;
    return tex;
  }

  private static drawSpotCross(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    armPx: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(cx - armPx, cy);
    ctx.lineTo(cx + armPx, cy);
    ctx.moveTo(cx, cy - armPx);
    ctx.lineTo(cx, cy + armPx);
    ctx.stroke();
  }
}
