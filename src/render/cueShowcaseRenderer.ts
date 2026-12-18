import * as THREE from 'three';
import { CueSpec } from '../core/types';
import { buildDetailedCueStickMesh } from './cueRenderer';

export type ShowcaseFocusZone = 'full' | 'tip_ferrule' | 'forearm_inlay' | 'butt_wrap';

/**
 * Interactive 3D Studio Cue Armory Showcase Renderer (Zero-Context-Leak Pooled Architecture):
 * Owns ONE persistent `<canvas>`, ONE persistent `THREE.WebGLRenderer`, and ONE baked PMREM
 * studio reflection target across the entire application lifetime. Opening/closing the Armory
 * or switching cue slots/presets re-parents the persistent canvas without ever allocating a
 * second WebGL2 context or leaking PMREM `WebGLRenderTarget` / `window` event listeners.
 */
export class CueShowcaseRenderer {
  private persistentCanvas: HTMLCanvasElement | null = null;
  private renderer: THREE.WebGLRenderer | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private cueHolder = new THREE.Group();
  private standGroup = new THREE.Group();

  private active = false;
  private dragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private rafId: number | null = null;

  private orbitYaw = 0.22;
  private orbitPitch = 0.18;
  private cueSpinRoll = 0;
  private autoSpin = true;

  private camTargetPos = new THREE.Vector3(-0.72, 0.0, 0);
  private camCurrentTarget = new THREE.Vector3(-0.72, 0.0, 0);
  private camRadius = 0.96;
  private camTargetRadius = 0.96;
  private currentCueLen = 1.47;

