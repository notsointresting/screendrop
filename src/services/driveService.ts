export type UploadProgressCallback = (loaded: number, total: number) => void;

async function driveRequest(accessToken: string, url: string, options: RequestInit = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { Authorization: `Bearer ${accessToken}`, ...options.headers },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = (err as { error?: { message?: string } })?.error?.message ?? `Drive error ${res.status}`;
    if (/has not been used in project|is disabled|accessNotConfigured|Drive API/i.test(msg)) {
      throw new Error(
        'Google Drive API is not enabled for this Google Cloud project. Open Google Cloud Console → APIs & Services → Library → enable "Google Drive API", wait ~1 minute, then sign in and try again.'
      );
    }
    throw new Error(msg);
  }
  return res;
}

/**
 * Upload a file to Google Drive using a resumable upload session.
 * Supports an optional progress callback for monitoring large uploads.
 */
export async function uploadToDrive(
  accessToken: string,
  name: string,
  mimeType: string,
  body: Blob | string,
  folderId?: string,
  onProgress?: UploadProgressCallback
): Promise<string> {
  const blob = typeof body === 'string' ? new Blob([body], { type: mimeType }) : body;
  const metadata: Record<string, unknown> = { name, mimeType };
  if (folderId) metadata.parents = [folderId];

  // 1. Initiate resumable upload session
  const initRes = await driveRequest(
    accessToken,
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Upload-Content-Type': mimeType,
      },
      body: JSON.stringify(metadata),
    }
  );

  const sessionUrl = initRes.headers.get('Location');
  if (!sessionUrl) {
    throw new Error('Failed to initiate resumable upload session');
  }

  // 2. Upload the actual payload body — use XHR if progress callback is provided for large files
  if (onProgress && blob.size > 1024 * 1024) {
    // Use XMLHttpRequest for progress events (> 1MB files)
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', sessionUrl);
      xhr.setRequestHeader('Content-Length', String(blob.size));

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          onProgress(e.loaded, e.total);
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const data = JSON.parse(xhr.responseText);
            resolve(data.id as string);
          } catch {
            resolve('');
          }
        } else {
          reject(new Error(`Upload failed ${xhr.status}`));
        }
      };

      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.ontimeout = () => reject(new Error('Upload timed out'));

      xhr.send(blob);
    });
  }

  // Standard fetch for small files or when no progress needed
  const uploadRes = await fetch(sessionUrl, {
    method: 'PUT',
    headers: {
      'Content-Length': String(blob.size),
    },
    body: blob,
  });

  if (!uploadRes.ok) {
    const err = await uploadRes.json().catch(() => ({}));
    throw new Error((err as { error?: { message?: string } })?.error?.message ?? `Upload failed ${uploadRes.status}`);
  }

  const data = await uploadRes.json();
  return data.id as string;
}

export async function listFiles(
  accessToken: string,
  folderId: string
): Promise<{ id: string; name: string; createdTime: string; mimeType: string }[]> {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const res = await driveRequest(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,createdTime,mimeType)&orderBy=createdTime+desc&pageSize=50`
  );
  const data = await res.json();
  return data.files ?? [];
}

export async function getOrCreateFolder(
  accessToken: string,
  folderName: string,
  parentId?: string
): Promise<string> {
  const parentClause = parentId ? ` and '${parentId}' in parents` : ` and 'root' in parents`;
  const q = encodeURIComponent(
    `mimeType='application/vnd.google-apps.folder' and name='${folderName}' and trashed=false${parentClause}`
  );
  const res = await driveRequest(
    accessToken,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)`
  );
  const data = await res.json();
  if (data.files?.length > 0) return data.files[0].id as string;

  const body: Record<string, unknown> = { name: folderName, mimeType: 'application/vnd.google-apps.folder' };
  if (parentId) body.parents = [parentId];

  const createRes = await driveRequest(
    accessToken,
    'https://www.googleapis.com/drive/v3/files',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }
  );
  const folder = await createRes.json();
  return folder.id as string;
}

/** Returns folderId for AI Note Taker / YYYY-MM-DD / */
export async function getDailyFolder(accessToken: string): Promise<string> {
  const root = await getOrCreateFolder(accessToken, 'AI Note Taker');
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  return getOrCreateFolder(accessToken, today, root);
}
