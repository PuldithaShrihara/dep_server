const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const { AppError } = require('./errorHandler');

const STORAGE_ROOT = process.env.UPLOAD_STORAGE_DIR
    ? path.resolve(process.env.UPLOAD_STORAGE_DIR)
    : path.resolve(__dirname, '..', 'uploads');

const STORAGE_PROVIDER = (process.env.STORAGE_PROVIDER || 'local').toLowerCase();

const ALLOWED_IMAGE_TYPES = {
    'image/jpeg': ['.jpg', '.jpeg'],
    'image/png': ['.png'],
    'image/webp': ['.webp'],
    'image/gif': ['.gif']
};

const ALLOWED_DOCUMENT_TYPES = {
    ...ALLOWED_IMAGE_TYPES,
    'application/pdf': ['.pdf'],
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
    'text/csv': ['.csv'],
    'text/plain': ['.txt']
};

/**
 * Inspect actual magic bytes of uploaded file to prevent MIME/extension spoofing.
 */
function validateFileMagicBytes(buffer, mimeType) {
    if (!buffer || buffer.length < 4) {
        return mimeType === 'text/plain' || mimeType === 'text/csv';
    }

    const hex4 = buffer.subarray(0, 4).toString('hex').toLowerCase();
    const hex8 = buffer.subarray(0, 8).toString('hex').toLowerCase();

    switch (mimeType) {
        case 'image/jpeg':
            return hex4.startsWith('ffd8ff');
        case 'image/png':
            return hex8 === '89504e470d0a1a0a';
        case 'image/gif':
            return buffer.subarray(0, 6).toString('ascii') === 'GIF87a' ||
                buffer.subarray(0, 6).toString('ascii') === 'GIF89a';
        case 'image/webp':
            return buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
                buffer.subarray(8, 12).toString('ascii') === 'WEBP';
        case 'application/pdf':
            return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
        case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
        case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
            // OOXML files are ZIP containers (PK\x03\x04)
            return hex4 === '504b0304';
        case 'text/csv':
        case 'text/plain': {
            // Reject null bytes / binary executables
            const sample = buffer.subarray(0, Math.min(buffer.length, 512));
            for (let i = 0; i < sample.length; i++) {
                if (sample[i] === 0) return false;
            }
            return true;
        }
        default:
            return false;
    }
}

function getSafeExtension(originalName, mimeType, allowMap) {
    const allowedExts = allowMap[mimeType];
    if (!allowedExts || !allowedExts.length) return null;
    const ext = path.extname(String(originalName || '')).toLowerCase();
    return allowedExts.includes(ext) ? ext : allowedExts[0];
}

function generateSafeFilename(ext) {
    return `${Date.now()}-${crypto.randomBytes(16).toString('hex')}${ext}`;
}

/**
 * Ensure resolved file path stays strictly inside STORAGE_ROOT (blocks path traversal).
 */
function resolveSafeStoragePath(subDir, filename) {
    const cleanSub = String(subDir || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
    const cleanFile = path.basename(String(filename || ''));
    const targetDir = path.resolve(STORAGE_ROOT, cleanSub);
    const targetPath = path.resolve(targetDir, cleanFile);
    if (!targetPath.startsWith(STORAGE_ROOT + path.sep) && targetPath !== STORAGE_ROOT) {
        throw new AppError('Invalid storage path', 400, 'INVALID_PATH');
    }
    return { targetDir, targetPath, relativePath: `${cleanSub}/${cleanFile}` };
}

/**
 * Create a memory-buffered Multer upload middleware paired with magic-byte validation
 * and safe disk persistence.
 */
function createSecureUpload({
    subDir = 'general',
    maxSizeBytes = 5 * 1024 * 1024,
    allowMap = ALLOWED_IMAGE_TYPES,
    fieldName = 'file',
    required = false
} = {}) {
    const upload = multer({
        storage: multer.memoryStorage(),
        limits: {
            fileSize: maxSizeBytes,
            files: 1
        },
        fileFilter(req, file, cb) {
            if (!allowMap[file.mimetype]) {
                return cb(new AppError(`Unsupported file type: ${file.mimetype}`, 400, 'INVALID_FILE_TYPE'));
            }
            cb(null, true);
        }
    });

    return [
        upload.single(fieldName),
        (req, res, next) => {
            try {
                if (!req.file) {
                    if (required) {
                        return next(new AppError(`File field "${fieldName}" is required`, 400, 'FILE_REQUIRED'));
                    }
                    return next();
                }

                if (!validateFileMagicBytes(req.file.buffer, req.file.mimetype)) {
                    return next(new AppError('File content does not match its declared file type', 400, 'INVALID_FILE_CONTENT'));
                }

                const ext = getSafeExtension(req.file.originalname, req.file.mimetype, allowMap);
                if (!ext) {
                    return next(new AppError('Unsupported file extension', 400, 'INVALID_FILE_EXTENSION'));
                }

                const storedName = generateSafeFilename(ext);
                const { targetDir, targetPath, relativePath } = resolveSafeStoragePath(subDir, storedName);
                fs.mkdirSync(targetDir, { recursive: true });
                fs.writeFileSync(targetPath, req.file.buffer);

                req.savedFile = {
                    originalName: path.basename(req.file.originalname || storedName),
                    storedName,
                    mimeType: req.file.mimetype,
                    size: req.file.size,
                    subDir,
                    relativePath,
                    absolutePath: targetPath,
                    publicUrl: `/uploads/${relativePath}`,
                    storageProvider: STORAGE_PROVIDER
                };

                next();
            } catch (err) {
                next(err);
            }
        }
    ];
}

function safeDeleteStoredFile(relativePath) {
    if (!relativePath) return false;
    try {
        const cleaned = String(relativePath).replace(/^\/+uploads\/+/, '').replace(/^\/+/, '');
        const full = path.resolve(STORAGE_ROOT, cleaned);
        if (!full.startsWith(STORAGE_ROOT + path.sep)) return false;
        if (fs.existsSync(full)) {
            fs.unlinkSync(full);
            return true;
        }
        return false;
    } catch {
        return false;
    }
}

function getStorageHealthInfo() {
    const isExternalConfigured =
        (STORAGE_PROVIDER === 's3' && Boolean(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY_ID)) ||
        (STORAGE_PROVIDER === 'cloudinary' && Boolean(process.env.CLOUDINARY_URL));

    return {
        provider: STORAGE_PROVIDER,
        localStorageDir: STORAGE_ROOT,
        externalStorageConfigured: isExternalConfigured,
        note: STORAGE_PROVIDER === 'local'
            ? 'Using local filesystem storage. For Render production, mount a Render Persistent Disk at UPLOAD_STORAGE_DIR or configure S3/Cloudinary.'
            : isExternalConfigured
                ? `External storage (${STORAGE_PROVIDER}) configured.`
                : `STORAGE_PROVIDER=${STORAGE_PROVIDER} selected but credentials are missing; falling back to local disk.`
    };
}

module.exports = {
    STORAGE_ROOT,
    ALLOWED_IMAGE_TYPES,
    ALLOWED_DOCUMENT_TYPES,
    validateFileMagicBytes,
    generateSafeFilename,
    resolveSafeStoragePath,
    createSecureUpload,
    safeDeleteStoredFile,
    getStorageHealthInfo
};
