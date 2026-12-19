import { Signal } from '@/core/signal.js';
import type {
  GroupApplication, GroupInvite, GroupMember, GroupRoleBindings,
  GroupRolesSettings, GroupSettings,
} from '@/app/model/index.js';
import type { ChatGateway } from '@/app/gateway/chat-gateway.js';
import type { SessionStore } from './session.js';

export class GroupStore {
  readonly settings = new Signal<Readonly<Record<string, GroupSettings>>>({});
  readonly roles = new Signal<Readonly<Record<string, GroupRolesSettings>>>({});
  readonly members = new Signal<Readonly<Record<string, readonly GroupMember[]>>>({});
  readonly invites = new Signal<Readonly<Record<string, readonly GroupInvite[]>>>({});
  readonly applications = new Signal<Readonly<Record<string, readonly GroupApplication[]>>>({});
  readonly error = new Signal<string | null>(null);
  readonly #gateway: ChatGateway;
  readonly #session: SessionStore;

  constructor(gateway: ChatGateway, session: SessionStore) {
    this.#gateway = gateway;
    this.#session = session;
  }

  async loadSettings(id: string): Promise<GroupSettings | null> {
    const cached = this.settings.value[id];
    if (cached !== undefined) return cached;
    try {
      const value = await this.#gateway.loadGroupSettings(id);
      this.settings.value = { ...this.settings.value, [id]: value };
      return value;
    } catch (error) { this.error.value = this.message(error); return null; }
  }
  async saveSettings(id: string, value: GroupSettings): Promise<GroupSettings | null> {
    if (!this.#session.canWrite) { this.error.value = this.#session.writeBlockedReason; return null; }
    try {
      const next = await this.#gateway.saveGroupSettings(id, value);
      this.settings.value = { ...this.settings.value, [id]: next };
      return next;
    } catch (error) { this.error.value = this.message(error); return null; }
  }

  async loadRoles(id: string): Promise<GroupRolesSettings | null> {
    const cached = this.roles.value[id];
    if (cached !== undefined) return cached;
    try {
      const value = await this.#gateway.loadGroupRoles(id);
      this.roles.value = { ...this.roles.value, [id]: value };
      return value;
    } catch (error) { this.error.value = this.message(error); return null; }
  }
  async saveRoles(id: string, value: GroupRolesSettings): Promise<GroupRolesSettings | null> {
    if (!this.#session.canWrite) { this.error.value = this.#session.writeBlockedReason; return null; }
    try {
      const next = await this.#gateway.saveGroupRoles(id, value);
      this.roles.value = { ...this.roles.value, [id]: next };
      return next;
    } catch (error) { this.error.value = this.message(error); return null; }
  }
  async createRole(id: string, name: string, rank: number): Promise<GroupRolesSettings | null> {
    if (!this.#session.canWrite) { this.error.value = this.#session.writeBlockedReason; return null; }
    try {
      const next = await this.#gateway.createGroupRole(id, name, rank);
      this.roles.value = { ...this.roles.value, [id]: next };
      return next;
    } catch (error) { this.error.value = this.message(error); return null; }
  }
  async deleteRole(id: string, name: string): Promise<GroupRolesSettings | null> {
    if (!this.#session.canWrite) { this.error.value = this.#session.writeBlockedReason; return null; }
    try {
      const next = await this.#gateway.deleteGroupRole(id, name);
      this.roles.value = { ...this.roles.value, [id]: next };
      return next;
    } catch (error) { this.error.value = this.message(error); return null; }
  }
  async updateRoleBindings(id: string, bindings: GroupRoleBindings): Promise<GroupRolesSettings | null> {
    if (!this.#session.canWrite) { this.error.value = this.#session.writeBlockedReason; return null; }
    try {
      const next = await this.#gateway.updateGroupRoleBindings(id, bindings);
      this.roles.value = { ...this.roles.value, [id]: next };
      return next;
    } catch (error) { this.error.value = this.message(error); return null; }
  }

  async loadMembers(id: string): Promise<readonly GroupMember[] | null> {
    const cached = this.members.value[id];
    if (cached !== undefined) return cached;
    try {
      const value = await this.#gateway.loadGroupMembers(id);
      this.members.value = { ...this.members.value, [id]: value };
      return value;
    } catch (error) { this.error.value = this.message(error); return null; }
  }
  async updateMemberRole(id: string, userId: string, role: string): Promise<GroupMember | null> {
    if (!this.#session.canWrite) { this.error.value = this.#session.writeBlockedReason; return null; }
    try {
      const member = await this.#gateway.updateMemberRole(id, userId, role);
      const current = this.members.value[id] ?? [];
      this.members.value = { ...this.members.value, [id]: current.map((item) => item.userId === userId ? member : item) };
      return member;
    } catch (error) { this.error.value = this.message(error); return null; }
  }

  async loadInvites(id: string): Promise<readonly GroupInvite[] | null> {
    const cached = this.invites.value[id];
    if (cached !== undefined) return cached;
    try {
      const value = await this.#gateway.loadGroupInvites(id);
      this.invites.value = { ...this.invites.value, [id]: value };
      return value;
    } catch (error) { this.error.value = this.message(error); return null; }
  }
  async loadApplications(id: string): Promise<readonly GroupApplication[] | null> {
    const cached = this.applications.value[id];
    if (cached !== undefined) return cached;
    try {
      const value = await this.#gateway.loadGroupApplications(id);
      this.applications.value = { ...this.applications.value, [id]: value };
      return value;
    } catch (error) { this.error.value = this.message(error); return null; }
  }

  clearError(): void { this.error.value = null; }
  private message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
}
