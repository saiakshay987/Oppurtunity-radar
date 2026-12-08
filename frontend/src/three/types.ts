import type { OppType, OpportunityWithMatch } from "@/api/types";

export interface OpportunityGalaxyProps {
  items: OpportunityWithMatch[];
  selectedId?: string;
  onSelect(id: string): void;
  filterType?: OppType;
}
