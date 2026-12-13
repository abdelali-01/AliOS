/**
 * One series over time as columns (signups per week, revenue per month), drawn
 * in the first series colour. The numbers are also in a table for screen
 * readers, and the largest and latest values are written out, so the picture
 * never carries them alone.
 */
export function BarChart({
  data,
  label,
  format = String,
  height = 140,
}: {
  data: { label: string; value: number }[];
  /** What the chart shows, for screen readers ("Signups per week"). */
  label: string;
  format?: (n: number) => string;
  height?: number;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const latest = data[data.length - 1];
  return (
    <figure className="min-w-0">
      <div aria-hidden className="flex items-end gap-1" style={{ height }}>
        {data.map((d, i) => {
          const h = d.value === 0 ? 2 : Math.max(4, Math.round((d.value / max) * (height - 18)));
          const last = i === data.length - 1;
          return (
            <div key={d.label} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
              {(last || d.value === max) && d.value > 0 && <span className="num text-[11px] leading-none text-muted">{format(d.value)}</span>}
              <div className={`w-full max-w-8 rounded-t-[4px] ${d.value === 0 ? "bg-line" : last ? "bg-series-1" : "bg-series-1/55"}`} style={{ height: h }} />
            </div>
          );
        })}
      </div>
      <div aria-hidden className="mt-1.5 flex gap-1 border-t border-line pt-1.5">
        {data.map((d, i) => (
          <span key={d.label} className="num min-w-0 flex-1 truncate text-center text-[11px] text-faint">
            {/* Every third label, and the last, so they never collide. */}
            {i % 3 === 0 || i === data.length - 1 ? d.label : ""}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">
        {label}
        {latest ? `: ${latest.label} ${format(latest.value)}` : ""}
      </figcaption>
      <table className="sr-only">
        <caption>{label}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.label}>
              <th scope="row">{d.label}</th>
              <td>{format(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
