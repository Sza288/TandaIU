import { saveLaboratoryImportRows } from './laboratoryImport';

describe('saveLaboratoryImportRows', () => {
  it('publishes each row outcome without waiting for other rows', async () => {
    const deferred: {
      finishFirst?: () => void;
      finishSecond?: (error: Error) => void;
    } = {};
    const saveRow = jest.fn((row: string) => new Promise<void>((resolve, reject) => {
      if (row === 'first') deferred.finishFirst = resolve;
      else deferred.finishSecond = reject;
    }));
    const onResult = jest.fn();
    const saving = saveLaboratoryImportRows(['first', 'second'], saveRow, onResult);

    deferred.finishFirst?.();
    await Promise.resolve();
    await Promise.resolve();
    expect(onResult).toHaveBeenCalledWith('first', { saved: true });
    expect(onResult).not.toHaveBeenCalledWith('second', expect.anything());

    deferred.finishSecond?.(new Error('permission denied'));
    await saving;
    expect(onResult).toHaveBeenCalledWith('second', {
      saved: false,
      error: expect.objectContaining({ message: 'permission denied' }),
    });
  });
});
