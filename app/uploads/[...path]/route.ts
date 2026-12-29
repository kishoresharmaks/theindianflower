import { NextRequest, NextResponse } from 'next/server';
import { readFile, stat } from 'fs/promises';
import path from 'path';

export const dynamic = 'force-dynamic';

const MIME_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
};

export async function GET(
  request: NextRequest,
  { params }: { params: { path: string[] } }
) {
  try {
    const segments = params.path;
    if (!segments || segments.length === 0) {
      return new NextResponse('File not found', { status: 404 });
    }

    // Decode URI safely and block path traversal while preserving exact filenames (including Unicode)
    const safeSegments: string[] = [];
    for (const raw of segments) {
      let decoded = raw;
      try {
        decoded = decodeURIComponent(raw);
      } catch {
        decoded = raw;
      }
      if (!decoded || decoded === '..' || decoded === '.' || decoded.includes('/') || decoded.includes('\\') || decoded.includes('\0')) {
        return new NextResponse('Forbidden', { status: 403 });
      }
      safeSegments.push(decoded);
    }

    // Check candidate local paths in order:
    // 1. public/uploads/...
    // 2. public/wp-content/uploads/... (exact mirrored WordPress uploads)
    // 3. uploads/... (standalone fallback)
    const candidateRoots = [
      path.resolve(process.cwd(), 'public', 'uploads'),
      path.resolve(process.cwd(), 'public', 'wp-content', 'uploads'),
      path.resolve(process.cwd(), 'uploads'),
    ];

    let filePath: string | null = null;
    for (const root of candidateRoots) {
      const exact = path.resolve(root, ...safeSegments);
      if (!exact.startsWith(root + path.sep)) continue;
      try {
        await stat(exact);
        filePath = exact;
        break;
      } catch {
        const webp = exact.replace(/\.(png|jpe?g)$/i, '.webp');
        if (webp !== exact) {
          try {
            await stat(webp);
            filePath = webp;
            break;
          } catch {}
        }
      }
    }

    if (!filePath) {
      // Fallback: fetch from live WordPress /wp-content/uploads/ if missing locally
      const encodedPath = safeSegments.map((s) => encodeURIComponent(s)).join('/');
      for (const remoteUrl of [
        `https://theindianflowers.com/wp-content/uploads/${encodedPath}`,
        `https://theindianflowers.com/uploads/${encodedPath}`,
      ]) {
        try {
          const remoteRes = await fetch(remoteUrl);
          if (remoteRes.ok) {
            const arrayBuffer = await remoteRes.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);
            const ext = path.extname(safeSegments[safeSegments.length - 1]).toLowerCase();
            const contentType = MIME_TYPES[ext] || remoteRes.headers.get('content-type') || 'application/octet-stream';
            return new NextResponse(buffer, {
              status: 200,
              headers: {
                'Content-Type': contentType,
                'Cache-Control': 'public, max-age=31536000, immutable',
              },
            });
          }
        } catch {}
      }
      return new NextResponse('File not found', { status: 404 });
    }

    const fileBuffer = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    return new NextResponse(fileBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    });
  } catch (error: any) {
    console.error('Error serving uploaded file:', error);
    return new NextResponse('Error serving file', { status: 500 });
  }
}
