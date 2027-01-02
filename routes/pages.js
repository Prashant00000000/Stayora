// Footer pages: Help, Safety, Contact, Hosting, Community, About, Careers, Newsroom, Privacy, Terms, Refund policy
// Sab ek hi template (views/pages/page.ejs) se chalte hain. Naya page = neeche PAGES mein ek entry.
// Is file ko app.js ke badlav ki zaroorat nahi: limiter, validation aur flash yahin hain.
const express = require("express");
const Joi = require("joi");
const ContactMessage = require("../Models/contact.js");
const pricing = require("../utils/pricing.js");
const { MAX_CHANGES } = require("../services/dateChange.js");
const { MAX_REVIEW_PHOTOS } = require("../utils/constants.js");
const { HOST_DUTIES } = require("../utils/duties.js");

// FAQ / Terms mein booking ke niyam code (utils/pricing.js) se aate hain, taaki page kabhi purana na ho
const R = pricing.RULES;
const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");
const pc = (r) => Math.round(r * 100) + "%";
const spanHours = (h) => (h % 24 === 0 ? `${h / 24} day${h === 24 ? "" : "s"}` : `${h} hours`);
const GST_TEXT = `GST depends on the nightly price: none below ${inr(R.GST_EXEMPT_BELOW)}, ${pc(R.GST_LOW)} up to ${inr(R.GST_THRESHOLD)}, and ${pc(R.GST_HIGH)} above that.`;
const REVIEWS_OPEN = process.env.REVIEW_POLICY === "open";
const router = express.Router();

// Public support email: set STAYORA_SUPPORT_EMAIL in the server settings (Vercel). Without it the pages point to the
// contact form instead of showing a made-up address.
const SUPPORT_EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(String(process.env.STAYORA_SUPPORT_EMAIL || "").trim()) ? String(process.env.STAYORA_SUPPORT_EMAIL).trim() : "";
const UPDATED = "9 December 2026";

// express-rate-limit install hai to use karo (contact form par spam rokne ke liye)
let rateLimit = /** @type {any} */ (null);
try { rateLimit = require("express-rate-limit"); } catch (e) { /* optional */ }
const contactLimiter = rateLimit
  ? rateLimit({
      windowMs: 15 * 60 * 1000, max: 5, standardHeaders: true, legacyHeaders: false,
      handler: (req, res) => {
        req.session.flash = { type: "error", msg: "Too many messages. Please try again in a few minutes." };
        res.redirect("/contact");
      }
    })
  : (req, res, next) => next();

const TOPICS = [
  ["support", "I need help with my account"],
  ["hosting", "Question about hosting"],
  ["report", "Report a problem or user"],
  ["feedback", "Feedback or idea"],
  ["other", "Something else"]
];

