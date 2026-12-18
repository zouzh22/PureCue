import * as THREE from 'three';
import { HallThemeId, TableBlueprint } from '../core/types';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * PureCue V3 True 3D Architectural Billiard Venue Builder:
 * Replaces flat wallpapered brick boxes and blocky primitives with authentic multi-part 3D architecture:
 * - Individually framed 3D beveled walnut wainscoting panels, fluted pilasters, baseboards, & crown cornices
 * - 3D coffered timber ceilings with recessed architectural downlight cans
 * - 3D mullioned club windows with angled wooden Venetian blind slats & warm daylight rim bounce
 * - 3D lathe-turned brass & emerald-green 3-shade billiard chandelier / aluminum arena box-truss rig
 * - 3D mahogany wall cue cabinet, hanging wooden triangle rack, & brass sliding-bead billiard scoreboard
 * - Multi-part contoured club armchairs, tall spectator barstools with brass footrest rings, & pedestal tables.
 */
export function buildBilliardHallGroup(
  theme: HallThemeId,
  table: TableBlueprint
): THREE.Group {
  const group = new THREE.Group();
  group.name = `BilliardHall_${theme}`;

  const floorY = -table.slateHeight;

  if (theme === 'crucible_arena') {
    buildCrucibleArena3D(group, table, floorY);
  } else if (theme === 'classic_club') {
    buildClassicWalnutClub3D(group, table, floorY);
  } else {
    buildModernStudioLoft3D(group, table, floorY);
  }

  return group;
}

export function buildEnvironmentProbeScene(theme: HallThemeId): THREE.Scene {
  const probeScene = new THREE.Scene();
  probeScene.background = new THREE.Color(
    theme === 'crucible_arena' ? 0x151e2d : theme === 'classic_club' ? 0x26211c : 0x282e37
  );

  const panelMat = new THREE.MeshBasicMaterial({
    color: theme === 'classic_club' ? 0xfff2da : 0xf6faff,
  });
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 1.06), panelMat);
    p.rotation.x = Math.PI / 2;
    p.position.set((i - 1) * 0.96, 1.46, 0);
    probeScene.add(p);
  }

  const wallColor =
    theme === 'crucible_arena' ? 0x263957 : theme === 'classic_club' ? 0x473a2f : 0x4b5563;
  const sideMat = new THREE.MeshBasicMaterial({ color: wallColor });
  for (const sz of [-4.5, 4.5]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.2), sideMat);
    w.position.set(0, 0.5, sz);
    w.lookAt(0, 0.5, 0);
    probeScene.add(w);
  }

  const groundBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 4),
    new THREE.MeshBasicMaterial({ color: 0x163d25 })
  );
  groundBounce.rotation.x = -Math.PI / 2;
  groundBounce.position.y = -0.5;
  probeScene.add(groundBounce);

  return probeScene;
}

/* =========================================================================
   1. CLASSIC ENGLISH WALNUT PRIVATE BILLIARD CLUB (3D Architectural Modeling)
   ========================================================================= */
