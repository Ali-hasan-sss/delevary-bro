export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export type PageQuery = {
  page: number;
  pageSize: number;
};

export type PageMeta = PageQuery & {
  total: number;
  pageCount: number;
};

export function pageWindow(
  total: number,
  requestedPage: number,
  pageSize: number,
): { meta: PageMeta; skip: number } {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(requestedPage, 1), pageCount);
  return {
    meta: { page, pageSize, total, pageCount },
    skip: (page - 1) * pageSize,
  };
}
