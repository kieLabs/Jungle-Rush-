import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

const OUT_DIR = path.resolve(process.cwd(), 'public', 'models');
fs.mkdirSync(OUT_DIR, { recursive: true });

// =========================================================================
// Pure Node.js Binary glTF 2.0 (.glb) Exporter for Three.js Scene Graphs
// =========================================================================
function exportToGLB(rootGroup, filename) {
  rootGroup.updateMatrixWorld(true);

  const nodes = [];
  const meshes = [];
  const materials = [];
  const matMap = new Map();
  const accessors = [];
  const bufferViews = [];
  const binChunks = [];
  let binByteOffset = 0;

  function appendBuffer(typedArray, target) {
    const raw = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const byteOffset = binByteOffset;
    binChunks.push(raw);
    if (pad > 0) binChunks.push(Buffer.alloc(pad));
    binByteOffset += raw.length + pad;
    const bvIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset,
      byteLength: raw.length,
      ...(target ? { target } : {}),
    });
    return bvIndex;
  }

  function registerMaterial(mat) {
    if (matMap.has(mat)) return matMap.get(mat);
    const idx = materials.length;
    const color = mat.color || new THREE.Color(0xffffff);
    const emissive = mat.emissive || new THREE.Color(0x000000);
    const eInt = mat.emissiveIntensity ?? 1;
    const gltfMat = {
      name: mat.name || `mat_${idx}`,
      pbrMetallicRoughness: {
        baseColorFactor: [color.r, color.g, color.b, mat.opacity ?? 1],
        metallicFactor: mat.metalness ?? 0.05,
        roughnessFactor: mat.roughness ?? 0.72,
      },
      doubleSided: mat.side === THREE.DoubleSide,
    };
    if (emissive.r > 0 || emissive.g > 0 || emissive.b > 0) {
      gltfMat.emissiveFactor = [
        Math.min(1, emissive.r * eInt),
        Math.min(1, emissive.g * eInt),
        Math.min(1, emissive.b * eInt),
      ];
    }
    if (mat.transparent && (mat.opacity ?? 1) < 1) {
      gltfMat.alphaMode = 'BLEND';
    }
    materials.push(gltfMat);
    matMap.set(mat, idx);
    return idx;
  }

  function registerMesh(meshObj) {
    const geo = meshObj.geometry.clone();
    if (!geo.attributes.normal) geo.computeVertexNormals();

    const posAttr = geo.attributes.position;
    const normAttr = geo.attributes.normal;

    const posArr = new Float32Array(posAttr.count * 3);
    const normArr = new Float32Array(normAttr.count * 3);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];

    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      posArr[i * 3] = x;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = z;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;

      normArr[i * 3] = normAttr.getX(i);
      normArr[i * 3 + 1] = normAttr.getY(i);
      normArr[i * 3 + 2] = normAttr.getZ(i);
    }

    let idxArr;
    if (geo.index) {
      idxArr = new Uint32Array(geo.index.count);
      for (let i = 0; i < geo.index.count; i++) idxArr[i] = geo.index.getX(i);
    } else {
      idxArr = new Uint32Array(posAttr.count);
      for (let i = 0; i < posAttr.count; i++) idxArr[i] = i;
    }

    const posBv = appendBuffer(posArr, 34962);
    const posAcc = accessors.length;
    accessors.push({
      bufferView: posBv,
      componentType: 5126,
      count: posAttr.count,
      type: 'VEC3',
      min,
      max,
    });

    const normBv = appendBuffer(normArr, 34962);
    const normAcc = accessors.length;
    accessors.push({
      bufferView: normBv,
      componentType: 5126,
      count: normAttr.count,
      type: 'VEC3',
    });

    const idxBv = appendBuffer(idxArr, 34963);
    const idxAcc = accessors.length;
    accessors.push({
      bufferView: idxBv,
      componentType: 5125,
      count: idxArr.length,
      type: 'SCALAR',
    });

    const matIndex = registerMaterial(meshObj.material);
    const meshIndex = meshes.length;
    meshes.push({
      name: meshObj.name || `mesh_${meshIndex}`,
      primitives: [
        {
          attributes: { POSITION: posAcc, NORMAL: normAcc },
          indices: idxAcc,
          material: matIndex,
        },
      ],
    });
    geo.dispose();
    return meshIndex;
  }

  function walk(obj) {
    const nodeIdx = nodes.length;
    const node = { name: obj.name || `node_${nodeIdx}` };
    nodes.push(node);

    const p = obj.position;
    if (Math.abs(p.x) > 1e-6 || Math.abs(p.y) > 1e-6 || Math.abs(p.z) > 1e-6) {
      node.translation = [p.x, p.y, p.z];
    }
    const q = obj.quaternion;
    if (Math.abs(q.x) > 1e-6 || Math.abs(q.y) > 1e-6 || Math.abs(q.z) > 1e-6 || Math.abs(q.w - 1) > 1e-6) {
      node.rotation = [q.x, q.y, q.z, q.w];
    }
    const s = obj.scale;
    if (Math.abs(s.x - 1) > 1e-6 || Math.abs(s.y - 1) > 1e-6 || Math.abs(s.z - 1) > 1e-6) {
      node.scale = [s.x, s.y, s.z];
    }

    if (obj.isMesh && obj.geometry) {
      node.mesh = registerMesh(obj);
    }

    if (obj.children && obj.children.length > 0) {
      const childIndices = [];
      for (const child of obj.children) childIndices.push(walk(child));
      if (childIndices.length > 0) node.children = childIndices;
    }
    return nodeIdx;
  }

  const rootIdx = walk(rootGroup);

  const gltfJson = {
    asset: { version: '2.0', generator: 'GamerKie-JungleRush-GLB-Generator' },
    scene: 0,
    scenes: [{ name: 'Scene', nodes: [rootIdx] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binByteOffset }],
  };

  const jsonStr = JSON.stringify(gltfJson);
  const jsonBuf = Buffer.from(jsonStr, 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  const jsonChunkLen = jsonBuf.length + jsonPad;
  const binBuf = Buffer.concat(binChunks);
  const totalLen = 12 + 8 + jsonChunkLen + 8 + binBuf.length;

  const out = Buffer.alloc(totalLen);
  let off = 0;
  // GLB Header
  out.writeUInt32LE(0x46546c67, off); off += 4; // 'glTF'
  out.writeUInt32LE(2, off); off += 4;          // version 2
  out.writeUInt32LE(totalLen, off); off += 4;
  // JSON Chunk
  out.writeUInt32LE(jsonChunkLen, off); off += 4;
  out.writeUInt32LE(0x4e4f534a, off); off += 4; // 'JSON'
  jsonBuf.copy(out, off); off += jsonBuf.length;
  for (let i = 0; i < jsonPad; i++) out[off++] = 0x20;
  // BIN Chunk
  out.writeUInt32LE(binBuf.length, off); off += 4;
  out.writeUInt32LE(0x004e4942, off); off += 4; // 'BIN\0'
  binBuf.copy(out, off);

  const fullPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(fullPath, out);
  console.log(`Generated ${filename} (${(totalLen / 1024).toFixed(1)} KB)`);
}

