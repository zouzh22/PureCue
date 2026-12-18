import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
// @ts-expect-error n8ao untyped ESM module
import { N8AOPostPass } from 'n8ao';
import {
  ClothColorPreset,
  DisciplineId,
  HallThemeId,
  QualityPresetId,
  TableBlueprint,
} from '../core/types';
import { BallRenderer } from './ballRenderer';
import { CueRenderer } from './cueRenderer';
import { PbrAssetLoader } from './pbrAssetLoader';
import { buildBilliardHallGroup, buildEnvironmentProbeScene } from './roomBuilder';
import { buildTableMeshGroup } from './tableBuilder';

/**
 * Cinema-Grade WebGL2 Post-Processing & HDRI PBR Scene Manager (V2):
 * - Real 32-bit `.hdr` Equirectangular Image-Based Lighting (PolyHaven CC0 studios & halls)
 * - N8AO Horizon-Based Screen-Space Ambient Occlusion (grounds balls, pockets, cushion undercuts)
 * - Physical HDR Mipmap Bloom + SMAA Subpixel Anti-Aliasing + ACES Filmic Tone Mapping
 * - Tight table-fitted 2048/4096 PCFSoftShadowMap.
 */
export class SceneManager {
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;
  public composer: EffectComposer;

  public ballRenderer: BallRenderer;
  public cueRenderer: CueRenderer;

  private tableGroup: THREE.Group | null = null;
  private hallGroup: THREE.Group | null = null;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private canopyKeyLight: THREE.DirectionalLight;
  private canopyFillLight1: THREE.PointLight;
  private canopyCenterLight: THREE.PointLight;
  private canopyFillLight2: THREE.PointLight;
  private ambientHemi: THREE.HemisphereLight;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private n8aoPass: any = null;
  private usePostProcessing = true;
  public currentQuality: QualityPresetId = 'balanced_high';

  constructor(container: HTMLElement) {
    const isQaCapture =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('qa');
    this.renderer = new THREE.WebGLRenderer({
      powerPreference: 'high-performance',
      antialias: false, // Handled cleanly by HalfFloat EffectComposer + SMAA!
      stencil: false,
      depth: true,
      preserveDrawingBuffer: isQaCapture,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping; // Handled by ACES_FILMIC ToneMappingEffect!
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0f17);

    this.camera = new THREE.PerspectiveCamera(
      42,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.015,
      38.0
    );

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();

    // Focused Overhead Billiard Canopy Lighting (High-Contrast ShootersPool Mood, Zero Milky Wash!)
    this.canopyKeyLight = new THREE.DirectionalLight(0xfff6e5, 1.52);
    this.canopyKeyLight.position.set(0.06, 2.38, 0.05);
    this.canopyKeyLight.castShadow = true;
    this.canopyKeyLight.shadow.bias = -0.00025;
    this.canopyKeyLight.shadow.normalBias = 0.0035;
    this.scene.add(this.canopyKeyLight);
    this.scene.add(this.canopyKeyLight.target);

    this.canopyFillLight1 = new THREE.PointLight(0xffecd0, 0.92, 4.6, 1.75);
    this.canopyFillLight1.position.set(-0.95, 1.42, 0);
    this.scene.add(this.canopyFillLight1);

    this.canopyCenterLight = new THREE.PointLight(0xfff0d8, 0.96, 4.8, 1.75);
    this.canopyCenterLight.position.set(0, 1.42, 0);
    this.scene.add(this.canopyCenterLight);

    this.canopyFillLight2 = new THREE.PointLight(0xffecd0, 0.92, 4.6, 1.75);
    this.canopyFillLight2.position.set(0.95, 1.42, 0);
    this.scene.add(this.canopyFillLight2);

    this.ambientHemi = new THREE.HemisphereLight(0xd4e0f0, 0x121814, 0.15);
    this.scene.add(this.ambientHemi);

    this.ballRenderer = new BallRenderer();
    this.cueRenderer = new CueRenderer();
    this.scene.add(this.ballRenderer.group);
    this.scene.add(this.cueRenderer.root);

    // Build HalfFloat HDR Post-Processing Pipeline
    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
    });
    this.setupPostProcessingPasses();

