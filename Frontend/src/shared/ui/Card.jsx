/**
 * White card with a 1px line border and 6px radius; no heavy shadow. min-w-0: as a grid or flex
 * item it may shrink below its content, so a wide table scrolls inside it instead of widening the page.
 */
export default function Card({
  as: Tag = "section",
  className = "",
  children,
  ...rest
}) {
  return (
    <Tag
      className={`min-w-0 rounded-card border border-line bg-white shadow-card ${className}`}
      {...rest}
    >
      {children}
    </Tag>
  );
}

export function CardHeader({ title, description, actions, className = "" }) {
  return (
    <div
      className={`flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 ${className}`}
    >
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {description && (
          <p className="mt-0.5 text-sm text-muted">{description}</p>
        )}
      </div>
      {actions}
    </div>
  );
}