const PAGES = {
  // ---------------------------------------------------------------- HELP
  help: {
    title: "How can we help?", icon: "fa-circle-question", eyebrow: "Help Center",
    sub: "Search our answers, or pick a topic below.",
    blocks: [
      { type: "faq", search: true, cats: ["Bookings", "Cancellations", "Refunds", "Payments", "Property", "Hosts", "Check-in", "Account", "Technical", "Hosting", "Reviews", "Safety", "Other"], items: [
        // ---- Bookings
        { c: "Bookings", q: "How do I book a stay?", a: `Open a listing, pick your check-in and checkout dates and the number of guests. You see the full price before you pay: room charges, service fee and GST. Press Reserve and the dates are held for you for ${R.HOLD_MINUTES} minutes while you pay.` },
        { c: "Bookings", q: "Where is my ticket?", a: "Open My trips and choose your booking. Download the PDF e-ticket, or show the QR code or booking code to your host at check-in. The ticket is also attached to your confirmation email." },
        { c: "Bookings", q: "Can I change my dates?", a: `Yes, up to ${spanHours(R.FULL_REFUND_HOURS)} before check-in, when the new dates are free. If they cost more, you pay only the difference. If they cost less, the difference goes back to you. Open My trips, choose the booking and press Change dates. You keep your booking code and get a new e-ticket. You can do this up to ${MAX_CHANGES} times for one booking.` },
        { c: "Bookings", q: "What does the price include?", a: `The nightly price times the number of nights, a ${pc(R.SERVICE_FEE_RATE)} service fee, and GST. ${GST_TEXT}` },
        { c: "Bookings", q: "My booking is not working. What should I do?", a: "If the dates were just taken by someone else, the listing page shows similar places that are free on your dates. If the page shows an error, try again in a minute. If it still fails, open the booking (My trips) and press Get help with this booking, so our team sees all its details." },
        // ---- Cancellations
        { c: "Cancellations", q: "How can I cancel my booking?", a: `Open My trips, choose the booking and press Cancel booking. Before you confirm, the page shows exactly how much you will get back. ${pricing.cancellationPolicyText()}` },
        { c: "Cancellations", q: "How much do I get back if I cancel?", a: `${pricing.cancellationPolicyText()} The service fee is not refunded after the free period. If the host cancels, you get everything back.` },
        { c: "Cancellations", q: "The host cancelled my booking. What now?", a: "You get a full refund automatically. Track it on your Refunds page. If you need help finding another place, contact support from the booking page." },
        { c: "Cancellations", q: "I can't cancel my booking.", a: "A booking can be cancelled until check-in. After check-in, or after the stay, the Cancel button is not shown. If something went wrong during the stay, open the booking and press Get help with this booking." },
        // ---- Refunds
        { c: "Refunds", q: "Where is my refund?", a: "Open your Refunds page (from the menu). For every cancelled booking it shows the refund amount, the refund reference, and the latest status from our payment provider. Press My refund hasn't arrived to check the latest status straight away." },
        { c: "Refunds", q: "What do the refund statuses mean?", a: "Refund requested: we are sending it to the payment provider. Refund initiated: the provider accepted it and is sending it to your bank. Refund processed: the provider has sent the money back; your bank may take a little longer to show it. Refund failed: the provider could not complete it, and our team has been told and will fix it." },
        { c: "Refunds", q: "How long does a refund take?", a: "It depends on the payment provider and your bank. For real payments, our provider (Razorpay) says normal refunds usually reach your account in 5 to 7 working days after they are processed. Your Refunds page shows the exact status and reference number." },
        { c: "Refunds", q: "My refund hasn't arrived. What can I do?", a: "Open your Refunds page and press My refund hasn't arrived. We check the latest status with the payment provider. If it is late, you can raise a support request in one click; it already includes your booking and refund details." },
        { c: "Refunds", q: "Why does it say test mode?", a: "While Stayora runs in test mode, payments and refunds are simulated. No real money is charged or returned, and the page says so clearly." },
        // ---- Payments
        { c: "Payments", q: "How can I pay?", a: "By card, UPI, net banking or wallet. As soon as the payment goes through, your booking is confirmed and we email you the e-ticket." },
        { c: "Payments", q: "My payment failed.", a: "If the payment page says the payment could not be completed, no confirmed booking was created. You can try again while your dates are held. Stayora never asks for your OTP, card number or UPI PIN." },
        { c: "Payments", q: "Money was deducted but my booking is not confirmed.", a: "Sometimes the bank takes a few minutes to confirm the payment; the booking is confirmed automatically when it does. If it is still not confirmed, open Help & support and choose Money deducted but booking not confirmed. This is treated as urgent. Add the date, amount and a screenshot of the bank message (hide your card number)." },
        { c: "Payments", q: "Is it safe to pay outside the platform?", a: "No. Only pay on Stayora. Be careful with anyone who asks you to move a conversation or a payment away from Stayora." },
        // ---- Property
        { c: "Property", q: "The property is not as described.", a: "Take photos, then open the booking and press Get help with this booking. Choose Problem with the property. If you are staying there now, it is treated as urgent." },
        { c: "Property", q: "The property is unavailable after I booked it.", a: "Contact support straight away from the booking page and choose Problem with the property. Because your stay is soon or has started, our team handles it first and helps you get a refund or another place." },
        // ---- Hosts
        { c: "Hosts", q: "How can I contact my host?", a: "Before booking: open the stay and press Ask the host. After booking: open My trips, choose the booking and use the messages box on the booking page. It stays open until a little after your stay." },
        { c: "Hosts", q: "My host is not replying or behaving badly.", a: "Open the booking and press Get help with this booking, then choose Problem with the host. For anything unsafe, choose Safety concern; it goes to the top of our queue." },
        // ---- Check-in
        { c: "Check-in", q: "How do I check in?", a: `Show your booking code or the QR code from your e-ticket to the host. The host scans or types it in to check you in. If the place has a key box or a door code, you find it on your booking page from ${spanHours(R.HALF_REFUND_HOURS)} before check-in.` },
        { c: "Check-in", q: "Where is the exact address of my stay?", a: `Open My trips, choose your booking and go to Address and check-in. The address is there as soon as your booking is confirmed, and also in your emails and on your e-ticket. The door code, WiFi and how to get in appear in the same place ${spanHours(R.HALF_REFUND_HOURS)} before check-in. If your host hasn't added the address yet, we tell you when it is there. Sample stays have no real address.` },
        { c: "Check-in", q: "I can't check in.", a: "Open your booking and look at Address and check-in: how to get in, the door code and a phone number are there if the host added them. You can also message your host from the same page. If you can't reach them, open Help & support and choose Check-in or check-out problem. It is treated as urgent." },
        // ---- Account
        { c: "Account", q: "How do I create an account?", a: "Click Sign up in the top bar. Choose a username (3 to 30 letters, numbers or underscores), add your email, and set a password with at least 8 characters including a letter and a number." },
        { c: "Account", q: "I cannot access my account.", a: "On the login page press Forgot password. You can reset it by email, log in with a passkey, or use one of your recovery codes. If none of these work, contact us and choose Account or login." },
        { c: "Account", q: "How do I add a profile photo?", a: "Open your profile and press Add photo. JPG, PNG and WEBP work. Your photo shows on your reviews and on places you host. You can change or remove it there at any time." },
        { c: "Account", q: "How do I get notifications on my phone?", a: "Log in, open your profile and press Turn on under Alerts. You then hear about bookings, messages and refunds, also when Stayora is closed. On an iPhone, first add Stayora to your Home Screen and open it from there. You can turn it off in the same place, and it stops when you log out." },
        { c: "Account", q: "Can I plan a trip with friends?", a: "Yes. Open your Wishlist and choose Plan together. Make a list, send the invite link, and everyone who joins can add stays and vote." },
        { c: "Account", q: "How do I delete my account?", a: "Open your profile and choose Delete account. Upcoming trips, booked guests and unfinished refunds have to be closed first. The page shows what is deleted and what stays." },
        { c: "Account", q: "Is my password safe?", a: "Yes. Passwords are never saved as plain text. Each one is salted and hashed, so even we cannot read it." },
        { c: "Account", q: "Why do I need to verify my email?", a: "You need a verified email before you book or list a place, so we can send your tickets and receipts. We email you a link when you sign up. If you lost it, open your profile and press Send the email again." },
        // ---- Technical
        { c: "Technical", q: "A page is not loading or shows an error.", a: "Refresh the page (Ctrl + F5 on a computer). If it still fails, open Help & support, choose Technical problem, and add a screenshot of what you see." },
        { c: "Technical", q: "I am not getting emails from Stayora.", a: "Check your spam or promotions folder, and that the email on your profile is correct. Everything we email is also on the site: your bookings, refunds, support replies and the bell icon (notifications)." },
        // ---- Hosting
        { c: "Hosting", q: "How do I list my property?", a: "Verify your email, then open List your property. Add a title, description, photos, nightly price, location and country. The Stayora team checks every new listing; it goes live after an admin approves it, and you see its status on your Host dashboard." },
        { c: "Hosting", q: "Where do I write the address and the door code?", a: `Open your Host dashboard and press Address and check-in next to your listing. You write it once for all guests. Only a guest with a confirmed booking sees it: the address straight away, the door code, WiFi and how to get in from ${spanHours(R.HALF_REFUND_HOURS)} before check-in. Your listing page never shows it.` },
        { c: "Hosting", q: "My place is also on Airbnb or Booking.com. How do I avoid double bookings?", a: "Open your Host dashboard, press Calendar next to your listing and then Calendar sync. Paste the calendar link of the other site there: nights booked on that site are closed on Stayora, and we look again about every half hour. Then copy your Stayora calendar link and import it on the other site. The other sites decide how often they look, so a double booking is rare but still possible. If we notice one, we tell you." },
        { c: "Hosting", q: "Can I set house rules?", a: "Yes. Edit your listing and choose them under House rules, for example no smoking or quiet after 10 PM, and add your own words if you like. Guests see them on your listing, when they pay and on their booking page." },
        { c: "Hosting", q: "How do I see my bookings and earnings?", a: "Open your Host dashboard. It shows upcoming guests, your earnings month by month, occupancy, and lets you check guests in with their booking code. Press Calendar there to see all your bookings on one page and to block dates." },
        { c: "Hosting", q: "How do I get paid?", a: "Open your Host dashboard, choose Payouts and add your UPI ID or bank account. A stay is ready for payout the day after checkout. The Stayora team makes the transfer, and you get a message with its reference. Stays that were paid with the test checkout only get a test payout, without real money." },
        { c: "Hosting", q: "How do I reply to a review?", a: "Open your Host dashboard and go to Guest reviews, or open the review on your listing page, then press Reply. Everyone can read your reply, and the guest is told about it. You can change or remove it later." },
        { c: "Hosting", q: "Who can edit or delete my listing?", a: "Only you, as its owner. A listing with upcoming bookings cannot be deleted until those bookings are cancelled." },
        // ---- Reviews
        { c: "Reviews", q: "How do I leave a review?", a: REVIEWS_OPEN
          ? "Log in, open a listing and scroll to Guest reviews. Pick a star rating and write 10 to 500 characters. Quick chips can help you get started."
          : "After your stay (or once the host checks you in), open the listing and scroll to Guest reviews. Pick a star rating and write 10 to 500 characters. Only guests who stayed can review, so every review is real." },
        { c: "Reviews", q: "Can I add photos to my review?", a: `Yes, up to ${MAX_REVIEW_PHOTOS} photos of your stay (JPG, PNG or WEBP). Choose them in the review form, or press "Add photos" on your review later. Everyone can see them. Ask people first if they are in your photo. To take a photo out again, delete your review and write a new one.` },
        { c: "Reviews", q: "Can I delete someone else's review?", a: "No. Only the author of a review can delete it. Our team can remove reviews that break the rules." },
        // ---- Safety
        { c: "Safety", q: "I feel unsafe at the property.", a: "If you are in danger, call 112 first. Then open Help & support and choose Safety concern, or request a call. Safety problems are answered first." },
        { c: "Safety", q: "How do I report a listing or a review?", a: "Use Report this listing on the listing page, or the report link on a review. Our team checks every report." },
        // ---- Other
        { c: "Other", q: "How do I contact Stayora support?", a: "Open Help & support from the menu, the footer, or Get help with this booking on any booking page. Write to us, request a call in English or Hindi, and follow the conversation there. You also get an email and a notification when we reply." },
        { c: "Other", q: "When is support available?", a: "Our team replies to written requests every day; money and safety problems are answered first. If nobody is online, leave a message and we will reply as soon as we are back." }
      ]},
      { type: "cta", text: "Problem with a booking, payment or refund?", label: "Contact support", href: "/support/new" },
      { type: "cta", text: "Anything else?", label: "Contact us", href: "/contact" }
    ]
  },

  // -------------------------------------------------------------- SAFETY
  safety: {
    title: "Your safety comes first", icon: "fa-shield-halved", eyebrow: "Safety Information",
    sub: "How we protect your account, and what you can do to stay safe too.",
    blocks: [
      { type: "heading", h: "How Stayora protects you" },
      { type: "cards", items: [
        { icon: "fa-key", h: "Hashed passwords", p: "Passwords are salted and hashed. Nobody, including us, can read them." },
        { icon: "fa-cookie-bite", h: "Protected sessions", p: "Your login cookie is HTTP-only, so scripts running on a page cannot read it." },
        { icon: "fa-ban", h: "Request checks", p: "Requests coming from other websites are blocked, which stops forged form submissions." },
        { icon: "fa-gauge-high", h: "Rate limits", p: "Login, sign-up, review and contact forms limit repeated attempts to stop spam and guessing." },
        { icon: "fa-user-lock", h: "Owners only", p: "Only the owner of a listing can edit or delete it, and only an author can delete a review." },
        { icon: "fa-filter", h: "Validated input", p: "Every form is checked on the server, so bad or harmful data is rejected." }
      ]},
      { type: "heading", h: "Tips for guests" },
      { type: "steps", items: [
        { h: "Read the reviews", p: "Look at the average rating and read what recent guests wrote, not just the stars." },
        { h: "Check the details", p: "Compare the photos, location and description before you plan a trip." },
        { h: "Keep it on the platform", p: "Be wary of anyone who asks for payment or a conversation outside Stayora." }
      ]},
      { type: "heading", h: "Tips for hosts" },
      { type: "steps", items: [
        { h: "Be accurate", p: "Use real photos and describe your place honestly. It earns better reviews." },
        { h: "Protect your account", p: "Use a strong, unique password and log out on shared devices." },
        { h: "Report issues early", p: "If something feels wrong, tell us straight away through the Contact page." }
      ]},
      { type: "cta", text: "See something that doesn't look right?", label: "Report it", href: "/contact" }
    ]
  },

  // ------------------------------------------------------------- CONTACT
  contact: {
    title: "Contact us", icon: "fa-envelope", eyebrow: "We're here",
    sub: "Send us a message. We usually reply within 2 working days.",
    blocks: [
      { type: "cards", items: [
        SUPPORT_EMAIL ? { icon: "fa-headset", h: "General support", p: SUPPORT_EMAIL, href: "mailto:" + SUPPORT_EMAIL }
          : { icon: "fa-headset", h: "General support", p: "Use the form below. We usually reply within 2 working days.", href: "#pgContact" },
        { icon: "fa-house", h: "Hosting help", p: "Learn how to list your place.", href: "/hosting" },
        { icon: "fa-circle-question", h: "Quick answers", p: "Browse the Help Center.", href: "/help" }
      ]},
      { type: "contactForm" },
      { type: "section", id: "follow", h: "Follow us", p: ["Our social pages are coming soon. Until then, this form and email are the fastest ways to reach us."] }
    ]
  },

  // ------------------------------------------------------------- HOSTING
  hosting: {
    title: "Share your place. Earn from it.", icon: "fa-house-chimney", eyebrow: "Hosting Resources",
    sub: "List your property in minutes and welcome guests from everywhere.",
    blocks: [
      { type: "heading", h: "Start hosting in 4 steps" },
      { type: "steps", items: [
        { h: "Create your account", p: "Sign up for free. It takes under a minute." },
        { h: "Add your listing", p: "Add a title, description, a bright cover photo, price and location." },
        { h: "Go live", p: "Your listing appears for everyone straight away. You can edit it any time." },
        { h: "Collect reviews", p: "Guests leave star ratings and comments that help future guests choose you." }
      ]},
      { type: "calc" },
      { type: "heading", h: "Tips for a great listing" },
      { type: "cards", items: [
        { icon: "fa-camera", h: "Lead with a great photo", p: "A bright, sharp picture of your best room gets the most clicks." },
        { icon: "fa-pen", h: "Write a clear title", p: "Say what makes the place special in a few words." },
        { icon: "fa-key", h: "Make arriving easy", p: "Write the exact address, door code and WiFi once. Only guests with a confirmed booking see them." },
        { icon: "fa-list-check", h: "Say what matters to you", p: "Choose your house rules, so guests know them before they book." },
        { icon: "fa-indian-rupee-sign", h: "Price it fairly", p: "Check similar listings nearby and set a competitive nightly rate." },
        { icon: "fa-star", h: "Learn from reviews", p: "Read guest feedback and keep improving the stay." }
      ]},
      { type: "heading", h: "Your responsibilities as a host" },
      { type: "cards", items: HOST_DUTIES },
      { type: "cta", text: "Ready to host?", label: "List your property", href: "/listings/new" }
    ]
  },

  // ----------------------------------------------------------- COMMUNITY
  community: {
    title: "A community of hosts and travellers", icon: "fa-people-group", eyebrow: "Community",
    sub: "Good stays begin with good people. Here is how we all keep Stayora welcoming.",
    blocks: [
      { type: "heading", h: "Community guidelines" },
      { type: "cards", items: [
        { icon: "fa-handshake", h: "Be honest", p: "Share real experiences. Honest reviews help everyone decide." },
        { icon: "fa-heart", h: "Be kind", p: "Disagree politely. No hate, harassment or personal attacks." },
        { icon: "fa-pen-to-square", h: "Be specific", p: "Details such as cleanliness, location and the host's help are the most useful." },
        { icon: "fa-house-user", h: "Respect hosts and guests", p: "Treat every home, and every person, the way you would like to be treated." }
      ]},
      { type: "heading", h: "What's coming" },
      { type: "section", list: [
        "Host and guest discussion spaces for tips and stories",
        "Verified-stay badges on reviews"
      ]},
      { type: "cta", text: "Help others choose well", label: "Browse listings", href: "/listings" }
    ]
  },

  // --------------------------------------------------------------- ABOUT
  about: {
    title: "Find your place. Make memories.", icon: "fa-heart", eyebrow: "About Stayora",
    sub: "Stayora connects people who have a place to share with people who are looking for one.",
    blocks: [
      { type: "heading", h: "How it works" },
      { type: "steps", items: [
        { h: "Hosts list a place", p: "Anyone with an account can add a property with photos, price and location." },
        { h: "Guests explore", p: "Browse listings, read honest reviews and compare ratings at a glance." },
        { h: "Everyone shares feedback", p: "One review per guest keeps ratings fair and trustworthy." }
      ]},
      { type: "heading", h: "What we care about" },
      { type: "cards", items: [
        { icon: "fa-scale-balanced", h: "Fair ratings", p: "One review per guest per listing, and only from people with an account." },
        { icon: "fa-bolt", h: "Simple hosting", p: "Listing a place takes minutes, and you stay in control of it." },
        { icon: "fa-shield-halved", h: "Safety by design", p: "Protected accounts and careful handling of your information." }
      ]},
      { type: "heading", h: "Built with" },
      { type: "chips", items: ["Node.js", "Express", "MongoDB", "Mongoose", "EJS", "Passport", "Bootstrap"] },
      { type: "cta", text: "Ready to look around?", label: "Browse listings", href: "/listings" }
    ]
  },

  // ------------------------------------------------------------- CAREERS
  careers: {
    title: "Build Stayora with us", icon: "fa-briefcase", eyebrow: "Careers",
    sub: "We are a small team that cares about craft, honesty and learning fast.",
    blocks: [
      { type: "heading", h: "How we work" },
      { type: "cards", items: [
        { icon: "fa-seedling", h: "Always learning", p: "We pick up new skills by building real things." },
        { icon: "fa-magnifying-glass", h: "Quality matters", p: "We test, review and fix things properly before we ship." },
        { icon: "fa-comments", h: "Plain communication", p: "Clear writing, honest feedback, no jargon." }
      ]},
      { type: "heading", h: "Open roles" },
      { type: "empty", icon: "fa-inbox", h: "No open positions right now", p: "We are not hiring at the moment, but we like meeting curious people." },
      { type: "cta", text: "Tell us what you build", label: SUPPORT_EMAIL ? "Email us" : "Contact us", href: SUPPORT_EMAIL ? "mailto:" + SUPPORT_EMAIL + "?subject=Careers" : "/contact" }
    ]
  },

  // ---------------------------------------------------------------- NEWS
  news: {
    title: "What's new at Stayora", icon: "fa-newspaper", eyebrow: "Newsroom",
    sub: "Product updates from the team.",
    blocks: [
      { type: "timeline", items: [
        { date: "January 2027", tag: "Hosting", h: "One calendar with Airbnb and Booking.com", p: "Connect the calendar of another site, and nights booked there are closed on Stayora on their own. Your Stayora bookings can go to the other site the same way." },
        { date: "January 2027", tag: "Bookings", h: "The exact address and the door code", p: `Your booking page now shows the exact address as soon as you have paid, and the door code, WiFi and how to get in from ${spanHours(R.HALF_REFUND_HOURS)} before check-in. Hosts can also set house rules.` },
        { date: "January 2027", tag: "Hosting", h: "Your calendar and your earnings", p: "Hosts see every booking and blocked date of all their places in one calendar, and what they earned each month in a chart." },
        { date: "January 2027", tag: "Hosting", h: "Payouts", p: "Hosts can add a UPI ID or bank account and follow every payout, from a finished stay to the reference of the transfer." },
        { date: "January 2027", tag: "Wishlist", h: "Plan together", p: "Make a list, send friends the link, and add stays and vote together." },
        { date: "January 2027", tag: "Bookings", h: "New dates at another price", p: "Your new dates no longer have to cost the same. Pay only the difference, or get it back." },
        { date: "January 2027", tag: "Alerts", h: "Notifications on your phone", p: "Turn on alerts in your profile and hear about bookings, messages and refunds, also when Stayora is closed." },
        { date: "January 2027", tag: "Language", h: "More pages in Hindi", p: "Checkout, trips, your profile and the host pages are now in Hindi too. Change the language at the bottom of any page." },
        { date: "January 2027", tag: "Messages", h: "Ask the host", p: "Not sure yet? Ask the host a question before you book, with your dates if you like. The answer comes to your messages and by email." },
        { date: "December 2026", tag: "Map", h: "A map that is alive", p: "See where it is night right now, what the weather is like in any month and how far a stay is from home. Slide a budget, draw an area, or join several stays into one trip and send the link to friends." },
        { date: "December 2026", tag: "Search", h: "Search with your dates", p: "Pick your dates and see only the stays that are free, with the full price for your trip. You can also ask for a pool, WiFi and more, and type words in any order, like goa beach." },
        { date: "December 2026", tag: "Reviews", h: "Photos in reviews", p: `After a stay you can add up to ${MAX_REVIEW_PHOTOS} of your own photos to your review, also to one you posted earlier. Click a photo to see it large.` },
        { date: "December 2026", tag: "Bookings", h: "Change your dates", p: `Plans changed? Move a booking to other free dates, up to ${spanHours(R.FULL_REFUND_HOURS)} before check-in.` },
        { date: "December 2026", tag: "Reviews", h: "Hosts can reply", p: "Hosts can answer a review, and everyone can read the answer below it." },
        { date: "December 2026", tag: "Reviews", h: "A better way to read reviews", p: "Reviews now appear in a clean two-column grid. Long reviews fold with a Show more link, and you can load more without leaving the page." },
        { date: "December 2026", tag: "Accounts", h: "Accounts and ownership", p: "You can now sign up and log in. Only you can edit or delete your listings, and only you can delete your own reviews." },
        { date: "December 2026", tag: "Security", h: "Safer by default", p: "Hashed passwords, protected sessions, request checks and rate limits now guard the whole site." },
        { date: "December 2026", tag: "Help", h: "Help Center and info pages", p: "You can now find answers, safety tips, hosting guides and our policies right from the footer." }
      ]}
    ]
  },

  // ------------------------------------------------------------- PRIVACY
  privacy: {
    title: "Privacy Policy", icon: "fa-user-shield", eyebrow: "Legal", toc: true,
    sub: "What we collect, why we collect it, and how we look after it.",
    updated: "2 January 2027",
    blocks: [
      { type: "section", h: "What we collect", list: [
        "Account details: your username, email address, optional display name, optional profile photo and a hashed password. Your photo is shown on your reviews and on places you host.",
        "Your mobile number, if you add one. It is stored encrypted and only the last 4 digits are shown.",
        "Bookings: dates, guests, price and the booking code. For payments we keep the method, card brand and last 4 digits, never the full card number or CVV.",
        "If you host and add them: your UPI ID or bank account for payouts. They are stored encrypted, and pages show only the last digits. An admin sees them in full only while making a payout to you.",
        "If you host and connect a calendar of another site: its link (stored encrypted) and which nights are taken. We don't keep names or anything else from that calendar. Your own calendar link shows only which nights are taken.",
        "If you host and add them: the exact address of your place, how to get in, the door code, WiFi and a phone number. They are stored encrypted. Only a guest with a confirmed booking sees them, until the day of checkout. The address is also in that guest's emails and e-ticket.",
        "If you turn on notifications: the address your browser gives us for that device, stored encrypted. It is removed when you turn them off.",
        "Content you post: listings, photos, reviews and replies to reviews. People who join a shared wishlist see each other's names, and the stays and votes in it.",
        "A session cookie that keeps you logged in.",
        "Messages you send through the Contact page."
      ]},
      { type: "section", h: "How we use it", list: [
        "To run your account and show your listings and reviews.",
        "To process bookings, payments and refunds, and to send tickets and booking updates by email or SMS.",
        "To keep the site secure and stop spam or abuse.",
        "To reply when you contact us."
      ]},
      { type: "section", h: "What we do not do", list: [
        "We do not sell your personal data.",
        "We never store your password in plain text."
      ]},
      { type: "section", h: "Services we use", list: [
        "Payments are handled by our payment partner (Razorpay). Card details go to them, not to us.",
        "Emails and SMS are sent through email and SMS providers.",
        "Photos may be stored with an image host (Cloudinary).",
        "If you turn on notifications, they travel through your browser's own service (for example Google, Apple, Mozilla or Microsoft). The text is encrypted, so the service can't read it.",
        "To place listings on the map, the listing location is looked up with OpenStreetMap."
      ]},
      { type: "section", h: "Cookies", p: ["We use one essential cookie to keep you signed in. It is HTTP-only and expires after 14 days. We do not use advertising cookies."] },
      { type: "section", h: "Your choices", p: ["You can delete your own reviews and listings at any time.", "You can delete your account from your profile. Your personal details, listings, messages and support requests are removed. Booking and payment records stay, without your email address; if real money was paid, the invoice keeps your name. Reviews you wrote are shown as \"Deleted user\", without their photos. Security log entries are deleted after 180 days, and backup copies after about a week.", "To ask what we hold about you, contact us and we will help."] },
      { type: "section", h: "Changes", p: ["If this policy changes, we will update the date at the top of this page."] }
    ]
  },

  // ------------------------------------------------- CANCELLATION AND REFUND POLICY
  // Public (no login needed): payment providers check that it exists. Every number comes from utils/pricing.js RULES,
  // the same rules the cancel button and the refund code use, so this page can't drift from what really happens.
  "refund-policy": {
    title: "Cancellation and Refund Policy", icon: "fa-rotate-left", eyebrow: "Legal", toc: true,
    sub: "When you can cancel, how much comes back, and how long it takes.",
    updated: "2 January 2027",
    blocks: [
      { type: "section", h: "Summary", list: [
        `Cancel ${spanHours(R.FULL_REFUND_HOURS)} or more before check-in: full refund of everything you paid.`,
        `Cancel between ${spanHours(R.HALF_REFUND_HOURS)} and ${spanHours(R.FULL_REFUND_HOURS)} before check-in: ${pc(R.PARTIAL_REFUND_RATE)} of the room charges (nightly price plus GST) back. The service fee is not refunded.`,
        `Cancel less than ${spanHours(R.HALF_REFUND_HOURS)} before check-in: no refund.`,
        "If the host or Stayora cancels your booking: full refund, always.",
        `Check-in time is ${R.CHECKIN_HOUR_IST > 12 ? R.CHECKIN_HOUR_IST - 12 + " PM" : R.CHECKIN_HOUR_IST + " AM"} (India time) on your arrival date. The times above are counted back from that moment.`
      ]},
      { type: "section", h: "How to cancel", list: [
        "Log in, open My trips and choose the booking.",
        "Press Cancel booking. Before you confirm, the page shows exactly how much you will get back.",
        "A booking can be cancelled until check-in. After check-in, or after the stay, it can't be cancelled online. If something went wrong during your stay, open the booking and press Get help with this booking."
      ]},
      { type: "section", h: "Changing dates instead", list: [
        `Up to ${spanHours(R.FULL_REFUND_HOURS)} before check-in you can move a booking to other free dates, up to ${MAX_CHANGES} times.`,
        "If the new dates cost less, the difference is refunded. If they cost more, you pay only the difference, and your old dates stay booked until that payment has arrived.",
        "If you paid a difference but the new dates could not be booked any more, that payment is refunded in full."
      ]},
      { type: "section", h: "Full refunds we make automatically", list: [
        "The host cancels, or Stayora cancels the booking.",
        "Your payment arrived after someone else had already booked the same dates: the booking is cancelled and everything is refunded.",
        "You paid twice for the same booking: the extra payment is refunded in full.",
        "Money left your account but no booking was confirmed: the amount is refunded to you. If you don't see it back, contact us with your booking code."
      ]},
      { type: "section", h: "How the money comes back", list: [
        "Refunds go back to the same card, UPI account, bank account or wallet you paid with. We don't refund in cash or to another account.",
        "We send the refund to our payment partner, Razorpay, as soon as the booking is cancelled.",
        "Razorpay says normal refunds usually reach your account in 5 to 7 working days. The exact time depends on your bank.",
        "Your Refunds page shows the status of each refund: sent to the payment provider, processed, or needing attention. You also get an email when it changes."
      ]},
      { type: "section", h: "Coupons", list: [
        "If you used a coupon, the refund is worked out on what you actually paid. You never get back more than you paid."
      ]},
      { type: "section", h: "Problems with a refund", list: [
        "If a refund is late or failed, open your Refunds page and press My refund hasn't arrived. This asks the payment provider for the latest status.",
        "If it still isn't sorted, press Raise a support request on the same page. The booking and refund details are filled in for you.",
        "You can also reach us from the Contact page or the Help Center. Please include your booking code (it starts with STY-)."
      ]},
      { type: "section", h: "Changes", p: ["If this policy changes, we will update the date at the top of this page."] }
    ]
  },

  // --------------------------------------------------------------- TERMS
  terms: {
    title: "Terms of Service", icon: "fa-file-contract", eyebrow: "Legal", toc: true,
    sub: "The simple rules for using Stayora.",
    updated: UPDATED,
    blocks: [
      { type: "section", h: "Your account", list: [
        "Give accurate details and keep your password private.",
        "You are responsible for everything done through your account."
      ]},
      { type: "section", h: "Your content", list: [
        "Post only listings and reviews that are true and that you have the right to share.",
        "Do not post hateful, illegal, misleading or spam content.",
        "We may remove content that breaks these rules."
      ]},
      { type: "section", h: "Bookings and payments", list: [
        "The price you see before paying is the price you pay: room charges, service fee and GST.",
        `Dates are held for ${R.HOLD_MINUTES} minutes while you pay. If payment does not finish in time, the dates are released.`,
        `Cancellations: ${pricing.cancellationPolicyText()} The service fee is not refunded after the free period.`,
        "If the host cancels, or the dates are no longer available when your payment arrives, you get a full refund.",
        "Hosts must honour confirmed bookings and must not ask guests to pay outside Stayora."
      ]},
      { type: "section", h: "Reviews", list: [
        REVIEWS_OPEN ? "You can post one review per listing." : "Only guests who stayed can review, one review per listing.",
        "Reviews must reflect your own honest experience.",
        "Photos in a review must be your own and show the place you stayed in. Ask people before you post a photo of them.",
        "You may delete your own review at any time."
      ]},
      { type: "section", h: "Using the site", list: [
        "Do not try to break, overload or misuse the service.",
        "Do not attempt to access other people's accounts or data."
      ]},
      { type: "section", h: "Changes", p: ["We may update these terms as Stayora grows. The date at the top shows when they last changed."] }
    ]
  }
};

