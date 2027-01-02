// Categories aur amenities ek hi jagah: Joi, Mongoose aur views teeno yahin se padhte hain.
const CATEGORIES = [
  { key: "beach",       label: "Beach",       icon: "fa-umbrella-beach" },
  { key: "mountain",    label: "Mountains",   icon: "fa-mountain" },
  { key: "city",        label: "City",        icon: "fa-city" },
  { key: "countryside", label: "Countryside", icon: "fa-tree" },
  { key: "villa",       label: "Villas",      icon: "fa-hotel" },
  { key: "lake",        label: "Lakeside",    icon: "fa-water" },
  { key: "camping",     label: "Camping",     icon: "fa-campground" },
  { key: "farm",        label: "Farm stays",  icon: "fa-tractor" },
  { key: "luxury",      label: "Luxury",      icon: "fa-gem" },
  { key: "budget",      label: "Budget",      icon: "fa-piggy-bank" }
];

const AMENITIES = [
  { key: "wifi",      label: "WiFi",             icon: "fa-wifi" },
  { key: "ac",        label: "Air conditioning", icon: "fa-snowflake" },
  { key: "kitchen",   label: "Kitchen",          icon: "fa-utensils" },
  { key: "parking",   label: "Free parking",     icon: "fa-square-parking" },
  { key: "pool",      label: "Pool",             icon: "fa-water-ladder" },
  { key: "tv",        label: "TV",               icon: "fa-tv" },
  { key: "washer",    label: "Washing machine",  icon: "fa-soap" },
  { key: "geyser",    label: "Hot water",        icon: "fa-temperature-high" },
  { key: "backup",    label: "Power backup",     icon: "fa-bolt" },
  { key: "pets",      label: "Pets allowed",     icon: "fa-paw" },
  { key: "breakfast", label: "Breakfast",        icon: "fa-mug-hot" },
  { key: "gym",       label: "Gym",              icon: "fa-dumbbell" },
  { key: "workspace", label: "Workspace",        icon: "fa-laptop" },
  { key: "balcony",   label: "Balcony",          icon: "fa-door-open" },
  { key: "security",  label: "Security",         icon: "fa-shield-halved" },
  { key: "firstaid",  label: "First aid kit",    icon: "fa-kit-medical" }
];

// What a host can ask of guests. Shown before booking; a booking keeps the rules the guest agreed to.
const HOUSE_RULES = [
  { key: "no_smoking",  label: "No smoking",                icon: "fa-ban-smoking" },
  { key: "no_pets",     label: "No pets",                   icon: "fa-paw" },
  { key: "no_parties",  label: "No parties or loud music",  icon: "fa-champagne-glasses" },
  { key: "no_alcohol",  label: "No alcohol",                icon: "fa-wine-bottle" },
  { key: "quiet_hours", label: "Quiet after 10 PM",         icon: "fa-moon" },
  { key: "guests_only", label: "Only booked guests, no visitors", icon: "fa-user-lock" },
  { key: "veg_only",    label: "Vegetarian food only",      icon: "fa-leaf" }
];

// Host category na chune to title/description/location ke shabdon se andaza lagao.
// Kuch match na ho to price se: sasta = budget, mehnga = luxury, warna "villa".
const KEYWORDS = {
  beach:       ["beach", "sea", "ocean", "coast", "shore", "island", "surf", "goa", "bay", "seaside", "waterfront", "malibu", "maldives", "bali"],
  mountain:    ["mountain", "hill", "alpine", "snow", "peak", "valley", "himalay", "manali", "aspen", "cabin", "chalet", "ski", "trek"],
  city:        ["city", "downtown", "apartment", "loft", "studio", "penthouse", "urban", "metro", "condo", "flat", "new york", "mumbai", "delhi"],
  countryside: ["countryside", "village", "cottage", "rural", "meadow", "garden", "retreat", "vineyard", "tuscany", "treehouse"],
  villa:       ["villa", "mansion", "bungalow", "estate", "palace", "haveli", "manor"],
  lake:        ["lake", "river", "lakeside", "riverside", "pond", "backwater", "houseboat", "dal"],
  camping:     ["camp", "tent", "glamp", "caravan", "campsite", "yurt", "dome"],
  farm:        ["farm", "ranch", "barn", "orchard", "plantation", "agri"],
  luxury:      ["luxury", "luxurious", "premium", "royal", "boutique", "resort", "5-star", "five star", "infinity"],
  budget:      ["budget", "cheap", "affordable", "hostel", "economy", "cozy", "cosy", "simple", "basic"]
};
function inferCategory(l) {
  l = l || {};
  const text = [l.title, l.description, l.location, l.country].filter(Boolean).join(" ").toLowerCase();
  const order = ["camping", "farm", "lake", "beach", "mountain", "villa", "luxury", "countryside", "city", "budget"];
  for (const key of order) {
    if (KEYWORDS[key].some(w => text.includes(w))) return key;
  }
  const p = Number(l.price);
  if (p > 0 && p <= 1500) return "budget";
  if (p >= 15000) return "luxury";
  return "villa";
}

// Har photo kis cheez ki hai (gallery mein label ki tarah dikhta hai)
const PHOTO_CATEGORIES = [
  { key: "exterior", label: "Exterior" },
  { key: "view",     label: "View" },
  { key: "living",   label: "Living room" },
  { key: "bedroom",  label: "Bedroom" },
  { key: "kitchen",  label: "Kitchen" },
  { key: "dining",   label: "Dining area" },
  { key: "bathroom", label: "Bathroom" },
  { key: "pool",     label: "Pool" },
  { key: "terrace",  label: "Balcony / terrace" },
  { key: "garden",   label: "Garden" },
  { key: "outdoor",  label: "Outdoor space" },
  { key: "lounge",   label: "Lounge" },
  { key: "beach",    label: "Beach" },
  { key: "sunset",   label: "Sunset" },
  { key: "area",     label: "Around the area" },
  { key: "activity", label: "Things to do" },
  { key: "other",    label: "Photo" }
];

module.exports = {
  inferCategory,
  CATEGORIES,
  AMENITIES,
  CATEGORY_KEYS: CATEGORIES.map(c => c.key),
  AMENITY_KEYS: AMENITIES.map(a => a.key),
  HOUSE_RULES,
  HOUSE_RULE_KEYS: HOUSE_RULES.map(r => r.key),
  PHOTO_CATEGORIES,
  PHOTO_CATEGORY_KEYS: PHOTO_CATEGORIES.map(c => c.key),
  // Ek listing mein kul photos, aur ek baar save karne par kitni upload (Vercel par request 4.5 MB tak hi ho sakti hai)
  MAX_PHOTOS: 20,
  MAX_UPLOAD: 5,
  // Photos a guest can add to one review
  MAX_REVIEW_PHOTOS: 4
};