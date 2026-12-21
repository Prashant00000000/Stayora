// More sample (demo) listings: Scottish castles, Switzerland, glaciers, Himachal, the Amazon, beaches and more.
// Photos come from Wikimedia Commons under free licences (CC BY, CC BY-SA, CC0 or public domain). The licence asks for
// credit, so every photo keeps its author, licence and file page (shown in the photo gallery).
// Like the other sample listings they are demo listings: bookable only through the built-in test checkout, never with
// real money. They get the same host as the existing demo listings (see demoHost), so they can be booked like them.
//
// addMoreListings() runs once per database (marker "seed:more-listings-v1" in joblocks): it inserts only the titles
// that are missing, so it never duplicates and never changes or deletes anything. A listing an admin deletes later
// is not brought back. The first entry in the list gets the newest id, so it shows first under "Newest".
const THUMB = "https://upload.wikimedia.org/wikipedia/commons/thumb/";
const MARKER = "seed:more-listings-v1";

// photos: [thumb path, photo category, credit, file page]
const MORE_LISTINGS = [
    { title: "Turret Suite in a Medieval Castle", location: "Edinburgh, Scotland", country: "United Kingdom", category: "luxury",
      price: 28500, weekendPrice: 32800, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 55.9214, lng: -3.1407,
      amenities: ["wifi","geyser","breakfast","tv","security"],
      description: "Sleep inside the stone walls of a 15th-century castle on the edge of Edinburgh. The turret suite has a four-poster bed, a log fire and windows over the old courtyard. The Royal Mile is a 15-minute drive away.",
      photos: [
        ["1/10/Edinburgh_Craigmillar_Castle_02.JPG/1280px-Edinburgh_Craigmillar_Castle_02.JPG", "exterior", "Ad Meskens · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Edinburgh_Craigmillar_Castle_02.JPG"],
        ["c/cf/Church_spire_in_front_of_Edinburgh_Castle_in_autumn%2C_Edinburgh_%282026-11-09%2C_LDLT1509%29.jpg/1280px-Church_spire_in_front_of_Edinburgh_Castle_in_autumn%2C_Edinburgh_%282026-11-09%2C_LDLT1509%29.jpg", "area", "Ludovic Delot · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Church_spire_in_front_of_Edinburgh_Castle_in_autumn,_Edinburgh_(2026-11-09,_LDLT1509).jpg"],
        ["5/55/Calton_Hill_Edinburgh_Dn_ideann_Scotland_Alba_UK_%2841220997581%29.jpg/1280px-Calton_Hill_Edinburgh_Dn_ideann_Scotland_Alba_UK_%2841220997581%29.jpg", "view", "bryan... · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Calton_Hill_Edinburgh_Dn_ideann_Scotland_Alba_UK_(41220997581).jpg"]
      ] },
    { title: "Lauterbrunnen Chalet with Waterfall View", location: "Lauterbrunnen", country: "Switzerland", category: "mountain",
      price: 32000, weekendPrice: 36800, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 46.593, lng: 7.908,
      amenities: ["wifi","kitchen","balcony","geyser","parking"],
      description: "A wooden chalet in the valley of 72 waterfalls, with Staubbach Falls in view from the balcony. Take the cogwheel train to Wengen and Mürren straight from the village.",
      photos: [
        ["7/7c/1_lauterbrunnen_valley_2012.jpg/1280px-1_lauterbrunnen_valley_2012.jpg", "view", "chensiyuan · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:1_lauterbrunnen_valley_2012.jpg"],
        ["c/cc/C4.33_Wengen.jpg/1280px-C4.33_Wengen.jpg", "area", "Falk2 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:C4.33_Wengen.jpg"],
        ["7/75/C4.31_M%C3%BCrren.jpg/1280px-C4.31_M%C3%BCrren.jpg", "activity", "Falk2 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:C4.31_M%C3%BCrren.jpg"]
      ] },
    { title: "Glacier Lagoon Cabin", location: "Jökulsárlón", country: "Iceland", category: "camping",
      price: 29000, weekendPrice: 33400, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 64.048, lng: -16.179,
      amenities: ["wifi","geyser","kitchen","parking"],
      description: "A glass-roofed cabin a few minutes from the glacier lagoon where icebergs drift out to sea. See seals, walk Diamond Beach and, in winter, watch the northern lights from bed.",
      photos: [
        ["3/31/2022-05-27_17-19-29_Island_-_Fagurh%C3%B3lsm%C3%BDri_78.0.jpg/1280px-2022-05-27_17-19-29_Island_-_Fagurh%C3%B3lsm%C3%BDri_78.0.jpg", "view", "Hansueli Krapf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2022-05-27_17-19-29_Island_-_Fagurh%C3%B3lsm%C3%BDri_78.0.jpg"],
        ["8/87/Ice%2C_a_lot_of_ice_-_Flickr_-_anieto2k.jpg/1280px-Ice%2C_a_lot_of_ice_-_Flickr_-_anieto2k.jpg", "area", "Andrés Nieto Porras from Palma de Mallorca, España · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ice,_a_lot_of_ice_-_Flickr_-_anieto2k.jpg"],
        ["8/8a/Heinabergsj%C3%B6kull_%2838322450122%29.jpg/1280px-Heinabergsj%C3%B6kull_%2838322450122%29.jpg", "activity", "Markus Trienke · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Heinabergsj%C3%B6kull_(38322450122).jpg"]
      ] },
    { title: "Riverside Cottage in Kasol", location: "Kasol, Himachal Pradesh", country: "India", category: "mountain",
      price: 2800, weekendPrice: 3200, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 32.01, lng: 77.315,
      amenities: ["wifi","geyser","kitchen","balcony"],
      description: "A wooden cottage on the bank of the Parvati River, with pine forest behind and the sound of water all night. Cafés, the Manikaran gurudwara and the trek to Kheerganga are close by.",
      photos: [
        ["8/87/Kasol_village.jpg/1280px-Kasol_village.jpg", "area", "Alok Kumar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kasol_village.jpg"],
        ["b/ba/Barshaini.jpg/1280px-Barshaini.jpg", "view", "Vishrutpanday · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Barshaini.jpg"],
        ["2/29/Gurdwara_Manikaran.jpg/1280px-Gurdwara_Manikaran.jpg", "area", "Shrayash29 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gurdwara_Manikaran.jpg"]
      ] },
    { title: "Riverside Jungle Lodge in Tambopata", location: "Puerto Maldonado", country: "Peru", category: "camping",
      price: 11500, weekendPrice: 13200, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: -12.836, lng: -69.286,
      amenities: ["breakfast","firstaid"],
      description: "A thatched lodge on the Tambopata River, deep in the Peruvian Amazon. Watch macaws at a clay lick, walk canopy bridges and look for caimans on a night boat ride.",
      photos: [
        ["0/07/Vistas_de_la_reserva_ecol%C3%B3gica_Taricaya_07.jpg/1280px-Vistas_de_la_reserva_ecol%C3%B3gica_Taricaya_07.jpg", "area", "Carlo Brescia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Vistas_de_la_reserva_ecol%C3%B3gica_Taricaya_07.jpg"],
        ["d/dd/Araracanga-PARNA_do_Juruena-Rafael_Mitsuo%28001%29.jpg/1280px-Araracanga-PARNA_do_Juruena-Rafael_Mitsuo%28001%29.jpg", "activity", "Rafael Mitsuo · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Araracanga-PARNA_do_Juruena-Rafael_Mitsuo(001).jpg"]
      ] },
    { title: "Havelock Island Beach Hut", location: "Havelock Island, Andaman", country: "India", category: "beach",
      price: 4600, weekendPrice: 5300, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 11.984, lng: 92.951,
      amenities: ["wifi","ac","breakfast","geyser"],
      description: "A bamboo hut steps from Radhanagar Beach, one of Asia's best beaches. Scuba dive at Elephant Beach, kayak through mangroves and watch the sunset over the Andaman Sea.",
      photos: [
        ["7/74/Radha_Nagar_beach_%2C_Havelock_Island%2C_Andamn%2CIndia.JPG/1280px-Radha_Nagar_beach_%2C_Havelock_Island%2C_Andamn%2CIndia.JPG", "beach", "Harvinder Chandigarh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Radha_Nagar_beach_,_Havelock_Island,_Andamn,India.JPG"],
        ["2/29/Havelock_%28Andaman_Islands%29%2C_RTW_2012_%288410440091%29.jpg/1280px-Havelock_%28Andaman_Islands%29%2C_RTW_2012_%288410440091%29.jpg", "view", "Ana Raquel S. Hernandes from Sao Paulo, Brazil · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Havelock_(Andaman_Islands),_RTW_2012_(8410440091).jpg"],
        ["b/b6/Neil_%28Andaman_Islands%29%2C_RTW_2012_%288410920345%29.jpg/1280px-Neil_%28Andaman_Islands%29%2C_RTW_2012_%288410920345%29.jpg", "activity", "Ana Raquel S. Hernandes from Sao Paulo, Brazil · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Neil_(Andaman_Islands),_RTW_2012_(8410920345).jpg"]
      ] },
    { title: "Dal Lake Houseboat", location: "Srinagar, Kashmir", country: "India", category: "lake",
      price: 4800, weekendPrice: 5500, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 34.1, lng: 74.86,
      amenities: ["wifi","geyser","breakfast","tv"],
      description: "A hand-carved cedar houseboat on Dal Lake with a balcony over the water. Ride a shikara at sunrise to the floating market and visit the Mughal gardens.",
      photos: [
        ["d/d4/Dal_Lake%27s_sunset_tour_on_a_shikara_-_Srinagar_%289967037416%29.jpg/1280px-Dal_Lake%27s_sunset_tour_on_a_shikara_-_Srinagar_%289967037416%29.jpg", "area", "Fulvio Spada from Torino, Italy · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dal_Lake%27s_sunset_tour_on_a_shikara_-_Srinagar_(9967037416).jpg"],
        ["a/af/Dal_Lake_2.jpg/1280px-Dal_Lake_2.jpg", "activity", "Ayon Tarafdar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dal_Lake_2.jpg"],
        ["f/fd/Marble_pavilion%2C_Shalimar_bagh%2C_Srinagar.jpg/1280px-Marble_pavilion%2C_Shalimar_bagh%2C_Srinagar.jpg", "area", "Rohit14400 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Marble_pavilion,_Shalimar_bagh,_Srinagar.jpg"]
      ] },
    { title: "Castle-View Apartment on the Royal Mile", location: "Edinburgh, Scotland", country: "United Kingdom", category: "city",
      price: 14500, weekendPrice: 16700, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 55.95, lng: -3.188,
      amenities: ["wifi","kitchen","washer","geyser","tv","workspace"],
      description: "A bright two-bedroom flat in a restored Old Town tenement, with the castle in view from the living room. Walk to the Royal Mile, Victoria Street and Princes Street Gardens.",
      photos: [
        ["e/e0/Edinburgh_Castle_seen_through_autumn_trees_from_Princes_Street_Gardens%2C_Edinburgh_%282026-11-09%2C_LDLT1495%29.jpg/1280px-Edinburgh_Castle_seen_through_autumn_trees_from_Princes_Street_Gardens%2C_Edinburgh_%282026-11-09%2C_LDLT1495%29.jpg", "view", "Ludovic Delot · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_seen_through_autumn_trees_from_Princes_Street_Gardens,_Edinburgh_(2026-11-09,_LDLT1495).jpg"],
        ["1/1b/Colourful_shopfronts_on_Victoria_Street%2C_Edinburgh_%282026-11-08%2C_LDLT0166%29.jpg/1280px-Colourful_shopfronts_on_Victoria_Street%2C_Edinburgh_%282026-11-08%2C_LDLT0166%29.jpg", "area", "Ludovic Delot · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Colourful_shopfronts_on_Victoria_Street,_Edinburgh_(2026-11-08,_LDLT0166).jpg"],
        ["6/6b/2017-08-26_09-09_Schottland_055_Edinburgh%2C_The_Royal_Mile_%2837570733466%29.jpg/1280px-2017-08-26_09-09_Schottland_055_Edinburgh%2C_The_Royal_Mile_%2837570733466%29.jpg", "area", "Allie_Caulfield · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2017-08-26_09-09_Schottland_055_Edinburgh,_The_Royal_Mile_(37570733466).jpg"]
      ] },
    { title: "Matterhorn View Chalet", location: "Zermatt", country: "Switzerland", category: "luxury",
      price: 48000, weekendPrice: 55200, guests: 6, bedrooms: 3, beds: 3, bathrooms: 3, lat: 46.0207, lng: 7.7491,
      amenities: ["wifi","kitchen","balcony","geyser","tv","breakfast"],
      description: "A car-free village, a sauna and the Matterhorn framed in the living-room window. Ski in winter, hike to the Riffelsee in summer, and ride the Gornergrat railway any time.",
      photos: [
        ["c/c4/043_Matterhorn_reflecting_in_Stellisee_at_sunset_Photo_by_Giles_Laurent.jpg/1280px-043_Matterhorn_reflecting_in_Stellisee_at_sunset_Photo_by_Giles_Laurent.jpg", "view", "Giles Laurent · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:043_Matterhorn_reflecting_in_Stellisee_at_sunset_Photo_by_Giles_Laurent.jpg"],
        ["e/e0/Cervino_svizzero.jpg/1280px-Cervino_svizzero.jpg", "area", "Q57320342 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cervino_svizzero.jpg"],
        ["2/28/Breithorn_chain_view_close_to_the_Riffelsee.jpg/1280px-Breithorn_chain_view_close_to_the_Riffelsee.jpg", "activity", "Deralpinbergsteiger · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Breithorn_chain_view_close_to_the_Riffelsee.jpg"]
      ] },
    { title: "Perito Moreno Glacier Lodge", location: "El Calafate", country: "Argentina", category: "mountain",
      price: 22500, weekendPrice: 25900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: -50.34, lng: -72.265,
      amenities: ["wifi","breakfast","geyser","parking"],
      description: "A lodge on the shore of Lago Argentino in Patagonia. Watch walls of ice crash from the Perito Moreno Glacier, go on an ice trek and end the day with an Argentine asado.",
      photos: [
        ["d/df/2013-02-26_Perito_Moreno_Glacier%2C_%E3%83%9A%E3%83%AA%E3%83%88%E3%83%A2%E3%83%AC%E3%83%8E%E6%B0%B7%E6%B2%B3%2C_Patagonia.jpg/1280px-2013-02-26_Perito_Moreno_Glacier%2C_%E3%83%9A%E3%83%AA%E3%83%88%E3%83%A2%E3%83%AC%E3%83%8E%E6%B0%B7%E6%B2%B3%2C_Patagonia.jpg", "view", "veroyama · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2013-02-26_Perito_Moreno_Glacier,_%E3%83%9A%E3%83%AA%E3%83%88%E3%83%A2%E3%83%AC%E3%83%8E%E6%B0%B7%E6%B2%B3,_Patagonia.jpg"],
        ["7/73/Another_blue_lake_Fitz_Roy_Trail_Parque_Nacional_Los_Glaciares_El_Chalten_Argentina.jpg/1280px-Another_blue_lake_Fitz_Roy_Trail_Parque_Nacional_Los_Glaciares_El_Chalten_Argentina.jpg", "activity", "amanderson2 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Another_blue_lake_Fitz_Roy_Trail_Parque_Nacional_Los_Glaciares_El_Chalten_Argentina.jpg"]
      ] },
    { title: "Kheerganga Trek Camp", location: "Kheerganga, Parvati Valley", country: "India", category: "camping",
      price: 1600, weekendPrice: 1800, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 31.994, lng: 77.512,
      amenities: ["breakfast","firstaid"],
      description: "Alpine tents at 2,950 m at the top of the Kheerganga trek. Soak in the natural hot spring, eat dal-chawal under the stars and wake up to snow peaks all around.",
      photos: [
        ["2/2f/Kheer_Ganga.jpg/1280px-Kheer_Ganga.jpg", "area", "Malay Gupta · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kheer_Ganga.jpg"],
        ["3/38/Parvati_Valley%2C_Himachal_Pradesh.jpg/1280px-Parvati_Valley%2C_Himachal_Pradesh.jpg", "view", "Gurpreet Singh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Parvati_Valley,_Himachal_Pradesh.jpg"],
        ["4/43/Tosh_in_Monsoon%2C_July_2017.jpg/1280px-Tosh_in_Monsoon%2C_July_2017.jpg", "area", "Rahulsetiya94 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tosh_in_Monsoon,_July_2017.jpg"]
      ] },
    { title: "Yasuni Rainforest Eco-Lodge", location: "Napo, Yasuní", country: "Ecuador", category: "countryside",
      price: 12500, weekendPrice: 14400, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: -0.99, lng: -75.8,
      amenities: ["breakfast","firstaid"],
      description: "An eco-lodge on a black-water lagoon in one of the most biodiverse places on Earth. Climb the canopy tower, paddle with river dolphins and fall asleep to the jungle.",
      photos: [
        ["3/35/Bactris_Palm_Sunset.jpg/1280px-Bactris_Palm_Sunset.jpg", "view", "Lauren Whitehurst · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bactris_Palm_Sunset.jpg"],
        ["4/40/4_day_trip_to_La_Selva_Lodge_on_the_Napo_River_in_the_Amazon_jungle_of_E._Ecuador_-_lush_riverside_foliage_-_%2826593478720%29.jpg/1280px-4_day_trip_to_La_Selva_Lodge_on_the_Napo_River_in_the_Amazon_jungle_of_E._Ecuador_-_lush_riverside_foliage_-_%2826593478720%29.jpg", "area", "Murray Foubister · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:4_day_trip_to_La_Selva_Lodge_on_the_Napo_River_in_the_Amazon_jungle_of_E._Ecuador_-_lush_riverside_foliage_-_(26593478720).jpg"]
      ] },
    { title: "Palolem Beach Cottage", location: "Palolem, Goa", country: "India", category: "beach",
      price: 3900, weekendPrice: 4500, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 15.01, lng: 74.023,
      amenities: ["wifi","ac","breakfast","geyser"],
      description: "A wooden cottage on the crescent-shaped Palolem beach in South Goa. Calm water for swimming, dolphin boat trips and silent-disco nights.",
      photos: [
        ["e/e9/Beach_shack_at_sunset%2C_Palolem%2C_Goa.jpg/1280px-Beach_shack_at_sunset%2C_Palolem%2C_Goa.jpg", "beach", "Niranjan Ramamurthy · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Beach_shack_at_sunset,_Palolem,_Goa.jpg"],
        ["7/7d/Sunset_at_Agonda_Beach.jpg/1280px-Sunset_at_Agonda_Beach.jpg", "sunset", "Mahabalaindia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sunset_at_Agonda_Beach.jpg"],
        ["3/3e/Cabo_da_Rama_Fort%2C_South_Goa.jpg/1280px-Cabo_da_Rama_Fort%2C_South_Goa.jpg", "area", "Rupeshsarkar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cabo_da_Rama_Fort,_South_Goa.jpg"]
      ] },
    { title: "Munnar Tea Estate Bungalow", location: "Munnar, Kerala", country: "India", category: "farm",
      price: 6200, weekendPrice: 7100, guests: 6, bedrooms: 3, beds: 3, bathrooms: 2, lat: 10.0889, lng: 77.0595,
      amenities: ["wifi","geyser","kitchen","parking","breakfast"],
      description: "A planter's bungalow in the middle of rolling tea gardens. Take a tea-factory tour, see the Nilgiri tahr at Eravikulam and wake up above the clouds.",
      photos: [
        ["9/9a/Eravikulam_National_Park-Anamudi-WUS07173.jpg/1280px-Eravikulam_National_Park-Anamudi-WUS07173.jpg", "view", "Rainer Halama · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Eravikulam_National_Park-Anamudi-WUS07173.jpg"],
        ["a/ae/Eravikulam_National_Park_DSC_0314.jpg/1280px-Eravikulam_National_Park_DSC_0314.jpg", "activity", "Ranjithsiji · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Eravikulam_National_Park_DSC_0314.jpg"]
      ] },
    { title: "Lochside Castle Stay at Eilean Donan", location: "Dornie, Scotland", country: "United Kingdom", category: "lake",
      price: 26000, weekendPrice: 29900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 57.274, lng: -5.516,
      amenities: ["wifi","geyser","parking","breakfast","tv"],
      description: "A stone cottage on the shore of Loch Duich, looking straight at one of Scotland's most photographed castles. Misty mornings, quiet evenings and the Isle of Skye an hour away.",
      photos: [
        ["5/5b/20210818_Eilean_Donan_Castle-9444.jpg/1280px-20210818_Eilean_Donan_Castle-9444.jpg", "exterior", "Balon Greyjoy · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20210818_Eilean_Donan_Castle-9444.jpg"],
        ["9/97/An_Leth-allt_through_Coire_Dhuinnid_%28Loch_Duich%29_-_geograph.org.uk_-_6327020.jpg/1280px-An_Leth-allt_through_Coire_Dhuinnid_%28Loch_Duich%29_-_geograph.org.uk_-_6327020.jpg", "view", "Colin Park · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:An_Leth-allt_through_Coire_Dhuinnid_(Loch_Duich)_-_geograph.org.uk_-_6327020.jpg"],
        ["d/da/20210817_Quiraing-9184.jpg/1280px-20210817_Quiraing-9184.jpg", "area", "Balon Greyjoy · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20210817_Quiraing-9184.jpg"]
      ] },
    { title: "Grindelwald Alpine Cabin under the Eiger", location: "Grindelwald", country: "Switzerland", category: "mountain",
      price: 27000, weekendPrice: 31000, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 46.624, lng: 8.041,
      amenities: ["wifi","kitchen","balcony","geyser","parking"],
      description: "A pine cabin on the meadows above Grindelwald with the Eiger north face across the valley. The gondola to First and the Bachalpsee lake hike start ten minutes away.",
      photos: [
        ["2/2c/048_Eiger_at_end_of_Sunset_Photo_by_Giles_Laurent.jpg/1280px-048_Eiger_at_end_of_Sunset_Photo_by_Giles_Laurent.jpg", "view", "Giles Laurent · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:048_Eiger_at_end_of_Sunset_Photo_by_Giles_Laurent.jpg"],
        ["5/5f/Bachsee_and_Wetterhorn_%2851097014093%29.jpg/1280px-Bachsee_and_Wetterhorn_%2851097014093%29.jpg", "activity", "Christoph Strässler from Oberdorf BL, Schweiz · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bachsee_and_Wetterhorn_(51097014093).jpg"],
        ["9/96/2025-08-22_-_Grindelwald_-_001.jpg/1280px-2025-08-22_-_Grindelwald_-_001.jpg", "area", "Oleg Yunakov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025-08-22_-_Grindelwald_-_001.jpg"]
      ] },
    { title: "Mendenhall Glacier Cabin", location: "Juneau, Alaska", country: "United States", category: "lake",
      price: 25500, weekendPrice: 29300, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 58.416, lng: -134.545,
      amenities: ["wifi","kitchen","parking","geyser","pets"],
      description: "A timber cabin near Mendenhall Lake with the glacier and Nugget Falls in view. Kayak among icebergs, spot bald eagles and watch whales on a day trip from Juneau.",
      photos: [
        ["5/5d/1_Face_Mendenhall_Glacier_gf945.jpg/1280px-1_Face_Mendenhall_Glacier_gf945.jpg", "view", "Gillfoto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:1_Face_Mendenhall_Glacier_gf945.jpg"],
        ["b/b8/Clouds_hang_over_Mendenhall_Glacier_and_Mendenhall_Lake.jpg/1280px-Clouds_hang_over_Mendenhall_Glacier_and_Mendenhall_Lake.jpg", "area", "Ben Hohenstatt · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Clouds_hang_over_Mendenhall_Glacier_and_Mendenhall_Lake.jpg"],
        ["f/f7/Juneau_Blueberry_1986_NC14.jpg/1280px-Juneau_Blueberry_1986_NC14.jpg", "activity", "Gillfoto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Juneau_Blueberry_1986_NC14.jpg"]
      ] },
    { title: "Old Manali Apple Orchard Homestay", location: "Old Manali, Himachal Pradesh", country: "India", category: "farm",
      price: 3400, weekendPrice: 3900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 32.256, lng: 77.174,
      amenities: ["wifi","geyser","kitchen","breakfast","parking"],
      description: "A family homestay inside an apple orchard in Old Manali. Pick apples in season, walk to Hadimba Temple through the deodar forest and try the cafés along Manu Temple Road.",
      photos: [
        ["5/5b/Vashisht_%2828322036940%29.jpg/1280px-Vashisht_%2828322036940%29.jpg", "area", "Ashwin Kumar from Bangalore, India · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Vashisht_(28322036940).jpg"],
        ["7/78/Hadimba_Devi_Temple%2C_Hidimba_Devi_Temple_Dhungari_Temple_Manali_and_around_vrtmrgmpksk_%2814%29.jpg/1280px-Hadimba_Devi_Temple%2C_Hidimba_Devi_Temple_Dhungari_Temple_Manali_and_around_vrtmrgmpksk_%2814%29.jpg", "area", "Vinayaraj · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hadimba_Devi_Temple,_Hidimba_Devi_Temple_Dhungari_Temple_Manali_and_around_vrtmrgmpksk_(14).jpg"],
        ["2/27/A_Tributary_of_Parvati_river%2C_Nov21.jpg/1280px-A_Tributary_of_Parvati_river%2C_Nov21.jpg", "garden", "Sammandi · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_Tributary_of_Parvati_river,_Nov21.jpg"]
      ] },
    { title: "Overwater Villa in the Maldives", location: "North Malé Atoll", country: "Maldives", category: "luxury",
      price: 62000, weekendPrice: 71300, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 4.3, lng: 73.5,
      amenities: ["wifi","ac","breakfast","tv","pool"],
      description: "A private villa on stilts over a turquoise lagoon, with steps straight into the water. Snorkel with reef fish and turtles, and eat dinner on the sand.",
      photos: [
        ["8/8f/Tetiana_Stepanets_sitting_on_a_jetty_above_the_lagoon%2C_Maldives_%28DSC05168%29.jpg/1280px-Tetiana_Stepanets_sitting_on_a_jetty_above_the_lagoon%2C_Maldives_%28DSC05168%29.jpg", "area", "Tetiana Stepanets · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tetiana_Stepanets_sitting_on_a_jetty_above_the_lagoon,_Maldives_(DSC05168).jpg"],
        ["7/73/Bathala_%28Maldives%29_8.JPG/1280px-Bathala_%28Maldives%29_8.JPG", "beach", "Gzzz · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bathala_(Maldives)_8.JPG"],
        ["1/19/Malediven_Aarah.jpg/1280px-Malediven_Aarah.jpg", "view", "Mekzholan · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Malediven_Aarah.jpg"]
      ] },
    { title: "Varkala Cliff Villa", location: "Varkala, Kerala", country: "India", category: "beach",
      price: 5400, weekendPrice: 6200, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 8.733, lng: 76.703,
      amenities: ["wifi","ac","kitchen","pool","breakfast"],
      description: "A villa on the red cliffs of Varkala with the Arabian Sea below. Ayurvedic massages, cliff-top cafés and a short walk down to the beach.",
      photos: [
        ["6/6d/Varkala_Cliff_Sunset_by_KS.jpg/1280px-Varkala_Cliff_Sunset_by_KS.jpg", "beach", "Krissubh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Varkala_Cliff_Sunset_by_KS.jpg"],
        ["d/dc/Kerala_back_waters_image.jpg/1280px-Kerala_back_waters_image.jpg", "activity", "Sai Harsha chimmiri · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kerala_back_waters_image.jpg"]
      ] },
    { title: "Coorg Coffee Plantation Stay", location: "Madikeri, Coorg", country: "India", category: "farm",
      price: 4400, weekendPrice: 5100, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 12.4244, lng: 75.7382,
      amenities: ["wifi","geyser","kitchen","parking","breakfast","pets"],
      description: "A homestay on a working coffee and pepper estate. Walk the plantation with the owner, visit Abbey Falls and drink coffee picked a few metres from your room.",
      photos: [
        ["6/64/Coffea_canephora_at_Aanakkulam.jpg/1280px-Coffea_canephora_at_Aanakkulam.jpg", "view", "Jeevan Jose, Kerala, India · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Coffea_canephora_at_Aanakkulam.jpg"],
        ["f/f2/A_waterfall_at_Coorg.jpg/1280px-A_waterfall_at_Coorg.jpg", "activity", "Srichakra Pranav · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_waterfall_at_Coorg.jpg"],
        ["4/43/A_beautiful_scenic_view_of_the_western_ghats_during_golden_hour.jpg/1280px-A_beautiful_scenic_view_of_the_western_ghats_during_golden_hour.jpg", "area", "Sreerag Santhosh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_beautiful_scenic_view_of_the_western_ghats_during_golden_hour.jpg"]
      ] },
    { title: "Clifftop Castle Retreat by Dunnottar", location: "Stonehaven, Scotland", country: "United Kingdom", category: "countryside",
      price: 17500, weekendPrice: 20100, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 56.946, lng: -2.197,
      amenities: ["wifi","kitchen","parking","geyser","pets"],
      description: "A cosy cottage on the cliffs near the ruins of Dunnottar Castle. Walk the coastal path at sunrise, watch seabirds over the North Sea and have fish and chips in Stonehaven harbour.",
      photos: [
        ["5/5e/%2B_3_Kilometer_s%C3%BCdlich_der_Stadt_Stonehaven_liegt_Dunnottar_Castle._09.jpg/1280px-%2B_3_Kilometer_s%C3%BCdlich_der_Stadt_Stonehaven_liegt_Dunnottar_Castle._09.jpg", "exterior", "Holger Uwe Schmitt · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:%2B_3_Kilometer_s%C3%BCdlich_der_Stadt_Stonehaven_liegt_Dunnottar_Castle._09.jpg"],
        ["8/89/Boats%2C_inner_dock%2C_Stonehaven_harbour_-_geograph.org.uk_-_7355465.jpg/1280px-Boats%2C_inner_dock%2C_Stonehaven_harbour_-_geograph.org.uk_-_7355465.jpg", "area", "Bill Harrison · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Boats,_inner_dock,_Stonehaven_harbour_-_geograph.org.uk_-_7355465.jpg"],
        ["a/aa/Sea_cliffs_at_Fowlsheugh_nature_reserve.jpg/1280px-Sea_cliffs_at_Fowlsheugh_nature_reserve.jpg", "view", "Thomas Fuhrmann · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sea_cliffs_at_Fowlsheugh_nature_reserve.jpg"]
      ] },
    { title: "Lake Lucerne Villa", location: "Lucerne", country: "Switzerland", category: "villa",
      price: 39000, weekendPrice: 44900, guests: 8, bedrooms: 4, beds: 4, bathrooms: 3, lat: 47.05, lng: 8.3093,
      amenities: ["wifi","kitchen","parking","balcony","tv","washer"],
      description: "A lakeside villa with its own jetty and views of Mount Pilatus. Stroll to the Chapel Bridge, take a steamer across the lake and ride the world's steepest cogwheel railway.",
      photos: [
        ["9/90/20240906.Lake_Lucerne.-011.jpg/1280px-20240906.Lake_Lucerne.-011.jpg", "view", "Bybbisch94 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20240906.Lake_Lucerne.-011.jpg"],
        ["8/80/20240906.Ansichten_von_Luzern.-016.3.jpg/1280px-20240906.Ansichten_von_Luzern.-016.3.jpg", "area", "Bybbisch94 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20240906.Ansichten_von_Luzern.-016.3.jpg"],
        ["b/ba/Pilatus_from_Weggis.jpg/1280px-Pilatus_from_Weggis.jpg", "activity", "Paradise Chronicle · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pilatus_from_Weggis.jpg"]
      ] },
    { title: "Fjord and Glacier House", location: "Olden, Nordfjord", country: "Norway", category: "lake",
      price: 27500, weekendPrice: 31600, guests: 6, bedrooms: 3, beds: 3, bathrooms: 2, lat: 61.837, lng: 6.807,
      amenities: ["wifi","kitchen","parking","balcony","geyser"],
      description: "A red wooden house on the Nordfjord with glacier-fed lakes all around. Walk to the Briksdal Glacier, ride the Loen Skylift and swim in the clear fjord in summer.",
      photos: [
        ["c/c3/River_of_Briksdal_glacier.jpg/1280px-River_of_Briksdal_glacier.jpg", "activity", "Olga1969 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:River_of_Briksdal_glacier.jpg"],
        ["0/0c/Oldebukta_%26_Nordfjord.JPG/1280px-Oldebukta_%26_Nordfjord.JPG", "view", "Ximonic, Simo Räsänen · CC BY 2.5 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Oldebukta_%26_Nordfjord.JPG"],
        ["6/61/00_3378_Melkevollbreen_Glacier_%28Norway%29.jpg/1280px-00_3378_Melkevollbreen_Glacier_%28Norway%29.jpg", "area", "W. Bulach · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:00_3378_Melkevollbreen_Glacier_(Norway).jpg"]
      ] },
    { title: "Solang Valley Ski Chalet", location: "Solang Valley, Manali", country: "India", category: "mountain",
      price: 5200, weekendPrice: 6000, guests: 6, bedrooms: 3, beds: 3, bathrooms: 2, lat: 32.316, lng: 77.157,
      amenities: ["wifi","geyser","kitchen","parking","balcony","backup"],
      description: "A chalet at the foot of the Solang ski slopes. Ski and snowboard in winter, paraglide and ride the ropeway in summer, and drive up to the Atal Tunnel and Sissu.",
      photos: [
        ["4/49/Himalayas_as_seen_from_Solang.jpg/1280px-Himalayas_as_seen_from_Solang.jpg", "view", "Chinchu.c · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Himalayas_as_seen_from_Solang.jpg"],
        ["5/59/Sissu_Lake%2C_Lahaul%2C_Himachal_Pradesh%2C_India.jpg/1280px-Sissu_Lake%2C_Lahaul%2C_Himachal_Pradesh%2C_India.jpg", "activity", "UnpetitproleX · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sissu_Lake,_Lahaul,_Himachal_Pradesh,_India.jpg"]
      ] },
    { title: "Om Beach Camp in Gokarna", location: "Gokarna, Karnataka", country: "India", category: "camping",
      price: 1700, weekendPrice: 2000, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 14.519, lng: 74.317,
      amenities: ["breakfast","firstaid"],
      description: "Beach tents on the Om-shaped bay of Gokarna. Walk the beach trek to Half Moon and Paradise beaches and watch a fiery sunset from the rocks.",
      photos: [
        ["4/44/Om_Rock_Cafe.jpg/1280px-Om_Rock_Cafe.jpg", "beach", "Alexey Komarov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Om_Rock_Cafe.jpg"],
        ["7/79/Gokarna%2C_February%2C_2018-7.jpg/1280px-Gokarna%2C_February%2C_2018-7.jpg", "area", "Alexey Komarov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gokarna,_February,_2018-7.jpg"],
        ["0/06/Kudle_beach.jpg/1280px-Kudle_beach.jpg", "sunset", "Shveta.js · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kudle_beach.jpg"]
      ] },
    { title: "Cappadocia Cave Suite", location: "Göreme, Cappadocia", country: "Turkey", category: "luxury",
      price: 18500, weekendPrice: 21300, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 38.643, lng: 34.829,
      amenities: ["wifi","ac","breakfast","geyser","balcony"],
      description: "A suite carved into the soft rock of Göreme, with a terrace for watching hundreds of hot-air balloons at sunrise. Explore fairy chimneys and underground cities.",
      photos: [
        ["d/d2/Capadoccia_Aug_2023_13_51_26_805000.jpeg/1280px-Capadoccia_Aug_2023_13_51_26_805000.jpeg", "view", "Robot8A · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Capadoccia_Aug_2023_13_51_26_805000.jpeg"],
        ["9/92/G%C3%B6reme%2C_Nev%C5%9Fehir_02.jpg/1280px-G%C3%B6reme%2C_Nev%C5%9Fehir_02.jpg", "area", "Gökhan Can · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:G%C3%B6reme,_Nev%C5%9Fehir_02.jpg"],
        ["6/62/U%C3%A7hisar_Cave_house_and_Caf%C3%A9.jpg/1280px-U%C3%A7hisar_Cave_house_and_Caf%C3%A9.jpg", "area", "prilfish · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:U%C3%A7hisar_Cave_house_and_Caf%C3%A9.jpg"]
      ] },
    { title: "Loch Ness Castle Cottage", location: "Drumnadrochit, Scotland", country: "United Kingdom", category: "lake",
      price: 16000, weekendPrice: 18400, guests: 4, bedrooms: 2, beds: 3, bathrooms: 1, lat: 57.324, lng: -4.442,
      amenities: ["wifi","kitchen","parking","geyser","balcony"],
      description: "A Highland cottage above Loch Ness with the ruins of Urquhart Castle below. Take a boat on the loch, hike the Great Glen Way and keep an eye out for Nessie.",
      photos: [
        ["4/4f/20210818_Urquhart_Castle-9535.jpg/1280px-20210818_Urquhart_Castle-9535.jpg", "exterior", "Balon Greyjoy · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20210818_Urquhart_Castle-9535.jpg"],
        ["a/aa/Borlum_Bay%2C_Loch_Ness_-_geograph.org.uk_-_1779187.jpg/1280px-Borlum_Bay%2C_Loch_Ness_-_geograph.org.uk_-_1779187.jpg", "view", "Ian Stewart · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Borlum_Bay,_Loch_Ness_-_geograph.org.uk_-_1779187.jpg"],
        ["5/53/2020-10-17-Glencoe_1995-1642.jpg/1280px-2020-10-17-Glencoe_1995-1642.jpg", "area", "Superbass · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2020-10-17-Glencoe_1995-1642.jpg"]
      ] },
    { title: "Lakefront Apartment near Chillon Castle", location: "Montreux", country: "Switzerland", category: "lake",
      price: 23500, weekendPrice: 27000, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 46.414, lng: 6.927,
      amenities: ["wifi","kitchen","balcony","tv","ac"],
      description: "A sunny flat on Lake Geneva with the Alps across the water. Walk the lakeside promenade to Chillon Castle and spend an afternoon in the Lavaux vineyards.",
      photos: [
        ["8/89/Gothic_shot_of_Ch%C3%A2teau_de_Chillon.jpg/1280px-Gothic_shot_of_Ch%C3%A2teau_de_Chillon.jpg", "area", "B.nehemie · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gothic_shot_of_Ch%C3%A2teau_de_Chillon.jpg"],
        ["6/66/GLAM_on_Tour_Montreux_2022_02.jpg/1280px-GLAM_on_Tour_Montreux_2022_02.jpg", "view", "Adoscam · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:GLAM_on_Tour_Montreux_2022_02.jpg"],
        ["7/7e/Autumn_in_the_vineyards_%2844914504795%29.jpg/1280px-Autumn_in_the_vineyards_%2844914504795%29.jpg", "activity", "visamatti · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Autumn_in_the_vineyards_(44914504795).jpg"]
      ] },
    { title: "Snow-View Villa in Manali", location: "Manali, Himachal Pradesh", country: "India", category: "villa",
      price: 7800, weekendPrice: 9000, guests: 8, bedrooms: 4, beds: 4, bathrooms: 3, lat: 32.243, lng: 77.189,
      amenities: ["wifi","geyser","kitchen","parking","tv","backup","balcony"],
      description: "A stone-and-wood villa above the Beas River with snow peaks from every bedroom. Perfect for groups: big living room, bonfire area and a cook on request.",
      photos: [
        ["e/ed/Ice_is_Nice.jpg/1280px-Ice_is_Nice.jpg", "view", "Yogijava1 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ice_is_Nice.jpg"],
        ["0/00/Beas_River_view.jpg/1280px-Beas_River_view.jpg", "area", "Kamalkant0411 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Beas_River_view.jpg"],
        ["8/80/Beas_River%2C_Kullu_Valley.jpg/1280px-Beas_River%2C_Kullu_Valley.jpg", "area", "Vivek Vikram Singh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Beas_River,_Kullu_Valley.jpg"]
      ] },
    { title: "Bora Bora Lagoon Bungalow", location: "Bora Bora", country: "French Polynesia", category: "luxury",
      price: 78000, weekendPrice: 89700, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: -16.5, lng: -151.741,
      amenities: ["wifi","ac","breakfast","pool","tv"],
      description: "An overwater bungalow in the famous blue lagoon of Bora Bora, facing Mount Otemanu. Swim with rays, snorkel the coral gardens and watch the sunset from your deck.",
      photos: [
        ["c/c5/Bora-Bora_French_Polynesia_-_panoramio_%283%29.jpg/1280px-Bora-Bora_French_Polynesia_-_panoramio_%283%29.jpg", "view", "Michelle Maria · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bora-Bora_French_Polynesia_-_panoramio_(3).jpg"],
        ["c/c2/Borabridge.jpg/1280px-Borabridge.jpg", "area", "K5 Boardshop · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Borabridge.jpg"],
        ["e/e5/Bora-Bora_French_Polynesia_-_panoramio_%284%29.jpg/1280px-Bora-Bora_French_Polynesia_-_panoramio_%284%29.jpg", "beach", "Michelle Maria · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bora-Bora_French_Polynesia_-_panoramio_(4).jpg"]
      ] },
    { title: "Santorini Caldera-View Suite", location: "Oia, Santorini", country: "Greece", category: "luxury",
      price: 44000, weekendPrice: 50600, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 36.4618, lng: 25.3753,
      amenities: ["wifi","ac","pool","breakfast","balcony"],
      description: "A white cave suite with a plunge pool over the caldera in Oia. Watch the famous sunset, swim at the red and black beaches and sail around the volcano.",
      photos: [
        ["c/cc/Resurrection_of_the_Lord_Holy_Orthodox_Church_in_%CE%9F%CE%AF%CE%B1.jpg/1280px-Resurrection_of_the_Lord_Holy_Orthodox_Church_in_%CE%9F%CE%AF%CE%B1.jpg", "view", "Je-str · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Resurrection_of_the_Lord_Holy_Orthodox_Church_in_%CE%9F%CE%AF%CE%B1.jpg"],
        ["f/fc/Santorini_%2852294146266%29.jpg/1280px-Santorini_%2852294146266%29.jpg", "area", "david delewski from Washington, DC, United States · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Santorini_(52294146266).jpg"],
        ["3/35/D%C3%B4mes_bleus_%C3%A0_Oia.jpg/1280px-D%C3%B4mes_bleus_%C3%A0_Oia.jpg", "sunset", "Anthony Baratier · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:D%C3%B4mes_bleus_%C3%A0_Oia.jpg"]
      ] },
    { title: "Stirling Castle View Townhouse", location: "Stirling, Scotland", country: "United Kingdom", category: "city",
      price: 12500, weekendPrice: 14400, guests: 5, bedrooms: 3, beds: 3, bathrooms: 2, lat: 56.123, lng: -3.946,
      amenities: ["wifi","kitchen","washer","tv","geyser"],
      description: "A Georgian townhouse in Stirling's old town, five minutes on foot from Stirling Castle. Great base for the Wallace Monument, Loch Lomond and the Trossachs.",
      photos: [
        ["a/aa/Alter_Friedhof_bei_Stirling_Castle_%282%29.jpg/1280px-Alter_Friedhof_bei_Stirling_Castle_%282%29.jpg", "exterior", "Otto Domes · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Alter_Friedhof_bei_Stirling_Castle_(2).jpg"],
        ["a/ad/Stirling_-_Wallace_Monument_-_20240528014008.jpg/1280px-Stirling_-_Wallace_Monument_-_20240528014008.jpg", "area", "Gillfoto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Stirling_-_Wallace_Monument_-_20240528014008.jpg"],
        ["c/cd/71_km%C2%B2_gro%C3%9F_ist_Loch_Lomond%2C_der_gr%C3%B6%C3%9Fte_See_in_Schottland._02.jpg/1280px-71_km%C2%B2_gro%C3%9F_ist_Loch_Lomond%2C_der_gr%C3%B6%C3%9Fte_See_in_Schottland._02.jpg", "activity", "Holger Uwe Schmitt · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:71_km%C2%B2_gro%C3%9F_ist_Loch_Lomond,_der_gr%C3%B6%C3%9Fte_See_in_Schottland._02.jpg"]
      ] },
    { title: "Swiss Farmhouse in Appenzell", location: "Appenzell", country: "Switzerland", category: "farm",
      price: 15500, weekendPrice: 17800, guests: 5, bedrooms: 2, beds: 3, bathrooms: 1, lat: 47.331, lng: 9.409,
      amenities: ["wifi","kitchen","parking","breakfast","pets"],
      description: "A painted wooden farmhouse with cows in the meadow and cheese from the farm for breakfast. Hike to the cliffside Aescher guesthouse and the Seealpsee lake.",
      photos: [
        ["6/65/Alps_of_Switzerland_Berggasthaus_Aescher_%2838681588534%29.jpg/1280px-Alps_of_Switzerland_Berggasthaus_Aescher_%2838681588534%29.jpg", "area", "kuhnmi · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Alps_of_Switzerland_Berggasthaus_Aescher_(38681588534).jpg"],
        ["6/61/Appenzell_0194.jpg/1280px-Appenzell_0194.jpg", "activity", "Joana Kruse joanaimages.com · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Appenzell_0194.jpg"],
        ["5/50/Moody_%C3%84scher.jpg/1280px-Moody_%C3%84scher.jpg", "area", "Deralpinbergsteiger · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Moody_%C3%84scher.jpg"]
      ] },
    { title: "Spiti Mud House near Key Monastery", location: "Kaza, Spiti Valley", country: "India", category: "countryside",
      price: 2200, weekendPrice: 2500, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 32.297, lng: 78.011,
      amenities: ["geyser","breakfast","firstaid"],
      description: "A traditional mud-brick house in a cold-desert village at 4,000 m, run by a local family. See Key Monastery, the fossil village of Langza and the world's highest post office in Hikkim.",
      photos: [
        ["c/c4/KeyMonastery_topview_Spiti_Himachal_Jun18_D72_7663.jpg/1280px-KeyMonastery_topview_Spiti_Himachal_Jun18_D72_7663.jpg", "area", "Timothy Gonsalves · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:KeyMonastery_topview_Spiti_Himachal_Jun18_D72_7663.jpg"],
        ["8/83/Chau_Chau_Kang_Nilda_Peak_from_Langza%2C_Spiti_Valley.jpg/1280px-Chau_Chau_Kang_Nilda_Peak_from_Langza%2C_Spiti_Valley.jpg", "view", "Avantikac98 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chau_Chau_Kang_Nilda_Peak_from_Langza,_Spiti_Valley.jpg"]
      ] },
    { title: "Seychelles Granite-Beach Villa", location: "La Digue", country: "Seychelles", category: "beach",
      price: 46000, weekendPrice: 52900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: -4.37, lng: 55.83,
      amenities: ["wifi","ac","pool","breakfast","kitchen"],
      description: "A villa near Anse Source d'Argent, with giant granite boulders and calm, clear water. Cycle around the island, meet giant tortoises and snorkel in the reef.",
      photos: [
        ["7/74/ANSE_SOURCE_D%27ARGENT%2C_APRIL_2013_-_panoramio_%2847%29.jpg/1280px-ANSE_SOURCE_D%27ARGENT%2C_APRIL_2013_-_panoramio_%2847%29.jpg", "beach", "otterboris · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:ANSE_SOURCE_D%27ARGENT,_APRIL_2013_-_panoramio_(47).jpg"],
        ["b/b6/Wandern_auf_La_Digue%2C_Seychellen_%2838908776794%29.jpg/1280px-Wandern_auf_La_Digue%2C_Seychellen_%2838908776794%29.jpg", "view", "dronepicr · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Wandern_auf_La_Digue,_Seychellen_(38908776794).jpg"],
        ["4/48/Traumstrand_Anse_Lazio%2C_Praslin_Seychellen_%2825746003328%29.jpg/1280px-Traumstrand_Anse_Lazio%2C_Praslin_Seychellen_%2825746003328%29.jpg", "area", "dronepicr · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Traumstrand_Anse_Lazio,_Praslin_Seychellen_(25746003328).jpg"]
      ] },
    { title: "Living Root Bridge Homestay", location: "Cherrapunji, Meghalaya", country: "India", category: "countryside",
      price: 2500, weekendPrice: 2900, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 25.27, lng: 91.732,
      amenities: ["breakfast","geyser","firstaid"],
      description: "A Khasi family homestay near the double-decker living root bridges. Trek through the rainforest, swim in blue pools and see Nohkalikai, India's tallest plunge waterfall.",
      photos: [
        ["5/56/Nohkalikai_Waterfalls_in_Cherrapunji%2C_Meghalaya.jpg/1280px-Nohkalikai_Waterfalls_in_Cherrapunji%2C_Meghalaya.jpg", "view", "Soham Sil · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nohkalikai_Waterfalls_in_Cherrapunji,_Meghalaya.jpg"],
        ["3/31/The_Lone_House.jpg/1280px-The_Lone_House.jpg", "area", "Arup Malakar · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Lone_House.jpg"]
      ] },
    { title: "Royal Deeside Castle Lodge", location: "Banchory, Scotland", country: "United Kingdom", category: "villa",
      price: 24000, weekendPrice: 27600, guests: 6, bedrooms: 3, beds: 4, bathrooms: 2, lat: 57.056, lng: -2.499,
      amenities: ["wifi","kitchen","parking","geyser","pets","tv"],
      description: "A granite lodge in the grounds of a Scottish tower house, with walled gardens and the River Dee nearby. Ideal for families who want castles, forests and the Cairngorms.",
      photos: [
        ["b/bd/CRATHES_CASTLE_Showing_topiary.JPG/1280px-CRATHES_CASTLE_Showing_topiary.JPG", "exterior", "HARTLEPOOLMARINA2014 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:CRATHES_CASTLE_Showing_topiary.JPG"],
        ["e/ed/154_Kilometer_flie%C3%9Ft_der_Fluss_Dee_durch_Schottland._09.jpg/1280px-154_Kilometer_flie%C3%9Ft_der_Fluss_Dee_durch_Schottland._09.jpg", "area", "Holger Uwe Schmitt · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:154_Kilometer_flie%C3%9Ft_der_Fluss_Dee_durch_Schottland._09.jpg"],
        ["b/ba/In_Cairngorms_-_Flickr_-_Dmitry_Djouce.jpg/1280px-In_Cairngorms_-_Flickr_-_Dmitry_Djouce.jpg", "view", "Dmitry Djouce from London · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:In_Cairngorms_-_Flickr_-_Dmitry_Djouce.jpg"]
      ] },
    { title: "Lakeside Cottage in Iseltwald", location: "Iseltwald, Lake Brienz", country: "Switzerland", category: "lake",
      price: 21000, weekendPrice: 24100, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 46.711, lng: 7.964,
      amenities: ["wifi","kitchen","balcony","geyser"],
      description: "A small cottage on turquoise Lake Brienz in one of Switzerland's prettiest villages. Swim from the shore, walk to the Giessbach Falls and watch the sunset from the jetty.",
      photos: [
        ["c/c4/Blick_auf_den_Brienzersee_-_panoramio.jpg/1280px-Blick_auf_den_Brienzersee_-_panoramio.jpg", "view", "qwesy qwesy · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Blick_auf_den_Brienzersee_-_panoramio.jpg"],
        ["d/dc/2025-08-22_-_Lake_Brienz_-_02.jpg/1280px-2025-08-22_-_Lake_Brienz_-_02.jpg", "area", "Oleg Yunakov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025-08-22_-_Lake_Brienz_-_02.jpg"]
      ] },
    { title: "Chandratal Lake Camp", location: "Chandratal, Spiti", country: "India", category: "camping",
      price: 2600, weekendPrice: 3000, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 32.475, lng: 77.617,
      amenities: ["breakfast","firstaid"],
      description: "Camp near the moon-shaped Chandratal Lake at 4,300 m. Blue water, bare mountains and one of the clearest night skies in India. Open June to September.",
      photos: [
        ["7/78/Chandra_Tal_Lake.jpg/1280px-Chandra_Tal_Lake.jpg", "view", "Gupta.aayush22 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chandra_Tal_Lake.jpg"],
        ["4/48/Kunzum_La-04-ascending_from_Spiti-gje.jpg/1280px-Kunzum_La-04-ascending_from_Spiti-gje.jpg", "area", "Gerd Eichmann · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kunzum_La-04-ascending_from_Spiti-gje.jpg"],
        ["d/dc/NH505_Spiti_Kaza_Losar_Jun18_D72_7800.jpg/1280px-NH505_Spiti_Kaza_Losar_Jun18_D72_7800.jpg", "activity", "Timothy Gonsalves · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:NH505_Spiti_Kaza_Losar_Jun18_D72_7800.jpg"]
      ] },
    { title: "Amalfi Coast Cliffside Suite", location: "Positano", country: "Italy", category: "luxury",
      price: 41000, weekendPrice: 47100, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 40.628, lng: 14.485,
      amenities: ["wifi","ac","balcony","breakfast"],
      description: "A suite carved into the cliff above Positano's colourful houses and the sea. Take a boat to Capri, walk the Path of the Gods and have lemon granita in Amalfi.",
      photos: [
        ["6/63/Cris_Saur_2016_%28Unsplash%29.jpg/1280px-Cris_Saur_2016_%28Unsplash%29.jpg", "view", "Cris Saur crisaur · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cris_Saur_2016_(Unsplash).jpg"],
        ["7/70/Amalfi_Coast_%28Italy%2C_October_2020%29_-_50_%2850558364076%29.jpg/1280px-Amalfi_Coast_%28Italy%2C_October_2020%29_-_50_%2850558364076%29.jpg", "area", "Bruno Rijsman · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Amalfi_Coast_(Italy,_October_2020)_-_50_(50558364076).jpg"],
        ["3/3f/84010_Ravello%2C_Province_of_Salerno%2C_Italy_-_panoramio_%281%29.jpg/1280px-84010_Ravello%2C_Province_of_Salerno%2C_Italy_-_panoramio_%281%29.jpg", "activity", "gian luca bucci · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:84010_Ravello,_Province_of_Salerno,_Italy_-_panoramio_(1).jpg"]
      ] },
    { title: "Luxury Ski Lodge in St. Moritz", location: "St. Moritz", country: "Switzerland", category: "luxury",
      price: 52000, weekendPrice: 59800, guests: 6, bedrooms: 3, beds: 3, bathrooms: 3, lat: 46.4908, lng: 9.8355,
      amenities: ["wifi","kitchen","gym","geyser","tv","parking"],
      description: "A glamorous lodge in the Engadin valley with a spa, ski storage and views over the frozen lake. Ski Corviglia, ride the Bernina Express and dine in the village.",
      photos: [
        ["1/17/Holzbr%C3%BCcke_En_St_Moritzersee_%281%29_Ansicht_St_Moritz_TR259159_2026-04-02_yj.jpg/1280px-Holzbr%C3%BCcke_En_St_Moritzersee_%281%29_Ansicht_St_Moritz_TR259159_2026-04-02_yj.jpg", "view", "Fyrtaarn · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Holzbr%C3%BCcke_En_St_Moritzersee_(1)_Ansicht_St_Moritz_TR259159_2026-04-02_yj.jpg"],
        ["e/e9/Lake_St._Moritz_-_St._Moritz%2C_Switzerland_-_August_18%2C_2022_01.jpg/1280px-Lake_St._Moritz_-_St._Moritz%2C_Switzerland_-_August_18%2C_2022_01.jpg", "area", "Giorgio Galeotti · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lake_St._Moritz_-_St._Moritz,_Switzerland_-_August_18,_2022_01.jpg"],
        ["d/d0/2025_06_21_2031_-_Flickr_-_Papinou49_26.jpg/1280px-2025_06_21_2031_-_Flickr_-_Papinou49_26.jpg", "activity", "Jean-Yves Paprus from Sevremoine, France · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025_06_21_2031_-_Flickr_-_Papinou49_26.jpg"]
      ] },
    { title: "Dhankar Cliff Homestay", location: "Dhankar, Spiti Valley", country: "India", category: "budget",
      price: 1400, weekendPrice: 1600, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 32.088, lng: 78.217,
      amenities: ["breakfast","geyser"],
      description: "A simple homestay below the cliff-top Dhankar Monastery, looking down on the meeting of the Spiti and Pin rivers. Short hike to Dhankar Lake.",
      photos: [
        ["a/ae/Dhankar_Gompa_WLM22-07699.jpg/1280px-Dhankar_Gompa_WLM22-07699.jpg", "area", "Schwiki · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dhankar_Gompa_WLM22-07699.jpg"],
        ["a/aa/Pin_Valley_Park.jpg/1280px-Pin_Valley_Park.jpg", "view", "Vishrutpanday · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pin_Valley_Park.jpg"],
        ["7/73/Arial_View_of_Tabo_Monastery%2C_World_Heritage_Site.jpg/1280px-Arial_View_of_Tabo_Monastery%2C_World_Heritage_Site.jpg", "area", "Trina Singha Roy · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Arial_View_of_Tabo_Monastery,_World_Heritage_Site.jpg"]
      ] },
    { title: "Pangong Lake Camp", location: "Pangong Tso, Ladakh", country: "India", category: "camping",
      price: 3500, weekendPrice: 4000, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 33.759, lng: 78.667,
      amenities: ["breakfast","geyser","firstaid"],
      description: "Insulated tents on the shore of Pangong Lake at 4,250 m, whose water turns from blue to green during the day. Cross Chang La pass and see a sky full of stars.",
      photos: [
        ["8/84/Pangong_Lak_shore.jpg/1280px-Pangong_Lak_shore.jpg", "view", "Shyam.akirala · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pangong_Lak_shore.jpg"],
        ["d/d8/Chang_La_Pass_%2828527613381%29.jpg/1280px-Chang_La_Pass_%2828527613381%29.jpg", "area", "Ashwin Kumar from Bangalore, India · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chang_La_Pass_(28527613381).jpg"],
        ["6/65/Base_of_Leh_Palace_%2848975840846%29.jpg/1280px-Base_of_Leh_Palace_%2848975840846%29.jpg", "activity", "Chris Hunkeler from Carlsbad, California, USA · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Base_of_Leh_Palace_(48975840846).jpg"]
      ] },
    { title: "Aletsch Glacier Mountain Hut", location: "Riederalp", country: "Switzerland", category: "mountain",
      price: 19500, weekendPrice: 22400, guests: 4, bedrooms: 2, beds: 4, bathrooms: 1, lat: 46.381, lng: 8.026,
      amenities: ["geyser","kitchen","breakfast","firstaid"],
      description: "A car-free alpine village at 1,900 m, a short walk from the viewpoint over the Aletsch Glacier, the longest glacier in the Alps. Hike, ski or just watch the ice from the terrace.",
      photos: [
        ["8/8a/052_Aletsch_Glacier_in_Canton_of_Wallis_Photo_by_Giles_Laurent.jpg/1280px-052_Aletsch_Glacier_in_Canton_of_Wallis_Photo_by_Giles_Laurent.jpg", "view", "Giles Laurent · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:052_Aletsch_Glacier_in_Canton_of_Wallis_Photo_by_Giles_Laurent.jpg"],
        ["f/f3/Ried-M%C3%B6rel.jpg/1280px-Ried-M%C3%B6rel.jpg", "area", "Daniel Reust · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ried-M%C3%B6rel.jpg"],
        ["f/f6/Bettmeralp_mit_Bettmersee.jpg/1280px-Bettmeralp_mit_Bettmersee.jpg", "area", "Reustli · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bettmeralp_mit_Bettmersee.jpg"]
      ] },
    { title: "Tirthan Valley Riverside Cottage", location: "Tirthan Valley, Himachal Pradesh", country: "India", category: "countryside",
      price: 3200, weekendPrice: 3700, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 31.637, lng: 77.438,
      amenities: ["wifi","geyser","kitchen","parking","breakfast"],
      description: "A cottage on the trout-filled Tirthan River near the Great Himalayan National Park. Fish, hike to waterfalls and visit the wooden village of Jibhi.",
      photos: [
        ["e/e5/Tirthan_River.jpg/1280px-Tirthan_River.jpg", "view", "Vishrutpanday · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tirthan_River.jpg"],
        ["2/28/Great_Himalayn_National_Park_-_GHNP.jpg/1280px-Great_Himalayn_National_Park_-_GHNP.jpg", "area", "Vishrutpanday · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Great_Himalayn_National_Park_-_GHNP.jpg"],
        ["f/ff/Jalori_Pass.jpg/1280px-Jalori_Pass.jpg", "area", "Manish57335 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jalori_Pass.jpg"]
      ] },
    { title: "Dharamshala Mountain-View Studio", location: "McLeod Ganj, Dharamshala", country: "India", category: "budget",
      price: 1900, weekendPrice: 2200, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 32.242, lng: 76.323,
      amenities: ["wifi","geyser","kitchen","workspace"],
      description: "A small studio with a balcony over the Dhauladhar range. Walk to the Dalai Lama temple, do the Triund trek and enjoy Tibetan momos in McLeod Ganj.",
      photos: [
        ["4/43/Mcleodganj_city_of_hills.jpg/1280px-Mcleodganj_city_of_hills.jpg", "area", "Officialkt · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mcleodganj_city_of_hills.jpg"],
        ["f/f5/Dhauladhar_Mountains%2C_Dharamsala%2C_Himachal_Pradesh.jpg/1280px-Dhauladhar_Mountains%2C_Dharamsala%2C_Himachal_Pradesh.jpg", "view", "V Yasaswy · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dhauladhar_Mountains,_Dharamsala,_Himachal_Pradesh.jpg"],
        ["6/64/Evening_Beauy_from_Triund_Base_Camp_9000ft.jpg/1280px-Evening_Beauy_from_Triund_Base_Camp_9000ft.jpg", "activity", "Alok Kumar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Evening_Beauy_from_Triund_Base_Camp_9000ft.jpg"]
      ] },
    { title: "Shimla Colonial Heritage Villa", location: "Shimla, Himachal Pradesh", country: "India", category: "villa",
      price: 8900, weekendPrice: 10200, guests: 8, bedrooms: 4, beds: 4, bathrooms: 3, lat: 31.1048, lng: 77.1734,
      amenities: ["wifi","geyser","kitchen","parking","tv","breakfast"],
      description: "A British-era villa with wooden floors, fireplaces and a garden on the ridge. Five minutes to the Mall Road and Christ Church, and the toy train to Kalka.",
      photos: [
        ["d/d3/Cityscape_of_Shimla.jpg/1280px-Cityscape_of_Shimla.jpg", "area", "Navneet Sharma · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cityscape_of_Shimla.jpg"],
        ["8/83/An_evening-Shimla_%288167342644%29.jpg/1280px-An_evening-Shimla_%288167342644%29.jpg", "view", "Samir Azad · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:An_evening-Shimla_(8167342644).jpg"],
        ["9/99/Toy_Train_Of_Shimla.jpg/1280px-Toy_Train_Of_Shimla.jpg", "activity", "Ronil Baruah · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Toy_Train_Of_Shimla.jpg"]
      ] },
    { title: "Kasauli Pine Forest Cottage", location: "Kasauli, Himachal Pradesh", country: "India", category: "countryside",
      price: 3600, weekendPrice: 4100, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 30.901, lng: 76.966,
      amenities: ["wifi","geyser","kitchen","parking","balcony"],
      description: "A quiet cottage in the pine and oak forest of Kasauli. Walk to Monkey Point, watch the lights of the plains at night and enjoy old colonial churches.",
      photos: [
        ["3/3e/Hills_of_Kasauli_from_bird%27s_eye_view.jpg/1280px-Hills_of_Kasauli_from_bird%27s_eye_view.jpg", "area", "Taran m.r. · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hills_of_Kasauli_from_bird%27s_eye_view.jpg"],
        ["0/08/Narkanda_DSC_5929_%2821487303793%29.jpg/1280px-Narkanda_DSC_5929_%2821487303793%29.jpg", "view", "Ashish Gupta from Noida, India · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Narkanda_DSC_5929_(21487303793).jpg"],
        ["5/50/The_Church_in_Kasauli.jpg/1280px-The_Church_in_Kasauli.jpg", "area", "Vikramarora1981 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Church_in_Kasauli.jpg"]
      ] },
    { title: "Amazon Canopy Treehouse with Jungle Balcony", location: "Manaus, Amazonas", country: "Brazil", category: "camping",
      price: 13500, weekendPrice: 15500, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: -3.119, lng: -60.0217,
      amenities: ["breakfast","firstaid","balcony"],
      description: "A treehouse 20 m up in the rainforest canopy with a balcony looking straight over the Amazon jungle. Hear howler monkeys at dawn, canoe the flooded forest and see the Meeting of the Waters.",
      photos: [
        ["7/70/Cockscomb_Basin_Wildlife_Sanctuary_08.JPG/1280px-Cockscomb_Basin_Wildlife_Sanctuary_08.JPG", "view", "Cephas · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cockscomb_Basin_Wildlife_Sanctuary_08.JPG"],
        ["1/1f/Bairro_de_Educandos_from_the_Rio_Negro%2C_Manaus%2C_Amazonas%2C_Brazil_%28May_2026%29.jpg/1280px-Bairro_de_Educandos_from_the_Rio_Negro%2C_Manaus%2C_Amazonas%2C_Brazil_%28May_2026%29.jpg", "area", "Ch1pabeck · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bairro_de_Educandos_from_the_Rio_Negro,_Manaus,_Amazonas,_Brazil_(May_2026).jpg"]
      ] }
];

