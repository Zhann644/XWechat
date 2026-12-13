const SEGMENT_CHARS = /^[A-Za-z0-9_@.+:-]+$/;

/**
 * 已校验过的一段路径。运行时就是 string，类型上与普通字符串、StoreFd 都不互通。
 * 原始文本走 Path.of / Path.from 校验，或者用 Segment.unsafe 对已校验的数据打标。
 */
type Segment = string;

const Segment = {
  /** 校验并构造；不合法返回 undefined。 */
  of(raw: string): Segment | undefined {
    if (isValidSegment(raw)) return Segment.unsafe(raw);
    return undefined;
  },
  /** 对已校验过的文本直接打标：反序列化、从存储读回时用。不做任何检查。 */
  unsafe(raw: string): Segment {
    return raw as Segment;
  },
};

/** 这一段是否合法：非空、不是 . 或 ..、只含允许的字符。 */
function isValidSegment(segment: string): boolean {
  if (segment.length === 0) return false;
  if (segment === '.' || segment === '..') return false;
  if (!SEGMENT_CHARS.test(segment)) return false;
  return true;
}

export class Path {
  static readonly root = new Path([]);

  /** 校验一段原始文本；Path 之外的模块不要直接接触 Segment。 */
  static isValidSegment(raw: string): boolean {
    return isValidSegment(raw);
  }

  readonly segments: readonly Segment[];

  private constructor(segments: readonly Segment[]) {
    this.segments = Object.freeze(segments.slice());
  }

  /** 由若干原始文本构造，逐段校验后打标。收 string 而不是 Segment，这里是唯一的信任边界。 */
  static of(...segments: string[]): Path | undefined {
    if (segments.length === 0) return Path.root;
    for (const segment of segments)
      if (!isValidSegment(segment)) return undefined;

    return new Path(segments.map(Segment.unsafe));
  }

  /** 解析字符串或原样返回已有的 Path。前导 `/` 允许，尾随 `/` 不允许。 */
  static from(input: string | Path): Path | undefined {
    if (input instanceof Path) return input;
    const stripped = input.replace(/^\/+/, '');
    if (stripped === '') return Path.root;
    return Path.of(...stripped.split('/'));
  }

  get isRoot(): boolean {
    return this.segments.length === 0;
  }

  get length(): number {
    return this.segments.length;
  }

  /** 第 index 段；越界返回 undefined。 */
  at(index: number): Segment | undefined {
    return this.segments[index];
  }

  /** 末段（节点名）；根路径没有名字。 */
  get name(): Segment | undefined {
    return this.segments[this.segments.length - 1];
  }

  /** 拼接：原始文本段与 Path 都可以混用，文本段交给 Path.of 校验。 */
  join(...parts: readonly (string | Path)[]): Path | undefined {
    if (parts.length === 0) return this;
    const merged: string[] = [...this.segments];
    for (const part of parts)
      if (typeof part === 'string') merged.push(part);
      else merged.push(...part.segments);

    return Path.of(...merged);
  }

  /** 去掉最后一段；根路径返回 undefined。 */
  parent(): Path | undefined {
    if (this.isRoot) return undefined;
    return Path.of(...this.segments.slice(0, -1));
  }

  /** 去掉前 n 段。 */
  rest(n = 1): Path {
    const start = Math.max(0, Math.trunc(n));
    if (start === 0) return this;
    if (start >= this.length) return Path.root;
    return new Path(this.segments.slice(start));
  }

  startsWith(prefix: Path): boolean {
    if (prefix.length > this.length) return false;
    for (let i = 0; i < prefix.length; i += 1)
      if (this.segments[i] !== prefix.segments[i]) return false;

    return true;
  }

  /** 稳定字符串键：可以放心当 Map/Set 的键。 */
  key(): string {
    return this.segments.join('/');
  }

  equals(other: Path): boolean {
    return this.key() === other.key();
  }

  toString(): string {
    return this.isRoot ? '/' : `/${this.segments.join('/')}`;
  }

  toJSON(): string {
    return this.toString();
  }
}
