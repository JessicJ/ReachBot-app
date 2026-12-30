import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

// Unmodified src/ files from the last schema-nine baseline. Public and
// shallow clones need the exact old writer without the original Git history.
export const schemaNineCommit = '1735ba3fca455d34e4c1d6c1d1144bf2df04725f';
const digests = {
  'store.mjs': '4ac8e79a4a17c60da565a20cf51c4bdb96654b204ad2c64800fcb4558b8d2c1c',
  'materials.mjs': '0b3ce3cb995e246e52395696a73ce769b5ff1e0705ac5ce016ecbba967a1ca53',
  'config.mjs': 'd737dcaed58894e3f7803f130e627d3b23027bfa95fff3b946668bf4c5d733cb'
};

export function schemaNineSource(file) {
  assert.ok(Object.hasOwn(digests, file));
  const source = readFileSync(new URL('./schema-nine/' + file, import.meta.url), 'utf8');
  const sha256 = createHash('sha256').update(source).digest('hex');
  assert.equal(sha256, digests[file], 'Unexpected schema-nine fixture: ' + file);
  return {source, sha256};
}
