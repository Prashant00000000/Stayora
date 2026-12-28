// The guest adds photos to a review that is already posted (writing a new review with photos: app.js).
// Only the author, and never more than MAX_REVIEW_PHOTOS in all.
const express = require("express");
const mongoose = require("mongoose");
const { MAX_REVIEW_PHOTOS } = require("../utils/constants.js");
const { uploadReviewPhotos } = require("../utils/upload.js");
const { persistAll, removeStored } = require("../utils/storage.js");

module.exports = function ({ Listing, Review, wrapAsync, Expresserror, isLoggedIn, makeLimiter, wantsJson }) {
    const router = express.Router();
    const limiter = makeLimiter(10, 10 * 60 * 1000);
    const FULL = `A review can have at most ${MAX_REVIEW_PHOTOS} photos`;

    // Checked before any file is taken in: nobody else can store files here
    const ownReview = wrapAsync(async (req, res, next) => {
        const { id, reviewId } = req.params;
        const known = mongoose.isValidObjectId(id) && mongoose.isValidObjectId(reviewId) && await Listing.exists({ _id: id, reviews: reviewId });
        const review = known ? await Review.findById(reviewId).select("author photos").lean() : null;
        if (!review) throw new Expresserror("Review Not Found", 404);
        if (String(review.author) !== String(req.user._id)) throw new Expresserror("You can only add photos to your own review", 403);
        if ((review.photos || []).length >= MAX_REVIEW_PHOTOS) throw new Expresserror(FULL, 409);
        next();
    });

    router.post("/listings/:id/reviews/:reviewId/photos", isLoggedIn, limiter, ownReview, uploadReviewPhotos, wrapAsync(async (req, res) => {
        const { id, reviewId } = req.params, n = (req.files || []).length;
        if (!n) throw new Expresserror("Choose at least one photo.", 400);
        const photos = await persistAll(req.files);

        // Written only if all of them still fit, so two uploads at the same moment can't pass the maximum together
        let saved = false;
        try {
            saved = !!(await Review.updateOne({ _id: reviewId, author: req.user._id, [`photos.${MAX_REVIEW_PHOTOS - n}`]: { $exists: false } }, { $push: { photos: { $each: photos } } })).modifiedCount;
        } finally {
            if (!saved) await removeStored(photos);
        }
        if (!saved) throw new Expresserror(FULL, 409);

        const shown = parseInt(req.body.rl, 10);   // after "Show more reviews": open the page with as many again
        const to = `/listings/${id}?photos=${n}${shown > 0 && shown < 1000 ? "&rl=" + shown : ""}#rev-${reviewId}`;
        if (wantsJson(req)) return res.json({ ok: true, to });   // public/js/review-form.js
        res.redirect(to);
    }));

    return router;
};