function makeMat(name, color, opts = {}) {
  const m = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.65,
    metalness: opts.metalness ?? 0.08,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
  });
  m.name = name;
  return m;
}

function addPart(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, name = '') {
  const mesh = new THREE.Mesh(geo, mat);
  if (name) mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.scale.set(sx, sy, sz);
  parent.add(mesh);
  return mesh;
}

// =========================================================================
// 1. REALISTIC 3D BONE-RIGGED EXPLORER HERO (hero.glb)
// =========================================================================
function buildHero() {
  const root = new THREE.Group();
  root.name = 'Bone_Root';

  const skin = makeMat('hero_skin', '#d49a6a', { roughness: 0.58 });
  const outfit = makeMat('hero_outfit', '#10b981', { roughness: 0.62 });
  const pants = makeMat('hero_dark', '#1f2937', { roughness: 0.72 });
  const cloth = makeMat('hero_cloth', '#d9483b', { roughness: 0.6 });
  const gold = makeMat('hero_gold', '#f5b916', { metalness: 0.78, roughness: 0.28 });
  const leather = makeMat('hero_leather', '#5c3822', { roughness: 0.75 });
  const hair = makeMat('hero_hair', '#1b1410', { roughness: 0.85 });
  const eyeWhite = makeMat('hero_eye_w', '#ffffff', { roughness: 0.25 });
  const eyePupil = makeMat('hero_eye_p', '#111827', { roughness: 0.15 });

  // Hips / Pelvis Bone
  const hips = new THREE.Group();
  hips.name = 'Bone_Hips';
  hips.position.set(0, 0.94, 0);
  root.add(hips);
  addPart(hips, new THREE.CapsuleGeometry(0.22, 0.12, 6, 12), pants, 0, 0, 0, 0, 0, Math.PI / 2, 1, 1.05, 0.78);
  addPart(hips, new THREE.CylinderGeometry(0.27, 0.28, 0.11, 14), leather, 0, 0.08, 0, 0, 0, 0, 1.02, 1, 0.78);
  addPart(hips, new THREE.BoxGeometry(0.14, 0.11, 0.08), gold, 0, 0.08, -0.21);

  // Spine & Chest Bone
  const spine = new THREE.Group();
  spine.name = 'Bone_Spine';
  spine.position.set(0, 0.14, 0);
  hips.add(spine);
  addPart(spine, new THREE.CapsuleGeometry(0.24, 0.34, 8, 14), outfit, 0, 0.28, 0, 0, 0, 0, 1.15, 1, 0.78);
  // Chest harness straps
  addPart(spine, new THREE.BoxGeometry(0.08, 0.56, 0.42), leather, -0.15, 0.28, 0, 0, 0, 0.1);
  addPart(spine, new THREE.BoxGeometry(0.08, 0.56, 0.42), leather, 0.15, 0.28, 0, 0, 0, -0.1);
  // Adventure Backpack on back (+Z faces camera)
  addPart(spine, new THREE.BoxGeometry(0.46, 0.52, 0.22), leather, 0, 0.27, 0.25);
  addPart(spine, new THREE.CylinderGeometry(0.07, 0.07, 0.46, 10), cloth, 0, 0.56, 0.25, 0, 0, Math.PI / 2);
  addPart(spine, new THREE.BoxGeometry(0.32, 0.16, 0.06), gold, 0, 0.36, 0.37);

  // Neck & Head Bone
  const head = new THREE.Group();
  head.name = 'Bone_Head';
  head.position.set(0, 0.62, 0);
  spine.add(head);
  addPart(head, new THREE.CylinderGeometry(0.095, 0.11, 0.14, 10), skin, 0, 0.04, 0);
  addPart(head, new THREE.SphereGeometry(0.23, 16, 14), skin, 0, 0.24, -0.01, 0, 0, 0, 0.94, 1.06, 0.98);
  // Sculpted hair cap + swept back tuft
  addPart(head, new THREE.SphereGeometry(0.24, 14, 12), hair, 0, 0.31, 0.03, 0, 0, 0, 0.98, 0.82, 1.02);
  addPart(head, new THREE.ConeGeometry(0.11, 0.22, 8), hair, 0, 0.28, 0.22, 1.15, 0, 0);
  // Explorer bandana + trailing tail
  addPart(head, new THREE.TorusGeometry(0.225, 0.038, 8, 18), cloth, 0, 0.31, 0, Math.PI / 2, 0, 0);
  addPart(head, new THREE.BoxGeometry(0.07, 0.26, 0.03), cloth, -0.04, 0.22, 0.25, 0.45, 0, 0.18);
  addPart(head, new THREE.BoxGeometry(0.07, 0.22, 0.03), cloth, 0.05, 0.23, 0.25, 0.55, 0, -0.2);
  // Facial features (nose, eyes, brows)
  addPart(head, new THREE.ConeGeometry(0.032, 0.08, 6), skin, 0, 0.22, -0.23, -Math.PI / 2, 0, 0);
  addPart(head, new THREE.SphereGeometry(0.036, 8, 8), eyeWhite, -0.08, 0.25, -0.2);
  addPart(head, new THREE.SphereGeometry(0.036, 8, 8), eyeWhite, 0.08, 0.25, -0.2);
  addPart(head, new THREE.SphereGeometry(0.02, 8, 8), eyePupil, -0.08, 0.25, -0.23);
  addPart(head, new THREE.SphereGeometry(0.02, 8, 8), eyePupil, 0.08, 0.25, -0.23);

  // Arms (Shoulder -> UpperArm -> Elbow/Forearm -> Hand)
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'L' : 'R';
    const arm = new THREE.Group();
    arm.name = `Bone_Arm${suffix}`;
    arm.position.set(side * 0.34, 0.52, 0);
    spine.add(arm);
    addPart(arm, new THREE.SphereGeometry(0.11, 10, 10), outfit, 0, 0, 0);
    addPart(arm, new THREE.CapsuleGeometry(0.082, 0.22, 6, 10), outfit, 0, -0.17, 0);

    const forearm = new THREE.Group();
    forearm.name = `Bone_Forearm${suffix}`;
    forearm.position.set(0, -0.34, 0);
    arm.add(forearm);
    addPart(forearm, new THREE.SphereGeometry(0.078, 8, 8), skin, 0, 0, 0);
    addPart(forearm, new THREE.CapsuleGeometry(0.07, 0.2, 6, 10), skin, 0, -0.15, 0);
    addPart(forearm, new THREE.CylinderGeometry(0.076, 0.076, 0.08, 10), leather, 0, -0.24, 0);
    addPart(forearm, new THREE.SphereGeometry(0.08, 8, 8), skin, 0, -0.31, 0);
  }

  // Legs (Hip -> Thigh -> Knee/Shin -> Boot)
  for (const side of [-1, 1]) {
    const suffix = side < 0 ? 'L' : 'R';
    const thigh = new THREE.Group();
    thigh.name = `Bone_Thigh${suffix}`;
    thigh.position.set(side * 0.145, -0.04, 0);
    hips.add(thigh);
    addPart(thigh, new THREE.CapsuleGeometry(0.105, 0.26, 6, 10), pants, 0, -0.2, 0);

    const shin = new THREE.Group();
    shin.name = `Bone_Shin${suffix}`;
    shin.position.set(0, -0.44, 0);
    thigh.add(shin);
    addPart(shin, new THREE.SphereGeometry(0.095, 8, 8), pants, 0, 0, 0);
    addPart(shin, new THREE.CapsuleGeometry(0.088, 0.24, 6, 10), pants, 0, -0.18, 0);
    // Jungle Explorer Boot
    addPart(shin, new THREE.BoxGeometry(0.19, 0.15, 0.34), leather, 0, -0.4, -0.05);
    addPart(shin, new THREE.BoxGeometry(0.2, 0.05, 0.36), gold, 0, -0.46, -0.05);
  }

  return root;
}

