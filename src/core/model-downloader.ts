// 模型下载管理器：OPFS 存储 + 多源回退 + 暂停/恢复(Range) + sha256 校验。

import type {
  ModelFile,
  ModelDownloadState,
  ModelManifest,
  ModelSourceKind,
} from "./types";

export interface DownloaderCallbacks {
  onState?: (state: ModelDownloadState) => void;
}

interface ActiveDownload {
  abort: AbortController;
  state: ModelDownloadState;
}

function opfsAvailable(): boolean {
  return typeof navigator !== "undefined" && !!navigator.storage?.getDirectory;
}

async function modelDir(modelId: string, create = true): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  const modelsDir = await root.getDirectoryHandle("models", { create });
  return modelsDir.getDirectoryHandle(modelId, { create });
}

async function fileHandle(
  modelId: string,
  path: string,
  create: boolean,
): Promise<FileSystemFileHandle> {
  const dir = await modelDir(modelId, create);
  return dir.getFileHandle(path, { create });
}

/** 已完整下载的文件大小；不存在返回 0 */
export async function partialSize(modelId: string, path: string): Promise<number> {
  try {
    const fh = await fileHandle(modelId, path, false);
    const f = await fh.getFile();
    return f.size;
  } catch {
    return 0;
  }
}

export async function isModelDownloaded(manifest: ModelManifest): Promise<boolean> {
  if (manifest.files.length === 0) return false;
  for (const f of manifest.files) {
    if ((await partialSize(manifest.id, f.path)) !== f.size) return false;
  }
  return true;
}

export async function readModelFile(modelId: string, path: string): Promise<ArrayBuffer> {
  const fh = await fileHandle(modelId, path, false);
  return (await fh.getFile()).arrayBuffer();
}

export async function readModelText(modelId: string, path: string): Promise<string> {
  const fh = await fileHandle(modelId, path, false);
  return (await fh.getFile()).text();
}

export async function removeModel(modelId: string): Promise<void> {
  const root = await navigator.storage.getDirectory();
  const modelsDir = await root.getDirectoryHandle("models", { create: true });
  await modelsDir.removeEntry(modelId, { recursive: true }).catch(() => {});
}

/** 已下载占用的总字节数 */
export async function storageUsage(): Promise<{ usage: number; quota: number }> {
  const est = await navigator.storage.estimate();
  return { usage: est.usage ?? 0, quota: est.quota ?? 0 };
}

/**
 * ONNX 魔数校验（借鉴 Mieru-OCR）：镜像站常以 200 返回 HTML/JSON 错误页，
 * 仅校验大小会把垃圾写进 OPFS，之后每次建会话都失败。
 * ONNX 是 protobuf ModelProto：首字节通常 0x08，少数 0x0a。
 */
