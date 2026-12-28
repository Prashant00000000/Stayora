// Photo upload (multer, disk). Sirf JPG/PNG/WEBP, max 3MB, max 5 photos.
// Dhyan: Render/Heroku ki free disk restart par saaf ho jati hai. Production mein Cloudinary/S3 use karna.
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const Expresserror = require("./ExpressError.js");
const { MAX_UPLOAD, MAX_REVIEW_PHOTOS } = require("./constants.js");

const UPLOAD_DIR = process.env.VERCEL ? "/tmp/uploads" : path.join(__dirname, "..", "public", "uploads");
try { fs.mkdirSync(UPLOAD_DIR, { recursive: true }); } catch (e) { console.warn("[upload] folder nahi bana:", e.message); }

const EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
const SAFE_PATH = /^\/uploads\/[a-f0-9]{32}\.(jpg|png|webp)$/;

const uploader = (files, fields) => multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => cb(null, UPLOAD_DIR),
        filename: (req, file, cb) => cb(null, crypto.randomBytes(16).toString("hex") + EXT[file.mimetype])
    }),
    limits: { fileSize: 3 * 1024 * 1024, files, fields, fieldSize: 20 * 1024 },
    fileFilter: (req, file, cb) => EXT[file.mimetype] ? cb(null, true) : cb(new Error("BAD_TYPE"))
});

// File ke andar ke asli bytes dekho (sirf naam/type par bharosa nahi)
const looksLikeImage = (file) => {
    try {
        const fd = fs.openSync(file.path, "r");
        const b = Buffer.alloc(12);
        fs.readSync(fd, b, 0, 12, 0);
        fs.closeSync(fd);
        if (file.mimetype === "image/jpeg") return b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
        if (file.mimetype === "image/png") return b.slice(0, 4).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47]));
        if (file.mimetype === "image/webp") return b.slice(0, 4).toString() === "RIFF" && b.slice(8, 12).toString() === "WEBP";
    } catch (e) { /* neeche false */ }
    return false;
};

const removeFiles = (files) => (files || []).forEach(f => { try { fs.unlinkSync(f.path); } catch (e) { /* ignore */ } });

// "/uploads/abc.jpg" jaise paths delete karo (sirf apna uploads folder, kuch aur nahi)
const removeUploaded = (paths) => (paths || []).forEach(p => {
    if (typeof p !== "string" || !SAFE_PATH.test(p)) return;
    try { fs.unlinkSync(path.join(UPLOAD_DIR, path.basename(p))); } catch (e) { /* ignore */ }
});

const uploadMany = (upload, max) => (req, res, next) => {
    upload.array("photos", max)(req, res, (err) => {
        if (err) {
            removeFiles(req.files);
            let msg = "Photo upload failed";
            if (err.code === "LIMIT_FILE_SIZE") msg = "Each photo must be 3 MB or smaller";
            else if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") msg = `You can upload at most ${max} photos at a time`;
            else if (err.message === "BAD_TYPE") msg = "Only JPG, PNG or WEBP photos are allowed";
            return next(new Expresserror(msg, 400));
        }
        if ((req.files || []).some(f => !looksLikeImage(f))) {
            removeFiles(req.files);
            return next(new Expresserror("One of the files is not a valid image", 400));
        }
        // The page says how many photos it sends (photoCount). If fewer arrive, say so: never save quietly without them.
        // 422 tells public/js/review-form.js to send the form once more the ordinary way.
        const sent = Number(req.body && req.body.photoCount) || 0, got = (req.files || []).length;
        if (sent > got) {
            console.error(`[upload] ${sent} photos sent, ${got} arrived`);
            removeFiles(req.files);
            return next(new Expresserror("Your photos did not reach us. Please try again.", 422));
        }
        next();
    });
};
const uploadPhotos = uploadMany(uploader(MAX_UPLOAD, 120), MAX_UPLOAD);                          // a listing
const uploadReviewPhotos = uploadMany(uploader(MAX_REVIEW_PHOTOS, 20), MAX_REVIEW_PHOTOS);     // a review

// One picture in a form: a support screenshot or a profile photo. Same checks as listing photos.
// A problem is left in req.uploadError, so the route can answer with a message on its own page.
const one = uploader(1, 20);
const uploadOne = (field, what) => (req, res, next) => {
    one.single(field)(req, res, (err) => {
        const files = req.file ? [req.file] : [];
        if (err) {
            removeFiles(files);
            req.uploadError = err.code === "LIMIT_FILE_SIZE" ? `The ${what} must be 3 MB or smaller.`
                : err.message === "BAD_TYPE" ? `Only JPG, PNG or WEBP ${what}s are allowed.` : `The ${what} could not be uploaded.`;
            return next();
        }
        if (req.file && !looksLikeImage(req.file)) { removeFiles(files); req.file = null; req.uploadError = "That file is not a valid image."; }
        next();
    });
};

const uploadScreenshot = uploadOne("screenshot", "screenshot"), uploadAvatar = uploadOne("photo", "photo");

module.exports = { uploadPhotos, uploadReviewPhotos, uploadScreenshot, uploadAvatar, removeFiles, removeUploaded, SAFE_PATH };