export type LaboratoryImportSaveResult =
  | { saved: true }
  | { saved: false; error: unknown };

/** Save rows independently and publish each outcome as soon as that row settles. */
export async function saveLaboratoryImportRows<Row>(
  rows: readonly Row[],
  saveRow: (row: Row) => Promise<void>,
  onResult: (row: Row, result: LaboratoryImportSaveResult) => void,
): Promise<void> {
  await Promise.all(rows.map(async (row) => {
    try {
      await saveRow(row);
      onResult(row, { saved: true });
    } catch (error) {
      onResult(row, { saved: false, error });
    }
  }));
}
