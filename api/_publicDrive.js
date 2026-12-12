import { Readable } from 'node:stream';

const DRIVE_ID_REGEX = /^[a-zA-Z0-9_-]{10,120}$/;
const AUDIO_EXT_REGEX = /\.(mp3|wav|m4a|aac|ogg|flac|opus|wma|aiff)$/i;
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class PublicDriveError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function isValidDriveId(id) {
  return typeof id === 'string' && DRIVE_ID_REGEX.test(id);
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)));
}

function inferMimeType(name, iconUrl) {
  const iconMimeMatch = iconUrl?.match(/\/type\/([a-z0-9.+-]+\/[a-z0-9.+-]+)/i);
  if (iconMimeMatch) return iconMimeMatch[1].toLowerCase();

  const ext = name.split('.').pop()?.toLowerCase();
  const extMap = {
    mp3: 'audio/mpeg',
    wav: 'audio/wav',
    m4a: 'audio/mp4',
    aac: 'audio/aac',
    ogg: 'audio/ogg',
    flac: 'audio/flac',
    opus: 'audio/opus',
    wma: 'audio/x-ms-wma',
    aiff: 'audio/aiff',
  };
  return extMap[ext] || 'application/octet-stream';
}

/**
 * Parse Google Drive's embeddedfolderview HTML into file & subfolder items.
 */
export function parseEmbeddedFolderHtml(html) {
  if (!html) return [];

  const entryMarker = '<div class="flip-entry" id="entry-';
  const chunks = html.split(entryMarker).slice(1);
  const items = [];

  for (const chunk of chunks) {
    const idMatch = chunk.match(/^([a-zA-Z0-9_-]+)"/);
    if (!idMatch) continue;
    const id = idMatch[1];

    const titleMatch = chunk.match(/<div class="flip-entry-title">([\s\S]*?)<\/div>/);
    if (!titleMatch) continue;
    const name = decodeHtmlEntities(titleMatch[1]).trim();
    if (!name) continue;

    const hrefMatch = chunk.match(/<a href="([^"]+)"/);
    const href = hrefMatch ? hrefMatch[1] : '';

    const iconMatch = chunk.match(/<div class="flip-entry-icon"><img src="([^"]+)"/);
    const iconUrl = iconMatch ? iconMatch[1] : '';

    const isFolder =
      href.includes('/folders/') ||
      iconUrl.includes('folder') ||
      iconUrl.includes('application/vnd.google-apps.folder');

    const mimeType = isFolder
      ? 'application/vnd.google-apps.folder'
      : inferMimeType(name, iconUrl);

    items.push({ id, name, mimeType });
  }

  return items;
}

async function fetchEmbeddedFolderItems(folderId) {
  const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA },
    redirect: 'follow',
  });

  if (res.url?.includes('accounts.google.com') || res.status === 401 || res.status === 403) {
    throw new PublicDriveError(
      403,
      `Folder "${folderId}" is private. Share it as "Anyone with the link" (Viewer) or click "Connect Google Drive" in the profile menu.`
    );
  }
  if (res.status === 404) {
    throw new PublicDriveError(
      404,
      `Google Drive folder "${folderId}" was not found. Please verify the Folder ID.`
    );
  }
  if (!res.ok) {
    throw new PublicDriveError(
      res.status,
      `Failed to read public Google Drive folder (HTTP ${res.status}).`
    );
  }

  const html = await res.text();
  if (html.includes('accounts.google.com/ServiceLogin') && !html.includes('flip-entries')) {
    throw new PublicDriveError(
      403,
      `Folder "${folderId}" requires sign-in. Share it as "Anyone with the link" (Viewer) or connect Google Drive.`
    );
  }

  return parseEmbeddedFolderHtml(html);
}

function isAudioItem(item) {
  return item.mimeType?.startsWith('audio/') || AUDIO_EXT_REGEX.test(item.name);
}

/**
 * List audio files from a public Google Drive folder (with 1-level subfolder fallback).
 */
export async function fetchPublicFolderAudioFiles(folderId) {
  if (!isValidDriveId(folderId)) {
    throw new PublicDriveError(400, 'Invalid Google Drive Folder ID.');
  }

  const rootItems = await fetchEmbeddedFolderItems(folderId);
  let audioFiles = rootItems.filter(isAudioItem);

  if (audioFiles.length === 0) {
    const subfolders = rootItems.filter(
      (item) => item.mimeType === 'application/vnd.google-apps.folder'
    );
    if (subfolders.length > 0) {
      const subResults = await Promise.all(
        subfolders.slice(0, 15).map(async (folder) => {
          try {
            const subItems = await fetchEmbeddedFolderItems(folder.id);
            return subItems.filter(isAudioItem);
          } catch {
            return [];
          }
        })
      );
      audioFiles = subResults.flat();
    }
  }

  return audioFiles;
}

