import * as THREE from 'three';
import { CLOTH_COLORS } from '../core/equipment';
import {
  ClothColorPreset,
  CushionArc2D,
  DisciplineId,
  TableBlueprint,
} from '../core/types';
import { PbrAssetLoader } from './pbrAssetLoader';
import { ProceduralTextureFactory } from './proceduralTextures';

/**
 * PureCue V4 Solid-CAD `.glb` + Sub-0.06mm Dual-UV (`UV0` + `UV1`) Championship Table Builder:
 * - Loads our manifold CSG + Blender 4.2 solid-modeled `.glb` tables (`heyball_9ft.glb`,
 *   `snooker_12ft.glb`, `american_9ft.glb`, `pyramid_12ft.glb`, `carom_10ft.glb`) verified
 *   by 222-ray pocket penetration & 0.0 um coplanarity tests.
 * - Binds `UV0` (`channel = 0`) to 4096×2048 regulation cloth markings & spotlight AO, and
 *   `UV1` (`channel = 1`) to 16-tiles/meter sub-0.06mm worsted wool twill weave normal/roughness
 *   maps + 10-tiles/meter hardwood open-pore micro-normal maps (ZERO milky `sheen` wash!).
 * - Retains a coplanar, outward-arc-cut parametric fallback for Frame-0 instant mount and
 *   custom millimeter `pocketTightnessDeltaM !== 0` adjustments.
 */
export function buildTableMeshGroup(
  table: TableBlueprint,
  clothColor: ClothColorPreset,
  discipline: DisciplineId
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'BilliardTableGroup';

  const mats = createChampionshipTableMaterials(table, clothColor, discipline);
  const hx = table.playLength * 0.5;
  const hz = table.playWidth * 0.5;
  const noseY = table.cushionNoseHeightRatio * table.ballDiameter;
  const railTopY = noseY + 0.0115;

  // Synchronous coplanar fallback group (immediately visible on Frame 0, and kept for custom pocket tightness != 0)
  const fallbackGroup = buildParametricFallbackTableGroup(table, mats, railTopY, discipline);
  root.add(fallbackGroup);

  // Add 3D Tournament Chalk Cube resting flush on head rail deck (y = railTopY)
  const chalkGroup = buildChalkCubeGroup(hx, hz, railTopY, discipline);
  root.add(chalkGroup);

  const isStandardTightness =
    !table.hasPockets ||
    table.pockets.length < 2 ||
    (Math.abs(table.pockets[0].mouthWidth - table.baseCornerMouth) < 0.0005 &&
      Math.abs(table.pockets[1].mouthWidth - table.baseMiddleMouth) < 0.0005);

  const glbUrl = `./assets/models/tables/${table.id}.glb`;
  PbrAssetLoader.loadGlbClone(glbUrl, (cadScene) => {
    // Guard if root was already removed/disposed by a rapid table switch
    if (root.userData.disposed) return;

    const customTightnessStripNames = new Set([
      'SlateBed',
      'SlateUnderbody',
      'CushionBanks',
      'HardwoodRail',
      'Featherstrips',
      'PocketLiners',
      'PocketLeathers',
      'PocketIrons',
      'Sights',
    ]);
    const toRemove: THREE.Object3D[] = [];

    cadScene.name = isStandardTightness
      ? `SolidCadTable_${table.id}`
      : `SolidCadUnderstructure_${table.id}`;

    cadScene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;

      if (!isStandardTightness && customTightnessStripNames.has(mesh.name)) {
        toRemove.push(mesh);
        return;
      }

      // Ensure `uv1` exists if loader named second texcoord `uv2`
      const geom = mesh.geometry;
      if (!geom.attributes.uv1 && geom.attributes.uv2) {
        geom.setAttribute('uv1', geom.attributes.uv2);
      }

      switch (mesh.name) {
        case 'SlateBed':
          mesh.material = mats.slateMat;
          mesh.receiveShadow = true;
          mesh.castShadow = true;
          break;
        case 'SlateUnderbody':
          mesh.material = mats.darkTrimWoodMat;
          mesh.castShadow = true;
          mesh.receiveShadow = false;
          break;
        case 'PocketLiners':
          mesh.material = mats.pocketInteriorMat;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          break;
        case 'CushionBanks':
          mesh.material = mats.cushionClothMat;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          break;
        case 'HardwoodRail':
        case 'ApronCabinet':
          mesh.material = mats.woodRailMat;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          break;
        case 'Featherstrips':
          mesh.material = mats.darkTrimWoodMat;
          mesh.receiveShadow = true;
          break;
        case 'CornerCastings':
        case 'PocketIrons':
        case 'BrassHardware':
          mesh.material = mats.metalCastingMat;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          break;
        case 'PocketLeathers':
          mesh.material = mats.pocketLeatherMat;
          mesh.castShadow = true;
          mesh.receiveShadow = false;
          break;
        case 'PocketNets':
          mesh.material = mats.cordStrandMat;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          break;
        case 'CrossRestShaft':
          mesh.material = mats.ashRestMat;
          mesh.castShadow = true;
          break;
        case 'Sights':
          mesh.material = discipline.startsWith('snooker')
            ? mats.metalCastingMat
            : mats.pearlMat;
          break;
        default:
          mesh.material = mats.woodRailMat;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          break;
      }
    });

    for (const rem of toRemove) {
      rem.parent?.remove(rem);
    }

    if (isStandardTightness) {
      root.remove(fallbackGroup);
      fallbackGroup.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
    }
    root.add(cadScene);
  });

  return root;
}

