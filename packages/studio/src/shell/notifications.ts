export type StudioNotificationKind = 'info' | 'success' | 'warning' | 'error' | 'conflict';

export interface StudioNotification {
  readonly id: number;
  readonly kind: StudioNotificationKind;
  readonly title: string;
  readonly detail: string;
  readonly createdAt: number;
}

export class StudioNotifications {
  #nextId = 1;
  #items: StudioNotification[] = [];

  #listeners = new Set<() => void>();

  subscribe(listener: () => void, signal: AbortSignal): void {
    this.#listeners.add(listener);
    signal.addEventListener('abort', () => this.#listeners.delete(listener), { once: true });
  }

  latest(): StudioNotification | undefined { return this.#items.at(-1); }

  items(): readonly StudioNotification[] { return Object.freeze([...this.#items]); }

  push(kind: StudioNotificationKind, title: string, detail: string, createdAt = Date.now()): StudioNotification {
    const item = Object.freeze({ id: this.#nextId++, kind, title, detail, createdAt });
    this.#items = [...this.#items, item];
    this.#listeners.forEach(listener => listener());
    return item;
  }

  publishSubmitted(subject: string, reference?: string): StudioNotification {
    const detail = [reference, 'Waiting for the verified live head.'].filter(Boolean).join('\n');
    return this.push('info', `${subject} publish submitted`, detail);
  }

  conflict(head: 'map' | 'content', expectedRevision: string, actualRevision: string): StudioNotification {
    return this.push(
      'conflict', `${head === 'map' ? 'Map' : 'Content'} head conflict`,
      `Expected revision ${expectedRevision}; live head is ${actualRevision}. Review the diff before retrying.`,
    );
  }

  dismiss(id: number): void {
    this.#items = this.#items.filter((item) => item.id !== id);
    this.#listeners.forEach(listener => listener());
  }
}
