import * as THREE from 'three';
import { HallThemeId, TableBlueprint } from '../core/types';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * Builds one of 3 atmospheric, richly illuminated 3D billiard hall venues around the table.
 * Tags the suspended overhead luminaire with `name = 'OverheadLuminaireGroup'` so
 * top-down 2D tactical camera (`俯视全景 T`) hides it automatically without blocking the table!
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

export function buildEnvironmentProbeScene(theme: HallThemeId): THREE.Scene {
  const probeScene = new THREE.Scene();
  probeScene.background = new THREE.Color(
    theme === 'crucible_arena' ? 0x121926 : theme === 'classic_club' ? 0x2a1d15 : 0x272c35
  );

  const panelMat = new THREE.MeshBasicMaterial({
    color: theme === 'classic_club' ? 0xfff4df : 0xf8fcff,
  });
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.08), panelMat);
    p.rotation.x = Math.PI / 2;
    p.position.set((i - 1) * 0.96, 1.45, 0);
    probeScene.add(p);
  }

  const wallColor =
    theme === 'crucible_arena' ? 0x243652 : theme === 'classic_club' ? 0x5c3b24 : 0x454e59;
  const sideMat = new THREE.MeshBasicMaterial({ color: wallColor });
  for (const sz of [-4.5, 4.5]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.2), sideMat);
    w.position.set(0, 0.5, sz);
    w.lookAt(0, 0.5, 0);
    probeScene.add(w);
  }

  const groundBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4),
    new THREE.MeshBasicMaterial({ color: 0x133822 })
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
  // 1. Royal Navy/Crimson Crucible Championship Carpet + Stage Border
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 14),
    new THREE.MeshStandardMaterial({ color: 0x1c2536, roughness: 0.88 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  const innerCarpet = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 3.1, table.playWidth + 2.9),
    new THREE.MeshStandardMaterial({ color: 0x461923, roughness: 0.9 })
  );
  innerCarpet.rotation.x = -Math.PI / 2;
  innerCarpet.position.y = floorY + 0.002;
  innerCarpet.receiveShadow = true;
  group.add(innerCarpet);

  // 2. Illuminated Arena Perimeter Barriers + Glowing LED Sponsor Strip
  const boardHalfX = table.playLength * 0.5 + 2.65;
  const boardHalfZ = table.playWidth * 0.5 + 2.55;
  const boardH = 0.86;
  const boardMat = new THREE.MeshStandardMaterial({
    color: 0x182334,
    roughness: 0.42,
    metalness: 0.18,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd9b154,
    roughness: 0.25,
    metalness: 0.85,
  });
  const ledStripMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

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

    const trim = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.02, 0.03, 0.11), goldTrimMat);
    trim.position.set(s.x, floorY + boardH + 0.015, s.z);
    trim.rotation.y = s.ry;
    group.add(trim);

    const led = new THREE.Mesh(new THREE.BoxGeometry(s.w - 0.3, 0.018, 0.112), ledStripMat);
    led.position.set(s.x, floorY + 0.14, s.z);
    led.rotation.y = s.ry;
    group.add(led);
  }

  // 3. Tiered Arena Seating Risers & Stage Architecture (visible above the barrier!)
  const tierMat = new THREE.MeshStandardMaterial({ color: 0x1c283b, roughness: 0.82 });
  const seatAccentMat = new THREE.MeshStandardMaterial({ color: 0x2c3e5a, roughness: 0.7 });
  for (let tier = 0; tier < 3; tier++) {
    const distZ = boardHalfZ + 0.65 + tier * 0.85;
    const h = 0.45 + tier * 0.42;
    for (const szSign of [-1, 1]) {
      const riser = new THREE.Mesh(new THREE.BoxGeometry(13.5, h, 0.72), tierMat);
      riser.position.set(0, floorY + h * 0.5, szSign * distZ);
      group.add(riser);

      const backrest = new THREE.Mesh(new THREE.BoxGeometry(12.8, 0.22, 0.12), seatAccentMat);
      backrest.position.set(0, floorY + h + 0.11, szSign * (distZ + 0.22));
      group.add(backrest);
    }
  }

  // Player Corner Leather Armchairs & Side Drink Table inside the Arena
  const leatherMat = new THREE.MeshStandardMaterial({ color: 0x261c1a, roughness: 0.52 });
  for (const sxSign of [-1, 1]) {
    const chair = new THREE.Group();
    chair.position.set(sxSign * 1.4, floorY, -boardHalfZ + 0.45);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.56), leatherMat);
    seat.position.y = 0.21;
    chair.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.56, 0.12), leatherMat);
    back.position.set(0, 0.66, -0.22);
    chair.add(back);
    group.add(chair);
  }

  // Arena Backdrop Enclosure + Stage Wash Accent Lights
  const outerBox = new THREE.Mesh(
    new THREE.BoxGeometry(16, 5.2, 14.5),
    new THREE.MeshStandardMaterial({
      color: 0x172131,
      roughness: 0.9,
      side: THREE.BackSide,
    })
  );
  outerBox.position.y = floorY + 2.6;
  group.add(outerBox);

  // Arena perimeter stage wash lights so walls & tiered seating have clear broadcast atmosphere!
  for (const [lx, lz] of [
    [-4.2, -3.6],
    [4.2, -3.6],
    [-4.2, 3.6],
    [4.2, 3.6],
  ]) {
    const wash = new THREE.PointLight(0x8bb8f8, 3.2, 12.0, 1.2);
    wash.position.set(lx, 2.2, lz);
    group.add(wash);
  }

  buildOverheadCanopyLamp(group, table.playLength * 0.82, table.playWidth * 0.66, 1.54, 'arena');
}

