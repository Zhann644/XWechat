import {
  ALL_PERMISSIONS,
  GatewaySocket,
  XwechatClient,
  resolveGatewayUrl,
} from './gateway.js';
import type {
  ApplicationInfo,
  GroupSettingsInfo,
  MemberInfo,
  Profile,
  RoleInfo,
} from './gateway.js';
import { isRecord } from './protocol.js';
import type { Credential, Outcome } from './protocol.js';

/**
 * 纯 DOM 的 Web 客户端。没有框架，也没有任何 store 依赖：
 * 所有数据都来自 gateway 的路径/动作，浏览器直接连 gateway WebSocket。
 */

const STORAGE_KEY = 'xwechat.web.credential.v1';
const MAX_LOG_LINES = 200;

let client: XwechatClient | undefined;
let generation = 0;
let selectedGid: string | undefined;
let currentSettings: GroupSettingsInfo | undefined;
let currentRoles: readonly RoleInfo[] = [];
let profile: Profile | undefined;
let activeTab = 'overview';
let reconnectAttempts = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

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

function button(
  text: string,
  className: string,
  onClick: () => void,
): HTMLButtonElement {
  const node = el('button', className, text);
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
  node.className = `status${kind === 'info' ? '' : ` ${kind}`}`;
}

function clearNode(id: string): void {
  $(id).replaceChildren();
}

function onSubmit(id: string, handler: () => Promise<void>): void {
  $(id).addEventListener('submit', (event) => {
    event.preventDefault();
    void handler();
  });
}

function onClick(id: string, handler: () => Promise<void>): void {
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
  const item = el('li', kind, undefined);
  const time = el('span', 'time', new Date().toLocaleTimeString());
  item.append(time, document.createTextNode(message));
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
  toastTimer = setTimeout(() => {
    node.classList.add('hidden');
  }, 5000);
}

function fail(message: string): void {
  log(message, 'error');
  toast(message, 'error');
}

function setConnection(
  kind: 'online' | 'offline' | 'connecting',
  text: string,
): void {
  const dot = $('conn-dot');
  dot.className = `dot${kind === 'online' ? ' online' : kind === 'offline' ? ' offline' : ''}`;
  setText('conn-text', text);
  show('btn-reconnect', kind === 'offline');
}

// ----- generic async helpers

async function attempt<T>(
  label: string,
  task: () => Promise<Outcome<T>>,
  quiet = false,
): Promise<T | undefined> {
  try {
    const result = await task();
    if (!result.ok) {
      fail(`${label}: ${result.error}`);
      return undefined;
    }
    if (!quiet) log(`${label}: ok`, 'success');
    return result.value;
  } catch (error) {
    fail(`${label}: ${String(error)}`);
    return undefined;
  }
}

