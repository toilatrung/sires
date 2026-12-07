// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { sliceByCodePoint, utf16IndexToCodePoint } from '@sires/contracts';
import type { KnowledgeClient } from '../clients/knowledge.client';
import type { EvidenceLocation } from '../db/schema';

export type KnowledgeChunk = Awaited<ReturnType<KnowledgeClient['getChunks']>>['items'][number];
type QuoteLocation = Pick<EvidenceLocation, 'charStart' | 'charEnd' | 'page'>;

function localOffsets(chunk: KnowledgeChunk, location: QuoteLocation): [number, number] {
  const { charStart, charEnd, page } = location;
  if (page !== chunk.page || !Number.isSafeInteger(chunk.charStart) ||
      !Number.isSafeInteger(charStart) || !Number.isSafeInteger(charEnd) ||
      chunk.charStart === undefined || charStart === undefined || charEnd === undefined ||
      chunk.charStart < 0 || charStart < chunk.charStart || charStart >= charEnd ||
      (chunk.charEnd !== undefined && (!Number.isSafeInteger(chunk.charEnd) || charEnd > chunk.charEnd))) {
    throw new RangeError('Invalid quote location in Knowledge chunk');
  }
  return [charStart - chunk.charStart, charEnd - chunk.charStart];
}

export function verifiedQuote(chunk: KnowledgeChunk, location: QuoteLocation): string {
  const [start, end] = localOffsets(chunk, location);
  return sliceByCodePoint(chunk.text, start, end);
}

export function quoteContext(chunk: KnowledgeChunk, location: QuoteLocation, quote: string) {
  if (location.page !== chunk.page || quote.length === 0) return undefined;
  try {
    let start: number;
    let end: number;
    if (location.charStart === undefined && location.charEnd === undefined) {
      const at = chunk.text.indexOf(quote);
      if (at === -1 || chunk.text.indexOf(quote, at + 1) !== -1) return undefined;
      start = utf16IndexToCodePoint(chunk.text, at);
      end = utf16IndexToCodePoint(chunk.text, at + quote.length);
    } else {
      [start, end] = localOffsets(chunk, location);
    }
    if (sliceByCodePoint(chunk.text, start, end) !== quote) return undefined;
    return {
      before: sliceByCodePoint(chunk.text, 0, start),
      after: sliceByCodePoint(chunk.text, end, utf16IndexToCodePoint(chunk.text, chunk.text.length)),
    };
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}
