/**
 * Which page thumbnail to draw next: cells report when they enter/leave the viewport (want),
 * and the renderer takes the lowest wanted page (next), so the top of the visible grid fills first
 * and pages scrolled past before their turn are never drawn.
 */
export class ThumbQueue {
  private wanted = new Set<number>();
  private taken = new Set<number>();

  want(i: number, on: boolean) {
    if (on && !this.taken.has(i)) this.wanted.add(i);
    else this.wanted.delete(i);
  }

  next(): number | undefined {
    if (!this.wanted.size) return undefined;
    const i = Math.min(...this.wanted);
    this.wanted.delete(i);
    this.taken.add(i);
    return i;
  }

  clear() {
    this.wanted.clear();
    this.taken.clear();
  }
}
