const AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

function extractObject(html, marker) {
  const start = html.indexOf(marker);
  if (start < 0) return null;
  const brace = html.indexOf('{', start);
  if (brace < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = brace; i < html.length; i++) {
    const char = html[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(html.slice(brace, i + 1));
    }
  }
  return null;
}

function textOf(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) return node.runs.map((run) => run.text || '').join('');
  return '';
}

function collect(node, videos, seen) {
  if (!node || typeof node !== 'object' || videos.length >= 8) return;
  const video = node.videoRenderer;
  if (video?.videoId && /^[\w-]{11}$/.test(video.videoId) && !seen.has(video.videoId)) {
    const title = textOf(video.title).trim();
    if (title) {
      seen.add(video.videoId);
      const thumbs = video.thumbnail?.thumbnails;
      const thumbnail = Array.isArray(thumbs) && thumbs.length ? thumbs[thumbs.length - 1].url : '';
      videos.push({
        videoId: video.videoId,
        title,
        channel: textOf(video.ownerText).trim(),
        duration: textOf(video.lengthText).trim(),
        thumbnail: thumbnail || `https://i.ytimg.com/vi/${video.videoId}/mqdefault.jpg`,
      });
    }
  }
  if (Array.isArray(node)) {
    for (const item of node) collect(item, videos, seen);
    return;
  }
  for (const value of Object.values(node)) collect(value, videos, seen);
}

export async function searchYouTube(raw) {
  const query = String(raw || '').trim().slice(0, 120);
  if (!query) return [];
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&hl=ru&gl=RU`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': AGENT,
      'Accept-Language': 'ru,en;q=0.8',
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+123; SOCS=CAI',
    },
    redirect: 'follow',
  });
  if (!response.ok) throw new Error(`youtube ${response.status}`);
  const html = await response.text();
  const data = extractObject(html, 'ytInitialData');
  if (!data) throw new Error('youtube data missing');
  const videos = [];
  collect(data, videos, new Set());
  return videos;
}
