// SIRes — Copyright © 2026 The eTroy development team · eTroy One platform.
// Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited.
// SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 — see LICENSES.md

// Lỗi miền của project-rules.ts → problem+json của hợp đồng (409, kèm currentState khi là lỗi trạng thái).

import { type ArgumentsHost, Catch } from '@nestjs/common';
import { InvalidTransitionError, ProblemException, ProblemJsonFilter } from '@sires/platform';
import { ProjectArchivedError, RestoreWindowExpiredError } from './project-rules';

type DomainError = InvalidTransitionError | ProjectArchivedError | RestoreWindowExpiredError;

@Catch(InvalidTransitionError, ProjectArchivedError, RestoreWindowExpiredError)
export class ProjectProblemFilter extends ProblemJsonFilter {
  override catch(error: DomainError, host: ArgumentsHost): void {
    const currentState = 'currentState' in error ? error.currentState : undefined;
    super.catch(new ProblemException(error.code, { detail: error.message, currentState, cause: error }), host);
  }
}