// =========================================================================
// 2. REALISTIC 3D CHASING BHALU / GRIZZLY BEAR (bear.glb)
// =========================================================================
function buildBear() {
  const root = new THREE.Group();
  root.name = 'Bear_Root';

  const fur = makeMat('bear_fur', '#3b2518', { roughness: 0.92 });
  const furDark = makeMat('bear_dark', '#23150d', { roughness: 0.95 });
  const snoutMat = makeMat('bear_snout', '#7c573c', { roughness: 0.78 });
  const noseMat = makeMat('bear_nose', '#120c0a', { roughness: 0.35 });
  const clawMat = makeMat('bear_claw', '#e5dcc5', { roughness: 0.4, metalness: 0.15 });
  const eyeMat = makeMat('bear_eye', '#ff3d1f', { emissive: '#ff2200', emissiveIntensity: 1.5, roughness: 0.2 });

  const body = new THREE.Group();
  body.name = 'Bear_Body';
  body.position.set(0, 1.08, 0);
  root.add(body);

  // Heavy muscular bear torso + shoulder hump
  addPart(body, new THREE.CapsuleGeometry(0.68, 1.15, 10, 16), fur, 0, 0.05, 0, Math.PI / 2, 0, 0, 1.05, 1, 0.95);
  addPart(body, new THREE.SphereGeometry(0.72, 14, 12), furDark, 0, 0.32, -0.42, 0, 0, 0, 1.02, 0.9, 0.92);
  addPart(body, new THREE.SphereGeometry(0.22, 10, 8), furDark, 0, 0.18, 0.92); // short bear tail

  // Bear Head + Roaring Snout
  const head = new THREE.Group();
  head.name = 'Bear_Head';
  head.position.set(0, 0.36, -1.06);
  body.add(head);
  addPart(head, new THREE.SphereGeometry(0.48, 14, 12), fur, 0, 0, 0, 0, 0, 0, 1.05, 0.95, 1.05);
  addPart(head, new THREE.SphereGeometry(0.16, 10, 8), furDark, -0.34, 0.38, 0.06);
  addPart(head, new THREE.SphereGeometry(0.16, 10, 8), furDark, 0.34, 0.38, 0.06);
  // Snout + nose + fangs
  addPart(head, new THREE.CylinderGeometry(0.18, 0.27, 0.44, 12), snoutMat, 0, -0.08, -0.44, Math.PI / 2, 0, 0);
  addPart(head, new THREE.SphereGeometry(0.11, 10, 8), noseMat, 0, -0.01, -0.66);
  addPart(head, new THREE.SphereGeometry(0.065, 8, 8), eyeMat, -0.21, 0.12, -0.38);
  addPart(head, new THREE.SphereGeometry(0.065, 8, 8), eyeMat, 0.21, 0.12, -0.38);
  // Lower jaw + fangs
  const jaw = new THREE.Group();
  jaw.name = 'Bear_Jaw';
  jaw.position.set(0, -0.22, -0.25);
  head.add(jaw);
  addPart(jaw, new THREE.BoxGeometry(0.32, 0.14, 0.38), furDark, 0, -0.05, -0.15);
  addPart(jaw, new THREE.ConeGeometry(0.04, 0.14, 6), clawMat, -0.11, 0.06, -0.3);
  addPart(jaw, new THREE.ConeGeometry(0.04, 0.14, 6), clawMat, 0.11, 0.06, -0.3);

  // 4 Articulated Muscular Bear Legs with Claws
  const legs = [
    ['Bear_LegFL', -0.48, -0.08, -0.58],
    ['Bear_LegFR', 0.48, -0.08, -0.58],
    ['Bear_LegBL', -0.46, -0.08, 0.62],
    ['Bear_LegBR', 0.46, -0.08, 0.62],
  ];
  for (const [name, x, y, z] of legs) {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(x, y, z);
    body.add(leg);
    addPart(leg, new THREE.CapsuleGeometry(0.22, 0.56, 8, 12), fur, 0, -0.44, 0);
    addPart(leg, new THREE.BoxGeometry(0.34, 0.18, 0.44), furDark, 0, -0.88, -0.08);
    for (let c = -1; c <= 1; c++) {
      addPart(leg, new THREE.ConeGeometry(0.032, 0.14, 6), clawMat, c * 0.09, -0.92, -0.34, -Math.PI / 2, 0, 0);
    }
  }

  return root;
}