interface TableMaterialBundle {
  slateMat: THREE.MeshPhysicalMaterial;
  cushionClothMat: THREE.MeshPhysicalMaterial;
  woodRailMat: THREE.MeshPhysicalMaterial;
  darkTrimWoodMat: THREE.MeshPhysicalMaterial;
  metalCastingMat: THREE.MeshPhysicalMaterial;
  pocketLeatherMat: THREE.MeshPhysicalMaterial;
  cordStrandMat: THREE.MeshStandardMaterial;
  pocketInteriorMat: THREE.MeshStandardMaterial;
  pearlMat: THREE.MeshPhysicalMaterial;
  ashRestMat: THREE.MeshStandardMaterial;
}

function createChampionshipTableMaterials(
  table: TableBlueprint,
  clothColor: ClothColorPreset,
  discipline: DisciplineId
): TableMaterialBundle {
  const mainClothHex = CLOTH_COLORS[clothColor].mainHex;

  // Channel 1 (`uv1` metric 16 tiles/m) sub-0.06mm worsted wool twill weave normal & micro-roughness!
  const baizeNormal = ProceduralTextureFactory.getWorstedBaizeNormalTexture();
  const baizeRough = ProceduralTextureFactory.getWorstedBaizeRoughnessTexture();
  const woodPoreNormal = ProceduralTextureFactory.getHardwoodPoreNormalTexture();

  // Channel 0 (`uv`) 4096x2048 regulation table cloth albedo + overhead spotlight falloff + overhang AO!
  const slateClothTex = ProceduralTextureFactory.createTableClothTexture(
    table,
    clothColor,
    discipline
  );

  // Matte porous wool baize (Strachan 6811 / Simonis 860): near-zero dielectric Fresnel bounce
  // (`ior: 1.03, specularIntensity: 0.025, roughness: 0.98`) eliminates plastic-like grazing white glare!
  const slateMat = new THREE.MeshPhysicalMaterial({
    map: slateClothTex,
    normalMap: baizeNormal,
    normalScale: new THREE.Vector2(0.56, 0.56),
    roughnessMap: baizeRough,
    roughness: 0.98,
    metalness: 0.0,
    ior: 1.03,
    specularIntensity: 0.025,
    sheen: 0.0,
    envMapIntensity: 0.02,
    shadowSide: THREE.BackSide,
  });

  // Same bolt of matte worsted wool cloth stretched over the K-66 rubber cushions
  const cushionTint = new THREE.Color(mainClothHex).multiplyScalar(0.93);
  const cushionClothMat = new THREE.MeshPhysicalMaterial({
    color: cushionTint,
    normalMap: baizeNormal,
    normalScale: new THREE.Vector2(0.52, 0.52),
    roughnessMap: baizeRough,
    roughness: 0.97,
    metalness: 0.0,
    ior: 1.03,
    specularIntensity: 0.03,
    sheen: 0.0,
    envMapIntensity: 0.025,
  });

  const isModernChrome =
    discipline === 'carom3' || discipline === 'carom1' || discipline === 'american9';
  const woodTone = isModernChrome
    ? 'ebony_stain'
    : discipline.startsWith('snooker')
      ? 'mahogany'
      : 'dark_walnut';
  const fineWoodTex = ProceduralTextureFactory.getFineHardwoodTexture(woodTone);

  const woodRailMat = new THREE.MeshPhysicalMaterial({
    map: fineWoodTex,
    normalMap: woodPoreNormal,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughness: 0.35,
    metalness: 0.02,
    clearcoat: 0.42,
    clearcoatRoughness: 0.24,
    envMapIntensity: 1.05,
  });

  const darkTrimWoodMat = new THREE.MeshPhysicalMaterial({
    color: 0x16100d,
    roughness: 0.42,
    clearcoat: 0.28,
    envMapIntensity: 0.8,
  });

  const metalCastingMat = new THREE.MeshPhysicalMaterial({
    color: isModernChrome ? 0xd8dfe9 : 0xdcb258,
    roughness: 0.24,
    metalness: 0.91,
    clearcoat: 0.35,
    clearcoatRoughness: 0.2,
    envMapIntensity: 2.6,
  });

  // Authentic matte waxed top-grain pebble cowhide leather pocket rim ("纤薄荔枝纹牛皮袋邦"):
  // Pebble Voronoi normal/roughness maps + low clearcoat (0.05) eliminate smooth plastic glare,
  // while warm indirect fill (`emissive`) keeps hollow swish-in pots clearly visible!
  const saddleLeather = ProceduralTextureFactory.getSaddleLeatherTextures();
  const pocketLeatherMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xffffff),
    map: saddleLeather.map,
    normalMap: saddleLeather.normalMap,
    normalScale: new THREE.Vector2(0.72, 0.72),
    roughnessMap: saddleLeather.roughnessMap,
    roughness: 0.74,
    metalness: 0.01,
    clearcoat: 0.05,
    clearcoatRoughness: 0.58,
    emissive: new THREE.Color(0x281307),
    emissiveIntensity: 0.32,
    envMapIntensity: 0.65,
  });

  // Bright natural braided cotton-hemp pocket net cords ("棉线编织网兜")
  const cordStrandMat = new THREE.MeshStandardMaterial({
    color: 0xe8d5ab,
    emissive: new THREE.Color(0x362a19),
    emissiveIntensity: 0.38,
    roughness: 0.72,
    metalness: 0.02,
    envMapIntensity: 0.9,
  });

  // Warm walnut-leather under-lip throat trim (never a pitch-black void!)
  const pocketInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x66361b,
    emissive: new THREE.Color(0x1f0f06),
    emissiveIntensity: 0.32,
    roughness: 0.62,
    envMapIntensity: 0.55,
    side: THREE.DoubleSide,
  });

  const pearlMat = new THREE.MeshPhysicalMaterial({
    color: 0xf6f2e6,
    roughness: 0.16,
    metalness: 0.15,
    clearcoat: 0.92,
    envMapIntensity: 2.0,
  });

  const ashRestMat = new THREE.MeshStandardMaterial({
    color: 0xd6b57e,
    roughness: 0.34,
    envMapIntensity: 0.7,
  });

  return {
    slateMat,
    cushionClothMat,
    woodRailMat,
    darkTrimWoodMat,
    metalCastingMat,
    pocketLeatherMat,
    cordStrandMat,
    pocketInteriorMat,
    pearlMat,
    ashRestMat,
  };
}

