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

    const uploadsRoot = path.resolve(process.cwd(), 'public', 'wp-content', 'uploads');
    const filePath = path.resolve(uploadsRoot, ...safeSegments);
    if (!filePath.startsWith(uploadsRoot + path.sep)) {
      return new NextResponse('Forbidden', { status: 403 });
    }

    try {
      await stat(filePath);
    } catch {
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
    console.error('Error serving wp-content file:', error);
    return new NextResponse('Error serving file', { status: 500 });
  }
}
