// 模型池：预加载 / 按需加载 / 闲置卸载。

import type { Engine } from "./types";

type EngineFactory = () => Engine<unknown, unknown>;

export class EnginePool {
  private engines = new Map<string, Engine<unknown, unknown>>();
  private factories = new Map<string, EngineFactory>();
  private lastUsed = new Map<string, number>();
  private loading = new Map<string, Promise<Engine<unknown, unknown>>>();

  register(id: string, factory: EngineFactory) {
    this.factories.set(id, factory);
  }

  isLoaded(id: string): boolean {
    return this.engines.get(id)?.isLoaded() ?? false;
  }

  async get<T extends Engine<unknown, unknown>>(id: string): Promise<T> {
    const existing = this.engines.get(id);
    if (existing) {
      this.lastUsed.set(id, Date.now());
      return existing as T;
    }
    // 并发去重
    const pending = this.loading.get(id);
    if (pending) return (await pending) as T;

    const factory = this.factories.get(id);
    if (!factory) throw new Error(`engine not registered: ${id}`);

    const promise = (async () => {
      const engine = factory();
      await engine.load();
      this.engines.set(id, engine);
      this.lastUsed.set(id, Date.now());
      this.loading.delete(id);
      return engine;
    })();
    this.loading.set(id, promise);
    try {
      return (await promise) as T;
    } catch (e) {
      this.loading.delete(id);
      throw e;
    }
  }

  /** 卸载闲置超过 timeoutMs 的引擎，返回卸载的 id 列表 */
  async evictIdle(timeoutMs = 300_000): Promise<string[]> {
    const now = Date.now();
    const evicted: string[] = [];
    for (const [id, engine] of this.engines) {
      const last = this.lastUsed.get(id) ?? 0;
      if (now - last > timeoutMs) {
        await engine.unload().catch(() => {});
        this.engines.delete(id);
        this.lastUsed.delete(id);
        evicted.push(id);
      }
    }
    return evicted;
  }

  async unloadAll(): Promise<void> {
    for (const engine of this.engines.values()) {
      await engine.unload().catch(() => {});
    }
    this.engines.clear();
    this.lastUsed.clear();
  }
}
