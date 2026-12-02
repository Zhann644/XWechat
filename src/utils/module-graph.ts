import path from 'node:path';
import fs from 'node:fs';
import vm from 'node:vm';
import url from 'node:url';

const extensions = ['.js', '.mjs', '.cjs'];

export type ModuleExports = Record<string, unknown>;

export type ModuleError =
  'module not found' | 'link failed' | 'evaluate failed';

export class ModuleGraph {
  private readonly externals: Map<string, ModuleExports>;
  private readonly loaded = new Map<
    string,
    Promise<ModuleExports | ModuleError>
  >();

  constructor(externals: Map<string, ModuleExports>) {
    this.externals = externals;
  }

  load(entry: string): Promise<ModuleExports | ModuleError> {
    const absolute = path.resolve(entry);

    let found: string | undefined = undefined;
    for (const candidate of [
      absolute,
      ...extensions.map((ext) => absolute + ext),
    ]) {
      if (fs.existsSync(candidate)) {
        found = candidate;
        break;
      }
    }

    if (found === undefined) return Promise.resolve('module not found');

    const cached = this.loaded.get(found);
    if (cached !== undefined) return cached;

    const run = this.evaluate(found);
    this.loaded.set(found, run);
    return run;
  }

  /** link/evaluate 都是异步的：必须等它们真的完成，namespace 才有得读。 */
  private async evaluate(file: string): Promise<ModuleExports | ModuleError> {
    const module = this.source(file);
    if (!(module instanceof vm.SourceTextModule)) return module;

    try {
      await module.link((specifier, referencing) => {
        const linked = this.link(specifier, referencing);
        if (linked instanceof vm.Module) return linked;
        // 链接失败也要给出一个模块，真正的报错在 import 具体名字时暴露。
        return new vm.SyntheticModule([], function () {}, {
          identifier: specifier,
        });
      });
    } catch {
      return 'link failed';
    }

    try {
      await module.evaluate();
    } catch {
      return 'evaluate failed';
    }

    return module.namespace as ModuleExports;
  }

  private link(
    specifier: string,
    referencing: vm.Module,
  ): vm.Module | ModuleError {
    const external = this.externals.get(specifier);
    if (external !== undefined) return this.synthetic(specifier, external);

    if (specifier.startsWith('file:')) {
      return this.source(url.fileURLToPath(specifier));
    }

    if (specifier.startsWith('.') || path.isAbsolute(specifier)) {
      const from = referencing.identifier;
      if (typeof from !== 'string' || !path.isAbsolute(from)) {
        return 'module not found';
      }
      return this.source(path.resolve(path.dirname(from), specifier));
    }

    return 'module not found';
  }

  private source(file: string): vm.SourceTextModule | ModuleError {
    if (!fs.existsSync(file)) return 'module not found';
    const source = fs.readFileSync(file, 'utf8');
    const module = new vm.SourceTextModule(source, {
      identifier: file,
      initializeImportMeta(meta) {
        meta.url = url.pathToFileURL(file).href;
      },
    });
    return module;
  }

  private synthetic(
    specifier: string,
    exports: ModuleExports,
  ): vm.SyntheticModule {
    const names = Object.keys(exports);
    const module = new vm.SyntheticModule(
      names,
      function () {
        for (const name of names) this.setExport(name, exports[name]);
      },
      { identifier: specifier },
    );
    return module;
  }
}