export function looksLikeOnnx(buf: ArrayBuffer, minBytes = 1024): boolean {
  const bytes = new Uint8Array(buf);
  if (bytes.byteLength < minBytes) return false;
  const h = bytes[0], h2 = bytes[1];
  if (h === 0x50 && h2 === 0x4b) return false; // ZIP
  if (h === 0x89 && h2 === 0x50) return false; // PNG
  if (h === 0xff && h2 === 0xd8) return false; // JPEG
  if (h === 0x7b) return false; // '{' JSON 错误响应
  if (h === 0x3c) return false; // '<' HTML 错误页
  if (h === 0x67 && h2 === 0x69) return false; // git LFS 指针
  return h === 0x08 || h === 0x0a;
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** 按源优先级挑出第一个有 URL 的源 */
export function pickSource(
  file: ModelFile,
  sourceOrder: ModelSourceKind[],
): { kind: ModelSourceKind; url: string } | null {
  for (const kind of sourceOrder) {
    const url = file.urls[kind];
    if (url) return { kind, url };
  }
  return null;
}

export class ModelDownloader {
  private active = new Map<string, ActiveDownload>();
  private callbacks: DownloaderCallbacks;

  constructor(callbacks: DownloaderCallbacks = {}) {
    this.callbacks = callbacks;
  }

  getState(modelId: string): ModelDownloadState {
    return (
      this.active.get(modelId)?.state ?? {
        modelId,
        status: "idle",
        progress: 0,
        downloadedBytes: 0,
        totalBytes: 0,
      }
    );
  }

  private setState(state: ModelDownloadState) {
    const cur = this.active.get(state.modelId);
    if (cur) cur.state = state;
    this.callbacks.onState?.(state);
  }

  async download(
    manifest: ModelManifest,
    sourceOrder: ModelSourceKind[],
  ): Promise<void> {
    if (!opfsAvailable()) throw new Error("OPFS unavailable");
    if (manifest.files.length === 0) throw new Error(`model ${manifest.id} has no files`);
    if (this.active.has(manifest.id)) return; // 已在下载

    const total = manifest.files.reduce((s, f) => s + f.size, 0);
    const abort = new AbortController();
    const initState: ModelDownloadState = {
      modelId: manifest.id,
      status: "downloading",
      progress: 0,
      downloadedBytes: 0,
      totalBytes: total,
    };
    this.active.set(manifest.id, { abort, state: initState });
    this.callbacks.onState?.(initState);

    let downloadedBefore = 0;
    try {
      for (const file of manifest.files) {
        await this.downloadFile(manifest.id, file, sourceOrder, abort.signal, (n) => {
          const done = downloadedBefore + n;
          this.setState({
            modelId: manifest.id,
            status: "downloading",
            progress: done / total,
            downloadedBytes: done,
            totalBytes: total,
          });
        });
        downloadedBefore += file.size;
      }
      this.setState({
        modelId: manifest.id,
        status: "done",
        progress: 1,
        downloadedBytes: total,
        totalBytes: total,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const aborted = abort.signal.aborted;
      const cur = this.active.get(manifest.id)?.state;
      this.setState({
        modelId: manifest.id,
        status: aborted && cur?.status === "paused" ? "paused" : aborted ? "paused" : "error",
        progress: cur?.progress ?? 0,
        downloadedBytes: cur?.downloadedBytes ?? 0,
        totalBytes: total,
        error: aborted ? undefined : msg,
      });
      if (!aborted) throw e;
    } finally {
      // 下载完成后清掉 active，允许再次下载/卸载
      const st = this.active.get(manifest.id)?.state.status;
      if (st === "done" || st === "error") this.active.delete(manifest.id);
    }
  }

  private async downloadFile(
    modelId: string,
    file: ModelFile,
    sourceOrder: ModelSourceKind[],
    signal: AbortSignal,
    onProgress: (bytesInFile: number) => void,
  ): Promise<void> {
    const existing = await partialSize(modelId, file.path);
    if (existing === file.size) {
      onProgress(file.size);
      return;
    }

    // 按优先级逐源尝试，失败回退下一个源
    const sources = sourceOrder
      .map((kind) => ({ kind, url: file.urls[kind] }))
      .filter((s): s is { kind: ModelSourceKind; url: string } => !!s.url);
    if (sources.length === 0) throw new Error(`no source url for ${file.path}`);

    let res: Response | null = null;
    let lastErr = "";
    for (const source of sources) {
      try {
        // Range 断点续传；服务端忽略 Range 则从头覆盖写
        const headers: Record<string, string> = {};
        if (existing > 0) headers.Range = `bytes=${existing}-`;
        const r = await fetch(source.url, { headers, signal });
        if (!r.ok && r.status !== 206) {
          lastErr = `HTTP ${r.status} from ${source.kind}`;
          continue;
        }
        if (!r.body) {
          lastErr = `empty body from ${source.kind}`;
          continue;
        }
        res = r;
        break;
      } catch (e) {
        if (signal.aborted) throw e;
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }
    if (!res) {
      throw new Error(`download ${file.path} failed: ${lastErr}`);
    }
    const resumed = res.status === 206 && existing > 0;

    const fh = await fileHandle(modelId, file.path, true);
    const writable = await fh.createWritable({ keepExistingData: resumed });

    let written = resumed ? existing : 0;
    if (resumed) await writable.seek(existing);

    const reader = res.body!.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await writable.write(value as unknown as FileSystemWriteChunkType);
        written += value.byteLength;
        onProgress(written);
      }
    } finally {
      reader.releaseLock();
      // abort 时 close 会失败，尽力关闭
      await writable.close().catch(() => {});
    }

    if (signal.aborted) return;

    // 完整性：大小校验 + 可选 sha256
    const finalSize = await partialSize(modelId, file.path);
    if (finalSize !== file.size) {
      throw new Error(`size mismatch for ${file.path}: got ${finalSize}, want ${file.size}`);
    }
    // 魔数校验：.onnx 文件必须像 protobuf，挡住镜像站的 HTML/JSON 错误页
    if (file.path.endsWith(".onnx")) {
      const buf = await readModelFile(modelId, file.path);
      if (!looksLikeOnnx(buf)) {
        throw new Error(`${file.path} is not a valid ONNX file (mirror returned an error page?)`);
      }
    }
    if (file.sha256) {
      const buf = await readModelFile(modelId, file.path);
      const hex = await sha256Hex(buf);
      if (hex !== file.sha256) {
        throw new Error(`sha256 mismatch for ${file.path}`);
      }
    }
  }

  pause(modelId: string) {
    const cur = this.active.get(modelId);
    if (!cur) return;
    cur.state = { ...cur.state, status: "paused" };
    cur.abort.abort();
  }

  async cancel(modelId: string) {
    const cur = this.active.get(modelId);
    cur?.abort.abort();
    this.active.delete(modelId);
    await removeModel(modelId);
    this.callbacks.onState?.({
      modelId,
      status: "idle",
      progress: 0,
      downloadedBytes: 0,
      totalBytes: 0,
    });
  }
}
