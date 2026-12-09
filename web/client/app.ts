import { ChatSession } from './chat-session.js';
import {
  ALL_PERMISSIONS,
  GatewaySocket,
  XwechatClient,
  resolveGatewayUrl,
} from './gateway.js';
import type {
  ApplicationInfo,
  GroupSettingsInfo,
  InviteInfo,
  MemberInfo,
  MessageInfo,
  Profile,
  RoleInfo,
} from './gateway.js';
import type { MessageChange } from './chat-session.js';
import { isRecord } from './protocol.js';
import type { Credential } from './protocol.js';

/**
 * 纯 DOM 的 WeChat 风格客户端。
 * 账号、群、消息、成员、邀请、申请全部通过 gateway 协议；
 * 消息实时性来自 gateway 主动推送的 watch event，不使用轮询。
 */

const STORAGE_KEY = 'xwechat.web.credential.v1';
const MAX_LOG_LINES = 200;
const PAGE_SIZE = 50;
const MAX_PREVIEW_GROUPS = 20;
const ALL_MESSAGES = Number.MAX_SAFE_INTEGER;

type GroupItem = {
  gid: string;
  name: string;
  preview: string;
  previewAt: string;
  unread: number;
};

type InfoTab = 'overview' | 'members' | 'invites' | 'applications' | 'settings';

let client: XwechatClient | undefined;
let generation = 0;
let reconnectAttempts = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

let profile: Profile | undefined;
let groups: GroupItem[] = [];
let selectedGid: string | undefined;
let chatSession: ChatSession | undefined;
let messages: MessageInfo[] = [];
let unread = 0;
let sending = false;
let groupSearch = '';
let memberSearch = '';
let previewGeneration = 0;

let infoOpen = false;
let infoTab: InfoTab = 'overview';
let currentSettings: GroupSettingsInfo | undefined;
let currentRoles: readonly RoleInfo[] = [];
let currentMembers: readonly MemberInfo[] = [];
let currentInvites: readonly InviteInfo[] = [];
let currentApplications: readonly ApplicationInfo[] = [];

// ----- DOM helpers

function $<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function input(id: string): HTMLInputElement {
  return $(id) as HTMLInputElement;
}

function textarea(id: string): HTMLTextAreaElement {
  return $(id) as HTMLTextAreaElement;
}

function select(id: string): HTMLSelectElement {
  return $(id) as HTMLSelectElement;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function actionButton(
  label: string,
  className: string,
  onClick: () => void,
): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function show(id: string, visible: boolean): void {
  $(id).classList.toggle('hidden', !visible);
}

function setText(id: string, value: string): void {
  $(id).textContent = value;
}

function setValue(id: string, value: string): void {
  input(id).value = value;
}

function setStatus(
  id: string,
  message: string,
  kind: 'info' | 'error' | 'success' = 'info',
): void {
  const node = $(id);
  node.textContent = message;
  node.classList.toggle('error', kind === 'error');
  node.classList.toggle('success', kind === 'success');
}

function setAuthStatus(
  message: string,
  kind: 'info' | 'error' | 'success' = 'info',
): void {
  const node = $('auth-status');
  node.textContent = message;
  node.classList.toggle('error', kind === 'error');
  node.classList.toggle('success', kind === 'success');
}

function setFormError(id: string, message: string): void {
  const node = $(id);
  node.textContent = message;
  node.className = `form-error${message === '' ? ' hidden' : ''}`;
}

function onSubmit(id: string, handler: () => Promise<void>): void {
  $(id).addEventListener('submit', (event) => {
    event.preventDefault();
    void handler();
  });
}

function onClick(id: string, handler: () => Promise<void> | void): void {
  $(id).addEventListener('click', (event) => {
    event.preventDefault();
    void handler();
  });
}

function log(
  message: string,
  kind: 'info' | 'error' | 'success' = 'info',
): void {
  const list = $('log-list') as HTMLUListElement;
  const item = el('li', kind);
  item.append(el('span', 'time', new Date().toLocaleTimeString()));
  item.append(document.createTextNode(message));
  list.append(item);
  while (list.children.length > MAX_LOG_LINES) list.firstElementChild?.remove();
  list.scrollTop = list.scrollHeight;
}

function toast(
  message: string,
  kind: 'info' | 'error' | 'success' = 'info',
): void {
  const node = $('toast');
  node.textContent = message;
  node.className = `toast${kind === 'info' ? '' : ` ${kind}`}`;
  if (toastTimer !== undefined) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.add('hidden'), 4500);
}

function fail(message: string): void {
  log(message, 'error');
  toast(message, 'error');
}

function shortUid(uid: string): string {
  if (uid.length <= 10) return uid;
  return `${uid.slice(0, 6)}…${uid.slice(-4)}`;
}

function initial(value: string): string {
  const text = value.trim();
  return text === '' ? '#' : text.slice(0, 1).toUpperCase();
}

function formatTime(value: string): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return '';
  const date = new Date(parsed);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  return sameDay
    ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString();
}

function setBusy(id: string, busy: boolean): void {
  const node = $(id) as HTMLButtonElement;
  node.disabled = busy;
}

// ----- credential storage

function loadCredential(): Credential | undefined {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (typeof raw !== 'string') return undefined;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return undefined;
    const uid = parsed['uid'];
    const token = parsed['token'];
    if (typeof uid !== 'string' || typeof token !== 'string') return undefined;
    if (uid === '' || token === '') return undefined;
    return { uid, token };
  } catch {
    return undefined;
  }
}

function saveCredential(credential: Credential): void {
  if (credential.uid === '') return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(credential));
  } catch {
    log('sessionStorage 不可用，登录态只保存在内存', 'error');
  }
}