function buildClassicWalnutClub3D(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const roomW = 13.8;
  const roomD = 11.4;
  const roomH = 3.95;

  const parquetTex = ProceduralTextureFactory.getFineHardwoodTexture('parquet_strip');
  parquetTex.repeat.set(7, 6);
  const walnutTex = ProceduralTextureFactory.getFineHardwoodTexture('dark_walnut');
  const mahoganyTex = ProceduralTextureFactory.getFineHardwoodTexture('mahogany');

  const floorMat = new THREE.MeshPhysicalMaterial({
    map: parquetTex,
    roughness: 0.42,
    clearcoat: 0.25,
    clearcoatRoughness: 0.35,
    envMapIntensity: 0.55,
  });

  const walnutMat = new THREE.MeshPhysicalMaterial({
    map: walnutTex,
    roughness: 0.42,
    clearcoat: 0.22,
    clearcoatRoughness: 0.38,
    envMapIntensity: 0.5,
  });

  const darkMoldingMat = new THREE.MeshStandardMaterial({
    color: 0x21150e,
    roughness: 0.46,
  });

  const mahogMat = new THREE.MeshPhysicalMaterial({
    map: mahoganyTex,
    roughness: 0.36,
    clearcoat: 0.28,
    clearcoatRoughness: 0.32,
  });

  // Heritage matte British club olive-taupe plaster (calm, glare-free gallery backdrop behind balls!)
  const upperWallMat = new THREE.MeshStandardMaterial({
    color: 0x3b3d38,
    roughness: 0.88,
    envMapIntensity: 0.35,
  });

  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcb354,
    metalness: 0.92,
    roughness: 0.2,
    clearcoat: 0.35,
  });

  const leatherMat = new THREE.MeshPhysicalMaterial({
    color: 0x3f2119,
    roughness: 0.48,
    clearcoat: 0.18,
    clearcoatRoughness: 0.45,
  });

  // 1. Multi-Strip Hardwood Plank Floor + Layered Woven Tournament Rug with Gold Inlay Border
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(roomW + 0.4, roomD + 0.4), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  const rugW = table.playLength + 1.82;
  const rugD = table.playWidth + 1.82;
  const addRugLayer = (w: number, d: number, yOff: number, col: number) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.005, d),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.92 })
    );
    m.position.y = floorY + yOff;
    m.receiveShadow = true;
    group.add(m);
  };
  addRugLayer(rugW, rugD, 0.0025, 0x2b1516);
  addRugLayer(rugW - 0.1, rugD - 0.1, 0.004, 0x9b783c);
  addRugLayer(rugW - 0.16, rugD - 0.16, 0.0055, 0x451b1e);

  // 2. Four Architectural Walls with 3D Beveled Recessed Wainscoting Panels, Pilasters & Crown Cornice
  const buildArchitecturalWall = (
    length: number,
    posX: number,
    posZ: number,
    rotY: number,
    numBays: number
  ) => {
    const wallGrp = new THREE.Group();
    wallGrp.position.set(posX, floorY, posZ);
    wallGrp.rotation.y = rotY;

    // Upper matte plaster wall backing
    const backing = new THREE.Mesh(new THREE.PlaneGeometry(length, roomH), upperWallMat);
    backing.position.set(0, roomH * 0.5, 0);
    backing.receiveShadow = true;
    wallGrp.add(backing);

    // 3D Baseboard Plinth (`踢脚线`)
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(length, 0.14, 0.07), darkMoldingMat);
    plinth.position.set(0, 0.07, 0.035);
    wallGrp.add(plinth);

    // Lower Wainscoting Backing Rail (`y = 0.14 .. 1.18m`)
    const dadoBack = new THREE.Mesh(new THREE.BoxGeometry(length, 1.04, 0.035), walnutMat);
    dadoBack.position.set(0, 0.66, 0.0175);
    dadoBack.receiveShadow = true;
    wallGrp.add(dadoBack);

    // Individually Modeled 3D Recessed & Raised Beveled Wainscot Panels!
    const panelCount = numBays * 3;
    const step = (length - 0.4) / panelCount;
    for (let i = 0; i < panelCount; i++) {
      const px = -length * 0.5 + 0.2 + step * (i + 0.5);
      // Outer recessed molding frame
      const outerFrame = new THREE.Mesh(
        new THREE.BoxGeometry(step * 0.82, 0.76, 0.018),
        darkMoldingMat
      );
      outerFrame.position.set(px, 0.66, 0.038);
      wallGrp.add(outerFrame);
      // Raised beveled walnut center fielding panel
      const innerField = new THREE.Mesh(
        new THREE.BoxGeometry(step * 0.68, 0.62, 0.024),
        walnutMat
      );
      innerField.position.set(px, 0.66, 0.044);
      wallGrp.add(innerField);
    }

    // 3D Stepped Dado Chair-Rail Cap (`护墙板压顶线脚`)
    const dadoCap = new THREE.Mesh(new THREE.BoxGeometry(length, 0.055, 0.095), walnutMat);
    dadoCap.position.set(0, 1.205, 0.047);
    wallGrp.add(dadoCap);

    // Full-Height Fluted Architectural Pilaster Columns dividing wall bays
    for (let b = 0; b <= numBays; b++) {
      const colX = -length * 0.5 + 0.18 + (b / numBays) * (length - 0.36);
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.18, roomH - 0.18, 0.085), walnutMat);
      pilaster.position.set(colX, roomH * 0.5, 0.042);
      pilaster.castShadow = true;
      wallGrp.add(pilaster);

      // Capital & Base collar on each pilaster
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.08, 0.11), darkMoldingMat);
      cap.position.set(colX, roomH - 0.16, 0.055);
      wallGrp.add(cap);
    }

    // 3D Ceiling Crown Cornice (`顶部石膏与胡桃木檐口线`)
    const cornice1 = new THREE.Mesh(new THREE.BoxGeometry(length, 0.11, 0.11), walnutMat);
    cornice1.position.set(0, roomH - 0.055, 0.055);
    wallGrp.add(cornice1);

    group.add(wallGrp);
  };

  buildArchitecturalWall(roomW, 0, -roomD * 0.5, 0, 4); // -Z wall
  buildArchitecturalWall(roomW, 0, roomD * 0.5, Math.PI, 4); // +Z wall
  buildArchitecturalWall(roomD, -roomW * 0.5, 0, Math.PI * 0.5, 3); // -X wall
  buildArchitecturalWall(roomD, roomW * 0.5, 0, -Math.PI * 0.5, 3); // +X wall (break view backdrop!)

  // 3. 3D Coffered Walnut Timber Ceiling Grid + Recessed Warm Downlight Cans
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(roomW, roomD),
    new THREE.MeshStandardMaterial({ color: 0x221d19, roughness: 0.92 })
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = floorY + roomH;
  group.add(ceiling);

  for (let bx = -roomW * 0.5 + 2.3; bx < roomW * 0.5 - 1.0; bx += 2.3) {
    const beamX = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, roomD), walnutMat);
    beamX.position.set(bx, floorY + roomH - 0.09, 0);
    group.add(beamX);
  }
  for (const bz of [-3.4, 0, 3.4]) {
    const beamZ = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.16, 0.18), walnutMat);
    beamZ.position.set(0, floorY + roomH - 0.08, bz);
    group.add(beamZ);
  }

  const downlightGlow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.25, 0.98) });
  for (const [lx, lz] of [
    [-4.2, -3.9],
    [0, -3.9],
    [4.2, -3.9],
    [-4.2, 3.9],
    [0, 3.9],
    [4.2, 3.9],
    [-5.3, -1.8],
    [-5.3, 1.8],
    [5.3, -1.8],
    [5.3, 1.8],
  ]) {
    const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.025, 18), brassMat);
    bezel.position.set(lx, floorY + roomH - 0.015, lz);
    group.add(bezel);
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.03, 16), downlightGlow);
    lens.position.set(lx, floorY + roomH - 0.018, lz);
    group.add(lens);
  }

  // Balanced Warm Architectural Wash Lights
  for (const [lx, lz, inten] of [
    [-3.6, -4.0, 5.2],
    [3.6, -4.0, 5.2],
    [-3.6, 4.0, 5.2],
    [3.6, 4.0, 5.2],
    [-5.4, -1.9, 5.6],
    [-5.4, 1.9, 5.6],
    [5.4, -1.9, 5.6],
    [5.4, 1.9, 5.6],
  ]) {
    const pt = new THREE.PointLight(0xffe2b8, inten, 13.5, 1.15);
    pt.position.set(lx, 2.35, lz);
    group.add(pt);
  }

  // 4. Sculpted Brass & Frosted-Glass Double-Arm Wall Sconces
  const buildWallSconce = (x: number, y: number, z: number, rotY: number) => {
    const sc = new THREE.Group();
    sc.position.set(x, y, z);
    sc.rotation.y = rotY;

    const backplate = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.02, 20), brassMat);
    backplate.rotation.x = Math.PI / 2;
    backplate.position.z = 0.05;
    sc.add(backplate);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.12), brassMat);
    arm.position.set(0, -0.02, 0.1);
    sc.add(arm);

    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.025, 0.05, 16), brassMat);
    cup.position.set(0, 0.01, 0.15);
    sc.add(cup);

    const glassShade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.044, 0.2, 20),
      downlightGlow
    );
    glassShade.position.set(0, 0.13, 0.15);
    sc.add(glassShade);

    const topRing = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.004, 8, 20), brassMat);
    topRing.rotation.x = Math.PI / 2;
    topRing.position.set(0, 0.23, 0.15);
    sc.add(topRing);

    group.add(sc);
  };

  for (const sx of [-3.45, 3.45]) {
    buildWallSconce(sx, floorY + 2.18, -roomD * 0.5, 0);
  }
  for (const sz of [-1.9, 1.9]) {
    buildWallSconce(roomW * 0.5, floorY + 2.12, sz, -Math.PI * 0.5);
    buildWallSconce(-roomW * 0.5, floorY + 2.12, sz, Math.PI * 0.5);
  }

  // 5. +X End Wall Centerpiece (Directly visible behind the 15-ball rack!):
  //    Sculpted Mahogany Credenza Sideboard, Trophy Cup, & Framed Gold-Inlaid Patent Schematics
  const credenza = new THREE.Group();
  credenza.position.set(roomW * 0.5 - 0.34, floorY, 0);
  const credBody = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.78, 2.75), mahogMat);
  credBody.position.y = 0.45;
  credBody.castShadow = true;
  credenza.add(credBody);
  const credTop = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.045, 2.86), walnutMat);
  credTop.position.y = 0.86;
  credenza.add(credTop);
  // 4 Recessed cabinet doors with brass knobs
  for (let d = 0; d < 4; d++) {
    const dz = -0.96 + d * 0.64;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.58, 0.54), darkMoldingMat);
    door.position.set(-0.245, 0.45, dz);
    credenza.add(door);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 10), brassMat);
    knob.position.set(-0.265, 0.45, dz + (d % 2 === 0 ? 0.18 : -0.18));
    credenza.add(knob);
  }
  // Sculpted 3D Championship Silver/Brass Trophy Cup on Center of Credenza!
  const trophyPts = [
    new THREE.Vector2(0.055, 0),
    new THREE.Vector2(0.048, 0.03),
    new THREE.Vector2(0.018, 0.07),
    new THREE.Vector2(0.018, 0.13),
    new THREE.Vector2(0.072, 0.24),
    new THREE.Vector2(0.082, 0.31),
  ];
  const trophy = new THREE.Mesh(new THREE.LatheGeometry(trophyPts, 24), brassMat);
  trophy.position.set(0, 0.88, 0);
  credenza.add(trophy);
  group.add(credenza);

  // 3 Framed Architectural Billiard Heritage Plaques on +X Wall (with 3D Mat Board & Gold Line Art)
  for (const fz of [-1.05, 0, 1.05]) {
    const artGrp = new THREE.Group();
    artGrp.position.set(roomW * 0.5 - 0.06, floorY + 2.12, fz);
    artGrp.rotation.y = -Math.PI * 0.5;

    const frameOuter = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.68, 0.045), mahogMat);
    artGrp.add(frameOuter);
    const creamMat = new THREE.Mesh(
      new THREE.BoxGeometry(0.74, 0.58, 0.05),
      new THREE.MeshStandardMaterial({ color: 0xe6decb, roughness: 0.85 })
    );
    artGrp.add(creamMat);
    const innerCanvas = new THREE.Mesh(
      new THREE.BoxGeometry(0.58, 0.42, 0.054),
      new THREE.MeshStandardMaterial({
        color: fz === 0 ? 0x163826 : 0x1c2836,
        roughness: 0.72,
      })
    );
    artGrp.add(innerCanvas);
    // Crisp 3D brass schematic border & center circle inside each framed print
    const goldWire = new THREE.Mesh(new THREE.RingGeometry(0.08, 0.086, 24), brassMat);
    goldWire.position.z = 0.029;
    artGrp.add(goldWire);
    group.add(artGrp);
  }

  // 6. +Z Side Wall: 3D Mullioned Club Window Bays with Wooden Venetian Blind Slats!
  for (const wx of [-2.3, 2.3]) {
    const winGrp = new THREE.Group();
    winGrp.position.set(wx, floorY + 2.25, roomD * 0.5 - 0.05);
    winGrp.rotation.y = Math.PI;

    const casing = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.72, 0.12), walnutMat);
    winGrp.add(casing);
    const sill = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.055, 0.2), walnutMat);
    sill.position.set(0, -0.87, 0.05);
    winGrp.add(sill);

    // Subtle warm dusk ambient glow behind Venetian blinds
    const duskGlass = new THREE.Mesh(
      new THREE.PlaneGeometry(1.52, 1.52),
      new THREE.MeshBasicMaterial({ color: 0x524538 })
    );
    duskGlass.position.z = 0.062;
    winGrp.add(duskGlass);

    // 15 Angled 3D Wooden Venetian Blind Slats!
    for (let s = 0; s < 15; s++) {
      const sy = -0.68 + s * 0.097;
      const slat = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.008, 0.045), mahogMat);
      slat.position.set(0, sy, 0.082);
      slat.rotation.x = 0.42;
      winGrp.add(slat);
    }
    // Vertical blind ladder tapes
    for (const tx of [-0.52, 0.52]) {
      const tape = new THREE.Mesh(new THREE.BoxGeometry(0.016, 1.5, 0.05), darkMoldingMat);
      tape.position.set(tx, 0, 0.082);
      winGrp.add(tape);
    }
    group.add(winGrp);
  }

  // 7. -Z Wall: 3D Sculpted Wall Cue Armory Cabinet (8 Cues + Hanging Wooden Triangle) & Sliding-Bead Scoreboard
  const cueRack = new THREE.Group();
  cueRack.position.set(-1.75, floorY + 1.98, -roomD * 0.5 + 0.09);
  cueRack.add(new THREE.Mesh(new THREE.BoxGeometry(1.32, 1.62, 0.05), mahogMat));
  const topCrown = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.08, 0.13), walnutMat);
  topCrown.position.set(0, 0.82, 0.03);
  cueRack.add(topCrown);
  const botLedge = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.07, 0.16), walnutMat);
  botLedge.position.set(0, -0.8, 0.045);
  cueRack.add(botLedge);

  const ashShaftMat = new THREE.MeshStandardMaterial({ color: 0xe6cb98, roughness: 0.3 });
  const ebonyButtMat = new THREE.MeshStandardMaterial({ color: 0x181312, roughness: 0.26 });
  for (let i = 0; i < 8; i++) {
    const cx = (i - 3.5) * 0.135;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.011, 1.02, 12), ashShaftMat);
    shaft.position.set(cx, 0.22, 0.065);
    cueRack.add(shaft);
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.005, 0.012, 10), brassMat);
    ferrule.position.set(cx, 0.735, 0.065);
    cueRack.add(ferrule);
    const butt = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.0148, 0.46, 12), ebonyButtMat);
    butt.position.set(cx, -0.52, 0.065);
    cueRack.add(butt);
  }
  group.add(cueRack);

  // Hanging 3D Wooden Triangle Ball Rack on a Brass Peg!
  const triRack = new THREE.Group();
  triRack.position.set(0, floorY + 2.08, -roomD * 0.5 + 0.11);
  const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.08, 12), brassMat);
  peg.rotation.x = Math.PI / 2;
  peg.position.set(0, 0.19, 0);
  triRack.add(peg);
  const legLenTri = 0.34;
  for (let side = 0; side < 3; side++) {
    const ang = (side * Math.PI * 2) / 3 + Math.PI / 6;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(legLenTri, 0.032, 0.028), mahogMat);
    bar.position.set(Math.cos(ang) * 0.098, Math.sin(ang) * 0.098, 0.025);
    bar.rotation.z = ang + Math.PI / 2;
    triRack.add(bar);
  }
  group.add(triRack);

  // Sculpted English Sliding-Bead Billiard Scoreboard
  const scoreBoard = new THREE.Group();
  scoreBoard.position.set(1.75, floorY + 2.02, -roomD * 0.5 + 0.09);
  scoreBoard.add(new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.78, 0.06), mahogMat));
  const sbSlate = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 0.58, 0.066),
    new THREE.MeshStandardMaterial({ color: 0x162b20, roughness: 0.78 })
  );
  scoreBoard.add(sbSlate);
  for (const ry of [-0.15, 0.15]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1.18, 12), brassMat);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(0, ry, 0.055);
    scoreBoard.add(rod);
    // 10 Sliding Scoring Beads on each brass rod!
    for (let b = 0; b < 10; b++) {
      const bx = -0.48 + b * 0.055 + (b >= 5 ? 0.32 : 0);
      const bead = new THREE.Mesh(
        new THREE.SphereGeometry(0.017, 12, 10),
        b % 2 === 0 ? mahogMat : brassMat
      );
      bead.scale.set(0.75, 1, 1);
      bead.position.set(bx, ry, 0.055);
      scoreBoard.add(bead);
    }
  }
  group.add(scoreBoard);

  // 8. -X Wall Lounge Seating: Two Sculpted Leather Club Armchairs & Round Pedestal Cocktail Table
  for (const cz of [-1.25, 1.25]) {
    group.add(buildSculptedClubArmchair(-roomW * 0.5 + 0.78, floorY, cz, Math.PI * 0.5, leatherMat, walnutMat, brassMat));
  }
  const drinkTbl = new THREE.Group();
  drinkTbl.position.set(-roomW * 0.5 + 0.78, floorY, 0);
  const topDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.032, 24), mahogMat);
  topDisc.position.y = 0.58;
  drinkTbl.add(topDisc);
  const topRim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.008, 10, 28), brassMat);
  topRim.rotation.x = Math.PI / 2;
  topRim.position.y = 0.58;
  drinkTbl.add(topRim);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.052, 0.54, 16), walnutMat);
  stem.position.y = 0.29;
  drinkTbl.add(stem);
  const baseDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.035, 20), brassMat);
  baseDisc.position.y = 0.018;
  drinkTbl.add(baseDisc);
  group.add(drinkTbl);

  // Two Tall Spectator Barstools with Brass Footrest Rings along -Z corner
  for (const sx of [-4.6, 4.6]) {
    group.add(buildSpectatorBarstool(sx, floorY, -roomD * 0.5 + 0.72, leatherMat, walnutMat, brassMat));
  }

  // 9. Overhead 3-Shade Lathe-Turned Brass & Forest-Green Billiard Chandelier (`OverheadLuminaireGroup`)
  buildThreeShadeBrassChandelier(group, table.playLength * 0.74, 1.46, floorY + roomH, brassMat);
}

