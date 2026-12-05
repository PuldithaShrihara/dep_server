class AppError extends Error {
    constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = null) {
        super(message);
        this.statusCode = statusCode;
        this.code = code;
        this.details = details;
        this.isOperational = true;
    }
}

/**
 * Centralized Express error handler.
 * Never leaks stack traces, database URIs, or internal details in production.
 */
function errorHandler(err, req, res, next) {
    if (res.headersSent) return next(err);

    const isProd = process.env.NODE_ENV === 'production';

    // Handle Multer upload errors
    if (err && err.name === 'MulterError') {
        if (err.code === 'LIMIT_FILE_SIZE') {
            return res.status(413).json({ message: 'Uploaded file exceeds the maximum allowed size' });
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
            return res.status(400).json({ message: 'Unexpected file field in upload request' });
        }
        return res.status(400).json({ message: 'File upload validation failed' });
    }

    // Handle invalid JSON payload
    if (err && err.type === 'entity.parse.failed') {
        return res.status(400).json({ message: 'Malformed JSON request body' });
    }

    if (err && err.type === 'entity.too.large') {
        return res.status(413).json({ message: 'Request payload exceeds maximum allowed size' });
    }

    // Handle Mongoose CastError (invalid ObjectId)
    if (err && err.name === 'CastError') {
        return res.status(400).json({ message: `Invalid value for ${err.path || 'identifier'}` });
    }

    // Handle Mongoose ValidationError
    if (err && err.name === 'ValidationError') {
        const messages = Object.values(err.errors || {}).map((e) => e.message);
        return res.status(400).json({
            message: messages[0] || 'Validation failed',
            errors: messages
        });
    }

    // Handle MongoDB duplicate key
    if (err && err.code === 11000) {
        const fields = Object.keys(err.keyPattern || {});
        const fieldLabel = fields.length ? fields.join(', ') : 'record';
        return res.status(409).json({ message: `Duplicate value already exists for ${fieldLabel}` });
    }

    // Handle known operational errors
    const statusCode = err?.statusCode || err?.status || 500;
    if (statusCode < 500) {
        return res.status(statusCode).json({
            message: err.message || 'Request failed',
            ...(err.code ? { code: err.code } : {}),
            ...(err.details ? { details: err.details } : {})
        });
    }

    // Log internal errors safely without dumping request secrets
    console.error(`[ERROR] ${req.method} ${req.originalUrl} -> ${statusCode}:`, err?.message || err);

    return res.status(500).json({
        message: isProd ? 'An unexpected server error occurred' : (err?.message || 'Internal server error')
    });
}

module.exports = { AppError, errorHandler };
