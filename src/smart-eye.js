/**
 * Modular Layered Smart Eye & Male Mouth Engine
 * Layers per eye:
 *   1. Solid Sclera (opaque white, smooth rounded shape, never transparent cutout)
 *   2. Brown Iris
 *   3. Pupil (scalable)
 *   4. Highlight reflections
 *   5. Clipping Mask (exact smooth eye contour)
 *   6. Upper & Lower Eyelids
 *   7. Eyebrow
 */
export const EXPRESSIONS = [
  'normal', 'half', 'closed', 'happy', 'surprise', 'angry', 'sad', 'serious'
];

export const VISEMES = ['MBP', 'A', 'IE', 'OU', 'smile', 'neutral', 'laugh', 'sad'];

export function drawSmartFace(ctx, w, h, state) {
  ctx.clearRect(0, 0, w, h);

  const eyeY = h * 0.42;
  const eyeGap = w * 0.22;
  const eyeRx = w * 0.115;
  const eyeRy = h * 0.15;

  const expr = state.expression || 'normal';
  const blinkL = Math.max(state.blinkL || 0, state.blink || 0);
  const blinkR = Math.max(state.blinkR || 0, state.blink || 0);

  drawOneEye(ctx, w / 2 - eyeGap, eyeY, eyeRx, eyeRy, -1, expr, blinkL, state);
  drawOneEye(ctx, w / 2 + eyeGap, eyeY, eyeRx, eyeRy,  1, expr, blinkR, state);

  // Male mouth (line / cavity, no colored lipstick)
  drawMaleMouth(ctx, w / 2, h * 0.76, w * 0.20, h * 0.12, state.viseme || 'neutral', state.mouthOpen || 0, expr);
}

