/**
 * Lightweight browser ESM EventEmitter polyfill for `@dhis2/pwa` OfflineInterface
 * when running under Vite (replaces Node's `events` built-in).
 */
type Listener = (...args: unknown[]) => void;

export class EventEmitter {
  private readonly _events = new Map<string | symbol, Listener[]>();

  on(event: string | symbol, listener: Listener): this {
    const list = this._events.get(event) || [];
    list.push(listener);
    this._events.set(event, list);
    return this;
  }

  addListener(event: string | symbol, listener: Listener): this {
    return this.on(event, listener);
  }

  once(event: string | symbol, listener: Listener): this {
    const wrapper: Listener = (...args) => {
      this.off(event, wrapper);
      listener(...args);
    };
    return this.on(event, wrapper);
  }

  off(event: string | symbol, listener: Listener): this {
    const list = this._events.get(event);
    if (!list) return this;
    const next = list.filter((fn) => fn !== listener);
    if (next.length) this._events.set(event, next);
    else this._events.delete(event);
    return this;
  }

  removeListener(event: string | symbol, listener: Listener): this {
    return this.off(event, listener);
  }

  removeAllListeners(event?: string | symbol): this {
    if (event === undefined) {
      this._events.clear();
    } else {
      this._events.delete(event);
    }
    return this;
  }

  emit(event: string | symbol, ...args: unknown[]): boolean {
    const list = this._events.get(event);
    if (!list || list.length === 0) return false;
    for (const fn of list.slice()) {
      fn(...args);
    }
    return true;
  }

  listeners(event: string | symbol): Listener[] {
    return (this._events.get(event) || []).slice();
  }

  listenerCount(event: string | symbol): number {
    return (this._events.get(event) || []).length;
  }
}

export default EventEmitter;