function clearCredential(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

// ----- connection lifecycle

async function connect(): Promise<void> {
  const current = ++generation;
  stopChatSession();
  setConnection('connecting', '连接中…');
  setAuthStatus('正在连接 gateway…');

  const previous = client?.currentCredential ?? loadCredential();
  client?.close();

  const gatewayUrl = await resolveGatewayUrl();
  const socket = await GatewaySocket.connect(gatewayUrl, () => {
    if (current !== generation) return;
    handleDisconnect();
  });

  if (current !== generation) {
    if (typeof socket !== 'string') socket.close();
    return;
  }
  if (typeof socket === 'string') {
    setConnection('offline', '连接失败');
    setAuthStatus(`连接 gateway 失败：${socket}`, 'error');
    show('btn-auth-reconnect', true);
    scheduleReconnect();
    return;
  }

  client = new XwechatClient(socket);
  if (previous !== undefined && previous.uid !== '')
    client.setCredential(previous);

  reconnectAttempts = 0;
  setConnection('online', '已连接');
  show('btn-auth-reconnect', false);
  log(`已连接 gateway: ${gatewayUrl}`);

  if (previous !== undefined && previous.uid !== '') await restoreSession();
  else {
    showAuth();
    await ensureGuest();
  }
}

function handleDisconnect(): void {
  stopChatSession();
  client = undefined;
  setConnection('offline', '连接断开');
  show('btn-reconnect', true);
  if (selectedGid !== undefined)
    setStatus('chat-status', '连接断开，正在重连…', 'error');
  if ($('auth-screen').classList.contains('hidden') === false) {
    setAuthStatus('连接断开，正在重连…', 'error');
    show('btn-auth-reconnect', true);
  }
  scheduleReconnect();
}

function scheduleReconnect(): void {
  if (reconnectTimer !== undefined) return;
  if (reconnectAttempts >= 6) {
    setConnection('offline', '连接失败，点击重连');
    return;
  }
  const delay = Math.min(8000, 500 * 2 ** reconnectAttempts);
  reconnectAttempts += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = undefined;
    void connect();
  }, delay);
}

function setConnection(
  kind: 'online' | 'offline' | 'connecting',
  text: string,
): void {
  $('conn-dot').className =
    `dot${kind === 'online' ? ' online' : kind === 'offline' ? ' offline' : ''}`;
  setText('conn-text', text);
  show('connection-banner', kind === 'offline');
  show('btn-reconnect', kind === 'offline');
  updateComposerState();
}

async function restoreSession(): Promise<void> {
  const found = requireClient();
  if (found === undefined) return;
  const credential = found.currentCredential;
  if (credential === undefined || credential.uid === '') {
    showAuth();
    await ensureGuest();
    return;
  }

  setAuthStatus('正在恢复会话…');
  const resumed = await found.continueSession(credential);
  if (!resumed.ok) {
    clearCredential();
    found.setCredential(undefined);
    showAuth();
    fail(`会话失效: ${resumed.error}`);
    await ensureGuest();
    return;
  }

  saveCredential(resumed.value);
  await enterApp();
}

async function ensureGuest(): Promise<boolean> {
  const found = requireClient();
  if (found === undefined) {
    setAuthStatus('尚未连接 gateway', 'error');
    return false;
  }
  if (
    found.currentCredential !== undefined &&
    found.currentCredential.uid !== ''
  )
    return true;

  setAuthStatus('正在建立游客会话…');
  const guest = await found.guestToken(true);
  if (!guest.ok) {
    setAuthStatus(`建立游客会话失败：${guest.error}`, 'error');
    show('btn-auth-reconnect', true);
    return false;
  }
  setAuthStatus('已连接，可直接登录或注册', 'success');
  return true;
}

async function enterApp(): Promise<void> {
  const found = requireClient();
  if (found === undefined) return;
  show('auth-screen', false);
  show('app', true);
  setConnection('online', '已连接');
  await loadProfile();
  await refreshGroups();
  if (
    selectedGid !== undefined &&
    groups.some((group) => group.gid === selectedGid)
  )
    await selectGroup(selectedGid);
  else if (groups.length > 0) await selectGroup(groups[0]?.gid ?? '');
  else clearChatUi();
  if (infoOpen) await loadInfoTab(infoTab);
}

function showAuth(): void {
  show('app', false);
  show('auth-screen', true);
  closeInfo();
  closeModal();
  setFormError('login-error', '');
  setFormError('register-error', '');
  setAuthStatus('已连接，可直接登录或注册');
}

function requireClient(): XwechatClient | undefined {
  if (client === undefined || !client.connected) {
    fail('尚未连接 gateway');
    return undefined;
  }
  return client;
}

function requireLoggedIn(): XwechatClient | undefined {
  const found = requireClient();
  if (found === undefined) return undefined;
  const credential = found.currentCredential;
  if (credential === undefined || credential.uid === '') {
    fail('请先登录');
    return undefined;
  }
  return found;
}

function requireGid(): string | undefined {
  if (selectedGid === undefined) {
    fail('请先选择一个群');
    return undefined;
  }
  return selectedGid;
}

// ----- auth UI

function setAuthTab(tab: 'login' | 'register'): void {
  $('auth-tab-login').classList.toggle('active', tab === 'login');
  $('auth-tab-register').classList.toggle('active', tab === 'register');
  show('form-login', tab === 'login');
  show('form-register', tab === 'register');
  setFormError('login-error', '');
  setFormError('register-error', '');
}

function setAuthBusy(busy: boolean): void {
  setBusy('btn-login', busy);
  setBusy('btn-register', busy);
}

async function handleLogin(): Promise<void> {
  setFormError('login-error', '');
  const found = requireClient();
  if (found === undefined) {
    setFormError('login-error', '尚未连接 gateway');
    return;
  }
  const identifier = input('login-identifier').value.trim();
  const password = input('login-password').value;
  if (identifier === '' || password === '') {
    setFormError('login-error', '请输入 UID/UXID 和密码');
    return;
  }

  setAuthBusy(true);
  try {
    if (!(await ensureGuest())) {
      setFormError('login-error', '游客会话不可用，请重连');
      return;
    }
    const result = await found.login(identifier, password);
    if (!result.ok) {
      setFormError('login-error', `登录失败：${result.error}`);
      return;
    }
    saveCredential(result.value);
    input('login-password').value = '';
    toast(`登录成功，${shortUid(result.value.uid)}`, 'success');
    await enterApp();
  } finally {
    setAuthBusy(false);
  }
}

async function handleRegister(): Promise<void> {
  setFormError('register-error', '');
  const found = requireClient();
  if (found === undefined) {
    setFormError('register-error', '尚未连接 gateway');
    return;
  }
  const password = input('register-password').value;
  const confirm = input('register-password-confirm').value;
  if (password === '') {
    setFormError('register-error', '请输入密码');
    return;
  }
  if (password !== confirm) {
    setFormError('register-error', '两次密码不一致');
    return;
  }

  setAuthBusy(true);
  try {
    if (!(await ensureGuest())) {
      setFormError('register-error', '游客会话不可用，请重连');
      return;
    }
    const result = await found.register(password);
    if (!result.ok) {
      setFormError('register-error', `注册失败：${result.error}`);
      return;
    }
    saveCredential(result.value);
    input('register-password').value = '';
    input('register-password-confirm').value = '';
    toast(`注册成功，${shortUid(result.value.uid)}`, 'success');
    await enterApp();
  } finally {
    setAuthBusy(false);
  }
}

