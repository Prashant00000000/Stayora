// English / Hindi. Template mein t("English text") likho: Hindi chuni ho to Hindi milti hai, warna wahi English.
// Jo text yahan nahi hai wo English hi rehta hai (kuch bhi toot'ta nahi). {n} jaisi jagah values se bharti hai.
// Bhasha "lang" cookie se (footer ka switch ise set karta hai). Browser scripts ke shabd: public/js/hi.js
const { PAGES, MESSAGES } = require("./i18n-pages.js");
const HI = {
    // Navbar
    "Search stays or places": "स्टे या जगह खोजें",
    "Search": "खोजें",
    "List your property": "अपनी प्रॉपर्टी लिस्ट करें",
    "Log in": "लॉग इन",
    "Sign up": "साइन अप",
    "Signed in as": "लॉग इन हैं",
    "My trips": "मेरी यात्राएँ",
    "Messages": "संदेश",
    "Wishlist": "विशलिस्ट",
    "Saved searches": "सेव की गई खोजें",
    "Host dashboard": "होस्ट डैशबोर्ड",
    "Profile and security": "प्रोफ़ाइल और सुरक्षा",
    "Admin": "एडमिन",
    "Help Center": "सहायता केंद्र",
    "Help & support": "मदद और सपोर्ट",
    "Support requests": "सपोर्ट अनुरोध", "Security log": "सुरक्षा लॉग",
    "Listing requests": "लिस्टिंग अनुरोध", "Payments (admin)": "पेमेंट (एडमिन)", "Operations": "ऑपरेशन्स",
    "Log out": "लॉग आउट",
    "Dark mode": "डार्क मोड",
    "Light mode": "लाइट मोड",

    // Footer
    "Find your place. Make memories.": "अपनी जगह खोजें। यादें बनाएँ।",
    "Support": "सहायता",
    "Safety Information": "सुरक्षा जानकारी",
    "Contact Us": "संपर्क करें",
    "Hosting": "होस्टिंग",
    "List Your Property": "अपनी प्रॉपर्टी लिस्ट करें",
    "Hosting Resources": "होस्टिंग संसाधन",
    "Community": "समुदाय",
    "About Us": "हमारे बारे में",
    "Careers": "करियर",
    "Newsroom": "न्यूज़रूम",
    "Privacy": "गोपनीयता",
    "Terms": "शर्तें",
    "Refund policy": "रिफंड नीति",
    "Language": "भाषा",
    "Theme": "थीम",

    // Home
    "Honest reviews from real guests": "असली मेहमानों के सच्चे रिव्यू",
    "Find your place.": "अपनी जगह खोजें।",
    "Make memories.": "यादें बनाएँ।",
    "Discover homes, villas and quiet corners to stay, or share your own space and start hosting.": "ठहरने के लिए घर, विला और शांत कोने खोजें, या अपनी जगह शेयर करके होस्टिंग शुरू करें।",
    "Where": "कहाँ",
    "Goa, Manali, Jaipur...": "गोवा, मनाली, जयपुर...",
    "Guests": "मेहमान",
    "Any": "कोई भी",
    "Max price / night": "अधिकतम दाम / रात",
    "Popular destinations": "लोकप्रिय जगहें",
    "Latest stays": "नए स्टे",
    "Show all {n}": "सभी {n} देखें",
    "No stays yet": "अभी कोई स्टे नहीं",
    "Be the first to list a place on Stayora.": "Stayora पर पहली जगह लिस्ट करें।",
    "Why Stayora": "Stayora क्यों",
    "Honest reviews": "सच्चे रिव्यू",
    "One review per guest per stay, so ratings stay fair and trustworthy.": "हर मेहमान हर स्टे पर एक ही रिव्यू देता है, इसलिए रेटिंग सही और भरोसेमंद रहती है।",
    "Safe by design": "सुरक्षित बनावट",
    "Protected accounts, hashed passwords and careful handling of your data.": "सुरक्षित अकाउंट, हैश किए गए पासवर्ड और आपके डेटा की पूरी देखभाल।",
    "Host in minutes": "मिनटों में होस्ट करें",
    "Add photos, price and amenities, and your place is live straight away.": "फ़ोटो, दाम और सुविधाएँ डालें, और आपकी जगह तुरंत लाइव।",
    "Have a place to share?": "शेयर करने के लिए जगह है?",
    "List your property for free and welcome guests from everywhere.": "अपनी प्रॉपर्टी मुफ़्त में लिस्ट करें और हर जगह से मेहमानों का स्वागत करें।",
    "Start hosting": "होस्टिंग शुरू करें",
    "Still awake? The lights are on.": "अब तक जाग रहे हैं? बत्तियाँ जल रही हैं।",
    "Good morning. The windows are open.": "सुप्रभात। खिड़कियाँ खुली हैं।",
    "Good afternoon. The door is open.": "नमस्ते। दरवाज़ा खुला है।",
    "Good evening. The lights are on.": "शुभ संध्या। बत्तियाँ जल चुकी हैं।",
    "Find your kind of stay": "अपनी पसंद का स्टे चुनिए",
    "From beach huts to city lights. Pick a style and see the stays.": "समुद्र किनारे से शहर की रोशनी तक। एक स्टाइल चुनिए और स्टे देखिए।",
    "{n} stays": "{n} स्टे",
    "{n} stay": "{n} स्टे",
    "Pause photos": "फ़ोटो रोकें",
    "Play photos": "फ़ोटो चलाएँ",

    // Kinds of stays (utils/constants.js) and the line under each of them on the search page
    "Beach": "बीच", "Mountains": "पहाड़", "City": "शहर", "Countryside": "गाँव", "Villas": "विला", "Lakeside": "झील किनारे", "Camping": "कैंपिंग", "Farm stays": "फ़ार्म स्टे", "Luxury": "लग्ज़री", "Budget": "बजट",
    "Stays matching “{q}”": "“{q}” से मिलते स्टे",
    "A house for every kind of trip.": "हर तरह के सफ़र के लिए एक घर।",
    "Sand at the door and the sound of waves.": "दरवाज़े पर रेत और लहरों की आवाज़।",
    "Cold air, warm rooms and a long view.": "ठंडी हवा, गर्म कमरे और दूर तक नज़ारा।",
    "Close the door and the city is right there.": "दरवाज़ा बंद कीजिए और शहर सामने।",
    "Slow mornings and quiet roads.": "धीमी सुबहें और शांत रास्ते।",
    "Room for everyone you want to bring.": "जिसे साथ लाना चाहें, सबके लिए जगह।",
    "Still water just outside the window.": "खिड़की के ठीक बाहर शांत पानी।",
    "A fire, a tent and a sky full of stars.": "आग, तंबू और तारों भरा आसमान।",
    "Open fields, fresh air and early birds.": "खुले खेत, ताज़ी हवा और सुबह के पंछी।",
    "For the trip you will talk about for years.": "उस सफ़र के लिए जिसकी बातें बरसों होंगी।",
    "Spend less on the room, more on the trip.": "कमरे पर कम, सफ़र पर ज़्यादा खर्च।",

    // Search page
    "All": "सभी",
    "Place, city or country": "जगह, शहर या देश",
    "Min price": "कम से कम दाम",
    "Max price": "अधिकतम दाम",
    "Sort by": "क्रम",
    "Newest": "सबसे नए",
    "Price: low to high": "दाम: कम से ज़्यादा",
    "Price: high to low": "दाम: ज़्यादा से कम",
    "Apply": "लागू करें",
    "{n} stays found": "{n} स्टे मिले",
    "1 stay found": "1 स्टे मिला",
    "Clear all": "सब हटाएँ",
    "Prev": "पिछला",
    "Next": "अगला",
    "No stays match your search": "आपकी खोज से कोई स्टे मेल नहीं खाता",
    "Try a different place, a wider price range, or clear the filters.": "दूसरी जगह, बड़ी दाम सीमा आज़माएँ या फ़िल्टर हटाएँ।",
    "Clear filters": "फ़िल्टर हटाएँ",
    "List": "सूची",
    "Map": "नक्शा",
    "Save this search": "यह खोज सेव करें",
    "Search this area": "इस इलाके में खोजें",
    "Move the map to see stays here.": "यहाँ के स्टे देखने के लिए नक्शा हिलाएँ।",

    "Dates": "तारीखें",
    "Any dates": "कोई भी तारीख",
    "to": "से",
    "Clear dates": "तारीखें हटाएँ",
    "Calendar did not load. Try again.": "कैलेंडर नहीं खुला। फिर कोशिश करें।",
    "Must have": "ये ज़रूर हो",
    "free on your dates": "जो आपकी तारीखों पर खाली हैं",
    "Showing all stays instead.": "इसलिए सभी स्टे दिख रहे हैं।",
    "Search without dates": "बिना तारीख के खोजें",
    "WiFi": "वाई-फ़ाई", "Air conditioning": "एसी", "Pool": "पूल", "Kitchen": "किचन", "Free parking": "मुफ़्त पार्किंग", "Breakfast": "नाश्ता", "Pets allowed": "पालतू जानवर", "Workspace": "काम की जगह",

    // Map page
    "Day and night": "दिन और रात",
    "Weather": "मौसम",
    "Draw an area": "घेरा बनाएँ",
    "From home": "घर से दूरी",
    "Plan a trip": "ट्रिप बनाएँ",
    "Map tools": "नक्शे के औज़ार",
    "Hours from now": "अब से घंटे",
    "Month": "महीना",
    "Highest price a night": "प्रति रात सबसे ज़्यादा दाम",
    "The dark part of the map is where it is night right now. Stays there have their lights on.": "नक्शे का गहरा हिस्सा वह है जहाँ अभी रात है। वहाँ के स्टे की बत्तियाँ जल रही हैं।",
    "Average temperature, day and night together, from 25 years of NASA data. Choose a kind of weather to see only those stays.": "दिन और रात का औसत तापमान, NASA के 25 साल के आँकड़ों से। एक मौसम चुनें तो सिर्फ़ वही स्टे दिखेंगे।",
    "Slide it down and the stays above your budget go dark.": "इसे कम करें, बजट से महँगे स्टे बुझ जाएँगे।",
    "Pen": "पेन",
    "Remove the loop": "घेरा हटाएँ",
    "Your city": "आपका शहर",
    "e.g. Delhi": "जैसे Delhi",
    "Use my location": "मेरी जगह लें",
    "Press on the map": "नक्शे पर दबाएँ",
    "Any distance": "कोई भी दूरी",
    "First night": "पहली रात",
    "Press a price on the map, then Add to trip. Add the next stay the same way.": "नक्शे पर कोई दाम दबाइए, फिर ट्रिप में जोड़ें। अगला स्टे भी ऐसे ही जोड़ें।",
    "Every stay is booked on its own page. Press its name to book it for these dates.": "हर स्टे अपने पेज पर बुक होता है। इन तारीखों पर बुक करने के लिए उसका नाम दबाएँ।",
    "Copy trip link": "ट्रिप का लिंक कॉपी करें",
    "Start again": "फिर से शुरू",
    "Show all stays": "सभी स्टे दिखाएँ",
    "Any price": "कोई भी दाम",
    "Up to {price} a night": "{price} प्रति रात तक",
    "Now": "अभी",
    "in India": "भारत में",
    "Play a whole day": "पूरा दिन चलाएँ",
    "Pause": "रोकें",
    "{n} stays, press to look closer": "{n} स्टे, पास से देखने के लिए दबाएँ",
    "{n} km from {place}": "{place} से {n} किमी",
    "in {month}": "{month} में",
    "Night there, the lights are on": "वहाँ रात है, बत्तियाँ जल रही हैं",
    "Daylight there": "वहाँ दिन है",
    "View stay": "स्टे देखें",
    "Add to trip": "ट्रिप में जोड़ें",
    "In your trip": "आपकी ट्रिप में है",
    "{n} of {all} stays match": "{all} में से {n} स्टे मेल खाते हैं",
    "{n} stays have their lights on": "{n} स्टे की बत्तियाँ जल रही हैं",
    "1 stay has its lights on": "1 स्टे की बत्ती जल रही है",
    "1 stay": "1 स्टे",
    "Snow": "बर्फ़",
    "Rainy": "बारिश",
    "Hot": "गर्म",
    "Warm": "सुहाना",
    "Cool": "ठंडा",
    "Draw a loop around the places you like.": "पसंद की जगहों के चारों ओर घेरा बनाइए।",
    "Only stays inside your loop are lit.": "सिर्फ़ घेरे के अंदर के स्टे जल रहे हैं।",
    "Press the pen, then draw a loop on the map.": "पेन दबाइए, फिर नक्शे पर घेरा बनाइए।",
    "Press your place on the map.": "नक्शे पर अपनी जगह दबाइए।",
    "Nearest: {stay}, {n} km": "सबसे पास: {stay}, {n} किमी",
    "Straight-line distance, not by road.": "सीधी दूरी, सड़क से नहीं।",
    "This city is not in our list. Pick one from the list, or press your place on the map.": "यह शहर हमारी सूची में नहीं है। सूची से चुनिए, या नक्शे पर अपनी जगह दबाइए।",
    "Your location could not be found. Type your city instead.": "आपकी जगह नहीं मिली। अपना शहर लिखिए।",
    "Looking for you…": "आपको ढूँढ रहे हैं…",
    "you": "आप",
    "your place": "आपकी जगह",
    "The price could not be loaded. Please try again.": "दाम नहीं आ पाया। फिर कोशिश करें।",
    "One night less": "एक रात कम",
    "One night more": "एक रात ज़्यादा",
    "1 night": "1 रात",
    "{n} nights": "{n} रातें",
    "Earlier": "पहले",
    "Remove": "हटाएँ",
    "Booked on these dates.": "इन तारीखों पर बुक है।",
    "{n} nights, only the stays that are free": "{n} रातें, सिर्फ़ खाली स्टे का दाम",
    "1 night, only the stays that are free": "1 रात, सिर्फ़ खाली स्टे का दाम",
    "{n} nights, with fee and GST": "{n} रातें, फ़ीस और GST के साथ",
    "1 night, with fee and GST": "1 रात, फ़ीस और GST के साथ",
    "{n} km in a straight line": "सीधी दूरी {n} किमी",
    "A trip can have up to {n} stays.": "एक ट्रिप में {n} स्टे तक हो सकते हैं।",
    "Link copied. Send it to your friends.": "लिंक कॉपी हो गया। दोस्तों को भेजिए।",
    "Copy the address of this page to share the trip.": "ट्रिप भेजने के लिए इस पेज का पता कॉपी करें।",
    "The stays could not be loaded. Please refresh the page.": "स्टे नहीं आ पाए। पेज फिर खोलें।",

    // Ask the host
    "Ask the host": "होस्ट से पूछें",
    "Not sure yet?": "अभी पक्का नहीं?",
    "Guest favourite": "मेहमानों की पसंद",
    "Back to the stay": "स्टे पर वापस",
    "Ask {host}": "{host} से पूछें",
    "Ask anything before you book. It is free and holds no dates.": "बुकिंग से पहले कुछ भी पूछें। यह मुफ़्त है और इससे तारीखें रुकती नहीं।",
    "Common questions": "आम सवाल",
    "Is early check-in possible?": "क्या जल्दी चेक-इन हो सकता है?",
    "Is there parking?": "क्या पार्किंग है?",
    "Are pets allowed?": "क्या पालतू जानवर ला सकते हैं?",
    "Is the place good for children?": "क्या यह जगह बच्चों के लिए ठीक है?",
    "How far is the nearest station?": "सबसे पास का स्टेशन कितनी दूर है?",
    "Is the WiFi good enough for work?": "क्या WiFi काम करने लायक है?",
    "Your question": "आपका सवाल",
    "Hi! I would like to know…": "नमस्ते! मैं जानना चाहता/चाहती हूँ…",
    "(optional)": "(ज़रूरी नहीं)",
    "Send question": "सवाल भेजें",
    "Sending…": "भेज रहे हैं…",
    "Phone numbers, emails and links can be shared after booking. Always pay on Stayora.": "फ़ोन नंबर, ईमेल और लिंक बुकिंग के बाद दे सकते हैं। पेमेंट हमेशा Stayora पर करें।",
    "Phone numbers, emails and links can be shared after booking. Please take them out.": "फ़ोन नंबर, ईमेल और लिंक बुकिंग के बाद दे सकते हैं। कृपया इन्हें हटाएँ।",
    "Choose both dates, or leave both empty.": "दोनों तारीखें चुनें, या दोनों खाली छोड़ें।",
    "You have asked many hosts today. Please try again tomorrow.": "आज आप कई होस्ट से पूछ चुके हैं। कल फिर कोशिश करें।",
    "Write a message first": "पहले संदेश लिखें",
    "All messages": "सभी संदेश",
    "1 guest": "1 मेहमान",
    "{n} guests": "{n} मेहमान",
    "Free on these dates: {price} with fee and GST": "इन तारीखों पर खाली: फ़ीस और GST के साथ {price}",
    "Not free on these dates": "इन तारीखों पर खाली नहीं",
    "Book these dates": "ये तारीखें बुक करें",
    "See dates": "तारीखें देखें",
    "Guest, asks before booking": "मेहमान, बुकिंग से पहले पूछ रहे हैं",
    "Host of this stay": "इस स्टे के होस्ट",
    "Open again": "फिर खोलें",
    "Close": "बंद करें",
    "Close this conversation? This guest can't write to you about this stay any more.": "यह बातचीत बंद करें? यह मेहमान इस स्टे के बारे में आपको और नहीं लिख पाएगा।",
    "Loading…": "लोड हो रहा है…",
    "Write a message…": "संदेश लिखें…",
    "Message": "संदेश",
    "Send": "भेजें",
    "The host has closed this conversation.": "होस्ट ने यह बातचीत बंद कर दी है।",
    "This stay is not listed any more.": "यह स्टे अब लिस्ट में नहीं है।",

    // Listing card
    "for 1 night, with fee and GST": "1 रात का कुल, फ़ीस और GST के साथ",
    "for {n} nights, with fee and GST": "{n} रातों का कुल, फ़ीस और GST के साथ",
    "night": "रात",
    "New": "नया",
    "guest": "मेहमान",
    "guests": "मेहमान",
    "bedroom": "बेडरूम",
    "bedrooms": "बेडरूम",

    // Listing page + booking box
    "About this place": "इस जगह के बारे में",
    "Guest reviews": "मेहमानों के रिव्यू",
    "Share": "शेयर",
    "Save": "सेव",
    "Saved": "सेव हुआ",
    "Hosted by": "होस्ट",
    "/ night": "/ रात",
    "Check-in": "चेक-इन",
    "Checkout": "चेक-आउट",
    "Add date": "तारीख चुनें",
    "Select dates": "तारीखें चुनें",
    "You won't be charged yet": "अभी कोई पैसा नहीं कटेगा",
    "Have a coupon code?": "कूपन कोड है?",
    "Service fee": "सर्विस फ़ीस",
    "Total": "कुल",
    "Report this listing": "इस लिस्टिंग की शिकायत करें",
    "All listings": "सभी लिस्टिंग",
    "Edit listing": "लिस्टिंग बदलें",
    "Delete listing": "लिस्टिंग हटाएँ",

    // Trips
    "Your trips": "आपकी यात्राएँ",
    "All your bookings in one place.": "आपकी सारी बुकिंग एक जगह।",
    "Upcoming": "आने वाली",
    "Past": "पुरानी",
    "Cancelled": "रद्द",
    "When you book a stay, it will show up here.": "स्टे बुक करने पर वो यहाँ दिखेगा।",
    "Find a stay": "स्टे खोजें",

    // Header, account menu, greeting (UI redesign)
    "Skip to content": "सीधे सामग्री पर जाएँ",
    "Account menu": "अकाउंट मेन्यू",
    "Notifications": "सूचनाएँ",
    "Payments": "भुगतान",
    "Refunds": "रिफंड",
    "Signed in": "लॉग इन हो गया",
    "Your account is ready": "आपका अकाउंट तैयार है",
    "Welcome back": "फिर से स्वागत है",
    "Welcome to Stayora": "Stayora में आपका स्वागत है",
    "Good to see you again. Pick up right where you left off.": "आपको फिर देखकर अच्छा लगा। जहाँ छोड़ा था, वहीं से शुरू करें।",
    "Quick links": "जल्दी जाएँ",
    "Explore stays": "स्टे देखें",
    "Complete your profile": "अपनी प्रोफ़ाइल पूरी करें",
    "Dismiss": "बंद करें",

    // Search page
    "Previous categories": "पिछली कैटेगरी",
    "More categories": "और कैटेगरी",
    "Filters": "फ़िल्टर",
    "Remove filter": "फ़िल्टर हटाएँ",

    // Footer
    "Explore": "खोजें",
    "All stays": "सभी स्टे",
    "Map view": "मैप व्यू",
    "Homes, villas and quiet corners to stay, with honest reviews from real guests and help when you need it.": "ठहरने के लिए घर, विला और शांत कोने, असली मेहमानों के सच्चे रिव्यू और ज़रूरत पड़ने पर मदद के साथ।",

    // Login / signup
    "Welcome back to Stayora": "Stayora में फिर से स्वागत है",
    "Log in to see your trips, wishlist and messages.": "अपनी यात्राएँ, विशलिस्ट और संदेश देखने के लिए लॉग इन करें।",
    "Join Stayora": "Stayora से जुड़ें",
    "Book stays, save the places you love and host your own.": "स्टे बुक करें, पसंदीदा जगहें सेव करें और अपनी जगह होस्ट करें।",
    "Protected accounts": "सुरक्षित अकाउंट",
    "Passkeys, 2-step verification and an email when a new device logs in.": "पासकी, 2-स्टेप वेरिफ़िकेशन और नए डिवाइस से लॉग इन होने पर ईमेल।",
    "Help when you need it": "ज़रूरत पड़ने पर मदद",
    "Write to support or ask for a call, in English or Hindi.": "सपोर्ट को लिखें या कॉल माँगें, अंग्रेज़ी या हिंदी में।"
};

