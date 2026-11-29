import { forward } from '@/lib/proxy';

const PIPELINE_URL = process.env.PIPELINE_API_URL;

export async function POST(req: Request) {
  const target = PIPELINE_URL ? `${PIPELINE_URL}/api/watchlist/notifications/test` : null;
  if (!target) {
    return Response.json({ ok: false, reason: 'PIPELINE_API_URL not configured' }, { status: 503 });
  }

  const auth = req.headers.get('authorization');
  return forward(target, { method: 'POST', headers: auth ? { Authorization: auth } : {} });
}