async function handleLogout(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const result = await found.logout();
  if (!result.ok) {
    fail(`退出失败：${result.error}`);
    return;
  }
  clearCredential();
  found.setCredential(undefined);
  clearAppState();
  showAuth();
  await ensureGuest();
  toast('已退出登录', 'success');
}

async function handleDeleteAccount(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  if (!confirm('删除账号？群成员关系会被清理，消息保留，操作不可撤销。'))
    return;
  const result = await found.deleteAccount();
  if (!result.ok) {
    fail(`删除账号失败：${result.error}`);
    return;
  }
  clearCredential();
  clearAppState();
  showAuth();
  await ensureGuest();
  toast('账号已删除', 'success');
}

// ----- profile

async function loadProfile(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const result = await found.readProfile();
  if (!result.ok) {
    log(`读取资料失败：${result.error}`, 'error');
    return;
  }
  profile = result.value;
  const display =
    profile.nickname !== ''
      ? profile.nickname
      : profile.uxid !== ''
        ? profile.uxid
        : shortUid(profile.uid);
  setText('me-name', display);
  setText('me-id', shortUid(profile.uid));
  const avatar = $('me-avatar');
  avatar.textContent = initial(display);
  avatar.title = profile.uid;
}

function openProfileModal(): void {
  const found = requireLoggedIn();
  if (found === undefined || profile === undefined) return;

  const body = el('div', 'stack');
  const uxid = el('input');
  uxid.value = profile.uxid;
  const nickname = el('input');
  nickname.value = profile.nickname;
  const email = el('input');
  email.type = 'email';
  email.value = profile.email;

  const save = actionButton('保存资料', 'primary', () => {
    void (async () => {
      const fields: {
        field: 'uxid' | 'nickname' | 'email';
        value: string;
      }[] = [
        { field: 'uxid', value: uxid.value },
        { field: 'nickname', value: nickname.value },
        { field: 'email', value: email.value },
      ];
      for (const item of fields) {
        const result = await found.setProfileField(item.field, item.value);
        if (!result.ok) {
          fail(`更新 ${item.field} 失败：${result.error}`);
          return;
        }
      }
      await loadProfile();
      closeModal();
      toast('资料已保存', 'success');
    })();
  });

  const form = el('form', 'stack');
  form.append(
    labeled('UXID', uxid),
    labeled('昵称', nickname),
    labeled('邮箱', email),
    save,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    save.click();
  });

  const password = el('input');
  password.type = 'password';
  password.autocomplete = 'new-password';
  const change = actionButton('修改密码', 'secondary', () => {
    void (async () => {
      if (password.value === '') {
        fail('新密码不能为空');
        return;
      }
      const result = await found.changePassword(password.value);
      if (!result.ok) {
        fail(`修改密码失败：${result.error}`);
        return;
      }
      password.value = '';
      toast('密码已修改', 'success');
    })();
  });
  const passwordForm = el('form', 'stack');
  passwordForm.append(labeled('新密码', password), change);
  passwordForm.addEventListener('submit', (event) => {
    event.preventDefault();
    change.click();
  });

  body.append(
    el('h3', 'section-title', '资料'),
    form,
    el('h3', 'section-title', '安全'),
    passwordForm,
  );
  openModal('个人资料', body);
}

// ----- group list / conversations

async function refreshGroups(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const list = await found.listMyGroups();
  if (!list.ok) {
    fail(`加载群列表失败：${list.error}`);
    return;
  }

  const old = new Map(groups.map((group) => [group.gid, group]));
  const next: GroupItem[] = [];
  for (const gid of list.value) {
    let name = '';
    const named = await found.readGroupField(gid, 'name');
    if (named.ok) name = named.value;
    const previous = old.get(gid);
    next.push({
      gid,
      name,
      preview: previous?.preview ?? '',
      previewAt: previous?.previewAt ?? '',
      unread: previous?.unread ?? 0,
    });
  }
  groups = next;
  renderConversations();

  if (
    selectedGid !== undefined &&
    !groups.some((group) => group.gid === selectedGid)
  ) {
    selectedGid = undefined;
    clearChatUi();
  }
  if (selectedGid !== undefined) {
    const current = groups.find((group) => group.gid === selectedGid);
    if (current !== undefined) updateChatHeader(current);
  }

  void refreshPreviews();
}

function renderConversations(): void {
  const list = $('conversation-list');
  list.replaceChildren();
  const query = groupSearch.trim().toLowerCase();
  const filtered = groups.filter(
    (group) =>
      query === '' ||
      group.name.toLowerCase().includes(query) ||
      group.gid.toLowerCase().includes(query),
  );

  if (filtered.length === 0) {
    const empty = el(
      'div',
      'conversation-empty',
      groups.length === 0 ? '还没有群聊' : '没有匹配的群聊',
    );
    list.append(empty);
    return;
  }

  for (const group of filtered) {
    const item = el('button', 'conversation');
    item.type = 'button';
    if (group.gid === selectedGid) item.classList.add('active');
    item.addEventListener('click', () => {
      void selectGroup(group.gid);
    });

    const avatar = el('div', 'avatar conversation-avatar', initial(group.name));
    const body = el('div', 'conversation-body');
    const top = el('div', 'conversation-top');
    top.append(
      el(
        'strong',
        'conversation-name',
        group.name === '' ? '未命名群' : group.name,
      ),
      el('span', 'conversation-time', formatTime(group.previewAt)),
    );
    const preview = el(
      'span',
      'conversation-preview',
      group.preview === '' ? '暂无消息' : group.preview,
    );
    body.append(top, preview);
    item.append(avatar, body);
    if (group.unread > 0)
      item.append(el('span', 'unread-badge', String(group.unread)));
    list.append(item);
  }
}

async function refreshPreviews(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const gen = ++previewGeneration;
  const targets = groups.slice(0, MAX_PREVIEW_GROUPS);

  for (const group of targets) {
    if (gen !== previewGeneration) return;
    const mids = await found.listMessages(group.gid, 0, ALL_MESSAGES);
    if (gen !== previewGeneration) return;
    if (!mids.ok) continue;
    const last = mids.value[mids.value.length - 1];
    if (last === undefined) continue;
    const message = await found.readMessage(group.gid, last);
    if (gen !== previewGeneration) return;
    if (!message.ok) continue;
    updatePreview(group.gid, message.value);
  }
}

