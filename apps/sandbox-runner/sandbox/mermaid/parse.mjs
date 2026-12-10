#!/usr/bin/env node
// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md
import fs from 'node:fs/promises';
import { JSDOM } from 'jsdom';

export const mermaidConfig = {
  startOnLoad: false,
  securityLevel: 'strict',
  theme: 'neutral',
  htmlLabels: false,
  flowchart: { htmlLabels: false },
  secure: ['secure', 'securityLevel', 'startOnLoad', 'maxTextSize',
    'suppressErrorRendering', 'maxEdges', 'htmlLabels', 'flowchart'],
};

export async function validate(source) {
  // jsdom leaves script execution and resource loading disabled by default.
  const dom = new JSDOM();
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  try {
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize(mermaidConfig);
    const parsed = await mermaid.parse(source);
    return { ok: true, diagramType: parsed.diagramType };
  } catch (error) {
    const reportedLine = Number(
      /line (\d+)/i.exec(error.message)?.[1] ?? error.hash?.loc?.first_line ?? error.hash?.line,
    );
    const line = Number.isFinite(reportedLine) && reportedLine > 0
      ? Math.min(reportedLine, source.trimEnd().split(/\r?\n/).length)
      : 1;
    return { ok: false, code: 'syntax_error', line, message: error.message };
  } finally {
    dom.window.close();
  }
}

if (process.argv[1] && await fs.realpath(process.argv[1]) === import.meta.filename) {
  console.log('imageVersion=' + (await fs.readFile('/opt/sires/image-version', 'utf8')).trim());
  const result = await validate(await fs.readFile('/work/input.mmd', 'utf8'));
  console.log(JSON.stringify(result));
  if (!result.ok) process.exitCode = 2;
}
