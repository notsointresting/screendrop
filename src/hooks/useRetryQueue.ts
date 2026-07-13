import { useState, useCallback, useEffect, useRef, type RefObject } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
  savePendingUpload,
  getPendingUploads,
  removePendingUpload,
  updatePendingStatus,
  type PendingUpload,
} from '../services/localBackupService';
import { uploadToDrive, getDailyFolder, getOrCreateFolder } from '../services/driveService';

interface RetryQueueState {
  pendingCount: number;
  isRetrying: boolean;
  pendingItems: PendingUpload[];
}

interface RetryQueueActions {
  /** Queue a new upload — saves to IndexedDB immediately */
  queueUpload: (title: string, videoBlob?: Blob) => Promise<string>;
  /** Attempt to upload all pending items from the queue */
  retryAll: () => Promise<void>;
  /** Load the current queue from IndexedDB */
  refreshQueue: () => Promise<void>;
}

export function useRetryQueue(accessTokenRef: RefObject<string | null>): RetryQueueState & RetryQueueActions {
  const [pendingCount, setPendingCount] = useState(0);
  const [pendingItems, setPendingItems] = useState<PendingUpload[]>([]);
  const [isRetrying, setIsRetrying] = useState(false);
  const retryInProgressRef = useRef(false);

  const refreshQueue = useCallback(async () => {
    try {
      const items = await getPendingUploads();
      setPendingItems(items);
      setPendingCount(items.length);
    } catch {
      // IndexedDB might not be available
    }
  }, []);

  // Load queue on mount
  useEffect(() => { refreshQueue(); }, [refreshQueue]);

  const queueUpload = useCallback(async (
    title: string,
    videoBlob?: Blob
  ): Promise<string> => {
    const id = uuidv4();
    const entry: PendingUpload = {
      id,
      createdAt: Date.now(),
      title,
      videoBlob: videoBlob || undefined,
      videoMimeType: videoBlob?.type || undefined,
      status: 'pending',
      retryCount: 0,
    };
    await savePendingUpload(entry);
    await refreshQueue();
    return id;
  }, [refreshQueue]);

  const uploadSingleEntry = useCallback(async (entry: PendingUpload): Promise<boolean> => {
    const token = accessTokenRef.current;
    if (!token) return false;

    try {
      await updatePendingStatus(entry.id, 'uploading');
      const dailyFolderId = await getDailyFolder(token);
      const safeName = entry.title || 'Session';
      const sessionFolderId = await getOrCreateFolder(token, safeName, dailyFolderId);

      // Upload video
      if (entry.videoBlob && entry.videoBlob.size > 0) {
        const isMp4 = entry.videoMimeType === 'video/mp4';
        const ext = isMp4 ? 'mp4' : 'webm';
        const mime = isMp4 ? 'video/mp4' : 'video/webm';
        await uploadToDrive(token, `${safeName} [video].${ext}`, mime, entry.videoBlob, sessionFolderId);
      }

      // Success — remove from queue
      await removePendingUpload(entry.id);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      await updatePendingStatus(entry.id, 'failed', msg);
      return false;
    }
  }, [accessTokenRef]);

  const retryAll = useCallback(async () => {
    if (retryInProgressRef.current) return;
    const token = accessTokenRef.current;
    if (!token) return;

    retryInProgressRef.current = true;
    setIsRetrying(true);

    try {
      const items = await getPendingUploads();
      for (const item of items) {
        // Skip if token disappeared mid-retry
        if (!accessTokenRef.current) break;
        await uploadSingleEntry(item);
      }
    } finally {
      retryInProgressRef.current = false;
      setIsRetrying(false);
      await refreshQueue();
    }
  }, [accessTokenRef, uploadSingleEntry, refreshQueue]);

  // Auto-retry when token changes (user re-authenticated)
  useEffect(() => {
    if (accessTokenRef.current && pendingCount > 0) {
      retryAll();
    }
  }, [accessTokenRef.current, pendingCount]); // eslint-disable-line react-hooks/exhaustive-deps

  return {
    pendingCount,
    pendingItems,
    isRetrying,
    queueUpload,
    retryAll,
    refreshQueue,
  };
}