const toDoc = (l) => {
    const images = l.photos.map(([p, category, credit, creditUrl]) => ({ url: THUMB + p, category, credit, creditUrl }));
    const { photos, ...rest } = l;
    return { ...rest, images, image: images[0].url, demo: true };
};

async function addMoreListings(Listing) {
    const { acquire, release, JobLock } = require("../utils/jobLock.js");
    if (await JobLock.exists({ _id: MARKER, lastFinishedAt: { $exists: true } })) return 0;
    const owner = await acquire(MARKER, 10 * 60 * 1000);
    if (!owner) return 0;
    let added = 0;
    try {
        const have = new Set(await Listing.find({ title: { $in: MORE_LISTINGS.map((l) => l.title) } }).distinct("title"));
        // insert from last to first, so the first entry gets the newest id
        const docs = MORE_LISTINGS.filter((l) => !have.has(l.title)).reverse().map(toDoc);
        for (const d of docs) { await Listing.create(d); added++; }
        await release(MARKER, owner, { added });
    } catch (e) {
        await JobLock.updateOne({ _id: MARKER, owner }, { $set: { until: new Date(0) } }).catch(() => { });
        throw e;
    }
    return added;
}

// The host of the existing demo listings: the owner of most of them (not suspended). null if there is none.
async function demoHost(Listing) {
    const [row] = await Listing.aggregate([
        { $match: { demo: true, owner: { $type: "objectId" }, ownerSuspended: { $ne: true }, title: { $nin: MORE_LISTINGS.map((l) => l.title) } } },
        { $group: { _id: "$owner", n: { $sum: 1 } } },
        { $sort: { n: -1, _id: 1 } },
        { $limit: 1 }
    ]);
    return row ? row._id : null;
}

// These listings were first added without a host, so they could not be booked. Give the ones that still have no
// host the demo host. Only demo listings with these titles and no owner change; running it again changes nothing.
async function giveDemoHost(Listing) {
    const missing = { title: { $in: MORE_LISTINGS.map((l) => l.title) }, demo: true, owner: { $exists: false } };
    if (!(await Listing.exists(missing))) return 0;
    const host = await demoHost(Listing);
    if (!host) return 0;
    const r = await Listing.collection.updateMany(missing, { $set: { owner: host } });
    return r.modifiedCount;
}

module.exports = { MORE_LISTINGS, addMoreListings, giveDemoHost, demoHost, toDoc };