function updatePreview(gid: string, message: MessageInfo): void {
  const group = groups.find((item) => item.gid === gid);
  if (group === undefined) return;
  group.preview = `${shortUid(message.sender)}: ${message.body}`;
  group.previewAt = message.createdAt;
  renderConversations();
}

function updateChatHeader(group: GroupItem): void {
  setText('chat-name', group.name === '' ? '未命名群' : group.name);
  setText('chat-sub', group.gid);
  setText('info-title', group.name === '' ? '群信息' : group.name);
  setText('info-name', group.name === '' ? '未命名群' : group.name);
  setText('info-gid', group.gid);
  $('chat-avatar').textContent = initial(group.name);
  $('info-avatar').textContent = initial(group.name);
}

async function selectGroup(gid: string): Promise<void> {
  if (gid === '') return;
  const group = groups.find((item) => item.gid === gid);
  if (group === undefined) return;
  const found = requireLoggedIn();
  if (found === undefined) return;

  if (selectedGid === gid && chatSession !== undefined) {
    clearUnread();
    return;
  }

  stopChatSession();
  selectedGid = gid;
  unread = 0;
  group.unread = 0;
  messages = [];
  updateChatHeader(group);
  show('chat-empty', false);
  show('chat-main', true);
  show('btn-new-messages', false);
  $('message-list').replaceChildren();
  setStatus('chat-status', '加载消息…');
  updateComposerState();
  renderConversations();

  const session = new ChatSession(found, gid, {
    pageSize: PAGE_SIZE,
    onMessages: (next, change) => {
      if (selectedGid !== gid) return;
      messages = [...next];
      renderMessages(change);
      const last = next[next.length - 1];
      if (last !== undefined) updatePreview(gid, last);
    },
    onNewMessage: (message) => {
      if (selectedGid === gid) updatePreview(gid, message);
    },
    onStatus: (message, kind) => {
      if (selectedGid !== gid) return;
      setStatus('chat-status', message, kind);
    },
  });
  chatSession = session;
  await session.open();
  if (infoOpen) await loadInfoTab(infoTab);
}

function stopChatSession(): void {
  const session = chatSession;
  chatSession = undefined;
  messages = [];
  unread = 0;
  if (session !== undefined) void session.close();
}

function clearChatUi(): void {
  stopChatSession();
  selectedGid = undefined;
  closeInfo();
  show('chat-main', false);
  show('chat-empty', true);
  updateComposerState();
  renderConversations();
}

function renderMessages(change: MessageChange): void {
  const stick =
    change === 'replace' ? true : !document.hidden && isNearBottom();
  const list = $('message-list');
  list.replaceChildren();

  if (messages.length === 0)
    list.append(el('div', 'message-empty', '还没有消息，打个招呼吧'));
  else for (const message of messages) list.append(renderMessage(message));

  if (stick) {
    scrollToBottom();
    clearUnread();
  } else if (change === 'append') {
    unread += 1;
    updateUnread();
  }
}

function renderMessage(message: MessageInfo): HTMLElement {
  const self = profile !== undefined && message.sender === profile.uid;
  const row = el('div', `message-row${self ? ' self' : ''}`);
  if (!self) {
    const avatar = el('div', 'avatar message-avatar', initial(message.sender));
    row.append(avatar);
  }
  const stack = el('div', 'message-stack');
  const meta = el('div', 'message-meta');
  meta.append(
    el('span', 'message-sender', self ? '我' : shortUid(message.sender)),
    el('span', 'message-time', formatTime(message.createdAt)),
  );
  const bubble = el('div', 'bubble', message.body);
  stack.append(meta, bubble);
  row.append(stack);
  return row;
}

function isNearBottom(): boolean {
  const scroll = $('message-scroll');
  return scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 80;
}

function scrollToBottom(): void {
  const scroll = $('message-scroll');
  scroll.scrollTop = scroll.scrollHeight;
}

function updateUnread(): void {
  const badge = $('btn-new-messages');
  badge.textContent = `${unread} 条新消息 ↓`;
  show('btn-new-messages', unread > 0);
  const group = groups.find((item) => item.gid === selectedGid);
  if (group !== undefined) {
    group.unread = unread;
    renderConversations();
  }
}

function clearUnread(): void {
  unread = 0;
  show('btn-new-messages', false);
  const group = groups.find((item) => item.gid === selectedGid);
  if (group !== undefined && group.unread !== 0) {
    group.unread = 0;
    renderConversations();
  }
}

async function handleSend(): Promise<void> {
  if (sending) return;
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const body = textarea('message-input').value;
  if (body.trim() === '') return;

  sending = true;
  setBusy('btn-send', true);
  try {
    const result = await found.sendMessage(gid, body);
    if (!result.ok) {
      fail(`发送失败：${result.error}`);
      return;
    }
    textarea('message-input').value = '';
    if (chatSession !== undefined) await chatSession.refresh();
  } finally {
    sending = false;
    setBusy('btn-send', false);
    updateComposerState();
    textarea('message-input').focus();
  }
}

function updateComposerState(): void {
  const connected = client !== undefined && client.connected;
  const canSend =
    connected &&
    selectedGid !== undefined &&
    !sending &&
    !$('chat-main').classList.contains('hidden');
  setBusy('btn-send', !canSend);
  const messageInput = textarea('message-input');
  messageInput.disabled = !connected || selectedGid === undefined;
}

// ----- group creation / discover

function openCreateGroupModal(): void {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const name = el('input');
  name.placeholder = '群名（可稍后修改）';
  const error = el('p', 'form-error hidden');
  const submit = actionButton('创建群聊', 'primary wide', () => {
    void (async () => {
      submit.disabled = true;
      const created = await found.createGroup();
      if (!created.ok) {
        submit.disabled = false;
        error.textContent = `创建失败：${created.error}`;
        error.className = 'form-error';
        return;
      }
      if (name.value.trim() !== '') {
        const named = await found.setGroupName(
          created.value,
          name.value.trim(),
        );
        if (!named.ok) fail(`设置群名失败：${named.error}`);
      }
      closeModal();
      await refreshGroups();
      await selectGroup(created.value);
    })();
  });
  const form = el('form', 'stack');
  form.append(labeled('群名', name), error, submit);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit.click();
  });
  openModal('创建群聊', form);
}

