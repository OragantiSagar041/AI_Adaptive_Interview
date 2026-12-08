import React from "react";

/**
 * Builds compact page number and ellipsis tokens for pagination controls.
 */
export function getPaginationItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  if (currentPage <= 3) {
    const leading = currentPage === 3 ? [1, 2, 3, 4] : [1, 2, 3];
    return [...leading, "ellipsis-right", totalPages];
  }
  if (currentPage >= totalPages - 2) {
    const trailing =
      currentPage === totalPages - 2
        ? [totalPages - 3, totalPages - 2, totalPages - 1, totalPages]
        : [totalPages - 2, totalPages - 1, totalPages];
    return [1, "ellipsis-left", ...trailing];
  }
  return [
    1,
    "ellipsis-left",
    currentPage - 1,
    currentPage,
    currentPage + 1,
    "ellipsis-right",
    totalPages,
  ];
}

/**
 * Computes clamped pagination bounds and visible slice indices.
 */
export function getPaginationMeta(totalItems, currentPage, pageSize) {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (safePage - 1) * safeSize;
  const endIndex = Math.min(startIndex + safeSize, totalItems);
  return { totalPages, safePage, startIndex, endIndex };
}

/**
 * Reusable pagination bar showing visible item range and page controls.
 */
export default function TablePaginationFooter({
  currentPage,
  totalItems,
  pageSize = 10,
  onPageChange,
  singularLabel = "record",
  pluralLabel = "records",
  className = "",
}) {
  if (!totalItems || totalItems <= 0) return null;

  const { totalPages, safePage, startIndex, endIndex } = getPaginationMeta(
    totalItems,
    currentPage,
    pageSize
  );
  const items = getPaginationItems(safePage, totalPages);

  return (
    <div className={`w-full flex flex-wrap items-center justify-between gap-3 ${className}`.trim()}>
      <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
        Showing {startIndex + 1}&ndash;{endIndex} of {totalItems}{" "}
        {totalItems === 1 ? singularLabel : pluralLabel}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={safePage <= 1}
          onClick={() => onPageChange(Math.max(1, safePage - 1))}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          Previous
        </button>
        <div className="flex items-center gap-1">
          {items.map((item) =>
            typeof item === "string" ? (
              <span
                key={item}
                className="px-1.5 py-1 text-xs font-medium text-slate-400 dark:text-slate-500 select-none"
              >
                ...
              </span>
            ) : (
              <button
                key={item}
                type="button"
                onClick={() => onPageChange(item)}
                aria-current={item === safePage ? "page" : undefined}
                className={`min-w-[30px] h-[30px] px-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer tabular-nums ${
                  item === safePage
                    ? "bg-indigo-600 border-indigo-600 text-white shadow-xs"
                    : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                }`}
              >
                {item}
              </button>
            )
          )}
        </div>
        <button
          type="button"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
          className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-45 disabled:pointer-events-none transition-colors cursor-pointer"
        >
          Next
        </button>
      </div>
    </div>
  );
}
