import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import vm from 'node:vm';
import type { Kernel } from '@kernel';
import type { ModuleExports } from '@utils/module-graph';
import { Path } from '@utils/path';

/**
 * 管理面：独立 Unix socket，只支持 run(file)。
 *
 * 控制层不知道 mount 的存在；脚本自己通过 stores.root 操作。
 */

type ControlFrame = {
  readonly kind: 'control';
  readonly id: string;
  readonly op: 'run';
  readonly file: string;
};

export type ControlResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: string };

type ControlReturn = {
  readonly kind: 'control-return';
  readonly id: string;
  readonly result: ControlResult;
};

const SCRIPT_TIMEOUT = Symbol('script-timeout');

export class ControlServer {
  private readonly server: net.Server;
  private readonly socketPath: string;
  private readonly kernel: Kernel;
  private stores: ModuleExports;
  private readonly sockets = new Set<net.Socket>();

  private constructor(
    server: net.Server,
    socketPath: string,
    kernel: Kernel,
    stores: ModuleExports,
  ) {
    this.server = server;
    this.socketPath = socketPath;
    this.kernel = kernel;
    this.stores = stores;
  }

  static async create(
    socketPath: string,
    kernel: Kernel,
    stores: ModuleExports,
  ): Promise<ControlServer | string> {
    try {
      fs.rmSync(socketPath, { force: true });
    } catch {
      /* ignore */
    }

    return new Promise((resolve) => {
      const server = net.createServer();
      const control = new ControlServer(server, socketPath, kernel, stores);
      server.on('connection', (socket) => control.accept(socket));
      server.on('error', (error) => {
        resolve(error.message);
      });
      server.listen(socketPath, () => {
        try {
          fs.chmodSync(socketPath, 0o600);
        } catch {
          /* ignore */
        }
        resolve(control);
      });
    });
  }

  close(): void {
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    this.server.close();
    try {
      fs.rmSync(this.socketPath, { force: true });
    } catch {
      /* ignore */
    }
  }

  /** 替换后续脚本看到的 stores 模块；用于 stores 热重载。 */
  setStores(stores: ModuleExports): void {
    this.stores = stores;
  }

  /** 供 host 执行常驻的 onMount/onUnmount 调试脚本。 */
  runFile(file: string): Promise<ControlResult> {
    return this.runScript(file);
  }

  private accept(socket: net.Socket): void {
    this.sockets.add(socket);
    socket.setEncoding('utf8');
    let buffer = '';

    socket.on('close', () => this.sockets.delete(socket));
    socket.on('error', () => this.sockets.delete(socket));
    socket.on('data', (chunk: string) => {
      buffer += chunk;
      for (;;) {
        const index = buffer.indexOf('\n');
        if (index === -1) return;
        const line = buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        if (line.trim() !== '') void this.dispatch(socket, line);
      }
    });
  }

  private async dispatch(socket: net.Socket, line: string): Promise<void> {
    const frame = parseFrame(line);
    if (frame === undefined) {
      send(socket, {
        kind: 'control-return',
        id: '',
        result: { ok: false, error: 'invalid control frame' },
      });
      return;
    }

    const result = await this.runScript(frame.file);
    send(socket, { kind: 'control-return', id: frame.id, result });
  }

  private async runScript(file: string): Promise<ControlResult> {
    const loaded = readScript(file);
    if (!loaded.ok) return { ok: false, error: loaded.error };
    const source = loaded.source;

    const stores = this.storesView();
    const sandbox = vm.createContext({
      kernel: this.kernelFacade(),
      stores,
      Path,
      log: (...values: unknown[]) => {
        process.stdout.write(`${values.map(String).join(' ')}\n`);
      },
    });

    try {
      const run = vm.runInContext(`(async () => {\n${source}\n})()`, sandbox, {
        timeout: 5000,
        filename: path.basename(file),
      });
      const value = await Promise.race([
        Promise.resolve(run),
        new Promise<typeof SCRIPT_TIMEOUT>((resolve) =>
          setTimeout(() => resolve(SCRIPT_TIMEOUT), 5000),
        ),
      ]);
      if (value === SCRIPT_TIMEOUT)
        return { ok: false, error: 'script timeout' };
      return { ok: true, value: jsonValue(value) };
    } catch (error) {
      return { ok: false, error: String(error) };
    }
  }

  private kernelFacade(): Record<string, unknown> {
    return Object.freeze({
      commit: this.kernel.commit.bind(this.kernel),
      invoke: this.kernel.invoke.bind(this.kernel),
      publish: this.kernel.publish.bind(this.kernel),
      bindWatchPath: this.kernel.bindWatchPath.bind(this.kernel),
    });
  }

  private storesView(): Record<string, unknown> {
    return Object.freeze({
      root: this.stores['root'],
      AccountStore: this.stores['AccountStore'],
      GroupStore: this.stores['GroupStore'],
    });
  }
}

type ScriptSource =
  | { readonly ok: true; readonly source: string }
  | { readonly ok: false; readonly error: string };

function readScript(file: string): ScriptSource {
  try {
    return { ok: true, source: fs.readFileSync(file, 'utf8') };
  } catch (error) {
    return { ok: false, error: `cannot read script: ${String(error)}` };
  }
}

function jsonValue(value: unknown): unknown {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(value)) as unknown;
  } catch {
    return String(value);
  }
}

function parseFrame(line: string): ControlFrame | undefined {
  try {
    const value: unknown = JSON.parse(line);
    if (!value || typeof value !== 'object') return undefined;
    const record = value as Record<string, unknown>;
    if (record['kind'] !== 'control') return undefined;
    if (typeof record['id'] !== 'string') return undefined;
    if (record['op'] !== 'run') return undefined;
    if (typeof record['file'] !== 'string') return undefined;
    return {
      kind: 'control',
      id: record['id'],
      op: 'run',
      file: record['file'],
    };
  } catch {
    return undefined;
  }
}

function send(socket: net.Socket, frame: ControlReturn): void {
  if (socket.destroyed) return;
  socket.write(`${JSON.stringify(frame)}\n`);
}