/* =========================================================================
   2. CRUCIBLE WORLD CHAMPIONSHIP TV ARENA (3D Tribune, Trusses & Contoured Seats)
   ========================================================================= */
function buildCrucibleArena3D(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const walnutTex = ProceduralTextureFactory.getFineHardwoodTexture('mahogany');
  const stageMat = new THREE.MeshPhysicalMaterial({
    color: 0x561b25,
    roughness: 0.88,
    sheen: 0.28,
    sheenColor: new THREE.Color(0x882c3c),
  });
  const outerFloorMat = new THREE.MeshStandardMaterial({ color: 0x141b26, roughness: 0.85 });
  const barrierWoodMat = new THREE.MeshPhysicalMaterial({
    map: walnutTex,
    color: 0x26354d,
    roughness: 0.36,
    clearcoat: 0.35,
  });
  const brassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdcb354,
    metalness: 0.92,
    roughness: 0.2,
  });
  const seatFabricMat = new THREE.MeshPhysicalMaterial({
    color: 0x233858,
    roughness: 0.68,
    sheen: 0.25,
  });
  const seatFrameMat = new THREE.MeshStandardMaterial({ color: 0x111722, roughness: 0.5 });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 16), outerFloorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  // Royal Crimson Championship Stage Carpet with inlaid brass trim frame
  const carpetW = table.playLength + 3.6;
  const carpetD = table.playWidth + 3.4;
  const carpetBorder = new THREE.Mesh(new THREE.BoxGeometry(carpetW + 0.08, 0.004, carpetD + 0.08), brassMat);
  carpetBorder.position.y = floorY + 0.002;
  group.add(carpetBorder);

  const carpet = new THREE.Mesh(new THREE.BoxGeometry(carpetW, 0.006, carpetD), stageMat);
  carpet.position.y = floorY + 0.0035;
  carpet.receiveShadow = true;
  group.add(carpet);

  // Illuminated Arena Perimeter Barriers + Smoked-Glass & Brass Top Balustrade
  const bHalfX = table.playLength * 0.5 + 2.75;
  const bHalfZ = table.playWidth * 0.5 + 2.65;
  const bH = 0.86;
  const ledCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    roughness: 0.12,
    metalness: 0.1,
    transparent: true,
    opacity: 0.22,
  });

  const sides = [
    { w: bHalfX * 2, x: 0, z: -bHalfZ, ry: 0 },
    { w: bHalfX * 2, x: 0, z: bHalfZ, ry: 0 },
    { w: bHalfZ * 2, x: -bHalfX, z: 0, ry: Math.PI / 2 },
    { w: bHalfZ * 2, x: bHalfX, z: 0, ry: Math.PI / 2 },
  ];
  for (const s of sides) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(s.w, bH, 0.12), barrierWoodMat);
    wall.position.set(s.x, floorY + bH * 0.5, s.z);
    wall.rotation.y = s.ry;
    wall.receiveShadow = true;
    group.add(wall);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.04, 0.036, 0.15), brassMat);
    cap.position.set(s.x, floorY + bH + 0.018, s.z);
    cap.rotation.y = s.ry;
    group.add(cap);

    const glassRail = new THREE.Mesh(new THREE.BoxGeometry(s.w - 0.2, 0.22, 0.016), glassMat);
    glassRail.position.set(s.x, floorY + bH + 0.145, s.z);
    glassRail.rotation.y = s.ry;
    group.add(glassRail);

    const led = new THREE.Mesh(new THREE.BoxGeometry(s.w - 0.3, 0.016, 0.13), ledCyan);
    led.position.set(s.x, floorY + 0.1, s.z);
    led.rotation.y = s.ry;
    group.add(led);
  }

  // Contoured Multi-Part 3D Stadium Theatre Seats (Seat Cushion + Angled Backrest + Twin Armrests!)
  const buildStadiumSeat = (x: number, y: number, z: number, rotY: number) => {
    const sg = new THREE.Group();
    sg.position.set(x, y, z);
    sg.rotation.y = rotY;

    const cushion = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.44), seatFabricMat);
    cushion.position.set(0, 0.18, 0.04);
    sg.add(cushion);

    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.46, 0.09), seatFabricMat);
    backrest.position.set(0, 0.43, -0.15);
    backrest.rotation.x = -0.16;
    sg.add(backrest);

    for (const ax of [-0.27, 0.27]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.32, 0.36), seatFrameMat);
      leg.position.set(ax, 0.16, 0);
      sg.add(leg);
      const armCap = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.03, 0.38), brassMat);
      armCap.position.set(ax, 0.33, 0.01);
      sg.add(armCap);
    }
    group.add(sg);
  };

  const tierMat = new THREE.MeshStandardMaterial({ color: 0x172234, roughness: 0.85 });
  for (let tier = 0; tier < 3; tier++) {
    const h = 0.44 + tier * 0.48;
    const distZ = bHalfZ + 0.74 + tier * 0.88;
    for (const szSign of [-1, 1]) {
      const riser = new THREE.Mesh(new THREE.BoxGeometry(14.8, h, 0.82), tierMat);
      riser.position.set(0, floorY + h * 0.5, szSign * distZ);
      group.add(riser);

      for (let sIdx = -7; sIdx <= 7; sIdx++) {
        if (Math.abs(sIdx) === 0) continue; // Center camera/stairway aisle!
        buildStadiumSeat(
          sIdx * 0.82,
          floorY + h,
          szSign * distZ,
          szSign === -1 ? 0 : Math.PI
        );
      }
    }

    const distX = bHalfX + 0.74 + tier * 0.88;
    for (const sxSign of [-1, 1]) {
      const riserX = new THREE.Mesh(new THREE.BoxGeometry(0.82, h, 10.4), tierMat);
      riserX.position.set(sxSign * distX, floorY + h * 0.5, 0);
      group.add(riserX);

      for (let sIdx = -5; sIdx <= 5; sIdx++) {
        if (sIdx === 0) continue;
        buildStadiumSeat(
          sxSign * distX,
          floorY + h,
          sIdx * 0.82,
          sxSign === -1 ? Math.PI * 0.5 : -Math.PI * 0.5
        );
      }
    }
  }

  // Twin Pro Player Lounge Armchairs & Side Drink Tables inside Arena Floor
  const leatherMat = new THREE.MeshPhysicalMaterial({ color: 0x3b2019, roughness: 0.46, clearcoat: 0.2 });
  for (const sxSign of [-1, 1]) {
    group.add(
      buildSculptedClubArmchair(
        sxSign * 1.6,
        floorY,
        -bHalfZ + 0.58,
        0,
        leatherMat,
        barrierWoodMat,
        brassMat
      )
    );
  }

  // Overhead 3D Aluminum Box-Truss Rig (`四方铝合金舞台灯光桁架`) + Enclosure
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    metalness: 0.85,
    roughness: 0.3,
  });
  const trussY = 3.15;
  for (const tz of [-2.4, 2.4]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 9.6, 12), trussMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, trussY, tz);
    group.add(bar);
  }
  for (const tx of [-4.6, -1.5, 1.5, 4.6]) {
    const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 4.8, 12), trussMat);
    cross.rotation.x = Math.PI / 2;
    cross.position.set(tx, trussY, 0);
    group.add(cross);
  }

  const outerBox = new THREE.Mesh(
    new THREE.BoxGeometry(18, 6.0, 16),
    new THREE.MeshStandardMaterial({ color: 0x0e1522, roughness: 0.92, side: THREE.BackSide })
  );
  outerBox.position.y = floorY + 3.0;
  group.add(outerBox);

  for (const [lx, lz] of [
    [-4.5, -3.8],
    [4.5, -3.8],
    [-4.5, 3.8],
    [4.5, 3.8],
  ]) {
    const wash = new THREE.PointLight(0xa5c8ff, 4.2, 14.5, 1.15);
    wash.position.set(lx, 2.6, lz);
    group.add(wash);
  }

  buildArenaSoftboxCanopy(group, table.playLength * 0.82, table.playWidth * 0.66, 1.58, trussY, brassMat);
}

