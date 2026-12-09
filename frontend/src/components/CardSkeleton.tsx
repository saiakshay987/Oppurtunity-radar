/** Same footprint as <OpportunityCard/> so loading causes no layout shift. */
export function CardSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`glass flex min-h-[292px] flex-col gap-3 rounded-[var(--radius-card)] p-4 ${className}`} aria-hidden>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <div className="skeleton size-10 rounded-xl" />
          <div className="skeleton h-5 w-20 rounded-full" />
        </div>
        <div className="skeleton size-11 rounded-full" />
      </div>
      <div className="skeleton h-5 w-11/12 rounded" />
      <div className="skeleton h-5 w-2/3 rounded" />
      <div className="skeleton h-3.5 w-1/2 rounded" />
      <div className="skeleton mt-1 h-3 w-5/6 rounded" />
      <div className="skeleton h-3 w-3/4 rounded" />
      <div className="mt-auto flex items-center justify-between">
        <div className="skeleton h-6 w-24 rounded-full" />
        <div className="skeleton h-8 w-24 rounded-lg" />
      </div>
      <div className="flex gap-2">
        <div className="skeleton h-9 flex-1 rounded-lg" />
        <div className="skeleton h-9 w-24 rounded-lg" />
        <div className="skeleton size-9 rounded-lg" />
      </div>
    </div>
  );
}
