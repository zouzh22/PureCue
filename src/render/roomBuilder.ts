import * as THREE from 'three';
import { HallThemeId, TableBlueprint } from '../core/types';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * Builds one of 3 distinct, atmospheric 3D billiard hall venues around the table
 * (with floor at y = -table.slateHeight and competition overhead canopy luminaire).
 */
export function buildBilliardHallGroup(
  theme: HallThemeId,
  table: TableBlueprint
): THREE.Group {
  const group = new THREE.Group();
  group.name = `BilliardHall_${theme}`;

  const floorY = -table.slateHeight;

  if (theme === 'crucible_arena') {
    buildCrucibleArena(group, table, floorY);
  } else if (theme === 'classic_club') {
    buildClassicWalnutClub(group, table, floorY);
  } else {
    buildModernStudioLoft(group, table, floorY);
  }

  return group;
}

/**
 * Builds a lightweight 3D emissive light-probe scene used by PMREMGenerator at startup/theme-switch
 * so glossy clearcoat phenolic balls reflect crisp overhead rectangular competition light diffusers!
 */
export function buildEnvironmentProbeScene(theme: HallThemeId): THREE.Scene {
  const probeScene = new THREE.Scene();
  probeScene.background = new THREE.Color(
    theme === 'crucible_arena' ? 0x0b0e14 : theme === 'classic_club' ? 0x19130f : 0x1e2228
  );

  // Twin/Triple bright warm-white competition softbox diffuser panels directly overhead (y = +1.45m)
  const panelMat = new THREE.MeshBasicMaterial({
    color: theme === 'classic_club' ? 0xfff3dc : 0xf7fbff,
  });
  const numPanels = 3;
  for (let i = 0; i < numPanels; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.08), panelMat);
    p.rotation.x = Math.PI / 2;
    p.position.set((i - 1) * 0.96, 1.45, 0);
    probeScene.add(p);
  }

  // Subtle warm lateral bounce walls so ball equators have natural studio rim gradient
  const wallColor =
    theme === 'crucible_arena' ? 0x1a2638 : theme === 'classic_club' ? 0x422a1b : 0x353c45;
  const sideMat = new THREE.MeshBasicMaterial({ color: wallColor });
  for (const sz of [-4.5, 4.5]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.2), sideMat);
    w.position.set(0, 0.5, sz);
    w.lookAt(0, 0.5, 0);
    probeScene.add(w);
  }

  // Greenish-dark lower hemisphere bounce from the baize slate
  const groundBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4),
    new THREE.MeshBasicMaterial({ color: 0x0f2e1b })
  );
  groundBounce.rotation.x = -Math.PI / 2;
  groundBounce.position.y = -0.5;
  probeScene.add(groundBounce);

  return probeScene;
}

function buildCrucibleArena(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  // 1. Arena tournament carpet + dark hardwood stage perimeter
  const carpetMat = new THREE.MeshStandardMaterial({
    color: 0x141a24,
    roughness: 0.92,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 14), carpetMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  // Inner stage mat directly under table
  const stageMat = new THREE.MeshStandardMaterial({
    color: 0x1b2330,
    roughness: 0.85,
  });
  const stage = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 2.8, table.playWidth + 2.6),
    stageMat
  );
  stage.rotation.x = -Math.PI / 2;
  stage.position.y = floorY + 0.002;
  stage.receiveShadow = true;
  group.add(stage);

  // 2. Arena sponsor/perimeter low boards (2.8m clearance all around the table for realistic cue stance!)
  const boardHalfX = table.playLength * 0.5 + 2.65;
  const boardHalfZ = table.playWidth * 0.5 + 2.55;
  const boardH = 0.82;
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x101722,
    roughness: 0.45,
    metalness: 0.15,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xc59d45,
    roughness: 0.3,
    metalness: 0.8,
  });

  const sides = [
    { w: boardHalfX * 2, x: 0, z: -boardHalfZ, ry: 0 },
    { w: boardHalfX * 2, x: 0, z: boardHalfZ, ry: 0 },
    { w: boardHalfZ * 2, x: -boardHalfX, z: 0, ry: Math.PI / 2 },
    { w: boardHalfZ * 2, x: boardHalfX, z: 0, ry: Math.PI / 2 },
  ];
  for (const s of sides) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(s.w, boardH, 0.09), boardMat);
    wall.position.set(s.x, floorY + boardH * 0.5, s.z);
    wall.rotation.y = s.ry;
    group.add(wall);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.02, 0.028, 0.105), goldTrimMat);
    trim.position.set(s.x, floorY + boardH + 0.014, s.z);
    trim.rotation.y = s.ry;
    group.add(trim);
  }

  // Outer arena tiered backdrop walls
  const arenaWallMat = new THREE.MeshStandardMaterial({ color: 0x0a0d13, roughness: 0.95 });
  const outerBox = new THREE.Mesh(
    new THREE.BoxGeometry(16, 4.8, 14),
    new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.95,
      side: THREE.BackSide,
    })
  );
  outerBox.position.y = floorY + 2.4;
  group.add(outerBox);
  void arenaWallMat;

  // 3. Suspended Competition Softbox Canopy Luminaire directly over table
  buildOverheadCanopyLamp(group, table.playLength * 0.82, table.playWidth * 0.66, 1.52, 'arena');
}