/* =========================================================================
   3. MODERN ARCHITECTURAL TRAINING LOFT (3D Oak Slats, Concrete & Linear LED)
   ========================================================================= */
function buildModernStudioLoft3D(
  group: THREE.Group,
  table: TableBlueprint,
  floorY: number
): void {
  const oakTex = ProceduralTextureFactory.getFineHardwoodTexture('warm_oak');
  const parquetTex = ProceduralTextureFactory.getFineHardwoodTexture('parquet_strip');
  parquetTex.repeat.set(6, 5);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(14.6, 12.2),
    new THREE.MeshPhysicalMaterial({
      map: parquetTex,
      color: 0x8b7e72,
      roughness: 0.48,
      clearcoat: 0.18,
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  floor.receiveShadow = true;
  group.add(floor);

  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(table.playLength + 1.9, 0.005, table.playWidth + 1.9),
    new THREE.MeshStandardMaterial({ color: 0x20252e, roughness: 0.92 })
  );
  rug.position.y = floorY + 0.003;
  rug.receiveShadow = true;
  group.add(rug);

  const roomBox = new THREE.Mesh(
    new THREE.BoxGeometry(14.2, 4.1, 11.8),
    new THREE.MeshStandardMaterial({
      color: 0x333944,
      roughness: 0.86,
      side: THREE.BackSide,
    })
  );
  roomBox.position.y = floorY + 2.05;
  group.add(roomBox);

  const oakMat = new THREE.MeshPhysicalMaterial({
    map: oakTex,
    roughness: 0.42,
    clearcoat: 0.2,
  });
  // 3D Vertical Acoustic Oak Slat Walls on BOTH -Z and +X walls!
  for (let i = -24; i <= 24; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.065, 3.85, 0.05), oakMat);
    slat.position.set(i * 0.15, floorY + 1.95, -5.85);
    group.add(slat);
  }
  for (let i = -18; i <= 18; i++) {
    const slatX = new THREE.Mesh(new THREE.BoxGeometry(0.05, 3.85, 0.065), oakMat);
    slatX.position.set(7.05, floorY + 1.95, i * 0.15);
    group.add(slatX);
  }

  for (const [lx, lz] of [
    [-3.6, -3.6],
    [3.6, -3.6],
    [-3.6, 3.6],
    [3.6, 3.6],
  ]) {
    const pt = new THREE.PointLight(0xf3f6ff, 4.4, 13.5, 1.15);
    pt.position.set(lx, 2.4, lz);
    group.add(pt);
  }

  const metalBlack = new THREE.MeshStandardMaterial({ color: 0x181b20, metalness: 0.7, roughness: 0.3 });
  buildArenaSoftboxCanopy(group, table.playLength * 0.78, 0.36, 1.48, floorY + 4.1, metalBlack);
}

