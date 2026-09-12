/**
 * Recent trades, before Home reads them.
 *
 * The column headers are rendered for real and the body says why the rows are absent —
 * Home has no data layer yet, which is not the same as having no trades, and saying
 * "no trades recorded" to a trader who has recorded forty would be simply untrue.
 * An empty table that still shows its columns teaches the reader what Vertsai records
 * about a trade — and the columns are the argument: outcome and execution are two
 * separate headings, not one verdict.
 *
 * No sample rows. A fabricated trade in a product built on a trader's own history is
 * the one thing that would make the whole thing untrustworthy.
 */
const COLUMNS = [
  { label: "Ticker", className: "text-left" },
  { label: "Side", className: "text-left" },
  { label: "Entry / exit", className: "text-left" },
  { label: "P&L", className: "text-right" },
  { label: "Setup", className: "text-left" },
  { label: "Execution", className: "text-right" },
];

export function RecentTradesTable() {
  return (
    <div className="-mx-5 overflow-x-auto sm:-mx-6">
      <table className="w-full min-w-[34rem] border-collapse">
        <thead>
          <tr className="border-line border-b">
            {COLUMNS.map((column) => (
              <th
                key={column.label}
                scope="col"
                className={`label text-faint px-5 pb-3 whitespace-nowrap sm:px-6 ${column.className}`}
              >
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td colSpan={COLUMNS.length} className="px-5 pt-8 pb-2 sm:px-6">
              <p className="text-muted text-small">
                Home does not read your history yet. Your trades live on the Trades
                screen — each one kept with its setup, its execution quality and what you
                were thinking at the time, scored separately from whether it made money.
              </p>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
