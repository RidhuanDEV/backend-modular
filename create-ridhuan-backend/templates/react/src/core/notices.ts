export interface Notice {
  readonly id: number;
  readonly tone: "success" | "danger";
  readonly text: string;
}

const SUCCESS_MS = 5_000;

/** One short message per success. Errors stay until they are closed. */
export class Notices {
  private items: readonly Notice[] = [];
  private readonly listeners = new Set<() => void>();
  private nextId = 1;

  readonly list = (): readonly Notice[] => this.items;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  success(text: string): void {
    this.update(this.items.filter((notice) => notice.tone !== "success"));
    const id = this.add("success", text);
    setTimeout(() => {
      this.dismiss(id);
    }, SUCCESS_MS);
  }

  danger(text: string): void {
    this.add("danger", text);
  }

  readonly dismiss = (id: number): void => {
    this.update(this.items.filter((notice) => notice.id !== id));
  };

  private add(tone: Notice["tone"], text: string): number {
    const id = this.nextId++;
    this.update([...this.items, { id, tone, text }]);
    return id;
  }

  private update(items: readonly Notice[]): void {
    this.items = items;
    for (const listener of this.listeners) {
      listener();
    }
  }
}
