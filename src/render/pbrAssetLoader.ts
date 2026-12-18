import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { HallThemeId } from '../core/types';

export type PbrMaterialSlot =
  | 'rail_rosewood'
  | 'rail_walnut'
  | 'floor_parquet'
  | 'pocket_leather'
  | 'baize_fabric'
  | 'wall_plaster'
  | 'wall_brick';

export interface PbrTextureSet {
  diff: THREE.Texture;
  normal: THREE.Texture;
  arm: THREE.Texture | null;
}

/**
 * Loads and caches real photographic 2K/4K CC0 PBR Material Maps (Albedo, OpenGL Normal,
 * glTF ARM [AO/Roughness/Metalness]) and 32-bit Radiance `.hdr` studio environments.
 */
export class PbrAssetLoader {
  public static pendingCount = 0;
  private static idleListeners: Array<() => void> = [];

  private static manager: THREE.LoadingManager = (() => {
    const m = new THREE.LoadingManager();
    const checkIdle = () => {
      if (PbrAssetLoader.pendingCount <= 0) {
        PbrAssetLoader.pendingCount = 0;
        const listeners = PbrAssetLoader.idleListeners.splice(0);
        for (const fn of listeners) fn();
      }
    };
    m.itemStart = () => {
      PbrAssetLoader.pendingCount++;
    };
    m.itemEnd = () => {
      PbrAssetLoader.pendingCount = Math.max(0, PbrAssetLoader.pendingCount - 1);
      checkIdle();
    };
    m.itemError = () => {
      PbrAssetLoader.pendingCount = Math.max(0, PbrAssetLoader.pendingCount - 1);
      checkIdle();
    };
    return m;
  })();

  private static texLoader = new THREE.TextureLoader(PbrAssetLoader.manager);
  private static rgbeLoader = new RGBELoader(PbrAssetLoader.manager);
  private static gltfLoader = new GLTFLoader(PbrAssetLoader.manager);

  private static pbrCache = new Map<string, PbrTextureSet>();
  private static hdriCache = new Map<HallThemeId, THREE.DataTexture>();
  private static glbCache = new Map<string, THREE.Group>();
  private static glbInflight = new Map<string, Array<(sceneClone: THREE.Group) => void>>();

  public static whenIdle(): Promise<void> {
    if (this.pendingCount <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.idleListeners.push(resolve);
    });
  }

  public static getPbrSet(
    slot: PbrMaterialSlot,
    repeatX = 1,
    repeatY = 1
  ): PbrTextureSet {
    const cacheKey = `${slot}_${repeatX}_${repeatY}`;
    const existing = this.pbrCache.get(cacheKey);
    if (existing) return existing;

    const configure = (tex: THREE.Texture, isSrgb: boolean) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
      tex.anisotropy = 16;
      tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return tex;
    };

    const diff = configure(
      this.texLoader.load(`./assets/pbr/${slot}/diff.jpg`),
      true
    );
    const normal = configure(
      this.texLoader.load(`./assets/pbr/${slot}/nor_gl.jpg`),
      false
    );
    const arm = configure(
      this.texLoader.load(`./assets/pbr/${slot}/arm.jpg`),
      false
    );

    const set: PbrTextureSet = { diff, normal, arm };
    this.pbrCache.set(cacheKey, set);
    return set;
  }

  public static loadHallHdri(
    theme: HallThemeId,
    pmrem: THREE.PMREMGenerator,
    onLoaded: (envMap: THREE.Texture) => void
  ): void {
    const cached = this.hdriCache.get(theme);
    if (cached) {
      const rt = pmrem.fromEquirectangular(cached);
      onLoaded(rt.texture);
      return;
    }

    const fileMap: Record<HallThemeId, string> = {
      crucible_arena: './assets/hdri/arena_2k.hdr',
      classic_club: './assets/hdri/club_2k.hdr',
      modern_studio: './assets/hdri/studio_2k.hdr',
    };

    this.rgbeLoader.load(
      fileMap[theme],
      (hdrTex) => {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        this.hdriCache.set(theme, hdrTex);
        const rt = pmrem.fromEquirectangular(hdrTex);
        onLoaded(rt.texture);
      },
      undefined,
      () => {
        // Fallback already active from procedural studio canopy probe
      }
    );
  }

  /**
   * Loads and caches a binary `.glb` 3D CAD/artist model (tracked by `whenIdle()`),
   * returning an independent `THREE.Group` clone ready for material binding or placement.
   */
  public static loadGlbClone(
    url: string,
    onLoaded: (root: THREE.Group) => void,
    onError?: () => void
  ): void {
    const cached = this.glbCache.get(url);
    if (cached) {
      onLoaded(cached.clone(true));
      return;
    }

    const waiting = this.glbInflight.get(url);
    if (waiting) {
      waiting.push(onLoaded);
      return;
    }

    this.glbInflight.set(url, [onLoaded]);
    this.gltfLoader.load(
      url,
      (gltf) => {
        gltf.scene.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          if (mesh.geometry) {
            mesh.geometry.userData = {
              ...mesh.geometry.userData,
              keepInGlbCache: true,
            };
          }
          if (mesh.material) {
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of mats) {
              mat.userData = {
                ...mat.userData,
                keepInGlbCache: true,
              };
            }
          }
        });
        this.glbCache.set(url, gltf.scene);
        const cbs = this.glbInflight.get(url) ?? [];
        this.glbInflight.delete(url);
        for (const cb of cbs) {
          cb(gltf.scene.clone(true));
        }
      },
      undefined,
      () => {
        this.glbInflight.delete(url);
        if (onError) onError();
      }
    );
  }
}