async function runVoid(
  label: string,
  task: () => Promise<Outcome<unknown>>,
  quiet = false,
): Promise<boolean> {
  try {
    const result = await task();
    if (!result.ok) {
      fail(`${label}: ${result.error}`);
      return false;
    }
    if (!quiet) log(`${label}: ok`, 'success');
    return true;
  } catch (error) {
    fail(`${label}: ${String(error)}`);
    return false;
  }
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

// ----- credential storage

function loadStoredCredential(): Credential | undefined {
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
  setConnection('connecting', '连接中…');

  const previous = client?.currentCredential ?? loadStoredCredential();
  client?.close();

  const gatewayUrl = await resolveGatewayUrl();
  const socket = await GatewaySocket.connect(gatewayUrl, () => {
    if (current !== generation) return;
    setConnection('offline', 'gateway 连接断开');
    log(`gateway 连接断开: ${gatewayUrl}`, 'error');
    scheduleReconnect();
  });

  if (current !== generation) {
    if (typeof socket !== 'string') socket.close();
    return;
  }
  if (typeof socket === 'string') {
    setConnection('offline', '连接失败');
    log(`连接 gateway 失败: ${socket}`, 'error');
    scheduleReconnect();
    return;
  }

  client = new XwechatClient(socket);
  log(`已连接 gateway: ${gatewayUrl}`);
  // 游客 token 会在旧 WebSocket 断开时被 gateway 自动 logout，重连后不要复用。
  if (previous !== undefined && previous.uid !== '')
    client.setCredential(previous);
  reconnectAttempts = 0;
  setConnection('online', '已连接');
  show('btn-reconnect', false);

  if (previous !== undefined && previous.uid !== '') await restoreSession();
  else renderLoggedOut();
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

async function restoreSession(): Promise<void> {
  const found = requireClient();
  if (found === undefined) return;
  const credential = found.currentCredential;
  if (credential === undefined || credential.uid === '') {
    renderLoggedOut();
    return;
  }

  setConnection('online', '校验会话…');
  const resumed = await found.continueSession(credential);
  if (!resumed.ok) {
    clearCredential();
    found.setCredential(undefined);
    renderLoggedOut();
    fail(`会话失效: ${resumed.error}`);
    setConnection('online', '已连接');
    return;
  }

  saveCredential(resumed.value);
  await afterLogin(resumed.value);
  setConnection('online', '已连接');
}

async function afterLogin(credential: Credential): Promise<void> {
  setText('whoami', `uid ${credential.uid}`);
  show('session-box', true);
  show('form-register', false);
  show('form-login', false);
  show('btn-guest-token', false);
  show('guest-token-label', false);
  show('guest-token-box', false);
  setText('guest-token-value', '');
  show('btn-logout', true);
  show('btn-continue', true);
  await loadProfile();
  await refreshGroups();
  if (selectedGid !== undefined) await selectGroup(selectedGid);
}

function renderLoggedOut(): void {
  profile = undefined;
  selectedGid = undefined;
  currentSettings = undefined;
  currentRoles = [];
  setText('whoami', '未登录');
  show('session-box', false);
  show('form-register', true);
  show('form-login', true);
  show('btn-guest-token', true);
  show('guest-token-label', true);
  show('guest-token-box', false);
  setText('guest-token-value', '');
  show('btn-logout', false);
  show('btn-continue', false);
  show('group-detail', false);
  show('empty-detail', true);
  setText('detail-name', '选择一个群');

  for (const id of ['my-groups', 'discover-groups']) {
    const list = $(id) as HTMLUListElement;
    list.replaceChildren();
    const item = el('li', 'muted small', '登录后加载');
    list.append(item);
  }
  $('account-list').replaceChildren();
}

// ----- account actions

async function loadProfile(): Promise<void> {
  const logged = requireLoggedIn();
  if (logged === undefined) return;
  const result = await logged.readProfile();
  if (!result.ok) {
    fail(`读取资料失败: ${result.error}`);
    return;
  }
  profile = result.value;
  setText('profile-uid', profile.uid);
  setText('profile-uxid', profile.uxid === '' ? '（未设置）' : profile.uxid);
  setText('profile-nickname', profile.nickname);
  setText('profile-email', profile.email);
  setValue('profile-input-uxid', profile.uxid);
  setValue('profile-input-nickname', profile.nickname);
  setValue('profile-input-email', profile.email);
}

async function handleGuestToken(): Promise<void> {
  const found = requireClient();
  if (found === undefined) return;
  if (
    found.currentCredential !== undefined &&
    found.currentCredential.uid !== ''
  ) {
    fail('已登录，无需游客 token');
    return;
  }
  const result = await found.guestToken(true);
  if (!result.ok) {
    fail(`获取游客 token: ${result.error}`);
    return;
  }
  setText('guest-token-value', result.value.token);
  show('guest-token-box', true);
  setText('guest-token-label', '10 分钟有效，仅保存在内存');
  log('已获取游客 token（不写入日志/长期存储）', 'success');
}

async function handleRegister(): Promise<void> {
  const found = requireClient();
  if (found === undefined) return;
  const password = input('register-password').value;
  if (password === '') {
    fail('注册需要密码');
    return;
  }
  const credential = await attempt('注册', () => found.register(password));
  if (credential === undefined) return;
  saveCredential(credential);
  setValue('register-password', '');
  toast(`注册成功 uid=${credential.uid}`, 'success');
  await afterLogin(credential);
}

async function handleLogin(): Promise<void> {
  const found = requireClient();
  if (found === undefined) return;
  const identifier = input('login-identifier').value.trim();
  const password = input('login-password').value;
  if (identifier === '' || password === '') {
    fail('登录需要 UID/UXID 和密码');
    return;
  }
  const credential = await attempt('登录', () =>
    found.login(identifier, password),
  );
  if (credential === undefined) return;
  saveCredential(credential);
  setValue('login-password', '');
  toast(`登录成功 uid=${credential.uid}`, 'success');
  await afterLogin(credential);
}

async function handleContinue(): Promise<void> {
  const found = requireClient();
  if (found === undefined) return;
  const credential = found.currentCredential;
  if (credential === undefined) {
    fail('没有可续期的会话');
    return;
  }
  const resumed = await found.continueSession(credential);
  if (!resumed.ok) {
    fail(`继续会话: ${resumed.error}`);
    return;
  }
  saveCredential(resumed.value);
  log('会话已续期', 'success');
  await afterLogin(resumed.value);
}

async function handleLogout(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const done = await runVoid('登出', () => found.logout());
  if (!done) return;
  clearCredential();
  found.setCredential(undefined);
  renderLoggedOut();
  toast('已登出', 'success');
}

async function handleDeleteAccount(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  if (!confirm('删除账号？群成员关系会被清理，消息保留，操作不可撤销。'))
    return;
  const done = await runVoid('删除账号', () => found.deleteAccount());
  if (!done) return;
  clearCredential();
  renderLoggedOut();
  toast('账号已删除', 'success');
}

async function handleSaveProfile(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const updates: {
    field: 'uxid' | 'nickname' | 'email';
    value: string;
  }[] = [
    { field: 'uxid', value: input('profile-input-uxid').value },
    { field: 'nickname', value: input('profile-input-nickname').value },
    { field: 'email', value: input('profile-input-email').value },
  ];
  for (const update of updates)
    await runVoid(`更新 ${update.field}`, () =>
      found.setProfileField(update.field, update.value),
    );
  await loadProfile();
}

async function handleChangePassword(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const password = input('password-input').value;
  if (password === '') {
    fail('新密码不能为空');
    return;
  }
  const done = await runVoid('修改密码', () => found.changePassword(password));
  if (done) setValue('password-input', '');
}

async function handleListAccounts(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const accounts = await attempt('账号列表', () => found.listAccounts());
  if (accounts === undefined) return;
  const list = $('account-list') as HTMLUListElement;
  list.replaceChildren();
  if (accounts.length === 0) {
    list.append(el('li', 'muted small', '（没有账号）'));
    return;
  }
  for (const uid of accounts) list.append(el('li', 'mono', uid));
}

// ----- groups: lists and selection

async function refreshGroups(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  setStatus('groups-status', '加载群列表…');

  const mine = await found.listMyGroups();
  if (!mine.ok) {
    setStatus('groups-status', `我的群: ${mine.error}`, 'error');
    return;
  }
  await renderGroupList('my-groups', mine.value, found);

  const discover = await found.discoverGroups();
  if (!discover.ok) {
    setStatus('groups-status', `Discover: ${discover.error}`, 'error');
    log(`Discover: ${discover.error}`, 'error');
    return;
  }
  await renderGroupList('discover-groups', discover.value, found);
  setStatus('groups-status', '群列表已加载', 'success');
}

async function renderGroupList(
  id: string,
  gids: readonly string[],
  found: XwechatClient,
): Promise<void> {
  const list = $(id) as HTMLUListElement;
  list.replaceChildren();
  if (gids.length === 0) {
    list.append(
      el(
        'li',
        'muted small',
        id === 'my-groups' ? '（还没有群）' : '（没有公开群）',
      ),
    );
    return;
  }

  for (const gid of gids) {
    const nameResult = await found.readGroupField(gid, 'name');
    const name =
      nameResult.ok && nameResult.value !== '' ? nameResult.value : '';
    const item = el('li');
    item.dataset['gid'] = gid;
    if (selectedGid === gid) item.classList.add('active');

    const open = el('button', undefined, name === '' ? '（未命名群）' : name);
    open.type = 'button';
    open.append(el('span', 'gid', gid));
    open.addEventListener('click', () => {
      void selectGroup(gid);
    });
    item.append(open);
    list.append(item);
  }
}

async function selectGroup(gid: string): Promise<void> {
  selectedGid = gid;
  setValue('messages-offset', '0');
  show('empty-detail', false);
  show('group-detail', true);
  setText('detail-gid', gid);
  setText('detail-name', '加载中…');
  setText('detail-visibility', '');
  for (const item of document.querySelectorAll<HTMLLIElement>('.group-list li'))
    item.classList.toggle('active', item.dataset['gid'] === gid);

  await loadGroupOverview(gid);
  if (activeTab !== 'overview') await loadActiveTab(gid);
}

async function refreshGroup(): Promise<void> {
  const gid = requireGid();
  if (gid === undefined) return;
  await loadGroupOverview(gid);
  if (activeTab !== 'overview') await loadActiveTab(gid);
  await refreshGroups();
}

async function loadGroupOverview(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;

  const errors: string[] = [];
  const name = await found.readGroupField(gid, 'name');
  if (name.ok) {
    setText('detail-name', name.value === '' ? '（未命名群）' : name.value);
    setValue('group-name-input', name.value);
  } else errors.push(`name: ${name.error}`);

  const gxid = await found.readGroupField(gid, 'gxid');
  if (gxid.ok) setValue('group-gxid-input', gxid.value);
  else errors.push(`gxid: ${gxid.error}`);

  const owner = await found.readGroupField(gid, 'owner');
  if (owner.ok) setText('group-owner', owner.value);
  else errors.push(`owner: ${owner.error}`);

  const visibility = await found.readSetting(gid, 'visibility');
  if (visibility.ok) setText('detail-visibility', visibility.value);
  else errors.push(`visibility: ${visibility.error}`);

  const nodes = await found.readGroupNodes(gid);
  const nodeBox = $('group-nodes');
  nodeBox.replaceChildren();
  if (nodes.ok)
    for (const node of nodes.value) nodeBox.append(el('span', 'badge', node));
  else errors.push(`nodes: ${nodes.error}`);

  setStatus(
    'overview-status',
    errors.length === 0 ? '群概览已加载' : errors.join(' · '),
    errors.length === 0 ? 'success' : 'error',
  );
}

// ----- tabs

function activateTab(name: string): void {
  activeTab = name;
  for (const tab of document.querySelectorAll<HTMLButtonElement>('.tab'))
    tab.classList.toggle('active', tab.dataset['tab'] === name);
  for (const panel of document.querySelectorAll<HTMLElement>('[data-panel]'))
    panel.classList.toggle('hidden', panel.dataset['panel'] !== name);

  if (selectedGid !== undefined)
    if (name === 'overview') void loadGroupOverview(selectedGid);
    else void loadActiveTab(selectedGid);
}

async function loadActiveTab(gid: string): Promise<void> {
  switch (activeTab) {
    case 'settings':
      await loadSettingsTab(gid);
      return;
    case 'roles':
      await loadRolesTab(gid);
      return;
    case 'members':
      await loadMembersTab(gid);
      return;
    case 'messages':
      await loadMessagesTab(gid);
      return;
    case 'invites':
      await loadInvitesTab(gid);
      return;
    case 'applications':
      await loadApplicationsTab(gid);
      return;
    default:
      return;
  }
}

// ----- settings and roles

function refreshRoleDatalist(roles: readonly RoleInfo[]): void {
  const list = $('role-names') as HTMLDataListElement;
  list.replaceChildren();
  for (const role of roles) {
    const option = el('option');
    option.value = role.name;
    list.append(option);
  }
}

async function loadSettingsTab(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const settings = await found.readSettings(gid);
  if (!settings.ok) {
    setStatus('settings-status', `读取设置失败: ${settings.error}`, 'error');
    return;
  }
  currentSettings = settings.value;
  currentRoles = settings.value.roles;
  refreshRoleDatalist(currentRoles);

  select('setting-visibility').value = settings.value.visibility;
  setValue('setting-member-role', settings.value.memberRole);
  setValue('setting-nonmember-role', settings.value.nonMemberRole);
  setValue('setting-formerowner-role', settings.value.formerOwnerRole);
  setStatus('settings-status', '设置已加载', 'success');
}

async function loadRolesTab(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const roles = await found.listRoles(gid);
  if (!roles.ok) {
    setStatus('roles-status', `读取角色失败: ${roles.error}`, 'error');
    return;
  }
  currentRoles = roles.value;
  refreshRoleDatalist(currentRoles);
  renderRoles(gid, roles.value);
  setStatus(
    'roles-status',
    `角色表已加载（${roles.value.length} 个）`,
    'success',
  );
}

function renderRoles(gid: string, roles: readonly RoleInfo[]): void {
  const container = $('roles-list');
  container.replaceChildren();
  if (roles.length === 0) {
    container.append(el('p', 'muted small', '（没有角色）'));
    return;
  }

  for (const role of roles) {
    const card = el('div', 'role-card');
    const head = el('div', 'role-head');
    head.append(el('strong', undefined, role.name));

    if (role.name === 'owner') {
      head.append(el('span', 'badge', '锁定'));
      head.append(el('span', 'muted small', 'rank 1000 · 全部权限'));
    } else {
      const rankInput = el('input');
      rankInput.type = 'number';
      rankInput.min = '0';
      rankInput.max = '999';
      rankInput.value = String(role.rank);
      rankInput.className = 'member-role';
      const saveRank = button('保存 rank', 'secondary tiny', () => {
        const rank = Number(rankInput.value);
        if (!Number.isInteger(rank)) {
          fail('rank 必须是整数');
          return;
        }
        void (async () => {
          const done = await runVoid(
            '修改 rank',
            () =>
              requireLoggedIn()?.setRoleRank(gid, role.name, rank) ??
              Promise.resolve({ ok: false, error: 'not logged in' }),
          );
          if (done) await loadRolesTab(gid);
        })();
      });
      head.append(rankInput, saveRank);
    }
    card.append(head);

    const permissions = el('div', 'permissions');
    if (role.permissions.length === 0)
      permissions.append(el('span', 'muted small', '（无权限）'));
    for (const permission of role.permissions) {
      const chip = el('span', 'permission', permission);
      if (role.name !== 'owner') {
        const remove = el('button', undefined, '×');
        remove.type = 'button';
        remove.title = `移除 ${permission}`;
        remove.addEventListener('click', () => {
          void (async () => {
            const done = await runVoid(
              '移除权限',
              () =>
                requireLoggedIn()?.removeRolePermission(
                  gid,
                  role.name,
                  permission,
                ) ?? Promise.resolve({ ok: false, error: 'not logged in' }),
            );
            if (done) await loadRolesTab(gid);
          })();
        });
        chip.append(remove);
      }
      permissions.append(chip);
    }
    card.append(permissions);

    if (role.name !== 'owner') {
      const available = ALL_PERMISSIONS.filter(
        (permission) => !role.permissions.includes(permission),
      );
      if (available.length > 0) {
        const addRow = el('div', 'role-add');
        const picker = el('select');
        for (const permission of available) {
          const option = el('option', undefined, permission);
          option.value = permission;
          picker.append(option);
        }
        const add = button('添加权限', 'secondary tiny', () => {
          const permission = picker.value;
          if (permission === '') return;
          void (async () => {
            const done = await runVoid(
              '添加权限',
              () =>
                requireLoggedIn()?.addRolePermission(
                  gid,
                  role.name,
                  permission,
                ) ?? Promise.resolve({ ok: false, error: 'not logged in' }),
            );
            if (done) await loadRolesTab(gid);
          })();
        });
        addRow.append(picker, add);
        card.append(addRow);
      }
    }

    container.append(card);
  }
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

  let failed = false;
  for (const update of updates) {
    const previous = currentSettings?.[update.field];
    if (previous === update.value) continue;
    const done = await runVoid(`设置 ${update.field}`, () =>
      found.setSetting(gid, update.field, update.value),
    );
    if (!done) failed = true;
  }
  await loadSettingsTab(gid);
  if (!failed) toast('群设置已保存', 'success');
}

async function handleAddRole(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;

  const name = input('new-role-name').value.trim();
  const rank = Number(input('new-role-rank').value);
  if (name === '') {
    fail('角色名不能为空');
    return;
  }
  if (!Number.isInteger(rank)) {
    fail('rank 必须是整数');
    return;
  }
  const done = await runVoid('添加角色', () =>
    found.setRoleRank(gid, name, rank),
  );
  if (done) {
    setValue('new-role-name', '');
    setValue('new-role-rank', '');
    await loadRolesTab(gid);
  }
}

// ----- members

async function loadMembersTab(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;

  const settings = await found.readSettings(gid);
  if (settings.ok) {
    currentSettings = settings.value;
    currentRoles = settings.value.roles;
    refreshRoleDatalist(currentRoles);
  }

  const members = await found.listMembers(gid);
  if (!members.ok) {
    setStatus('members-status', `读取成员失败: ${members.error}`, 'error');
    return;
  }
  renderMembers(gid, members.value);
  setStatus(
    'members-status',
    `成员已加载（${members.value.length} 人）`,
    'success',
  );
}

function renderMembers(gid: string, members: readonly MemberInfo[]): void {
  const container = $('members-list');
  container.replaceChildren();
  if (members.length === 0) {
    container.append(el('p', 'muted small', '（没有成员）'));
    return;
  }

  const currentUid = profile?.uid ?? client?.currentCredential?.uid ?? '';
  const nonMemberRole = currentSettings?.nonMemberRole;
  const assignable = currentRoles.filter(
    (role) => role.name !== 'owner' && role.name !== nonMemberRole,
  );

  for (const member of members) {
    const card = el('div', 'list-card');
    const info = el('div', 'grow');
    info.append(el('div', 'mono', member.uid));
    info.append(el('div', 'sub', `role: ${member.role}`));
    card.append(info);

    if (member.role === 'owner') card.append(el('span', 'badge', 'owner'));
    else {
      const picker = el('select', 'member-role');
      const options = assignable.some((role) => role.name === member.role)
        ? assignable
        : [...assignable, { name: member.role, rank: 0, permissions: [] }];
      for (const role of options) {
        const option = el('option', undefined, role.name);
        option.value = role.name;
        if (role.name === member.role) option.selected = true;
        picker.append(option);
      }

      const setRole = button('设置角色', 'secondary tiny', () => {
        const role = picker.value;
        if (role === '') return;
        void (async () => {
          const done = await runVoid(
            '修改成员角色',
            () =>
              requireLoggedIn()?.setMemberRole(gid, member.uid, role) ??
              Promise.resolve({ ok: false, error: 'not logged in' }),
          );
          if (done) {
            await loadMembersTab(gid);
            await loadGroupOverview(gid);
          }
        })();
      });
      card.append(picker, setRole);

      if (member.uid !== currentUid) {
        const transfer = button('转让群主', 'secondary tiny', () => {
          if (!confirm(`把群主转让给 ${member.uid}？`)) return;
          void (async () => {
            const done = await runVoid(
              '转让群主',
              () =>
                requireLoggedIn()?.transferOwner(gid, member.uid) ??
                Promise.resolve({ ok: false, error: 'not logged in' }),
            );
            if (done) await refreshGroup();
          })();
        });
        card.append(transfer);
      }

      const removeLabel = member.uid === currentUid ? '退出' : '移除';
      const remove = button(removeLabel, 'danger tiny', () => {
        if (!confirm(`${removeLabel}成员 ${member.uid}？`)) return;
        void (async () => {
          const done = await runVoid(
            `${removeLabel}成员`,
            () =>
              requireLoggedIn()?.removeMember(gid, member.uid) ??
              Promise.resolve({ ok: false, error: 'not logged in' }),
          );
          if (!done) return;
          if (member.uid === currentUid) {
            selectedGid = undefined;
            show('group-detail', false);
            show('empty-detail', true);
            await refreshGroups();
            return;
          }
          await loadMembersTab(gid);
          await loadGroupOverview(gid);
        })();
      });
      card.append(remove);
    }

    container.append(card);
  }
}

// ----- messages

async function loadMessagesTab(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;

  let offset = Number(input('messages-offset').value);
  let limit = Number(input('messages-limit').value);
  if (!Number.isInteger(offset) || offset < 0) offset = 0;
  if (!Number.isInteger(limit) || limit < 1) limit = 20;
  if (limit > 100) limit = 100;
  setValue('messages-offset', String(offset));
  setValue('messages-limit', String(limit));

  const mids = await found.listMessages(gid, offset, limit);
  if (!mids.ok) {
    setStatus('messages-status', `读取消息失败: ${mids.error}`, 'error');
    return;
  }

  const container = $('messages-list');
  container.replaceChildren();
  if (mids.value.length === 0)
    container.append(el('p', 'muted small', '（这一页没有消息）'));

  for (const mid of mids.value) {
    const message = await found.readMessage(gid, mid);
    if (!message.ok) {
      const errorCard = el('div', 'message-card');
      errorCard.append(el('div', 'meta', mid));
      errorCard.append(el('div', 'body', `读取失败: ${message.error}`));
      container.append(errorCard);
      continue;
    }
    const card = el('div', 'message-card');
    const meta = el('div', 'meta');
    meta.append(
      el('span', 'mono', message.value.sender),
      el('span', 'mono', mid),
      el('span', undefined, formatTimestamp(message.value.createdAt)),
    );
    card.append(meta, el('div', 'body', message.value.body));
    container.append(card);
  }

  setStatus(
    'messages-status',
    `offset=${offset} limit=${limit}，本页 ${mids.value.length} 条`,
    'success',
  );
}

function formatTimestamp(value: string): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return value;
  try {
    return new Date(parsed).toLocaleString();
  } catch {
    return value;
  }
}

async function handleSendMessage(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const body = textarea('message-body').value;
  if (body === '') {
    fail('消息正文不能为空');
    return;
  }
  const mid = await attempt('发送消息', () => found.sendMessage(gid, body));
  if (mid === undefined) return;
  textarea('message-body').value = '';
  toast(`已发送 mid=${mid}`, 'success');
  await loadMessagesTab(gid);
}

async function handleMessagesPage(direction: -1 | 1): Promise<void> {
  const gid = requireGid();
  if (gid === undefined) return;
  let offset = Number(input('messages-offset').value);
  let limit = Number(input('messages-limit').value);
  if (!Number.isInteger(offset) || offset < 0) offset = 0;
  if (!Number.isInteger(limit) || limit < 1) limit = 20;
  if (limit > 100) limit = 100;
  offset = direction < 0 ? Math.max(0, offset - limit) : offset + limit;
  setValue('messages-offset', String(offset));
  await loadMessagesTab(gid);
}

// ----- invites

async function loadInvitesTab(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;

  const codes = await found.listInvites(gid);
  if (!codes.ok) {
    setStatus('invites-status', `读取邀请失败: ${codes.error}`, 'error');
    return;
  }

  const container = $('invites-list');
  container.replaceChildren();
  if (codes.value.length === 0)
    container.append(el('p', 'muted small', '（没有未过期邀请）'));

  for (const code of codes.value) {
    const detail = await found.getInvite(gid, code);
    const card = el('div', 'list-card');
    const info = el('div', 'grow');
    info.append(el('div', 'invite-code', code));
    if (detail.ok)
      info.append(
        el(
          'div',
          'sub',
          `createdBy ${detail.value.createdBy} · expiresAt ${formatTimestamp(detail.value.expiresAt)}`,
        ),
      );
    else info.append(el('div', 'sub', `详情读取失败: ${detail.error}`));
    const revoke = button('撤销', 'danger tiny', () => {
      if (!confirm(`撤销邀请 ${code}？`)) return;
      void (async () => {
        const done = await runVoid(
          '撤销邀请',
          () =>
            requireLoggedIn()?.revokeInvite(gid, code) ??
            Promise.resolve({ ok: false, error: 'not logged in' }),
        );
        if (done) await loadInvitesTab(gid);
      })();
    });
    card.append(info, revoke);
    container.append(card);
  }

  setStatus(
    'invites-status',
    `邀请已加载（${codes.value.length} 个）`,
    'success',
  );
}

async function handleCreateInvite(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const code = await attempt('创建邀请', () => found.createInvite(gid));
  if (code === undefined) return;
  toast(`邀请码 ${code}`, 'success');
  await loadInvitesTab(gid);
}

async function redeem(gidInput: string, code: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const identifier = gidInput.trim();
  if (identifier === '' || code.trim() === '') {
    fail('兑换邀请需要 GID/GXID 和邀请码');
    return;
  }
  const gid = await found.resolveGroup(identifier);
  if (!gid.ok) {
    fail(`解析群失败: ${gid.error}`);
    return;
  }
  const done = await runVoid('兑换邀请', () =>
    found.redeemInvite(gid.value, code.trim()),
  );
  if (!done) return;
  toast('已通过邀请加入群', 'success');
  setValue('redeem-code', '');
  setValue('inline-redeem-code', '');
  await refreshGroups();
  await selectGroup(gid.value);
}

async function applyTo(gidInput: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const identifier = gidInput.trim();
  if (identifier === '') {
    fail('申请需要 GID/GXID');
    return;
  }
  const gid = await found.resolveGroup(identifier);
  if (!gid.ok) {
    fail(`解析群失败: ${gid.error}`);
    return;
  }
  const done = await runVoid('提交申请', () => found.applyToGroup(gid.value));
  if (!done) return;
  toast('申请已提交，等待审批', 'success');
  if (selectedGid === gid.value) await loadApplicationsTab(gid.value);
}

// ----- applications

async function loadApplicationsTab(gid: string): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;

  const applications = await found.listApplications(gid);
  if (!applications.ok) {
    setStatus(
      'applications-status',
      `读取申请失败: ${applications.error}（需要 applications.read）`,
      'error',
    );
    return;
  }

  const container = $('applications-list');
  container.replaceChildren();
  if (applications.value.length === 0)
    container.append(el('p', 'muted small', '（没有待处理申请）'));

  const currentUid = profile?.uid ?? client?.currentCredential?.uid ?? '';
  for (const application of applications.value)
    renderApplicationCard(container, gid, application, currentUid);
  setStatus(
    'applications-status',
    `申请已加载（${applications.value.length} 条）`,
    'success',
  );
}

