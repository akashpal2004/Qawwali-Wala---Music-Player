/**
 * Google Drive REST API v3 Service for Audio File Retrieval and Streaming.
 */

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';

/**
 * Normalize Drive authentication credentials.
 * Accepts either a raw OAuth token string (legacy) or `{ token, apiKey, usePublicProxy }`.
 */
function normalizeDriveAuth(auth) {
  if (typeof auth === 'string') {
    return { token: auth, apiKey: '', usePublicProxy: false };
  }
  return {
    token: auth?.token || '',
    apiKey: auth?.apiKey || '',
    usePublicProxy: Boolean(auth?.usePublicProxy),
  };
}

/**
 * Build URL + fetch options for Google Drive API v3 requests.
 * Prefers OAuth Bearer token when present; falls back to public API key.
 */
function buildDriveRequest(pathSuffix, paramsObj, auth, acceptJson = true) {
  const { token, apiKey } = normalizeDriveAuth(auth);
  if (!token && !apiKey) {
    throw new Error('Google Drive API key or OAuth access token is required.');
  }

  const params = new URLSearchParams(paramsObj);
  const headers = acceptJson ? { Accept: 'application/json' } : {};

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  } else {
    params.set('key', apiKey);
  }

  return {
    url: `${DRIVE_API_BASE}${pathSuffix}?${params.toString()}`,
    options: { method: 'GET', headers },
    usedApiKeyOnly: !token && Boolean(apiKey),
  };
}

/**
 * Format bytes into human-readable size (e.g. "5.4 MB")
 */
