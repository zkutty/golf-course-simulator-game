// Global error capture needs these limits before the report dialog is loaded.
export const BUG_REPORT_LIMITS = {
  actionCount: 40,
  actionFieldCount: 8,
  componentStackCharacters: 12_000,
  errorMessageCharacters: 2_000,
  errorStackCharacters: 12_000,
  screenshotBytes: 900_000,
  screenshotHeight: 1_200,
  screenshotWidth: 1_920,
  steps: 12,
  textCharacters: 2_000,
  titleCharacters: 160,
  totalBytes: 1_500_000,
} as const

export const BUG_ACTION_FIELD_KEYS = [
  'buildingType',
  'courseId',
  'holeIndex',
  'kind',
  'obstacleType',
  'parcelId',
  'pinRotation',
  'screen',
  'surface',
  'teeSet',
  'tool',
  'x',
  'y',
] as const