  private readonly onWindowMouseUp = (): void => {
    this.dragging = false;
  };

  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1018);

    this.camera = new THREE.PerspectiveCamera(34, 3.2, 0.02, 10);

    // Dramatic 3-point museum studio lighting for clearcoat wood grain, abalone inlays & metallic rings
    const keyLight = new THREE.DirectionalLight(0xfff6e5, 3.2);
    keyLight.position.set(-0.4, 1.8, 1.4);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 2.4);
    rimLight.position.set(0.5, 0.9, -1.6);
    this.scene.add(rimLight);

    const warmFill = new THREE.PointLight(0xfde68a, 2.2, 5.0, 1.2);
    warmFill.position.set(-1.1, -0.5, 0.9);
    this.scene.add(warmFill);

    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 1.15);
    this.scene.add(hemi);

    this.buildVelvetDisplayStand();
    this.scene.add(this.standGroup);
    this.scene.add(this.cueHolder);
  }

  private buildVelvetDisplayStand(): void {
    const velvetMat = new THREE.MeshPhysicalMaterial({
      color: 0x131924,
      roughness: 0.9,
      sheen: 0.45,
      sheenColor: new THREE.Color(0x334155),
    });
    const brassMat = new THREE.MeshPhysicalMaterial({
      color: 0xdcb354,
      metalness: 0.92,
      roughness: 0.18,
      clearcoat: 0.4,
    });

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.028, 0.24), velvetMat);
    plinth.position.set(-0.74, -0.078, 0);
    this.standGroup.add(plinth);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.008, 0.25), brassMat);
    trim.position.set(-0.74, -0.092, 0);
    this.standGroup.add(trim);

    for (const sx of [-0.28, -1.18]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.012, 20), brassMat);
      base.position.set(sx, -0.058, 0);
      this.standGroup.add(base);

      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.007, 0.036, 14), brassMat);
      stem.position.set(sx, -0.036, 0);
      this.standGroup.add(stem);

      const yoke = new THREE.Mesh(
        new THREE.TorusGeometry(0.02, 0.0038, 10, 20, Math.PI),
        brassMat
      );
      yoke.rotation.y = Math.PI / 2;
      yoke.rotation.x = Math.PI;
      yoke.position.set(sx, -0.002, 0);
      this.standGroup.add(yoke);
    }
  }

  private ensurePersistentRenderer(): HTMLCanvasElement {
    if (this.persistentCanvas && this.renderer) {
      return this.persistentCanvas;
    }

    const canvas = document.createElement('canvas');
    this.persistentCanvas = canvas;

    const isQa =
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('qa');
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: isQa,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    // Bake studio reflection probe ONCE and dispose temporary strip geometries/materials immediately!
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x162032);
    const g1 = new THREE.PlaneGeometry(3.2, 0.45);
    const m1 = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const strip1 = new THREE.Mesh(g1, m1);
    strip1.position.set(0, 1.4, 0.8);
    strip1.lookAt(0, 0, 0);
    envScene.add(strip1);
    const g2 = new THREE.PlaneGeometry(3.2, 0.35);
    const m2 = new THREE.MeshBasicMaterial({ color: 0xfde68a });
    const strip2 = new THREE.Mesh(g2, m2);
    strip2.position.set(0, 0.9, -1.2);
    strip2.lookAt(0, 0, 0);
    envScene.add(strip2);

    this.envRT = pmrem.fromScene(envScene, 0.03);
    this.scene.environment = this.envRT.texture;
    g1.dispose();
    m1.dispose();
    g2.dispose();
    m2.dispose();
    pmrem.dispose();

    // Bind canvas pointer handlers ONCE on the persistent canvas
    canvas.addEventListener('mousedown', (e) => {
      this.dragging = true;
      this.autoSpin = false;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    });
    canvas.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.orbitYaw = Math.max(-1.35, Math.min(1.35, this.orbitYaw - dx * 0.0075));
      this.orbitPitch = Math.max(-0.25, Math.min(0.85, this.orbitPitch + dy * 0.006));
      this.cueSpinRoll += dy * 0.012;
      this.renderSingleFrame();
    });
    canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camTargetRadius = Math.max(
          0.13,
          Math.min(1.45, this.camTargetRadius + e.deltaY * 0.0009)
        );
        this.renderSingleFrame();
      },
      { passive: false }
    );

    return canvas;
  }

  public mountToCanvas(placeholderCanvas: HTMLCanvasElement, spec: CueSpec): void {
    this.pauseLoop();

    const liveCanvas = this.ensurePersistentRenderer();
    if (placeholderCanvas !== liveCanvas) {
      liveCanvas.id = placeholderCanvas.id;
      liveCanvas.className = placeholderCanvas.className;
      placeholderCanvas.replaceWith(liveCanvas);
    }

    window.removeEventListener('mouseup', this.onWindowMouseUp);
    window.addEventListener('mouseup', this.onWindowMouseUp);

    this.setCueSpec(spec);
    this.setFocusZone('full', true);

    this.active = true;
    this.resizeToCanvas(liveCanvas);
    this.tick();
  }

  public setCueSpec(spec: CueSpec): void {
    while (this.cueHolder.children.length > 0) {
      const ch = this.cueHolder.children[0];
      this.cueHolder.remove(ch);
      ch.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (Array.isArray(m.material)) m.material.forEach((x) => x.dispose());
          else m.material.dispose();
        }
      });
    }

    this.currentCueLen = spec.lengthM + (spec.hasExtension ? 0.24 : 0);
    const cueMesh = buildDetailedCueStickMesh(spec);
    this.cueHolder.add(cueMesh);
    this.renderSingleFrame();
  }

  public setFocusZone(zone: ShowcaseFocusZone, instant = false): void {
    const L = this.currentCueLen;
    if (zone === 'full') {
      this.camTargetPos.set(-L * 0.48, -0.008, 0);
      this.camTargetRadius = Math.max(0.76, L * 0.64);
      this.orbitYaw = 0.16;
      this.orbitPitch = 0.17;
    } else if (zone === 'tip_ferrule') {
      this.camTargetPos.set(-0.045, 0.0, 0);
      this.camTargetRadius = 0.16;
      this.orbitYaw = 0.42;
      this.orbitPitch = 0.14;
    } else if (zone === 'forearm_inlay') {
      this.camTargetPos.set(-L * 0.56, 0.0, 0);
      this.camTargetRadius = 0.34;
      this.orbitYaw = 0.24;
      this.orbitPitch = 0.16;
    } else if (zone === 'butt_wrap') {
      this.camTargetPos.set(-L * 0.84, 0.0, 0);
      this.camTargetRadius = 0.36;
      this.orbitYaw = -0.22;
      this.orbitPitch = 0.16;
    }

    if (instant) {
      this.camCurrentTarget.copy(this.camTargetPos);
      this.camRadius = this.camTargetRadius;
    }
    this.renderSingleFrame();
  }

  private resizeToCanvas(canvas: HTMLCanvasElement): void {
    if (!this.renderer) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width || 820));
    const h = Math.max(180, Math.round(rect.height || 220));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  public renderSingleFrame(): void {
    if (!this.renderer) return;
    this.camCurrentTarget.lerp(this.camTargetPos, 0.18);
    this.camRadius += (this.camTargetRadius - this.camRadius) * 0.18;

    this.cueHolder.rotation.x = this.cueSpinRoll;

    const cx =
      this.camCurrentTarget.x +
      Math.sin(this.orbitYaw) * Math.cos(this.orbitPitch) * this.camRadius;
    const cy = this.camCurrentTarget.y + Math.sin(this.orbitPitch) * this.camRadius;
    const cz =
      this.camCurrentTarget.z +
      Math.cos(this.orbitYaw) * Math.cos(this.orbitPitch) * this.camRadius;

    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(this.camCurrentTarget);
    this.renderer.render(this.scene, this.camera);
  }

  private tick = (): void => {
    if (!this.active || !this.renderer) return;
    const isQa =
      typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('qa');
    if (this.autoSpin && !isQa) {
      this.cueSpinRoll += 0.008;
    }
    this.renderSingleFrame();
    if (!isQa) {
      this.rafId = requestAnimationFrame(this.tick);
    }
  };

  private pauseLoop(): void {
    this.active = false;
    this.dragging = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  public unmount(): void {
    this.pauseLoop();
    window.removeEventListener('mouseup', this.onWindowMouseUp);
    if (this.persistentCanvas && this.persistentCanvas.parentNode) {
      this.persistentCanvas.parentNode.removeChild(this.persistentCanvas);
    }
  }
}