function openDiscoverModal(): void {
  const found = requireLoggedIn();
  if (found === undefined) return;

  const body = el('div', 'stack');
  const list = el('div', 'discover-list');
  const joinGid = el('input');
  joinGid.placeholder = 'GID / GXID';
  const joinCode = el('input');
  joinCode.placeholder = '邀请码';
  const joinError = el('p', 'form-error hidden');
  const join = actionButton('兑换邀请码', 'secondary', () => {
    void (async () => {
      const gid = await found.resolveGroup(joinGid.value.trim());
      if (!gid.ok) {
        joinError.textContent = `解析群失败：${gid.error}`;
        joinError.className = 'form-error';
        return;
      }
      const result = await found.redeemInvite(gid.value, joinCode.value.trim());
      if (!result.ok) {
        joinError.textContent = `兑换失败：${result.error}`;
        joinError.className = 'form-error';
        return;
      }
      closeModal();
      await refreshGroups();
      await selectGroup(gid.value);
    })();
  });
  const joinForm = el('form', 'stack');
  joinForm.append(
    el('h3', 'section-title', '通过邀请码加入'),
    labeled('GID / GXID', joinGid),
    labeled('邀请码', joinCode),
    joinError,
    join,
  );
  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    join.click();
  });

  const applyGid = el('input');
  applyGid.placeholder = 'GID / GXID';
  const applyError = el('p', 'form-error hidden');
  const apply = actionButton('申请加入', 'secondary', () => {
    void (async () => {
      const gid = await found.resolveGroup(applyGid.value.trim());
      if (!gid.ok) {
        applyError.textContent = `解析群失败：${gid.error}`;
        applyError.className = 'form-error';
        return;
      }
      const result = await found.applyToGroup(gid.value);
      if (!result.ok) {
        applyError.textContent = `申请失败：${result.error}`;
        applyError.className = 'form-error';
        return;
      }
      toast('申请已提交，等待审批', 'success');
    })();
  });
  const applyForm = el('form', 'stack');
  applyForm.append(
    el('h3', 'section-title', '申请加入'),
    labeled('GID / GXID', applyGid),
    applyError,
    apply,
  );
  applyForm.addEventListener('submit', (event) => {
    event.preventDefault();
    apply.click();
  });

  body.append(el('h3', 'section-title', '公开群'), list, joinForm, applyForm);
  openModal('发现群', body);

  void (async () => {
    const discovered = await found.discoverGroups();
    list.replaceChildren();
    if (!discovered.ok) {
      list.append(el('p', 'form-error', `读取公开群失败：${discovered.error}`));
      return;
    }
    if (discovered.value.length === 0) {
      list.append(el('p', 'muted small', '没有公开群'));
      return;
    }
    for (const gid of discovered.value) {
      const named = await found.readGroupField(gid, 'name');
      const row = el('div', 'discover-row');
      row.append(
        el('div', 'grow', named.ok && named.value !== '' ? named.value : gid),
      );
      if (groups.some((group) => group.gid === gid))
        row.append(
          actionButton('查看', 'secondary tiny', () => {
            closeModal();
            void selectGroup(gid);
          }),
        );
      else
        row.append(
          actionButton('申请', 'secondary tiny', () => {
            void (async () => {
              const result = await found.applyToGroup(gid);
              if (!result.ok) fail(`申请失败：${result.error}`);
              else toast('申请已提交', 'success');
            })();
          }),
        );
      list.append(row);
    }
  })();
}

// ----- info panel

function setInfoOpen(open: boolean): void {
  infoOpen = open;
  $('app').classList.toggle('info-open', open);
  show('drawer-backdrop', open && window.innerWidth <= 1180);
  if (open) void loadInfoTab(infoTab);
}

function closeInfo(): void {
  infoOpen = false;
  $('app').classList.remove('info-open');
  show('drawer-backdrop', false);
}

function activateInfoTab(tab: InfoTab): void {
  infoTab = tab;
  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '.info-tab',
  ))
    button.classList.toggle('active', button.dataset['infoTab'] === tab);
  for (const panel of document.querySelectorAll<HTMLElement>(
    '[data-info-panel]',
  ))
    panel.classList.toggle('hidden', panel.dataset['infoPanel'] !== tab);
  void loadInfoTab(tab);
}

async function loadInfoTab(tab: InfoTab): Promise<void> {
  const gid = requireGid();
  if (gid === undefined) return;
  switch (tab) {
    case 'overview':
      await loadOverview(gid);
      return;
    case 'members':
      await loadMembers(gid);
      return;
    case 'invites':
      await loadInvites(gid);
      return;
    case 'applications':
      await loadApplications(gid);
      return;
    case 'settings':
      await loadSettings(gid);
      return;
    default:
      return;
  }
}

async function loadOverview(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  setStatus('overview-status', '加载中…');
  const errors: string[] = [];

  const name = await found.readGroupField(gid, 'name');
  if (name.ok) {
    setValue('group-name-input', name.value);
    setText('info-name', name.value === '' ? '未命名群' : name.value);
  } else errors.push(`群名: ${name.error}`);

  const gxid = await found.readGroupField(gid, 'gxid');
  if (gxid.ok) setValue('group-gxid-input', gxid.value);
  else errors.push(`GXID: ${gxid.error}`);

  const owner = await found.readGroupField(gid, 'owner');
  if (owner.ok) setText('info-owner', owner.value);
  else errors.push(`群主: ${owner.error}`);

  const members = await found.listMembers(gid);
  if (members.ok) {
    setText('info-member-count', `${members.value.length} 位成员`);
    currentMembers = members.value;
  } else errors.push(`成员: ${members.error}`);

  setStatus(
    'overview-status',
    errors.length === 0 ? '' : errors.join(' · '),
    errors.length === 0 ? 'success' : 'error',
  );
}

async function loadMembers(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const settings = await found.readSettings(gid);
  if (!settings.ok) {
    setStatus('members-status', `读取设置失败：${settings.error}`, 'error');
    return;
  }
  currentSettings = settings.value;
  currentRoles = settings.value.roles;
  refreshRoleDatalist();

  const members = await found.listMembers(gid);
  if (!members.ok) {
    setStatus('members-status', `读取成员失败：${members.error}`, 'error');
    return;
  }
  currentMembers = members.value;
  setText('info-member-count', `${members.value.length} 位成员`);
  renderMembers(gid);
  setStatus('members-status', '', 'success');
}