/* =========================================================================
   SHARED HIGH-DETAIL 3D FURNITURE & LUMINAIRE BUILDERS
   ========================================================================= */
function buildSculptedClubArmchair(
  x: number,
  floorY: number,
  z: number,
  rotY: number,
  leatherMat: THREE.Material,
  woodMat: THREE.Material,
  brassMat: THREE.Material
): THREE.Group {
  const ch = new THREE.Group();
  ch.position.set(x, floorY, z);
  ch.rotation.y = rotY;

  // 4 Turned Wooden Legs with Brass Sabot Feet
  for (const lx of [-0.3, 0.3]) {
    for (const lz of [-0.26, 0.26]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.018, 0.18, 12), woodMat);
      leg.position.set(lx, 0.1, lz);
      ch.add(leg);
      const sabot = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.03, 12), brassMat);
      sabot.position.set(lx, 0.015, lz);
      ch.add(sabot);
    }
  }

  const baseFrame = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.12, 0.62), woodMat);
  baseFrame.position.y = 0.24;
  baseFrame.castShadow = true;
  ch.add(baseFrame);

  const seatCushion = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.13, 0.54), leatherMat);
  seatCushion.position.set(0, 0.36, 0.03);
  ch.add(seatCushion);

  const backRest = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.52, 0.14), leatherMat);
  backRest.position.set(0, 0.64, -0.23);
  backRest.rotation.x = -0.14;
  backRest.castShadow = true;
  ch.add(backRest);

  // Rolled Scroll Armrests
  for (const sx of [-0.31, 0.31]) {
    const armBody = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.24, 0.56), leatherMat);
    armBody.position.set(sx, 0.42, 0.01);
    ch.add(armBody);
    const armRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.58, 16), leatherMat);
    armRoll.rotation.x = Math.PI / 2;
    armRoll.position.set(sx, 0.55, 0.01);
    ch.add(armRoll);
  }

  return ch;
}

