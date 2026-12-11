// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

function assertOffset(offset: number): void {
  if (!Number.isSafeInteger(offset) || offset < 0) {
    throw new RangeError('Offset must be a non-negative safe integer');
  }
}

/** Converts a zero-based code point offset, including the end, to a UTF-16 index. */
export function codePointToUtf16Index(text: string, offset: number): number {
  assertOffset(offset);
  let codePoints = 0;
  let index = 0;
  for (const character of text) {
    if (codePoints === offset) return index;
    codePoints += 1;
    index += character.length;
  }
  if (codePoints === offset) return index;
  throw new RangeError('Code point offset is outside the string');
}

/** Counts code points up to a zero-based UTF-16 index that does not split a surrogate pair. */
export function utf16IndexToCodePoint(text: string, index: number): number {
  assertOffset(index);
  if (index > text.length) throw new RangeError('UTF-16 index is outside the string');

  let codePoints = 0;
  let offset = 0;
  for (const character of text) {
    if (offset === index) return codePoints;
    offset += character.length;
    if (offset > index) throw new RangeError('UTF-16 index is inside a surrogate pair');
    codePoints += 1;
  }
  return codePoints;
}

/** Slices the original text by the half-open code point interval [start, end). */
export function sliceByCodePoint(text: string, start: number, end: number): string {
  const startIndex = codePointToUtf16Index(text, start);
  const endIndex = codePointToUtf16Index(text, end);
  if (start > end) throw new RangeError('Slice start must not exceed end');
  return text.slice(startIndex, endIndex);
}
