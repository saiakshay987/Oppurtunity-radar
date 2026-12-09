/** Same footprint as <OpportunityCard/> so loading causes no layout shift. Blinking dot-grid blocks. */
export function CardSkeleton({ className = "" }: { className?: string }) {
  return (
    <div className={`panel flex min-h-[292px] flex-col gap-3 p-4 ${className}`} aria-hidden>
      <div className="flex items-center justify-between">
        <div className="skeleton h-6 w-24 rounded-full" />
        <div className="skeleton h-7 w-28" />
      </div>
      <div className="flex items-start gap-3">
        <div className="skeleton size-10 shrink-0" />
        <div className="flex-1 space-y-2">
          <div className="skeleton h-4 w-11/12" />
          <div className="skeleton h-3.5 w-1/2" />
        </div>
        <div className="skeleton size-11 shrink-0 rounded-full" />
      </div>
      <div className="skeleton mt-1 h-3 w-5/6" />
      <div className="skeleton h-3 w-3/4" />
      <div className="mt-auto flex items-center justify-between">
        <div className="skeleton h-8 w-28" />
      </div>
      <div className="flex gap-2">
        <div className="skeleton h-9 flex-1" />
        <div className="skeleton h-9 w-24" />
        <div className="skeleton size-9" />
      </div>
    </div>
  );
}
