import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import {
  GRID_COUNT,
  BOARD_HALF,
  THEMES,
  CAMERA_MODES,
} from "../config.js";

const MAX_SNAKE_SEGMENTS = GRID_COUNT * GRID_COUNT;
const MAX_PARTICLES = 120;

function gridToWorld(gx, gy) {
  return {
    x: gx - BOARD_HALF + 0.5,
    z: gy - BOARD_HALF + 0.5,
  };
}

function interpolateAxis(prev, curr, alpha) {
  const diff = curr - prev;
  if (diff < -1) {
    // Sağ/alt kenardan sol/üst kenara geçiş (wrap)
    return alpha < 0.5 ? prev + alpha : curr - (1 - alpha);
  }
  if (diff > 1) {
    // Sol/üst kenardan sağ/alt kenara geçiş (wrap)
    return alpha < 0.5 ? prev - alpha : curr + (1 - alpha);
  }
  return prev + diff * alpha;
}

function lerpAngle(current, target, factor) {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * factor;
}

export class SceneManager {
  constructor(container, initialSettings) {
    this.container = container;
    this.themeId = initialSettings.theme || "neon";
    this.cameraMode = initialSettings.cameraMode || "isometric";
    this.wallMode = initialSettings.wallMode || "solid";
    this.theme = THEMES[this.themeId] || THEMES.neon;

    this.elapsedTime = 0;
    this.headYaw = Math.PI / 2;
    this.eatPulseTime = -10;
    this.cameraShake = 0;
    this.fovKick = 0;

    this.currentCamPos = new THREE.Vector3(0, 21.0, 17.8);
    this.currentLookAt = new THREE.Vector3(0, 0, 0.4);
    this.tempMatrix = new THREE.Matrix4();
    this.tempPosition = new THREE.Vector3();
    this.tempQuaternion = new THREE.Quaternion();
    this.tempScale = new THREE.Vector3();
    this.tempColor = new THREE.Color();
    this.colorHead = new THREE.Color();
    this.colorBody = new THREE.Color();
    this.colorTail = new THREE.Color();

    this._initRenderer();
    this._initSceneAndCamera();
    this._initLights();
    this._initPostProcessing();
    this._initBoard();
    this._initSnake();
    this._initFood();
    this._initBonusFood();
    this._initParticles();

    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);