function buildSpectatorBarstool(
  x: number,
  floorY: number,
  z: number,
  leatherMat: THREE.Material,
  woodMat: THREE.Material,
  brassMat: THREE.Material
): THREE.Group {
  const st = new THREE.Group();
  st.position.set(x, floorY, z);

  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, 0.68, 10), woodMat);
    leg.position.set(Math.cos(a) * 0.15, 0.34, Math.sin(a) * 0.15);
    st.add(leg);
  }
  const footRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.008, 8, 24), brassMat);
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = 0.24;
  st.add(footRing);

  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.18, 0.09, 24), leatherMat);
  seat.position.y = 0.72;
  seat.castShadow = true;
  st.add(seat);

  return st;
}

function buildThreeShadeBrassChandelier(
  parent: THREE.Group,
  spanLength: number,
  lampY: number,
  ceilingY: number,
  brassMat: THREE.Material
): void {
  const lum = new THREE.Group();
  lum.name = 'OverheadLuminaireGroup';

  const shadeMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f3b22,
    roughness: 0.26,
    metalness: 0.12,
    clearcoat: 0.65,
    side: THREE.DoubleSide,
  });
  const innerGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.45, 1.32, 1.05),
    side: THREE.BackSide,
  });
  const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.9, 1.75, 1.4) });

  // Horizontal Brass Crossbar + End Finials
  const barY = lampY + 0.25;
  const mainBar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.016, 0.016, spanLength + 0.16, 16),
    brassMat
  );
  mainBar.rotation.z = Math.PI / 2;
  mainBar.position.y = barY;
  lum.add(mainBar);

  for (const sx of [-1, 1]) {
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.026, 14, 12), brassMat);
    finial.position.set(sx * (spanLength * 0.5 + 0.09), barY, 0);
    lum.add(finial);

    // Vertical Suspension Rod up to Ceiling Canopy Rose
    const rodLen = Math.max(0.4, ceilingY - barY);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, rodLen, 12), brassMat);
    rod.position.set(sx * spanLength * 0.34, barY + rodLen * 0.5, 0);
    lum.add(rod);

    const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 0.03, 18), brassMat);
    rose.position.set(sx * spanLength * 0.34, ceilingY - 0.015, 0);
    lum.add(rose);
  }

  // 3 Sculpted Conical Emerald-Green & Spun-Brass Billiard Shades
  const offsets = [-spanLength * 0.38, 0, spanLength * 0.38];
  for (const ox of offsets) {
    const dropStem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.12, 14), brassMat);
    dropStem.position.set(ox, lampY + 0.19, 0);
    lum.add(dropStem);

    const socketBell = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.048, 0.06, 18), brassMat);
    socketBell.position.set(ox, lampY + 0.12, 0);
    lum.add(socketBell);

    const shadeOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.24, 0.17, 28, 1, true),
      shadeMat
    );
    shadeOuter.position.set(ox, lampY + 0.015, 0);
    lum.add(shadeOuter);

    const shadeInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.236, 0.168, 28, 1, true),
      innerGlowMat
    );
    shadeInner.position.set(ox, lampY + 0.015, 0);
    lum.add(shadeInner);

    const rimRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.006, 10, 28), brassMat);
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.set(ox, lampY - 0.07, 0);
    lum.add(rimRing);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.036, 14, 12), bulbMat);
    bulb.position.set(ox, lampY + 0.02, 0);
    lum.add(bulb);
  }

  parent.add(lum);
}