// =========================================================================
// 3. RUNNING JUNGLE ANIMALS (boar.glb, deer.glb, panther.glb)
//    Note: Facing +Z (running straight toward the player!)
// =========================================================================
function buildBoar() {
  const root = new THREE.Group();
  root.name = 'Boar_Root';

  const bodyMat = makeMat('boar_body', '#4e392d', { roughness: 0.88 });
  const maneMat = makeMat('boar_mane', '#261b15', { roughness: 0.95 });
  const tuskMat = makeMat('boar_tusk', '#f5ebd6', { roughness: 0.35 });
  const eyeMat = makeMat('boar_eye', '#ffaa22', { emissive: '#ff6600', emissiveIntensity: 0.9 });

  const body = new THREE.Group();
  body.name = 'Animal_Body';
  body.position.set(0, 0.68, 0);
  root.add(body);

  addPart(body, new THREE.CapsuleGeometry(0.42, 0.72, 8, 14), bodyMat, 0, 0.05, 0, Math.PI / 2, 0, 0, 0.96, 1, 1.05);
  addPart(body, new THREE.BoxGeometry(0.14, 0.22, 0.95), maneMat, 0, 0.46, 0.04); // bristled ridge
  // Head facing +Z
  addPart(body, new THREE.ConeGeometry(0.34, 0.65, 10), bodyMat, 0, 0.02, 0.78, Math.PI / 2, 0, 0);
  addPart(body, new THREE.CylinderGeometry(0.14, 0.16, 0.12, 10), maneMat, 0, -0.02, 1.08, Math.PI / 2, 0, 0);
  // Curved white tusks
  addPart(body, new THREE.ConeGeometry(0.055, 0.34, 7), tuskMat, -0.18, 0.04, 0.98, 0.45, 0, 0.42);
  addPart(body, new THREE.ConeGeometry(0.055, 0.34, 7), tuskMat, 0.18, 0.04, 0.98, 0.45, 0, -0.42);
  addPart(body, new THREE.SphereGeometry(0.045, 8, 8), eyeMat, -0.18, 0.16, 0.74);
  addPart(body, new THREE.SphereGeometry(0.045, 8, 8), eyeMat, 0.18, 0.16, 0.74);

  const legCoords = [
    ['Animal_LegFL', -0.24, -0.12, 0.36],
    ['Animal_LegFR', 0.24, -0.12, 0.36],
    ['Animal_LegBL', -0.24, -0.12, -0.36],
    ['Animal_LegBR', 0.24, -0.12, -0.36],
  ];
  for (const [name, x, y, z] of legCoords) {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(x, y, z);
    body.add(leg);
    addPart(leg, new THREE.CapsuleGeometry(0.09, 0.34, 6, 8), maneMat, 0, -0.26, 0);
  }
  return root;
}

