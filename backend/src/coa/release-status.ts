import {
  AnalysisStatus,
  CoaStatus,
  MaterialReleaseStatus,
} from '../generated/prisma/client.js';

import { isCoaExpired } from './coa-expiry.js';

export function resolveReleaseStatus(
  coaStatus: CoaStatus,
  analysisStatus: AnalysisStatus,
  expiryDate: Date | null,
  hasCoaDocument: boolean,
): MaterialReleaseStatus {
  if (coaStatus === CoaStatus.REJECTED) {
    return MaterialReleaseStatus.REJECTED;
  }

  if (
    coaStatus === CoaStatus.APPROVED &&
    analysisStatus === AnalysisStatus.COMPLETED &&
    hasCoaDocument &&
    !isCoaExpired(expiryDate)
  ) {
    return MaterialReleaseStatus.AVAILABLE;
  }

  return MaterialReleaseStatus.QUARANTINE;
}
