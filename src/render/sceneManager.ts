import * as THREE from 'three';
import {
  ClothColorPreset,
  DisciplineId,
  HallThemeId,
  QualityPresetId,
  TableBlueprint,
} from '../core/types';
import { BallRenderer } from './ballRenderer';
import { CueRenderer } from './cueRenderer';
import { buildBilliardHallGroup, buildEnvironmentProbeScene } from './roomBuilder';
import { buildTableMeshGroup } from './tableBuilder';

/**
 * Manages the Three.js WebGL2 Renderer, ACES Filmic studio tone mapping,
 * baked PMREM overhead light-canopy reflections, tight table-fitted PCFSoftShadowMap,
 * and quality/resolution presets optimized for Apple M5 120Hz/160Hz displays.
 */
export class SceneManager {
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;

  public ballRenderer: BallRenderer;
  public cueRenderer: CueRenderer;

  private tableGroup: THREE.Group | null = null;
  private hallGroup: THREE.Group | null = null;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;

  private canopyKeyLight: THREE.DirectionalLight;
  private canopyFillLight1: THREE.PointLight;
  private canopyFillLight2: THREE.PointLight;
  private ambientHemi: THREE.HemisphereLight;

  public currentQuality: QualityPresetId = 'balanced_high';

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b0e14);

    this.camera = new THREE.PerspectiveCamera(
      43,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.015, // Tight 1.5 cm near plane so Snooker chin-on-cue (3.5 cm) renders razor-sharp!
      38.0
    );

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();

    // Studio Lighting Rig:
    // 1. Overhead canopy directional shadow-caster tightly fitted to table bounds
    this.canopyKeyLight = new THREE.DirectionalLight(0xfffaf2, 2.35);
    this.canopyKeyLight.position.set(0.08, 2.35, 0.06);
    this.canopyKeyLight.castShadow = true;
    this.canopyKeyLight.shadow.bias = -0.00035;
    this.canopyKeyLight.shadow.normalBias = 0.004;
    this.scene.add(this.canopyKeyLight);
    this.scene.add(this.canopyKeyLight.target);

    // 2. Twin lateral canopy area-fill lights along table X axis (creates authentic multi-lamp baize luminance)
    this.canopyFillLight1 = new THREE.PointLight(0xfff5e6, 2.1, 6.8, 1.4);
    this.canopyFillLight1.position.set(-0.95, 1.42, 0);
    this.scene.add(this.canopyFillLight1);

    this.canopyFillLight2 = new THREE.PointLight(0xfff5e6, 2.1, 6.8, 1.4);
    this.canopyFillLight2.position.set(0.95, 1.42, 0);
    this.scene.add(this.canopyFillLight2);

    // 3. Soft hall hemisphere bounce
    this.ambientHemi = new THREE.HemisphereLight(0xe2edff, 0x2c3b30, 0.92);
    this.scene.add(this.ambientHemi);

    this.ballRenderer = new BallRenderer();
    this.cueRenderer = new CueRenderer();
    this.scene.add(this.ballRenderer.group);
    this.scene.add(this.cueRenderer.root);

    this.applyQualityPreset('balanced_high');
    this.handleResize();
    window.addEventListener('resize', () => this.handleResize());
  }

  public rebuildTableAndHall(
    table: TableBlueprint,
    clothColor: ClothColorPreset,
    discipline: DisciplineId,
    hallTheme: HallThemeId
  ): void {
    if (this.tableGroup) {
      this.scene.remove(this.tableGroup);
      this.disposeObject3D(this.tableGroup);
    }
    if (this.hallGroup) {
      this.scene.remove(this.hallGroup);
      this.disposeObject3D(this.hallGroup);
    }

    this.tableGroup = buildTableMeshGroup(table, clothColor, discipline);
    this.hallGroup = buildBilliardHallGroup(hallTheme, table);
    this.scene.add(this.tableGroup);
    this.scene.add(this.hallGroup);

    // Fit shadow frustum strictly to active table dimensions for maximum shadow texel density!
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

    // Adjust twin canopy fill spacing to match 9ft vs 12ft table
    const span = table.playLength * 0.28;
    this.canopyFillLight1.position.set(-span, 1.42, 0);
    this.canopyFillLight2.position.set(span, 1.42, 0);

    // Bake crisp PMREM reflection environment for this hall theme
    const probeScene = buildEnvironmentProbeScene(hallTheme);
    if (this.envRT) this.envRT.dispose();
    this.envRT = this.pmremGenerator.fromScene(probeScene, 0.02);
    this.scene.environment = this.envRT.texture;
    this.disposeObject3D(probeScene);
  }

  public applyQualityPreset(preset: QualityPresetId): void {
    this.currentQuality = preset;
    const dpr = window.devicePixelRatio || 1;

    if (preset === 'competitive_160') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.25));
      this.canopyKeyLight.shadow.mapSize.set(1024, 1024);
    } else if (preset === 'balanced_high') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.75));
      this.canopyKeyLight.shadow.mapSize.set(2048, 2048);
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 2.25));
      this.canopyKeyLight.shadow.mapSize.set(2048, 2048);
    }
    if (this.canopyKeyLight.shadow.map) {
      this.canopyKeyLight.shadow.map.dispose();
      this.canopyKeyLight.shadow.map = null;
    }
    this.handleResize();
  }

  public handleResize(): void {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public setOverheadLampVisible(visible: boolean): void {
    if (!this.hallGroup) return;
    const lamp = this.hallGroup.getObjectByName('OverheadLuminaireGroup');
    if (lamp) lamp.visible = visible;
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private disposeObject3D(root: THREE.Object3D): void {
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach((m) => m.dispose());
        } else {
          mesh.material.dispose();
        }
      }
    });
  }
}
