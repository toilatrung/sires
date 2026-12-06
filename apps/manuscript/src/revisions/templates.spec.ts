// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { describe, expect, it } from 'vitest';
import { templateFiles } from './templates';

describe('manuscript templates', () => {
  it('Default includes five sections, plainnat, bibliography and an empty figures placeholder', () => {
    const files = templateFiles('Default');
    expect(Object.keys(files)).toHaveLength(8);
    expect(files['main.tex']).toContain('\\documentclass[11pt]{article}');
    expect(files['main.tex']?.match(/\\usepackage.*$/gm)).toEqual([
      '\\usepackage[utf8]{inputenc}',
      '\\usepackage[T1]{fontenc}',
      '\\usepackage{lmodern,amsmath,amssymb,graphicx,natbib,hyperref}',
    ]);
    expect(files['main.tex']).toContain('\\bibliographystyle{plainnat}');
    expect(files['main.tex']).toContain('\\bibliography{bibliography/references}');
    for (const name of ['introduction', 'related-work', 'method', 'results', 'conclusion']) {
      expect(files['main.tex']).toContain(`\\input{sections/${name}}`);
      expect(files[`sections/${name}.tex`]).toMatch(/^\\section/);
    }
    expect(files['bibliography/references.bib']).toMatch(/^%.*do not edit by hand\./);
    expect(files['figures/.gitkeep']).toBe('');
  });

  it('Blank only creates an empty main.tex (EC14)', () => {
    expect(templateFiles('Blank')).toEqual({ 'main.tex': '' });
  });
});
