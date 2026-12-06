import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runRule, subject } from './_support.mjs';

const RULE = 'cache/signed-url';

test('AWS presigned URLs in the prompt are errors', () => {
  const findings = runRule(RULE, [
    subject(
      'system',
      'Fetch https://bucket.s3.amazonaws.com/report.pdf?X-Amz-Signature=deadbeef&X-Amz-Expires=900 for details.',
    ),
  ]);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, 'error');
  assert.ok(findings[0].impactTokens > 0);
});

test('tokenised links in the prompt are reported', () => {
  const findings = runRule(RULE, [
    subject('system', 'Use https://cdn.example.com/f.pdf?token=abc123&expires=1700000000 when asked.'),
  ]);
  assert.equal(findings.length, 1);
  assert.match(findings[0].message, /signed\/expiring URL query parameter/);
});

test('a plain URL without signature parameters is clean', () => {
  const findings = runRule(RULE, [subject('system', 'Docs live at https://example.com/docs and are stable.')]);
  assert.equal(findings.length, 0);
});

test('a signed URL inside source code is reported', () => {
  const findings = runRule(RULE, [
    subject('file', "const url = 'https://cdn.example.com/f?token=' + token;", {
      id: 'download.ts',
      file: 'download.ts',
    }),
  ]);
  assert.equal(findings.length, 1);
});

test('a bare token field in code is not a signed URL', () => {
  const findings = runRule(RULE, [
    subject('file', 'const token = request.query.token;', { id: 'auth.ts', file: 'auth.ts' }),
  ]);
  assert.equal(findings.length, 0);
});