function renderMembers(gid: string): void {
  const container = $('member-list');
  container.replaceChildren();
  const query = memberSearch.trim().toLowerCase();
  const filtered = currentMembers.filter(
    (member) => query === '' || member.uid.toLowerCase().includes(query),
  );
  if (filtered.length === 0) {
    container.append(el('p', 'muted small', '没有匹配的成员'));
    return;
  }

  const nonMemberRole = currentSettings?.nonMemberRole;
  const assignable = currentRoles.filter(
    (role) => role.name !== 'owner' && role.name !== nonMemberRole,
  );
  for (const member of filtered) {
    const row = el('div', 'member-row');
    row.append(
      el('div', 'avatar small', initial(member.uid)),
      el('div', 'member-info', member.uid),
      el('span', 'role-badge', member.role),
    );
    if (member.role !== 'owner') {
      const picker = el('select', 'role-select');
      for (const role of assignable) {
        const option = el('option', undefined, role.name);
        option.value = role.name;
        option.selected = role.name === member.role;
        picker.append(option);
      }
      const save = actionButton('保存', 'secondary tiny', () => {
        void (async () => {
          const found = requireLoggedIn();
          if (found === undefined) return;
          const result = await found.setMemberRole(
            gid,
            member.uid,
            picker.value,
          );
          if (!result.ok) fail(`修改角色失败：${result.error}`);
          else await loadMembers(gid);
        })();
      });
      const remove = actionButton('移除', 'danger tiny', () => {
        if (!confirm(`移除成员 ${member.uid}？`)) return;
        void (async () => {
          const found = requireLoggedIn();
          if (found === undefined) return;
          const result = await found.removeMember(gid, member.uid);
          if (!result.ok) fail(`移除成员失败：${result.error}`);
          else await loadMembers(gid);
        })();
      });
      row.append(picker, save, remove);
    }
    container.append(row);
  }
}

async function loadInvites(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const codes = await found.listInvites(gid);
  if (!codes.ok) {
    setStatus('invites-status', `读取邀请失败：${codes.error}`, 'error');
    return;
  }
  const invites: InviteInfo[] = [];
  for (const code of codes.value) {
    const detail = await found.getInvite(gid, code);
    if (detail.ok) invites.push(detail.value);
  }
  currentInvites = invites;
  renderInvites(gid);
  setStatus('invites-status', '', 'success');
}

function renderInvites(gid: string): void {
  const container = $('invite-list');
  container.replaceChildren();
  if (currentInvites.length === 0) {
    container.append(el('p', 'muted small', '没有未过期邀请'));
    return;
  }
  for (const invite of currentInvites) {
    const row = el('div', 'invite-row');
    const info = el('div', 'grow');
    info.append(
      el('div', 'invite-code', invite.code),
      el(
        'div',
        'muted small',
        `创建者 ${shortUid(invite.createdBy)} · 过期 ${formatTime(invite.expiresAt)}`,
      ),
    );
    const copy = actionButton('复制', 'secondary tiny', () => {
      void (async () => {
        try {
          await navigator.clipboard.writeText(invite.code);
          toast('邀请码已复制', 'success');
        } catch {
          toast('复制失败，请手动选择', 'error');
        }
      })();
    });
    const revoke = actionButton('撤销', 'danger tiny', () => {
      if (!confirm(`撤销邀请 ${invite.code}？`)) return;
      void (async () => {
        const found = requireLoggedIn();
        if (found === undefined) return;
        const result = await found.revokeInvite(gid, invite.code);
        if (!result.ok) fail(`撤销失败：${result.error}`);
        else await loadInvites(gid);
      })();
    });
    row.append(info, copy, revoke);
    container.append(row);
  }
}

async function loadApplications(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const result = await found.listApplications(gid);
  if (!result.ok) {
    setStatus('applications-status', `读取申请失败：${result.error}`, 'error');
    return;
  }
  currentApplications = result.value;
  renderApplications(gid);
  setStatus('applications-status', '', 'success');
}

function renderApplications(gid: string): void {
  const container = $('application-list');
  container.replaceChildren();
  if (currentApplications.length === 0) {
    container.append(el('p', 'muted small', '没有待处理申请'));
    return;
  }
  const uid = profile?.uid ?? '';
  for (const application of currentApplications) {
    const row = el('div', 'application-row');
    row.append(
      el('div', 'avatar small', initial(application.uid)),
      el('div', 'grow', application.uid),
      el('span', 'role-badge', application.status),
    );
    if (application.uid === uid)
      row.append(
        actionButton('撤回', 'danger tiny', () => {
          void (async () => {
            const found = requireLoggedIn();
            if (found === undefined) return;
            const result = await found.withdrawApplication(
              gid,
              application.uid,
            );
            if (!result.ok) fail(`撤回失败：${result.error}`);
            else await loadApplications(gid);
          })();
        }),
      );
    else
      row.append(
        actionButton('通过', 'secondary tiny', () => {
          void reviewApplication(gid, application.uid, 'approved');
        }),
        actionButton('拒绝', 'danger tiny', () => {
          void reviewApplication(gid, application.uid, 'rejected');
        }),
      );
    container.append(row);
  }
}

async function reviewApplication(
  gid: string,
  uid: string,
  status: 'approved' | 'rejected',
): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const result = await found.reviewApplication(gid, uid, status);
  if (!result.ok) {
    fail(`审批失败：${result.error}`);
    return;
  }
  await loadApplications(gid);
  await loadMembers(gid);
}

async function loadSettings(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const settings = await found.readSettings(gid);
  if (!settings.ok) {
    setStatus('settings-status', `读取设置失败：${settings.error}`, 'error');
    return;
  }
  currentSettings = settings.value;
  currentRoles = settings.value.roles;
  refreshRoleDatalist();
  select('setting-visibility').value = settings.value.visibility;
  setValue('setting-member-role', settings.value.memberRole);
  setValue('setting-nonmember-role', settings.value.nonMemberRole);
  setValue('setting-formerowner-role', settings.value.formerOwnerRole);
  renderRoles();
  setStatus('settings-status', '', 'success');
}

function refreshRoleDatalist(): void {
  const list = $('role-names') as HTMLDataListElement;
  list.replaceChildren();
  for (const role of currentRoles) {
    const option = el('option');
    option.value = role.name;
    list.append(option);
  }
}

