export interface PaginatedData<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

export interface PaginationProgress {
  completed: number;
  total: number;
}

const MAX_PARALLEL_PAGES = 4;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isPaginatedData(
  value: unknown,
): value is PaginatedData<unknown> {
  if (!isRecord(value) || !Array.isArray(value.data) || !isRecord(value.meta)) {
    return false;
  }

  const { page, limit, total, totalPages, hasNextPage, hasPreviousPage } =
    value.meta;
  if (
    typeof page !== "number" ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    typeof limit !== "number" ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    typeof total !== "number" ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    typeof totalPages !== "number" ||
    !Number.isSafeInteger(totalPages) ||
    typeof hasNextPage !== "boolean" ||
    typeof hasPreviousPage !== "boolean"
  ) {
    return false;
  }

  const expectedTotalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const expectedPageSize =
    total === 0 ? 0 : Math.min(limit, total - (page - 1) * limit);
  return (
    totalPages === expectedTotalPages &&
    page <= Math.max(expectedTotalPages, 1) &&
    value.data.length === expectedPageSize &&
    hasNextPage === page < totalPages &&
    hasPreviousPage === (page > 1 && total > 0)
  );
}

function isValidPage<T>(
  value: unknown,
  expectedPage: number,
): value is PaginatedData<T> {
  return isPaginatedData(value) && value.meta.page === expectedPage;
}

function getItemId(value: unknown): string | null {
  if (!isRecord(value) || typeof value.id !== "string" || !value.id.trim()) {
    return null;
  }
  return value.id;
}

function appendUniquePage<T>(
  items: T[],
  seenIds: Set<string>,
  pageItems: T[],
): void {
  for (const item of pageItems) {
    const id = getItemId(item);
    if (!id) {
      throw new Error("An exported record is missing its ID.");
    }
    if (seenIds.has(id)) {
      throw new Error(
        "The result set changed during export. Start the export again.",
      );
    }
    seenIds.add(id);
    items.push(item);
  }
}

export async function collectAllPages<T>(
  firstPage: PaginatedData<T>,
  fetchPage: (
    page: number,
    signal?: AbortSignal,
  ) => Promise<PaginatedData<T>>,
  onProgress?: (progress: PaginationProgress) => void,
  signal?: AbortSignal,
): Promise<T[]> {
  signal?.throwIfAborted();
  if (!isValidPage<T>(firstPage, 1)) {
    throw new Error("The first page returned invalid pagination data.");
  }

  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abortFromCaller, { once: true });
  if (signal?.aborted) abortFromCaller();

  const items: T[] = [];
  const seenIds = new Set<string>();
  try {
    appendUniquePage(items, seenIds, firstPage.data);
    const { limit, total, totalPages } = firstPage.meta;
    onProgress?.({ completed: items.length, total });

    for (
      let firstRequestedPage = 2;
      firstRequestedPage <= totalPages;
      firstRequestedPage += MAX_PARALLEL_PAGES
    ) {
      controller.signal.throwIfAborted();
      const lastRequestedPage = Math.min(
        firstRequestedPage + MAX_PARALLEL_PAGES - 1,
        totalPages,
      );
      const requestedPages = Array.from(
        { length: lastRequestedPage - firstRequestedPage + 1 },
        (_, index) => firstRequestedPage + index,
      );
      let pageResults: PaginatedData<T>[];
      try {
        pageResults = await Promise.all(
          requestedPages.map((page) => fetchPage(page, controller.signal)),
        );
      } catch (error) {
        controller.abort(error);
        throw error;
      }
      controller.signal.throwIfAborted();

      for (let index = 0; index < pageResults.length; index += 1) {
        const page = pageResults[index];
        const requestedPage = requestedPages[index];
        if (!isValidPage<T>(page, requestedPage)) {
          throw new Error("A page returned invalid pagination data.");
        }
        if (
          page.meta.limit !== limit ||
          page.meta.total !== total ||
          page.meta.totalPages !== totalPages
        ) {
          throw new Error(
            "The result set changed during export. Start the export again.",
          );
        }
        appendUniquePage(items, seenIds, page.data);
      }

      onProgress?.({ completed: items.length, total });
    }

    if (items.length !== total) {
      throw new Error(
        "The result set changed during export. Start the export again.",
      );
    }

    return items;
  } finally {
    signal?.removeEventListener("abort", abortFromCaller);
  }
}
