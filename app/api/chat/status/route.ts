import { NextResponse } from 'next/server';

// Read process configuration per request, never a build-time prerendered snapshot.
export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Read-only diagnostic for test deployments. It never initializes or calls a
 * provider, RAG, Supabase, embeddings, sync, or any user-message processing.
 */
export async function GET() {
  const mode = process.env.NAURYZ_CHAT_MODE === 'mock' ? 'mock' : 'disabled';
  return NextResponse.json(
    { mode, providersInvoked: false },
    { headers: { 'Cache-Control': 'private, no-store, max-age=0', 'CDN-Cache-Control': 'no-store', 'Vercel-CDN-Cache-Control': 'no-store', 'X-Nauryz-Chat-Mode': mode } },
  );
}
