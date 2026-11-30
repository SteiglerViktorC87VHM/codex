export default function ListPagination({ page, limit, total, changePage }: {
  page: number;
  limit: number;
  total: number;
  changePage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (pages === 1 && page === 1) return null;

  return (
    <nav aria-label="Lapozás" className="flex flex-wrap items-center justify-end gap-3 p-3 text-sm text-white">
      <button type="button" disabled={page <= 1} onClick={() => changePage(page - 1)} className="rounded-lg border border-blue-700 px-3 py-2 disabled:opacity-50">
        Előző
      </button>
      <span aria-live="polite">{page}. oldal / {pages}</span>
      <button type="button" disabled={page >= pages} onClick={() => changePage(page + 1)} className="rounded-lg border border-blue-700 px-3 py-2 disabled:opacity-50">
        Következő
      </button>
    </nav>
  );
}