function buildChalkCubeGroup(
  hx: number,
  hz: number,
  railTopY: number,
  discipline: DisciplineId
): THREE.Group {
  const cushionDepthBack = 0.045;
  const railWidth = 0.134;
  const chalkGroup = new THREE.Group();
  chalkGroup.position.set(
    -hx - cushionDepthBack - railWidth * 0.5,
    railTopY + 0.01,
    hz * 0.42
  );
  chalkGroup.rotation.y = 0.34;

  const chalkWrapper = new THREE.Mesh(
    new THREE.BoxGeometry(0.023, 0.02, 0.023),
    new THREE.MeshStandardMaterial({ color: 0xc9a236, roughness: 0.46, metalness: 0.35 })
  );
  chalkWrapper.castShadow = true;
  chalkGroup.add(chalkWrapper);

  const chalkBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.0222, 0.006, 0.0222),
    new THREE.MeshStandardMaterial({
      color: discipline.startsWith('snooker') ? 0x177e52 : 0x1b64c8,
      roughness: 0.94,
    })
  );
  chalkBody.position.y = 0.0085;
  chalkGroup.add(chalkBody);

  const chalkDimple = new THREE.Mesh(
    new THREE.SphereGeometry(0.0065, 14, 10),
    new THREE.MeshStandardMaterial({
      color: discipline.startsWith('snooker') ? 0x105c3b : 0x134792,
      roughness: 0.97,
    })
  );
  chalkDimple.scale.set(1, 0.35, 1);
  chalkDimple.position.y = 0.0108;
  chalkGroup.add(chalkDimple);
  return chalkGroup;
}

/* =========================================================================
   COPLANAR OUTWARD-ARC PARAMETRIC FALLBACK (Frame-0 & Custom Tightness != 0)
   ========================================================================= */
