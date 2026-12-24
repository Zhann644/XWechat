import type {
  GatewayCredential,
  GatewayEndpoint,
  GatewayEvent,
  GatewayReply,
} from './gateway.js';
import type { WireBytes } from '@shared/protocol';

const READ_LIMIT = 1048576;
const FD_READ_LIMIT = 65536;
const DIR_LIMIT = 100;

interface PathNode {
  readonly absolute: string;
  readonly relative: string;
}

function pathNode(path: string): PathNode {
  return { absolute: path, relative: path };
}

function encodeBytes(text: string): WireBytes {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return { __bytes: 'Bytes', data: btoa(binary) };
}

function decodeBytes(value: unknown): string | undefined {
  if (typeof value !== 'object' || !value) return undefined;
  const bytes = value as Record<string, unknown>;
  if (bytes['__bytes'] !== 'Bytes' || typeof bytes['data'] !== 'string')
    return undefined;

  try {
    const binary = atob(bytes['data']);
    const data = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(data);
  } catch {
    return undefined;
  }
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === 'string')
  );
}

export class StoreClient {
  readonly #gateway: GatewayEndpoint;
  #credential: GatewayCredential | undefined;

  constructor(gateway: GatewayEndpoint) {
    this.#gateway = gateway;
  }

  setCredential(credential: GatewayCredential | undefined): void {
    this.#credential = credential;
  }

  get credential(): GatewayCredential | undefined {
    return this.#credential;
  }

  open(
    path: string,
    read: boolean,
    write: boolean,
  ): Promise<GatewayReply> {
    return this.#gateway.call(
      'open',
      [pathNode(path), { read, write }],
      this.#credential,
    );
  }

  close(fd: string): Promise<GatewayReply> {
    return this.#gateway.call('close', [fd], this.#credential);
  }

  unlink(path: string): Promise<GatewayReply> {
    return this.#gateway.call('unlink', [pathNode(path)], this.#credential);
  }

  rmdir(path: string): Promise<GatewayReply> {
    return this.#gateway.call('rmdir', [pathNode(path)], this.#credential);
  }

  rename(from: string, to: string): Promise<GatewayReply> {
    return this.#gateway.call(
      'rename',
      [pathNode(from), pathNode(to)],
      this.#credential,
    );
  }

  readTextFd(fd: string, limit = FD_READ_LIMIT): Promise<GatewayReply> {
    return this.#gateway
      .call(
        'read',
        [fd, { offset: 0, limit: Math.min(limit, READ_LIMIT) }],
        this.#credential,
      )
      .then((reply) => this.textReply(reply));
  }

  async readText(
    path: string,
    limit = READ_LIMIT,
  ): Promise<GatewayReply> {
    const opened = await this.open(path, true, false);
    if (!opened.ok) return opened;

    const fd = asString(opened.value);
    if (fd === undefined)
      return { ok: false, error: 'invalid file descriptor' };

    const read = await this.readTextFd(fd, limit);
    await this.close(fd);
    return read;
  }

  readdirFd(
    fd: string,
    offset: number,
    limit = DIR_LIMIT,
  ): Promise<GatewayReply> {
    return this.#gateway.call(
      'readdir',
      [fd, { offset, limit }],
      this.#credential,
    );
  }

  async readDirAll(
    path: string,
    limit = DIR_LIMIT,
  ): Promise<GatewayReply> {
    const opened = await this.open(path, true, false);
    if (!opened.ok) return opened;

    const fd = asString(opened.value);
    if (fd === undefined)
      return { ok: false, error: 'invalid directory descriptor' };

    const entries: string[] = [];
    let offset = 0;
    let done = false;
    while (!done) {
      const page = await this.readdirFd(fd, offset, limit);
      if (!page.ok) {
        await this.close(fd);
        return page;
      }
      if (!isStringArray(page.value)) {
        await this.close(fd);
        return { ok: false, error: 'invalid directory listing' };
      }
      const pageEntries = page.value;
      entries.push(...pageEntries);
      if (pageEntries.length < limit) done = true;
      else offset += pageEntries.length;
    }

    await this.close(fd);
    return { ok: true, value: entries };
  }

  writeText(
    fd: string,
    text: string,
    append = false,
  ): Promise<GatewayReply> {
    return this.#gateway.call(
      'write',
      [fd, encodeBytes(text), { append }],
      this.#credential,
    );
  }

  watch(path: string, recursive = false): Promise<GatewayReply> {
    return this.#gateway.call(
      'watch',
      [pathNode(path), { recursive }],
      this.#credential,
    );
  }

  subscribeEvents(listener: (event: GatewayEvent) => void): () => void {
    return this.#gateway.subscribeEvents(listener);
  }

  private textReply(reply: GatewayReply): GatewayReply {
    if (!reply.ok) return reply;
    const text = decodeBytes(reply.value);
    if (text === undefined)
      return { ok: false, error: 'invalid byte payload' };
    return { ok: true, value: text };
  }
}
