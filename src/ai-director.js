const ALLOWED_POSES = ['idle', 'wave', 'talk', 'point', 'walk', 'cheer', 'a-pose'];
const ALLOWED_EXPRS = ['normal', 'half', 'closed', 'happy', 'surprise', 'angry', 'sad', 'serious'];
const ALLOWED_CAMS = ['full', 'medium', 'closeup', 'angle45'];

export function buildLocalFallbackTimeline(script, durationSec = 10) {
  const clean = (script || '').trim();
  const sentences = clean
    ? clean.split(/(?<=[.!?\n])\s+/).filter(Boolean)
    : ['Halo! Selamat datang di SW Animation Studio.'];

  const dur = Math.max(3, Number(durationSec) || 10);
  const seg = dur / sentences.length;
  const cues = sentences.map((text, i) => {
    const start = Number((i * seg).toFixed(2));
    const end = Number(((i + 1) * seg).toFixed(2));
    const lower = text.toLowerCase();
    let expression = 'normal';
    let pose = 'talk';
    let camera = i === 0 ? 'full' : i % 2 === 1 ? 'medium' : 'closeup';
    if (/halo|hai|selamat|hore|mantap|keren/.test(lower)) { expression = 'happy'; pose = i === 0 ? 'wave' : 'cheer'; }
    else if (/wah|kaget|serius?|astaga|\!/.test(lower)) { expression = 'surprise'; pose = 'point'; }
    else if (/marah|jangan|kesal/.test(lower)) { expression = 'angry'; pose = 'point'; }
    else if (/sedih|maaf|gagal/.test(lower)) { expression = 'sad'; pose = 'idle'; }
    return {
      start, end, pose, expression, camera,
      gazeX: (i % 3 === 0 ? 0 : i % 3 === 1 ? -0.35 : 0.35),
      gazeY: 0,
      subtitle: text.trim()
    };
  });
  return { source: 'local-fallback', duration: dur, cues };
}

export async function generateAIDirectorTimeline({ apiKey, script, durationSec }) {
  if (!apiKey || !apiKey.trim()) {
    return buildLocalFallbackTimeline(script, durationSec);
  }

  const prompt = `You are an AI Animation Director for a 3D chibi cartoon studio.
Convert the following Indonesian script into a structured JSON timeline lasting ${durationSec} seconds.
Allowed poses: ${ALLOWED_POSES.join(', ')}
Allowed expressions: ${ALLOWED_EXPRS.join(', ')}
Allowed cameras: ${ALLOWED_CAMS.join(', ')}
Return strictly valid JSON:
{"duration": ${durationSec}, "cues": [{"start": 0, "end": 3, "pose": "wave", "expression": "happy", "camera": "medium", "gazeX": 0, "gazeY": 0, "subtitle": "..."}]}
Script:
${script}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    })
  });

  if (!res.ok) throw new Error(`Gemini API HTTP ${res.status}`);
  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const parsed = JSON.parse(raw);
  const cues = Array.isArray(parsed.cues) ? parsed.cues : [];
  if (!cues.length) return buildLocalFallbackTimeline(script, durationSec);

  const sanitized = cues.map((c) => ({
    start: Math.max(0, Number(c.start) || 0),
    end: Math.max(0.5, Number(c.end) || 2),
    pose: ALLOWED_POSES.includes(c.pose) ? c.pose : 'talk',
    expression: ALLOWED_EXPRS.includes(c.expression) ? c.expression : 'normal',
    camera: ALLOWED_CAMS.includes(c.camera) ? c.camera : 'medium',
    gazeX: Math.max(-1, Math.min(1, Number(c.gazeX) || 0)),
    gazeY: Math.max(-1, Math.min(1, Number(c.gazeY) || 0)),
    subtitle: String(c.subtitle || '').slice(0, 120)
  }));

  return { source: 'gemini-api', duration: Number(parsed.duration) || durationSec, cues: sanitized };
}