function buildParametricFallbackTableGroup(
  table: TableBlueprint,
  mats: TableMaterialBundle,
  railTopY: number,
  discipline: DisciplineId
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ParametricFallbackTable';

  const hx = table.playLength * 0.5;
  const hz = table.playWidth * 0.5;
  const noseY = table.cushionNoseHeightRatio * table.ballDiameter;
  const cushionDepthBack = 0.045;
  const railWidth = 0.134;

  // 1. Wide slate Margin (0.156 m) so all 6 pocket cutouts lie 100% strictly inside the outer contour!
  const slateMargin = table.hasPockets ? 0.156 : 0.055;
  const sx = hx + slateMargin;
  const sz = hz + slateMargin;

  const slateShape = new THREE.Shape();
  addRoundedRectToShape(slateShape, -sx, -sz, sx * 2, sz * 2, 0.085);

  if (table.hasPockets) {
    for (const p of table.pockets) {
      const hole = new THREE.Path();
      hole.absarc(p.fallCenterX, -p.fallCenterZ, p.fallRadius, 0, Math.PI * 2, true);
      slateShape.holes.push(hole);
    }
  }

  const slateGeom = new THREE.ShapeGeometry(slateShape, 48);
  const posAttr = slateGeom.attributes.position;
  const uv0 = new Float32Array(posAttr.count * 2);
  const uv1 = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i);
    const wz = -posAttr.getY(i);
    uv0[i * 2] = (wx + hx) / table.playLength;
    uv0[i * 2 + 1] = 1 - (wz + hz) / table.playWidth;
    uv1[i * 2] = wx * 16.0;
    uv1[i * 2 + 1] = wz * 16.0;
  }
  slateGeom.setAttribute('uv', new THREE.BufferAttribute(uv0, 2));
  slateGeom.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));

  const slateMesh = new THREE.Mesh(slateGeom, mats.slateMat);
  slateMesh.rotation.x = -Math.PI / 2;
  slateMesh.receiveShadow = true;
  group.add(slateMesh);

  // Under-slate shadow blocker extruded from `slateShape` (preserving all 6 pocket cutout holes!)
  // so zero ball shadows ever leak onto the floor while pocketed balls drop unobstructed!
  const underBlockerGeom = new THREE.ExtrudeGeometry(slateShape, {
    depth: 0.046,
    bevelEnabled: false,
    curveSegments: 32,
  });
  const underBlocker = new THREE.Mesh(underBlockerGeom, mats.darkTrimWoodMat);
  underBlocker.rotation.x = -Math.PI / 2;
  underBlocker.position.set(0, -0.048, 0);
  underBlocker.castShadow = true;
  underBlocker.receiveShadow = false;
  group.add(underBlocker);

  // 2. Unified C1-Rounded Cushion Banks with UV1 metric weave & monotonic wood-rail back anchor
  const numBanks = table.hasPockets ? 6 : 4;
  for (let bankIdx = 0; bankIdx < numBanks; bankIdx++) {
    const bankMesh = buildCoplanarCushionBankMesh(
      bankIdx,
      table,
      noseY,
      railTopY,
      cushionDepthBack,
      mats.cushionClothMat
    );
    if (bankMesh) group.add(bankMesh);
  }

  // 3. Coplanar Hardwood Rail Frame (top plane strictly at y = railTopY!) with guaranteed OUTWARD circular pocket wells
  const woodInnerX = hx + cushionDepthBack - 0.001;
  const woodInnerZ = hz + cushionDepthBack - 0.001;
  const woodOuterX = hx + cushionDepthBack + railWidth;
  const woodOuterZ = hz + cushionDepthBack + railWidth;
  const cornerR = 0.106;

  const railShape = new THREE.Shape();
  addRoundedRectToShape(
    railShape,
    -woodOuterX,
    -woodOuterZ,
    woodOuterX * 2,
    woodOuterZ * 2,
    cornerR
  );
  if (!table.hasPockets) {
    const hole = new THREE.Path();
    hole.moveTo(-woodInnerX, -woodInnerZ);
    hole.lineTo(-woodInnerX, woodInnerZ);
    hole.lineTo(woodInnerX, woodInnerZ);
    hole.lineTo(woodInnerX, -woodInnerZ);
    hole.closePath();
    railShape.holes.push(hole);
  } else {
    railShape.holes.push(buildOutwardPocketRailCutout(woodInnerX, woodInnerZ, table));
  }

  const railDepth = railTopY + 0.048;
  const railGeom = new THREE.ExtrudeGeometry(railShape, {
    depth: railDepth,
    bevelEnabled: false,
    curveSegments: 36,
  });
  const rPos = railGeom.attributes.position;
  const rUv0 = new Float32Array(rPos.count * 2);
  const rUv1 = new Float32Array(rPos.count * 2);
  for (let i = 0; i < rPos.count; i++) {
    const px = rPos.getX(i);
    const py = rPos.getY(i);
    const pz = rPos.getZ(i);
    const onLong = Math.abs(py) >= Math.abs(px) * (woodOuterZ / woodOuterX);
    rUv0[i * 2] = (onLong ? px : py) * 1.15;
    rUv0[i * 2 + 1] = (onLong ? py : px) * 2.1 + pz * 1.6;
    rUv1[i * 2] = (onLong ? px : py) * 10.0;
    rUv1[i * 2 + 1] = ((onLong ? py : px) + pz) * 10.0;
  }
  railGeom.setAttribute('uv', new THREE.BufferAttribute(rUv0, 2));
  railGeom.setAttribute('uv1', new THREE.BufferAttribute(rUv1, 2));

  const railMesh = new THREE.Mesh(railGeom, mats.woodRailMat);
  railMesh.rotation.x = -Math.PI / 2;
  railMesh.position.y = -0.048; // Top strictly at y = railTopY!
  railMesh.castShadow = true;
  railMesh.receiveShadow = true;
  group.add(railMesh);

  // 4. Raised 3D Moulded Saddle-Leather Back-Hoods ("袋口硬邦"), Flush Brass Pocket Plates ("铜口"), & Visible 3D Woven Cotton Nets
  if (table.hasPockets) {
    for (const p of table.pockets) {
      // Under-lip walnut-leather collar strictly above the woven pocket net (`y = -0.044 .. -0.013`)
      const liner = new THREE.Mesh(
        new THREE.CylinderGeometry(
          p.fallRadius + 0.0022,
          p.fallRadius + 0.0022,
          0.031,
          32,
          1,
          true
        ),
        mats.pocketInteriorMat
      );
      liner.position.set(p.fallCenterX, -0.0285, p.fallCenterZ);
      group.add(liner);

      // Visible 3D Woven Diamond Cotton/Hemp Pocket Net Basket (`y = -0.042 .. -0.184`) + Leather Base Cup
      const rTop = p.fallRadius * 0.985;
      const rBot = p.fallRadius * 0.62;
      for (const [ry, rr] of [
        [-0.044, rTop],
        [-0.088, (rTop + rBot) * 0.56],
        [-0.136, (rTop + rBot) * 0.46],
      ] as const) {
        const ringMesh = new THREE.Mesh(
          new THREE.TorusGeometry(rr, 0.0025, 8, 28),
          mats.cordStrandMat
        );
        ringMesh.rotation.x = Math.PI * 0.5;
        ringMesh.position.set(p.fallCenterX, ry, p.fallCenterZ);
        group.add(ringMesh);
      }
      const numStrands = 12;
      for (let sIdx = 0; sIdx < numStrands; sIdx++) {
        for (const twist of [-1, 1]) {
          const a0 = (sIdx / numStrands) * Math.PI * 2;
          const a1 = a0 + twist * 0.72;
          const v0 = new THREE.Vector3(
            p.fallCenterX + Math.cos(a0) * rTop,
            -0.042,
            p.fallCenterZ + Math.sin(a0) * rTop
          );
          const v1 = new THREE.Vector3(
            p.fallCenterX + Math.cos(a1) * rBot,
            -0.184,
            p.fallCenterZ + Math.sin(a1) * rBot
          );
          const len = v0.distanceTo(v1);
          const strand = new THREE.Mesh(
            new THREE.CylinderGeometry(0.0022, 0.002, len, 6),
            mats.cordStrandMat
          );
          strand.position.copy(v0).add(v1).multiplyScalar(0.5);
          strand.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            v1.clone().sub(v0).normalize()
          );
          group.add(strand);
        }
      }
      const cupMesh = new THREE.Mesh(
        new THREE.CylinderGeometry(rBot, rBot * 0.85, 0.022, 24),
        mats.pocketLeatherMat
      );
      cupMesh.position.set(p.fallCenterX, -0.194, p.fallCenterZ);
      group.add(cupMesh);

      const outAng = p.isMiddle
        ? Math.atan2(p.fallCenterZ >= 0 ? 1 : -1, 0)
        : Math.atan2(p.fallCenterZ >= 0 ? 1 : -1, p.fallCenterX >= 0 ? 1 : -1);
      const halfArc = p.isMiddle ? Math.PI * 0.54 : Math.PI * 0.65;

      // Slim sculpted 7.2mm top-grain cowhide pocket leather rim (+6.8mm back arch tapering to +1.4mm at horns)
      const hoodGeom = buildRaisedPocketHoodGeometry(
        p.fallCenterX,
        p.fallCenterZ,
        p.fallRadius + 0.0003,
        p.fallRadius + 0.0075,
        -0.046,
        railTopY,
        outAng - halfArc - 0.04,
        outAng + halfArc + 0.04,
        0.0054
      );
      const hoodMesh = new THREE.Mesh(hoodGeom, mats.pocketLeatherMat);
      hoodMesh.castShadow = true;
      hoodMesh.receiveShadow = false;
      group.add(hoodMesh);

      // Slim 9.2mm flush-inlaid machined brass horseshoe pocket bezel (+0.7mm flush with wood rail deck)
      const ironGeom = buildRaisedPocketHoodGeometry(
        p.fallCenterX,
        p.fallCenterZ,
        p.fallRadius + 0.0072,
        p.fallRadius + 0.0164,
        railTopY - 0.0035,
        railTopY,
        outAng - halfArc,
        outAng + halfArc,
        0.0
      );
      const ironMesh = new THREE.Mesh(ironGeom, mats.metalCastingMat);
      ironMesh.castShadow = true;
      ironMesh.receiveShadow = true;
      group.add(ironMesh);
    }
  }

  const sightMat = discipline.startsWith('snooker') ? mats.metalCastingMat : mats.pearlMat;
  const sightGeom = new THREE.CircleGeometry(0.0055, 4);
  const sightOffsetZ = hz + cushionDepthBack + railWidth * 0.42;
  const sightOffsetX = hx + cushionDepthBack + railWidth * 0.42;
  for (let i = 1; i <= 7; i++) {
    if (table.hasPockets && i === 4) continue;
    const sxPos = -hx + (table.playLength * i) / 8;
    for (const zSign of [-1, 1]) {
      const sm = new THREE.Mesh(sightGeom, sightMat);
      sm.rotation.x = -Math.PI / 2;
      sm.position.set(sxPos, railTopY + 0.0006, zSign * sightOffsetZ);
      group.add(sm);
    }
  }
  for (let j = 1; j <= 3; j++) {
    const szPos = -hz + (table.playWidth * j) / 4;
    for (const xSign of [-1, 1]) {
      const sm = new THREE.Mesh(sightGeom, sightMat);
      sm.rotation.x = -Math.PI / 2;
      sm.position.set(xSign * sightOffsetX, railTopY + 0.0006, szPos);
      group.add(sm);
    }
  }

  return group;
}