function buildClassicWalnutClub(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const walnutTex = ProceduralTextureFactory.getWoodOrCarbonTexture('walnut');
  walnutTex.repeat.set(6, 6);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(15, 13),
    new THREE.MeshStandardMaterial({
      map: walnutTex,
      color: 0x8a5d3d,
      roughness: 0.5,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 1.5, table.playWidth + 1.5),
    new THREE.MeshStandardMaterial({ color: 0x4a1f20, roughness: 0.92 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = floorY + 0.003;
  rug.receiveShadow = true;
  group.add(rug);

  const roomW = 14.4;
  const roomD = 12.2;
  const roomH = 4.0;
  // Warm heritage olive-cream plaster walls (visibly warm and inviting!)
  const plasterBox = new THREE.Mesh(
    new THREE.BoxGeometry(roomW, roomH, roomD),
    new THREE.MeshStandardMaterial({
      color: 0x4b4137,
      roughness: 0.86,
      side: THREE.BackSide,
    })
  );
  plasterBox.position.y = floorY + roomH * 0.5;
  group.add(plasterBox);

  const dadoMat = new THREE.MeshStandardMaterial({
    map: walnutTex,
    color: 0x6b442a,
    roughness: 0.42,
  });
  for (const sz of [-roomD * 0.5 + 0.04, roomD * 0.5 - 0.04]) {
    const dado = new THREE.Mesh(new THREE.BoxGeometry(roomW, 1.2, 0.06), dadoMat);
    dado.position.set(0, floorY + 0.6, sz);
    group.add(dado);
  }
  for (const sx of [-roomW * 0.5 + 0.04, roomW * 0.5 - 0.04]) {
    const dado = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.2, roomD), dadoMat);
    dado.position.set(sx, floorY + 0.6, 0);
    group.add(dado);
  }

  // Warm Brass Wall Sconces + Real PointLights illuminating the club walls & cue rack!
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd8ae52,
    metalness: 0.86,
    roughness: 0.25,
  });
  const sconceGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe8ba });
  for (const sx of [-3.2, 0, 3.2]) {
    for (const szSign of [-1, 1]) {
      const wz = szSign * (roomD * 0.5 - 0.14);
      const sconce = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.06, 0.22, 12), sconceGlowMat);
      sconce.position.set(sx, floorY + 2.25, wz);
      group.add(sconce);

      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.14), brassMat);
      bracket.position.set(sx, floorY + 2.12, wz);
      group.add(bracket);
    }
  }

  for (const [lx, lz] of [
    [-3.0, -4.4],
    [3.0, -4.4],
    [-3.0, 4.4],
    [3.0, 4.4],
  ]) {
    const clubLight = new THREE.PointLight(0xffdfb0, 4.2, 12.5, 1.15);
    clubLight.position.set(lx, 2.05, lz);
    group.add(clubLight);
  }

  // Wall-mounted Wooden Cue Rack with 7 cues on back wall (-Z)
  const rackGroup = new THREE.Group();
  rackGroup.position.set(-1.7, floorY + 1.5, -roomD * 0.5 + 0.1);
  rackGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.6, 0.045), dadoMat));
  const ashMat = new THREE.MeshStandardMaterial({ color: 0xe6cb98, roughness: 0.32 });
  const buttMat = new THREE.MeshStandardMaterial({ color: 0x221815, roughness: 0.28 });
  for (let i = 0; i < 7; i++) {
    const cx = (i - 3) * 0.12;
    const cueStick = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.014, 1.44, 10), ashMat);
    cueStick.position.set(cx, 0.02, 0.045);
    rackGroup.add(cueStick);
    const cueButt = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.0155, 0.4, 10), buttMat);
    cueButt.position.set(cx, -0.5, 0.045);
    rackGroup.add(cueButt);
  }
  group.add(rackGroup);

  // Framed Billiard Heritage Art & Scoreboard Plaque on back wall
  const boardGroup = new THREE.Group();
  boardGroup.position.set(1.6, floorY + 1.72, -roomD * 0.5 + 0.09);
  boardGroup.add(new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.72, 0.05), dadoMat));
  const slatePlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(1.08, 0.54),
    new THREE.MeshStandardMaterial({ color: 0x192920, roughness: 0.78 })
  );
  slatePlaque.position.set(0, 0, 0.028);
  boardGroup.add(slatePlaque);
  group.add(boardGroup);

  // Leather Chesterfield Spectator Sofa along side wall (-X)
  const sofa = new THREE.Group();
  sofa.position.set(-roomW * 0.5 + 0.55, floorY, 0);
  const sofaMat = new THREE.MeshStandardMaterial({ color: 0x3d2219, roughness: 0.5 });
  const sofaBase = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.4, 2.4), sofaMat);
  sofaBase.position.y = 0.2;
  sofa.add(sofaBase);
  const sofaBack = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.55, 2.4), sofaMat);
  sofaBack.position.set(-0.28, 0.62, 0);
  sofa.add(sofaBack);
  group.add(sofa);

  // Detailed Neighboring Billiard Table with rails, brass corners, resting balls & pendant lamp!
  const neighborZ = 4.05;
  if (neighborZ > table.playWidth * 0.5 + 2.3) {
    const nGroup = new THREE.Group();
    nGroup.position.set(0, 0, neighborZ);
    const nCloth = new THREE.Mesh(
      new THREE.BoxGeometry(2.36, 0.05, 1.22),
      new THREE.MeshStandardMaterial({ color: 0x1b6d39, roughness: 0.85 })
    );
    nCloth.position.y = -0.015;
    nGroup.add(nCloth);

    // 4 raised wooden rail bars around neighbor table
    for (const sz of [-0.66, 0.66]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.09, 0.11), dadoMat);
      r.position.set(0, 0.02, sz);
      nGroup.add(r);
    }
    for (const sx of [-1.24, 1.24]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 1.42), dadoMat);
      r.position.set(sx, 0.02, 0);
      nGroup.add(r);
    }
    // Resting colorful balls on neighbor table
    const nBallColors = [0xf8f5ec, 0xd62828, 0xf3b71b, 0x1754b8, 0x141518];
    nBallColors.forEach((col, idx) => {
      const nb = new THREE.Mesh(
        new THREE.SphereGeometry(0.028, 14, 12),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.15 })
      );
      nb.position.set(-0.5 + idx * 0.27, 0.038, Math.sin(idx * 1.7) * 0.26);
      nGroup.add(nb);
    });

    const nApron = new THREE.Mesh(new THREE.BoxGeometry(2.44, 0.16, 1.32), dadoMat);
    nApron.position.y = -0.11;
    nGroup.add(nApron);
    for (const lx of [-1.02, 1.02]) {
      for (const lz of [-0.52, 0.52]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.048, 0.62, 12), dadoMat);
        leg.position.set(lx, -0.46, lz);
        nGroup.add(leg);
      }
    }
    group.add(nGroup);
  }

  buildClassicBrassChandelier(group, table.playLength * 0.72, 1.44);
}

