import { ChatState } from '@/app/state.js';
import { AuthService } from './auth.js';
import { ChatService } from './chat.js';
import { GatewayClient } from './gateway.js';
import { StoreClient } from './store.js';

export function createBackendState(): ChatState {
  const gateway = new GatewayClient();
  const store = new StoreClient(gateway);
  const auth = new AuthService(store);
  const chat = new ChatService(gateway, store);
  return new ChatState(auth, chat);
}
