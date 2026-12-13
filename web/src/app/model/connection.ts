/** 与 gateway/传输层的连接状态。 */

export type ConnectionStatus =
  | 'offline'
  | 'connecting'
  | 'online'
  | 'reconnecting'
  | 'degraded';

export interface ConnectionState {
  readonly status: ConnectionStatus;
  /** 供状态条或设置页使用的补充说明。 */
  readonly detail: string | null;
}

export const CONNECTION_LABELS: Record<ConnectionStatus, string> = {
  offline: '已断开',
  connecting: '连接中',
  online: '已连接',
  reconnecting: '重新连接中',
  degraded: '连接不稳定',
};

export function isConnectionWritable(status: ConnectionStatus): boolean {
  return status === 'online';
}