export function formatBytes(bytes, decimals = 1) {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

/**
 * Extract clean song name and artist from audio file names.
 * Supports pipe '|', dash '-', en-dash '–', em-dash '—', and artist keyword detection.
 */
export function parseAudioFileMetadata(fileName) {
  const clean = cleanTrackTitle(fileName).replace(/\uFF5C/g, '|');

  const cleanText = (str) => {
    return str
      .replace(/\s*[([\[](official\s*(video|audio|hd\s*video)?|full\s*song|hq|lyrics|complete\s*full\s*version|osa\s*official\s*hd\s*video|hd|audio)[)\]]/gi, '')
      .replace(/\s+(lyrics\s+in\s+description|complete\s+full\s+version|full\s+song|official\s+video)$/i, '')
      .trim();
  };

  const isNoiseSegment = (str) =>
    /^(osa\s*(worldwide|official(\s*hd\s*video)?)|official\s*(video|audio|hd\s*video)|complete\s*full\s*version|lyrics(\s+in\s+description)?|full\s*song|hq|hd)$/i.test(
      str.trim()
    );

  const knownArtists = [
    'Ustad Nusrat Fateh Ali Khan',
    'Nusrat Fateh Ali Khan',
    'Sabri Brothers',
    'Rahat Fateh Ali Khan',
    'Abida Parveen',
    'Amjad Sabri',
    'Aziz Mian Qawwal',
  ];

  let songName = '';
  let artistName = '';

  // 1. Pipe-separated: e.g. "Ae Wadah Shikan | Nusrat Fateh Ali Khan | complete full version"
  if (clean.includes('|')) {
    const parts = clean
      .split('|')
      .map((p) => p.trim())
      .filter((p) => p && !isNoiseSegment(p));
    const artistIndex = parts.findIndex((p) =>
      knownArtists.some((ka) => p.toLowerCase().includes(ka.toLowerCase())) ||
      /nusrat|sabri|rahat|qawwal|khan/i.test(p)
    );
    if (artistIndex === 1) {
      songName = cleanText(parts[0]);
      artistName = cleanText(parts[1]);
    } else if (artistIndex === 0 && parts.length > 1) {
      artistName = cleanText(parts[0]);
      songName = cleanText(parts[1]);
    } else {
      songName = cleanText(parts[0] || '');
      artistName = parts[1] ? cleanText(parts[1]) : '';
    }
  }
  // 2. Dash-separated: hyphen (-), en-dash (–), or em-dash (—)
  else if (/(\s+[-–—]\s+|\s+[-–—]|[-–—]\s+)/.test(clean)) {
    let parts = clean
      .split(/\s*[-–—]\s*/)
      .map((p) => p.trim())
      .filter((p) => p && !isNoiseSegment(p));

    // Strip leading numeric track indices like "01 - CHAND" or "01 - Artist - Song"
    if (parts.length >= 2 && /^\d{1,3}$/.test(parts[0])) {
      parts = parts.slice(1);
    }

    if (parts.length >= 2) {
      const isPart0Artist = knownArtists.some((ka) => parts[0].toLowerCase().includes(ka.toLowerCase())) ||
        /^(ustad|sabri|qawwal)/i.test(parts[0]);
      const isPart1Artist = knownArtists.some((ka) => parts[1].toLowerCase().includes(ka.toLowerCase())) ||
        /^(ustad|sabri|qawwal)/i.test(parts[1]);

      if (isPart1Artist && !isPart0Artist) {
        songName = cleanText(parts[0]);
        artistName = cleanText(parts[1]);
      } else if (isPart0Artist && !isPart1Artist) {
        artistName = cleanText(parts[0]);
        songName = cleanText(parts.slice(1).join(' - '));
      } else {
        songName = cleanText(parts[0]);
        artistName = cleanText(parts.slice(1).join(' - '));
      }
    } else {
      songName = cleanText(parts[0] || clean);
      artistName = '';
    }
  }
  // 3. String contains known artist without separator
  else {
    const matchedArtist = knownArtists.find((ka) => clean.toLowerCase().includes(ka.toLowerCase())) ||
      (clean.match(/Nusrat\s+Fateh\s+Ali\s+Khan/i) ? 'Nusrat Fateh Ali Khan' : null);

    if (matchedArtist) {
      const regex = new RegExp(matchedArtist, 'i');
      const parts = clean.split(regex);
      songName = cleanText(parts[0]);
      artistName = matchedArtist;
      if (!songName && parts[1]) {
        songName = cleanText(parts[1]);
      }
    } else {
      songName = cleanText(clean);
      artistName = '';
    }
  }

  // Never invent default names or 'Google Drive'
  if (!songName || songName.toLowerCase() === 'google drive') {
    songName = cleanText(clean) || fileName;
  }
  if (artistName.toLowerCase() === 'google drive') {
    artistName = '';
  }

  return { artistName, songName };
}

/**
 * Strip common audio file extensions for cleaner title display
 */
export function cleanTrackTitle(fileName) {
  if (!fileName) return 'Unknown Title';
  return fileName.replace(/\.(mp3|wav|ogg|m4a|aac|flac)$/i, '');
}

/**
 * Extract Google Drive Folder ID from a raw ID or full Google Drive URL.
 * Supports standard share URLs, u/0 links, and direct IDs.
 *
 * @param {string} input - Folder ID or full Drive folder URL
 * @returns {string} Sanitized folder ID
 */
export function extractDriveFolderId(input) {
  if (!input || typeof input !== 'string') return '';
  const trimmed = input.trim().replace(/^['"]|['"]$/g, '');

  // URL format: /folders/<ID>
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];

  // URL format: ?id=<ID> or &id=<ID>
  const idMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idMatch) return idMatch[1];

  // Strip trailing query parameters if present
  return trimmed.split('?')[0].split('&')[0].trim();
}

function normalizeDriveTrackRecords(audioFiles) {
  return audioFiles.map((file) => {
    const { artistName, songName } = parseAudioFileMetadata(file.name);
    return {
      id: file.id,
      name: file.name,
      title: songName,
      artist: artistName,
      album: '',
      genre: '',
      year: '',
      duration: 0,
      size: parseInt(file.size, 10) || 0,
      formattedSize: file.size ? formatBytes(file.size) : '',
      mimeType: file.mimeType,
      modifiedTime: file.modifiedTime,
      cover: '/music-icon.png',
      isDemo: false,
    };
  });
}

/**
 * Query all audio files inside a specific Google Drive folder.
 * Supports OAuth token (private/shared folders), API key (public folders),
 * or zero-key same-origin proxy (`/api/drive-folder`) for public folders.
 *
 * @param {string} folderId - The Google Drive Folder ID or Folder URL
 * @param {string|{token?: string, apiKey?: string, usePublicProxy?: boolean}} auth - OAuth token or auth object
 * @returns {Promise<Array>} List of audio file objects
 */
export async function fetchDriveAudioFiles(folderId, auth) {
  const cleanFolderId = extractDriveFolderId(folderId);

  if (!cleanFolderId) {
    throw new Error('Google Drive Folder ID is required. Please check your folder settings.');
  }

  const { token, apiKey, usePublicProxy } = normalizeDriveAuth(auth);
  if (!token && !apiKey && !usePublicProxy) {
    throw new Error('Google Drive API key or OAuth access token is required to load Drive tracks.');
  }

  // Zero-key public proxy fallback when neither OAuth token nor API key is present
  if (!token && !apiKey && usePublicProxy) {
    console.log(`[Google Drive] Scanning public folder ID via proxy: "${cleanFolderId}"...`);
    const proxyRes = await fetch(`/api/drive-folder?id=${encodeURIComponent(cleanFolderId)}`);
    if (!proxyRes.ok) {
      let msg = `Failed to load public Drive folder (HTTP ${proxyRes.status})`;
      try {
        const errBody = await proxyRes.json();
        if (errBody?.error) msg = errBody.error;
      } catch {
        // ignore JSON parse errors
      }
      throw new Error(msg);
    }
    const proxyData = await proxyRes.json();
    return normalizeDriveTrackRecords(proxyData.files || []);
  }

  console.log(`[Google Drive] Scanning folder ID: "${cleanFolderId}"...`);

  // Query all non-trashed items inside the target folder
  const query = `'${cleanFolderId}' in parents and trashed = false`;

  const { url, options, usedApiKeyOnly } = buildDriveRequest(
    '',
    {
      q: query,
      fields: 'files(id, name, size, mimeType, modifiedTime, thumbnailLink)',
      orderBy: 'name',
      pageSize: '1000',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    },
    { token, apiKey },
    true
  );

  const response = await fetch(url, options);

  if (!response.ok) {
    let errorMessage = `Failed to fetch files from Google Drive (HTTP ${response.status})`;
    try {
      const errData = await response.json();
      if (errData.error?.message) {
        errorMessage = errData.error.message;
      }
    } catch {
      // Ignore JSON parse errors
    }

    if (response.status === 401) {
      throw new Error('OAuth token expired or invalid. Please reconnect your Google Drive.');
    }
    if (response.status === 403) {
      if (usedApiKeyOnly) {
        throw new Error(
          `Access denied for folder "${cleanFolderId}". Ensure the folder is shared as "Anyone with the link" or connect Google Drive in the profile menu.`
        );
      }
      throw new Error(`Permission denied for folder "${cleanFolderId}". Please ensure the folder is shared with read access or your account has permission.`);
    }
    if (response.status === 404) {
      if (usedApiKeyOnly) {
        throw new Error(
          `Folder "${cleanFolderId}" was not found or is private. Share it publicly ("Anyone with the link") or connect Google Drive to access private folders.`
        );
      }
      throw new Error(`Google Drive folder "${cleanFolderId}" was not found. Please verify the Folder ID.`);
    }
    throw new Error(errorMessage);
  }

  const data = await response.json();
  const rawItems = data.files || [];
  console.log(`[Google Drive] Found ${rawItems.length} total items in root folder.`);

  const audioExtensions = /\.(mp3|wav|m4a|aac|ogg|flac|opus|wma|aiff)$/i;

  // Filter for audio files directly in root folder
  let audioFiles = rawItems.filter((file) => {
    return file.mimeType?.startsWith('audio/') || audioExtensions.test(file.name);
  });

  // If no audio files directly in root folder, check if there are subfolders (e.g. artist or album folders)
  if (audioFiles.length === 0) {
    const subfolders = rawItems.filter(
      (f) => f.mimeType === 'application/vnd.google-apps.folder'
    );
    if (subfolders.length > 0) {
      console.log(`[Google Drive] Root folder has ${subfolders.length} subfolders. Scanning subfolders for audio files...`);
      const subResults = await Promise.all(
        subfolders.slice(0, 15).map(async (folder) => {
          try {
            const subReq = buildDriveRequest(
              '',
              {
                q: `'${folder.id}' in parents and trashed = false`,
                fields: 'files(id, name, size, mimeType, modifiedTime, thumbnailLink)',
                orderBy: 'name',
                pageSize: '1000',
                supportsAllDrives: 'true',
                includeItemsFromAllDrives: 'true',
              },
              { token, apiKey },
              true
            );
            const subRes = await fetch(subReq.url, subReq.options);
            if (subRes.ok) {
              const subData = await subRes.json();
              return (subData.files || []).filter(
                (f) => f.mimeType?.startsWith('audio/') || audioExtensions.test(f.name)
              );
            }
          } catch (e) {
            console.warn(`Failed scanning subfolder "${folder.name}":`, e);
          }
          return [];
        })
      );
      audioFiles = subResults.flat();
      console.log(`[Google Drive] Found ${audioFiles.length} audio files inside subfolders.`);
    }
  }

  console.log(`[Google Drive] Returning ${audioFiles.length} total audio tracks.`);

  return normalizeDriveTrackRecords(audioFiles);
}

/**
 * Fetch media binary stream for an audio file from Google Drive and create a local Blob Object URL.
 *
 * @param {string} fileId - The Google Drive File ID
 * @param {string|{token?: string, apiKey?: string, usePublicProxy?: boolean}} auth - OAuth token or auth object
 * @param {AbortSignal} [signal] - Optional abort signal to cancel in-flight fetch
 * @returns {Promise<string>} Blob Object URL (blob:http://...)
 */
export async function streamTrackAudio(fileId, auth, signal) {
  if (!fileId) throw new Error('File ID is required for audio streaming.');

  const { token, apiKey, usePublicProxy } = normalizeDriveAuth(auth);

  let response;
  if (!token && !apiKey && usePublicProxy) {
    response = await fetch(`/api/drive-stream?id=${encodeURIComponent(fileId)}`, { signal });
  } else {
    const { url, options } = buildDriveRequest(`/${fileId}`, { alt: 'media' }, auth, false);
    response = await fetch(url, { ...options, signal });
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Access token expired. Please re-authenticate.');
    }
    throw new Error(`Failed to stream audio file: HTTP ${response.status} ${response.statusText}`);
  }

  const audioBlob = await response.blob();

  // Create an in-memory Object URL for HTML5 Audio playback
  const objectUrl = URL.createObjectURL(audioBlob);
  return objectUrl;
}

/**
 * Revoke an existing Object URL to release memory and avoid memory leaks.
 *
 * @param {string} objectUrl - The Blob Object URL to revoke
 */
export function revokeAudioStream(objectUrl) {
  if (objectUrl && objectUrl.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      console.warn('Failed to revoke Object URL:', err);
    }
  }
}
