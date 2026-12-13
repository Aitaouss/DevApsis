const pageSize = 25;

export function paginateRows<Row>(rows: Row[], requestedPage: number) {
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.max(1, Math.min(requestedPage, pageCount));
  const offset = (page - 1) * pageSize;
  const visibleRows = rows.slice(offset, offset + pageSize);
  return { page, pageCount, visibleRows, first: rows.length ? offset + 1 : 0, last: offset + visibleRows.length };
}
