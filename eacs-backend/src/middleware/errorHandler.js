function notFound(req, res, next) {
  return res.status(404).json({
    success: false,
    message: `Resource not found: ${req.method} ${req.originalUrl}`,
  });
}

function errorHandler(err, req, res, next) {
  // 23505: unique_violation
  if (err.code === '23505') {
    return res.status(409).json({
      success: false,
      message: 'Conflict: duplicate resource or unique constraint violation',
      detail: err.detail,
    });
  }

  // 23503: foreign_key_violation
  if (err.code === '23503') {
    return res.status(400).json({
      success: false,
      message: 'Foreign key constraint violation',
      detail: err.detail,
    });
  }

  // 22P02: invalid_text_representation (e.g. malformed UUID)
  if (err.code === '22P02') {
    return res.status(400).json({
      success: false,
      message: 'Invalid input format (expected valid UUID or numeric identifier)',
      detail: err.message,
    });
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({
      success: false,
      message: 'Invalid or expired authentication token',
    });
  }

  const statusCode = err.statusCode || err.status || 500;
  return res.status(statusCode).json({
    success: false,
    message: err.message || 'Internal server error',
  });
}

module.exports = { notFound, errorHandler };
