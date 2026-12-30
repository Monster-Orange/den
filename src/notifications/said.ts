let hear: ((agent: string) => void) | undefined;

export function onSaid(f: (agent: string) => void): void {
  hear = f;
}

export function said(agent: string): void {
  hear?.(agent);
}
