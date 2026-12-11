// Footer pages: Help, Safety, Contact, Hosting, Community, About, Careers, Newsroom, Privacy, Terms
// Sab ek hi template (views/pages/page.ejs) se chalte hain. Naya page = neeche PAGES mein ek entry.
// Is file ko app.js ke badlav ki zaroorat nahi: limiter, validation aur flash yahin hain.
const express = require("express");
const Joi = require("joi");
const ContactMessage = require("../Models/contact.js");
const pricing = require("../utils/pricing.js");
const { HOST_DUTIES } = require("../utils/duties.js");

// FAQ / Terms mein booking ke niyam code (utils/pricing.js) se aate hain, taaki page kabhi purana na ho
const R = pricing.RULES;
const inr = (n) => "₹" + Number(n).toLocaleString("en-IN");
const pc = (r) => Math.round(r * 100) + "%";
const GST_TEXT = `GST depends on the nightly price: none below ${inr(R.GST_EXEMPT_BELOW)}, ${pc(R.GST_LOW)} up to ${inr(R.GST_THRESHOLD)}, and ${pc(R.GST_HIGH)} above that.`;
const REVIEWS_OPEN = process.env.REVIEW_POLICY === "open";
const router = express.Router();

const SUPPORT_EMAIL = "support@stayora.example";   // <-- apna asli email yahan daalo
const UPDATED = "9 December 2026";
const DEMO_NOTE = "Stayora is a learning project built to practise full-stack development. This page explains how the app works and is not a legal contract.";