function buildClassicWalnutClub(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const walnutTex = ProceduralTextureFactory.getWoodOrCarbonTexture('walnut');
  walnutTex.repeat.set(6, 6);

  // Warm hardwood parquet floor
  const floorMat = new THREE.MeshStandardMaterial({
    map: walnutTex,
    color: 0x6e4b32,
    roughness: 0.52,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(15, 13), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  // Woven club rug under main table
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 1.4, table.playWidth + 1.4),
    new THREE.MeshStandardMaterial({ color: 0x2c1918, roughness: 0.95 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = floorY + 0.003;
  rug.receiveShadow = true;
  group.add(rug);

  // Club walls (warm upper plaster + lower walnut wainscoting)
  const roomW = 14.4;
  const roomD = 12.2;
  const roomH = 4.0;
  const plasterBox = new THREE.Mesh(
    new THREE.BoxGeometry(roomW, roomH, roomD),
    new THREE.MeshStandardMaterial({
      color: 0x28221e,
      roughness: 0.9,
      side: THREE.BackSide,
    })
  );
  plasterBox.position.y = floorY + roomH * 0.5;
  group.add(plasterBox);

  // Walnut dado wainscoting rail along walls
  const dadoMat = new THREE.MeshStandardMaterial({
    map: walnutTex,
    color: 0x523420,
    roughness: 0.45,
  });
  for (const sz of [-roomD * 0.5 + 0.04, roomD * 0.5 - 0.04]) {
    const dado = new THREE.Mesh(new THREE.BoxGeometry(roomW, 1.15, 0.06), dadoMat);
    dado.position.set(0, floorY + 0.575, sz);
    group.add(dado);
  }

  // Wall-mounted Wooden Cue Rack with 7 cues on back wall (-Z)
  const rackGroup = new THREE.Group();
  rackGroup.position.set(-1.8, floorY + 1.45, -roomD * 0.5 + 0.1);
  const rackBoard = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.55, 0.04), dadoMat);
  rackGroup.add(rackBoard);
  const ashMat = new THREE.MeshStandardMaterial({ color: 0xd9be8b, roughness: 0.35 });
  const buttMat = new THREE.MeshStandardMaterial({ color: 0x1d1614, roughness: 0.3 });
  for (let i = 0; i < 7; i++) {
    const cx = (i - 3) * 0.11;
    const cueStick = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.014, 1.42, 10), ashMat);
    cueStick.position.set(cx, 0.02, 0.04);
    rackGroup.add(cueStick);
    const cueButt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.015, 0.38, 10), buttMat);
    cueButt.position.set(cx, -0.5, 0.04);
    rackGroup.add(cueButt);
  }
  group.add(rackGroup);

  // Vintage Wooden Scoreboard Plaque on back wall
  const boardGroup = new THREE.Group();
  boardGroup.position.set(1.5, floorY + 1.65, -roomD * 0.5 + 0.09);
  boardGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.62, 0.05), dadoMat));
  const brassBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.96, 10),
    new THREE.MeshStandardMaterial({ color: 0xd4a84f, metalness: 0.85, roughness: 0.25 })
  );
  brassBar.rotation.z = Math.PI / 2;
  brassBar.position.set(0, 0.08, 0.04);
  boardGroup.add(brassBar);
  group.add(boardGroup);

  // Neighboring Background Billiard Table silhouette (adds authentic club depth!)
  const neighborZ = 3.85;
  if (neighborZ > table.playWidth * 0.5 + 2.4) {
    const nGroup = new THREE.Group();
    nGroup.position.set(0, 0, neighborZ);
    const nCloth = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 0.06, 1.18),
      new THREE.MeshStandardMaterial({ color: 0x165a2f, roughness: 0.88 })
    );
    nCloth.position.y = -0.02;
    nGroup.add(nCloth);
    const nFrame = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.18, 1.42), dadoMat);
    nFrame.position.y = -0.09;
    nGroup.add(nFrame);
    for (const lx of [-1.0, 1.0]) {
      for (const lz of [-0.5, 0.5]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.62, 12), dadoMat);
        leg.position.set(lx, -0.46, lz);
        nGroup.add(leg);
      }
    }
    group.add(nGroup);
  }

  // Classic Brass & Green-Shade 4-Lamp Billiard Chandelier over main table
  buildClassicBrassChandelier(group, table.playLength * 0.72, 1.42);
}

