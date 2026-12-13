import { Path } from '@utils/path';
import {
  StoreResult,
  type StoreCallFn,
  type StoreRoute,
  type StoreRouteHandler,
} from '@kernel/store-utils';

type CompiledRoute = {
  readonly route: StoreRoute;
  readonly segments: readonly string[];
  readonly params: readonly string[];
  readonly literals: number;
};

export type StoreRouteMatch = {
  readonly route: StoreRoute;
  readonly params: readonly string[];
};

function compile(route: StoreRoute): CompiledRoute | undefined {
  const raw = route.on.replace(/^\/+/, '');
  const segments = raw === '' ? [] : raw.split('/');
  const params: string[] = [];
  let literals = 0;

  for (const segment of segments) {
    if (segment.startsWith('<') && segment.endsWith('>')) {
      const name = segment.slice(1, -1);
      if (!Path.isValidSegment(name)) return undefined;
      params.push(name);
      continue;
    }
    if (!Path.isValidSegment(segment)) return undefined;
    literals += 1;
  }

  return { route, segments, params, literals };
}

/**
 * fn + path -> handler 的数据驱动路由表。
 *
 * - 同一个 fn + on 只保留最后一次注册；
 * - 精确路径优先于参数路径；参数路径按 literal 数量排序。
 */
export class StoreRouter {
  private readonly routes = new Map<StoreCallFn, CompiledRoute[]>();

  private add(route: StoreRoute): StoreResult<void> {
    const compiled = compile(route);
    if (compiled === undefined)
      return StoreResult.error('invalid argument');
    const list = this.routes.get(route.fn) ?? [];
    const index = list.findIndex((item) => item.route.on === compiled.route.on);
    if (index >= 0) list[index] = compiled;
    else list.push(compiled);
    list.sort((a, b) => b.literals - a.literals);
    this.routes.set(route.fn, list);
    return StoreResult.ok();
  }

  /** 注册路由的唯一入口；非法 pattern 返回 invalid argument，不进入路由表。 */
  addRoute<const Fn extends StoreCallFn, const Pattern extends string>(
    fn: Fn,
    on: Pattern,
    handle: StoreRouteHandler<Fn, Pattern>,
  ): StoreResult<void> {
    return this.add({ fn, on, handle });
  }

  match(fn: StoreCallFn, path: Path): StoreRouteMatch | undefined {
    const routes = this.routes.get(fn);
    if (routes === undefined) return undefined;
    const segments = path.segments;

    for (const item of routes) {
      if (item.segments.length !== segments.length) continue;
      const params: string[] = [];
      let matched = true;
      for (let index = 0; index < item.segments.length; index += 1) {
        const pattern = item.segments[index];
        const actual = segments[index];
        if (pattern === undefined || actual === undefined) {
          matched = false;
          break;
        }
        if (pattern.startsWith('<') && pattern.endsWith('>')) {
          params.push(actual);
          continue;
        }
        if (pattern !== actual) {
          matched = false;
          break;
        }
      }
      if (matched) return { route: item.route, params };
    }
    return undefined;
  }

  async invoke(
    fn: StoreCallFn,
    path: Path,
    args: readonly unknown[],
  ): Promise<StoreResult<unknown>> {
    const matched = this.match(fn, path);
    if (matched === undefined) return StoreResult.error('not found');

    const handle = matched.route.handle as unknown as (
      ...callArgs: unknown[]
    ) => Promise<StoreResult<unknown>>;
    return handle(...args, ...matched.params);
  }
}