function renderRoles(): void {
  const container = $('role-list');
  container.replaceChildren();
  for (const role of currentRoles) {
    const card = el('div', 'role-card');
    const head = el('div', 'role-head');
    head.append(el('strong', undefined, role.name));
    if (role.name === 'owner') head.append(el('span', 'role-badge', '锁定'));
    else {
      const rank = el('input', 'rank-input');
      rank.type = 'number';
      rank.min = '0';
      rank.max = '999';
      rank.value = String(role.rank);
      const save = actionButton('保存 rank', 'secondary tiny', () => {
        void (async () => {
          const found = requireLoggedIn();
          const gid = requireGid();
          if (found === undefined || gid === undefined) return;
          const result = await found.setRoleRank(
            gid,
            role.name,
            Number(rank.value),
          );
          if (!result.ok) fail(`保存 rank 失败：${result.error}`);
          else await loadSettings(gid);
        })();
      });
      head.append(rank, save);
    }
    card.append(head);

    const permissions = el('div', 'permission-list');
    for (const permission of role.permissions) {
      const chip = el('span', 'permission', permission);
      if (role.name !== 'owner')
        chip.append(
          actionButton('×', 'chip-remove', () => {
            void (async () => {
              const found = requireLoggedIn();
              const gid = requireGid();
              if (found === undefined || gid === undefined) return;
              const result = await found.removeRolePermission(
                gid,
                role.name,
                permission,
              );
              if (!result.ok) fail(`移除权限失败：${result.error}`);
              else await loadSettings(gid);
            })();
          }),
        );
      permissions.append(chip);
    }
    card.append(permissions);

    if (role.name !== 'owner') {
      const available = ALL_PERMISSIONS.filter(
        (permission) => !role.permissions.includes(permission),
      );
      if (available.length > 0) {
        const picker = el('select', 'permission-select');
        for (const permission of available) {
          const option = el('option', undefined, permission);
          option.value = permission;
          picker.append(option);
        }
        const add = actionButton('添加权限', 'secondary tiny', () => {
          void (async () => {
            const found = requireLoggedIn();
            const gid = requireGid();
            if (found === undefined || gid === undefined) return;
            const result = await found.addRolePermission(
              gid,
              role.name,
              picker.value,
            );
            if (!result.ok) fail(`添加权限失败：${result.error}`);
            else await loadSettings(gid);
          })();
        });
        const addRow = el('div', 'role-add');
        addRow.append(picker, add);
        card.append(addRow);
      }
    }
    container.append(card);
  }
}

// ----- info actions

async function handleSaveName(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const result = await found.setGroupName(gid, input('group-name-input').value);
  if (!result.ok) {
    setStatus('overview-status', `保存群名失败：${result.error}`, 'error');
    return;
  }
  await refreshGroups();
  await loadOverview(gid);
}

async function handleSaveGxid(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const result = await found.setGroupGxid(
    gid,
    input('group-gxid-input').value.trim(),
  );
  if (!result.ok) {
    setStatus('overview-status', `保存 GXID 失败：${result.error}`, 'error');
    return;
  }
  await loadOverview(gid);
}

async function handleTransfer(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const uid = input('transfer-uid').value.trim();
  if (uid === '') {
    setStatus('overview-status', '请输入目标 UID', 'error');
    return;
  }
  if (!confirm(`把群主转让给 ${uid}？`)) return;
  const result = await found.transferOwner(gid, uid);
  if (!result.ok) {
    setStatus('overview-status', `转让失败：${result.error}`, 'error');
    return;
  }
  input('transfer-uid').value = '';
  await refreshGroups();
  await loadOverview(gid);
}

async function handleLeave(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  if (!confirm('确定退出这个群？')) return;
  const result = await found.leaveGroup(gid);
  if (!result.ok) {
    fail(`退出失败：${result.error}`);
    return;
  }
  removeGroupFromUi(gid);
  toast('已退出群聊', 'success');
}

async function handleDissolve(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  if (!confirm('解散群？成员、邀请、申请会删除，消息文件尽量清理。')) return;
  const result = await found.dissolveGroup(gid);
  if (!result.ok) {
    fail(`解散失败：${result.error}`);
    return;
  }
  removeGroupFromUi(gid);
  toast('群聊已解散', 'success');
}

function removeGroupFromUi(gid: string): void {
  stopChatSession();
  selectedGid = undefined;
  groups = groups.filter((group) => group.gid !== gid);
  renderConversations();
  clearChatUi();
  closeInfo();
}

// ----- info events

async function handleCreateInvite(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const result = await found.createInvite(gid);
  if (!result.ok) {
    fail(`创建邀请失败：${result.error}`);
    return;
  }
  toast(`已创建邀请：${result.value}`, 'success');
  await loadInvites(gid);
}

async function handleJoinCode(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const gid = await found.resolveGroup(input('join-gid').value.trim());
  if (!gid.ok) {
    setStatus('invites-status', `解析群失败：${gid.error}`, 'error');
    return;
  }
  const result = await found.redeemInvite(
    gid.value,
    input('join-code').value.trim(),
  );
  if (!result.ok) {
    setStatus('invites-status', `兑换失败：${result.error}`, 'error');
    return;
  }
  input('join-gid').value = '';
  input('join-code').value = '';
  await refreshGroups();
  await selectGroup(gid.value);
}

async function handleApplyGroup(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const result = await found.applyToGroup(gid);
  if (!result.ok) fail(`申请失败：${result.error}`);
  else {
    toast('申请已提交，等待审批', 'success');
    await loadApplications(gid);
  }
}

async function handleMyApplication(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  const uid = profile?.uid;
  if (found === undefined || gid === undefined || uid === undefined) return;
  const result = await found.getApplication(gid, uid);
  if (!result.ok) {
    setStatus('applications-status', `读取失败：${result.error}`, 'error');
    return;
  }
  setStatus('applications-status', `我的申请状态：${result.value}`, 'success');
}

async function handleWithdrawApplication(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  const uid = profile?.uid;
  if (found === undefined || gid === undefined || uid === undefined) return;
  const result = await found.withdrawApplication(gid, uid);
  if (!result.ok) fail(`撤回失败：${result.error}`);
  else await loadApplications(gid);
}

async function handleSettingsSave(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const updates: {
    field: 'visibility' | 'memberRole' | 'nonMemberRole' | 'formerOwnerRole';
    value: string;
  }[] = [
    { field: 'visibility', value: select('setting-visibility').value },
    { field: 'memberRole', value: input('setting-member-role').value },
    { field: 'nonMemberRole', value: input('setting-nonmember-role').value },
    {
      field: 'formerOwnerRole',
      value: input('setting-formerowner-role').value,
    },
  ];
  const errors: string[] = [];
  for (const update of updates) {
    if (currentSettings?.[update.field] === update.value) continue;
    const result = await found.setSetting(gid, update.field, update.value);
    if (!result.ok) errors.push(`${update.field}: ${result.error}`);
  }
  await loadSettings(gid);
  if (errors.length > 0)
    setStatus('settings-status', errors.join(' · '), 'error');
  else toast('群设置已保存', 'success');
}

