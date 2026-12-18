/**
 * templates/simple/paginate.ts — pure A4 packing used by the Simple CV template.
 */

/** A4 at 96dpi, minus the page's vertical padding (14mm × 2) and a small safety margin. */
export const A4_HEIGHT_PX = 1122.5;
const PAGE_PADDING_Y_PX = 2 * 52.9;
const SAFETY_PX = 8;
export const USABLE_PX = A4_HEIGHT_PX - PAGE_PADDING_Y_PX - SAFETY_PX;

/** Greedy packing; a block marked keepWithNext never ends a page on its own. */
export function paginate(heights: number[], keepWithNext: boolean[], usable: number = USABLE_PX): number[][] {
  const pages: number[][] = [[]];
  let used = 0;
  for (let i = 0; i < heights.length; i++) {
    const need = heights[i] + (keepWithNext[i] && i + 1 < heights.length ? heights[i + 1] : 0);
    if (used > 0 && used + need > usable) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(i);
    used += heights[i];
  }
  return pages;
}