function renderApplicationCard(
  container: HTMLElement,
  gid: string,
  application: ApplicationInfo,
  currentUid: string,
): void {
  const card = el('div', 'list-card');
  const info = el('div', 'grow');
  info.append(el('div', 'mono', application.uid));
  info.append(el('div', 'sub', `status: ${application.status}`));
  card.append(info);

  if (application.uid === currentUid) {
    const withdraw = button('撤回', 'danger tiny', () => {
      if (!confirm('撤回自己的申请？')) return;
      void (async () => {
        const done = await runVoid(
          '撤回申请',
          () =>
            requireLoggedIn()?.withdrawApplication(gid, application.uid) ??
            Promise.resolve({ ok: false, error: 'not logged in' }),
        );
        if (done) await loadApplicationsTab(gid);
      })();
    });
    card.append(withdraw);
  } else {
    const approve = button('通过', 'secondary tiny', () => {
      void review(gid, application.uid, 'approved');
    });
    const reject = button('拒绝', 'danger tiny', () => {
      void review(gid, application.uid, 'rejected');
    });
    card.append(approve, reject);
  }

  container.append(card);
}

async function review(
  gid: string,
  uid: string,
  status: 'approved' | 'rejected',
): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const done = await runVoid(`审批 ${status}`, () =>
    found.reviewApplication(gid, uid, status),
  );
  if (!done) return;
  await loadApplicationsTab(gid);
  await loadMembersTab(gid);
  await loadGroupOverview(gid);
}

