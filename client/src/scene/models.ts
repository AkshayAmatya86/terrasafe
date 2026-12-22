import * as THREE from 'three';

/**
 * Composite 6-part Safe Shelter / Emergency Helipad structure grounded at bottom-center (y = 0).
 */
export function buildShelterModel(isSelected: boolean, isSafe: boolean): THREE.Group {
  const group = new THREE.Group();
  const accentHex = isSelected ? 0x10b981 : isSafe ? 0x38bdf8 : 0xf59e0b;

  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x3f4752,
    roughness: 0.85,
    metalness: 0.12,
  });
  const domeMat = new THREE.MeshStandardMaterial({
    color: 0xe6edf5,
    roughness: 0.32,
    metalness: 0.25,
  });
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x1f2733,
    roughness: 0.48,
    metalness: 0.65,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: isSelected ? 1.5 : 0.85,
    roughness: 0.2,
    metalness: 0.3,
  });
  const padMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.42,
    metalness: 0.15,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  // 1. Foundation concrete plinth (sinks slightly below y=0 so slopes never leave a gap)
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.72, 0.9, 8), plinthMat);
  plinth.position.y = -0.1;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  // 2. Helipad / safety ring collar
  const padRing = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.28, 24), padMat);
  padRing.rotation.x = -Math.PI / 2;
  padRing.position.y = 0.37;
  group.add(padRing);

  // 3. Structural dark base collar
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.95, 0.32, 12), collarMat);
  collar.position.y = 0.5;
  collar.castShadow = true;
  group.add(collar);

  // 4. Geodesic-style emergency dome shell
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.84, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    domeMat,
  );
  dome.position.y = 0.64;
  dome.castShadow = true;
  group.add(dome);

  // 5. Roof telemetry mast & collar
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 2.2, 8), collarMat);
  mast.position.y = 2.15;
  group.add(mast);

  // 6. Beacon crown sphere (distinct high-visibility landmark)
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(isSelected ? 0.34 : 0.25, 12, 10),
    beaconMat,
  );
  beacon.position.y = 3.32;
  group.add(beacon);

  // Store dynamic material reference for quick tint updates
  group.userData = { beaconMat, padMat, beacon };
  return group;
}

/**
 * Composite 4-part Evacuee Origin Beacon grounded at bottom-center (y = 0).
 */
export function buildOriginMarker(): THREE.Group {
  const group = new THREE.Group();

  const baseMat = new THREE.MeshStandardMaterial({
    color: 0x1e2530,
    roughness: 0.5,
    metalness: 0.72,
  });
  const amberMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xf59e0b,
    emissiveIntensity: 1.25,
    roughness: 0.22,
    metalness: 0.25,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.55,
    roughness: 0.28,
    metalness: 0.4,
  });

  // 1. Anchored base pad (sinks slightly below y=0 for slope grounding)
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 1.15, 0.7, 16), baseMat);
  pad.position.y = -0.15;
  pad.castShadow = true;
  group.add(pad);

  // 2. Concentric locator ring
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.1, 8, 24), ringMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.26;
  group.add(ring);

  // 3. Slender vertical beacon shaft
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.16, 2.35, 10), baseMat);
  spire.position.y = 1.3;
  group.add(spire);

  // 4. Faceted diamond locator crown
  const crown = new THREE.Mesh(new THREE.OctahedronGeometry(0.46, 0), amberMat);
  crown.position.y = 2.85;
  crown.scale.set(0.85, 1.28, 0.85);
  group.add(crown);

  group.userData = { crown };
  return group;
}

/**
 * Builds a clean multi-tier conifer geometry for instanced vegetation on gentle lower slopes.
 */
export function buildPineTreeParts(): {
  trunkGeo: THREE.BufferGeometry;
  foliageGeo: THREE.BufferGeometry;
} {
  const trunkGeo = new THREE.CylinderGeometry(0.07, 0.11, 0.55, 5);
  trunkGeo.translate(0, 0.275, 0);

  // Merge two stacked cones into a single BufferGeometry for low draw calls
  const lower = new THREE.ConeGeometry(0.46, 1.05, 6);
  lower.translate(0, 0.9, 0);
  const upper = new THREE.ConeGeometry(0.32, 0.9, 6);
  upper.translate(0, 1.48, 0);

  const lPos = lower.getAttribute('position');
  const uPos = upper.getAttribute('position');
  const lNorm = lower.getAttribute('normal');
  const uNorm = upper.getAttribute('normal');

  const lNonIdx = lower.index ? lower.toNonIndexed() : lower;
  const uNonIdx = upper.index ? upper.toNonIndexed() : upper;
  const lp = lNonIdx.getAttribute('position');
  const up = uNonIdx.getAttribute('position');
  const ln = lNonIdx.getAttribute('normal');
  const un = uNonIdx.getAttribute('normal');

  const totalVerts = lp.count + up.count;
  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedNorm = new Float32Array(totalVerts * 3);
  mergedPos.set(lp.array as Float32Array, 0);
  mergedPos.set(up.array as Float32Array, lp.count * 3);
  mergedNorm.set(ln.array as Float32Array, 0);
  mergedNorm.set(un.array as Float32Array, ln.count * 3);

  const foliageGeo = new THREE.BufferGeometry();
  foliageGeo.setAttribute('position', new THREE.BufferAttribute(mergedPos, 3));
  foliageGeo.setAttribute('normal', new THREE.BufferAttribute(mergedNorm, 3));

  // Dispose temporaries safely
  void lPos;
  void uPos;
  void lNorm;
  void uNorm;
  lower.dispose();
  upper.dispose();
  if (lNonIdx !== lower) lNonIdx.dispose();
  if (uNonIdx !== upper) uNonIdx.dispose();

  return { trunkGeo, foliageGeo };
}