async function handleAddRole(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const name = input('new-role-name').value.trim();
  const rank = Number(input('new-role-rank').value);
  if (name === '' || !Number.isInteger(rank)) {
    setStatus('roles-status', '角色名和整数 rank 必填', 'error');
    return;
  }
  const result = await found.setRoleRank(gid, name, rank);
  if (!result.ok) {
    setStatus('roles-status', `添加角色失败：${result.error}`, 'error');
    return;
  }
  input('new-role-name').value = '';
  input('new-role-rank').value = '';
  await loadSettings(gid);
}

// ----- modal / log / misc UI

function labeled(text: string, control: HTMLElement): HTMLLabelElement {
  const label = el('label');
  label.append(document.createTextNode(text), control);
  return label;
}

function openModal(title: string, body: HTMLElement): void {
  closeInfo();
  setSidebarOpen(false);
  setText('modal-title', title);
  $('modal-body').replaceChildren(body);
  show('modal', true);
  show('drawer-backdrop', false);
}

function closeModal(): void {
  show('modal', false);
  $('modal-body').replaceChildren();
}

function clearAppState(): void {
  stopChatSession();
  selectedGid = undefined;
  groups = [];
  messages = [];
  unread = 0;
  profile = undefined;
  currentSettings = undefined;
  currentRoles = [];
  currentMembers = [];
  currentInvites = [];
  currentApplications = [];
  closeInfo();
  renderConversations();
  show('chat-main', false);
  show('chat-empty', true);
  updateComposerState();
}

function setSidebarOpen(open: boolean): void {
  $('app').classList.toggle('sidebar-open', open);
  show('drawer-backdrop', open);
}

// ----- bindings

function bind(): void {
  onClick('auth-tab-login', () => setAuthTab('login'));
  onClick('auth-tab-register', () => setAuthTab('register'));
  onClick('btn-auth-reconnect', () => {
    show('btn-auth-reconnect', false);
    void connect();
  });

  onSubmit('form-login', handleLogin);
  onSubmit('form-register', handleRegister);

  onClick('menu-profile', () => {
    $('user-menu').classList.add('hidden');
    openProfileModal();
  });
  onClick('menu-logout', handleLogout);
  onClick('menu-delete', handleDeleteAccount);
  onClick('btn-user-menu', () => {
    $('user-menu').classList.toggle('hidden');
  });

  onClick('btn-new-group', openCreateGroupModal);
  onClick('btn-empty-create', openCreateGroupModal);
  onClick('btn-discover', openDiscoverModal);
  onClick('btn-refresh-groups', refreshGroups);
  onClick('btn-refresh-messages', () => {
    void chatSession?.refresh();
    toast('正在刷新消息', 'info');
  });
  onClick('btn-toggle-info', () => setInfoOpen(!infoOpen));
  onClick('btn-close-info', closeInfo);
  onClick('btn-mobile-sidebar', () => setSidebarOpen(true));
  onClick('btn-banner-reconnect', () => {
    if (reconnectTimer !== undefined) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    }
    reconnectAttempts = 0;
    void connect();
  });
  onClick('btn-reconnect', () => {
    reconnectAttempts = 0;
    void connect();
  });

  input('group-search').addEventListener('input', () => {
    groupSearch = input('group-search').value;
    renderConversations();
  });
  input('member-search').addEventListener('input', () => {
    memberSearch = input('member-search').value;
    renderMembers(selectedGid ?? '');
  });

  const messageInput = textarea('message-input');
  messageInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      void handleSend();
    }
  });
  messageInput.addEventListener('input', () => {
    messageInput.style.height = 'auto';
    messageInput.style.height = `${Math.min(120, messageInput.scrollHeight)}px`;
  });
  onClick('btn-send', handleSend);

  $('message-scroll').addEventListener('scroll', () => {
    if (isNearBottom()) clearUnread();
  });
  onClick('btn-new-messages', () => {
    scrollToBottom();
    clearUnread();
  });

  for (const button of document.querySelectorAll<HTMLButtonElement>(
    '.info-tab',
  ))
    button.addEventListener('click', () => {
      const tab = button.dataset['infoTab'];
      if (
        tab === 'overview' ||
        tab === 'members' ||
        tab === 'invites' ||
        tab === 'applications' ||
        tab === 'settings'
      )
        activateInfoTab(tab);
    });

  onSubmit('form-group-name', handleSaveName);
  onSubmit('form-group-gxid', handleSaveGxid);
  onSubmit('form-transfer', handleTransfer);
  onClick('btn-leave-group', handleLeave);
  onClick('btn-dissolve-group', handleDissolve);
  onClick('btn-refresh-members', () => {
    const gid = requireGid();
    if (gid !== undefined) void loadMembers(gid);
  });
  onClick('btn-create-invite', handleCreateInvite);
  onClick('btn-refresh-invites', () => {
    const gid = requireGid();
    if (gid !== undefined) void loadInvites(gid);
  });
  onSubmit('form-join-code', handleJoinCode);
  onClick('btn-apply-group', handleApplyGroup);
  onClick('btn-my-application', handleMyApplication);
  onClick('btn-withdraw-application', handleWithdrawApplication);
  onClick('btn-refresh-applications', () => {
    const gid = requireGid();
    if (gid !== undefined) void loadApplications(gid);
  });
  onSubmit('form-settings', handleSettingsSave);
  onSubmit('form-add-role', handleAddRole);

  onClick('btn-close-modal', closeModal);
  $('modal').addEventListener('click', (event) => {
    if (event.target === $('modal')) closeModal();
  });
  onClick('btn-toggle-log', () => {
    const hidden = $('log-panel').classList.contains('hidden');
    show('log-panel', hidden);
  });
  onClick('btn-close-log', () => show('log-panel', false));

  $('drawer-backdrop').addEventListener('click', () => {
    setSidebarOpen(false);
    closeInfo();
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape')
      if (!$('modal').classList.contains('hidden')) closeModal();
      else if (infoOpen) closeInfo();
      else setSidebarOpen(false);
  });
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (!$('user-menu').classList.contains('hidden')) {
      const menu = $('user-menu');
      const trigger = $('btn-user-menu');
      if (!menu.contains(target) && !trigger.contains(target))
        menu.classList.add('hidden');
    }
  });

  // 移动端选中群后收起侧栏。
  $('conversation-list').addEventListener('click', () => {
    if (window.innerWidth <= 760) setSidebarOpen(false);
  });
}

function boot(): void {
  bind();
  setAuthTab('login');
  setConnection('connecting', '连接中…');
  void connect();
}

boot();
