/**
 * I'm the Boss! (아임 더 보스) — Photorealistic Board Space Photography Registry
 * Maps all 16 corporate deal spaces (#1..#16) to locally bundled high-res photographs.
 */

export function getSpaceImageUrl(spaceId) {
  const num = String(Math.max(0, Math.min(15, Number(spaceId) || 0))).padStart(2, '0');
  return `./assets/spaces/space-${num}.jpg`;
}

export function getSpacePhotoHtml(spaceId, alt = '') {
  const url = getSpaceImageUrl(spaceId);
  const safeAlt = String(alt || '').replace(/"/g, '&quot;');
  return `<img src="${url}" alt="${safeAlt}" loading="eager" decoding="async" />`;
}
