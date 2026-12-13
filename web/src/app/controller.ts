import type { ChatGateway } from './gateway/chat-gateway.js';
import { ChatStore } from './stores/chat.js';
import { GroupStore } from './stores/group.js';
import { SessionStore } from './stores/session.js';
import { SettingsStore } from './stores/settings.js';
import { UiStore } from './stores/ui.js';

export class AppController {
  readonly session: SessionStore;
  readonly chat: ChatStore;
  readonly group: GroupStore;
  readonly settings = new SettingsStore();
  readonly ui = new UiStore();
  readonly gateway: ChatGateway;

  constructor(gateway: ChatGateway) {
    this.gateway = gateway;
    this.session = new SessionStore(gateway);
    this.chat = new ChatStore(gateway, this.session);
    this.group = new GroupStore(gateway, this.session);
  }

  async start(): Promise<void> {
    await this.session.start();
    await this.chat.initialize();
  }

  dispose(): void {
    this.chat.dispose();
    this.session.dispose();
    this.gateway.dispose();
  }
}
