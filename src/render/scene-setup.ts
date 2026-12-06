import * as THREE from "three";
import { PALETTE } from "./palette";

export type SceneMood = "day" | "night";
export type CameraMode = "follow" | "camp_overview" | "bot_closeup";

export interface SceneRig {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  setMood(mood: SceneMood): void;
  getMood(): SceneMood;
  setCameraMode(mode: CameraMode): void;
  getCameraMode(): CameraMode;
  setFollowTarget(x: number, z: number): void;
  setCloseupTarget(x: number, z: number): void;
  zoomBy(delta: number): void;
  resetCamera(): void;
  snapCamera(): void;
  addCameraShake(intensity: number): void;
  setTargetFov(fov: number): void;
  resize(width: number, height: number): void;
  update(dt: number, elapsed: number): void;
  render(): void;
  dispose(): void;
}

const MIN_ZOOM = 7.5;
const MAX_ZOOM = 34;
const DEFAULT_ZOOM = 16.5;

export function createSceneRig(container: HTMLElement): SceneRig {
  const width = Math.max(container.clientWidth || 1280, 320);
  const height = Math.max(container.clientHeight || 720, 240);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(PALETTE.daySky);
  scene.fog = new THREE.Fog(PALETTE.daySky, 26, 70);

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 160);
  camera.position.set(0, 14, 14);

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  container.appendChild(renderer.domElement);

  // Lights
  const hemiLight = new THREE.HemisphereLight(PALETTE.dayHemiSky, PALETTE.dayHemiGround, 1.05);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(PALETTE.daySun, 2.15);
  dirLight.position.set(18, 28, 16);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(1024, 1024);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 90;
  dirLight.shadow.camera.left = -32;
  dirLight.shadow.camera.right = 32;
  dirLight.shadow.camera.top = 32;
  dirLight.shadow.camera.bottom = -32;
  dirLight.shadow.bias = -0.0005;
  scene.add(dirLight);

  // Warm flickering campfire PointLight at (0, 1.3, 0)
  const campPointLight = new THREE.PointLight(PALETTE.campWarm, 1.4, 14, 1.5);
  campPointLight.position.set(0, 1.35, 0);
  scene.add(campPointLight);

  // Subtle rim light for bot close-up showcase
  const closeupRimLight = new THREE.DirectionalLight(PALETTE.techCyan, 0);
  closeupRimLight.position.set(-4, 4, -5);
  scene.add(closeupRimLight);

  let currentMood: SceneMood = "day";
  let cameraMode: CameraMode = "camp_overview";
  let zoomDistance = DEFAULT_ZOOM;
  let orbitAngleOffset = 0;
  let shakeIntensity = 0;
  let targetFov = 42;

  const followTarget = new THREE.Vector3(0, 0.5, 0);
  const closeupTarget = new THREE.Vector3(1.2, 0.88, 1.1);
  const currentLookAt = new THREE.Vector3(0, 0.5, 0);
  const desiredCameraPos = new THREE.Vector3(0, 14, 14);
  const desiredLookAt = new THREE.Vector3(0, 0.5, 0);

  let isDragging = false;
  let lastPointerX = 0;

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const step = event.deltaY * 0.012;
    zoomDistance = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomDistance + step));
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button === 0) {
      isDragging = true;
      lastPointerX = event.clientX;
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!isDragging) return;
    const dx = event.clientX - lastPointerX;
    lastPointerX = event.clientX;
    orbitAngleOffset += dx * 0.006;
  };

  const onPointerUp = (): void => {
    isDragging = false;
  };

  renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
  renderer.domElement.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);

  function computeCameraGoal(): void {
    if (cameraMode === "bot_closeup") {
      const dist = Math.max(2.6, Math.min(5.8, zoomDistance * 0.21));
      const baseAngle = 0.58 + orbitAngleOffset;
      desiredLookAt.set(closeupTarget.x, 0.88, closeupTarget.z);
      desiredCameraPos.set(
        closeupTarget.x + Math.sin(baseAngle) * dist,
        1.58,
        closeupTarget.z + Math.cos(baseAngle) * dist
      );
      return;
    }

    const activeTarget = cameraMode === "camp_overview" ? new THREE.Vector3(0.4, 0.45, 0.8) : followTarget;
    const elev = zoomDistance * 0.84;
    const horiz = zoomDistance * 0.78;
    const angle = orbitAngleOffset;

    desiredLookAt.copy(activeTarget);
    desiredCameraPos.set(
      activeTarget.x + Math.sin(angle) * horiz,
      elev,
      activeTarget.z + Math.cos(angle) * horiz
    );
  }

  function applyMood(mood: SceneMood): void {
    currentMood = mood;
    if (mood === "day") {
      scene.background = new THREE.Color(PALETTE.daySky);
      scene.fog = new THREE.Fog(PALETTE.daySky, 26, 70);

      hemiLight.color.setHex(PALETTE.dayHemiSky);
      hemiLight.groundColor.setHex(PALETTE.dayHemiGround);
      hemiLight.intensity = 1.05;

      dirLight.color.setHex(PALETTE.daySun);
      dirLight.intensity = 2.15;
      dirLight.position.set(18, 28, 16);

      campPointLight.intensity = 1.6;
      campPointLight.distance = 12;
      renderer.toneMappingExposure = 1.05;
    } else {
      scene.background = new THREE.Color(PALETTE.nightSky);
      scene.fog = new THREE.FogExp2(PALETTE.nightFog, 0.042);

      hemiLight.color.setHex(PALETTE.nightHemiSky);
      hemiLight.groundColor.setHex(PALETTE.nightHemiGround);
      hemiLight.intensity = 0.42;

      dirLight.color.setHex(PALETTE.nightMoon);
      dirLight.intensity = 0.34;
      dirLight.position.set(-16, 22, -14);

      campPointLight.intensity = 9.0;
      campPointLight.distance = 19;
      renderer.toneMappingExposure = 1.15;
    }
    closeupRimLight.intensity = cameraMode === "bot_closeup" ? 0.9 : 0;
  }

  computeCameraGoal();
  currentLookAt.copy(desiredLookAt);
  camera.position.copy(desiredCameraPos);
  camera.lookAt(currentLookAt);

  return {
    scene,
    camera,
    renderer,
    setMood(mood: SceneMood): void {
      applyMood(mood);
    },
    getMood(): SceneMood {
      return currentMood;
    },
    setCameraMode(mode: CameraMode): void {
      cameraMode = mode;
      closeupRimLight.intensity = mode === "bot_closeup" ? 0.9 : 0;
      if (mode === "camp_overview") {
        zoomDistance = 15.5;
        orbitAngleOffset = 0;
      } else if (mode === "bot_closeup") {
        zoomDistance = 15.5;
        orbitAngleOffset = 0;
      }
    },
    getCameraMode(): CameraMode {
      return cameraMode;
    },
    setFollowTarget(x: number, z: number): void {
      followTarget.set(x, 0.55, z);
    },
    setCloseupTarget(x: number, z: number): void {
      closeupTarget.set(x, 0.88, z);
    },
    zoomBy(delta: number): void {
      zoomDistance = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomDistance + delta));
    },
    resetCamera(): void {
      zoomDistance = DEFAULT_ZOOM;
      orbitAngleOffset = 0;
    },
    snapCamera(): void {
      computeCameraGoal();
      currentLookAt.copy(desiredLookAt);
      camera.position.copy(desiredCameraPos);
      camera.lookAt(currentLookAt);
    },
    addCameraShake(intensity: number): void {
      shakeIntensity = Math.min(0.85, Math.max(shakeIntensity, intensity));
    },
    setTargetFov(fov: number): void {
      targetFov = fov;
    },
    resize(nextWidth: number, nextHeight: number): void {
      const w = Math.max(nextWidth, 1);
      const h = Math.max(nextHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    },
    update(dt: number, elapsed: number): void {
      computeCameraGoal();
      const alpha = 1 - Math.exp(-Math.min(dt, 0.1) * 7.5);
      camera.position.lerp(desiredCameraPos, alpha);
      currentLookAt.lerp(desiredLookAt, alpha);

      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 10);
        camera.updateProjectionMatrix();
      }

      if (shakeIntensity > 0.005) {
        const sx = Math.sin(elapsed * 57.3) * shakeIntensity;
        const sy = Math.cos(elapsed * 49.7) * shakeIntensity * 0.6;
        const sz = Math.sin(elapsed * 63.1) * shakeIntensity;
        camera.position.x += sx;
        camera.position.y += sy;
        camera.position.z += sz;
        shakeIntensity *= Math.max(0, 1 - dt * 11);
      } else {
        shakeIntensity = 0;
      }

      camera.lookAt(currentLookAt);

      // Campfire warm flicker
      if (currentMood === "night") {
        campPointLight.intensity =
          9.4 + Math.sin(elapsed * 9.8) * 1.9 + Math.cos(elapsed * 17.3) * 1.1;
      } else {
        campPointLight.intensity =
          2.2 + Math.sin(elapsed * 8.4) * 0.55 + Math.cos(elapsed * 14.2) * 0.3;
      }
    },
    render(): void {
      renderer.render(scene, camera);
    },
    dispose(): void {
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
