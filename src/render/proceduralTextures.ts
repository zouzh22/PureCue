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
 * Generates and caches crisp procedural PBR textures (balls, directional baize cloth + markings,
 * wood grains, ash cue chevrons, carbon fiber weave, and soft ball contact-AO shadows)
 * with zero external image dependencies and minimal GPU VRAM footprint.
 */
export class ProceduralTextureFactory {
  private static ballCache = new Map<string, THREE.CanvasTexture>();
  private static woodCache = new Map<string, THREE.CanvasTexture>();
  private static contactShadowTex: THREE.CanvasTexture | null = null;
  private static clothBumpTex: THREE.DataTexture | null = null;

  public static getBallTexture(spec: BallVisualSpec, discipline: DisciplineId): THREE.CanvasTexture {
    const key = `${discipline}_${spec.id}_${spec.primaryColor}_${spec.isStripe ? 1 : 0}_${spec.hasDots ? 1 : 0}`;
    const cached = this.ballCache.get(key);
    if (cached) return cached;

    const W = 1024;
    const H = 512;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    // Base fill
    if (spec.isStripe && spec.secondaryColor) {
      // Ivory white base with bold equatorial color band (v in [0.24, 0.76])
      ctx.fillStyle = spec.secondaryColor;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = spec.primaryColor;
      ctx.fillRect(0, Math.round(H * 0.23), W, Math.round(H * 0.54));
    } else {
      ctx.fillStyle = spec.primaryColor;
      ctx.fillRect(0, 0, W, H);
    }

    // 6-Dot Pro-Cup TV Cue Ball / Dotted Carom Ball
    if (spec.hasDots) {
      const dotColor = spec.secondaryColor ?? '#c82424';
      ctx.fillStyle = dotColor;
      // 4 equatorial spots at u = 0.125, 0.375, 0.625, 0.875 (v = 0.5, zero UV distortion!)
      const rEq = H * 0.072;
      for (const u of [0.125, 0.375, 0.625, 0.875]) {
        ctx.beginPath();
        ctx.arc(u * W, H * 0.5, rEq, 0, Math.PI * 2);
        ctx.fill();
      }
      // North & South pole caps (in equirectangular UV, poles span all u for v < rPole and v > 1 - rPole)
      const poleBand = H * 0.072;
      ctx.fillRect(0, 0, W, poleBand);
      ctx.fillRect(0, H - poleBand, W, poleBand);
    }

    // Numbered Medallions on opposite equatorial sides (u = 0.25 and u = 0.75, v = 0.5 -> ZERO polar distortion!)
    if (spec.label) {
      const isPyramid = discipline === 'pyramid';
      const medRadius = isPyramid ? H * 0.145 : H * 0.155;

      for (const u of [0.25, 0.75]) {
        const cx = u * W;
        const cy = H * 0.5;

        // Crisp ivory medallion circle
        ctx.fillStyle = '#f8f5ec';
        ctx.beginPath();
        ctx.arc(cx, cy, medRadius, 0, Math.PI * 2);
        ctx.fill();

        if (isPyramid) {
          ctx.strokeStyle = '#222222';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(cx, cy, medRadius * 0.86, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Bold tournament numeral
        ctx.fillStyle = '#111215';
        ctx.font = `800 ${Math.round(H * 0.175)}px "SF Pro Display", "Helvetica Neue", Arial, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(spec.label, cx, cy + H * 0.008);

        // Classic underline beneath 6 and 9
        if (spec.label === '6' || spec.label === '9') {
          ctx.fillRect(cx - medRadius * 0.32, cy + medRadius * 0.52, medRadius * 0.64, 4.5);
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    this.ballCache.set(key, tex);
    return tex;
  }

  /**
   * Generates the full slate baize texture with directional wool fiber grain, subtle rail contact wear,
   * and exact regulation table markings (Snooker Baulk + D-zone + 6 spots, Pool Head string + Foot rack, Carom spots).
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

    // Subtle directional wool baize weave & center sheen
    const grad = ctx.createRadialGradient(W * 0.5, H * 0.5, W * 0.05, W * 0.5, H * 0.5, W * 0.62);
    grad.addColorStop(0, 'rgba(255,255,255,0.045)');
    grad.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Fine horizontal nap fibers
    ctx.strokeStyle = 'rgba(255,255,255,0.018)';
    ctx.lineWidth = 1;
    for (let y = 0; y < H; y += 3) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Coordinate mapping from table meters ([-L/2..+L/2], [-W/2..+W/2]) -> Canvas pixels
    // Note: PlaneGeometry rotated -PI/2 around X maps UV (u: 0->1 along +X, v: 1->0 along +Z -> canvas Y 0->H along +Z!)
    const toPxX = (x: number) => ((x + table.playLength * 0.5) / table.playLength) * W;
    const toPxY = (z: number) => ((z + table.playWidth * 0.5) / table.playWidth) * H;
    const scalePxPerMX = W / table.playLength;
    const scalePxPerMZ = H / table.playWidth;

    ctx.strokeStyle = 'rgba(244, 246, 240, 0.52)';
    ctx.fillStyle = 'rgba(244, 246, 240, 0.65)';
    ctx.lineWidth = 2.4;

    if (discipline === 'snooker15' || discipline === 'snooker6') {
      // Official Baulk line
      const bx = toPxX(table.headStringX);
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx, H);
      ctx.stroke();

      // Official D-zone semicircle extending toward Baulk cushion (-X)
      const rx = table.dZoneRadius * scalePxPerMX;
      const rz = table.dZoneRadius * scalePxPerMZ;
      ctx.beginPath();
      ctx.ellipse(bx, toPxY(0), rx, rz, 0, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();

      // Color spot crosses (Blue, Pink, Black, Brown, Green, Yellow)
      const spotCoords = [
        { x: table.headStringX, z: 0 },
        { x: table.headStringX, z: -table.dZoneRadius },
        { x: table.headStringX, z: table.dZoneRadius },
        { x: 0, z: 0 },
        { x: table.playLength * 0.25, z: 0 },
        { x: table.playLength * 0.5 - 0.324, z: 0 },
      ];
      for (const sp of spotCoords) {
        this.drawSpotCross(ctx, toPxX(sp.x), toPxY(sp.z), 7);
      }
    } else if (discipline === 'carom3' || discipline === 'carom1') {
      // UMB Carom Head & Foot & Break spots
      const spots = [
        { x: table.headStringX, z: 0 },
        { x: table.headStringX, z: 0.1825 },
        { x: table.headStringX, z: -0.1825 },
        { x: 0, z: 0 },
        { x: table.footSpotX, z: 0 },
      ];
      for (const sp of spots) {
        this.drawSpotCross(ctx, toPxX(sp.x), toPxY(sp.z), 6);
      }
    } else {
      // Heyball / American 8-Ball / 9-Ball / Russian Pyramid: Head String + Foot Spot + Subtle Rack Guide
      const hx = toPxX(table.headStringX);
      ctx.strokeStyle = 'rgba(244, 246, 240, 0.32)';
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, H);
      ctx.stroke();

      // Head spot & Foot spot dots
      for (const sx of [table.headStringX, table.footSpotX]) {
        ctx.beginPath();
        ctx.arc(toPxX(sx), toPxY(0), 5.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    return tex;
  }

  public static getClothMicroBumpTexture(): THREE.DataTexture {
    if (this.clothBumpTex) return this.clothBumpTex;
    const size = 256;
    const data = new Uint8Array(size * size * 4);
    let seed = 1337;
    for (let i = 0; i < size * size; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const v = 115 + ((seed >> 16) % 36);
      data[i * 4] = v;
      data[i * 4 + 1] = v;
      data[i * 4 + 2] = v;
      data[i * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(28, 14);
    tex.needsUpdate = true;
    this.clothBumpTex = tex;
    return tex;
  }

  public static getWoodOrCarbonTexture(style: ButtWood | ShaftMaterial): THREE.CanvasTexture {
    const cached = this.woodCache.get(style);
    if (cached) return cached;

    const W = 512;
    const H = 512;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d')!;

    if (style === 'carbon' || style === 'carbon_matte') {
      // Crisp 3K twill carbon fiber weave
      ctx.fillStyle = '#181a1e';
      ctx.fillRect(0, 0, W, H);
      const cell = 16;
      for (let y = 0; y < H; y += cell) {
        for (let x = 0; x < W; x += cell) {
          const diag = ((x + y) / cell) % 2 === 0;
          ctx.fillStyle = diag ? '#262930' : '#131519';
          ctx.fillRect(x, y, cell - 1, cell - 1);
        }
      }
    } else if (style === 'ash') {
      // Authentic English Ash Cue Shaft with dark Chevron forward arrows!
      ctx.fillStyle = '#dfc391';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(115, 78, 36, 0.42)';
      ctx.lineWidth = 2.4;
      for (let i = -4; i < 16; i++) {
        const apexY = i * 44;
        ctx.beginPath();
        ctx.moveTo(W * 0.12, apexY + 95);
        ctx.quadraticCurveTo(W * 0.5, apexY - 20, W * 0.88, apexY + 95);
        ctx.stroke();
      }
    } else if (style === 'maple') {
      ctx.fillStyle = '#ebd4a7';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(176, 134, 78, 0.22)';
      ctx.lineWidth = 1.5;
      for (let x = 0; x < W; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + Math.sin(x * 0.05) * 4, H);
        ctx.stroke();
      }
    } else {
      const palette: Record<string, [string, string]> = {
        ebony: ['#191616', '#2c2422'],
        rosewood: ['#4d1e18', '#2a0e0b'],
        walnut: ['#4b3120', '#2d1c11'],
        birdseye: ['#d6b074', '#a87d43'],
      };
      const [c1, c2] = palette[style] ?? palette.walnut;
      ctx.fillStyle = c1;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = c2;
      ctx.lineWidth = 3;
      for (let i = 0; i < 90; i++) {
        const y = (i / 90) * H;
        ctx.globalAlpha = 0.35 + (i % 3) * 0.12;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(W * 0.33, y + Math.sin(i) * 14, W * 0.66, y - Math.cos(i) * 14, W, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1.0;
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    this.woodCache.set(style, tex);
    return tex;
  }

  public static getBallContactShadowTexture(): THREE.CanvasTexture {
    if (this.contactShadowTex) return this.contactShadowTex;
    const S = 128;
    const canvas = document.createElement('canvas');
    canvas.width = S;
    canvas.height = S;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.04, S * 0.5, S * 0.5, S * 0.48);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
    grad.addColorStop(0.42, 'rgba(0, 0, 0, 0.42)');
    grad.addColorStop(0.78, 'rgba(0, 0, 0, 0.09)');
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