function buildModernStudioLoft(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(15, 13),
    new THREE.MeshStandardMaterial({ color: 0x353b44, roughness: 0.64 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(table.playLength + 1.7, table.playWidth + 1.7),
    new THREE.MeshStandardMaterial({ color: 0x232830, roughness: 0.9 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.y = floorY + 0.003;
  rug.receiveShadow = true;
  group.add(rug);

  const roomBox = new THREE.Mesh(
    new THREE.BoxGeometry(14.5, 4.2, 12.5),
    new THREE.MeshStandardMaterial({
      color: 0x323842,
      roughness: 0.85,
      side: THREE.BackSide,
    })
  );
  roomBox.position.y = floorY + 2.1;
  group.add(roomBox);

  // Warm illuminated architectural oak acoustic slat accent wall on -Z
  const slatMat = new THREE.MeshStandardMaterial({ color: 0xa47850, roughness: 0.45 });
  for (let i = -22; i <= 22; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.065, 3.7, 0.045), slatMat);
    slat.position.set(i * 0.16, floorY + 1.9, -6.18);
    group.add(slat);
  }

  // Frosted Architectural Skylight / Studio Window Panel on +X wall
  const windowFrame = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 2.4),
    new THREE.MeshBasicMaterial({ color: 0xdce8f5 })
  );
  windowFrame.rotation.y = -Math.PI / 2;
  windowFrame.position.set(7.21, floorY + 2.1, 0);
  group.add(windowFrame);

  for (const [lx, lz] of [
    [-3.2, -4.2],
    [3.2, -4.2],
    [4.6, 0.0],
    [0.0, 4.2],
  ]) {
    const loftLight = new THREE.PointLight(0xf3f6ff, 3.6, 13.0, 1.15);
    loftLight.position.set(lx, 2.2, lz);
    group.add(loftLight);
  }

  buildOverheadCanopyLamp(group, table.playLength * 0.84, table.playWidth * 0.62, 1.5, 'studio');
}

