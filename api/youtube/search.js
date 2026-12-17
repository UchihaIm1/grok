import { searchYouTube } from '../../server/youtube.mjs';

async function videosFor(request) {
  const url = new URL(request.url, 'http://localhost');
  const query = url.searchParams.get('q') || '';
  return searchYouTube(query);
}

export async function GET(request) {
  try {
    return Response.json({ videos: await videosFor(request) });
  } catch {
    return Response.json({ error: 'search failed' }, { status: 502 });
  }
}

export default async function handler(req, res) {
  try {
    const query = req.query?.q || new URL(req.url || '', 'http://localhost').searchParams.get('q') || '';
    const videos = await searchYouTube(query);
    res.statusCode = 200;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ videos }));
  } catch {
    res.statusCode = 502;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'search failed' }));
  }
}