function buildModernStudioLoft(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  // Architectural polished micro-cement floor
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(15, 13),
    new THREE.MeshStandardMaterial({ color: 0x262a30, roughness: 0.68 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  // Minimalist warm charcoal area rug
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 1.6, table.playWidth + 1.6),
    new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.92 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = floorY + 0.003;
  rug.receiveShadow = true;
  group.add(rug);

  const roomBox = new THREE.Mesh(
    new THREE.BoxGeometry(14.5, 4.2, 12.5),
    new THREE.MeshStandardMaterial({
      color: 0x20242b,
      roughness: 0.88,
      side: THREE.BackSide,
    })
  );
  roomBox.position.y = floorY + 2.1;
  group.add(roomBox);

  // Vertical architectural oak acoustic slat accent wall on -Z
  const slatMat = new THREE.MeshStandardMaterial({ color: 0x8b6542, roughness: 0.48 });
  for (let i = -18; i <= 18; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.06, 3.6, 0.04), slatMat);
    slat.position.set(i * 0.16, floorY + 1.85, -6.2);
    group.add(slat);
  }

  // Ultra-clean suspended linear LED perimeter luminaire
  buildOverheadCanopyLamp(group, table.playLength * 0.84, table.playWidth * 0.62, 1.48, 'studio');
}

function buildOverheadCanopyLamp(
  group: THREE.Group,
  lenX: number,
  widZ: number,
  heightY: number,
  style: 'arena' | 'studio'
): void {
  const lampGroup = new THREE.Group();
  lampGroup.position.y = heightY;

  const housingMat = new THREE.MeshStandardMaterial({
    color: style === 'arena' ? 0x14171c : 0x1d2128,
    roughness: 0.35,
    metalness: 0.6,
  });
  const housing = new THREE.Mesh(new THREE.BoxGeometry(lenX, 0.09, widZ), housingMat);
  lampGroup.add(housing);

  // Frosted glowing LED diffuser underside
  const diffuser = new THREE.Mesh(
    new THREE.PlaneGeometry(lenX - 0.1, widZ - 0.1),
    new THREE.MeshBasicMaterial({ color: 0xf6faff })
  );
  diffuser.rotation.x = Math.PI / 2;
  diffuser.position.y = -0.046;
  lampGroup.add(diffuser);

  // Suspension steel cables up to ceiling
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x66707d, metalness: 0.8 });
  for (const sx of [-lenX * 0.38, lenX * 0.38]) {
    for (const sz of [-widZ * 0.36, widZ * 0.36]) {
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.8, 8), cableMat);
      cable.position.set(sx, 0.94, sz);
      lampGroup.add(cable);
    }
  }

  group.add(lampGroup);
}

function buildClassicBrassChandelier(
  group: THREE.Group,
  spanX: number,
  heightY: number
): void {
  const chand = new THREE.Group();
  chand.position.y = heightY;

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a84f,
    roughness: 0.25,
    metalness: 0.88,
  });
  const shadeMat = new THREE.MeshPhysicalMaterial({
    color: 0x146b38,
    roughness: 0.18,
    metalness: 0.05,
    clearcoat: 0.9,
    side: THREE.DoubleSide,
  });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });

  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, spanX, 14), brassMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 0.22;
  chand.add(bar);

  const numShades = spanX > 2.2 ? 4 : 3;
  for (let i = 0; i < numShades; i++) {
    const x = -spanX * 0.42 + (i / (numShades - 1)) * (spanX * 0.84);
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.18, 24, 1, true),
      shadeMat
    );
    shade.position.set(x, 0.06, 0);
    chand.add(shade);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.12, 10), brassMat);
    stem.position.set(x, 0.18, 0);
    chand.add(stem);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 10), bulbMat);
    bulb.position.set(x, 0.02, 0);
    chand.add(bulb);
  }

  for (const sx of [-spanX * 0.34, spanX * 0.34]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.6, 10), brassMat);
    rod.position.set(sx, 1.02, 0);
    chand.add(rod);
  }

  group.add(chand);
}