function buildDeer() {
  const root = new THREE.Group();
  root.name = 'Deer_Root';

  const coat = makeMat('deer_coat', '#a86b3a', { roughness: 0.75 });
  const belly = makeMat('deer_belly', '#e5cca8', { roughness: 0.8 });
  const antler = makeMat('deer_antler', '#d6c4a5', { roughness: 0.55 });
  const hoof = makeMat('deer_hoof', '#1f1812', { roughness: 0.6 });

  const body = new THREE.Group();
  body.name = 'Animal_Body';
  body.position.set(0, 1.05, 0);
  root.add(body);

  addPart(body, new THREE.CapsuleGeometry(0.32, 0.85, 8, 14), coat, 0, 0, 0, Math.PI / 2, 0, 0);
  addPart(body, new THREE.SphereGeometry(0.24, 10, 8), belly, 0, -0.14, 0, 0, 0, 0, 0.9, 0.7, 1.9);
  // Long graceful neck + head facing +Z
  addPart(body, new THREE.CylinderGeometry(0.13, 0.2, 0.72, 10), coat, 0, 0.42, 0.56, 0.38, 0, 0);
  addPart(body, new THREE.BoxGeometry(0.24, 0.24, 0.48), coat, 0, 0.78, 0.82);
  addPart(body, new THREE.SphereGeometry(0.07, 8, 8), hoof, 0, 0.76, 1.08);
  // Branched antlers
  for (const side of [-1, 1]) {
    addPart(body, new THREE.CylinderGeometry(0.02, 0.035, 0.58, 6), antler, side * 0.14, 1.12, 0.7, -0.2, 0, -side * 0.32);
    addPart(body, new THREE.CylinderGeometry(0.015, 0.025, 0.28, 6), antler, side * 0.25, 1.24, 0.78, 0.35, 0, -side * 0.55);
  }

  const legCoords = [
    ['Animal_LegFL', -0.2, -0.12, 0.42],
    ['Animal_LegFR', 0.2, -0.12, 0.42],
    ['Animal_LegBL', -0.2, -0.12, -0.44],
    ['Animal_LegBR', 0.2, -0.12, -0.44],
  ];
  for (const [name, x, y, z] of legCoords) {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(x, y, z);
    body.add(leg);
    addPart(leg, new THREE.CylinderGeometry(0.065, 0.048, 0.86, 8), coat, 0, -0.44, 0);
    addPart(leg, new THREE.BoxGeometry(0.09, 0.1, 0.12), hoof, 0, -0.88, 0.02);
  }
  return root;
}