async function handleMyApplication(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  const uid = profile?.uid ?? found?.currentCredential?.uid;
  if (found === undefined || gid === undefined || uid === undefined) return;
  const status = await attempt('我的申请状态', () =>
    found.getApplication(gid, uid),
  );
  if (status === undefined) return;
  setStatus('applications-status', `我的申请状态: ${status}`, 'success');
}

async function handleWithdraw(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  const uid = profile?.uid ?? found?.currentCredential?.uid;
  if (found === undefined || gid === undefined || uid === undefined) return;
  if (!confirm('撤回自己的申请？')) return;
  const done = await runVoid('撤回申请', () =>
    found.withdrawApplication(gid, uid),
  );
  if (done) await loadApplicationsTab(gid);
}

// ----- group mutations

async function handleCreateGroup(): Promise<void> {
  const found = requireLoggedIn();
  if (found === undefined) return;
  const gid = await attempt('创建群', () => found.createGroup());
  if (gid === undefined) return;
  toast(`群已创建 gid=${gid}`, 'success');
  await refreshGroups();
  await selectGroup(gid);
}

async function handleSaveName(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const done = await runVoid('修改群名', () =>
    found.setGroupName(gid, input('group-name-input').value),
  );
  if (done) {
    await loadGroupOverview(gid);
    await refreshGroups();
  }
}

