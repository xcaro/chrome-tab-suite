import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import shared from '../../tsconfig.json' with { type: 'json' };

void test('core compiles without the DOM or browser extension declarations', () => {
  const base = fileURLToPath(new URL('../../', import.meta.url));
  const { options, fileNames, errors } = ts.parseJsonConfigFileContent(
    { ...shared, include: ['core/**/*.ts'] },
    ts.sys,
    base,
    // Node supplies WHATWG URL and URLSearchParams without lib.dom.
    { lib: ['lib.es2022.d.ts'], types: ['node'] },
  );
  assert.deepEqual(errors, []);
  assert.ok(fileNames.length);
  const program = ts.createProgram(fileNames, options);
  assert.equal(
    program.getSourceFiles().some((file) => file.fileName.endsWith('/lib.dom.d.ts')),
    false,
  );
  const diagnostics = ts.getPreEmitDiagnostics(program);
  assert.deepEqual(
    diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')),
    [],
  );
});