/**
 * Extract download confirmation URL if Google Drive serves a virus-scan interstitial HTML page.
 */
function extractConfirmDownloadUrl(html, fileId) {
  const actionMatch = html.match(/action="(https:\/\/drive\.usercontent\.google\.com\/download[^"]*)"/i);
  if (!actionMatch) return null;

  const target = new URL(decodeHtmlEntities(actionMatch[1]));
  const hiddenInputs = html.matchAll(/<input[^>]+type="hidden"[^>]+name="([^"]+)"[^>]+value="([^"]*)"/gi);
  for (const match of hiddenInputs) {
    target.searchParams.set(match[1], decodeHtmlEntities(match[2]));
  }
  if (!target.searchParams.has('id')) {
    target.searchParams.set('id', fileId);
  }
  if (!target.searchParams.has('confirm')) {
    target.searchParams.set('confirm', 't');
  }
  return target.toString();
}

/**
 * Stream a public Google Drive file directly to an HTTP ServerResponse.
 */
export async function streamPublicDriveFile(fileId, req, res) {
  if (!isValidDriveId(fileId)) {
    throw new PublicDriveError(400, 'Invalid Google Drive File ID.');
  }

  const headers = { 'User-Agent': BROWSER_UA };
  if (req.headers?.range) {
    headers.Range = req.headers.range;
  }

  const initialUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(fileId)}&export=download&confirm=t`;
  let upstream = await fetch(initialUrl, { headers, redirect: 'follow' });

  const contentType = upstream.headers.get('content-type') || '';
  if (upstream.ok && contentType.includes('text/html')) {
    const html = await upstream.text();
    if (html.includes('accounts.google.com/ServiceLogin')) {
      throw new PublicDriveError(403, 'This audio file is private and requires Google Drive authentication.');
    }
    const confirmedUrl = extractConfirmDownloadUrl(html, fileId);
    if (!confirmedUrl) {
      throw new PublicDriveError(502, 'Google Drive returned an unexpected HTML page instead of audio.');
    }
    upstream = await fetch(confirmedUrl, { headers, redirect: 'follow' });
  }

  if (upstream.url?.includes('accounts.google.com') || upstream.status === 401 || upstream.status === 403) {
    throw new PublicDriveError(403, 'Permission denied for this Google Drive file.');
  }
  if (!upstream.ok) {
    throw new PublicDriveError(upstream.status, `Failed to stream file from Google Drive (HTTP ${upstream.status}).`);
  }

  res.statusCode = upstream.status;
  const forwardHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
  for (const key of forwardHeaders) {
    const val = upstream.headers.get(key);
    if (val) res.setHeader(key, val);
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (!upstream.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(upstream.body);
  const cleanupStream = () => {
    if (!nodeStream.destroyed) {
      nodeStream.destroy();
    }
  };
  req.on('close', cleanupStream);
  res.on('close', cleanupStream);
  nodeStream.on('error', () => {
    if (!res.writableEnded) res.end();
  });
  nodeStream.pipe(res);
}

/**
 * Send a JSON response safely across both raw Node ServerResponse and Vercel Response.
 */
export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function getQueryParam(req, name) {
  if (req.query && typeof req.query[name] === 'string') {
    return req.query[name];
  }
  const url = new URL(req.url || '/', 'http://localhost');
  return url.searchParams.get(name) || '';
}

export async function handleDriveFolderRequest(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const folderId = getQueryParam(req, 'id').trim();
  try {
    const files = await fetchPublicFolderAudioFiles(folderId);
    res.setHeader('Cache-Control', 'public, max-age=120');
    sendJson(res, 200, { files });
  } catch (err) {
    const status = err instanceof PublicDriveError ? err.status : 500;
    sendJson(res, status, { error: err.message || 'Failed to read public Drive folder.' });
  }
}

export async function handleDriveStreamRequest(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const fileId = getQueryParam(req, 'id').trim();
  try {
    await streamPublicDriveFile(fileId, req, res);
  } catch (err) {
    if (!res.headersSent) {
      const status = err instanceof PublicDriveError ? err.status : 500;
      sendJson(res, status, { error: err.message || 'Failed to stream public Drive file.' });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}