    this.applyQualityPreset('balanced_high');
    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());
  }

  private setupPostProcessingPasses(): void {
    this.composer.removeAllPasses();

    const renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(renderPass);

    try {
      this.n8aoPass = new N8AOPostPass(
        this.scene,
        this.camera,
        window.innerWidth,
        window.innerHeight
      );
      this.n8aoPass.configuration.aoRadius = 0.22;
      this.n8aoPass.configuration.distanceFalloff = 1.0;
      this.n8aoPass.configuration.intensity = 2.15;
      this.n8aoPass.setQualityMode('Medium');
      this.composer.addPass(this.n8aoPass);
    } catch {
      this.n8aoPass = null;
    }

    const bloom = new BloomEffect({
      intensity: 0.2,
      luminanceThreshold: 1.32,
      luminanceSmoothing: 0.16,
      mipmapBlur: true,
    });

    const toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    const vignette = new VignetteEffect({
      offset: 0.34,
      darkness: 0.42,
    });

    const smaa = new SMAAEffect();

    const effectPass = new EffectPass(this.camera, smaa, bloom, vignette, toneMapping);
    this.composer.addPass(effectPass);
  }

  public rebuildTableAndHall(
    table: TableBlueprint,
    clothColor: ClothColorPreset,
    discipline: DisciplineId,
    hallTheme: HallThemeId
  ): void {
    if (this.tableGroup) {
      this.tableGroup.userData.disposed = true;
      this.scene.remove(this.tableGroup);
      this.disposeObject3D(this.tableGroup);
    }
    if (this.hallGroup) {
      this.hallGroup.userData.disposed = true;
      this.scene.remove(this.hallGroup);
      this.disposeObject3D(this.hallGroup);
    }

    this.tableGroup = buildTableMeshGroup(table, clothColor, discipline);
    this.hallGroup = buildBilliardHallGroup(hallTheme, table);
    this.scene.add(this.tableGroup);
    this.scene.add(this.hallGroup);

    const padX = table.playLength * 0.5 + 0.35;
    const padZ = table.playWidth * 0.5 + 0.35;
    const sc = this.canopyKeyLight.shadow.camera;
    sc.left = -padX;
    sc.right = padX;
    sc.top = padZ;
    sc.bottom = -padZ;
    sc.near = 0.4;
    sc.far = 4.2;
    sc.updateProjectionMatrix();

    const span = table.playLength * 0.28;
    this.canopyFillLight1.position.set(-span, 1.42, 0);
    this.canopyCenterLight.position.set(0, 1.42, 0);
    this.canopyFillLight2.position.set(span, 1.42, 0);

    // Immediate procedural canopy fallback envmap -> seamlessly upgraded once 32-bit .hdr finishes loading!
    const probeScene = buildEnvironmentProbeScene(hallTheme);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmremGenerator.fromScene(probeScene, 0.02);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.28;
    this.disposeObject3D(probeScene);

    PbrAssetLoader.loadHallHdri(hallTheme, this.pmremGenerator, (hdrEnvTex) => {
      this.scene.environment = hdrEnvTex;
      this.scene.environmentIntensity = hallTheme === 'classic_club' ? 0.26 : 0.24;
    });
  }

  public applyQualityPreset(preset: QualityPresetId): void {
    this.currentQuality = preset;
    const dpr = window.devicePixelRatio || 1;

    if (preset === 'competitive_160') {
      this.usePostProcessing = false;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 0.98;
      this.renderer.setPixelRatio(Math.min(dpr, 1.35));
      this.canopyKeyLight.shadow.mapSize.set(1024, 1024);
    } else if (preset === 'balanced_high') {
      this.usePostProcessing = true;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.setPixelRatio(Math.min(dpr, 1.65));
      this.canopyKeyLight.shadow.mapSize.set(2048, 2048);
      if (this.n8aoPass) this.n8aoPass.setQualityMode('Medium');
    } else {
      this.usePostProcessing = true;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.setPixelRatio(Math.min(dpr, 2.0));
      this.canopyKeyLight.shadow.mapSize.set(4096, 4096);
      if (this.n8aoPass) this.n8aoPass.setQualityMode('High');
    }

    if (this.canopyKeyLight.shadow.map) {
      this.canopyKeyLight.shadow.map.dispose();
      this.canopyKeyLight.shadow.map = null;
    }
    this.handleResize();
  }

  public setOverheadLampVisible(visible: boolean): void {
    if (!this.hallGroup) return;
    const lamp = this.hallGroup.getObjectByName('OverheadLuminaireGroup');
    if (lamp) lamp.visible = visible;
  }

  public handleResize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    if (this.n8aoPass && typeof this.n8aoPass.setSize === 'function') {
      this.n8aoPass.setSize(w, h);
    }
  }

  public render(): void {
    if (this.usePostProcessing) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private disposeObject3D(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry && !mesh.geometry.userData?.keepInGlbCache) {
        mesh.geometry.dispose();
      }
      if (mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) {
          if (m && !m.userData?.keepInGlbCache) {
            m.dispose();
          }
        }
      }
    });
  }
}