    this.applyTheme(this.themeId);
    this.setWallMode(this.wallMode);
    this.resize();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.renderer.domElement.className = "webgl-canvas";
    this.renderer.domElement.setAttribute("aria-label", "3D Yılan oyunu sahnesi");
    this.container.appendChild(this.renderer.domElement);
  }

  _initSceneAndCamera() {
    this.scene = new THREE.Scene();
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 140);
    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookAt);
  }

  _initLights() {
    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0x222244, 0.9);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffffff, 1.3);
    this.sunLight.position.set(11, 22, 13);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 55;
    const shadowBound = 14;
    this.sunLight.shadow.camera.left = -shadowBound;
    this.sunLight.shadow.camera.right = shadowBound;
    this.sunLight.shadow.camera.top = shadowBound;
    this.sunLight.shadow.camera.bottom = -shadowBound;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0xff2e93, 0.7);
    this.rimLight.position.set(-14, 12, -14);
    this.scene.add(this.rimLight);
  }

  _initPostProcessing() {
    this.composer = null;
    this.bloomPass = null;
    try {
      const width = this.container.clientWidth || window.innerWidth;
      const height = this.container.clientHeight || window.innerHeight;
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        this.theme.bloomStrength,
        this.theme.bloomRadius,
        this.theme.bloomThreshold
      );
      this.composer.addPass(this.bloomPass);
    } catch {
      this.composer = null;
      this.bloomPass = null;
    }
  }

  _initBoard() {
    this.boardGroup = new THREE.Group();
    this.scene.add(this.boardGroup);

    // Alt kaide platformu
    const baseGeo = new RoundedBoxGeometry(GRID_COUNT + 1.4, 0.85, GRID_COUNT + 1.4, 3, 0.16);
    this.baseMat = new THREE.MeshStandardMaterial({
      color: this.theme.baseColor,
      roughness: 0.65,
      metalness: 0.25,
    });
    this.baseMesh = new THREE.Mesh(baseGeo, this.baseMat);
    this.baseMesh.position.y = -0.52;
    this.baseMesh.receiveShadow = true;
    this.boardGroup.add(this.baseMesh);

    // 20x20 dama desenli pahlı karolar (tek draw call: InstancedMesh)
    const tileGeo = new RoundedBoxGeometry(0.95, 0.22, 0.95, 2, 0.05);
    this.tileMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: this.theme.tileRoughness,
      metalness: this.theme.tileMetalness,
    });
    this.tilesMesh = new THREE.InstancedMesh(tileGeo, this.tileMat, GRID_COUNT * GRID_COUNT);
    this.tilesMesh.receiveShadow = true;

    let idx = 0;
    for (let y = 0; y < GRID_COUNT; y++) {
      for (let x = 0; x < GRID_COUNT; x++) {
        const pos = gridToWorld(x, y);
        this.tempPosition.set(pos.x, -0.06, pos.z);
        this.tempQuaternion.identity();
        this.tempScale.set(1, 1, 1);
        this.tempMatrix.compose(this.tempPosition, this.tempQuaternion, this.tempScale);
        this.tilesMesh.setMatrixAt(idx, this.tempMatrix);
        idx++;
      }
    }
    this.tilesMesh.instanceMatrix.needsUpdate = true;
    this.boardGroup.add(this.tilesMesh);

    // 4 Kenar Duvarı + 4 Köşe Sütunu
    this.wallMat = new THREE.MeshStandardMaterial({
      color: this.theme.wallColor,
      emissive: this.theme.wallEmissive,
      emissiveIntensity: this.theme.wallEmissiveIntensity,
      roughness: 0.3,
      metalness: 0.35,
      transparent: false,
      opacity: 1,
    });

    this.wallMeshes = [];
    const wallLen = GRID_COUNT + 0.5;
    const wallThickness = 0.42;
    const wallHeight = 0.68;
    const wallOffset = BOARD_HALF + wallThickness * 0.5 + 0.04;

    const northSouthGeo = new RoundedBoxGeometry(wallLen, wallHeight, wallThickness, 2, 0.08);
    const eastWestGeo = new RoundedBoxGeometry(wallThickness, wallHeight, wallLen, 2, 0.08);

    const wallSpecs = [
      { geo: northSouthGeo, pos: [0, wallHeight * 0.5 - 0.08, -wallOffset] },
      { geo: northSouthGeo, pos: [0, wallHeight * 0.5 - 0.08, wallOffset] },
      { geo: eastWestGeo, pos: [-wallOffset, wallHeight * 0.5 - 0.08, 0] },
      { geo: eastWestGeo, pos: [wallOffset, wallHeight * 0.5 - 0.08, 0] },
    ];

    wallSpecs.forEach(({ geo, pos }) => {
      const mesh = new THREE.Mesh(geo, this.wallMat);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.boardGroup.add(mesh);
      this.wallMeshes.push(mesh);
    });

    this.pillarMat = new THREE.MeshStandardMaterial({
      color: this.theme.wallColor,
      emissive: this.theme.pillarEmissive,
      emissiveIntensity: 0.85,
      roughness: 0.25,
      metalness: 0.45,
    });
    const pillarGeo = new RoundedBoxGeometry(0.68, 1.05, 0.68, 3, 0.1);
    const corners = [
      [-wallOffset, -wallOffset],
      [wallOffset, -wallOffset],
      [-wallOffset, wallOffset],
      [wallOffset, wallOffset],
    ];
    corners.forEach(([cx, cz]) => {
      const pillar = new THREE.Mesh(pillarGeo, this.pillarMat);
      pillar.position.set(cx, 0.36, cz);
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.boardGroup.add(pillar);
    });
  }

  _initSnake() {
    // Gövde segmentleri: tek draw call (InstancedMesh)
    const segGeo = new RoundedBoxGeometry(0.82, 0.68, 0.82, 3, 0.22);
    this.snakeBodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: this.theme.snakeBodyEmissive,
      emissiveIntensity: 0.25,
      roughness: this.theme.snakeRoughness,
      metalness: this.theme.snakeMetalness,
    });
    this.snakeBodyInstanced = new THREE.InstancedMesh(
      segGeo,
      this.snakeBodyMat,
      MAX_SNAKE_SEGMENTS
    );
    this.snakeBodyInstanced.castShadow = true;
    this.snakeBodyInstanced.receiveShadow = true;
    this.snakeBodyInstanced.count = 0;
    this.scene.add(this.snakeBodyInstanced);

    // Özel 3D Yılan Başı (gözler + burun + animasyonlu çatal dil + baş ışığı)
    this.headGroup = new THREE.Group();
    this.headMat = new THREE.MeshStandardMaterial({
      color: this.theme.snakeHeadColor,
      emissive: this.theme.snakeHeadEmissive,
      emissiveIntensity: 0.18,
      roughness: this.theme.snakeRoughness,
      metalness: this.theme.snakeMetalness,
    });
    const headMesh = new THREE.Mesh(
      new RoundedBoxGeometry(0.92, 0.78, 0.96, 4, 0.26),
      this.headMat
    );
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    this.headGroup.add(headMesh);

    // Gözler (+Z yönüne bakacak şekilde konumlandırılır)
    this.eyeMat = new THREE.MeshStandardMaterial({
      color: this.theme.eyeColor,
      emissive: this.theme.eyeColor,
      emissiveIntensity: 0.35,
      roughness: 0.1,
    });
    this.pupilMat = new THREE.MeshStandardMaterial({
      color: this.theme.pupilColor,
      roughness: 0.1,
    });
    const eyeGeo = new THREE.SphereGeometry(0.145, 16, 16);
    const pupilGeo = new THREE.SphereGeometry(0.075, 12, 12);

    [-0.25, 0.25].forEach((ex) => {
      const eye = new THREE.Mesh(eyeGeo, this.eyeMat);
      eye.position.set(ex, 0.19, 0.34);
      const pupil = new THREE.Mesh(pupilGeo, this.pupilMat);
      pupil.position.set(0, 0.02, 0.1);
      eye.add(pupil);
      this.headGroup.add(eye);
    });

    // Animasyonlu çatal dil
    this.tongueGroup = new THREE.Group();
    this.tongueMat = new THREE.MeshStandardMaterial({
      color: this.theme.tongueColor,
      emissive: this.theme.tongueColor,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    const tongueStem = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.035, 0.36),
      this.tongueMat
    );
    tongueStem.position.z = 0.16;
    const forkL = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.032, 0.18),
      this.tongueMat
    );
    forkL.position.set(-0.06, 0, 0.38);
    forkL.rotation.y = -0.45;
    const forkR = new THREE.Mesh(
      new THREE.BoxGeometry(0.055, 0.032, 0.18),
      this.tongueMat
    );
    forkR.position.set(0.06, 0, 0.38);
    forkR.rotation.y = 0.45;

    this.tongueGroup.add(tongueStem, forkL, forkR);
    this.tongueGroup.position.set(0, -0.06, 0.42);
    this.headGroup.add(this.tongueGroup);

    this.headLight = new THREE.PointLight(this.theme.snakeHeadColor, 0.85, 6.0, 2);
    this.headLight.position.set(0, 0.9, 0.2);
    this.headGroup.add(this.headLight);

    this.scene.add(this.headGroup);
  }

  _initFood() {
    this.foodGroup = new THREE.Group();

    this.foodMat = new THREE.MeshStandardMaterial({
      color: this.theme.foodColor,
      emissive: this.theme.foodEmissive,
      emissiveIntensity: 0.7,
      roughness: 0.18,
      metalness: 0.22,
    });

    // 3 temaya özel yem şekli: kristal, küre, elma
    this.foodMeshCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.38, 0),
      this.foodMat
    );
    this.foodMeshCrystal.castShadow = true;

    this.foodMeshOrb = new THREE.Mesh(
      new THREE.SphereGeometry(0.36, 24, 24),
      this.foodMat
    );
    this.foodMeshOrb.castShadow = true;

    this.foodMeshApple = new THREE.Group();
    const appleBody = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 22, 22),
      this.foodMat
    );
    appleBody.scale.set(1.06, 0.92, 1.06);
    appleBody.castShadow = true;
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.045, 0.22, 8),
      new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.9 })
    );
    stem.position.set(0, 0.36, 0);
    stem.rotation.z = -0.15;
    const leaf = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.04, 0.11),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.6 })
    );
    leaf.position.set(0.1, 0.38, 0);
    leaf.rotation.set(0.2, 0.3, 0.35);
    this.foodMeshApple.add(appleBody, stem, leaf);

    this.foodVisualPivot = new THREE.Group();
    this.foodVisualPivot.add(this.foodMeshCrystal, this.foodMeshOrb, this.foodMeshApple);
    this.foodGroup.add(this.foodVisualPivot);

    // Zemin parlama halkası
    this.foodHaloMat = new THREE.MeshBasicMaterial({
      color: this.theme.foodLightColor,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
    });
    this.foodHalo = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.44, 28),
      this.foodHaloMat
    );
    this.foodHalo.rotation.x = -Math.PI / 2;
    this.foodHalo.position.y = 0.07;
    this.foodGroup.add(this.foodHalo);

    this.foodLight = new THREE.PointLight(this.theme.foodLightColor, 2.2, 7, 2);
    this.foodLight.position.set(0, 0.8, 0);
    this.foodGroup.add(this.foodLight);

    this.scene.add(this.foodGroup);
  }

  _initBonusFood() {
    this.bonusGroup = new THREE.Group();
    this.bonusGroup.visible = false;

    this.bonusMat = new THREE.MeshStandardMaterial({
      color: this.theme.bonusColor,
      emissive: this.theme.bonusEmissive,
      emissiveIntensity: 0.9,
      roughness: 0.14,
      metalness: 0.72,
    });

    this.bonusCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.4, 0),
      this.bonusMat
    );
    this.bonusCore.castShadow = true;

    this.bonusOuterRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.52, 0.045, 12, 32),
      this.bonusMat
    );

    this.bonusPivot = new THREE.Group();
    this.bonusPivot.add(this.bonusCore, this.bonusOuterRing);
    this.bonusGroup.add(this.bonusPivot);

    // Kalan süreyi gösteren daralan zemin halkası
    this.bonusTimerRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd700,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
    });
    this.bonusTimerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.48, 32),
      this.bonusTimerRingMat
    );
    this.bonusTimerRing.rotation.x = -Math.PI / 2;
    this.bonusTimerRing.position.y = 0.08;
    this.bonusGroup.add(this.bonusTimerRing);

    this.bonusLight = new THREE.PointLight(this.theme.bonusLightColor, 2.8, 8.5, 2);
    this.bonusLight.position.set(0, 0.9, 0);
    this.bonusGroup.add(this.bonusLight);

    this.scene.add(this.bonusGroup);
  }

  _initParticles() {
    const geo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
    this.particleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.55,
      roughness: 0.25,
    });
    this.particlesMesh = new THREE.InstancedMesh(geo, this.particleMat, MAX_PARTICLES);
    this.particlesMesh.count = MAX_PARTICLES;

    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Euler(),
      rotSpeed: new THREE.Vector3(),
      life: 0,
      maxLife: 1,
      color: new THREE.Color(0xffffff),
    }));

    // Tüm havuzu başta görünmez yap
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.tempMatrix.makeScale(0, 0, 0);
      this.particlesMesh.setMatrixAt(i, this.tempMatrix);
      this.particlesMesh.setColorAt(i, this.tempColor.setHex(0xffffff));
    }
    this.particlesMesh.instanceMatrix.needsUpdate = true;
    this.particlesMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.particlesMesh);
  }

  spawnBurst(gridPos, colorHex, count = 22, speed = 5.5) {
    const world = gridToWorld(gridPos.x, gridPos.y);
    let spawned = 0;

    for (let i = 0; i < MAX_PARTICLES && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;

      const angle = Math.random() * Math.PI * 2;
      const horiz = (0.4 + Math.random() * 0.9) * speed;

      p.active = true;
      p.pos.set(world.x, 0.55, world.z);
      p.vel.set(
        Math.cos(angle) * horiz,
        2.8 + Math.random() * speed * 0.95,
        Math.sin(angle) * horiz
      );
      p.rot.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      p.rotSpeed.set(
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10,
        (Math.random() - 0.5) * 10
      );
      p.life = 0;
      p.maxLife = 0.45 + Math.random() * 0.45;
      p.color.setHex(colorHex);
      spawned++;
    }
  }

  triggerEatEffect(gridPos, isBonus = false) {
    this.eatPulseTime = this.elapsedTime;
    const color = isBonus ? this.theme.bonusColor : this.theme.particleColor;
    this.spawnBurst(gridPos, color, isBonus ? 34 : 22, isBonus ? 6.8 : 5.2);
    if (isBonus) {
      this.cameraShake = Math.max(this.cameraShake, 0.22);
      this.fovKick = 3.2;
    }
  }

  triggerCrashEffect(gridPos) {
    this.cameraShake = 0.65;
    this.spawnBurst(gridPos, this.theme.crashParticleColor, 42, 7.5);
  }

  _rebuildEnvironment() {
    while (this.envGroup.children.length > 0) {
      const child = this.envGroup.children[0];
      this.envGroup.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
    }

    if (this.themeId === "neon") {
      // Alt siber ızgara + yüzen yıldız parçacıkları
      const outerGrid = new THREE.GridHelper(64, 32, 0x1c3d6e, 0x0f203d);
      outerGrid.position.y = -1.85;
      outerGrid.material.transparent = true;
      outerGrid.material.opacity = 0.22;
      this.envGroup.add(outerGrid);

      const starCount = 260;
      const positions = new Float32Array(starCount * 3);
      for (let i = 0; i < starCount; i++) {
        positions[i * 3] = (Math.random() - 0.5) * 60;
        positions[i * 3 + 1] = -3 + Math.random() * 20;
        positions[i * 3 + 2] = (Math.random() - 0.5) * 60;
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      const starMat = new THREE.PointsMaterial({
        color: 0x67e8f9,
        size: 0.18,
        transparent: true,
        opacity: 0.7,
      });
      this.neonStars = new THREE.Points(starGeo, starMat);
      this.envGroup.add(this.neonStars);
    } else if (this.themeId === "studio") {
      // Temiz minimalist stüdyo alt düzlemi
      const floorGeo = new THREE.PlaneGeometry(120, 120);
      const floorMat = new THREE.MeshStandardMaterial({
        color: 0xcbd5e1,
        roughness: 0.85,
        metalness: 0.05,
      });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -0.96;
      floor.receiveShadow = true;
      this.envGroup.add(floor);
    } else if (this.themeId === "nature") {
      // Çayır zemini + arena çevresinde stilize 3D çam ağaçları ve kayalar
      const meadowGeo = new THREE.PlaneGeometry(120, 120);
      const meadowMat = new THREE.MeshStandardMaterial({
        color: 0x4ca338,
        roughness: 0.95,
      });
      const meadow = new THREE.Mesh(meadowGeo, meadowMat);
      meadow.rotation.x = -Math.PI / 2;
      meadow.position.y = -0.96;
      meadow.receiveShadow = true;
      this.envGroup.add(meadow);

      const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 1.0, 7);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.9 });
      const foliageLowGeo = new THREE.ConeGeometry(1.15, 1.9, 7);
      const foliageTopGeo = new THREE.ConeGeometry(0.82, 1.5, 7);
      const foliageMat = new THREE.MeshStandardMaterial({ color: 0x1f7a38, roughness: 0.85 });

      const treeCoords = [
        [-13.5, -12.5], [-9.5, -14.0], [-4.5, -13.5], [2.5, -14.2],
        [8.5, -13.2], [13.5, -12.0], [-14.2, -6.5], [-13.8, 0.5],
        [-14.4, 7.0], [14.2, -5.5], [13.8, 1.5], [14.5, 7.5],
        [-16.5, -10.0], [16.5, -9.5], [-16.0, 4.0], [16.2, 4.5],
      ];

      treeCoords.forEach(([tx, tz], i) => {
        const tree = new THREE.Group();
        const scale = 0.85 + (i % 4) * 0.14;
        const trunk = new THREE.Mesh(trunkGeo, trunkMat);
        trunk.position.y = 0.5;
        trunk.castShadow = true;

        const c1 = new THREE.Mesh(foliageLowGeo, foliageMat);
        c1.position.y = 1.65;
        c1.castShadow = true;

        const c2 = new THREE.Mesh(foliageTopGeo, foliageMat);
        c2.position.y = 2.65;
        c2.castShadow = true;

        tree.add(trunk, c1, c2);
        tree.position.set(tx, -0.96, tz);
        tree.scale.setScalar(scale);
        this.envGroup.add(tree);
      });

      const rockGeo = new THREE.DodecahedronGeometry(0.65, 0);
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x8e8d87, roughness: 0.92 });
      const rockCoords = [
        [-12.6, -9.2], [12.8, -8.5], [-12.5, 4.2], [12.9, 5.2], [0.5, -13.0],
      ];
      rockCoords.forEach(([rx, rz], i) => {
        const rock = new THREE.Mesh(rockGeo, rockMat);
        rock.position.set(rx, -0.68, rz);
        rock.scale.set(1.1 + (i % 2) * 0.4, 0.65, 0.95);
        rock.rotation.y = i * 1.1;
        rock.castShadow = true;
        rock.receiveShadow = true;
        this.envGroup.add(rock);
      });
    }
  }

  applyTheme(themeId) {
    const nextTheme = THEMES[themeId] || THEMES.neon;
    this.themeId = nextTheme.id;
    this.theme = nextTheme;

    this.scene.background = new THREE.Color(nextTheme.background);
    this.scene.fog = new THREE.Fog(nextTheme.fogColor, nextTheme.fogNear, nextTheme.fogFar);

    this.hemiLight.color.setHex(nextTheme.ambientSky);
    this.hemiLight.groundColor.setHex(nextTheme.ambientGround);
    this.hemiLight.intensity = nextTheme.ambientIntensity;

    this.sunLight.color.setHex(nextTheme.sunColor);
    this.sunLight.intensity = nextTheme.sunIntensity;

    this.rimLight.color.setHex(nextTheme.rimColor);
    this.rimLight.intensity = nextTheme.rimIntensity;

    // Karo renklerini güncelle
    this.tileMat.roughness = nextTheme.tileRoughness;
    this.tileMat.metalness = nextTheme.tileMetalness;
    const colorA = new THREE.Color(nextTheme.tileA);
    const colorB = new THREE.Color(nextTheme.tileB);
    let idx = 0;
    for (let y = 0; y < GRID_COUNT; y++) {
      for (let x = 0; x < GRID_COUNT; x++) {
        this.tilesMesh.setColorAt(idx, (x + y) % 2 === 0 ? colorA : colorB);
        idx++;
      }
    }
    this.tilesMesh.instanceColor.needsUpdate = true;

    this.baseMat.color.setHex(nextTheme.baseColor);
    this.wallMat.color.setHex(nextTheme.wallColor);
    this.wallMat.emissive.setHex(nextTheme.wallEmissive);
    this.wallMat.emissiveIntensity = nextTheme.wallEmissiveIntensity;

    this.pillarMat.color.setHex(nextTheme.wallColor);
    this.pillarMat.emissive.setHex(nextTheme.pillarEmissive);

    // Yılan malzemeleri
    this.headMat.color.setHex(nextTheme.snakeHeadColor);
    this.headMat.emissive.setHex(nextTheme.snakeHeadEmissive);
    this.headMat.roughness = nextTheme.snakeRoughness;
    this.headMat.metalness = nextTheme.snakeMetalness;
    this.headLight.color.setHex(nextTheme.snakeHeadColor);

    this.snakeBodyMat.emissive.setHex(nextTheme.snakeBodyEmissive);
    this.snakeBodyMat.roughness = nextTheme.snakeRoughness;
    this.snakeBodyMat.metalness = nextTheme.snakeMetalness;

    this.colorHead.setHex(nextTheme.snakeHeadColor);
    this.colorBody.setHex(nextTheme.snakeBodyColor);
    this.colorTail.setHex(nextTheme.snakeTailColor);

    this.eyeMat.color.setHex(nextTheme.eyeColor);
    this.eyeMat.emissive.setHex(nextTheme.eyeColor);
    this.pupilMat.color.setHex(nextTheme.pupilColor);
    this.tongueMat.color.setHex(nextTheme.tongueColor);
    this.tongueMat.emissive.setHex(nextTheme.tongueColor);

    // Yem şekli ve malzemesi
    this.foodMat.color.setHex(nextTheme.foodColor);
    this.foodMat.emissive.setHex(nextTheme.foodEmissive);
    this.foodHaloMat.color.setHex(nextTheme.foodLightColor);
    this.foodLight.color.setHex(nextTheme.foodLightColor);

    this.foodMeshCrystal.visible = nextTheme.foodShape === "crystal";
    this.foodMeshOrb.visible = nextTheme.foodShape === "orb";
    this.foodMeshApple.visible = nextTheme.foodShape === "apple";

    this.bonusMat.color.setHex(nextTheme.bonusColor);
    this.bonusMat.emissive.setHex(nextTheme.bonusEmissive);
    this.bonusLight.color.setHex(nextTheme.bonusLightColor);

    if (this.bloomPass) {
      this.bloomPass.strength = nextTheme.bloomStrength;
      this.bloomPass.radius = nextTheme.bloomRadius;
      this.bloomPass.threshold = nextTheme.bloomThreshold;
    }

    this._rebuildEnvironment();
  }

  setWallMode(wallMode) {
    this.wallMode = wallMode;
    const isWrap = wallMode === "wrap";
    this.wallMat.transparent = isWrap;
    this.wallMat.opacity = isWrap ? 0.3 : 1.0;
    this.wallMat.needsUpdate = true;
  }

  setCameraMode(cameraMode) {
    if (CAMERA_MODES[cameraMode]) {
      this.cameraMode = cameraMode;
    }
  }

  resize() {
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    if (this.composer) {
      this.composer.setSize(width, height);
    }
  }

  render(engine, alpha, deltaSec) {
    this.elapsedTime += deltaSec;

    this._updateSnakeVisuals(engine, alpha, deltaSec);
    this._updateFoodVisuals(engine);
    this._updateParticles(deltaSec);
    this._updateCamera(deltaSec);

    if (this.themeId === "neon" && this.neonStars) {
      this.neonStars.rotation.y = this.elapsedTime * 0.025;
    }

    if (this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  _updateSnakeVisuals(engine, alpha, deltaSec) {
    const snake = engine.snake;
    const prev = engine.previousSnake;
    if (!snake || snake.length === 0) return;

    // 1) Baş konumu ve yumuşak dönüşü
    const headCurr = snake[0];
    const headPrev = prev[0] || headCurr;
    const hx = interpolateAxis(headPrev.x, headCurr.x, alpha);
    const hy = interpolateAxis(headPrev.y, headCurr.y, alpha);
    const headWorld = gridToWorld(hx, hy);
    const bob = Math.sin(this.elapsedTime * 7) * 0.03;

    this.headGroup.position.set(headWorld.x, 0.44 + bob, headWorld.z);

    const targetYaw = Math.atan2(engine.direction.x, engine.direction.y);
    this.headYaw = lerpAngle(this.headYaw, targetYaw, Math.min(1, deltaSec * 20));
    this.headGroup.rotation.y = this.headYaw;

    // Yem yakınsa veya periyodik olarak dil çıkar
    const distToFood =
      Math.abs(headCurr.x - engine.food.x) + Math.abs(headCurr.y - engine.food.y);
    const tongueCycle = Math.sin(this.elapsedTime * 8) > 0.72 || distToFood <= 2;
    const tongueTargetScale = tongueCycle && engine.state === "playing" ? 1 : 0.001;
    this.tongueGroup.scale.z += (tongueTargetScale - this.tongueGroup.scale.z) * Math.min(1, deltaSec * 18);

    // 2) Gövde segmentleri (InstancedMesh)
    const bodyCount = Math.max(0, snake.length - 1);
    this.snakeBodyInstanced.count = bodyCount;

    const pulseElapsed = this.elapsedTime - this.eatPulseTime;

    for (let i = 1; i < snake.length; i++) {
      const curr = snake[i];
      const prevSeg = prev[i] || curr;
      const sx = interpolateAxis(prevSeg.x, curr.x, alpha);
      const sy = interpolateAxis(prevSeg.y, curr.y, alpha);
      const w = gridToWorld(sx, sy);

      const t = bodyCount > 1 ? (i - 1) / (bodyCount - 1) : 0;
      let scaleFactor = 1.0 - t * 0.24;

      // Yem yeme sindirim dalgası (baştan kuyruğa kısa genişleme)
      const waveDist = Math.abs(pulseElapsed * 14 - i);
      if (pulseElapsed >= 0 && pulseElapsed < 1.2 && waveDist < 1.6) {
        scaleFactor += (1 - waveDist / 1.6) * 0.2;
      }

      this.tempPosition.set(w.x, 0.39, w.z);
      this.tempQuaternion.identity();
      this.tempScale.set(scaleFactor, scaleFactor, scaleFactor);
      this.tempMatrix.compose(this.tempPosition, this.tempQuaternion, this.tempScale);
      this.snakeBodyInstanced.setMatrixAt(i - 1, this.tempMatrix);

      // Baştan kuyruğa renk geçişi
      this.tempColor.copy(this.colorBody).lerp(this.colorTail, t);
      this.snakeBodyInstanced.setColorAt(i - 1, this.tempColor);
    }

    this.snakeBodyInstanced.instanceMatrix.needsUpdate = true;
    if (this.snakeBodyInstanced.instanceColor) {
      this.snakeBodyInstanced.instanceColor.needsUpdate = true;
    }
  }

  _updateFoodVisuals(engine) {
    const foodWorld = gridToWorld(engine.food.x, engine.food.y);
    this.foodGroup.position.set(foodWorld.x, 0, foodWorld.z);

    this.foodVisualPivot.position.y = 0.56 + Math.sin(this.elapsedTime * 3.8) * 0.12;
    this.foodVisualPivot.rotation.y = this.elapsedTime * 2.1;
    if (this.theme.foodShape === "crystal") {
      this.foodVisualPivot.rotation.x = Math.sin(this.elapsedTime * 1.6) * 0.25;
    } else {
      this.foodVisualPivot.rotation.x = 0;
    }

    const haloPulse = 0.92 + Math.sin(this.elapsedTime * 5) * 0.14;
    this.foodHalo.scale.setScalar(haloPulse);

    // Altın Bonus Yem
    if (engine.bonusFood) {
      this.bonusGroup.visible = true;
      const bw = gridToWorld(engine.bonusFood.x, engine.bonusFood.y);
      this.bonusGroup.position.set(bw.x, 0, bw.z);
      this.bonusPivot.position.y = 0.68 + Math.sin(this.elapsedTime * 5.2) * 0.14;
      this.bonusCore.rotation.y = this.elapsedTime * 3.4;
      this.bonusCore.rotation.x = this.elapsedTime * 2.2;
      this.bonusOuterRing.rotation.x = this.elapsedTime * 3.8;
      this.bonusOuterRing.rotation.y = -this.elapsedTime * 2.5;

      const ratio = engine.bonusFood.remainingMs / engine.bonusFood.totalMs;
      this.bonusTimerRing.scale.setScalar(Math.max(0.15, ratio * 1.15));
      this.bonusTimerRingMat.opacity = ratio < 0.25 ? 0.35 + Math.abs(Math.sin(this.elapsedTime * 16)) * 0.6 : 0.78;
    } else {
      this.bonusGroup.visible = false;
    }
  }

  _updateParticles(deltaSec) {
    let anyChanged = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      anyChanged = true;
      p.life += deltaSec;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.tempMatrix.makeScale(0, 0, 0);
        this.particlesMesh.setMatrixAt(i, this.tempMatrix);
        continue;
      }

      p.vel.y -= 13.5 * deltaSec;
      p.pos.addScaledVector(p.vel, deltaSec);
      if (p.pos.y < 0.1) {
        p.pos.y = 0.1;
        p.vel.y *= -0.35;
      }

      p.rot.x += p.rotSpeed.x * deltaSec;
      p.rot.y += p.rotSpeed.y * deltaSec;
      p.rot.z += p.rotSpeed.z * deltaSec;

      const s = 1 - p.life / p.maxLife;
      this.tempQuaternion.setFromEuler(p.rot);
      this.tempScale.setScalar(Math.max(0.001, s));
      this.tempMatrix.compose(p.pos, this.tempQuaternion, this.tempScale);
      this.particlesMesh.setMatrixAt(i, this.tempMatrix);
      this.particlesMesh.setColorAt(i, p.color);
    }

    if (anyChanged) {
      this.particlesMesh.instanceMatrix.needsUpdate = true;
      if (this.particlesMesh.instanceColor) {
        this.particlesMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  _updateCamera(deltaSec) {
    const preset = CAMERA_MODES[this.cameraMode] || CAMERA_MODES.isometric;
    const headPos = this.headGroup.position;

    // Dar mobil dikey ekranlarda tüm 20x20 tahtanın görünmesi için kamera uzaklığını ayarla
    const aspect = this.camera.aspect || 1;
    const zoomOut = aspect < 1 ? Math.min(1.55, 1 / Math.max(aspect, 0.58)) : 1;

    const targetPos = new THREE.Vector3(
      headPos.x * preset.followFactor + preset.offset.x,
      preset.offset.y * zoomOut,
      headPos.z * preset.followFactor + preset.offset.z * zoomOut
    );

    const targetLook = new THREE.Vector3(
      headPos.x * preset.followFactor * 0.85 + preset.lookOffset.x,
      preset.lookOffset.y,
      headPos.z * preset.followFactor * 0.85 + preset.lookOffset.z
    );

    const smooth = Math.min(1, deltaSec * 6.5);
    this.currentCamPos.lerp(targetPos, smooth);
    this.currentLookAt.lerp(targetLook, smooth);

    // Kamera sarsıntısı (sönümlü)
    const shakeOffset = new THREE.Vector3();
    if (this.cameraShake > 0.002) {
      shakeOffset.set(
        (Math.random() - 0.5) * this.cameraShake,
        (Math.random() - 0.5) * this.cameraShake * 0.7,
        (Math.random() - 0.5) * this.cameraShake
      );
      this.cameraShake *= Math.pow(0.015, deltaSec);
    } else {
      this.cameraShake = 0;
    }

    // Bonus alımında hafif FOV vurgusu
    const targetFov = preset.fov + this.fovKick;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, deltaSec * 8);
      this.camera.updateProjectionMatrix();
    }
    this.fovKick *= Math.pow(0.02, deltaSec);

    this.camera.position.copy(this.currentCamPos).add(shakeOffset);
    this.camera.lookAt(this.currentLookAt);
  }
}