function buildPanther() {
  const root = new THREE.Group();
  root.name = 'Panther_Root';

  const coat = makeMat('panther_coat', '#14171d', { roughness: 0.48, metalness: 0.12 });
  const eyeMat = makeMat('panther_eye', '#facc15', { emissive: '#eab308', emissiveIntensity: 1.8 });

  const body = new THREE.Group();
  body.name = 'Animal_Body';
  body.position.set(0, 0.78, 0);
  root.add(body);

  addPart(body, new THREE.CapsuleGeometry(0.28, 0.96, 8, 14), coat, 0, 0, 0, Math.PI / 2, 0, 0);
  addPart(body, new THREE.SphereGeometry(0.26, 12, 10), coat, 0, 0.18, 0.72, 0, 0, 0, 0.95, 0.88, 1.15);
  addPart(body, new THREE.ConeGeometry(0.08, 0.15, 6), coat, -0.16, 0.39, 0.66);
  addPart(body, new THREE.ConeGeometry(0.08, 0.15, 6), coat, 0.16, 0.39, 0.66);
  addPart(body, new THREE.SphereGeometry(0.045, 8, 8), eyeMat, -0.11, 0.22, 0.95);
  addPart(body, new THREE.SphereGeometry(0.045, 8, 8), eyeMat, 0.11, 0.22, 0.95);
  // Sleek tail
  addPart(body, new THREE.CapsuleGeometry(0.05, 0.82, 6, 8), coat, 0, 0.16, -0.95, 0.85, 0, 0);

  const legCoords = [
    ['Animal_LegFL', -0.2, -0.1, 0.45],
    ['Animal_LegFR', 0.2, -0.1, 0.45],
    ['Animal_LegBL', -0.2, -0.1, -0.45],
    ['Animal_LegBR', 0.2, -0.1, -0.45],
  ];
  for (const [name, x, y, z] of legCoords) {
    const leg = new THREE.Group();
    leg.name = name;
    leg.position.set(x, y, z);
    body.add(leg);
    addPart(leg, new THREE.CapsuleGeometry(0.075, 0.54, 6, 8), coat, 0, -0.34, 0);
  }
  return root;
}

// =========================================================================
// 4. DISTINCT REALISTIC 3D POWER-UP GLB MODELS (8 unique shapes)
// =========================================================================
function buildPowerMagnet() {
  const g = new THREE.Group();
  g.name = 'Power_Magnet';
  const red = makeMat('mag_red', '#ef4444', { metalness: 0.45, roughness: 0.28, emissive: '#991b1b', emissiveIntensity: 0.45 });
  const silver = makeMat('mag_silver', '#e2e8f0', { metalness: 0.88, roughness: 0.2 });
  // U-shape horseshoe arc + twin poles
  addPart(g, new THREE.TorusGeometry(0.32, 0.11, 10, 20, Math.PI), red, 0, 0.22, 0, 0, 0, Math.PI);
  addPart(g, new THREE.CylinderGeometry(0.11, 0.11, 0.36, 12), red, -0.32, 0.4, 0);
  addPart(g, new THREE.CylinderGeometry(0.11, 0.11, 0.36, 12), red, 0.32, 0.4, 0);
  addPart(g, new THREE.CylinderGeometry(0.115, 0.115, 0.16, 12), silver, -0.32, 0.64, 0);
  addPart(g, new THREE.CylinderGeometry(0.115, 0.115, 0.16, 12), silver, 0.32, 0.64, 0);
  return g;
}

function buildPowerShield() {
  const g = new THREE.Group();
  g.name = 'Power_Shield';
  const emerald = makeMat('sh_em', '#10b981', { metalness: 0.4, roughness: 0.25, emissive: '#047857', emissiveIntensity: 0.6 });
  const gold = makeMat('sh_gold', '#f5b916', { metalness: 0.85, roughness: 0.22 });
  const core = makeMat('sh_core', '#6ee7b7', { emissive: '#34d399', emissiveIntensity: 1.2, roughness: 0.15 });
  addPart(g, new THREE.CylinderGeometry(0.5, 0.34, 0.12, 6), emerald, 0, 0.42, 0, Math.PI / 2, 0, 0);
  addPart(g, new THREE.TorusGeometry(0.46, 0.06, 8, 6), gold, 0, 0.42, 0, 0, 0, Math.PI / 6);
  addPart(g, new THREE.OctahedronGeometry(0.18, 0), core, 0, 0.42, 0.09);
  return g;
}