Object.assign(HI, PAGES, MESSAGES);
const DICTS = { hi: HI };
// Ready-made messages with a changing part ("Blocked 3 nights.") come as one text: find the entry they were made from
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SHAPES = Object.keys(MESSAGES).filter(k => k.includes("{")).map(k => ({
    names: [...k.matchAll(/\{(\w+)\}/g)].map(m => m[1]),
    re: new RegExp("^" + k.split(/\{\w+\}/).map(esc).join("((?:(?![.!?] ).)+?)") + "$"), out: MESSAGES[k]
}));
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? vars[k] : m));
// "18 Mar 2027" inside a ready-made message
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const hindiDate = (s) => s.replace(/^(\d{1,2}) ([A-Z][a-z]{2})[a-z]?(?= \d{4}$|$)/, (all, d, m) => MONTHS.includes(m) ? d + " " + new Date(Date.UTC(2027, MONTHS.indexOf(m), 1)).toLocaleDateString("hi-IN", { month: "short", timeZone: "UTC" }) : all);
function message(s) {
    if (HI[s]) return HI[s];
    for (const p of SHAPES) { const m = p.re.exec(s); if (m) return fill(p.out, Object.fromEntries(p.names.map((n, i) => [n, hindiDate(m[i + 1])]))); }
    return null;
}
// A text of several sentences is translated sentence by sentence, but only when all of them are known: never half and half
function messages(s) {
    const whole = message(s);
    if (whole || s.length > 600) return whole;
    const parts = s.split(/(?<=[.!?]) +/).map(message);
    return parts.length > 1 && parts.every(Boolean) ? parts.join(" ") : null;
}
const LANGS = [{ code: "en", label: "English" }, { code: "hi", label: "हिन्दी" }];

