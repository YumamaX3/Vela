"use client";

import { cn } from "@/shared/utils/cn";

export default function Card({
  children,
  title,
  subtitle,
  icon,
  action,
  padding = "md",
  hover = false,
  elev = false,
  className,
  ...props
}) {
  const paddings = {
    none: "",
    xs: "p-3",
    sm: "p-4",
    md: "p-4 sm:p-5",
    lg: "p-5 sm:p-7",
  };

  return (
    <div
      className={cn(
        "min-w-0 bg-surface border border-border-subtle rounded-[var(--radius-brand-lg)]",
        elev && "shadow-[var(--shadow-elev)]",
        hover && "hover:shadow-[var(--shadow-warm)] hover:border-brand-500/30 motion-control cursor-pointer",
        paddings[padding],
        className
      )}
      {...props}
    >
      {(title || action) && (
        <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
          <div className="flex min-w-0 items-center gap-3">
            {icon && (
              <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-text-muted">
                <span aria-hidden="true" className="material-symbols-outlined text-xl leading-none">{icon}</span>
              </div>
            )}
            <div>
              {title && (
                <h3 className="text-text-main text-base tracking-tight font-semibold">{title}</h3>
              )}
              {subtitle && (
                <p className="text-sm text-text-muted">{subtitle}</p>
              )}
            </div>
          </div>
          {action}
        </div>
      )}
      {children}
    </div>
  );
}

Card.Section = function CardSection({ children, className, ...props }) {
  return (
    <div
      className={cn(
        "p-4 rounded-[10px]",
        "bg-bg border border-border-subtle",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

Card.Row = function CardRow({ children, className, ...props }) {
  return (
    <div
      className={cn(
        "p-3 -mx-3 px-3 motion-control",
        "border-b border-border-subtle last:border-b-0",
        "hover:bg-surface-2/50",
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

Card.ListItem = function CardListItem({
  children,
  actions,
  className,
  ...props
}) {
  return (
    <div
      className={cn(
        "group flex items-center justify-between p-3 -mx-3 px-3",
        "border-b border-border-subtle last:border-b-0",
        "hover:bg-surface-2/50 motion-control",
        className
      )}
      {...props}
    >
      <div className="flex-1 min-w-0">{children}</div>
      {actions && (
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 motion-control">
          {actions}
        </div>
      )}
    </div>
  );
};
