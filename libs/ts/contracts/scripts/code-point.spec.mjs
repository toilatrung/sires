// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codePointToUtf16Index, sliceByCodePoint, utf16IndexToCodePoint } from '../src/code-point.ts';

const text = 'A😀𠀀e\u0301Z';
const boundaries = [0, 1, 3, 5, 6, 7, 8];

test('converts every code point boundary in both directions', () => {
  for (const [offset, index] of boundaries.entries()) {
    assert.equal(codePointToUtf16Index(text, offset), index);
    assert.equal(utf16IndexToCodePoint(text, index), offset);
  }
});

test('slices the original code points with an exclusive end', () => {
  assert.equal(sliceByCodePoint(text, 0, 1), 'A');
  assert.equal(sliceByCodePoint(text, 1, 3), '😀𠀀');
  assert.equal(sliceByCodePoint(text, 3, 5), 'e\u0301');
  assert.equal(sliceByCodePoint(text, 4, 5), '\u0301');
  assert.equal(sliceByCodePoint(text, 5, 6), 'Z');
  assert.equal(sliceByCodePoint(text, 0, 6), text);
  for (const offset of boundaries.keys()) {
    assert.equal(sliceByCodePoint(text, offset, offset), '');
  }
});

test('accepts offset zero in an empty string', () => {
  assert.equal(codePointToUtf16Index('', 0), 0);
  assert.equal(utf16IndexToCodePoint('', 0), 0);
  assert.equal(sliceByCodePoint('', 0, 0), '');

  assert.throws(() => codePointToUtf16Index('', 1), RangeError);
  assert.throws(() => utf16IndexToCodePoint('', 1), RangeError);
  assert.throws(() => sliceByCodePoint('', 0, 1), RangeError);
});

test('never splits a surrogate pair', () => {
  const source = 'A😀𠀀Z';
  assert.equal(sliceByCodePoint(source, 0, 1), 'A');
  assert.equal(sliceByCodePoint(source, 1, 2), '😀');
  assert.equal(sliceByCodePoint(source, 2, 3), '𠀀');
  assert.equal(sliceByCodePoint(source, 3, 4), 'Z');
});

test('counts a lone surrogate as one code point', () => {
  for (const surrogate of ['\uD800', '\uDC00']) {
    const source = `A${surrogate}😀Z`;
    assert.equal(codePointToUtf16Index(source, 2), 2);
    assert.equal(utf16IndexToCodePoint(source, 2), 2);
    assert.equal(codePointToUtf16Index(source, 3), 4);
    assert.equal(utf16IndexToCodePoint(source, 4), 3);
    assert.equal(sliceByCodePoint(source, 1, 2), surrogate);
  }
});

test('keeps the text unnormalized', () => {
  const nfc = '\u00E9';
  const nfd = 'e\u0301';
  assert.equal(sliceByCodePoint(`😀${nfc}Z`, 1, 2), nfc);
  assert.equal(sliceByCodePoint(`😀${nfd}Z`, 1, 3), nfd);
});

test('rejects negative, non-integer and unsafe offsets', () => {
  for (const offset of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, '1', undefined, Symbol()]) {
    assert.throws(() => codePointToUtf16Index(text, offset), RangeError);
    assert.throws(() => utf16IndexToCodePoint(text, offset), RangeError);
    assert.throws(() => sliceByCodePoint(text, offset, 6), RangeError);
    assert.throws(() => sliceByCodePoint(text, 0, offset), RangeError);
  }
});

test('rejects positions past the end and reversed intervals', () => {
  assert.throws(() => codePointToUtf16Index(text, 7), RangeError);
  assert.throws(() => utf16IndexToCodePoint(text, 9), RangeError);
  assert.throws(() => sliceByCodePoint(text, 0, 7), RangeError);
  assert.throws(() => sliceByCodePoint(text, 7, 7), RangeError);
  assert.throws(() => sliceByCodePoint(text, 3, 2), RangeError);
});

test('rejects UTF-16 indices inside surrogate pairs', () => {
  assert.throws(() => utf16IndexToCodePoint(text, 2), RangeError);
  assert.throws(() => utf16IndexToCodePoint(text, 4), RangeError);
});
