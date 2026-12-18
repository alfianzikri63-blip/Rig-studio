/**
 * Face Pack Loader (PNG layered assets with opaque white sclera)
 * Supports:
 *   1. Built-in packs: ./public/face-packs/male-chibi-v1, ./public/face-packs/female-chibi-v1
 *   2. Custom uploaded ZIP files containing manifest.json + eyes/, layers/, brows/, mouth/
 */
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load ' + src));
    img.src = src;
  });
}

export async function loadBuiltInFacePack(packId) {
  const base = `./public/face-packs/${packId}`;
  const res = await fetch(`${base}/manifest.json`);
  if (!res.ok) throw new Error(`Manifest not found for ${packId}`);
  const manifest = await res.json();
  const images = {};

  const jobs = [];
  for (const [k, rel] of Object.entries(manifest.eyes || {})) {
    jobs.push(loadImage(`${base}/${rel}`).then((im) => { images[`eye_${k}`] = im; }).catch(() => {}));
  }
  for (const [k, rel] of Object.entries(manifest.brows || {})) {
    jobs.push(loadImage(`${base}/${rel}`).then((im) => { images[`brow_${k}`] = im; }).catch(() => {}));
  }
  for (const [k, rel] of Object.entries(manifest.mouth || {})) {
    jobs.push(loadImage(`${base}/${rel}`).then((im) => { images[`mouth_${k}`] = im; }).catch(() => {}));
  }
  for (const [k, obj] of Object.entries(manifest.layers || {})) {
    if (obj.sclera) jobs.push(loadImage(`${base}/${obj.sclera}`).then((im) => { images[`layer_sclera_${k}`] = im; }).catch(() => {}));
    if (obj.iris) jobs.push(loadImage(`${base}/${obj.iris}`).then((im) => { images[`layer_iris_${k}`] = im; }).catch(() => {}));
    if (obj.mask) jobs.push(loadImage(`${base}/${obj.mask}`).then((im) => { images[`layer_mask_${k}`] = im; }).catch(() => {}));
  }
  await Promise.all(jobs);
  return { id: manifest.id || packId, manifest, images };
}

export async function loadFacePackFromZip(file) {
  const { default: JSZip } = await import('https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm');
  const zip = await JSZip.loadAsync(file);

  const manifestEntry = Object.keys(zip.files).find((p) => p.endsWith('manifest.json') && !zip.files[p].dir);
  if (!manifestEntry) throw new Error('File ZIP tidak memiliki manifest.json');
  const prefix = manifestEntry.slice(0, manifestEntry.length - 'manifest.json'.length);
  const manifest = JSON.parse(await zip.files[manifestEntry].async('string'));
  const images = {};

  const loadZipImg = async (rel) => {
    const entry = zip.files[prefix + rel];
    if (!entry) return null;
    const blob = await entry.async('blob');
    const url = URL.createObjectURL(blob);
    return await loadImage(url);
  };

  for (const [k, rel] of Object.entries(manifest.eyes || {})) {
    const im = await loadZipImg(rel); if (im) images[`eye_${k}`] = im;
  }
  for (const [k, rel] of Object.entries(manifest.brows || {})) {
    const im = await loadZipImg(rel); if (im) images[`brow_${k}`] = im;
  }
  for (const [k, rel] of Object.entries(manifest.mouth || {})) {
    const im = await loadZipImg(rel); if (im) images[`mouth_${k}`] = im;
  }
  for (const [k, obj] of Object.entries(manifest.layers || {})) {
    if (obj.sclera) { const im = await loadZipImg(obj.sclera); if (im) images[`layer_sclera_${k}`] = im; }
    if (obj.iris) { const im = await loadZipImg(obj.iris); if (im) images[`layer_iris_${k}`] = im; }
    if (obj.mask) { const im = await loadZipImg(obj.mask); if (im) images[`layer_mask_${k}`] = im; }
  }
  return { id: manifest.id || file.name, manifest, images };
}

export function drawFaceFromPack(ctx, w, h, pack, state) {
  ctx.clearRect(0, 0, w, h);
  const imgs = pack.images;
  const expr = state.expression || 'normal';
  const blinkL = Math.max(state.blinkL || 0, state.blink || 0) > 0.5;
  const blinkR = Math.max(state.blinkR || 0, state.blink || 0) > 0.5;

  const eW = w * 0.28;
  const eH = eW;
  const bW = w * 0.28;
  const bH = bW * 0.5;
  const leftCx = w * 0.28;
  const rightCx = w * 0.72;
  const eyeCy = h * 0.45;
  const browCy = h * 0.21;

  const drawSide = (side, cx, isBlink) => {
    const useExpr = isBlink ? 'closed' : expr;
    const key = `${side}_${useExpr}`;
    const browIm = imgs[`brow_${side}_${expr}`] || imgs[`brow_${side}_normal`];
    if (browIm) ctx.drawImage(browIm, cx - bW / 2, browCy - bH / 2, bW, bH);

    // Modular layered eye (solid white sclera + moving iris + combined outline)
    const sclera = imgs[`layer_sclera_${key}`];
    const iris = imgs[`layer_iris_${key}`];
    const combined = imgs[`eye_${key}`] || imgs[`eye_${side}_normal`];
    if (sclera && iris) {
      ctx.drawImage(sclera, cx - eW / 2, eyeCy - eH / 2, eW, eH);
      const gx = (state.gazeX || 0) * eW * 0.11;
      const gy = (state.gazeY || 0) * eH * 0.08;
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, eyeCy + eH * 0.02, eW * 0.34, eH * 0.28, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(iris, cx - eW / 2 + gx, eyeCy - eH / 2 + gy, eW, eH);
      ctx.restore();
      if (combined) {
        // Draw only lash contour on top or fallback cleanly
        ctx.drawImage(combined, cx - eW / 2, eyeCy - eH / 2, eW, eH);
      }
    } else if (combined) {
      ctx.drawImage(combined, cx - eW / 2, eyeCy - eH / 2, eW, eH);
    }
  };

  drawSide('L', leftCx, blinkL);
  drawSide('R', rightCx, blinkR);

  // Mouth
  const vis = state.mouthOpen > 0.25 && state.viseme === 'neutral' ? 'A' : (state.viseme || 'neutral');
  const mIm = imgs[`mouth_${vis}`] || imgs['mouth_neutral'];
  if (mIm) {
    const mW = w * 0.34;
    const mH = mW * 0.625;
    ctx.drawImage(mIm, w / 2 - mW / 2, h * 0.77 - mH / 2, mW, mH);
  }
}
