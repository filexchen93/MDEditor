/** All coordinates are relative to the scroll viewport's top. */
export interface ViewportTarget {
  top: number;
  bottom: number;
}

/** Preserve only focus that was visible before a same-width height loss. */
export function viewportResizeIntent(
  previousHeight: number,
  height: number,
  target: ViewportTarget | null,
  endShift: number | null,
): "end" | "focus" | null {
  if (
    !Number.isFinite(previousHeight) ||
    !Number.isFinite(height) ||
    height <= 0 ||
    height >= previousHeight
  )
    return null;
  const visible =
    target !== null &&
    Number.isFinite(target.top) &&
    Number.isFinite(target.bottom) &&
    target.top >= 0 &&
    target.bottom > target.top &&
    target.bottom <= previousHeight &&
    target.bottom - target.top <= height;
  if (
    endShift !== null &&
    Number.isFinite(endShift) &&
    endShift >= 0 &&
    (!visible || target.top >= endShift)
  )
    return "end";
  return visible && target.bottom > height ? "focus" : null;
}
