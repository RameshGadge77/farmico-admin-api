export type LotAttributeValueType = 'string' | 'number' | 'enum';

export type LotAttributeKey =
  | 'cropSeason'
  | 'moisturePercentage'
  | 'brokenDamagedPercentage'
  | 'kernelInShell'
  | 'sizeCount'
  | 'foreignMaterialPercentage';

export type LotAttributeDefinition = {
  key: LotAttributeKey;
  label: string;
  valueType: LotAttributeValueType;
  unit?: string;
  min?: number;
  max?: number;
  options?: string[];
  placeholder?: string;
};

export const LOT_ATTRIBUTE_DEFINITIONS: Record<
  LotAttributeKey,
  LotAttributeDefinition
> = {
  cropSeason: {
    key: 'cropSeason',
    label: 'Crop / Season',
    valueType: 'string',
    placeholder: 'e.g. 2025 Rabi',
  },
  moisturePercentage: {
    key: 'moisturePercentage',
    label: 'Moisture',
    valueType: 'number',
    unit: '%',
    min: 0,
    max: 100,
    placeholder: 'e.g. 8.5',
  },
  brokenDamagedPercentage: {
    key: 'brokenDamagedPercentage',
    label: 'Broken / Damaged',
    valueType: 'number',
    unit: '%',
    min: 0,
    max: 100,
    placeholder: 'e.g. 2.0',
  },
  kernelInShell: {
    key: 'kernelInShell',
    label: 'Kernel / In-shell',
    valueType: 'enum',
    options: ['KERNEL', 'IN_SHELL'],
    placeholder: 'Kernel or In-shell',
  },
  sizeCount: {
    key: 'sizeCount',
    label: 'Size / Count',
    valueType: 'string',
    placeholder: 'e.g. W320',
  },
  foreignMaterialPercentage: {
    key: 'foreignMaterialPercentage',
    label: 'Foreign Material',
    valueType: 'number',
    unit: '%',
    min: 0,
    max: 100,
    placeholder: 'e.g. 0.5',
  },
};

export const ALL_LOT_ATTRIBUTE_KEYS = Object.keys(
  LOT_ATTRIBUTE_DEFINITIONS,
) as LotAttributeKey[];

/** All known lot fields are available; presence of values controls display. */
export function getApplicableLotAttributeKeys(
  _commodityName?: string | null,
): LotAttributeKey[] {
  return [...ALL_LOT_ATTRIBUTE_KEYS];
}

export function getApplicableLotAttributeDefinitions(
  commodityName?: string | null,
): LotAttributeDefinition[] {
  return getApplicableLotAttributeKeys(commodityName).map(
    (key) => LOT_ATTRIBUTE_DEFINITIONS[key],
  );
}

export function isKnownLotAttributeKey(key: string): key is LotAttributeKey {
  return key in LOT_ATTRIBUTE_DEFINITIONS;
}
