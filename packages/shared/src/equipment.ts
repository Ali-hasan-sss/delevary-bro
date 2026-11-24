export const EQUIPMENT_CONDITIONS = [
  "GOOD",
  "FAIR",
  "DAMAGED",
  "LOST",
  "RETIRED",
] as const;

export type EquipmentCondition = (typeof EQUIPMENT_CONDITIONS)[number];

export type EquipmentTypeView = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
};

export type EquipmentItemView = {
  id: string;
  typeId: string;
  typeCode: string;
  typeName: string;
  assetCode: string;
  condition: EquipmentCondition;
  notes: string | null;
  retiredAt: string | null;
  heldByUserId: string | null;
  heldByName: string | null;
};

export type EquipmentHeldView = {
  assignmentId: string;
  itemId: string;
  assetCode: string;
  typeCode: string;
  typeName: string;
  /** Free-text label shown in custody (e.g. حقيبة، لباس). */
  label: string;
  condition: EquipmentCondition;
  assignedAt: string;
  notes: string | null;
};
