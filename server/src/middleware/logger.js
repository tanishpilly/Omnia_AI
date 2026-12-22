import { redactSecrets } from '../config/env.js';

export function requestLogger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - start;
    const safePath = redactSecrets(req.originalUrl || req.url);
    const entry = {
      time: new Date().toISOString(),
      method: req.method,
      path: safePath,
      status: res.statusCode,
      durationMs,
    };
    if (process.env.NODE_ENV !== 'test') {
      console.log(JSON.stringify(entry));
    }
  });
  next();
}
