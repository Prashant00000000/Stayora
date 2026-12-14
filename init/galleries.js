// Demo (seed) listings ki photo galleries. Har photo Unsplash ki hai (Unsplash License: free use, credit zaroori nahi,
// phir bhi "Unsplash" source ke taur par dikhaya jaata hai). Har photo browser mein khol kar jaanchi gayi thi:
// link chalta hai aur photo listing se milti hai (pool sirf wahan jahan description mein pool hai, pahad wali
// listing mein beach nahi, waghaira).
//
// Listing ko uski purani seed cover photo se pehchante hain (id nahi, kyunki har database mein id alag ho sakti hai).
// Gallery sirf tab lagti hai jab listing mein abhi tak koi photo list nahi hai: host ki apni photos kabhi nahi badalti.
const PHOTO = (id, w = 1200) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=70`;
const CREDIT = { credit: "Unsplash", creditUrl: "https://unsplash.com/license" };

// [seed cover photo id, [[photo id, category], ...]]  pehli photo = nayi cover
/** @type {Array<[string, Array<[string, string]>]>} */
const GALLERIES = [
    // Cozy Beachfront Cottage
    ["photo-1552733407-5d5c46c3bb3b", [
        ["photo-1510627489930-0c1b0bfb6785", "exterior"],
        ["photo-1502672260266-1c1ef2d93688", "living"],
        ["photo-1615874959474-d609969a20ed", "bedroom"],
        ["photo-1600489000022-c2086d79f9d4", "kitchen"],
        ["photo-1552321554-5fefe8c9ef14", "bathroom"],
        ["photo-1602088113235-229c19758e9f", "beach"],
        ["photo-1505228395891-9a51e7e86bf6", "beach"],
        ["photo-1507525428034-b723cf961d3e", "sunset"]
    ]],
    // Modern Loft in Downtown
    ["photo-1501785888041-af3ef285b470", [
        ["photo-1505873242700-f289a29e1e0f", "living"],
        ["photo-1554995207-c18c203602cb", "living"],
        ["photo-1566665797739-1674de7a421a", "bedroom"],
        ["photo-1556911220-bff31c812dba", "kitchen"],
        ["photo-1600607687920-4e2a09cf159d", "dining"],
        ["photo-1600566752355-35792bedcfea", "bathroom"]
    ]],
    // Mountain Retreat
    ["photo-1571896349842-33c89424de2d", [
        ["photo-1449158743715-0a90ebb6d2d8", "exterior"],
        ["photo-1616047006789-b7af5afb8c20", "living"],
        ["photo-1499916078039-922301b0eb9b", "bedroom"],
        ["photo-1484154218962-a197022b5858", "kitchen"],
        ["photo-1584622650111-993a426fbf0a", "bathroom"],
        ["photo-1506905925346-21bda4d32df4", "view"],
        ["photo-1508182314998-3bd49473002f", "sunset"]
    ]],
    // Historic Villa in Tuscany
    ["photo-1566073771259-6a8506099945", [
        ["photo-1528114039593-4366cc08227d", "view"],
        ["photo-1600210491892-03d54c0aaf87", "living"],
        ["photo-1560185007-cde436f6a4d0", "dining"],
        ["photo-1582582621959-48d27397dc69", "bedroom"],
        ["photo-1565538810643-b5bdb714032a", "kitchen"],
        ["photo-1620626011761-996317b8d101", "bathroom"],
        ["photo-1541370976299-4d24ebbc9077", "area"]
    ]],
    // Secluded Treehouse Getaway
    ["photo-1520250497591-112f2f40a3f4", [
        ["photo-1618767689160-da3fb810aad7", "exterior"],
        ["photo-1586375300773-8384e3e4916f", "outdoor"],
        ["photo-1556020685-ae41abfc9365", "bedroom"],
        ["photo-1484101403633-562f891dc89a", "living"],
        ["photo-1533575770077-052fa2c609fc", "outdoor"],
        ["photo-1448375240586-882707db888b", "area"],
        ["photo-1473448912268-2022ce9509d8", "view"]
    ]],
    // Beachfront Paradise
    ["photo-1571003123894-1f0594d2b5d9", [
        ["photo-1510097467424-192d713fd8b2", "view"],
        ["photo-1560448204-e02f11c3d0e2", "living"],
        ["photo-1631049307264-da0ec9d70304", "bedroom"],
        ["photo-1601760562234-9814eea6663a", "kitchen"],
        ["photo-1600607688066-890987f18a86", "bathroom"],
        ["photo-1488462237308-ecaa28b729d7", "beach"],
        ["photo-1519046904884-53103b34b206", "beach"],
        ["photo-1475924156734-496f6cac6ec1", "sunset"]
    ]],
    // Rustic Cabin by the Lake
    ["photo-1464822759023-fed622ff2c3b", [
        ["photo-1470165301023-58dab8118cc9", "exterior"],
        ["photo-1550581190-9c1c48d21d6c", "living"],
        ["photo-1600607687126-8a3414349a51", "bedroom"],
        ["photo-1507089947368-19c1da9775ae", "kitchen"],
        ["photo-1604709177225-055f99402ea3", "bathroom"],
        ["photo-1439066615861-d1af74d74000", "view"],
        ["photo-1501785888041-af3ef285b470", "activity"],
        ["photo-1495616811223-4d98c6e9c869", "sunset"]
    ]],
    // Luxury Penthouse with City Views
    ["photo-1622396481328-9b1b78cdd9fd", [
        ["photo-1564078516393-cf04bd966897", "living"],
        ["photo-1515896769750-31548aa180ed", "view"],
        ["photo-1616594039964-ae9021a400a0", "bedroom"],
        ["photo-1600566752229-250ed79470f8", "kitchen"],
        ["photo-1600607687920-4e2a09cf159d", "dining"],
        ["photo-1600566752355-35792bedcfea", "bathroom"],
        ["photo-1534190760961-74e8c1c5c3da", "area"]
    ]],
    // Ski-In/Ski-Out Chalet
    ["photo-1502784444187-359ac186c5bb", [
        ["photo-1520984032042-162d526883e0", "exterior"],
        ["photo-1616137466211-f939a420be84", "living"],
        ["photo-1618221118493-9cfa1a1c00da", "bedroom"],
        ["photo-1600607686527-6fb886090705", "kitchen"],
        ["photo-1491555103944-7c647fd857e6", "view"],
        ["photo-1605540436563-5bca919ae766", "activity"],
        ["photo-1527668752968-14dc70a27c95", "area"]
    ]],
    // Safari Lodge in the Serengeti
    ["photo-1493246507139-91e8fad9978e", [
        ["photo-1489392191049-fc10c97e64b6", "view"],
        ["photo-1611892440504-42a792e24d32", "bedroom"],
        ["photo-1582719478250-c89cae4dc85b", "bedroom"],
        ["photo-1517248135467-4c7edcad34c4", "dining"],
        ["photo-1516426122078-c23e76319801", "activity"],
        ["photo-1523805009345-7448845a9e53", "area"],
        ["photo-1535941339077-2dd1c7963098", "area"],
        ["photo-1547970810-dc1eac37d174", "area"]
    ]],
    // Historic Canal House
    ["photo-1504280390367-361c6d9f38f4", [
        ["photo-1534351590666-13e3e96b5017", "area"],
        ["photo-1616046229478-9901c5536a45", "living"],
        ["photo-1586023492125-27b2c045efd7", "living"],
        ["photo-1617325247661-675ab4b64ae2", "bedroom"],
        ["photo-1544457070-4cd773b4d71e", "dining"],
        ["photo-1556911220-bff31c812dba", "kitchen"],
        ["photo-1512470876302-972faa2aa9a4", "view"]
    ]],
    // Private Island Retreat
    ["photo-1618140052121-39fc6db33972", [
        ["photo-1505881502353-a1986add3762", "view"],
        ["photo-1540202404-1b927e27fa8b", "view"],
        ["photo-1578683010236-d716f9a3f461", "bedroom"],
        ["photo-1600607687939-ce8a6c25118c", "living"],
        ["photo-1506953823976-52e1fdc0149a", "beach"],
        ["photo-1506929562872-bb421503ef21", "beach"],
        ["photo-1559128010-7c1ad6e1b6a5", "area"],
        ["photo-1520209759809-a9bcb6cb3241", "sunset"]
    ]],
    // Charming Cottage in the Cotswolds
    ["photo-1602088113235-229c19758e9f", [
        ["photo-1464146072230-91cabc968266", "exterior"],
        ["photo-1545083036-b175dd155a1d", "living"],
        ["photo-1595526114035-0d45ed16cfbf", "bedroom"],
        ["photo-1600489000022-c2086d79f9d4", "kitchen"],
        ["photo-1615529182904-14819c35db37", "living"]
    ]],
    // Historic Brownstone in Boston
    ["photo-1533619239233-6280475a633a", [
        ["photo-1615873968403-89e068629265", "living"],
        ["photo-1617098900591-3f90928e8c54", "bedroom"],
        ["photo-1617806118233-18e1de247200", "dining"],
        ["photo-1600585152220-90363fe7e115", "kitchen"],
        ["photo-1584622650111-993a426fbf0a", "bathroom"]
    ]],
    // Beachfront Bungalow in Bali
    ["photo-1602391833977-358a52198938", [
        ["photo-1584132967334-10e028bd69f7", "pool"],
        ["photo-1584132915807-fd1f5fbc078f", "bedroom"],
        ["photo-1507652313519-d4e9174996dd", "bathroom"],
        ["photo-1590523741831-ab7e8b8f9c7f", "beach"],
        ["photo-1537996194471-e657df975ab4", "area"],
        ["photo-1555400038-63f5ba517a47", "area"],
        ["photo-1518548419970-58e3b4079ab2", "sunset"]
    ]],
    // Mountain View Cabin in Banff
    ["photo-1521401830884-6c03c1c87ebb", [
        ["photo-1587381420270-3e1a5b9e6904", "exterior"],
        ["photo-1600566753104-685f4f24cb4d", "living"],
        ["photo-1540518614846-7eded433c457", "bedroom"],
        ["photo-1600607686527-6fb886090705", "kitchen"],
        ["photo-1493246507139-91e8fad9978e", "view"],
        ["photo-1510798831971-661eb04b3739", "area"],
        ["photo-1502786129293-79981df4e689", "view"]
    ]],
    // Art Deco Apartment in Miami
    ["photo-1670963964797-942df1804579", [
        ["photo-1533106497176-45ae19e68ba2", "area"],
        ["photo-1615971677499-5467cbab01c0", "living"],
        ["photo-1512918728675-ed5a9ecdebfd", "bedroom"],
        ["photo-1507089947368-19c1da9775ae", "kitchen"],
        ["photo-1620626011761-996317b8d101", "bathroom"],
        ["photo-1622396481328-9b1b78cdd9fd", "beach"],
        ["photo-1535498730771-e735b998cd64", "view"]
    ]],
    // Tropical Villa in Phuket
    ["photo-1470165301023-58dab8118cc9", [
        ["photo-1564013799919-ab600027ffc6", "pool"],
        ["photo-1543489822-c49534f3271f", "pool"],
        ["photo-1590490360182-c33d57733427", "bedroom"],
        ["photo-1600573472550-8090b5e0745e", "living"],
        ["photo-1617806118233-18e1de247200", "dining"],
        ["photo-1552465011-b4e21bf6e79a", "area"],
        ["photo-1534008897995-27a23e859048", "area"],
        ["photo-1589394815804-964ed0be2eb5", "area"]
    ]],
    // Historic Castle in Scotland
    ["photo-1585543805890-6051f7829f98", [
        ["photo-1451337516015-6b6e9a44a8a3", "view"],
        ["photo-1505693416388-ac5ce068fe85", "bedroom"],
        ["photo-1600210491369-e753d80a41f3", "living"],
        ["photo-1560185007-cde436f6a4d0", "dining"],
        ["photo-1506377585622-bedcbb027afc", "area"],
        ["photo-1454496522488-7a8e488e8606", "view"]
    ]],
    // Desert Oasis in Dubai
    ["photo-1518684079-3c830dcef090", [
        ["photo-1564501049412-61c2a3083791", "pool"],
        ["photo-1590490360182-c33d57733427", "bedroom"],
        ["photo-1554995207-c18c203602cb", "living"],
        ["photo-1600566752355-35792bedcfea", "bathroom"],
        ["photo-1551882547-ff40c63fe5fa", "sunset"],
        ["photo-1542401886-65d6c61db217", "area"],
        ["photo-1512453979798-5ea266f8880c", "area"],
        ["photo-1518684079-3c830dcef090", "area"]
    ]],
    // Rustic Log Cabin in Montana
    ["photo-1586375300773-8384e3e4916f", [
        ["photo-1587061949409-02df41d5e562", "exterior"],
        ["photo-1617103996702-96ff29b1c467", "living"],
        ["photo-1499916078039-922301b0eb9b", "bedroom"],
        ["photo-1600489000022-c2086d79f9d4", "kitchen"],
        ["photo-1464822759023-fed622ff2c3b", "view"],
        ["photo-1486870591958-9b9d0d1dda99", "view"],
        ["photo-1533575770077-052fa2c609fc", "outdoor"]
    ]],
    // Beachfront Villa in Greece
    ["photo-1602343168117-bb8ffe3e2e9f", [
        ["photo-1523217582562-09d0def993a6", "exterior"],
        ["photo-1498503182468-3b51cbb6cb24", "terrace"],
        ["photo-1505577058444-a3dab90d4253", "living"],
        ["photo-1600573472591-ee6b68d14c68", "bedroom"],
        ["photo-1533105079780-92b9be482077", "area"],
        ["photo-1601581875309-fafbf2d3ed3a", "area"],
        ["photo-1547036967-23d11aacaee0", "beach"]
    ]],
    // Eco-Friendly Treehouse Retreat
    ["photo-1488462237308-ecaa28b729d7", [
        ["photo-1521401830884-6c03c1c87ebb", "exterior"],
        ["photo-1618220179428-22790b461013", "living"],
        ["photo-1615874959474-d609969a20ed", "bedroom"],
        ["photo-1552733407-5d5c46c3bb3b", "area"],
        ["photo-1507041957456-9c397ce39c97", "area"]
    ]],
    // Historic Cottage in Charleston
    ["photo-1587381420270-3e1a5b9e6904", [
        ["photo-1572120360610-d971b9d7767c", "exterior"],
        ["photo-1505691938895-1758d7feb511", "living"],
        ["photo-1617325247661-675ab4b64ae2", "bedroom"],
        ["photo-1601760562234-9814eea6663a", "kitchen"],
        ["photo-1585320806297-9794b3e4eeae", "garden"]
    ]],
    // Modern Apartment in Tokyo
    ["photo-1480796927426-f609979314bd", [
        ["photo-1513407030348-c983a97b98d8", "view"],
        ["photo-1586023492125-27b2c045efd7", "living"],
        ["photo-1600607687126-8a3414349a51", "bedroom"],
        ["photo-1484154218962-a197022b5858", "kitchen"],
        ["photo-1542051841857-5f90071e7989", "area"],
        ["photo-1528360983277-13d401cdc186", "area"],
        ["photo-1480796927426-f609979314bd", "area"]
    ]],
    // Lakefront Cabin in New Hampshire
    ["photo-1578645510447-e20b4311e3ce", [
        ["photo-1595521624992-48a59aef95e3", "exterior"],
        ["photo-1616486338812-3dadae4b4ace", "living"],
        ["photo-1631049307264-da0ec9d70304", "bedroom"],
        ["photo-1507089947368-19c1da9775ae", "kitchen"],
        ["photo-1507371341162-763b5e419408", "view"],
        ["photo-1476820865390-c52aeebb9891", "area"]
    ]],
    // Luxury Villa in the Maldives
    ["photo-1439066615861-d1af74d74000", [
        ["photo-1514282401047-d79a71a590e8", "view"],
        ["photo-1544550581-5f7ceaf7f992", "exterior"],
        ["photo-1602002418082-a4443e081dd1", "living"],
        ["photo-1616594039964-ae9021a400a0", "bedroom"],
        ["photo-1540202404-a2f29016b523", "view"],
        ["photo-1573843981267-be1999ff37cd", "area"],
        ["photo-1544551763-46a013bb70d5", "activity"],
        ["photo-1507525428034-b723cf961d3e", "sunset"]
    ]],
    // Ski Chalet in Aspen
    ["photo-1476514525535-07fb3b4ae5f1", [
        ["photo-1568605114967-8130f3a36994", "exterior"],
        ["photo-1600585154084-4e5fe7c39198", "living"],
        ["photo-1617104678098-de229db51175", "bedroom"],
        ["photo-1600585152220-90363fe7e115", "kitchen"],
        ["photo-1600607688066-890987f18a86", "bathroom"],
        ["photo-1551524559-8af4e6624178", "activity"],
        ["photo-1548777123-e216912df7d8", "area"],
        ["photo-1483728642387-6c3bdd6c93e5", "view"]
    ]],
    // Secluded Beach House in Costa Rica
    ["photo-1499793983690-e29da59ef1c2", [
        ["photo-1499793983690-e29da59ef1c2", "exterior"],
        ["photo-1502672260266-1c1ef2d93688", "living"],
        ["photo-1582719478250-c89cae4dc85b", "bedroom"],
        ["photo-1536708880921-03a9306ec47d", "area"],
        ["photo-1502680390469-be75c86b636f", "activity"],
        ["photo-1505228395891-9a51e7e86bf6", "beach"],
        ["photo-1475924156734-496f6cac6ec1", "sunset"]
    ]]
];

// Photos jo dikh rahi hain unke hisaab se amenities (pool ki photo hai to "pool" bhi likha ho)
const AMENITY_FOR = { pool: "pool", kitchen: "kitchen", terrace: "balcony" };
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const galleryFor = (photos) => photos.map(([id, category]) => ({ url: PHOTO(id), category, ...CREDIT }));

// Jin demo listings mein abhi koi photo list nahi hai, unhe gallery do. Dobara chalane par kuch nahi badalta.
async function applyDemoGalleries(Listing) {
    const noPhotos = { $or: [{ images: { $exists: false } }, { images: { $size: 0 } }] };
    const any = new RegExp(GALLERIES.map(([k]) => escapeRe(k)).join("|"));
    if (!(await Listing.exists({ ...noPhotos, $and: [{ $or: [{ image: any }, { "image.url": any }] }] }))) return 0;
    let n = 0;
    for (const [key, photos] of GALLERIES) {
        const re = new RegExp(escapeRe(key));
        const images = galleryFor(photos);
        const amenities = [...new Set(photos.map(([, c]) => AMENITY_FOR[c]).filter(Boolean))];
        const r = await Listing.collection.updateMany(
            { ...noPhotos, $and: [{ $or: [{ image: re }, { "image.url": re }] }] },
            { $set: { images, image: images[0].url }, ...(amenities.length ? { $addToSet: { amenities: { $each: amenities } } } : {}) });
        n += r.modifiedCount;
    }
    return n;
}

// Seed (sample) listings have Unsplash photos; listings from real hosts have uploaded photos (Cloudinary / uploads).
// Only listings never checked before (no demo value) are marked, so an admin's choice is kept.
async function markDemoListings(Listing) {
    const unsplash = /^https:\/\/images\.unsplash\.com\//;
    const r = await Listing.collection.updateMany(
        { demo: { $exists: false }, $or: [{ image: unsplash }, { "image.url": unsplash }, { "images.0.url": unsplash }] },
        { $set: { demo: true } });
    return r.modifiedCount;
}

module.exports = { GALLERIES, applyDemoGalleries, markDemoListings, galleryFor, PHOTO };
