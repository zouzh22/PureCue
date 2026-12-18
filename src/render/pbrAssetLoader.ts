import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { HallThemeId } from '../core/types';

/**
 * Loads and caches binary `.glb` 3D solid-CAD/artist models and pre-baked PMREM
 * 32-bit Radiance `.hdr` studio environment render targets (zero duplicate PMREM
 * `WebGLRenderTarget` leaks across room rebuilds).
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

  private static rgbeLoader = new RGBELoader(PbrAssetLoader.manager);
  private static gltfLoader = new GLTFLoader(PbrAssetLoader.manager);

  private static pmremCache = new Map<HallThemeId, THREE.WebGLRenderTarget>();
  private static hdriInflight = new Map<HallThemeId, Array<(envMap: THREE.Texture) => void>>();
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

  public static loadHallHdri(
    theme: HallThemeId,
    pmrem: THREE.PMREMGenerator,
    onLoaded: (envMap: THREE.Texture) => void
  ): void {
    const cachedRt = this.pmremCache.get(theme);
    if (cachedRt) {
      onLoaded(cachedRt.texture);
      return;
    }

    const waiting = this.hdriInflight.get(theme);
    if (waiting) {
      waiting.push(onLoaded);
      return;
    }

    const fileMap: Record<HallThemeId, string> = {
      crucible_arena: './assets/hdri/arena_2k.hdr',
      classic_club: './assets/hdri/club_2k.hdr',
      modern_studio: './assets/hdri/studio_2k.hdr',
    };

    this.hdriInflight.set(theme, [onLoaded]);
    this.rgbeLoader.load(
      fileMap[theme],
      (hdrTex) => {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        const rt = pmrem.fromEquirectangular(hdrTex);
        // Immediately release raw equirectangular DataTexture once baked into PMREM cube-UV target!
        hdrTex.dispose();
        this.pmremCache.set(theme, rt);
        const cbs = this.hdriInflight.get(theme) ?? [];
        this.hdriInflight.delete(theme);
        for (const cb of cbs) {
          cb(rt.texture);
        }
      },
      undefined,
      () => {
        this.hdriInflight.delete(theme);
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
