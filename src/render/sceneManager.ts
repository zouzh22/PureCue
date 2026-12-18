import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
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
  private envReqToken = 0;

  private canopyKeyLight: THREE.DirectionalLight;
  private canopyFillLight1: THREE.SpotLight;
  private canopyCenterLight: THREE.PointLight;
  private canopyFillLight2: THREE.SpotLight;
  private ambientHemi: THREE.HemisphereLight;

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
    this.renderer.toneMappingExposure = 1.02;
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

    // Natural Balanced Multi-Lamp Overhead Billiard Canopy Lighting (zero blowout, deep matte wool baize):
    this.canopyKeyLight = new THREE.DirectionalLight(0xfff8ec, 1.92);
    this.canopyKeyLight.position.set(0.22, 2.28, 0.16);
    this.canopyKeyLight.castShadow = true;
    this.canopyKeyLight.shadow.bias = -0.00012;
    this.canopyKeyLight.shadow.normalBias = 0.0009;
    this.scene.add(this.canopyKeyLight);
    this.scene.add(this.canopyKeyLight.target);

    this.canopyFillLight1 = new THREE.SpotLight(0xfff2dc, 2.48, 5.2, Math.PI * 0.43, 0.72, 1.52);
    this.canopyFillLight1.position.set(-0.92, 1.48, 0.05);
    this.canopyFillLight1.target.position.set(-0.42, 0, 0);
    this.canopyFillLight1.castShadow = true;
    this.canopyFillLight1.shadow.mapSize.set(1024, 1024);
    this.canopyFillLight1.shadow.camera.near = 0.35;
    this.canopyFillLight1.shadow.camera.far = 3.4;
    this.canopyFillLight1.shadow.bias = -0.00015;
    this.canopyFillLight1.shadow.normalBias = 0.0009;
    this.scene.add(this.canopyFillLight1);
    this.scene.add(this.canopyFillLight1.target);

    this.canopyCenterLight = new THREE.PointLight(0xfff4e2, 0.38, 4.6, 1.55);
    this.canopyCenterLight.position.set(0, 1.44, 0);
    this.scene.add(this.canopyCenterLight);

    this.canopyFillLight2 = new THREE.SpotLight(0xfff2dc, 2.48, 5.2, Math.PI * 0.43, 0.72, 1.52);
    this.canopyFillLight2.position.set(0.92, 1.48, -0.05);
    this.canopyFillLight2.target.position.set(0.42, 0, 0);
    this.canopyFillLight2.castShadow = true;
    this.canopyFillLight2.shadow.mapSize.set(1024, 1024);
    this.canopyFillLight2.shadow.camera.near = 0.35;
    this.canopyFillLight2.shadow.camera.far = 3.4;
    this.canopyFillLight2.shadow.bias = -0.00015;
    this.canopyFillLight2.shadow.normalBias = 0.0009;
    this.scene.add(this.canopyFillLight2);
    this.scene.add(this.canopyFillLight2.target);

    this.ambientHemi = new THREE.HemisphereLight(0xdce8f8, 0x1c221d, 0.26);
    this.scene.add(this.ambientHemi);

    this.ballRenderer = new BallRenderer();
    this.cueRenderer = new CueRenderer();
    this.scene.add(this.ballRenderer.group);
    this.scene.add(this.cueRenderer.root);

    // Build HalfFloat HDR Post-Processing Pipeline (Zero SSAO / Zero Vignette peripheral fog!)
    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
      multisampling: isQaCapture ? 0 : 4,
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

    // Subtle pinpoint specular bloom ONLY on >1.85 HDR highlights (zero milky/foggy haze!)
    const bloom = new BloomEffect({
      intensity: 0.08,
      luminanceThreshold: 1.85,
      luminanceSmoothing: 0.12,
      mipmapBlur: true,
    });

    const toneMapping = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    const smaa = new SMAAEffect();

    const effectPass = new EffectPass(this.camera, smaa, bloom, toneMapping);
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
    this.canopyFillLight1.position.set(-span, 1.48, 0.05);
    this.canopyFillLight1.target.position.set(-span * 0.45, 0, 0);
    this.canopyCenterLight.position.set(0, 1.44, 0);
    this.canopyFillLight2.position.set(span, 1.48, -0.05);
    this.canopyFillLight2.target.position.set(span * 0.45, 0, 0);

    // Immediate procedural canopy fallback envmap -> seamlessly upgraded once 32-bit .hdr finishes loading!
    const reqToken = ++this.envReqToken;
    const probeScene = buildEnvironmentProbeScene(hallTheme);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmremGenerator.fromScene(probeScene, 0.02);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.28;
    this.disposeObject3D(probeScene);

    PbrAssetLoader.loadHallHdri(hallTheme, this.pmremGenerator, (hdrEnvTex) => {
      if (reqToken !== this.envReqToken) return;
      this.scene.environment = hdrEnvTex;
      this.scene.environmentIntensity = hallTheme === 'classic_club' ? 0.30 : 0.27;
    });
  }

  public applyQualityPreset(preset: QualityPresetId): void {
    this.currentQuality = preset;
    const dpr = window.devicePixelRatio || 1;

    if (preset === 'competitive_160') {
      this.usePostProcessing = false;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.02;
      this.renderer.setPixelRatio(Math.min(dpr, 1.35));
      this.canopyKeyLight.shadow.mapSize.set(1024, 1024);
    } else if (preset === 'balanced_high') {
      this.usePostProcessing = true;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1.02;
      this.renderer.setPixelRatio(Math.min(dpr, 1.65));
      this.canopyKeyLight.shadow.mapSize.set(2048, 2048);
    } else {
      this.usePostProcessing = true;
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.toneMappingExposure = 1.02;
      this.renderer.setPixelRatio(Math.min(dpr, 2.0));
      this.canopyKeyLight.shadow.mapSize.set(4096, 4096);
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

  public setHallEnvironmentVisible(visible: boolean): void {
    if (!this.hallGroup) return;
    this.hallGroup.visible = visible;
  }

  public handleResize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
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