function translator(lang) {
    const d = DICTS[lang];
    return (s, vars) => {
        const out = (d && (d[s] || (!vars && typeof s === "string" && messages(s)))) || s;
        return vars ? fill(out, vars) : out;
    };
}

// Dates in the language of the page, and "1 night" / "2 nights"
function formats(lang) {
    const loc = lang === "hi" ? "hi-IN" : "en-IN", t = translator(lang);
    const date = (d, o) => d ? new Date(d).toLocaleDateString(loc, { timeZone: "UTC", ...o }) : "";
    const count = (one, many) => (n) => Number(n) === 1 ? t(one) : t(many, { n });
    return {
        fmtDate: (d) => date(d, { day: "numeric", month: "short", year: "numeric" }),
        fmtDay: (d) => date(d, { weekday: "short", day: "numeric", month: "short" }),
        fmtMonth: (d) => date(d, { month: "long", year: "numeric", timeZone: "Asia/Kolkata" }),
        fmtDateTime: (d) => d ? new Date(d).toLocaleString(loc, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "",
        nightsText: count("1 night", "{n} nights"), guestsText: count("1 guest", "{n} guests"), reviewsText: count("1 review", "{n} reviews")
    };
}

// Cookie header se "lang" (cookie-parser ke bina)
function langOf(req) {
    const m = /(?:^|;\s*)lang=(en|hi)(?:;|$)/.exec(req.headers.cookie || "");
    return m ? m[1] : "en";
}

module.exports = { translator, formats, langOf, LANGS, HI };
