export interface FullWindowOptions {
  attr?: string;
  store: string;
  param?: string;
  available?: () => boolean;
  onShow?: (on: boolean) => void;
}

export declare function fullWindow(options: FullWindowOptions): {
  on(): boolean;
  set(on: boolean): void;
  sync(): void;
  destroy(): void;
};