function buildPowerSpeed() {
  const g = new THREE.Group();
  g.name = 'Power_Speed';
  const bolt = makeMat('spd_bolt', '#facc15', { metalness: 0.5, roughness: 0.2, emissive: '#f59e0b', emissiveIntensity: 0.9 });
  const ring = makeMat('spd_ring', '#38bdf8', { emissive: '#0284c7', emissiveIntensity: 0.8, roughness: 0.25 });
  // Stylized 3D lightning bolt + energy ring
  addPart(g, new THREE.BoxGeometry(0.22, 0.48, 0.14), bolt, 0.08, 0.62, 0, 0, 0, -0.35);
  addPart(g, new THREE.BoxGeometry(0.32, 0.14, 0.14), bolt, 0.0, 0.42, 0);
  addPart(g, new THREE.ConeGeometry(0.18, 0.48, 4), bolt, -0.08, 0.18, 0, 0, 0, 2.8);
  addPart(g, new THREE.TorusGeometry(0.52, 0.035, 8, 22), ring, 0, 0.42, 0, 0.4, 0.2, 0);
  return g;
}

function buildPowerMegaJump() {
  const g = new THREE.Group();
  g.name = 'Power_MegaJump';
  const wing = makeMat('mj_wing', '#f8fafc', { emissive: '#a7f3d0', emissiveIntensity: 0.55, roughness: 0.3 });
  const gold = makeMat('mj_gold', '#f5b916', { metalness: 0.82, roughness: 0.25 });
  // Spring coil + twin angelic wings
  addPart(g, new THREE.CylinderGeometry(0.16, 0.16, 0.45, 10), gold, 0, 0.32, 0);
  for (const side of [-1, 1]) {
    addPart(g, new THREE.BoxGeometry(0.48, 0.14, 0.06), wing, side * 0.34, 0.54, 0, 0, 0, side * 0.38);
    addPart(g, new THREE.BoxGeometry(0.38, 0.11, 0.06), wing, side * 0.28, 0.38, 0, 0, 0, side * 0.2);
  }
  return g;
}

function buildPowerMultiplier() {
  const g = new THREE.Group();
  g.name = 'Power_Multiplier';
  const gold = makeMat('mul_gold', '#fbbf24', { metalness: 0.85, roughness: 0.2, emissive: '#b45309', emissiveIntensity: 0.4 });
  const em = makeMat('mul_em', '#10b981', { emissive: '#059669', emissiveIntensity: 0.8 });
  addPart(g, new THREE.TorusGeometry(0.46, 0.075, 10, 22), gold, 0, 0.42, 0);
  // Crisp 3D 'X' emblem inside golden ring
  addPart(g, new THREE.BoxGeometry(0.58, 0.13, 0.14), em, 0, 0.42, 0, 0, 0, Math.PI / 4);
  addPart(g, new THREE.BoxGeometry(0.58, 0.13, 0.14), em, 0, 0.42, 0, 0, 0, -Math.PI / 4);
  return g;
}

function buildPowerGemBonus() {
  const g = new THREE.Group();
  g.name = 'Power_GemBonus';
  const cyan = makeMat('gb_cyan', '#22d3ee', { metalness: 0.35, roughness: 0.14, emissive: '#0891b2', emissiveIntensity: 1.0 });
  const gold = makeMat('gb_gold', '#f5b916', { metalness: 0.8, roughness: 0.25 });
  addPart(g, new THREE.CylinderGeometry(0.32, 0.38, 0.12, 8), gold, 0, 0.12, 0);
  addPart(g, new THREE.OctahedronGeometry(0.28, 0), cyan, 0, 0.48, 0, 0, 0, 0, 0.85, 1.3, 0.85);
  addPart(g, new THREE.OctahedronGeometry(0.18, 0), cyan, -0.24, 0.34, 0.06, 0, 0, 0.4);
  addPart(g, new THREE.OctahedronGeometry(0.18, 0), cyan, 0.24, 0.34, -0.06, 0, 0, -0.4);
  return g;
}

function buildPowerInvincible() {
  const g = new THREE.Group();
  g.name = 'Power_Invincible';
  const star = makeMat('inv_star', '#fef08a', { emissive: '#facc15', emissiveIntensity: 1.2, roughness: 0.18 });
  const ring = makeMat('inv_ring', '#c084fc', { metalness: 0.7, roughness: 0.22, emissive: '#9333ea', emissiveIntensity: 0.7 });
  addPart(g, new THREE.OctahedronGeometry(0.26, 0), star, 0, 0.45, 0);
  addPart(g, new THREE.TorusGeometry(0.45, 0.045, 8, 22), ring, 0, 0.45, 0, Math.PI / 3, 0.3, 0);
  addPart(g, new THREE.TorusGeometry(0.45, 0.045, 8, 22), ring, 0, 0.45, 0, -Math.PI / 3, -0.3, 0);
  return g;
}

