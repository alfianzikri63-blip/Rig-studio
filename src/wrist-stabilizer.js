export function fixWristTwist(THREE, forearmBone, handBone, opts = {}) {
  if (!forearmBone || !handBone) return;
  const { maxWristTwistDeg = 22, transferRatio = 0.65, twistAxis = 'y' } = opts;

  const axis = new THREE.Vector3(
    twistAxis === 'x' ? 1 : 0,
    twistAxis === 'y' ? 1 : 0,
    twistAxis === 'z' ? 1 : 0
  );

  const q = handBone.quaternion;
  const dot = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const twistQ = new THREE.Quaternion(axis.x * dot, axis.y * dot, axis.z * dot, q.w).normalize();
  const invTwist = twistQ.clone().invert();
  const swingQ = q.clone().multiply(invTwist);

  let angle = 2 * Math.atan2(
    twistQ.x * axis.x + twistQ.y * axis.y + twistQ.z * axis.z,
    twistQ.w
  );
  if (angle > Math.PI) angle -= 2 * Math.PI;
  if (angle < -Math.PI) angle += 2 * Math.PI;

  const maxRad = THREE.MathUtils.degToRad(maxWristTwistDeg);
  const clamped = THREE.MathUtils.clamp(angle, -maxRad, maxRad);
  const excess = angle - clamped;

  if (Math.abs(excess) > 1e-4) {
    const transferQ = new THREE.Quaternion().setFromAxisAngle(axis, excess * transferRatio);
    forearmBone.quaternion.multiply(transferQ);
  }

  twistQ.setFromAxisAngle(axis, clamped);
  handBone.quaternion.copy(swingQ).multiply(twistQ).normalize();
}

export function detectWristPairs(root) {
  const bones = [];
  root.traverse((obj) => {
    if (obj.isBone) bones.push({ name: obj.name.toLowerCase(), bone: obj });
  });
  const find = (parts) => bones.find((b) => parts.every((p) => b.name.includes(p)))?.bone || null;
  const pairs = [];
  const lFa = find(['left', 'forearm']) || find(['forearm', 'l']);
  const lHd = find(['left', 'hand']) || find(['hand', 'l']);
  const rFa = find(['right', 'forearm']) || find(['forearm', 'r']);
  const rHd = find(['right', 'hand']) || find(['hand', 'r']);
  if (lFa && lHd) pairs.push({ side: 'L', forearm: lFa, hand: lHd });
  if (rFa && rHd) pairs.push({ side: 'R', forearm: rFa, hand: rHd });
  return pairs;
}
