import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

export type SaveFileInput = {
  filename: string;
  mimeType: string;
  uti?: string;
  dialogTitle: string;
  content: string | Uint8Array;
};

export type SaveFileResult = {
  ok: true;
  filename: string;
  uri?: string;
};

/**
 * Menyimpan / membagikan file hasil ekspor (CSV atau PDF) secara lintas platform:
 * - Web: memicu unduhan Blob langsung ke browser.
 * - Android/iOS: menulis file ke cache Expo FileSystem lalu membuka Share Sheet.
 */
export async function saveAndShareExportFile(input: SaveFileInput): Promise<SaveFileResult> {
  const safeFilename = input.filename.replace(/[\\/:*?"<>|]+/g, '_');

  if (Platform.OS === 'web') {
    if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
      throw new Error('Browser tidak mendukung pengunduhan file.');
    }
    const blobPart = typeof input.content === 'string'
      ? input.content
      : Uint8Array.from(input.content).buffer;
    const blob = new Blob([blobPart], { type: input.mimeType });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = safeFilename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    return { ok: true, filename: safeFilename };
  }

  const file = new File(Paths.cache, safeFilename);
  await file.write(input.content);
  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Fitur berbagi file tidak tersedia pada perangkat ini.');
  }
  await Sharing.shareAsync(file.uri, {
    mimeType: input.mimeType,
    dialogTitle: input.dialogTitle,
    ...(input.uti ? { UTI: input.uti } : {}),
  });
  return { ok: true, filename: safeFilename, uri: file.uri };
}