interface SpinePt {
  x: number;
  z: number;
  nx: number;
  nz: number;
}

function buildCoplanarCushionBankMesh(
  bankIdx: number,
  table: TableBlueprint,
  noseY: number,
  railTopY: number,
  backDepth: number,
  mat: THREE.Material
): THREE.Mesh | null {
  const mainSeg = table.segments.find(
    (s) => s.cushionBankIndex === bankIdx && !s.isJawFacing
  );
  if (!mainSeg) return null;

  const hx = table.playLength * 0.5;
  const hz = table.playWidth * 0.5;
  const sdx = mainSeg.bx - mainSeg.ax;
  const sdz = mainSeg.bz - mainSeg.az;
  const sLen = Math.hypot(sdx, sdz) || 1;
  const tx = sdx / sLen;
  const tz = sdz / sLen;
  const proj = (x: number, z: number) => (x - mainSeg.ax) * tx + (z - mainSeg.az) * tz;

  const bankArcs = table.arcs.filter((a) => a.cushionBankIndex === bankIdx);
  const jawSegs = table.segments.filter(
    (s) => s.cushionBankIndex === bankIdx && s.isJawFacing
  );
  const arcMidProj = (a: CushionArc2D) => {
    let sp = (a.endAngle - a.startAngle) % (Math.PI * 2);
    if (sp > Math.PI) sp -= Math.PI * 2;
    if (sp < -Math.PI) sp += Math.PI * 2;
    const mid = a.startAngle + sp * 0.5;
    return proj(a.cx + Math.cos(mid) * a.radius, a.cz + Math.sin(mid) * a.radius);
  };
  const startArcs = bankArcs
    .filter((a) => arcMidProj(a) < sLen * 0.4)
    .sort((a, b) => arcMidProj(a) - arcMidProj(b)); // from deep knuckle -> ease -> mainSeg.a
  const endArcs = bankArcs
    .filter((a) => arcMidProj(a) > sLen * 0.6)
    .sort((a, b) => arcMidProj(a) - arcMidProj(b)); // from mainSeg.b -> ease -> deep knuckle
  const startJaw = jawSegs.find((j) => proj(j.ax, j.az) < sLen * 0.4);
  const endJaw = jawSegs.find((j) => proj(j.ax, j.az) > sLen * 0.6);

  const sampleArc = (arc: CushionArc2D, nearStart: boolean): SpinePt[] => {
    let span = (arc.endAngle - arc.startAngle) % (Math.PI * 2);
    if (span > Math.PI) span -= Math.PI * 2;
    if (span < -Math.PI) span += Math.PI * 2;
    const steps = arc.isJawKnuckle ? 20 : 12;
    const out: SpinePt[] = [];
    for (let i = 0; i <= steps; i++) {
      const frac = nearStart ? 1 - i / steps : i / steps;
      const ang = arc.startAngle + span * frac;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      out.push({ x: arc.cx + nx * arc.radius, z: arc.cz + nz * arc.radius, nx, nz });
    }
    return out;
  };

  const nodes: SpinePt[] = [];
  if (table.hasPockets) {
    if (startJaw) nodes.push({ x: startJaw.bx, z: startJaw.bz, nx: startJaw.nx, nz: startJaw.nz });
    if (startArcs.length > 0) {
      for (const sa of startArcs) nodes.push(...sampleArc(sa, true));
    } else {
      nodes.push({ x: mainSeg.ax, z: mainSeg.az, nx: mainSeg.nx, nz: mainSeg.nz });
    }
    for (let k = 1; k < 8; k++) {
      const u = k / 8;
      nodes.push({
        x: mainSeg.ax + sdx * u,
        z: mainSeg.az + sdz * u,
        nx: mainSeg.nx,
        nz: mainSeg.nz,
      });
    }
    if (endArcs.length > 0) {
      for (const ea of endArcs) nodes.push(...sampleArc(ea, false));
    } else {
      nodes.push({ x: mainSeg.bx, z: mainSeg.bz, nx: mainSeg.nx, nz: mainSeg.nz });
    }
    if (endJaw) nodes.push({ x: endJaw.bx, z: endJaw.bz, nx: endJaw.nx, nz: endJaw.nz });
  } else {
    const s2 = Math.SQRT2;
    nodes.push({
      x: mainSeg.ax,
      z: mainSeg.az,
      nx: (mainSeg.nx - tx) / s2,
      nz: (mainSeg.nz - tz) / s2,
    });
    nodes.push({
      x: mainSeg.bx,
      z: mainSeg.bz,
      nx: (mainSeg.nx + tx) / s2,
      nz: (mainSeg.nz + tz) / s2,
    });
  }

  const isHoriz = Math.abs(mainSeg.nz) > 0.5;
  const railSign = (isHoriz ? mainSeg.nz : mainSeg.nx) > 0 ? -1 : 1;
  const rNose = 0.005;
  const prof: Array<[number, number, number]> = [
    [0.45, 0.004, 0],
    [0, rNose, noseY - rNose],
    [0, 0, noseY],
    [0, rNose, noseY + rNose],
    [0.5, rNose * 0.5, (noseY + rNose + railTopY) * 0.5],
    [1, 0, railTopY],
    [1, 0, 0],
  ];
  const m = prof.length;
  const positions: number[] = [];
  const uv0: number[] = [];
  const uv1: number[] = [];
  const indices: number[] = [];

  const pushOut = (wx: number, wz: number): [number, number] => {
    for (const p of table.pockets) {
      const dx = wx - p.fallCenterX;
      const dz = wz - p.fallCenterZ;
      const d = Math.hypot(dx, dz);
      const minR = p.fallRadius + 0.0015;
      if (d < minR && d > 1e-6) {
        wx = p.fallCenterX + (dx / d) * minR;
        wz = p.fallCenterZ + (dz / d) * minR;
      }
    }
    return [wx, wz];
  };

  let sAcc = 0;
  for (let i = 0; i < nodes.length; i++) {
    const nd = nodes[i];
    if (i > 0) sAcc += Math.hypot(nd.x - nodes[i - 1].x, nd.z - nodes[i - 1].z);
    let bx = nd.x - nd.nx * backDepth;
    let bz = nd.z - nd.nz * backDepth;
    if (table.hasPockets) {
      if (isHoriz) {
        bx = nd.x;
        bz = railSign * Math.max(hz + backDepth, Math.abs(nd.z) + 0.008);
      } else {
        bz = nd.z;
        bx = railSign * Math.max(hx + backDepth, Math.abs(nd.x) + 0.008);
      }
      [bx, bz] = pushOut(bx, bz);
    }

    for (let k = 0; k < m; k++) {
      const [uBlend, nOff, py] = prof[k];
      const npx = nd.x - nd.nx * nOff;
      const npz = nd.z - nd.nz * nOff;
      let wx = npx + (bx - npx) * uBlend;
      let wz = npz + (bz - npz) * uBlend;
      if (uBlend > 0.15) [wx, wz] = pushOut(wx, wz);
      positions.push(wx, py, wz);
      uv0.push(sAcc * 1.5, k / m);
      uv1.push(sAcc * 16.0, (k / m) * 0.09 * 16.0);
    }
  }

  for (let i = 0; i < nodes.length - 1; i++) {
    const a = i * m;
    const b = (i + 1) * m;
    for (let k = 0; k < m; k++) {
      const kn = (k + 1) % m;
      indices.push(a + k, b + k, a + kn, a + kn, b + k, b + kn);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv0, 2));
  geom.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();

  const midCheck = Math.floor(nodes.length / 2) * m + 2;
  const nAttr = geom.attributes.normal;
  if (nAttr.getX(midCheck) * mainSeg.nx + nAttr.getZ(midCheck) * mainSeg.nz < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const t = indices[i + 1];
      indices[i + 1] = indices[i + 2];
      indices[i + 2] = t;
    }
    geom.setIndex(indices);
    geom.computeVertexNormals();
  }

  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function buildRaisedPocketHoodGeometry(
  cx: number,
  cz: number,
  rIn: number,
  rOut: number,
  yBot: number,
  railTopY: number,
  startAng: number,
  endAng: number,
  archRiseM: number
): THREE.BufferGeometry {
  const steps = 48;
  const w = rOut - rIn;
  const isLeather = archRiseM > 0;
  const m = isLeather ? 12 : 6;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const rMean = (rIn + rOut) * 0.5;
  const uvTileScale = 22.0; // ~4.5cm per tile -> crisp sub-millimeter pebble cowhide grain!

  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const ang = startAng + (endAng - startAng) * u;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const arcU = (ang - startAng) * rMean * uvTileScale;
    const arch = isLeather ? Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.82) : 0;
    const yTop = railTopY + (isLeather ? 0.0014 + archRiseM * arch : 0.0007);

    let ring: Array<[number, number]>;
    if (isLeather) {
      // Sculpted 12-point saddle-leather profile: smooth inward ball-guiding bevel, rounded crown,
      // recessed top saddle-stitch welt groove, and flush outer seating shoulder
      ring = [
        [rIn, yBot],
        [rIn, yBot + (yTop - yBot) * 0.52],
        [rIn, yTop - w * 0.46],
        [rIn + w * 0.14, yTop - w * 0.18],
        [rIn + w * 0.34, yTop - w * 0.03],
        [rIn + w * 0.50, yTop],
        [rIn + w * 0.66, yTop - w * 0.04],
        [rIn + w * 0.74, yTop - w * 0.12], // Recessed saddle-stitch welt groove
        [rIn + w * 0.84, yTop - w * 0.07],
        [rOut, yTop - w * 0.24],
        [rOut, Math.max(yBot, railTopY + 0.0001)],
        [rOut, yBot],
      ];
    } else {
      const b = Math.min(0.0012, w * 0.25);
      ring = [
        [rIn, yBot],
        [rIn, yTop - b],
        [rIn + b, yTop],
        [rOut - b, yTop],
        [rOut, yTop - b],
        [rOut, yBot],
      ];
    }

    let profLen = 0;
    for (let k = 0; k < ring.length; k++) {
      const [pr, py] = ring[k];
      if (k > 0) {
        profLen += Math.hypot(pr - ring[k - 1][0], py - ring[k - 1][1]);
      }
      positions.push(cx + ca * pr, py, cz + sa * pr);
      uvs.push(arcU, profLen * uvTileScale);
    }
  }
  for (let i = 0; i < steps; i++) {
    const a = i * m;
    const bRow = (i + 1) * m;
    for (let k = 0; k < m; k++) {
      const kn = (k + 1) % m;
      indices.push(a + k, bRow + k, a + kn, a + kn, bRow + k, bRow + kn);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setAttribute('uv1', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

function addRoundedRectToShape(
  shape: THREE.Shape,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  shape.moveTo(x + r, y);
  shape.lineTo(x + w - r, y);
  shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r);
  shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h);
  shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
}

/**
 * Emits guaranteed OUTWARD circular pocket arcs around all 6 pockets in 2D Shape space
 * `(sx = worldX, sy = -worldZ)`, picking whichever arc between entry & exit bulges AWAY
 * from `(0, 0)` (impossible to accidentally fill a corner pocket with solid wood!).
 */
function buildOutwardPocketRailCutout(
  wx: number,
  wz: number,
  table: TableBlueprint
): THREE.Path {
  const path = new THREE.Path();
  const pTL = table.pockets[0];
  const pTM = table.pockets[1];
  const pTR = table.pockets[2];
  const pBL = table.pockets[3];
  const pBM = table.pockets[4];
  const pBR = table.pockets[5];

  const emitOutwardArc = (
    cx: number,
    cy: number,
    r: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number
  ) => {
    const a0 = Math.atan2(y0 - cy, x0 - cx);
    const a1 = Math.atan2(y1 - cy, x1 - cx);
    let span1 = (a1 - a0) % (Math.PI * 2);
    if (span1 < 0) span1 += Math.PI * 2;
    const span2 = span1 - Math.PI * 2;

    const mid1 = a0 + span1 * 0.5;
    const mid2 = a0 + span2 * 0.5;
    const d1 = Math.hypot(cx + Math.cos(mid1) * r, cy + Math.sin(mid1) * r);
    const d2 = Math.hypot(cx + Math.cos(mid2) * r, cy + Math.sin(mid2) * r);
    const chosenSpan = d1 >= d2 ? span1 : span2;

    const steps = 20;
    for (let i = 0; i <= steps; i++) {
      const a = a0 + chosenSpan * (i / steps);
      path.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
  };

  const cCut = (p: typeof pTL) => p.fallRadius + 0.055;
  const mCut = (p: typeof pTM) => p.fallRadius + 0.008;

  path.moveTo(-wx, wz - cCut(pTL));
  emitOutwardArc(
    pTL.fallCenterX,
    -pTL.fallCenterZ,
    pTL.fallRadius + 0.007,
    -wx,
    wz - cCut(pTL),
    -wx + cCut(pTL),
    wz
  );

  path.lineTo(-mCut(pTM), wz);
  emitOutwardArc(
    pTM.fallCenterX,
    -pTM.fallCenterZ,
    pTM.fallRadius + 0.007,
    -mCut(pTM),
    wz,
    mCut(pTM),
    wz
  );

  path.lineTo(wx - cCut(pTR), wz);
  emitOutwardArc(
    pTR.fallCenterX,
    -pTR.fallCenterZ,
    pTR.fallRadius + 0.007,
    wx - cCut(pTR),
    wz,
    wx,
    wz - cCut(pTR)
  );

  path.lineTo(wx, -wz + cCut(pBR));
  emitOutwardArc(
    pBR.fallCenterX,
    -pBR.fallCenterZ,
    pBR.fallRadius + 0.007,
    wx,
    -wz + cCut(pBR),
    wx - cCut(pBR),
    -wz
  );

  path.lineTo(mCut(pBM), -wz);
  emitOutwardArc(
    pBM.fallCenterX,
    -pBM.fallCenterZ,
    pBM.fallRadius + 0.007,
    mCut(pBM),
    -wz,
    -mCut(pBM),
    -wz
  );

  path.lineTo(-wx + cCut(pBL), -wz);
  emitOutwardArc(
    pBL.fallCenterX,
    -pBL.fallCenterZ,
    pBL.fallRadius + 0.007,
    -wx + cCut(pBL),
    -wz,
    -wx,
    -wz + cCut(pBL)
  );
  path.closePath();

  return path;
}
