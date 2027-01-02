// Removes one listing with everything that hangs on it (reviews, wishlists, calendar, check-in details, unpaid holds). Used by the
// "Delete listing" button (app.js) and by account deletion. The caller first makes sure no paid booking is coming up.
// Returns the photo links (the listing's own and those in its reviews), so the caller can delete the files.
const Listing = require("../Models/listing.js");
const Review = require("../Models/reviews.js");
const User = require("../Models/user.js");
const Booking = require("../Models/booking.js");
const SharedList = require("../Models/sharedList.js");
const BookingNight = require("../Models/bookingNight.js");
const coupons = require("./coupons.js");
const stayGuide = require("./stayGuide.js");
const calendarSync = require("./calendarSync.js");
const { photosOf } = require("../utils/photos.js");

async function deleteListing(id) {
    const listing = await Listing.findByIdAndDelete(id);
    if (!listing) return null;
    const guestPhotos = await Review.distinct("photos", { _id: { $in: listing.reviews } });
    await Review.deleteMany({ _id: { $in: listing.reviews } });
    await User.updateMany({ wishlist: listing._id }, { $pull: { wishlist: listing._id } });
    await SharedList.updateMany({ "stays.listing": listing._id }, { $pull: { stays: { listing: listing._id } } });
    await calendarSync.remove(listing._id);
    await BookingNight.deleteMany({ listing: listing._id });
    await stayGuide.remove(listing._id);
    await Booking.updateMany({ listing: listing._id, status: "pending_payment" }, { status: "cancelled" });
    await coupons.releaseFor({ listing: listing._id });
    return photosOf(listing).map(p => p.url).concat(guestPhotos);
}

module.exports = { deleteListing };