function buildPowerScore() {
  const g = new THREE.Group();
  g.name = 'Power_Score';
  const gold = makeMat('sc_gold', '#f5b916', { metalness: 0.88, roughness: 0.2, emissive: '#a16207', emissiveIntensity: 0.35 });
  const base = makeMat('sc_base', '#1e293b', { roughness: 0.5, metalness: 0.3 });
  // Realistic 3D Trophy Cup
  addPart(g, new THREE.CylinderGeometry(0.28, 0.34, 0.14, 12), base, 0, 0.08, 0);
  addPart(g, new THREE.CylinderGeometry(0.08, 0.12, 0.24, 10), gold, 0, 0.26, 0);
  addPart(g, new THREE.CylinderGeometry(0.32, 0.16, 0.38, 14), gold, 0, 0.56, 0);
  addPart(g, new THREE.TorusGeometry(0.14, 0.035, 8, 14), gold, -0.3, 0.58, 0);
  addPart(g, new THREE.TorusGeometry(0.14, 0.035, 8, 14), gold, 0.3, 0.58, 0);
  return g;
}

// =========================================================================
// 5. COLLECTIBLES (coin.glb, gem.glb, chest.glb)
// =========================================================================
function buildCoin() {
  const g = new THREE.Group();
  g.name = 'Collectible_Coin';
  const gold = makeMat('coin_gold', '#facc15', { metalness: 0.88, roughness: 0.2, emissive: '#92400e', emissiveIntensity: 0.35 });
  const shine = makeMat('coin_core', '#fef08a', { metalness: 0.9, roughness: 0.15, emissive: '#f59e0b', emissiveIntensity: 0.55 });
  addPart(g, new THREE.CylinderGeometry(0.34, 0.34, 0.1, 18), gold, 0, 0, 0, Math.PI / 2, 0, 0);
  addPart(g, new THREE.TorusGeometry(0.32, 0.045, 8, 18), gold, 0, 0, 0);
  addPart(g, new THREE.OctahedronGeometry(0.14, 0), shine, 0, 0, 0, 0, 0, 0, 1, 1, 0.45);
  return g;
}

function buildGem() {
  const g = new THREE.Group();
  g.name = 'Collectible_Gem';
  const gem = makeMat('gem_mat', '#2dd4bf', { metalness: 0.35, roughness: 0.12, emissive: '#0d9488', emissiveIntensity: 1.05 });
  addPart(g, new THREE.OctahedronGeometry(0.42, 0), gem, 0, 0, 0, 0, 0, 0, 0.9, 1.25, 0.9);
  return g;
}

function buildChest() {
  const g = new THREE.Group();
  g.name = 'Collectible_Chest';
  const wood = makeMat('ch_wood', '#7c3f1c', { roughness: 0.72 });
  const gold = makeMat('ch_gold', '#f5b916', { metalness: 0.85, roughness: 0.24, emissive: '#a16207', emissiveIntensity: 0.3 });
  addPart(g, new THREE.BoxGeometry(0.92, 0.56, 0.62), wood, 0, 0.28, 0);
  addPart(g, new THREE.CylinderGeometry(0.31, 0.31, 0.92, 12, 1, false, 0, Math.PI), wood, 0, 0.56, 0, 0, 0, Math.PI / 2);
  addPart(g, new THREE.BoxGeometry(0.96, 0.1, 0.66), gold, 0, 0.56, 0);
  addPart(g, new THREE.BoxGeometry(0.14, 0.62, 0.66), gold, -0.32, 0.34, 0);
  addPart(g, new THREE.BoxGeometry(0.14, 0.62, 0.66), gold, 0.32, 0.34, 0);
  addPart(g, new THREE.BoxGeometry(0.18, 0.2, 0.08), gold, 0, 0.5, 0.33);
  return g;
}

// Generate all 16 .glb files
exportToGLB(buildHero(), 'hero.glb');
exportToGLB(buildBear(), 'bear.glb');
exportToGLB(buildBoar(), 'boar.glb');
exportToGLB(buildDeer(), 'deer.glb');
exportToGLB(buildPanther(), 'panther.glb');
exportToGLB(buildPowerMagnet(), 'power_magnet.glb');
exportToGLB(buildPowerShield(), 'power_shield.glb');
exportToGLB(buildPowerSpeed(), 'power_speed.glb');
exportToGLB(buildPowerMegaJump(), 'power_megajump.glb');
exportToGLB(buildPowerMultiplier(), 'power_multiplier.glb');
exportToGLB(buildPowerGemBonus(), 'power_gembonus.glb');
exportToGLB(buildPowerInvincible(), 'power_invincible.glb');
exportToGLB(buildPowerScore(), 'power_score.glb');
exportToGLB(buildCoin(), 'coin.glb');
exportToGLB(buildGem(), 'gem.glb');
exportToGLB(buildChest(), 'chest.glb');

console.log(`All 16 3D .glb models created in ${OUT_DIR}`);
