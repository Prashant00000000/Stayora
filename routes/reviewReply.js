// The host's public reply under a guest review: one per review, can be changed or removed.
// Only the owner of the listing writes it. An admin can remove one (rude or private details), not write one.
const express = require("express");
const mongoose = require("mongoose");
const Joi = require("joi");
const { notify } = require("../services/notify.js");
const { sendMail, templates } = require("../utils/mailer.js");
const { afterResponse } = require("../utils/afterResponse.js");

const replySchema = Joi.object({
    reply: Joi.string().trim().min(2).max(500).required()
        .messages({ "string.empty": "Write a reply first.", "any.required": "Write a reply first.", "string.min": "Write a reply first.", "string.max": "A reply can be at most 500 characters." })
});

module.exports = function ({ User, Listing, Review, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter, safePath }) {
    const router = express.Router();
    const limiter = makeLimiter(30, 10 * 60 * 1000);
    const baseUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
    const back = (req) => typeof req.body.next === "string" ? safePath(req.body.next) : `/listings/${req.params.id}#rev-${req.params.reviewId}`;

    // The listing, only when this review is really on it
    async function listingOf(req) {
        const { id, reviewId } = req.params;
        const l = mongoose.isValidObjectId(id) && mongoose.isValidObjectId(reviewId) ? await Listing.findOne({ _id: id, reviews: reviewId }).select("owner title").lean() : null;
        if (!l) throw new Expresserror("Review Not Found", 404);
        return l;
    }
    const isHost = (l, user) => !!l.owner && String(l.owner) === String(user._id);

    router.post("/listings/:id/reviews/:reviewId/reply", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await listingOf(req);
        if (!isHost(l, req.user)) throw new Expresserror("Only the host of this place can reply to its reviews", 403);
        const { error, value } = replySchema.validate(req.body, { stripUnknown: true });
        const text = error ? "" : value.reply.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
        if (error || !text) { setFlash(req, "error", error ? error.details[0].message : "Write a reply first."); return res.redirect(back(req)); }

        const _id = req.params.reviewId, now = new Date();
        const first = await Review.findOneAndUpdate({ _id, "reply.text": { $exists: false } }, { $set: { reply: { text, at: now } } }, { returnDocument: "after" }).lean();
        if (!first) await Review.updateOne({ _id, "reply.text": { $exists: true, $ne: text } }, { $set: { "reply.text": text, "reply.editedAt": now } });
        else if (first.author) {
            // The guest hears about it once: notify() makes one row per review, so editing or writing it again sends nothing
            const link = `/listings/${l._id}#rev-${_id}`;
            const fresh = await notify(first.author, "review-reply:" + _id, { kind: "listing", title: "The host replied to your review", body: `${l.title}: ${text}`, link }).catch(e => { console.error("[review reply]", e.message); return false; });
            const guest = fresh ? await User.findById(first.author).select("email emailVerified disabled").lean() : null;
            if (guest && guest.email && guest.emailVerified && !guest.disabled) await afterResponse("review reply email", () => sendMail({ to: guest.email, ...templates.reviewReply(l, text, baseUrl(req) + link) }));
        }
        setFlash(req, "success", first ? "Your reply is posted." : "Your reply is saved.");
        res.redirect(back(req));
    }));

    router.post("/listings/:id/reviews/:reviewId/reply/remove", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await listingOf(req);
        if (!isHost(l, req.user) && req.user.role !== "admin") throw new Expresserror("You don't have permission to do that", 403);
        await Review.updateOne({ _id: req.params.reviewId }, { $unset: { reply: 1 } });
        setFlash(req, "success", "The reply is removed.");
        res.redirect(back(req));
    }));

    return router;
};