/**
 * Renders a crisp high-DPI horizontal 2D visual thumbnail of a CueSpec onto an inline SVG data URL
 * so every Cue Card in the Armory visually displays the cue's real wood/carbon colors, inlays, wrap,
 * ferrule, tip, and proportional length!
 */
export function renderCueCardIllustrationSVG(spec: CueSpec): string {
  const shaftCol =
    spec.shaftMaterial === 'carbon'
      ? '#232730'
      : spec.shaftMaterial === 'ash'
        ? '#e5cb96'
        : '#f2dec0';
  const buttMap: Record<string, string> = {
    ebony: '#151318',
    rosewood: '#542118',
    walnut: '#4d3321',
    birdseye: '#d9ad6e',
    carbon_matte: '#171b22',
    purpleheart: '#581c47',
    tulipwood: '#96352c',
  };
  const buttCol = buttMap[spec.buttWood] ?? '#181518';
  const ferruleCol =
    spec.ferruleMaterial === 'brass'
      ? '#e2b653'
      : spec.ferruleMaterial === 'titanium'
        ? '#cbd5e1'
        : spec.ferruleMaterial === 'carbon'
          ? '#1e293b'
          : '#f8f4e6';
  const accent = spec.accentHex ?? '#eab308';
  const lenRatio = Math.min(1.0, Math.max(0.66, spec.lengthM / 1.56));
  const totalPx = Math.round(250 * lenRatio);
  const startX = 270 - totalPx;
  const midX = startX + Math.round(totalPx * 0.48);

  const wrapRect =
    spec.wrapStyle !== 'wrapless'
      ? `<rect x="${startX + Math.round(totalPx * 0.1)}" y="11.3" width="${Math.round(totalPx * 0.24)}" height="7.4" rx="1" fill="${spec.wrapStyle === 'linen' ? '#272c35' : '#141316'}" opacity="0.92"/>`
      : '';

  const pointsMarkup =
    spec.inlayStyle === 'dragon_gold_abalone'
      ? `<polygon points="${startX + Math.round(totalPx * 0.34)},12 ${midX - 4},15 ${startX + Math.round(totalPx * 0.34)},18" fill="${accent}"/>
         <polygon points="${startX + Math.round(totalPx * 0.38)},13.2 ${startX + Math.round(totalPx * 0.43)},15 ${startX + Math.round(totalPx * 0.38)},16.8 ${startX + Math.round(totalPx * 0.35)},15" fill="#38bdf8"/>`
      : spec.inlayStyle === 'classic_4pt_flame' ||
          spec.inlayStyle === 'french_butterfly' ||
          spec.inlayStyle === 'royal_crown_8pt'
        ? `<polygon points="${startX},11 ${midX + 14},15 ${startX},19" fill="${buttCol}"/>
           <polygon points="${startX + 12},12.2 ${midX + 8},15 ${startX + 12},17.8" fill="${accent}" opacity="0.85"/>`
        : `<circle cx="${startX + Math.round(totalPx * 0.4)}" cy="15" r="2.1" fill="${accent}"/>`;

  return `
    <svg viewBox="0 0 284 30" width="100%" height="30" xmlns="http://www.w3.org/2000/svg" style="display:block;">
      <defs>
        <linearGradient id="cyl_${spec.id}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="0.32"/>
          <stop offset="45%" stop-color="#ffffff" stop-opacity="0.0"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.48"/>
        </linearGradient>
      </defs>
      <!-- Butt Bumper -->
      <rect x="${startX - 5}" y="11.2" width="5" height="7.6" rx="2.5" fill="#0f1115"/>
      <!-- Butt & Forearm -->
      <polygon points="${startX},11 ${midX},12.3 ${midX},17.7 ${startX},19" fill="${buttCol}"/>
      <!-- Tapered Shaft -->
      <polygon points="${midX},12.3 268,13.4 268,16.6 ${midX},17.7" fill="${shaftCol}"/>
      ${wrapRect}
      ${pointsMarkup}
      <!-- Metallic Joint & Trim Rings -->
      <rect x="${midX - 2}" y="12.2" width="3.5" height="5.6" fill="${accent}"/>
      <rect x="${startX + 2}" y="11" width="2.5" height="8" fill="#d4af37"/>
      <!-- Ferrule & Chalked Tip -->
      <rect x="268" y="13.4" width="5.5" height="3.2" fill="${ferruleCol}"/>
      <rect x="273.5" y="13.5" width="3.6" height="3.0" rx="1.3" fill="${spec.chalkColor}"/>
      <!-- 3D Cylindrical Gloss Highlight Overlay -->
      <polygon points="${startX},11 274,13.4 274,16.6 ${startX},19" fill="url(#cyl_${spec.id})"/>
    </svg>
  `;
}