// express-rate-limit install hai to use karo (contact form par spam rokne ke liye)
let rateLimit = null;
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
      { type: "faq", search: true, cats: ["Account", "Bookings", "Hosting", "Reviews", "Safety"], items: [
        { c: "Account", q: "How do I create an account?", a: "Click Sign up in the top bar. Choose a username (3 to 30 letters, numbers or underscores), add your email, and set a password with at least 8 characters including a letter and a number." },
        { c: "Account", q: "I forgot my password. What can I do?", a: "Click Log in, then Forgot password, and enter your email. We send you a reset link that works for one hour. After you set a new password, you are logged out on every other device." },
        { c: "Account", q: "Is my password safe?", a: "Yes. Passwords are never saved as plain text. Each one is salted and hashed, so even we cannot read it." },
        { c: "Account", q: "Why do I need to verify my email?", a: "You need a verified email before you book or list a place, so we can send your tickets and receipts. We email you a link when you sign up. If you lost it, open your profile and press Send the email again." },
        { c: "Account", q: "How do I log out?", a: "Use the Log out button in the account strip near the top of any page. On a shared computer, always log out when you finish." },
        { c: "Bookings", q: "How do I book a stay?", a: `Open a listing, pick your check-in and checkout dates and the number of guests. You see the full price before you pay: room charges, service fee and GST. Press Reserve and the dates are held for you for ${R.HOLD_MINUTES} minutes while you pay.` },
        { c: "Bookings", q: "How can I pay?", a: "By card, UPI, net banking or wallet. As soon as the payment goes through, your booking is confirmed and we email you the e-ticket." },
        { c: "Bookings", q: "Where is my ticket?", a: "Open Trips and choose your booking. Download the PDF e-ticket, or show the QR code or booking code to your host at check-in. The ticket is also attached to your confirmation email." },
        { c: "Bookings", q: "What does the price include?", a: `The nightly price times the number of nights, a ${pc(R.SERVICE_FEE_RATE)} service fee, and GST. ${GST_TEXT}` },
        { c: "Bookings", q: "Can I cancel?", a: `Yes, from your booking page. ${pricing.cancellationPolicyText()} The service fee is not refunded after the free period. If the host cancels, you get everything back.` },
        { c: "Hosting", q: "How do I list my property?", a: "Verify your email, then open List Your Property. Add a title, description, photos, nightly price, location and country. Your listing goes live as soon as you save." },
        { c: "Hosting", q: "How do I see my bookings and earnings?", a: "Open your Host dashboard. It shows upcoming guests, your earnings, occupancy, and lets you block dates or check guests in with their booking code." },
        { c: "Hosting", q: "Who can edit or delete my listing?", a: "Only you, as its owner. Guests can view and book it, but they cannot change it. A listing with upcoming bookings cannot be deleted until those bookings are cancelled." },
        { c: "Hosting", q: "What happens to reviews if I delete my listing?", a: "They are deleted with it, so no orphaned reviews are left behind." },
        { c: "Hosting", q: "Can I change my price later?", a: "Yes. Open your listing, choose Edit, update the price and save." },
        { c: "Reviews", q: "How do I leave a review?", a: REVIEWS_OPEN
          ? "Log in, open a listing and scroll to Guest reviews. Pick a star rating and write 10 to 500 characters. Quick chips can help you get started."
          : "After your stay (or once the host checks you in), open the listing and scroll to Guest reviews. Pick a star rating and write 10 to 500 characters. Only guests who stayed can review, so every review is real." },
        { c: "Reviews", q: "Why can I only review a listing once?", a: "One review per guest keeps ratings fair and stops anyone from inflating or attacking a score. You can delete your review and write a new one." },
        { c: "Reviews", q: "Can I delete someone else's review?", a: "No. Only the author of a review can delete it. Our team can remove reviews that break the rules." },
        { c: "Bookings", q: "My booking failed or my refund has not come. Who do I contact?", a: "Open Help & support from the menu (or Contact support on your booking page), choose the problem and send it. Stayora support replies there and by email. Payment, refund and safety problems are answered first. If many people have the same problem, we also show a notice at the top of the site." },
        { c: "Safety", q: "How do I report a problem?", a: "Use the Contact page and choose Report a problem. Include the listing name and what went wrong." },
        { c: "Safety", q: "Is it safe to pay outside the platform?", a: "We advise against it. Be careful with anyone who asks you to move a conversation or a payment away from Stayora." }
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
        { icon: "fa-headset", h: "General support", p: SUPPORT_EMAIL, href: "mailto:" + SUPPORT_EMAIL },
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
        "Saved wishlists you can share with friends",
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
      { type: "cta", text: "Tell us what you build", label: "Email us", href: "mailto:" + SUPPORT_EMAIL + "?subject=Careers" }
    ]
  },

  // ---------------------------------------------------------------- NEWS
  news: {
    title: "What's new at Stayora", icon: "fa-newspaper", eyebrow: "Newsroom",
    sub: "Product updates from the team.",
    blocks: [
      { type: "timeline", items: [
        { date: "December 2026", tag: "Reviews", h: "A better way to read reviews", p: "Reviews now appear in a clean two-column grid. Long reviews fold with a Show more link, and you can load more without leaving the page." },
        { date: "December 2026", tag: "Accounts", h: "Accounts and ownership", p: "You can now sign up and log in. Only you can edit or delete your listings, and only you can delete your own reviews." },
        { date: "December 2026", tag: "Security", h: "Safer by default", p: "Hashed passwords, protected sessions, request checks and rate limits now guard the whole site." },
        { date: "December 2026", tag: "Help", h: "Help Center and info pages", p: "You can now find answers, safety tips, hosting guides and our policies right from the footer." }
      ]},
      { type: "heading", h: "Coming next" },
      { type: "section", list: ["Messages between guests and hosts", "Host payouts to bank accounts", "Saved searches and price alerts"] }
    ]
  },

  // ------------------------------------------------------------- PRIVACY
  privacy: {
    title: "Privacy Policy", icon: "fa-user-shield", eyebrow: "Legal", toc: true,
    sub: "What we collect, why we collect it, and how we look after it.",
    updated: UPDATED, note: DEMO_NOTE,
    blocks: [
      { type: "section", h: "What we collect", list: [
        "Account details: your username, email address, optional display name and a hashed password.",
        "Your mobile number, if you add one. It is stored encrypted and only the last 4 digits are shown.",
        "Bookings: dates, guests, price and the booking code. For payments we keep the method, card brand and last 4 digits, never the full card number or CVV.",
        "Content you post: listings, photos and reviews.",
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
        "To place listings on the map, the listing location is looked up with OpenStreetMap."
      ]},
      { type: "section", h: "Cookies", p: ["We use one essential cookie to keep you signed in. It is HTTP-only and expires after 14 days. We do not use advertising cookies."] },
      { type: "section", h: "Your choices", p: ["You can delete your own reviews and listings at any time. To close your account or ask what we hold about you, contact us and we will help."] },
      { type: "section", h: "Changes", p: ["If this policy changes, we will update the date at the top of this page."] }
    ]
  },

  // --------------------------------------------------------------- TERMS
  terms: {
    title: "Terms of Service", icon: "fa-file-contract", eyebrow: "Legal", toc: true,
    sub: "The simple rules for using Stayora.",
    updated: UPDATED, note: DEMO_NOTE,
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
  res.status(extra.status || 200).render("pages/page", Object.assign({ page: PAGES[slug], slug, TOPICS, form: null, formErrors: null }, extra));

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

module.exports = router;