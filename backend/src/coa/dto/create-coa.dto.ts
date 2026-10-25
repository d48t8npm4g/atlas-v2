export class CreateCoaDto {
    documentName: string;

    documentNo?: string;

    fileUrl?: string;

    issueDate?: string;

    expiryDate?: string;

    status?: "PENDING" | "APPROVED" | "REJECTED";
  }