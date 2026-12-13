export interface Clock {
  now(): Date;
  nowMs(): number;
}

export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }

  nowMs(): number {
    return Date.now();
  }
}

export class FakeClock implements Clock {
  private currentMs: number;

  constructor(initial: Date | number = new Date("2026-01-01T00:00:00.000Z")) {
    this.currentMs = typeof initial === "number" ? initial : initial.getTime();
  }

  now(): Date {
    return new Date(this.currentMs);
  }

  nowMs(): number {
    return this.currentMs;
  }

  setNow(target: Date | number): void {
    this.currentMs = typeof target === "number" ? target : target.getTime();
  }

  advanceBy(ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) {
      throw new Error("FakeClock.advanceBy requires a non-negative finite duration");
    }
    this.currentMs += ms;
  }
}

export const systemClock = new SystemClock();
