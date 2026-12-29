export class AdaptiveResolution {
  private target = 0;
  private floor = 100;
  private percent = 100;
  private previous = 0;
  private elapsed = 0;
  private frames = 0;
  private trend = 0;
  private longFrame = false;

  get factor(): number { return this.percent / 100; }
  get minimum(): number { return this.floor / 100; }
  get targetFps(): number { return this.target; }

  configure(target: number, floor: number, limit: number): boolean {
    const fps = limit ? Math.min(target, limit) : target;
    if (fps === this.target && floor === this.floor) return false;
    this.suspend();
    this.target = fps;
    this.floor = floor;
    return this.adjust(fps ? 0 : 100);
  }

  suspend(): void {
    this.previous = this.elapsed = this.frames = this.trend = 0;
    this.longFrame = false;
  }

  frame(now: number): boolean {
    if (!this.target || this.floor === 100) return false;
    const delta = now - this.previous;
    if (!this.previous || delta <= 0 || (delta > 500 && !this.longFrame)) {
      const stalled = !!this.previous && delta > 500;
      this.suspend();
      this.longFrame = stalled;
      this.previous = now;
      return false;
    }
    this.previous = now;
    this.longFrame = delta > 500;
    this.frames++;
    this.elapsed += delta;
    if (this.elapsed < 1000) return false;
    const fps = this.frames * 1000 / this.elapsed;
    this.elapsed = this.frames = 0;
    // Require a longer recovery than slowdown to avoid oscillating on borderline hardware.
    if (fps < this.target * .85) this.trend = Math.min(0, this.trend) - 1;
    else if (fps >= this.target * .95) this.trend = Math.max(0, this.trend) + 1;
    else this.trend = 0;
    if (this.trend <= -2) return this.adjust(-10);
    if (this.trend >= 6) return this.adjust(5);
    return false;
  }

  private adjust(delta: number): boolean {
    this.trend = 0;
    const before = this.percent;
    this.percent = Math.max(this.floor, Math.min(100, before + delta));
    return this.percent !== before;
  }
}
