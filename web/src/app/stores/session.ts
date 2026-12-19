import { Signal } from '@/core/signal.js';
import type { AuthState, ConnectionState, LoginInput, RegisterInput } from '@/app/model/index.js';
import { isConnectionWritable } from '@/app/model/connection.js';
import type { ChatGateway, GatewayEvent } from '@/app/gateway/chat-gateway.js';

export class SessionStore {
  readonly auth = new Signal<AuthState>({ status: 'booting', session: null, error: null });
  readonly connection = new Signal<ConnectionState>({ status: 'offline', detail: null });
  readonly #gateway: ChatGateway;
  readonly #unsubscribe: () => void;

  constructor(gateway: ChatGateway) {
    this.#gateway = gateway;
    this.#unsubscribe = gateway.subscribe((event: GatewayEvent) => {
      if (event.type === 'auth') this.auth.value = event.state;
      if (event.type === 'connection') this.connection.value = event.state;
    });
  }

  async start(): Promise<void> {
    this.auth.value = { status: 'booting', session: null, error: null };
    this.connection.value = { status: 'connecting', detail: null };
    try {
      await this.#gateway.start();
      this.auth.value = this.#gateway.getAuthState();
      this.connection.value = this.#gateway.getConnectionState();
    } catch (error) {
      this.connection.value = { status: 'offline', detail: this.message(error) };
      this.auth.value = this.#gateway.getAuthState();
    }
  }

  async enterGuest(): Promise<void> { this.assign(await this.#gateway.enterGuest()); }
  async login(input: LoginInput): Promise<void> { this.assign(await this.#gateway.login(input)); }
  async register(input: RegisterInput): Promise<void> { this.assign(await this.#gateway.register(input)); }
  async logout(): Promise<void> { await this.#gateway.logout(); this.assign(this.#gateway.getAuthState()); }
  async reconnect(): Promise<void> {
    this.connection.value = { status: 'connecting', detail: null };
    try { await this.#gateway.connect(); this.connection.value = this.#gateway.getConnectionState(); }
    catch (error) { this.connection.value = { status: 'offline', detail: this.message(error) }; }
  }

  get canWrite(): boolean {
    return this.auth.value.status === 'signed-in' && isConnectionWritable(this.connection.value.status);
  }

  get isGuest(): boolean { return this.auth.value.status === 'guest'; }

  get writeBlockedReason(): string {
    if (this.auth.value.status === 'guest') return '游客只能浏览，登录后才能操作。';
    if (this.auth.value.status !== 'signed-in') return '登录后才能操作。';
    if (!isConnectionWritable(this.connection.value.status)) return '连接已断开，恢复后才能操作。';
    return '';
  }

  clearAuthError(): void {
    if (this.auth.value.status === 'error') this.auth.value = { status: 'signed-out', session: null, error: null };
  }

  dispose(): void { this.#unsubscribe(); }

  private assign(state: AuthState): void { this.auth.value = state; }
  private message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
}
