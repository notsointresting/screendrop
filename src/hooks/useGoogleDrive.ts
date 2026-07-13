import { useState, useCallback, type RefObject } from 'react';
import { uploadToDrive, getDailyFolder, getOrCreateFolder, listFiles } from '../services/driveService';
import type { RecordingChunk } from './useAudioRecorder';

export interface DriveNote {
  id: string;
  name: string;
  createdTime: string;
  hasVideo: boolean;
}

/** Pick file extension + MIME from the recorded blob's own type (mp4 when the browser recorded mp4). */
function fileInfo(blob: Blob): { ext: string; mime: string } {
  const isMp4 = blob.type.startsWith('video/mp4');
  return isMp4 ? { ext: 'mp4', mime: 'video/mp4' } : { ext: 'webm', mime: 'video/webm' };
}

const isVideo = (name: string) => name.endsWith('.mp4') || name.endsWith('.webm');
const FOLDER = 'application/vnd.google-apps.folder';

export function useGoogleDrive(accessTokenRef: RefObject<string | null>) {
  const [isSaving, setIsSaving] = useState(false);
  const [isListing, setIsListing] = useState(false);
  const [uploadingChunk, setUploadingChunk] = useState<number | null>(null);
  const [notes, setNotes] = useState<DriveNote[]>([]);
  const [error, setError] = useState<string | null>(null);

  const getToken = useCallback((): string => {
    const token = accessTokenRef.current;
    if (!token) throw new Error('Not authenticated — please sign in again.');
    return token;
  }, [accessTokenRef]);

  /** Called automatically each time a chunk is ready (hourly crash-safety sweep). */
  const uploadChunk = useCallback(
    async (chunk: RecordingChunk, sessionName: string): Promise<string | null> => {
      let token: string;
      try { token = getToken(); } catch { return null; }
      setUploadingChunk(chunk.index);
      try {
        const folderId = await getDailyFolder(token);
        const label = `${sessionName} [chunk-${chunk.index + 1}]`;
        const time = chunk.startTime.toTimeString().slice(0, 5); // HH:MM
        const { ext, mime } = fileInfo(chunk.blob);
        return await uploadToDrive(token, `${label} ${time}.${ext}`, mime, chunk.blob, folderId);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Chunk upload failed');
        return null;
      } finally {
        setUploadingChunk(null);
      }
    },
    [getToken]
  );

  /** Save the final recording into its own session folder in Drive. */
  const saveFinalNote = useCallback(
    async (title: string, videoBlob?: Blob | null): Promise<string | null> => {
      let token: string;
      try { token = getToken(); } catch (e) { setError((e as Error).message); return null; }
      setIsSaving(true);
      setError(null);
      try {
        const dailyFolderId = await getDailyFolder(token);
        const safeName = title || 'Session';
        const sessionFolderId = await getOrCreateFolder(token, safeName, dailyFolderId);

        if (videoBlob && videoBlob.size > 0) {
          const { ext, mime } = fileInfo(videoBlob);
          await uploadToDrive(token, `${safeName} [video].${ext}`, mime, videoBlob, sessionFolderId);
        }
        return sessionFolderId;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Upload failed');
        return null;
      } finally {
        setIsSaving(false);
      }
    },
    [getToken]
  );

  /** List every recorded video under AI Note Taker / <date> / [<session>/]. */
  const fetchNotes = useCallback(async () => {
    let token: string;
    try { token = getToken(); } catch { return; }
    setIsListing(true);
    setError(null);
    try {
      const rootId = await getOrCreateFolder(token, 'AI Note Taker');
      const dateFolders = (await listFiles(token, rootId)).filter((f) => f.mimeType === FOLDER);

      const found: DriveNote[] = [];
      for (const dateFolder of dateFolders) {
        const items = await listFiles(token, dateFolder.id);

        // Videos sitting directly in the date folder (rolling chunks + legacy saves)
        for (const v of items.filter((f) => f.mimeType !== FOLDER && isVideo(f.name))) {
          found.push({
            id: v.id,
            name: `${dateFolder.name} / ${v.name.replace(/\.(mp4|webm)$/, '')}`,
            createdTime: v.createdTime,
            hasVideo: true,
          });
        }

        // Videos inside per-session subfolders
        for (const sub of items.filter((f) => f.mimeType === FOLDER)) {
          try {
            const video = (await listFiles(token, sub.id)).find((f) => isVideo(f.name));
            if (video) {
              found.push({
                id: video.id,
                name: `${dateFolder.name} / ${sub.name}`,
                createdTime: video.createdTime,
                hasVideo: true,
              });
            }
          } catch (e) {
            console.error(`Failed to list files in subfolder ${sub.name}:`, e);
          }
        }
      }

      setNotes(found.sort((a, b) => new Date(b.createdTime).getTime() - new Date(a.createdTime).getTime()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recordings');
    } finally {
      setIsListing(false);
    }
  }, [getToken]);

  return {
    uploadChunk,
    saveFinalNote,
    fetchNotes,
    notes,
    isSaving,
    isListing,
    uploadingChunk,
    error,
  };
}
