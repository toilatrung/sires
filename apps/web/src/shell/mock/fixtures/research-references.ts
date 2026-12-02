// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

import { ACCOUNT_ID, id, libraryReferenceId, researcher } from './ids';
import type { Schemas } from '../types';

type Reference = Schemas['Reference'];
const before = (now: Date, hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();

const libraryNumbers = new Map([[101, 1], [102, 11], [103, 4], [104, 2], [105, 6], [108, 3], [111, 5], [112, 7]]);

export function researchReferenceId(number: number): string {
  const libraryNumber = libraryNumbers.get(number);
  return libraryNumber === undefined ? id('reference', number) : libraryReferenceId(libraryNumber);
}

interface Paper {
  n: number;
  authors: string[];
  year: number;
  title: string;
  venue: string;
  approval: Schemas['ReferenceApprovalStatus'];
  indexing: Schemas['IndexingStatus'];
  pages?: number;
}

const papers: Paper[] = [
  { n: 101, authors: ['Patrick Lewis', 'Ethan Perez', 'Aleksandra Piktus'], year: 2020, title: 'Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks', venue: 'NeurIPS', approval: 'Trusted', indexing: 'Indexed', pages: 19 },
  { n: 102, authors: ['Freda Shi', 'Xinyun Chen', 'Kanishka Misra'], year: 2023, title: 'Large Language Models Can Be Easily Distracted by Irrelevant Context', venue: 'ICML', approval: 'Trusted', indexing: 'Indexed', pages: 16 },
  { n: 103, authors: ['Nelson F. Liu', 'Kevin Lin', 'John Hewitt'], year: 2024, title: 'Lost in the Middle: How Language Models Use Long Contexts', venue: 'TACL', approval: 'Trusted', indexing: 'Unavailable' },
  { n: 104, authors: ['Vladimir Karpukhin', 'Barlas Oğuz', 'Sewon Min'], year: 2020, title: 'Dense Passage Retrieval for Open-Domain Question Answering', venue: 'EMNLP', approval: 'Trusted', indexing: 'Indexed', pages: 13 },
  { n: 105, authors: ['Jane Doe', 'John Roe', 'Alex Poe'], year: 2023, title: 'Hallucination detection preprint (đã rút)', venue: 'arXiv', approval: 'Revoked', indexing: 'Indexed', pages: 9 },
  { n: 106, authors: ['Ziwei Ji', 'Nayeon Lee', 'Rita Frieske'], year: 2023, title: 'Survey of Hallucination in Natural Language Generation', venue: 'ACM Computing Surveys', approval: 'Trusted', indexing: 'Indexed', pages: 38 },
  { n: 107, authors: ['Joshua Maynez', 'Shashi Narayan', 'Bernd Bohnet'], year: 2020, title: 'On Faithfulness and Factuality in Abstractive Summarization', venue: 'ACL', approval: 'Trusted', indexing: 'Indexed', pages: 14 },
  { n: 108, authors: ['Yunfan Gao', 'Yun Xiong', 'Xinyu Gao'], year: 2023, title: 'Retrieval-Augmented Generation for Large Language Models: A Survey', venue: 'arXiv', approval: 'Trusted', indexing: 'Indexing', pages: 21 },
  { n: 109, authors: ['Potsawee Manakul', 'Adian Liusie', 'Mark Gales'], year: 2023, title: 'SelfCheckGPT: Zero-Resource Black-Box Hallucination Detection for Generative Large Language Models', venue: 'EMNLP', approval: 'Trusted', indexing: 'Indexed', pages: 15 },
  { n: 110, authors: ['Sewon Min', 'Kalpesh Krishna', 'Xinxi Lyu'], year: 2023, title: 'FActScore: Fine-grained Atomic Evaluation of Factual Precision in Long Form Text Generation', venue: 'EMNLP', approval: 'Trusted', indexing: 'Indexed', pages: 17 },
  { n: 111, authors: ['Akari Asai', 'Zeqiu Wu', 'Yizhong Wang'], year: 2024, title: 'Self-RAG: Learning to Retrieve, Generate, and Critique through Self-Reflection', venue: 'ICLR', approval: 'Trusted', indexing: 'Indexed', pages: 30 },
  { n: 112, authors: ['Lei Huang', 'Weijiang Yu', 'Weitao Ma'], year: 2023, title: 'A Survey on Hallucination in Large Language Models', venue: 'arXiv', approval: 'Trusted', indexing: 'Failed' },
  { n: 113, authors: ['Gautier Izacard', 'Edouard Grave'], year: 2021, title: 'Leveraging Passage Retrieval with Generative Models for Open Domain Question Answering', venue: 'EACL', approval: 'Trusted', indexing: 'Queued', pages: 8 },
  { n: 114, authors: ['Kelvin Guu', 'Kenton Lee', 'Zora Tung'], year: 2020, title: 'REALM: Retrieval-Augmented Language Model Pre-Training', venue: 'ICML', approval: 'Trusted', indexing: 'Not Indexed', pages: 12 },
];

function reference(now: Date, paper: Paper): Reference {
  const refId = researchReferenceId(paper.n);
  return {
    id: refId, accountId: ACCOUNT_ID, createdAt: before(now, 24 * 20), createdBy: researcher, rowVersion: 1,
    metadata: {
      title: paper.title,
      authors: paper.authors.map((name) => ({ name })),
      year: paper.year,
      venue: paper.venue,
      publicationType: paper.venue === 'arXiv' ? 'preprint' : 'conference',
      identifiers: { doi: `10.5555/sires.${paper.year}.${paper.n}`, sourceId: `W5${paper.n}`, url: `https://doi.org/10.5555/sires.${paper.year}.${paper.n}` },
      source: 'openalex',
      retrievedAt: before(now, 24 * 20),
    },
    metadataVersion: 1,
    bibtexKey: `${paper.authors[0]!.split(' ').pop()!.toLowerCase()}${paper.year}`,
    origin: 'discovered',
    approvalStatus: paper.approval,
    indexingStatus: paper.indexing,
    ...(paper.indexing === 'Failed' ? { indexingError: { code: 'pdf_without_text_layer', message: 'PDF chỉ có ảnh quét, không có lớp văn bản.' } } : {}),
    ...(paper.pages ? { document: { id: id('document', paper.n), fileName: `${paper.n}.pdf`, sizeBytes: 900_000 + paper.n * 1000, pageCount: paper.pages } } : {}),
  };
}

export function researchReferences(now: Date) {
  return papers.map((paper) => ({ number: paper.n, reference: reference(now, paper) }));
}
