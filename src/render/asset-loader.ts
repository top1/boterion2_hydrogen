import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { AssetsManifest, AssetsManifestSchema } from "../contracts";
import { ASSET_MANIFEST_URL } from "./palette";

let manifestPromise: Promise<AssetsManifest | null> | null = null;
const templateCache = new Map<string, Promise<THREE.Group | null>>();
const loader = new GLTFLoader();

function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const normalized = contentType.toLowerCase();
  return normalized.includes("application/json") || normalized.includes("+json") || normalized.includes("text/json");
}

function resolveModelUrl(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.startsWith("/")) {
    return trimmed;
  }
  if (trimmed.startsWith("public/")) {
    return `/${trimmed.slice("public/".length)}`;
  }
  if (trimmed.startsWith("assets/")) {
    return `/${trimmed}`;
  }
  return `/assets/models/${trimmed}`;
}

function prepareLoadedScene(root: THREE.Group): THREE.Group {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of materials) {
        if (mat instanceof THREE.MeshStandardMaterial) {
          mat.flatShading = true;
          mat.needsUpdate = true;
        }
      }
    }
  });
  return root;
}

/**
 * Checks `/assets/models/assets.manifest.json` once and validates it with AssetsManifestSchema.
 * Never fires `.glb` requests if the manifest is missing or invalid (e.g. HTML fallback from Vite).
 */
export function loadAssetsManifest(): Promise<AssetsManifest | null> {
  if (manifestPromise) {
    return manifestPromise;
  }

  manifestPromise = (async (): Promise<AssetsManifest | null> => {
    try {
      // Omit custom Accept header so Vite SPA fallback returns 200 text/html instead of 404 when absent
      const response = await fetch(ASSET_MANIFEST_URL);
      if (!response.ok) {
        return null;
      }
      if (!isJsonContentType(response.headers.get("content-type"))) {
        return null;
      }
      const rawJson: unknown = await response.json();
      const parsed = AssetsManifestSchema.safeParse(rawJson);
      if (!parsed.success) {
        return null;
      }
      return parsed.data;
    } catch {
      return null;
    }
  })();

  return manifestPromise;
}

/**
 * Returns whether an asset manifest with at least one asset was discovered.
 */
export async function hasExternalAssetManifest(): Promise<boolean> {
  const manifest = await loadAssetsManifest();
  return manifest !== null && manifest.assets.length > 0;
}

/**
 * Loads a `.glb` listed in `assets.manifest.json` and returns a cloned Three.js Group.
 * Returns `null` cleanly if manifest or asset entry is missing, allowing greybox fallback.
 */
export async function loadGltfAsset(assetId: string): Promise<THREE.Group | null> {
  const manifest = await loadAssetsManifest();
  if (!manifest) {
    return null;
  }

  const entry = manifest.assets.find((item) => item.id === assetId);
  if (!entry) {
    return null;
  }

  let pending = templateCache.get(assetId);
  if (!pending) {
    const url = resolveModelUrl(entry.path);
    pending = loader
      .loadAsync(url)
      .then((gltf) => prepareLoadedScene(gltf.scene))
      .catch(() => null);
    templateCache.set(assetId, pending);
  }

  const template = await pending;
  if (!template) {
    return null;
  }
  return template.clone(true);
}