// ---- Contact form ---------------------------------------------------
const contactSchema = Joi.object({
  name: Joi.string().trim().min(2).max(80).required().messages({ "string.empty": "Please enter your name.", "string.min": "Name is too short.", "any.required": "Please enter your name." }),
  email: Joi.string().trim().email({ tlds: { allow: false } }).max(254).required().messages({ "string.email": "Please enter a valid email.", "string.empty": "Please enter your email.", "any.required": "Please enter your email." }),
  topic: Joi.string().valid(...TOPICS.map(t => t[0])).required().messages({ "any.only": "Please choose a topic.", "any.required": "Please choose a topic." }),
  message: Joi.string().trim().min(10).max(1000).required().messages({ "string.min": "Please write at least 10 characters.", "string.empty": "Please write a message.", "any.required": "Please write a message." }),
  website: Joi.string().allow("").max(200)   // honeypot: bots yahan likhte hain
}).options({ stripUnknown: true });

const renderPage = (res, slug, extra = {}) =>
  res.status(extra.status || 200).render("pages/page", Object.assign({ pageTitle: PAGES[slug].eyebrow === "Legal" || slug === "contact" ? PAGES[slug].title : PAGES[slug].eyebrow, share: { path: "/" + slug, title: `${PAGES[slug].title.replace(/\.$/, "")} · Stayora`, description: PAGES[slug].sub }, page: PAGES[slug], slug, TOPICS, form: null, formErrors: null }, extra));

Object.keys(PAGES).forEach((slug) => {
  router.get("/" + slug, (req, res) => renderPage(res, slug));
});

router.post("/contact", contactLimiter, async (req, res, next) => {
  try {
    const body = (req.body && typeof req.body === "object") ? req.body : {};
    const { value, error } = contactSchema.validate(body, { abortEarly: false });
    if (error) {
      const errs = {};
      error.details.forEach(d => { if (!errs[d.path[0]]) errs[d.path[0]] = d.message; });
      return renderPage(res, "contact", { status: 400, form: { name: String(body.name || "").slice(0, 80), email: String(body.email || "").slice(0, 254), topic: String(body.topic || ""), message: String(body.message || "").slice(0, 1000) }, formErrors: errs });
    }
    if (!value.website) {   // honeypot khaali ho to hi save karo
      await ContactMessage.create({ name: value.name, email: value.email, topic: value.topic, message: value.message });
    }
    req.session.flash = { type: "success", msg: "Thanks! Your message has been sent. We'll reply within 2 working days." };
    res.redirect("/contact");
  } catch (e) { next(e); }
});

module.exports = Object.assign(router, { slugs: Object.keys(PAGES) });