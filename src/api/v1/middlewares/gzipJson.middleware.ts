import { NextFunction, Request, Response } from 'express';
import zlib from 'zlib';

const MIN_COMPRESS_BYTES = 1024;

/**
 * Lightweight zero-dependency Gzip compression middleware for JSON responses >= 1 KB.
 * Significantly cuts bandwidth & latency for list endpoints over Render/Aiven networks.
 */
export function gzipJsonMiddleware(req: Request, res: Response, next: NextFunction): void {
  const acceptEncoding = String(req.headers['accept-encoding'] ?? '');
  if (!acceptEncoding.includes('gzip')) {
    next();
    return;
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    const jsonStr = JSON.stringify(body);
    if (!jsonStr || Buffer.byteLength(jsonStr, 'utf8') < MIN_COMPRESS_BYTES) {
      return originalJson(body);
    }

    zlib.gzip(Buffer.from(jsonStr, 'utf8'), (err, compressed) => {
      if (err || res.headersSent) {
        if (!res.headersSent) {
          originalJson(body);
        }
        return;
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Length', String(compressed.length));
      res.end(compressed);
    });

    return res;
  }) as Response['json'];

  next();
}
