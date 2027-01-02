// Shared wishlists: make a list, send the invite link, everybody adds stays and votes for the ones they like.
// Only members see a list (others get "not found"). The invite page shows the name of the list and who made it, no more.
const express = require("express");
const mongoose = require("mongoose");
const SharedList = require("../Models/sharedList.js");
const { randomToken } = require("../utils/crypto.js");
const { notify } = require("../services/notify.js");

const { MAX } = SharedList;

module.exports = function ({ Listing, User, wrapAsync, Expresserror, isLoggedIn, setFlash, makeLimiter, fetchCards }) {
    const router = express.Router();
    const limiter = makeLimiter(60, 60 * 1000);
    const same = (a, b) => String(a) === String(b);
    const nameOf = (u) => (u && (u.name || u.username)) || "Deleted user";
    const cleanName = (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 60) : "");
    const newToken = () => randomToken(16);
    const notFound = () => new Expresserror("List Not Found", 404);

    async function mine(req) {
        const l = mongoose.isValidObjectId(req.params.id) && await SharedList.findOne({ _id: req.params.id, members: req.user._id }).lean();
        if (!l) throw notFound();
        return l;
    }
    const ownerOnly = (req, l) => { if (!same(l.owner, req.user._id)) throw new Expresserror("Only the person who made this list can do that", 403); };

    router.post("/lists", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const name = cleanName(req.body.name), uid = req.user._id;
        if (!name) { setFlash(req, "error", "Give your list a name."); return res.redirect("/wishlist#together"); }
        if (await SharedList.countDocuments({ owner: uid }) >= MAX.LISTS) { setFlash(req, "error", `You can have at most ${MAX.LISTS} shared lists. Delete one first.`); return res.redirect("/wishlist#together"); }
        let stays = [];
        if (req.body.copy) {
            const u = await User.findById(uid).select("wishlist").lean();
            stays = (u.wishlist || []).slice(-MAX.STAYS).map(listing => ({ listing, by: uid, votes: [] }));
        }
        const l = await SharedList.create({ name, owner: uid, members: [uid], stays, token: newToken() });
        setFlash(req, "success", "Your shared list is ready. Send the invite link to your friends.");
        res.redirect(`/lists/${l._id}`);
    }));

    // Invite link
    async function invited(req) {
        const l = /^[a-f0-9]{32}$/.test(req.params.token) && await SharedList.findOne({ token: req.params.token }).lean();
        if (!l) throw new Expresserror("This invite link doesn't work any more. Ask your friend for a new one.", 404);
        return l;
    }
    router.get("/lists/join/:token", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await invited(req);
        if (l.members.some(m => same(m, req.user._id))) return res.redirect(`/lists/${l._id}`);
        const owner = await User.findById(l.owner).select("name username avatar").lean();
        res.set("Cache-Control", "no-store").render("listings/list-join.ejs", { pageTitle: "Join a shared list", noindex: true, list: l, owner: owner || {}, ownerName: nameOf(owner), full: l.members.length >= MAX.MEMBERS });
    }));
    router.post("/lists/join/:token", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await invited(req), uid = req.user._id;
        // One query decides: still this link, not in yet, and a free place
        const r = await SharedList.updateOne({ _id: l._id, token: l.token, members: { $ne: uid }, [`members.${MAX.MEMBERS - 1}`]: { $exists: false } }, { $push: { members: uid } });
        if (!r.modifiedCount && !(await SharedList.exists({ _id: l._id, members: uid }))) { setFlash(req, "error", `This list is full (${MAX.MEMBERS} people).`); return res.redirect("/wishlist"); }
        if (r.modifiedCount) await notify(l.owner, `list-join:${l._id}:${uid}`, { kind: "account", title: "A friend joined your list", body: `${nameOf(req.user)} can now add stays to "${l.name}".`, link: `/lists/${l._id}` });
        res.redirect(`/lists/${l._id}`);
    }));

    router.get("/lists/:id", isLoggedIn, wrapAsync(async (req, res) => {
        const l = await mine(req), ids = l.stays.map(s => s.listing);
        const me = await User.findById(req.user._id).select("wishlist").lean();
        const inList = new Set(ids.map(String)), saved = (me.wishlist || []).filter(x => !inList.has(String(x))).slice(-24).reverse();
        const [people, cards, more] = await Promise.all([
            User.find({ _id: { $in: l.members } }).select("name username avatar").lean(),
            ids.length ? fetchCards({ _id: { $in: ids } }, { _id: -1 }, 0, MAX.STAYS) : [],
            saved.length ? Listing.find({ _id: { $in: saved }, approval: { $nin: ["pending", "rejected"] } }).select("title location image images").lean() : []
        ]);
        const byId = new Map(people.map(p => [String(p._id), p])), at = new Map(l.stays.map((s, i) => [String(s.listing), { ...s, i }]));
        for (const c of cards) {
            const s = at.get(String(c._id));
            c.votes = s.votes.length; c.voted = s.votes.some(v => same(v, req.user._id)); c.voters = s.votes.map(v => nameOf(byId.get(String(v)))).join(", ");
            c.by = nameOf(byId.get(String(s.by))); c.canRemove = same(s.by, req.user._id) || same(l.owner, req.user._id); c.i = s.i;
        }
        cards.sort((a, b) => b.votes - a.votes || b.i - a.i);      // most votes first, then the newest
        const isOwner = same(l.owner, req.user._id), base = (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
        res.render("listings/shared-list.ejs", {
            pageTitle: l.name, list: l, isOwner, invite: `${base}/lists/join/${l.token}`, listings: cards, more, wishIds: (me.wishlist || []).map(String),
            people: l.members.map(m => byId.get(String(m))).filter(Boolean).map(p => ({ id: String(p._id), name: nameOf(p), user: p, owner: same(p._id, l.owner), me: same(p._id, req.user._id) }))
        });
    }));

    router.post("/lists/:id/add", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await mine(req), id = typeof req.body.listing === "string" ? req.body.listing : "";
        if (!mongoose.isValidObjectId(id) || !(await Listing.exists({ _id: id, approval: { $nin: ["pending", "rejected"] } }))) throw new Expresserror("Listing Not Found", 404);
        const r = await SharedList.updateOne({ _id: l._id, members: req.user._id, "stays.listing": { $ne: id }, [`stays.${MAX.STAYS - 1}`]: { $exists: false } }, { $push: { stays: { listing: id, by: req.user._id, votes: [] } } });
        if (!r.modifiedCount && l.stays.length >= MAX.STAYS) setFlash(req, "error", `This list is full (${MAX.STAYS} stays).`);
        res.redirect(`/lists/${l._id}`);
    }));

    const stayId = (req) => { if (!mongoose.isValidObjectId(req.params.stay)) throw notFound(); return new mongoose.Types.ObjectId(req.params.stay); };
    router.post("/lists/:id/stays/:stay/vote", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await mine(req), stay = stayId(req), uid = req.user._id;
        const s = l.stays.find(x => same(x.listing, stay)); if (!s) throw notFound();
        const on = !s.votes.some(v => same(v, uid));
        await SharedList.updateOne({ _id: l._id, members: uid, "stays.listing": stay }, on ? { $addToSet: { "stays.$.votes": uid } } : { $pull: { "stays.$.votes": uid } });
        res.redirect(`/lists/${l._id}#s${stay}`);
    }));
    router.post("/lists/:id/stays/:stay/remove", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await mine(req), stay = stayId(req), s = l.stays.find(x => same(x.listing, stay));
        if (s && !same(s.by, req.user._id) && !same(l.owner, req.user._id)) throw new Expresserror("Only the person who added this stay, or the owner of the list, can remove it", 403);
        await SharedList.updateOne({ _id: l._id }, { $pull: { stays: { listing: stay } } });
        res.redirect(`/lists/${l._id}`);
    }));

    router.post("/lists/:id/link", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await mine(req); ownerOnly(req, l);
        await SharedList.updateOne({ _id: l._id }, { $set: { token: newToken() } });
        setFlash(req, "success", "New invite link made. The old link doesn't work any more.");
        res.redirect(`/lists/${l._id}`);
    }));
    // Leave, or (owner) take somebody out. The link changes then, so that person can't come straight back.
    router.post("/lists/:id/members/:user/remove", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await mine(req), who = req.params.user, self = same(who, req.user._id);
        if (!mongoose.isValidObjectId(who) || !l.members.some(m => same(m, who))) throw notFound();
        if (!self) ownerOnly(req, l);
        if (same(who, l.owner)) throw new Expresserror("You made this list. Delete it instead of leaving it.", 400);
        await SharedList.updateOne({ _id: l._id }, { $pull: { members: who, "stays.$[].votes": who }, ...(self ? {} : { $set: { token: newToken() } }) });
        setFlash(req, "success", self ? `You left "${l.name}".` : "Removed. The invite link was changed too.");
        res.redirect(self ? "/wishlist#together" : `/lists/${l._id}`);
    }));
    router.post("/lists/:id/delete", isLoggedIn, limiter, wrapAsync(async (req, res) => {
        const l = await mine(req); ownerOnly(req, l);
        await SharedList.deleteOne({ _id: l._id });
        setFlash(req, "success", `"${l.name}" was deleted.`);
        res.redirect("/wishlist#together");
    }));

    return router;
};
