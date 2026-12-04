/** GUIDED ACADEMY — spotlight geometry (pure). */
export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Pure: is a rect on screen and non-empty. */
export function isVisibleRect(r: Pick<DOMRect, "width" | "height">) {
  return r.width > 0 && r.height > 0;
}

/** Pure: card position next to the target, inside the viewport. */
export function placeCard(
  box: Box,
  card: { width: number; height: number },
  vp: { width: number; height: number },
  gap = 14,
): { top: number; left: number } {
  const below = box.top + box.height + gap;
  const above = box.top - gap - card.height;
  const right = box.left + box.width + gap;
  let top: number;
  let left: number;
  if (below + card.height <= vp.height - 8) {
    top = below;
    left = box.left;
  } else if (above >= 8) {
    top = above;
    left = box.left;
  } else if (right + card.width <= vp.width - 8) {
    top = box.top;
    left = right;
  } else {
    top = (vp.height - card.height) / 2;
    left = (vp.width - card.width) / 2;
  }
  left = Math.min(Math.max(8, left), Math.max(8, vp.width - card.width - 8));
  top = Math.min(Math.max(8, top), Math.max(8, vp.height - card.height - 8));
  return { top, left };
}