function buildOverheadCanopyLamp(
  group: THREE.Group,
  lenX: number,
  widZ: number,
  heightY: number,
  style: 'arena' | 'studio'
): void {
  const lampGroup = new THREE.Group();
  lampGroup.name = 'OverheadLuminaireGroup';
  lampGroup.position.y = heightY;

  const housingMat = new THREE.MeshStandardMaterial({
    color: style === 'arena' ? 0x161b22 : 0x222730,
    roughness: 0.35,
    metalness: 0.6,
  });
  lampGroup.add(new THREE.Mesh(new THREE.BoxGeometry(lenX, 0.09, widZ), housingMat));

  const diffuser = new THREE.Mesh(
    new THREE.PlaneGeometry(lenX - 0.1, widZ - 0.1),
    new THREE.MeshBasicMaterial({ color: 0xf7fbff })
  );
  diffuser.rotation.x = Math.PI / 2;
  diffuser.position.y = -0.046;
  lampGroup.add(diffuser);

  const cableMat = new THREE.MeshStandardMaterial({ color: 0x6d7785, metalness: 0.8 });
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
  chand.name = 'OverheadLuminaireGroup';
  chand.position.y = heightY;

  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd6ac52,
    roughness: 0.24,
    metalness: 0.88,
  });
  const shadeMat = new THREE.MeshPhysicalMaterial({
    color: 0x16743d,
    roughness: 0.18,
    metalness: 0.05,
    clearcoat: 0.9,
    side: THREE.DoubleSide,
  });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xfff2d8 });

  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, spanX, 14), brassMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 0.22;
  chand.add(bar);

  const numShades = spanX > 2.2 ? 4 : 3;
  for (let i = 0; i < numShades; i++) {
    const x = -spanX * 0.42 + (i / (numShades - 1)) * (spanX * 0.84);
    const shade = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.18, 24, 1, true), shadeMat);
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