function drawOneEye(ctx, cx, cy, rx, ry, side, expr, blink, state) {
  // Expression openness & lid tilt
  let open = 1.0 - blink;
  let upperTilt = 0;
  let lowerLift = 0;
  let browY = -ry * 1.48;
  let browTilt = 0;

  if (expr === 'half') { open *= 0.55; }
  if (expr === 'closed') { open = 0; }
  if (expr === 'happy') { open = Math.min(open, 0.22); lowerLift = 0.55; browY -= ry * 0.22; }
  if (expr === 'surprise') { open = Math.min(1.15, open * 1.15); browY -= ry * 0.45; }
  if (expr === 'angry') { open *= 0.78; upperTilt = side * -0.28; browTilt = side * -0.35; browY += ry * 0.25; }
  if (expr === 'sad') { open *= 0.85; upperTilt = side * 0.24; browTilt = side * 0.28; browY -= ry * 0.1; }
  if (expr === 'serious') { open *= 0.68; browY += ry * 0.18; browTilt = side * -0.14; }

  // 1. Eyebrow
  ctx.save();
  ctx.translate(cx, cy + browY);
  ctx.rotate(browTilt);
  ctx.strokeStyle = '#231f20';
  ctx.lineWidth = Math.max(4, ry * 0.26);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-rx * 0.9, Math.abs(browTilt) * 3);
  ctx.quadraticCurveTo(0, -ry * 0.22, rx * 0.9, Math.abs(browTilt) * 2);
  ctx.stroke();
  ctx.restore();

  // Closed eye arc
  if (open <= 0.08) {
    ctx.save();
    ctx.strokeStyle = '#1f1b1a';
    ctx.lineWidth = Math.max(3, ry * 0.20);
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (expr === 'happy') {
      ctx.moveTo(cx - rx * 0.88, cy + ry * 0.18);
      ctx.quadraticCurveTo(cx, cy - ry * 0.45, cx + rx * 0.88, cy + ry * 0.18);
    } else {
      ctx.moveTo(cx - rx * 0.88, cy + ry * 0.08);
      ctx.quadraticCurveTo(cx, cy + ry * 0.35, cx + rx * 0.88, cy + ry * 0.08);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  const effRy = ry * Math.min(1.12, Math.max(0.18, open));

  // Build smooth clipping mask path (Layer 5)
  const traceEyeContour = () => {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, effRy, upperTilt * 0.35, 0, Math.PI * 2);
  };

  // Layer 1: Solid opaque Sclera (white eye) - zero transparency inside
  ctx.save();
  traceEyeContour();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.clip();

  // Subtle top lid inner shadow on sclera
  const grad = ctx.createLinearGradient(cx, cy - effRy, cx, cy + effRy);
  grad.addColorStop(0, 'rgba(195,205,220,0.55)');
  grad.addColorStop(0.28, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(cx - rx, cy - effRy, rx * 2, effRy * 2);

  // Layer 2: Full Brown Iris (moves inside mask without leaving holes)
  const gx = (state.gazeX || 0) * rx * 0.36;
  const gy = (state.gazeY || 0) * ry * 0.28;
  const ix = cx + gx;
  const iy = cy + gy;
  const irisR = Math.min(rx, ry) * 0.62;

  const irisGrad = ctx.createRadialGradient(ix, iy - irisR * 0.15, irisR * 0.1, ix, iy, irisR);
  irisGrad.addColorStop(0, '#7c4a26');
  irisGrad.addColorStop(0.65, '#4b2a14');
  irisGrad.addColorStop(1, '#26140a');
  ctx.beginPath();
  ctx.arc(ix, iy, irisR, 0, Math.PI * 2);
  ctx.fillStyle = irisGrad;
  ctx.fill();

  // Layer 3: Pupil
  const pupilScale = state.pupilScale || 1.0;
  const pupilR = irisR * 0.48 * pupilScale;
  ctx.beginPath();
  ctx.arc(ix, iy, pupilR, 0, Math.PI * 2);
  ctx.fillStyle = '#120d0a';
  ctx.fill();

  // Layer 4: Highlights
  ctx.beginPath();
  ctx.arc(ix - irisR * 0.28, iy - irisR * 0.30, irisR * 0.20, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(ix + irisR * 0.24, iy + irisR * 0.24, irisR * 0.10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fill();

  // Layer 6: Lower lid soft cheek push when smiling
  if (lowerLift > 0) {
    ctx.fillStyle = '#f5dcc8';
    ctx.beginPath();
    ctx.ellipse(cx, cy + effRy * (1.25 - lowerLift * 0.35), rx * 1.15, effRy * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // Clean crisp upper eyelid contour
  ctx.save();
  traceEyeContour();
  ctx.strokeStyle = '#1c1917';
  ctx.lineWidth = Math.max(2.2, ry * 0.08);
  ctx.stroke();

  // Thick chibi upper lash arc
  ctx.beginPath();
  ctx.ellipse(cx, cy - effRy * 0.05, rx * 1.02, effRy * 0.96, upperTilt * 0.35, Math.PI * 1.06, Math.PI * 1.94);
  ctx.strokeStyle = '#1a1514';
  ctx.lineWidth = Math.max(4, ry * 0.22);
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawMaleMouth(ctx, cx, cy, mw, mh, viseme, mouthOpen, expr) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const open = Math.max(mouthOpen, viseme === 'A' ? 0.78 : viseme === 'OU' ? 0.55 : viseme === 'IE' ? 0.42 : viseme === 'laugh' ? 0.9 : 0);

  if (open > 0.16 && viseme !== 'MBP') {
    const rw = viseme === 'OU' ? mw * 0.42 : viseme === 'IE' ? mw * 0.85 : mw * 0.72;
    const rh = mh * (0.45 + open * 0.75);
    ctx.beginPath();
    if (expr === 'sad' || expr === 'angry') {
      ctx.roundRect(-rw / 2, -rh * 0.35, rw, rh * 0.85, 8);
    } else {
      ctx.moveTo(-rw / 2, -rh * 0.28);
      ctx.quadraticCurveTo(0, -rh * 0.36, rw / 2, -rh * 0.28);
      ctx.quadraticCurveTo(rw * 0.46, rh * 0.65, 0, rh * 0.65);
      ctx.quadraticCurveTo(-rw * 0.46, rh * 0.65, -rw / 2, -rh * 0.28);
    }
    ctx.fillStyle = '#4a1b1f';
    ctx.fill();
    ctx.save();
    ctx.clip();
    // Upper teeth bar
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(-rw * 0.42, -rh * 0.34, rw * 0.84, rh * 0.26);
    // Tongue hint
    ctx.beginPath();
    ctx.ellipse(0, rh * 0.55, rw * 0.34, rh * 0.28, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#d96b6b';
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#231f20';
    ctx.lineWidth = 3;
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#231f20';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    if (expr === 'happy' || viseme === 'smile') {
      ctx.moveTo(-mw * 0.55, -mh * 0.08);
      ctx.quadraticCurveTo(0, mh * 0.42, mw * 0.55, -mh * 0.08);
    } else if (expr === 'sad') {
      ctx.moveTo(-mw * 0.48, mh * 0.22);
      ctx.quadraticCurveTo(0, -mh * 0.22, mw * 0.48, mh * 0.22);
    } else if (expr === 'angry' || expr === 'serious') {
      ctx.moveTo(-mw * 0.45, mh * 0.06);
      ctx.lineTo(mw * 0.45, mh * 0.02);
    } else {
      ctx.moveTo(-mw * 0.46, 0);
      ctx.quadraticCurveTo(0, mh * 0.12, mw * 0.46, 0);
    }
    ctx.stroke();
  }

  ctx.restore();
}
