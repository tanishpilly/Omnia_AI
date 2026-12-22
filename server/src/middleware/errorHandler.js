import multer from 'multer';
import { redactSecrets } from '../config/env.js';

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof multer.MulterError) {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the maximum allowed size.'
        : `Upload error: ${err.message}`;
    return res.status(400).json({
      error: {
        code: 'UPLOAD_ERROR',
        message,
      },
    });
  }

  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  const code = err?.code || (status === 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR');
  const message = redactSecrets(err?.message || 'An unexpected server error occurred.');

  if (process.env.NODE_ENV !== 'test' && status >= 500) {
    console.error('[OMNIA ERROR]', code, message);
  }

  return res.status(status).json({
    error: {
      code,
      message,
      ...(err?.providerId ? { providerId: err.providerId } : {}),
      ...(err?.model ? { model: err.model } : {}),
      ...(err?.details ? { details: err.details } : {}),
    },
  });
}

export function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Endpoint not found: ${req.method} ${req.originalUrl}`,
    },
  });
}
