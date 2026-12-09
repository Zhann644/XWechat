import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatSession } from '../client/chat-session';
import type { ChatSessionClient, MessageChange } from '../client/chat-session';
import type { MessageInfo, WatchHandle } from '../client/gateway';
import { fail, ok } from '../client/protocol';
import type { Outcome, WatchEvent } from '../client/protocol';

function message(_gid: string, mid: string, body: string): MessageInfo {
  return {
    mid,
    body,
    sender: 'user-1',
    createdAt: String(Date.now()),
  };
}

function created(gid: string, mid: string, seq: number): WatchEvent {
  return {
    kind: 'created',
    path: `/group/${gid}/messages/${mid}`,
    at: Date.now(),
    seq,
  };
}

async function waitFor(
  check: () => boolean,
  label: string,
  timeout = 2000,
): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeout) assert.fail(`timeout: ${label}`);
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
}

class FakeChatClient implements ChatSessionClient {
  readonly messages: MessageInfo[];
  readonly watchFds: string[] = [];
  readonly closedFds: string[] = [];
  private readonly listeners = new Map<string, (event: WatchEvent) => void>();
  private sequence = 0;

  constructor(messages: MessageInfo[]) {
    this.messages = messages;
  }

  async listMessages(
    _gid: string,
    _offset?: number,
    _limit?: number,
  ): Promise<Outcome<string[]>> {
    return ok(this.messages.map((item) => item.mid));
  }

  async readMessage(_gid: string, mid: string): Promise<Outcome<MessageInfo>> {
    const found = this.messages.find((item) => item.mid === mid);
    return found === undefined ? fail('not found') : ok(found);
  }

  async watch(
    _path: string,
    listener: (event: WatchEvent) => void,
  ): Promise<Outcome<WatchHandle>> {
    this.sequence += 1;
    const fd = `fd-${this.sequence}`;
    this.watchFds.push(fd);
    this.listeners.set(fd, listener);
    return ok({
      fd,
      close: async () => {
        this.closedFds.push(fd);
        this.listeners.delete(fd);
        return ok(undefined);
      },
    });
  }

  emit(fd: string, event: WatchEvent): void {
    this.listeners.get(fd)?.(event);
  }
}

test('消息 watch：没有事件时保持订阅，收到 created 后追加并刷新', async () => {
  const fake = new FakeChatClient([message('g1', 'm1', 'first')]);
  const changes: MessageChange[] = [];
  const session = new ChatSession(fake, 'g1', {
    onMessages: (_messages, change) => changes.push(change),
    onStatus: () => {
      /* no-op */
    },
  });

  await session.open();
  assert.deepEqual(
    session.currentMessages.map((item) => item.mid),
    ['m1'],
  );
  assert.equal(fake.watchFds.length, 1);
  const fd = fake.watchFds[0];
  assert.ok(fd);

  const before = changes.length;
  await new Promise<void>((resolve) => setTimeout(resolve, 30));
  assert.equal(changes.length, before, 'no event should mean no refresh');

  fake.messages.push(message('g1', 'm2', 'pushed'));
  fake.emit(fd, created('g1', 'm2', 1));
  await waitFor(() => session.currentMessages.length === 2, 'message append');
  assert.equal(session.currentMessages[1]?.body, 'pushed');
  assert.equal(changes[changes.length - 1], 'append');

  await session.close();
  assert.ok(fake.closedFds.includes(fd));
});

test('消息 watch：切群 close 旧 fd 后不再消费旧事件', async () => {
  const fake = new FakeChatClient([message('g1', 'm1', 'first')]);
  const changes: MessageChange[] = [];
  const first = new ChatSession(fake, 'g1', {
    onMessages: (_messages, change) => changes.push(change),
    onStatus: () => {
      /* no-op */
    },
  });
  await first.open();
  const oldFd = fake.watchFds[0];
  assert.ok(oldFd);

  await first.close();
  assert.ok(fake.closedFds.includes(oldFd));

  const before = changes.length;
  fake.messages.push(message('g1', 'm2', 'late'));
  fake.emit(oldFd, created('g1', 'm2', 2));
  await new Promise<void>((resolve) => setTimeout(resolve, 40));
  assert.equal(changes.length, before, 'old watch must not refresh');
  assert.equal(first.currentMessages.length, 1);

  const second = new ChatSession(fake, 'g2', {
    onMessages: () => {
      /* no-op */
    },
    onStatus: () => {
      /* no-op */
    },
  });
  await second.open();
  assert.equal(fake.watchFds.length, 2);
  await second.close();
});
