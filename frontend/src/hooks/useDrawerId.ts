import { useCallback } from "react";
import { useSearchParams } from "react-router-dom";

/** The detail drawer is URL-synced through `?id=`, so it can be deep-linked and closed with Back. */
export function useDrawerId() {
  const [params, setParams] = useSearchParams();
  const id = params.get("id");

  const open = useCallback(
    (next: string) => {
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          n.set("id", next);
          return n;
        },
        // switching between two items replaces; first open pushes so Back closes the drawer
        { replace: params.has("id") },
      );
    },
    [params, setParams],
  );

  const close = useCallback(() => {
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.delete("id");
        return n;
      },
      { replace: true },
    );
  }, [setParams]);

  return { id, open, close };
}
