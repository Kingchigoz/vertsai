import {registerHooks} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const configPath = fileURLToPath(new URL('../../tsconfig.json', import.meta.url));
const config = ts.readConfigFile(configPath, ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const {options, errors} = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, root);
if (errors.length) throw new Error(ts.flattenDiagnosticMessageText(errors[0].messageText, '\n'));

// Keep native Node tests on the same @/* paths and extension lookup as TypeScript.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const parent = context.parentURL ? fileURLToPath(context.parentURL) : configPath;
      const {resolvedModule} = ts.resolveModuleName(specifier, parent, options, ts.sys);
      if (resolvedModule) return nextResolve(pathToFileURL(resolvedModule.resolvedFileName).href, context);
    }
    return nextResolve(specifier, context);
  },
});
