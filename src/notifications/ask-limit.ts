export class AskLimit {
  private readonly asked = new Map<string, number[]>();
  constructor(private readonly now: () => number = Date.now) {}

  take(agent: string, perHour: number): boolean {
    const t = this.now();
    const recent = (this.asked.get(agent) ?? []).filter(
      (at) => t - at < 3_600_000,
    );
    if (recent.length >= perHour) {
      this.asked.set(agent, recent);
      return false;
    }
    recent.push(t);
    this.asked.set(agent, recent);
    return true;
  }
}
