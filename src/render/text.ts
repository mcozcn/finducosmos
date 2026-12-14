/** What each Reel scene shows: another NASA picture chosen for the scene, the cover whole, or a detail of it. */
export type SlidePicture = { kind: "own"; image: Buffer; credit: string } | { kind: "whole" } | { kind: "detail" };

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Escape, then turn *word* into <em>word</em>. */
export function emphasize(s: string): string {
  return escapeHtml(s).replace(/\*([^*]+)\*/g, "<em>$1</em>");
}