async function handleSaveGxid(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const done = await runVoid('修改 GXID', () =>
    found.setGroupGxid(gid, input('group-gxid-input').value.trim()),
  );
  if (done) {
    await loadGroupOverview(gid);
    await refreshGroups();
  }
}

async function handleTransfer(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  const uid = input('transfer-uid').value.trim();
  if (uid === '') {
    fail('请输入目标 UID');
    return;
  }
  if (!confirm(`把群主转让给 ${uid}？`)) return;
  const done = await runVoid('转让群主', () => found.transferOwner(gid, uid));
  if (done) {
    setValue('transfer-uid', '');
    await refreshGroup();
  }
}

async function handleLeave(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  if (!confirm('确定退出这个群？')) return;
  const done = await runVoid('退出群', () => found.leaveGroup(gid));
  if (!done) return;
  selectedGid = undefined;
  show('group-detail', false);
  show('empty-detail', true);
  await refreshGroups();
}

async function handleDissolve(): Promise<void> {
  const found = requireLoggedIn();
  const gid = requireGid();
  if (found === undefined || gid === undefined) return;
  if (!confirm('解散群？成员、邀请、申请会删除，消息文件尽量清理。')) return;
  const done = await runVoid('解散群', () => found.dissolveGroup(gid));
  if (!done) return;
  selectedGid = undefined;
  show('group-detail', false);
  show('empty-detail', true);
  await refreshGroups();
}