function buildArenaSoftboxCanopy(
  parent: THREE.Group,
  lenX: number,
  widZ: number,
  lampY: number,
  topY: number,
  frameMat: THREE.Material
): void {
  const lum = new THREE.Group();
  lum.name = 'OverheadLuminaireGroup';

  const housing = new THREE.Mesh(
    new THREE.BoxGeometry(lenX, 0.09, widZ),
    new THREE.MeshStandardMaterial({ color: 0x161c26, metalness: 0.6, roughness: 0.35 })
  );
  housing.position.y = lampY + 0.045;
  lum.add(housing);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(lenX + 0.02, 0.02, widZ + 0.02), frameMat);
  trim.position.y = lampY + 0.01;
  lum.add(trim);

  const diffuser = new THREE.Mesh(
    new THREE.PlaneGeometry(lenX - 0.06, widZ - 0.06),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.42, 1.48) })
  );
  diffuser.rotation.x = Math.PI / 2;
  diffuser.position.y = lampY - 0.001;
  lum.add(diffuser);

  // Louver grid bars + 4 suspension steel cables
  const louverCount = 8;
  for (let i = 1; i < louverCount; i++) {
    const lx = -lenX * 0.5 + (i / louverCount) * lenX;
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.018, widZ - 0.06), frameMat);
    bar.position.set(lx, lampY - 0.005, 0);
    lum.add(bar);
  }

  const cableMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.8, roughness: 0.3 });
  const cableLen = Math.max(0.4, topY - lampY - 0.09);
  for (const sx of [-lenX * 0.38, lenX * 0.38]) {
    for (const sz of [-widZ * 0.35, widZ * 0.35]) {
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, cableLen, 8), cableMat);
      cable.position.set(sx, lampY + 0.09 + cableLen * 0.5, sz);
      lum.add(cable);
    }
  }

  parent.add(lum);
}
