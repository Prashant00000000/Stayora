// Wishlist: save / unsave listings, aur /wishlist page
const express = require("express");
const mongoose = require("mongoose");
const SharedList = require("../Models/sharedList.js");

module.exports = ({ isLoggedIn, wrapAsync, Expresserror, writeLimiter, setFlash, safePath, Listing, User, fetchCards }) => {
    const router = express.Router();
    const MAX = 200;

    const wantsJson = (req) => req.get("x-requested-with") === "fetch" || (req.get("accept") || "").includes("application/json");

    // Toggle: saved hai to hatao, nahi hai to jodo
    router.post("/wishlist/:id", isLoggedIn, writeLimiter, wrapAsync(async (req, res) => {
        const { id } = req.params;
        if (!mongoose.isValidObjectId(id)) throw new Expresserror("Listing Not Found", 404);
        if (!(await Listing.exists({ _id: id, approval: { $nin: ["pending", "rejected"] } }))) throw new Expresserror("Listing Not Found", 404);

        const already = await User.exists({ _id: req.user._id, wishlist: id });
        let wished, full = false;

        if (already) {
            await User.updateOne({ _id: req.user._id }, { $pull: { wishlist: id } });
            wished = false;
        } else {
            // atomic add + limit (parallel clicks mein bhi duplicate nahi banega)
            const r = await User.updateOne(
                { _id: req.user._id, [`wishlist.${MAX - 1}`]: { $exists: false } },
                { $addToSet: { wishlist: id } }
            );
            if (r.modifiedCount > 0) wished = true;
            // Kuch nahi juda: ya to list bhari hai, ya double-click mein dusri request ne pehle hi jod diya
            else if (await User.exists({ _id: req.user._id, wishlist: id })) wished = true;
            else { wished = false; full = true; }
        }

        const count = (await User.findById(req.user._id).select("wishlist").lean()).wishlist.length;

        if (wantsJson(req)) return res.status(full ? 409 : 200).json({ ok: !full, wished, count, message: full ? "Wishlist is full (max 200)" : undefined });

        setFlash(req, full ? "error" : "success", full ? "Wishlist is full (max 200)" : (wished ? "Saved to your wishlist" : "Removed from your wishlist"));
        res.redirect(safePath(typeof req.body.next === "string" ? req.body.next : "/wishlist"));
    }));

    router.get("/wishlist", isLoggedIn, wrapAsync(async (req, res) => {
        const u = await User.findById(req.user._id).select("wishlist").lean();
        const ids = (u.wishlist || []).slice().reverse().slice(0, 60);   // naye saved pehle
        const cards = ids.length ? await fetchCards({ _id: { $in: ids } }, { _id: -1 }, 0, 60) : [];
        const order = new Map(ids.map((x, i) => [String(x), i]));
        cards.sort((a, b) => order.get(String(a._id)) - order.get(String(b._id)));
        const lists = await SharedList.find({ members: req.user._id }).sort({ updatedAt: -1 }).limit(40).select("name members stays.listing owner").lean();
        res.render("listings/wishlist.ejs", { lists, pageTitle: "Wishlist", listings: cards, wishIds: ids.map(String), total: (u.wishlist || []).length });
    }));

    return router;
};