// ----- bindings

function bind(): void {
  onClick('btn-reconnect', async () => {
    if (reconnectTimer !== undefined) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
    }
    reconnectAttempts = 0;
    await connect();
  });
  onClick('btn-guest-token', handleGuestToken);
  onClick('btn-continue', handleContinue);
  onClick('btn-logout', handleLogout);
  onClick('btn-delete-account', handleDeleteAccount);
  onClick('btn-accounts', handleListAccounts);
  onClick('btn-create-group', handleCreateGroup);
  onClick('btn-refresh-groups', refreshGroups);
  onClick('btn-refresh-group', refreshGroup);
  onClick('btn-refresh-members', async () => {
    const gid = requireGid();
    if (gid !== undefined) await loadMembersTab(gid);
  });
  onClick('btn-refresh-messages', async () => {
    const gid = requireGid();
    if (gid !== undefined) await loadMessagesTab(gid);
  });
  onClick('btn-prev-messages', () => handleMessagesPage(-1));
  onClick('btn-next-messages', () => handleMessagesPage(1));
  onClick('btn-create-invite', handleCreateInvite);
  onClick('btn-refresh-invites', async () => {
    const gid = requireGid();
    if (gid !== undefined) await loadInvitesTab(gid);
  });
  onClick('btn-apply-group', async () => {
    const gid = requireGid();
    if (gid !== undefined) await applyTo(gid);
  });
  onClick('btn-refresh-applications', async () => {
    const gid = requireGid();
    if (gid !== undefined) await loadApplicationsTab(gid);
  });
  onClick('btn-my-application', handleMyApplication);
  onClick('btn-withdraw-application', handleWithdraw);
  onClick('btn-leave-group', handleLeave);
  onClick('btn-dissolve-group', handleDissolve);
  onClick('btn-clear-log', async () => {
    clearNode('log-list');
  });

  onSubmit('form-register', handleRegister);
  onSubmit('form-login', handleLogin);
  onSubmit('form-profile', handleSaveProfile);
  onSubmit('form-password', handleChangePassword);
  onSubmit('form-group-name', handleSaveName);
  onSubmit('form-group-gxid', handleSaveGxid);
  onSubmit('form-transfer', handleTransfer);
  onSubmit('form-settings', handleSettingsSave);
  onSubmit('form-add-role', handleAddRole);
  onSubmit('form-send-message', handleSendMessage);
  onSubmit('form-redeem', async () => {
    await redeem(input('redeem-gid').value, input('redeem-code').value);
  });
  onSubmit('form-apply', async () => {
    await applyTo(input('apply-gid').value);
  });
  onSubmit('form-redeem-detail', async () => {
    const gid = requireGid();
    if (gid === undefined) return;
    await redeem(gid, input('inline-redeem-code').value);
  });

  for (const tab of document.querySelectorAll<HTMLButtonElement>('.tab'))
    tab.addEventListener('click', () => {
      const name = tab.dataset['tab'];
      if (name !== undefined) activateTab(name);
    });
}

function boot(): void {
  bind();
  setConnection('connecting', '连接中…');
  void connect();
}

boot();
