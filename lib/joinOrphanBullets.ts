/**
 * Pasted lists (e.g. from a PDF) often put the bullet marker on its own line and the
 * text on the next one ("•\nPython"). Merge such orphan markers with the following
 * line so each item renders once, with a single bullet.
 */
export function joinOrphanBullets(content: string): string {
  const out: string[] = [];
  let pendingMarker: string | null = null;
  for (const raw of (content ?? "").split("\n")) {
    const line = raw.trim();
    if (/^[•\-\*·▪●]$/.test(line)) {
      pendingMarker = "•";
      continue;
    }
    if (!line) continue;
    out.push(pendingMarker ? `${pendingMarker} ${line}` : raw);
    pendingMarker = null;
  }
  return out.join("\n");
}
