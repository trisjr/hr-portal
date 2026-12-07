import { systemClock } from '../clock.js';
import type { Clock } from '../ports/clock.js';

/** Clock cho test: đặt được giờ và tua giờ. Mặc định đứng yên; `run()` cho nó chạy tiếp theo nhịp của `real`. */
export class FakeClock implements Clock {
  private ms: number;
  /** Đồng hồ thật và giờ của nó lúc đặt `ms`; `null` khi đứng yên. */
  private running: { real: Clock; since: number } | null = null;

  constructor(start: Date) {
    this.ms = start.getTime();
  }

  now(): Date {
    const r = this.running;
    return new Date(this.ms + (r === null ? 0 : r.real.now().getTime() - r.since));
  }

  set(at: Date): void {
    this.ms = at.getTime();
    if (this.running !== null) this.running.since = this.running.real.now().getTime();
  }

  advance(ms: number): void {
    this.ms += ms;
  }

  /** Từ giờ hiện tại, chạy tiếp cùng nhịp với `real`. */
  run(real: Clock = systemClock): void {
    this.ms = this.now().getTime();
    this.running = { real, since: real.now().getTime() };
  }
}
