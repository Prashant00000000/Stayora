// More sample (demo) listings: Rajasthan palaces, castles, northern-lights cabins, Switzerland, glaciers, Himachal,
// the Amazon, beaches and more.
// Photos come from Wikimedia Commons under free licences (CC BY, CC BY-SA, CC0 or public domain). The licence asks for
// credit, so every photo keeps its author, licence and file page (shown in the photo gallery).
// Each gallery starts with the house, then its rooms (living room, bedroom, kitchen or dining, bathroom), then the
// pool or court if there is one, then the views around it. The palace and castle listings are named after the place,
// not after any hotel.
// Like the other sample listings they are demo listings: bookable only through the built-in test checkout, never with
// real money. They get the same host as the existing demo listings (see demoHost), so they can be booked like them.
//
// addMoreListings() runs once per database (marker "seed:more-listings-v1" in joblocks): it inserts only the titles
// that are missing, so it never duplicates and never changes or deletes anything. A listing an admin deletes later
// is not brought back. The first entry in the list gets the newest id, so it shows first under "Newest".
// upgradeListings() runs once per database (marker "seed:more-listings-v2"): it gives the listings above that still
// have their first small gallery (3 photos or fewer) the full gallery, adds a few photos to the older sample listings
// that have fewer than 7, and inserts EXTRA_LISTINGS that are missing. Listings an admin has changed are left alone.
const THUMB = "https://upload.wikimedia.org/wikipedia/commons/thumb/";
const MARKER = "seed:more-listings-v1";
const MARKER_V2 = "seed:more-listings-v2";

// photos: [thumb path, photo category, credit, file page]
const MORE_LISTINGS = [
    { title: "Turret Suite in a Medieval Castle", location: "Edinburgh, Scotland", country: "United Kingdom", category: "luxury",
      price: 28500, weekendPrice: 32800, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 55.9214, lng: -3.1407,
      amenities: ["wifi","geyser","breakfast","tv","security","pool"],
      description: "Sleep inside the stone walls of a 15th-century castle on the edge of Edinburgh. The turret suite has a four-poster bed, a log fire and windows over the old courtyard. The Royal Mile is a 15-minute drive away.",
      photos: [
        ["1/10/Edinburgh_Craigmillar_Castle_02.JPG/1280px-Edinburgh_Craigmillar_Castle_02.JPG", "exterior", "Ad Meskens · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Edinburgh_Craigmillar_Castle_02.JPG"],
        ["3/31/Bronis%C5%82awa_Rychter-Janowska_-_Wn%C4%99trze_salonu.jpg/1280px-Bronis%C5%82awa_Rychter-Janowska_-_Wn%C4%99trze_salonu.jpg", "living", "Bronisława Janowska · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bronis%C5%82awa_Rychter-Janowska_-_Wn%C4%99trze_salonu.jpg"],
        ["e/ea/Canopy_bed_of_Amantaka_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos_5x4.jpg/1280px-Canopy_bed_of_Amantaka_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos_5x4.jpg", "bedroom", "Basile Morin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Canopy_bed_of_Amantaka_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos_5x4.jpg"],
        ["4/4f/La_salle_%C3%A0_manger_de_lh%C3%B4tel_Guimard_%28Petit_Palais%29_%285135735876%29.jpg/1280px-La_salle_%C3%A0_manger_de_lh%C3%B4tel_Guimard_%28Petit_Palais%29_%285135735876%29.jpg", "dining", "Jean-Pierre Dalbéra from Paris, France · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:La_salle_%C3%A0_manger_de_lh%C3%B4tel_Guimard_(Petit_Palais)_(5135735876).jpg"],
        ["0/0e/Camp_de_Base_Coin-du-Banc_-_14.jpg/1280px-Camp_de_Base_Coin-du-Banc_-_14.jpg", "bathroom", "Jeangagnon · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Camp_de_Base_Coin-du-Banc_-_14.jpg"],
        ["d/d9/The_Palms_Beach_Hotel_%26_Spa_in_Kuwait.jpg/1280px-The_Palms_Beach_Hotel_%26_Spa_in_Kuwait.jpg", "pool", "Photographer: Mosbatho · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Palms_Beach_Hotel_%26_Spa_in_Kuwait.jpg"],
        ["c/cf/Church_spire_in_front_of_Edinburgh_Castle_in_autumn%2C_Edinburgh_%282026-11-09%2C_LDLT1509%29.jpg/1280px-Church_spire_in_front_of_Edinburgh_Castle_in_autumn%2C_Edinburgh_%282026-11-09%2C_LDLT1509%29.jpg", "area", "Ludovic Delot · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Church_spire_in_front_of_Edinburgh_Castle_in_autumn,_Edinburgh_(2026-11-09,_LDLT1509).jpg"],
        ["5/55/Calton_Hill_Edinburgh_Dn_ideann_Scotland_Alba_UK_%2841220997581%29.jpg/1280px-Calton_Hill_Edinburgh_Dn_ideann_Scotland_Alba_UK_%2841220997581%29.jpg", "view", "bryan... · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Calton_Hill_Edinburgh_Dn_ideann_Scotland_Alba_UK_(41220997581).jpg"]
      ] },
    { title: "Lauterbrunnen Chalet with Waterfall View", location: "Lauterbrunnen", country: "Switzerland", category: "mountain",
      price: 32000, weekendPrice: 36800, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 46.593, lng: 7.908,
      amenities: ["wifi","kitchen","balcony","geyser","parking"],
      description: "A wooden chalet in the valley of 72 waterfalls, with Staubbach Falls in view from the balcony. Take the cogwheel train to Wengen and Mürren straight from the village.",
      photos: [
        ["c/c0/Chalet_de_la_Cha_%40_Sainte-Reine_%2851370281120%29.jpg/1280px-Chalet_de_la_Cha_%40_Sainte-Reine_%2851370281120%29.jpg", "exterior", "Guilhem Vellut from Annecy, France · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chalet_de_la_Cha_@_Sainte-Reine_(51370281120).jpg"],
        ["f/f7/Cabin_in_the_woods_%2842635966932%29.jpg/1280px-Cabin_in_the_woods_%2842635966932%29.jpg", "exterior", "bluesbby from Mountain View, USA · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cabin_in_the_woods_(42635966932).jpg"],
        ["3/3c/RalphJB_-_otahuna_%2814%29.jpg/1280px-RalphJB_-_otahuna_%2814%29.jpg", "living", "Ralph Bestic from Sydney, Australia · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:RalphJB_-_otahuna_(14).jpg"],
        ["1/18/Hotel_Gallo%2C_St._Gallen_%281Y7A2168-Pano%29.jpg/1280px-Hotel_Gallo%2C_St._Gallen_%281Y7A2168-Pano%29.jpg", "bedroom", "Matti Blume · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Gallo,_St._Gallen_(1Y7A2168-Pano).jpg"],
        ["d/d8/FU-RO_%28Balinese%29_%2821286844853%29.jpg/1280px-FU-RO_%28Balinese%29_%2821286844853%29.jpg", "bathroom", "Nishimuraya Kinosaki Onsen · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:FU-RO_(Balinese)_(21286844853).jpg"],
        ["7/7c/1_lauterbrunnen_valley_2012.jpg/1280px-1_lauterbrunnen_valley_2012.jpg", "view", "chensiyuan · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:1_lauterbrunnen_valley_2012.jpg"],
        ["c/cc/C4.33_Wengen.jpg/1280px-C4.33_Wengen.jpg", "area", "Falk2 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:C4.33_Wengen.jpg"],
        ["7/75/C4.31_M%C3%BCrren.jpg/1280px-C4.31_M%C3%BCrren.jpg", "activity", "Falk2 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:C4.31_M%C3%BCrren.jpg"]
      ] },
    { title: "Glacier Lagoon Cabin", location: "Jökulsárlón", country: "Iceland", category: "camping",
      price: 29000, weekendPrice: 33400, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 64.048, lng: -16.179,
      amenities: ["wifi","geyser","kitchen","parking"],
      description: "A glass-roofed cabin a few minutes from the glacier lagoon where icebergs drift out to sea. See seals, walk Diamond Beach and, in winter, watch the northern lights from bed.",
      photos: [
        ["b/b2/Saunowisko_w_Kr%C4%85gu_-_Domek_Saunowy_Wako.jpg/1280px-Saunowisko_w_Kr%C4%85gu_-_Domek_Saunowy_Wako.jpg", "exterior", "www.saunowisko.pl Lucjan Morawski · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Saunowisko_w_Kr%C4%85gu_-_Domek_Saunowy_Wako.jpg"],
        ["e/e8/Total_Facade_Solutions.jpg/1280px-Total_Facade_Solutions.jpg", "living", "Mytotalproject · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Total_Facade_Solutions.jpg"],
        ["8/82/Modern_bedroom_design_with_wooden_mountain_headboard_in_cozy_space.jpg/1280px-Modern_bedroom_design_with_wooden_mountain_headboard_in_cozy_space.jpg", "bedroom", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Modern_bedroom_design_with_wooden_mountain_headboard_in_cozy_space.jpg"],
        ["2/27/Hotel_Room_Bathroom_-_Sheraton_Amsterdam_Airport_Hotel_and_Conference_Center_%2853929000470%29.jpg/1280px-Hotel_Room_Bathroom_-_Sheraton_Amsterdam_Airport_Hotel_and_Conference_Center_%2853929000470%29.jpg", "bathroom", "Tony Webster · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Room_Bathroom_-_Sheraton_Amsterdam_Airport_Hotel_and_Conference_Center_(53929000470).jpg"],
        ["3/31/2022-05-27_17-19-29_Island_-_Fagurh%C3%B3lsm%C3%BDri_78.0.jpg/1280px-2022-05-27_17-19-29_Island_-_Fagurh%C3%B3lsm%C3%BDri_78.0.jpg", "view", "Hansueli Krapf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2022-05-27_17-19-29_Island_-_Fagurh%C3%B3lsm%C3%BDri_78.0.jpg"],
        ["8/87/Ice%2C_a_lot_of_ice_-_Flickr_-_anieto2k.jpg/1280px-Ice%2C_a_lot_of_ice_-_Flickr_-_anieto2k.jpg", "area", "Andrés Nieto Porras from Palma de Mallorca, España · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ice,_a_lot_of_ice_-_Flickr_-_anieto2k.jpg"],
        ["8/8a/Heinabergsj%C3%B6kull_%2838322450122%29.jpg/1280px-Heinabergsj%C3%B6kull_%2838322450122%29.jpg", "activity", "Markus Trienke · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Heinabergsj%C3%B6kull_(38322450122).jpg"],
        ["a/a6/Aurora_boreal_desde_el_avi%C3%B3n.jpg/1280px-Aurora_boreal_desde_el_avi%C3%B3n.jpg", "view", "Aherver · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_boreal_desde_el_avi%C3%B3n.jpg"],
        ["6/6b/Aurora_borealis_%2816252095924%29.jpg/1280px-Aurora_borealis_%2816252095924%29.jpg", "view", "zekang zhang · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_borealis_(16252095924).jpg"]
      ] },
    { title: "Riverside Cottage in Kasol", location: "Kasol, Himachal Pradesh", country: "India", category: "mountain",
      price: 2800, weekendPrice: 3200, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 32.01, lng: 77.315,
      amenities: ["wifi","geyser","kitchen","balcony"],
      description: "A wooden cottage on the bank of the Parvati River, with pine forest behind and the sound of water all night. Cafés, the Manikaran gurudwara and the trek to Kheerganga are close by.",
      photos: [
        ["d/db/Haus_auf_einer_Wiese_auf_Silum.jpg/1280px-Haus_auf_einer_Wiese_auf_Silum.jpg", "exterior", "Pakeha · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Haus_auf_einer_Wiese_auf_Silum.jpg"],
        ["f/fc/Rankas_pagasts%2C_Latvia_-_panoramio.jpg/1280px-Rankas_pagasts%2C_Latvia_-_panoramio.jpg", "exterior", "Aleksandrs Timofejev… · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Rankas_pagasts,_Latvia_-_panoramio.jpg"],
        ["7/75/Living_room_area.jpg/1280px-Living_room_area.jpg", "living", "Adele Berenstein · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Living_room_area.jpg"],
        ["5/5d/Cozy_bedroom_with_two_beds_window_and_wall_art_in_a_simple_setting.jpg/1280px-Cozy_bedroom_with_two_beds_window_and_wall_art_in_a_simple_setting.jpg", "bedroom", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cozy_bedroom_with_two_beds_window_and_wall_art_in_a_simple_setting.jpg"],
        ["4/4e/Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_%283242125853%29.jpg/1280px-Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_%283242125853%29.jpg", "bathroom", "TravelingOtter from Houston, Texas, USA · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_(3242125853).jpg"],
        ["8/87/Kasol_village.jpg/1280px-Kasol_village.jpg", "area", "Alok Kumar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kasol_village.jpg"],
        ["b/ba/Barshaini.jpg/1280px-Barshaini.jpg", "view", "Vishrutpanday · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Barshaini.jpg"],
        ["2/29/Gurdwara_Manikaran.jpg/1280px-Gurdwara_Manikaran.jpg", "area", "Shrayash29 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gurdwara_Manikaran.jpg"]
      ] },
    { title: "Riverside Jungle Lodge in Tambopata", location: "Puerto Maldonado", country: "Peru", category: "camping",
      price: 11500, weekendPrice: 13200, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: -12.836, lng: -69.286,
      amenities: ["breakfast","firstaid"],
      description: "A thatched lodge on the Tambopata River, deep in the Peruvian Amazon. Watch macaws at a clay lick, walk canopy bridges and look for caimans on a night boat ride.",
      photos: [
        ["5/5b/Penginapan_di_Sawai_Maluku_Tengah_03.jpg/1280px-Penginapan_di_Sawai_Maluku_Tengah_03.jpg", "exterior", "Kanzcech · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Penginapan_di_Sawai_Maluku_Tengah_03.jpg"],
        ["4/46/Tree_house_at_natore_rajbari.jpg/1280px-Tree_house_at_natore_rajbari.jpg", "exterior", "একলা ঘাসফড়িং · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tree_house_at_natore_rajbari.jpg"],
        ["1/1a/A_Kenya_%2811%29.jpg/1280px-A_Kenya_%2811%29.jpg", "living", "Olashxs · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_Kenya_(11).jpg"],
        ["1/18/Double_room.jpg/1280px-Double_room.jpg", "bedroom", "Jony1988 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Double_room.jpg"],
        ["b/bd/Dining_room_in_a_hotel.jpg/1280px-Dining_room_in_a_hotel.jpg", "dining", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_room_in_a_hotel.jpg"],
        ["f/fd/Sink_at_Ritz_Carlton_Dubai.jpg/1280px-Sink_at_Ritz_Carlton_Dubai.jpg", "bathroom", "Amin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sink_at_Ritz_Carlton_Dubai.jpg"],
        ["0/07/Vistas_de_la_reserva_ecol%C3%B3gica_Taricaya_07.jpg/1280px-Vistas_de_la_reserva_ecol%C3%B3gica_Taricaya_07.jpg", "area", "Carlo Brescia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Vistas_de_la_reserva_ecol%C3%B3gica_Taricaya_07.jpg"],
        ["d/dd/Araracanga-PARNA_do_Juruena-Rafael_Mitsuo%28001%29.jpg/1280px-Araracanga-PARNA_do_Juruena-Rafael_Mitsuo%28001%29.jpg", "activity", "Rafael Mitsuo · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Araracanga-PARNA_do_Juruena-Rafael_Mitsuo(001).jpg"]
      ] },
    { title: "Havelock Island Beach Hut", location: "Havelock Island, Andaman", country: "India", category: "beach",
      price: 4600, weekendPrice: 5300, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 11.984, lng: 92.951,
      amenities: ["wifi","ac","breakfast","geyser"],
      description: "A bamboo hut steps from Radhanagar Beach, one of Asia's best beaches. Scuba dive at Elephant Beach, kayak through mangroves and watch the sunset over the Andaman Sea.",
      photos: [
        ["1/1b/Poolbar_Malediven_%2829338732462%29.jpg/1280px-Poolbar_Malediven_%2829338732462%29.jpg", "exterior", "dronepicr · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Poolbar_Malediven_(29338732462).jpg"],
        ["2/23/A_standard_living_room_in_Accra.jpg/1280px-A_standard_living_room_in_Accra.jpg", "living", "Kwameghana · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_standard_living_room_in_Accra.jpg"],
        ["0/05/%D0%94%D0%B2%D1%83%D1%85%D0%BC%D0%B5%D1%81%D1%82%D0%BD%D1%8B%D0%B9_%D0%BD%D0%BE%D0%BC%D0%B5%D1%80_%D1%80%D0%B0%D0%B7%D0%B4%D0%B5%D0%BB%D1%8C%D0%BD%D1%8B%D0%B5_%D0%BA%D1%80%D0%BE%D0%B2%D0%B0%D1%82%D0%B8_.jpg/1280px-%D0%94%D0%B2%D1%83%D1%85%D0%BC%D0%B5%D1%81%D1%82%D0%BD%D1%8B%D0%B9_%D0%BD%D0%BE%D0%BC%D0%B5%D1%80_%D1%80%D0%B0%D0%B7%D0%B4%D0%B5%D0%BB%D1%8C%D0%BD%D1%8B%D0%B5_%D0%BA%D1%80%D0%BE%D0%B2%D0%B0%D1%82%D0%B8_.jpg", "bedroom", "ART HOTEL BISHKEK-KYRGYZSTAN · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:%D0%94%D0%B2%D1%83%D1%85%D0%BC%D0%B5%D1%81%D1%82%D0%BD%D1%8B%D0%B9_%D0%BD%D0%BE%D0%BC%D0%B5%D1%80_%D1%80%D0%B0%D0%B7%D0%B4%D0%B5%D0%BB%D1%8C%D0%BD%D1%8B%D0%B5_%D0%BA%D1%80%D0%BE%D0%B2%D0%B0%D1%82%D0%B8_.jpg"],
        ["e/e3/B%C3%A9atrice-von-Wattenwyl-Haus_-_Speisesaal.jpg/1280px-B%C3%A9atrice-von-Wattenwyl-Haus_-_Speisesaal.jpg", "dining", "Sandstein · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:B%C3%A9atrice-von-Wattenwyl-Haus_-_Speisesaal.jpg"],
        ["1/1c/The_Pacific_Suite_Bathroom_%286175302633%29.jpg/1280px-The_Pacific_Suite_Bathroom_%286175302633%29.jpg", "bathroom", "Pan Pacific · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Pacific_Suite_Bathroom_(6175302633).jpg"],
        ["7/74/Radha_Nagar_beach_%2C_Havelock_Island%2C_Andamn%2CIndia.JPG/1280px-Radha_Nagar_beach_%2C_Havelock_Island%2C_Andamn%2CIndia.JPG", "beach", "Harvinder Chandigarh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Radha_Nagar_beach_,_Havelock_Island,_Andamn,India.JPG"],
        ["2/29/Havelock_%28Andaman_Islands%29%2C_RTW_2012_%288410440091%29.jpg/1280px-Havelock_%28Andaman_Islands%29%2C_RTW_2012_%288410440091%29.jpg", "view", "Ana Raquel S. Hernandes from Sao Paulo, Brazil · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Havelock_(Andaman_Islands),_RTW_2012_(8410440091).jpg"],
        ["b/b6/Neil_%28Andaman_Islands%29%2C_RTW_2012_%288410920345%29.jpg/1280px-Neil_%28Andaman_Islands%29%2C_RTW_2012_%288410920345%29.jpg", "activity", "Ana Raquel S. Hernandes from Sao Paulo, Brazil · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Neil_(Andaman_Islands),_RTW_2012_(8410920345).jpg"]
      ] },
    { title: "Dal Lake Houseboat", location: "Srinagar, Kashmir", country: "India", category: "lake",
      price: 4800, weekendPrice: 5500, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 34.1, lng: 74.86,
      amenities: ["wifi","geyser","breakfast","tv"],
      description: "A hand-carved cedar houseboat on Dal Lake with a balcony over the water. Ride a shikara at sunrise to the floating market and visit the Mughal gardens.",
      photos: [
        ["c/c4/Nedumudy_-_Houseboat.jpg/1280px-Nedumudy_-_Houseboat.jpg", "exterior", "Ingo Mehling · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nedumudy_-_Houseboat.jpg"],
        ["0/0b/Red_salon%2C_KANTL_in_Huis_van_Oombergen%2C_Ghent%2C_2026.jpg/1280px-Red_salon%2C_KANTL_in_Huis_van_Oombergen%2C_Ghent%2C_2026.jpg", "living", "DimiTalen · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Red_salon,_KANTL_in_Huis_van_Oombergen,_Ghent,_2026.jpg"],
        ["1/1e/Hotel_room_in_fisheye_%2818961172206%29.jpg/1280px-Hotel_room_in_fisheye_%2818961172206%29.jpg", "bedroom", "cloud.shepherd · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_room_in_fisheye_(18961172206).jpg"],
        ["a/a1/Croft_Castle_2015_032.jpg/1280px-Croft_Castle_2015_032.jpg", "dining", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Croft_Castle_2015_032.jpg"],
        ["c/c8/Safari_Explorer_-_Admiral_Stateroom_Bath.jpg/1280px-Safari_Explorer_-_Admiral_Stateroom_Bath.jpg", "bathroom", "Elizabeth Carmel · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Safari_Explorer_-_Admiral_Stateroom_Bath.jpg"],
        ["d/d4/Dal_Lake%27s_sunset_tour_on_a_shikara_-_Srinagar_%289967037416%29.jpg/1280px-Dal_Lake%27s_sunset_tour_on_a_shikara_-_Srinagar_%289967037416%29.jpg", "area", "Fulvio Spada from Torino, Italy · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dal_Lake%27s_sunset_tour_on_a_shikara_-_Srinagar_(9967037416).jpg"],
        ["a/af/Dal_Lake_2.jpg/1280px-Dal_Lake_2.jpg", "activity", "Ayon Tarafdar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dal_Lake_2.jpg"],
        ["f/fd/Marble_pavilion%2C_Shalimar_bagh%2C_Srinagar.jpg/1280px-Marble_pavilion%2C_Shalimar_bagh%2C_Srinagar.jpg", "area", "Rohit14400 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Marble_pavilion,_Shalimar_bagh,_Srinagar.jpg"]
      ] },
    { title: "Castle-View Apartment on the Royal Mile", location: "Edinburgh, Scotland", country: "United Kingdom", category: "city",
      price: 14500, weekendPrice: 16700, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 55.95, lng: -3.188,
      amenities: ["wifi","kitchen","washer","geyser","tv","workspace"],
      description: "A bright two-bedroom flat in a restored Old Town tenement, with the castle in view from the living room. Walk to the Royal Mile, Victoria Street and Princes Street Gardens.",
      photos: [
        ["f/fd/Living_rooms.jpg/1280px-Living_rooms.jpg", "living", "גל כהן · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Living_rooms.jpg"],
        ["8/8f/Hotel_beds.jpg/1280px-Hotel_beds.jpg", "bedroom", "Sridhar Rao · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_beds.jpg"],
        ["1/14/Kulturen_Pfarrhaus_-_Salon_1.jpg/1280px-Kulturen_Pfarrhaus_-_Salon_1.jpg", "living", "Wolfgang Sauber · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kulturen_Pfarrhaus_-_Salon_1.jpg"],
        ["c/c6/La_salle_%C3%A0_manger_de_lh%C3%B4tel_Guimard_%28Petit_Palais%29_%285128673210%29.jpg/1280px-La_salle_%C3%A0_manger_de_lh%C3%B4tel_Guimard_%28Petit_Palais%29_%285128673210%29.jpg", "dining", "Jean-Pierre Dalbéra from Paris, France · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:La_salle_%C3%A0_manger_de_lh%C3%B4tel_Guimard_(Petit_Palais)_(5128673210).jpg"],
        ["5/5e/Hilton_Hurghada_Plaza%2C_New_Year%2C_2010-2011_-_panoramio_%2835%29.jpg/1280px-Hilton_Hurghada_Plaza%2C_New_Year%2C_2010-2011_-_panoramio_%2835%29.jpg", "bathroom", "anagh · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hilton_Hurghada_Plaza,_New_Year,_2010-2011_-_panoramio_(35).jpg"],
        ["e/e0/Edinburgh_Castle_seen_through_autumn_trees_from_Princes_Street_Gardens%2C_Edinburgh_%282026-11-09%2C_LDLT1495%29.jpg/1280px-Edinburgh_Castle_seen_through_autumn_trees_from_Princes_Street_Gardens%2C_Edinburgh_%282026-11-09%2C_LDLT1495%29.jpg", "view", "Ludovic Delot · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_seen_through_autumn_trees_from_Princes_Street_Gardens,_Edinburgh_(2026-11-09,_LDLT1495).jpg"],
        ["1/1b/Colourful_shopfronts_on_Victoria_Street%2C_Edinburgh_%282026-11-08%2C_LDLT0166%29.jpg/1280px-Colourful_shopfronts_on_Victoria_Street%2C_Edinburgh_%282026-11-08%2C_LDLT0166%29.jpg", "area", "Ludovic Delot · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Colourful_shopfronts_on_Victoria_Street,_Edinburgh_(2026-11-08,_LDLT0166).jpg"],
        ["6/6b/2017-08-26_09-09_Schottland_055_Edinburgh%2C_The_Royal_Mile_%2837570733466%29.jpg/1280px-2017-08-26_09-09_Schottland_055_Edinburgh%2C_The_Royal_Mile_%2837570733466%29.jpg", "area", "Allie_Caulfield · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2017-08-26_09-09_Schottland_055_Edinburgh,_The_Royal_Mile_(37570733466).jpg"]
      ] },
    { title: "Matterhorn View Chalet", location: "Zermatt", country: "Switzerland", category: "luxury",
      price: 48000, weekendPrice: 55200, guests: 6, bedrooms: 3, beds: 3, bathrooms: 3, lat: 46.0207, lng: 7.7491,
      amenities: ["wifi","kitchen","balcony","geyser","tv","breakfast","pool"],
      description: "A car-free village, a sauna and the Matterhorn framed in the living-room window. Ski in winter, hike to the Riffelsee in summer, and ride the Gornergrat railway any time.",
      photos: [
        ["c/c4/Chalet_%40_Montagne_de_Sulens_%2851376212721%29.jpg/1280px-Chalet_%40_Montagne_de_Sulens_%2851376212721%29.jpg", "exterior", "Guilhem Vellut from Annecy, France · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chalet_@_Montagne_de_Sulens_(51376212721).jpg"],
        ["9/9c/RalphJB_-_otahuna_lodge_new_zealand.jpg/1280px-RalphJB_-_otahuna_lodge_new_zealand.jpg", "living", "Ralph Bestic from Sydney, Australia · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:RalphJB_-_otahuna_lodge_new_zealand.jpg"],
        ["3/38/Ibis_Friedrichshafen_Airport%2C_Friedrichshafen_%281X7A9712-Pano%29.jpg/1280px-Ibis_Friedrichshafen_Airport%2C_Friedrichshafen_%281X7A9712-Pano%29.jpg", "bedroom", "Matti Blume · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ibis_Friedrichshafen_Airport,_Friedrichshafen_(1X7A9712-Pano).jpg"],
        ["f/ff/Bed_in_hotel_room_2.jpg/1280px-Bed_in_hotel_room_2.jpg", "bedroom", "Kurt Kaiser · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bed_in_hotel_room_2.jpg"],
        ["5/59/Nassauer_Hof_%28DerHexer%29_2013-02-27_47.jpg/1280px-Nassauer_Hof_%28DerHexer%29_2013-02-27_47.jpg", "bathroom", "Martin Rulsch, Wikimedia Commons · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nassauer_Hof_(DerHexer)_2013-02-27_47.jpg"],
        ["5/51/Kuala_Lumpur_Malaysia_Chin-Woo-Stadium-03.jpg/1280px-Kuala_Lumpur_Malaysia_Chin-Woo-Stadium-03.jpg", "pool", "CEphoto, Uwe Aranas · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kuala_Lumpur_Malaysia_Chin-Woo-Stadium-03.jpg"],
        ["a/a1/Empty_clay_tennis_court_in_Melbourne_Australia_looking_down_the_middle.jpg/1280px-Empty_clay_tennis_court_in_Melbourne_Australia_looking_down_the_middle.jpg", "activity", "KeepActive Australia from Melbourne, VIC, Australia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Empty_clay_tennis_court_in_Melbourne_Australia_looking_down_the_middle.jpg"],
        ["c/c4/043_Matterhorn_reflecting_in_Stellisee_at_sunset_Photo_by_Giles_Laurent.jpg/1280px-043_Matterhorn_reflecting_in_Stellisee_at_sunset_Photo_by_Giles_Laurent.jpg", "view", "Giles Laurent · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:043_Matterhorn_reflecting_in_Stellisee_at_sunset_Photo_by_Giles_Laurent.jpg"],
        ["e/e0/Cervino_svizzero.jpg/1280px-Cervino_svizzero.jpg", "area", "Q57320342 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cervino_svizzero.jpg"],
        ["2/28/Breithorn_chain_view_close_to_the_Riffelsee.jpg/1280px-Breithorn_chain_view_close_to_the_Riffelsee.jpg", "activity", "Deralpinbergsteiger · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Breithorn_chain_view_close_to_the_Riffelsee.jpg"]
      ] },
    { title: "Perito Moreno Glacier Lodge", location: "El Calafate", country: "Argentina", category: "mountain",
      price: 22500, weekendPrice: 25900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: -50.34, lng: -72.265,
      amenities: ["wifi","breakfast","geyser","parking"],
      description: "A lodge on the shore of Lago Argentino in Patagonia. Watch walls of ice crash from the Perito Moreno Glacier, go on an ice trek and end the day with an Argentine asado.",
      photos: [
        ["f/fd/Chalet_en_pierre_Valberg.jpg/1280px-Chalet_en_pierre_Valberg.jpg", "exterior", "Aeroceanaute · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chalet_en_pierre_Valberg.jpg"],
        ["d/d3/Standford_House_Potter_Township_Centre_Co_PA.jpg/1280px-Standford_House_Potter_Township_Centre_Co_PA.jpg", "exterior", "Smallbones · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Standford_House_Potter_Township_Centre_Co_PA.jpg"],
        ["6/63/Log_cabin_outside_Melrose_side.jpg/1280px-Log_cabin_outside_Melrose_side.jpg", "exterior", "Victuallers · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Log_cabin_outside_Melrose_side.jpg"],
        ["6/6f/White_California_shutters_in_family_room.jpg/1280px-White_California_shutters_in_family_room.jpg", "living", "Gtashutters.com · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:White_California_shutters_in_family_room.jpg"],
        ["3/3f/N1_Hotel_Bulawayo_Twin.jpg/1280px-N1_Hotel_Bulawayo_Twin.jpg", "bedroom", "Rufouslark · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:N1_Hotel_Bulawayo_Twin.jpg"],
        ["0/07/ITA_Brunico%2C_Hotel_Falkensteiner_027.jpg/1280px-ITA_Brunico%2C_Hotel_Falkensteiner_027.jpg", "bathroom", "-wuppertaler · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:ITA_Brunico,_Hotel_Falkensteiner_027.jpg"],
        ["d/df/2013-02-26_Perito_Moreno_Glacier%2C_%E3%83%9A%E3%83%AA%E3%83%88%E3%83%A2%E3%83%AC%E3%83%8E%E6%B0%B7%E6%B2%B3%2C_Patagonia.jpg/1280px-2013-02-26_Perito_Moreno_Glacier%2C_%E3%83%9A%E3%83%AA%E3%83%88%E3%83%A2%E3%83%AC%E3%83%8E%E6%B0%B7%E6%B2%B3%2C_Patagonia.jpg", "view", "veroyama · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2013-02-26_Perito_Moreno_Glacier,_%E3%83%9A%E3%83%AA%E3%83%88%E3%83%A2%E3%83%AC%E3%83%8E%E6%B0%B7%E6%B2%B3,_Patagonia.jpg"],
        ["7/73/Another_blue_lake_Fitz_Roy_Trail_Parque_Nacional_Los_Glaciares_El_Chalten_Argentina.jpg/1280px-Another_blue_lake_Fitz_Roy_Trail_Parque_Nacional_Los_Glaciares_El_Chalten_Argentina.jpg", "activity", "amanderson2 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Another_blue_lake_Fitz_Roy_Trail_Parque_Nacional_Los_Glaciares_El_Chalten_Argentina.jpg"]
      ] },
    { title: "Kheerganga Trek Camp", location: "Kheerganga, Parvati Valley", country: "India", category: "camping",
      price: 1600, weekendPrice: 1800, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 31.994, lng: 77.512,
      amenities: ["breakfast","firstaid"],
      description: "Alpine tents at 2,950 m at the top of the Kheerganga trek. Soak in the natural hot spring, eat dal-chawal under the stars and wake up to snow peaks all around.",
      photos: [
        ["b/bc/Glamping_%28Unsplash%29.jpg/1280px-Glamping_%28Unsplash%29.jpg", "exterior", "Cindy Chen cindychenc · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Glamping_(Unsplash).jpg"],
        ["8/82/Lake_Ala_Kul_Trek_%28Kyrgyzstan%2C_August_2019%29_-_91_%2850566044602%29.jpg/1280px-Lake_Ala_Kul_Trek_%28Kyrgyzstan%2C_August_2019%29_-_91_%2850566044602%29.jpg", "exterior", "Bruno Rijsman · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lake_Ala_Kul_Trek_(Kyrgyzstan,_August_2019)_-_91_(50566044602).jpg"],
        ["2/2a/Asdafa.jpg/1280px-Asdafa.jpg", "bedroom", "M.a.abdallah2 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Asdafa.jpg"],
        ["9/9c/ZC15_Grasnapolsky_2.JPG/1280px-ZC15_Grasnapolsky_2.JPG", "bedroom", "Ciell · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:ZC15_Grasnapolsky_2.JPG"],
        ["5/53/Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_%283242124999%29.jpg/1280px-Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_%283242124999%29.jpg", "bathroom", "TravelingOtter from Houston, Texas, USA · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_(3242124999).jpg"],
        ["2/2f/Kheer_Ganga.jpg/1280px-Kheer_Ganga.jpg", "area", "Malay Gupta · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kheer_Ganga.jpg"],
        ["3/38/Parvati_Valley%2C_Himachal_Pradesh.jpg/1280px-Parvati_Valley%2C_Himachal_Pradesh.jpg", "view", "Gurpreet Singh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Parvati_Valley,_Himachal_Pradesh.jpg"],
        ["4/43/Tosh_in_Monsoon%2C_July_2017.jpg/1280px-Tosh_in_Monsoon%2C_July_2017.jpg", "area", "Rahulsetiya94 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tosh_in_Monsoon,_July_2017.jpg"]
      ] },
    { title: "Yasuni Rainforest Eco-Lodge", location: "Napo, Yasuní", country: "Ecuador", category: "countryside",
      price: 12500, weekendPrice: 14400, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: -0.99, lng: -75.8,
      amenities: ["breakfast","firstaid"],
      description: "An eco-lodge on a black-water lagoon in one of the most biodiverse places on Earth. Climb the canopy tower, paddle with river dolphins and fall asleep to the jungle.",
      photos: [
        ["6/6a/Tree_Inn_-_Wolf.jpg/1280px-Tree_Inn_-_Wolf.jpg", "exterior", "Tree Inn · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tree_Inn_-_Wolf.jpg"],
        ["b/b4/Ku%C4%87ica_na_drvetu%2C_Putnikovo.jpg/1280px-Ku%C4%87ica_na_drvetu%2C_Putnikovo.jpg", "exterior", "Mickey Mystique · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ku%C4%87ica_na_drvetu,_Putnikovo.jpg"],
        ["e/ef/Ikea_Karlstad_Swivel_Chair_%283465043271%29.jpg/1280px-Ikea_Karlstad_Swivel_Chair_%283465043271%29.jpg", "living", "katherine raz from Chicago · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ikea_Karlstad_Swivel_Chair_(3465043271).jpg"],
        ["7/77/1low.jpg/1280px-1low.jpg", "bedroom", "Alirezamalayeri · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:1low.jpg"],
        ["f/f7/2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_003.jpg/1280px-2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_003.jpg", "dining", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_003.jpg"],
        ["1/1c/Hotel_Arts_%284048518695%29.jpg/1280px-Hotel_Arts_%284048518695%29.jpg", "bathroom", "Mack Male from Edmonton, AB, Canada · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Arts_(4048518695).jpg"],
        ["3/35/Bactris_Palm_Sunset.jpg/1280px-Bactris_Palm_Sunset.jpg", "view", "Lauren Whitehurst · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bactris_Palm_Sunset.jpg"],
        ["4/40/4_day_trip_to_La_Selva_Lodge_on_the_Napo_River_in_the_Amazon_jungle_of_E._Ecuador_-_lush_riverside_foliage_-_%2826593478720%29.jpg/1280px-4_day_trip_to_La_Selva_Lodge_on_the_Napo_River_in_the_Amazon_jungle_of_E._Ecuador_-_lush_riverside_foliage_-_%2826593478720%29.jpg", "area", "Murray Foubister · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:4_day_trip_to_La_Selva_Lodge_on_the_Napo_River_in_the_Amazon_jungle_of_E._Ecuador_-_lush_riverside_foliage_-_(26593478720).jpg"]
      ] },
    { title: "Palolem Beach Cottage", location: "Palolem, Goa", country: "India", category: "beach",
      price: 3900, weekendPrice: 4500, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 15.01, lng: 74.023,
      amenities: ["wifi","ac","breakfast","geyser"],
      description: "A wooden cottage on the crescent-shaped Palolem beach in South Goa. Calm water for swimming, dolphin boat trips and silent-disco nights.",
      photos: [
        ["d/dc/Wood_and_sun_-_Maldives.jpg/1280px-Wood_and_sun_-_Maldives.jpg", "exterior", "Simone Lovati · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Wood_and_sun_-_Maldives.jpg"],
        ["7/78/Cozy_living_room_with_a_view_of_the_lake_and_trees_in_the_background_at_midday.jpg/1280px-Cozy_living_room_with_a_view_of_the_lake_and_trees_in_the_background_at_midday.jpg", "living", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cozy_living_room_with_a_view_of_the_lake_and_trees_in_the_background_at_midday.jpg"],
        ["7/7b/Fairmont_The_Palm_%2811535774794%29.jpg/1280px-Fairmont_The_Palm_%2811535774794%29.jpg", "bedroom", "Marc Gerard Del Rosario · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Fairmont_The_Palm_(11535774794).jpg"],
        ["d/d8/Arnaga_-_S%C3%A0M.jpg/1280px-Arnaga_-_S%C3%A0M.jpg", "dining", "A1AA1A · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Arnaga_-_S%C3%A0M.jpg"],
        ["1/15/Executive_Suites_bath_room_%285078263379%29.jpg/1280px-Executive_Suites_bath_room_%285078263379%29.jpg", "bathroom", "Matt @ PEK from Taipei, Taiwan · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Executive_Suites_bath_room_(5078263379).jpg"],
        ["e/e9/Beach_shack_at_sunset%2C_Palolem%2C_Goa.jpg/1280px-Beach_shack_at_sunset%2C_Palolem%2C_Goa.jpg", "beach", "Niranjan Ramamurthy · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Beach_shack_at_sunset,_Palolem,_Goa.jpg"],
        ["7/7d/Sunset_at_Agonda_Beach.jpg/1280px-Sunset_at_Agonda_Beach.jpg", "sunset", "Mahabalaindia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sunset_at_Agonda_Beach.jpg"],
        ["3/3e/Cabo_da_Rama_Fort%2C_South_Goa.jpg/1280px-Cabo_da_Rama_Fort%2C_South_Goa.jpg", "area", "Rupeshsarkar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cabo_da_Rama_Fort,_South_Goa.jpg"]
      ] },
    { title: "Munnar Tea Estate Bungalow", location: "Munnar, Kerala", country: "India", category: "farm",
      price: 6200, weekendPrice: 7100, guests: 6, bedrooms: 3, beds: 3, bathrooms: 2, lat: 10.0889, lng: 77.0595,
      amenities: ["wifi","geyser","kitchen","parking","breakfast"],
      description: "A planter's bungalow in the middle of rolling tea gardens. Take a tea-factory tour, see the Nilgiri tahr at Eravikulam and wake up above the clouds.",
      photos: [
        ["2/27/Como_viv%C3%ADan_los_abuelos.jpg/1280px-Como_viv%C3%ADan_los_abuelos.jpg", "exterior", "MilyGuther · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Como_viv%C3%ADan_los_abuelos.jpg"],
        ["e/e8/Brier_Living_Room.jpg/1280px-Brier_Living_Room.jpg", "living", "ChrisCaparro · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Brier_Living_Room.jpg"],
        ["d/d7/La_Bastide_en_Gascogne_%2816%29.jpg/1280px-La_Bastide_en_Gascogne_%2816%29.jpg", "bedroom", "Tournasol7 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:La_Bastide_en_Gascogne_(16).jpg"],
        ["4/40/At_Morocco_2023_10.jpg/1280px-At_Morocco_2023_10.jpg", "bedroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Morocco_2023_10.jpg"],
        ["f/f5/Houston_Homes_-_Kitchen_Model.jpg/1280px-Houston_Homes_-_Kitchen_Model.jpg", "kitchen", "Houstonhomesmo · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Houston_Homes_-_Kitchen_Model.jpg"],
        ["6/64/Safari_Explorer_-_Commodore_Suite_Bath.jpg/1280px-Safari_Explorer_-_Commodore_Suite_Bath.jpg", "bathroom", "Elizabeth Carmel · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Safari_Explorer_-_Commodore_Suite_Bath.jpg"],
        ["9/9a/Eravikulam_National_Park-Anamudi-WUS07173.jpg/1280px-Eravikulam_National_Park-Anamudi-WUS07173.jpg", "view", "Rainer Halama · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Eravikulam_National_Park-Anamudi-WUS07173.jpg"],
        ["a/ae/Eravikulam_National_Park_DSC_0314.jpg/1280px-Eravikulam_National_Park_DSC_0314.jpg", "activity", "Ranjithsiji · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Eravikulam_National_Park_DSC_0314.jpg"]
      ] },
    { title: "Lochside Castle Stay at Eilean Donan", location: "Dornie, Scotland", country: "United Kingdom", category: "lake",
      price: 26000, weekendPrice: 29900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 57.274, lng: -5.516,
      amenities: ["wifi","geyser","parking","breakfast","tv"],
      description: "A stone cottage on the shore of Loch Duich, looking straight at one of Scotland's most photographed castles. Misty mornings, quiet evenings and the Isle of Skye an hour away.",
      photos: [
        ["5/5b/20210818_Eilean_Donan_Castle-9444.jpg/1280px-20210818_Eilean_Donan_Castle-9444.jpg", "exterior", "Balon Greyjoy · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20210818_Eilean_Donan_Castle-9444.jpg"],
        ["1/10/181_Palau_del_Rei_San%C3%A7_%28Valldemossa%29%2C_sal%C3%B3.jpg/1280px-181_Palau_del_Rei_San%C3%A7_%28Valldemossa%29%2C_sal%C3%B3.jpg", "living", "Enric · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:181_Palau_del_Rei_San%C3%A7_(Valldemossa),_sal%C3%B3.jpg"],
        ["8/8f/21-13-024-parlor.jpg/1280px-21-13-024-parlor.jpg", "living", "Dsdugan · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:21-13-024-parlor.jpg"],
        ["4/4d/2-osobowy_comfort_Hotel_Bartis.jpg/1280px-2-osobowy_comfort_Hotel_Bartis.jpg", "bedroom", "Maz3LT0v92 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2-osobowy_comfort_Hotel_Bartis.jpg"],
        ["b/b1/Chelsea_Pensioners%2C_London.JPG/1280px-Chelsea_Pensioners%2C_London.JPG", "dining", "Tinelot Wittermans · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chelsea_Pensioners,_London.JPG"],
        ["2/2b/13-02-27-wiesbaden-nassauer-hof-by-RalfR-032.jpg/1280px-13-02-27-wiesbaden-nassauer-hof-by-RalfR-032.jpg", "bathroom", "Ralf Roletschek · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:13-02-27-wiesbaden-nassauer-hof-by-RalfR-032.jpg"],
        ["9/97/An_Leth-allt_through_Coire_Dhuinnid_%28Loch_Duich%29_-_geograph.org.uk_-_6327020.jpg/1280px-An_Leth-allt_through_Coire_Dhuinnid_%28Loch_Duich%29_-_geograph.org.uk_-_6327020.jpg", "view", "Colin Park · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:An_Leth-allt_through_Coire_Dhuinnid_(Loch_Duich)_-_geograph.org.uk_-_6327020.jpg"],
        ["d/da/20210817_Quiraing-9184.jpg/1280px-20210817_Quiraing-9184.jpg", "area", "Balon Greyjoy · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20210817_Quiraing-9184.jpg"]
      ] },
    { title: "Grindelwald Alpine Cabin under the Eiger", location: "Grindelwald", country: "Switzerland", category: "mountain",
      price: 27000, weekendPrice: 31000, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 46.624, lng: 8.041,
      amenities: ["wifi","kitchen","balcony","geyser","parking"],
      description: "A pine cabin on the meadows above Grindelwald with the Eiger north face across the valley. The gondola to First and the Bachalpsee lake hike start ten minutes away.",
      photos: [
        ["4/4a/Chalet_pierre_et_bois_Valberg_%C3%A0_cot%C3%A9_%28Ouest_du_Garibeuil_%29_datant_avant_1970.jpg/1280px-Chalet_pierre_et_bois_Valberg_%C3%A0_cot%C3%A9_%28Ouest_du_Garibeuil_%29_datant_avant_1970.jpg", "exterior", "Aeroceanaute · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chalet_pierre_et_bois_Valberg_%C3%A0_cot%C3%A9_(Ouest_du_Garibeuil_)_datant_avant_1970.jpg"],
        ["2/29/Arnold-Park_Log_Home.jpg/1280px-Arnold-Park_Log_Home.jpg", "exterior", "Visitor7 · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Arnold-Park_Log_Home.jpg"],
        ["b/b2/Family_room_in_Camarillo%2C_California%2C_USA.jpg/1280px-Family_room_in_Camarillo%2C_California%2C_USA.jpg", "living", "Constanza · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Family_room_in_Camarillo,_California,_USA.jpg"],
        ["c/cf/Le_Mirador_Junior_Suite.jpg/1280px-Le_Mirador_Junior_Suite.jpg", "bedroom", "Marketing.mirador · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Le_Mirador_Junior_Suite.jpg"],
        ["d/d0/Budapest%2C_Astoria_Hotel%2C_53.jpg/1280px-Budapest%2C_Astoria_Hotel%2C_53.jpg", "bathroom", "Random photos 1989 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Budapest,_Astoria_Hotel,_53.jpg"],
        ["2/2c/048_Eiger_at_end_of_Sunset_Photo_by_Giles_Laurent.jpg/1280px-048_Eiger_at_end_of_Sunset_Photo_by_Giles_Laurent.jpg", "view", "Giles Laurent · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:048_Eiger_at_end_of_Sunset_Photo_by_Giles_Laurent.jpg"],
        ["5/5f/Bachsee_and_Wetterhorn_%2851097014093%29.jpg/1280px-Bachsee_and_Wetterhorn_%2851097014093%29.jpg", "activity", "Christoph Strässler from Oberdorf BL, Schweiz · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bachsee_and_Wetterhorn_(51097014093).jpg"],
        ["9/96/2025-08-22_-_Grindelwald_-_001.jpg/1280px-2025-08-22_-_Grindelwald_-_001.jpg", "area", "Oleg Yunakov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025-08-22_-_Grindelwald_-_001.jpg"]
      ] },
    { title: "Mendenhall Glacier Cabin", location: "Juneau, Alaska", country: "United States", category: "lake",
      price: 25500, weekendPrice: 29300, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 58.416, lng: -134.545,
      amenities: ["wifi","kitchen","parking","geyser","pets"],
      description: "A timber cabin near Mendenhall Lake with the glacier and Nugget Falls in view. Kayak among icebergs, spot bald eagles and watch whales on a day trip from Juneau.",
      photos: [
        ["a/af/00_1865_Blockhaus_in_Schweden.jpg/1280px-00_1865_Blockhaus_in_Schweden.jpg", "exterior", "W. Bulach · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:00_1865_Blockhaus_in_Schweden.jpg"],
        ["6/68/Pequena_Finl%C3%A2ndia_%289%29.jpg/1280px-Pequena_Finl%C3%A2ndia_%289%29.jpg", "exterior", "Eduardo P · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pequena_Finl%C3%A2ndia_(9).jpg"],
        ["e/ed/At_Tenerife_2019_682.jpg/1280px-At_Tenerife_2019_682.jpg", "living", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Tenerife_2019_682.jpg"],
        ["0/03/Kimpton_Da_An_Premium_Room.jpg/1280px-Kimpton_Da_An_Premium_Room.jpg", "bedroom", "Neynyrhtak · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kimpton_Da_An_Premium_Room.jpg"],
        ["f/ff/India_Adventure_-_Delhi_%2811841478083%29.jpg/1280px-India_Adventure_-_Delhi_%2811841478083%29.jpg", "bathroom", "William J Sisti from Morristown, NJ, USA · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:India_Adventure_-_Delhi_(11841478083).jpg"],
        ["5/5d/1_Face_Mendenhall_Glacier_gf945.jpg/1280px-1_Face_Mendenhall_Glacier_gf945.jpg", "view", "Gillfoto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:1_Face_Mendenhall_Glacier_gf945.jpg"],
        ["b/b8/Clouds_hang_over_Mendenhall_Glacier_and_Mendenhall_Lake.jpg/1280px-Clouds_hang_over_Mendenhall_Glacier_and_Mendenhall_Lake.jpg", "area", "Ben Hohenstatt · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Clouds_hang_over_Mendenhall_Glacier_and_Mendenhall_Lake.jpg"],
        ["f/f7/Juneau_Blueberry_1986_NC14.jpg/1280px-Juneau_Blueberry_1986_NC14.jpg", "activity", "Gillfoto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Juneau_Blueberry_1986_NC14.jpg"]
      ] },
    { title: "Old Manali Apple Orchard Homestay", location: "Old Manali, Himachal Pradesh", country: "India", category: "farm",
      price: 3400, weekendPrice: 3900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 32.256, lng: 77.174,
      amenities: ["wifi","geyser","kitchen","breakfast","parking"],
      description: "A family homestay inside an apple orchard in Old Manali. Pick apples in season, walk to Hadimba Temple through the deodar forest and try the cafés along Manu Temple Road.",
      photos: [
        ["d/d0/Oppdalsmuseet_Bygdemuseum_Skarsem_telefonsentral_1920%E2%80%9372_Telephone_office_Laft_t%C3%B8mmerhus_19c._Log_house_V%C3%A5r_Spring_Old_cog-jointed_timber_etc_Oppdal_Open-air_Museum_Norway_2019-04-10_3455.jpg/1280px-thumbnail.jpg", "exterior", "Wolfmann · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Oppdalsmuseet_Bygdemuseum_Skarsem_telefonsentral_1920%E2%80%9372_Telephone_office_Laft_t%C3%B8mmerhus_19c._Log_house_V%C3%A5r_Spring_Old_cog-jointed_timber_etc_Oppdal_Open-air_Museum_Norway_2019-04-10_3455.jpg"],
        ["6/63/Das_Wohnzimmer_von_meinem_Professor_-_panoramio.jpg/1280px-Das_Wohnzimmer_von_meinem_Professor_-_panoramio.jpg", "living", "ngocchat1014 · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Das_Wohnzimmer_von_meinem_Professor_-_panoramio.jpg"],
        ["9/91/Cozy_bedroom_with_a_large_bed_and_simple_decor_in_a_modern_home.jpg/1280px-Cozy_bedroom_with_a_large_bed_and_simple_decor_in_a_modern_home.jpg", "bedroom", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cozy_bedroom_with_a_large_bed_and_simple_decor_in_a_modern_home.jpg"],
        ["2/25/Askemo_home_appliances.jpg/1280px-Askemo_home_appliances.jpg", "kitchen", "أسكيمو · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Askemo_home_appliances.jpg"],
        ["0/0e/Fantastic_Suite_Bathroom_-_W_Montreal_%283227666742%29.jpg/1280px-Fantastic_Suite_Bathroom_-_W_Montreal_%283227666742%29.jpg", "bathroom", "TravelingOtter from Houston, Texas, USA · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Fantastic_Suite_Bathroom_-_W_Montreal_(3227666742).jpg"],
        ["5/5b/Vashisht_%2828322036940%29.jpg/1280px-Vashisht_%2828322036940%29.jpg", "area", "Ashwin Kumar from Bangalore, India · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Vashisht_(28322036940).jpg"],
        ["7/78/Hadimba_Devi_Temple%2C_Hidimba_Devi_Temple_Dhungari_Temple_Manali_and_around_vrtmrgmpksk_%2814%29.jpg/1280px-Hadimba_Devi_Temple%2C_Hidimba_Devi_Temple_Dhungari_Temple_Manali_and_around_vrtmrgmpksk_%2814%29.jpg", "area", "Vinayaraj · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hadimba_Devi_Temple,_Hidimba_Devi_Temple_Dhungari_Temple_Manali_and_around_vrtmrgmpksk_(14).jpg"],
        ["2/27/A_Tributary_of_Parvati_river%2C_Nov21.jpg/1280px-A_Tributary_of_Parvati_river%2C_Nov21.jpg", "garden", "Sammandi · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_Tributary_of_Parvati_river,_Nov21.jpg"]
      ] },
    { title: "Overwater Villa in the Maldives", location: "North Malé Atoll", country: "Maldives", category: "luxury",
      price: 62000, weekendPrice: 71300, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 4.3, lng: 73.5,
      amenities: ["wifi","ac","breakfast","tv","pool"],
      description: "A private villa on stilts over a turquoise lagoon, with steps straight into the water. Snorkel with reef fish and turtles, and eat dinner on the sand.",
      photos: [
        ["e/e9/Pool_Malediven_%2829447102695%29.jpg/1280px-Pool_Malediven_%2829447102695%29.jpg", "exterior", "dronepicr · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pool_Malediven_(29447102695).jpg"],
        ["2/24/Draeing_room.jpg/1280px-Draeing_room.jpg", "living", "Abu Sayeed · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Draeing_room.jpg"],
        ["8/88/5low.jpg/1280px-5low.jpg", "bedroom", "Alirezamalayeri · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:5low.jpg"],
        ["1/17/Dining_room_of_Roki%C5%A1kis_manor.jpg/1280px-Dining_room_of_Roki%C5%A1kis_manor.jpg", "dining", "Zidikai1 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_room_of_Roki%C5%A1kis_manor.jpg"],
        ["c/cc/Hotel_Suite_-_Bath_tub.jpg/1280px-Hotel_Suite_-_Bath_tub.jpg", "bathroom", "Quant · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Suite_-_Bath_tub.jpg"],
        ["1/1a/Ro%C3%A7a_Santo_Ant%C3%B3nio_Ecolodge_%28S%C3%A3o_Tom%C3%A9%29_%281%29.jpg/1280px-Ro%C3%A7a_Santo_Ant%C3%B3nio_Ecolodge_%28S%C3%A3o_Tom%C3%A9%29_%281%29.jpg", "pool", "Ji-Elle · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ro%C3%A7a_Santo_Ant%C3%B3nio_Ecolodge_(S%C3%A3o_Tom%C3%A9)_(1).jpg"],
        ["8/8f/Tetiana_Stepanets_sitting_on_a_jetty_above_the_lagoon%2C_Maldives_%28DSC05168%29.jpg/1280px-Tetiana_Stepanets_sitting_on_a_jetty_above_the_lagoon%2C_Maldives_%28DSC05168%29.jpg", "area", "Tetiana Stepanets · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tetiana_Stepanets_sitting_on_a_jetty_above_the_lagoon,_Maldives_(DSC05168).jpg"],
        ["7/73/Bathala_%28Maldives%29_8.JPG/1280px-Bathala_%28Maldives%29_8.JPG", "beach", "Gzzz · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bathala_(Maldives)_8.JPG"],
        ["1/19/Malediven_Aarah.jpg/1280px-Malediven_Aarah.jpg", "view", "Mekzholan · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Malediven_Aarah.jpg"]
      ] },
    { title: "Varkala Cliff Villa", location: "Varkala, Kerala", country: "India", category: "beach",
      price: 5400, weekendPrice: 6200, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 8.733, lng: 76.703,
      amenities: ["wifi","ac","kitchen","pool","breakfast"],
      description: "A villa on the red cliffs of Varkala with the Arabian Sea below. Ayurvedic massages, cliff-top cafés and a short walk down to the beach.",
      photos: [
        ["a/ad/Kudadoo_YYA.jpg/1280px-Kudadoo_YYA.jpg", "exterior", "Tyler · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kudadoo_YYA.jpg"],
        ["0/09/Inside_the_residence_of_the_French_Ambassador_to_Japan.jpg/1280px-Inside_the_residence_of_the_French_Ambassador_to_Japan.jpg", "living", "Syced · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Inside_the_residence_of_the_French_Ambassador_to_Japan.jpg"],
        ["4/4c/Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2809%29.jpg/1280px-Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2809%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Kasererbr%C3%A4u,_Salzburg_-_Zimmer_323_(09).jpg"],
        ["9/98/Countertop_in_a_white_kitchen.jpg/1280px-Countertop_in_a_white_kitchen.jpg", "kitchen", "Rickson93 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Countertop_in_a_white_kitchen.jpg"],
        ["f/f3/Crosswater_bathroom_setting_at_Deluxe_Bathrooms_Ireland.jpg/1280px-Crosswater_bathroom_setting_at_Deluxe_Bathrooms_Ireland.jpg", "bathroom", "DeluxeBath · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Crosswater_bathroom_setting_at_Deluxe_Bathrooms_Ireland.jpg"],
        ["f/fd/Impressions_from_a_beach_resort_near_Covelong_03.jpg/1280px-Impressions_from_a_beach_resort_near_Covelong_03.jpg", "pool", "Kritzolina · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Impressions_from_a_beach_resort_near_Covelong_03.jpg"],
        ["6/6d/Varkala_Cliff_Sunset_by_KS.jpg/1280px-Varkala_Cliff_Sunset_by_KS.jpg", "beach", "Krissubh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Varkala_Cliff_Sunset_by_KS.jpg"],
        ["d/dc/Kerala_back_waters_image.jpg/1280px-Kerala_back_waters_image.jpg", "activity", "Sai Harsha chimmiri · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kerala_back_waters_image.jpg"]
      ] },
    { title: "Coorg Coffee Plantation Stay", location: "Madikeri, Coorg", country: "India", category: "farm",
      price: 4400, weekendPrice: 5100, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 12.4244, lng: 75.7382,
      amenities: ["wifi","geyser","kitchen","parking","breakfast","pets"],
      description: "A homestay on a working coffee and pepper estate. Walk the plantation with the owner, visit Abbey Falls and drink coffee picked a few metres from your room.",
      photos: [
        ["0/03/English_Limestone_Cottage_with_Garden_in_full_bloom_%289708762863%29.jpg/1280px-English_Limestone_Cottage_with_Garden_in_full_bloom_%289708762863%29.jpg", "exterior", "F. D. Richards from Clinton, MI · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:English_Limestone_Cottage_with_Garden_in_full_bloom_(9708762863).jpg"],
        ["4/47/Bungalow_N%C2%B010_-_Living_room_%2816575188626%29.jpg/1280px-Bungalow_N%C2%B010_-_Living_room_%2816575188626%29.jpg", "living", "Bernard DUPONT from FRANCE · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bungalow_N%C2%B010_-_Living_room_(16575188626).jpg"],
        ["0/03/Hotel_bed_with_lit_lamp_at_Hotel_Esplanade_in_October_2023.jpg/1280px-Hotel_bed_with_lit_lamp_at_Hotel_Esplanade_in_October_2023.jpg", "bedroom", "JIP · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_bed_with_lit_lamp_at_Hotel_Esplanade_in_October_2023.jpg"],
        ["3/3d/Interieur_kelder%2C_aanrecht_in_keuken_-_Baarn_-_20338509_-_RCE.jpg/1280px-Interieur_kelder%2C_aanrecht_in_keuken_-_Baarn_-_20338509_-_RCE.jpg", "kitchen", "Ger Barbiers · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Interieur_kelder,_aanrecht_in_keuken_-_Baarn_-_20338509_-_RCE.jpg"],
        ["7/78/Safari_Quest_-_Captain_Stateroom_Bath.jpg/1280px-Safari_Quest_-_Captain_Stateroom_Bath.jpg", "bathroom", "Attributed to Un-Cruise Adventures · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Safari_Quest_-_Captain_Stateroom_Bath.jpg"],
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
        ["7/71/Janes_Parlor.JPG/1280px-Janes_Parlor.JPG", "living", "The original uploader was Billy Hathorn at English Wikipedia. · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Janes_Parlor.JPG"],
        ["7/7f/Looking_NE_from_entry_hall_at_parlour_-_Tinsley_Living_Farm_-_Museum_of_the_Rockies_-_2013-07-08.jpg/1280px-Looking_NE_from_entry_hall_at_parlour_-_Tinsley_Living_Farm_-_Museum_of_the_Rockies_-_2013-07-08.jpg", "living", "Tim Evanson · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Looking_NE_from_entry_hall_at_parlour_-_Tinsley_Living_Farm_-_Museum_of_the_Rockies_-_2013-07-08.jpg"],
        ["7/79/Room%40africana.jpg/1280px-Room%40africana.jpg", "bedroom", "Tonylyongreas · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Room@africana.jpg"],
        ["5/59/COMEDOR.jpg/1280px-COMEDOR.jpg", "dining", "Kikorro · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:COMEDOR.jpg"],
        ["e/e5/13-02-27-wiesbaden-nassauer-hof-by-RalfR-033.jpg/1280px-13-02-27-wiesbaden-nassauer-hof-by-RalfR-033.jpg", "bathroom", "Ralf Roletschek · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:13-02-27-wiesbaden-nassauer-hof-by-RalfR-033.jpg"],
        ["8/89/Boats%2C_inner_dock%2C_Stonehaven_harbour_-_geograph.org.uk_-_7355465.jpg/1280px-Boats%2C_inner_dock%2C_Stonehaven_harbour_-_geograph.org.uk_-_7355465.jpg", "area", "Bill Harrison · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Boats,_inner_dock,_Stonehaven_harbour_-_geograph.org.uk_-_7355465.jpg"],
        ["a/aa/Sea_cliffs_at_Fowlsheugh_nature_reserve.jpg/1280px-Sea_cliffs_at_Fowlsheugh_nature_reserve.jpg", "view", "Thomas Fuhrmann · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sea_cliffs_at_Fowlsheugh_nature_reserve.jpg"]
      ] },
    { title: "Lake Lucerne Villa", location: "Lucerne", country: "Switzerland", category: "villa",
      price: 39000, weekendPrice: 44900, guests: 8, bedrooms: 4, beds: 4, bathrooms: 3, lat: 47.05, lng: 8.3093,
      amenities: ["wifi","kitchen","parking","balcony","tv","washer"],
      description: "A lakeside villa with its own jetty and views of Mount Pilatus. Stroll to the Chapel Bridge, take a steamer across the lake and ride the world's steepest cogwheel railway.",
      photos: [
        ["1/17/Schweinfurt%2C_Villa_Gademann_20170513_001.jpg/1280px-Schweinfurt%2C_Villa_Gademann_20170513_001.jpg", "exterior", "Tilman2007 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Schweinfurt,_Villa_Gademann_20170513_001.jpg"],
        ["c/c2/Highlander_Hotel_lobby_%286350025270%29.jpg/1280px-Highlander_Hotel_lobby_%286350025270%29.jpg", "living", "eGuide Travel · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Highlander_Hotel_lobby_(6350025270).jpg"],
        ["7/7f/At_Salvador%2C_Bahia_2025_206.jpg/1280px-At_Salvador%2C_Bahia_2025_206.jpg", "bedroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Salvador,_Bahia_2025_206.jpg"],
        ["2/2b/Bed_in_hotel_room_3.jpg/1280px-Bed_in_hotel_room_3.jpg", "bedroom", "Kurt Kaiser · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bed_in_hotel_room_3.jpg"],
        ["6/64/Nassauer_Hof_%28DerHexer%29_2013-02-27_31.jpg/1280px-Nassauer_Hof_%28DerHexer%29_2013-02-27_31.jpg", "bathroom", "Martin Rulsch, Wikimedia Commons · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nassauer_Hof_(DerHexer)_2013-02-27_31.jpg"],
        ["9/90/20240906.Lake_Lucerne.-011.jpg/1280px-20240906.Lake_Lucerne.-011.jpg", "view", "Bybbisch94 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20240906.Lake_Lucerne.-011.jpg"],
        ["8/80/20240906.Ansichten_von_Luzern.-016.3.jpg/1280px-20240906.Ansichten_von_Luzern.-016.3.jpg", "area", "Bybbisch94 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20240906.Ansichten_von_Luzern.-016.3.jpg"],
        ["b/ba/Pilatus_from_Weggis.jpg/1280px-Pilatus_from_Weggis.jpg", "activity", "Paradise Chronicle · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pilatus_from_Weggis.jpg"]
      ] },
    { title: "Fjord and Glacier House", location: "Olden, Nordfjord", country: "Norway", category: "lake",
      price: 27500, weekendPrice: 31600, guests: 6, bedrooms: 3, beds: 3, bathrooms: 2, lat: 61.837, lng: 6.807,
      amenities: ["wifi","kitchen","parking","balcony","geyser"],
      description: "A red wooden house on the Nordfjord with glacier-fed lakes all around. Walk to the Briksdal Glacier, ride the Loen Skylift and swim in the clear fjord in summer.",
      photos: [
        ["7/7f/Holzh%C3%A4user_in_Gnalp_01.jpg/1280px-Holzh%C3%A4user_in_Gnalp_01.jpg", "exterior", "Pakeha · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Holzh%C3%A4user_in_Gnalp_01.jpg"],
        ["0/00/At_Tenerife_2019_683.jpg/1280px-At_Tenerife_2019_683.jpg", "living", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Tenerife_2019_683.jpg"],
        ["2/27/Maritim%2C_Cologne_%281X7A6948%29.jpg/1280px-Maritim%2C_Cologne_%281X7A6948%29.jpg", "bedroom", "Matti Blume · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Maritim,_Cologne_(1X7A6948).jpg"],
        ["3/35/2021-10-11_17_21_07_View_across_a_standard_king_bedroom_towards_the_exit_on_the_22nd_floor_of_the_Diamond_Head_Tower_at_the_Hyatt_Regency_Waikiki_Resort_and_Spa_in_Waikiki%2C_Honolulu%2C_Oahu%2C_Hawaii.jpg/1280px-thumbnail.jpg", "bedroom", "Famartin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2021-10-11_17_21_07_View_across_a_standard_king_bedroom_towards_the_exit_on_the_22nd_floor_of_the_Diamond_Head_Tower_at_the_Hyatt_Regency_Waikiki_Resort_and_Spa_in_Waikiki,_Honolulu,_Oahu,_Hawaii.jpg"],
        ["3/34/Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_%283242955406%29.jpg/1280px-Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_%283242955406%29.jpg", "bathroom", "TravelingOtter from Houston, Texas, USA · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Executive_Suite_Bathroom_-_Four_Points_L%C3%A9vis_(3242955406).jpg"],
        ["c/c3/River_of_Briksdal_glacier.jpg/1280px-River_of_Briksdal_glacier.jpg", "activity", "Olga1969 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:River_of_Briksdal_glacier.jpg"],
        ["0/0c/Oldebukta_%26_Nordfjord.JPG/1280px-Oldebukta_%26_Nordfjord.JPG", "view", "Ximonic, Simo Räsänen · CC BY 2.5 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Oldebukta_%26_Nordfjord.JPG"],
        ["6/61/00_3378_Melkevollbreen_Glacier_%28Norway%29.jpg/1280px-00_3378_Melkevollbreen_Glacier_%28Norway%29.jpg", "area", "W. Bulach · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:00_3378_Melkevollbreen_Glacier_(Norway).jpg"],
        ["9/9a/Aurora_borealis_%2816687080770%29.jpg/1280px-Aurora_borealis_%2816687080770%29.jpg", "view", "zekang zhang · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_borealis_(16687080770).jpg"],
        ["f/f7/Aurora_borealis_%2816686859718%29.jpg/1280px-Aurora_borealis_%2816686859718%29.jpg", "view", "zekang zhang · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_borealis_(16686859718).jpg"]
      ] },
    { title: "Solang Valley Ski Chalet", location: "Solang Valley, Manali", country: "India", category: "mountain",
      price: 5200, weekendPrice: 6000, guests: 6, bedrooms: 3, beds: 3, bathrooms: 2, lat: 32.316, lng: 77.157,
      amenities: ["wifi","geyser","kitchen","parking","balcony","backup"],
      description: "A chalet at the foot of the Solang ski slopes. Ski and snowboard in winter, paraglide and ride the ropeway in summer, and drive up to the Atal Tunnel and Sissu.",
      photos: [
        ["8/8a/Mountain%27s_chalet_in_summer.jpg/1280px-Mountain%27s_chalet_in_summer.jpg", "exterior", "An insect photographer · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mountain%27s_chalet_in_summer.jpg"],
        ["c/c0/Drawing_Room_%26_Library_-_Vihula_Manor_Country_Club_%26_Spa.jpg/1280px-Drawing_Room_%26_Library_-_Vihula_Manor_Country_Club_%26_Spa.jpg", "living", "Unique Hotels · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Drawing_Room_%26_Library_-_Vihula_Manor_Country_Club_%26_Spa.jpg"],
        ["4/42/Business_Room%2C_Hotel_Adlon_Berlin.JPG/1280px-Business_Room%2C_Hotel_Adlon_Berlin.JPG", "bedroom", "Are Skarstein Kolberg · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Business_Room,_Hotel_Adlon_Berlin.JPG"],
        ["b/b7/At_S%C3%A3o_Paulo_2023_048.jpg/1280px-At_S%C3%A3o_Paulo_2023_048.jpg", "bedroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_S%C3%A3o_Paulo_2023_048.jpg"],
        ["0/01/A_cozy_kitchen_is_filled_with_holiday_decorations.jpg/1280px-A_cozy_kitchen_is_filled_with_holiday_decorations.jpg", "kitchen", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_cozy_kitchen_is_filled_with_holiday_decorations.jpg"],
        ["4/4c/Granlusso_Bathroom_setting_at_Deluxe_bathrooms.jpg/1280px-Granlusso_Bathroom_setting_at_Deluxe_bathrooms.jpg", "bathroom", "DeluxeBath · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Granlusso_Bathroom_setting_at_Deluxe_bathrooms.jpg"],
        ["4/49/Himalayas_as_seen_from_Solang.jpg/1280px-Himalayas_as_seen_from_Solang.jpg", "view", "Chinchu.c · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Himalayas_as_seen_from_Solang.jpg"],
        ["5/59/Sissu_Lake%2C_Lahaul%2C_Himachal_Pradesh%2C_India.jpg/1280px-Sissu_Lake%2C_Lahaul%2C_Himachal_Pradesh%2C_India.jpg", "activity", "UnpetitproleX · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sissu_Lake,_Lahaul,_Himachal_Pradesh,_India.jpg"]
      ] },
    { title: "Om Beach Camp in Gokarna", location: "Gokarna, Karnataka", country: "India", category: "camping",
      price: 1700, weekendPrice: 2000, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 14.519, lng: 74.317,
      amenities: ["breakfast","firstaid"],
      description: "Beach tents on the Om-shaped bay of Gokarna. Walk the beach trek to Half Moon and Paradise beaches and watch a fiery sunset from the rocks.",
      photos: [
        ["9/94/Rural_Campgrounds_%28Unsplash%29.jpg/1280px-Rural_Campgrounds_%28Unsplash%29.jpg", "exterior", "Caylee Betts cayleebetts · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Rural_Campgrounds_(Unsplash).jpg"],
        ["5/5d/Alpy%2C_imgp3342_%282019-08%29.jpg/1280px-Alpy%2C_imgp3342_%282019-08%29.jpg", "exterior", "Jiří Bubeníček · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Alpy,_imgp3342_(2019-08).jpg"],
        ["4/4a/Pietrosul_Rodnei%2C_Maramures%2C_Romania.jpg/1280px-Pietrosul_Rodnei%2C_Maramures%2C_Romania.jpg", "exterior", "Martin Kozák · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pietrosul_Rodnei,_Maramures,_Romania.jpg"],
        ["a/ac/Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2808%29.jpg/1280px-Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2808%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Kasererbr%C3%A4u,_Salzburg_-_Zimmer_323_(08).jpg"],
        ["4/4d/Claudia_Bathroom.jpg/1280px-Claudia_Bathroom.jpg", "bathroom", "Noseallergy · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Claudia_Bathroom.jpg"],
        ["4/44/Om_Rock_Cafe.jpg/1280px-Om_Rock_Cafe.jpg", "beach", "Alexey Komarov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Om_Rock_Cafe.jpg"],
        ["7/79/Gokarna%2C_February%2C_2018-7.jpg/1280px-Gokarna%2C_February%2C_2018-7.jpg", "area", "Alexey Komarov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gokarna,_February,_2018-7.jpg"],
        ["0/06/Kudle_beach.jpg/1280px-Kudle_beach.jpg", "sunset", "Shveta.js · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kudle_beach.jpg"]
      ] },
    { title: "Cappadocia Cave Suite", location: "Göreme, Cappadocia", country: "Turkey", category: "luxury",
      price: 18500, weekendPrice: 21300, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 38.643, lng: 34.829,
      amenities: ["wifi","ac","breakfast","geyser","balcony","pool"],
      description: "A suite carved into the soft rock of Göreme, with a terrace for watching hundreds of hot-air balloons at sunrise. Explore fairy chimneys and underground cities.",
      photos: [
        ["d/d2/Capadoccia_Aug_2023_13_51_26_805000.jpeg/1280px-Capadoccia_Aug_2023_13_51_26_805000.jpeg", "exterior", "Robot8A · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Capadoccia_Aug_2023_13_51_26_805000.jpeg"],
        ["7/78/Carlton_Terrace.jpg/1280px-Carlton_Terrace.jpg", "living", "Armistead Prroperty · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Carlton_Terrace.jpg"],
        ["d/d4/Turndown_service_%289285555655%29.jpg/1280px-Turndown_service_%289285555655%29.jpg", "bedroom", "Kirt Edblom from Kihei, Hi, United States · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Turndown_service_(9285555655).jpg"],
        ["a/a4/Evia_Interiores_Comedor.jpg/1280px-Evia_Interiores_Comedor.jpg", "dining", "Grupo Miraro · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Evia_Interiores_Comedor.jpg"],
        ["5/5a/Bagno_in_camera_di_Villa_Grazia_Alghero_Sardegna.jpg/1280px-Bagno_in_camera_di_Villa_Grazia_Alghero_Sardegna.jpg", "bathroom", "Carletto890 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bagno_in_camera_di_Villa_Grazia_Alghero_Sardegna.jpg"],
        ["d/d5/VistaFederacion-jul2022-0024.jpg/1280px-VistaFederacion-jul2022-0024.jpg", "pool", "Ezarate · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:VistaFederacion-jul2022-0024.jpg"],
        ["9/92/G%C3%B6reme%2C_Nev%C5%9Fehir_02.jpg/1280px-G%C3%B6reme%2C_Nev%C5%9Fehir_02.jpg", "area", "Gökhan Can · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:G%C3%B6reme,_Nev%C5%9Fehir_02.jpg"],
        ["6/62/U%C3%A7hisar_Cave_house_and_Caf%C3%A9.jpg/1280px-U%C3%A7hisar_Cave_house_and_Caf%C3%A9.jpg", "area", "prilfish · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:U%C3%A7hisar_Cave_house_and_Caf%C3%A9.jpg"]
      ] },
    { title: "Loch Ness Castle Cottage", location: "Drumnadrochit, Scotland", country: "United Kingdom", category: "lake",
      price: 16000, weekendPrice: 18400, guests: 4, bedrooms: 2, beds: 3, bathrooms: 1, lat: 57.324, lng: -4.442,
      amenities: ["wifi","kitchen","parking","geyser","balcony"],
      description: "A Highland cottage above Loch Ness with the ruins of Urquhart Castle below. Take a boat on the loch, hike the Great Glen Way and keep an eye out for Nessie.",
      photos: [
        ["6/62/Zentralbibliothek_Solothurn_Ernst_Kl%C3%B6ti_0770_Planetenweg.jpg/1280px-Zentralbibliothek_Solothurn_Ernst_Kl%C3%B6ti_0770_Planetenweg.jpg", "exterior", "Ernst Klöti · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Zentralbibliothek_Solothurn_Ernst_Kl%C3%B6ti_0770_Planetenweg.jpg"],
        ["7/72/Bilioth%C3%A8que_ALBI_et_bureau_VOLGA.jpg/1280px-Bilioth%C3%A8que_ALBI_et_bureau_VOLGA.jpg", "living", "TEMAHOME President · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bilioth%C3%A8que_ALBI_et_bureau_VOLGA.jpg"],
        ["c/cc/Bedroom_at_Les_Suites_Orient%2C_Bund_Shanghai.jpg/1280px-Bedroom_at_Les_Suites_Orient%2C_Bund_Shanghai.jpg", "bedroom", "Daniel Case · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bedroom_at_Les_Suites_Orient,_Bund_Shanghai.jpg"],
        ["e/e0/Belvedere_House_dining_room.jpg/1280px-Belvedere_House_dining_room.jpg", "dining", "Joseywales1961 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Belvedere_House_dining_room.jpg"],
        ["5/56/13-02-27-wiesbaden-nassauer-hof-by-RalfR-034.jpg/1280px-13-02-27-wiesbaden-nassauer-hof-by-RalfR-034.jpg", "bathroom", "Ralf Roletschek · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:13-02-27-wiesbaden-nassauer-hof-by-RalfR-034.jpg"],
        ["4/4f/20210818_Urquhart_Castle-9535.jpg/1280px-20210818_Urquhart_Castle-9535.jpg", "area", "Balon Greyjoy · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20210818_Urquhart_Castle-9535.jpg"],
        ["a/aa/Borlum_Bay%2C_Loch_Ness_-_geograph.org.uk_-_1779187.jpg/1280px-Borlum_Bay%2C_Loch_Ness_-_geograph.org.uk_-_1779187.jpg", "view", "Ian Stewart · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Borlum_Bay,_Loch_Ness_-_geograph.org.uk_-_1779187.jpg"],
        ["5/53/2020-10-17-Glencoe_1995-1642.jpg/1280px-2020-10-17-Glencoe_1995-1642.jpg", "area", "Superbass · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2020-10-17-Glencoe_1995-1642.jpg"]
      ] },
    { title: "Lakefront Apartment near Chillon Castle", location: "Montreux", country: "Switzerland", category: "lake",
      price: 23500, weekendPrice: 27000, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 46.414, lng: 6.927,
      amenities: ["wifi","kitchen","balcony","tv","ac"],
      description: "A sunny flat on Lake Geneva with the Alps across the water. Walk the lakeside promenade to Chillon Castle and spend an afternoon in the Lavaux vineyards.",
      photos: [
        ["5/54/Darat_Al_Funun_71.JPG/1280px-Darat_Al_Funun_71.JPG", "living", "Tarawneh · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Darat_Al_Funun_71.JPG"],
        ["7/7b/At_Salvador%2C_Bahia_2025_207.jpg/1280px-At_Salvador%2C_Bahia_2025_207.jpg", "bedroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Salvador,_Bahia_2025_207.jpg"],
        ["3/3f/HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_balcony_view_living_room_n_bedroom_Apr-2013.JPG/1280px-HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_balcony_view_living_room_n_bedroom_Apr-2013.JPG", "living", "Ngsyatowuahg · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_balcony_view_living_room_n_bedroom_Apr-2013.JPG"],
        ["0/02/HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_living_room_Apr-2013.JPG/1280px-HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_living_room_Apr-2013.JPG", "living", "Ngsyatowuahg · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_living_room_Apr-2013.JPG"],
        ["d/d6/Nassauer_Hof_%28DerHexer%29_2013-02-27_52.jpg/1280px-Nassauer_Hof_%28DerHexer%29_2013-02-27_52.jpg", "bathroom", "Martin Rulsch, Wikimedia Commons · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nassauer_Hof_(DerHexer)_2013-02-27_52.jpg"],
        ["8/89/Gothic_shot_of_Ch%C3%A2teau_de_Chillon.jpg/1280px-Gothic_shot_of_Ch%C3%A2teau_de_Chillon.jpg", "area", "B.nehemie · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gothic_shot_of_Ch%C3%A2teau_de_Chillon.jpg"],
        ["6/66/GLAM_on_Tour_Montreux_2022_02.jpg/1280px-GLAM_on_Tour_Montreux_2022_02.jpg", "view", "Adoscam · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:GLAM_on_Tour_Montreux_2022_02.jpg"],
        ["7/7e/Autumn_in_the_vineyards_%2844914504795%29.jpg/1280px-Autumn_in_the_vineyards_%2844914504795%29.jpg", "activity", "visamatti · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Autumn_in_the_vineyards_(44914504795).jpg"]
      ] },
    { title: "Snow-View Villa in Manali", location: "Manali, Himachal Pradesh", country: "India", category: "villa",
      price: 7800, weekendPrice: 9000, guests: 8, bedrooms: 4, beds: 4, bathrooms: 3, lat: 32.243, lng: 77.189,
      amenities: ["wifi","geyser","kitchen","parking","tv","backup","balcony"],
      description: "A stone-and-wood villa above the Beas River with snow peaks from every bedroom. Perfect for groups: big living room, bonfire area and a cook on request.",
      photos: [
        ["4/49/Fuji%2C_assorted_-_FujiAssorted6853.jpg/1280px-Fuji%2C_assorted_-_FujiAssorted6853.jpg", "exterior", "lumoplank · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Fuji,_assorted_-_FujiAssorted6853.jpg"],
        ["a/ab/CITIB-LOEWE.jpg/1280px-CITIB-LOEWE.jpg", "living", "Jan Prucha · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:CITIB-LOEWE.jpg"],
        ["b/bf/JUNIOR_SUITE_ROOM_-_Teraskita_Hotel_Makassar.jpg/1280px-JUNIOR_SUITE_ROOM_-_Teraskita_Hotel_Makassar.jpg", "bedroom", "Allvin Garamar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:JUNIOR_SUITE_ROOM_-_Teraskita_Hotel_Makassar.jpg"],
        ["2/25/At_Wiki_Indaba_2023_248.jpg/1280px-At_Wiki_Indaba_2023_248.jpg", "bedroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Wiki_Indaba_2023_248.jpg"],
        ["4/42/Kitchen_area_with_modern_appliances_and_wooden_cabinets.jpg/1280px-Kitchen_area_with_modern_appliances_and_wooden_cabinets.jpg", "kitchen", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kitchen_area_with_modern_appliances_and_wooden_cabinets.jpg"],
        ["7/74/Shenzhen_Hotel_Marriot_bathroom_1310602-PSD.jpg/1280px-Shenzhen_Hotel_Marriot_bathroom_1310602-PSD.jpg", "bathroom", "Ermell · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Shenzhen_Hotel_Marriot_bathroom_1310602-PSD.jpg"],
        ["e/ed/Ice_is_Nice.jpg/1280px-Ice_is_Nice.jpg", "view", "Yogijava1 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ice_is_Nice.jpg"],
        ["0/00/Beas_River_view.jpg/1280px-Beas_River_view.jpg", "area", "Kamalkant0411 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Beas_River_view.jpg"],
        ["8/80/Beas_River%2C_Kullu_Valley.jpg/1280px-Beas_River%2C_Kullu_Valley.jpg", "area", "Vivek Vikram Singh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Beas_River,_Kullu_Valley.jpg"]
      ] },
    { title: "Bora Bora Lagoon Bungalow", location: "Bora Bora", country: "French Polynesia", category: "luxury",
      price: 78000, weekendPrice: 89700, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: -16.5, lng: -151.741,
      amenities: ["wifi","ac","breakfast","pool","tv"],
      description: "An overwater bungalow in the famous blue lagoon of Bora Bora, facing Mount Otemanu. Swim with rays, snorkel the coral gardens and watch the sunset from your deck.",
      photos: [
        ["4/42/Boathouse_neighborhood_%28Unsplash%29.jpg/1280px-Boathouse_neighborhood_%28Unsplash%29.jpg", "exterior", "Ishan @seefromthesky seefromthesky · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Boathouse_neighborhood_(Unsplash).jpg"],
        ["8/86/Best_LED_TV_2020.jpg/1280px-Best_LED_TV_2020.jpg", "living", "TanmoyMisra · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Best_LED_TV_2020.jpg"],
        ["d/d5/Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2804%29.jpg/1280px-Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2804%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Kasererbr%C3%A4u,_Salzburg_-_Zimmer_323_(04).jpg"],
        ["c/c5/Dining_room_set%2C_designed_by_Peter_Behrens%2C_made_by_M%C3%B6belschreinerei_Anton_Bl%C3%BCggl%2C_Berlin%2C_1902%2C_oak%2C_slate%2C_brass%2C_glass%2C_view_1_of_3_-_Br%C3%B6han_Museum%2C_Berlin_-_DSC04076.JPG/1280px-thumbnail.jpg", "dining", "Daderot · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_room_set,_designed_by_Peter_Behrens,_made_by_M%C3%B6belschreinerei_Anton_Bl%C3%BCggl,_Berlin,_1902,_oak,_slate,_brass,_glass,_view_1_of_3_-_Br%C3%B6han_Museum,_Berlin_-_DSC04076.JPG"],
        ["4/44/Laurel_Point_Inn_%281350944991%29.jpg/1280px-Laurel_Point_Inn_%281350944991%29.jpg", "bathroom", "Travis Isaacs from Seattle, WA, USA · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Laurel_Point_Inn_(1350944991).jpg"],
        ["6/64/Sunbeds_at_a_hotel_pool.jpg/1280px-Sunbeds_at_a_hotel_pool.jpg", "pool", "Kritzolina · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sunbeds_at_a_hotel_pool.jpg"],
        ["c/c5/Bora-Bora_French_Polynesia_-_panoramio_%283%29.jpg/1280px-Bora-Bora_French_Polynesia_-_panoramio_%283%29.jpg", "view", "Michelle Maria · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bora-Bora_French_Polynesia_-_panoramio_(3).jpg"],
        ["c/c2/Borabridge.jpg/1280px-Borabridge.jpg", "area", "K5 Boardshop · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Borabridge.jpg"],
        ["e/e5/Bora-Bora_French_Polynesia_-_panoramio_%284%29.jpg/1280px-Bora-Bora_French_Polynesia_-_panoramio_%284%29.jpg", "beach", "Michelle Maria · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bora-Bora_French_Polynesia_-_panoramio_(4).jpg"]
      ] },
    { title: "Santorini Caldera-View Suite", location: "Oia, Santorini", country: "Greece", category: "luxury",
      price: 44000, weekendPrice: 50600, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 36.4618, lng: 25.3753,
      amenities: ["wifi","ac","pool","breakfast","balcony"],
      description: "A white cave suite with a plunge pool over the caldera in Oia. Watch the famous sunset, swim at the red and black beaches and sail around the volcano.",
      photos: [
        ["c/cc/Resurrection_of_the_Lord_Holy_Orthodox_Church_in_%CE%9F%CE%AF%CE%B1.jpg/1280px-Resurrection_of_the_Lord_Holy_Orthodox_Church_in_%CE%9F%CE%AF%CE%B1.jpg", "exterior", "Je-str · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Resurrection_of_the_Lord_Holy_Orthodox_Church_in_%CE%9F%CE%AF%CE%B1.jpg"],
        ["e/ea/Living_room_%28Unsplash%29.jpg/1280px-Living_room_%28Unsplash%29.jpg", "living", "Jarosław Ceborski jarson · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Living_room_(Unsplash).jpg"],
        ["4/44/29._Bonner_Stammtisch%2C_Petersberg_%28Hotelzimmer_2._OG%29.jpg/1280px-29._Bonner_Stammtisch%2C_Petersberg_%28Hotelzimmer_2._OG%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:29._Bonner_Stammtisch,_Petersberg_(Hotelzimmer_2._OG).jpg"],
        ["1/1c/HK_Mid-Levels_FV_%E6%AE%B7%E6%A8%BA%E8%8A%B1%E5%9C%92_Blessings_Garden_Towers_living_room_January_2016_DSC_002.jpg/1280px-HK_Mid-Levels_FV_%E6%AE%B7%E6%A8%BA%E8%8A%B1%E5%9C%92_Blessings_Garden_Towers_living_room_January_2016_DSC_002.jpg", "dining", "HUONGCH RAITAOW woo · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:HK_Mid-Levels_FV_%E6%AE%B7%E6%A8%BA%E8%8A%B1%E5%9C%92_Blessings_Garden_Towers_living_room_January_2016_DSC_002.jpg"],
        ["6/6e/Cedar_Tub_%28246789781%29.jpeg/1280px-Cedar_Tub_%28246789781%29.jpeg", "bathroom", "Andrew Currie · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cedar_Tub_(246789781).jpeg"],
        ["5/5a/Hotel_Excelsior_Bay_Pool_%2814526740936%29.jpg/1280px-Hotel_Excelsior_Bay_Pool_%2814526740936%29.jpg", "pool", "Tony Hisgett from Birmingham, UK · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Excelsior_Bay_Pool_(14526740936).jpg"],
        ["f/fc/Santorini_%2852294146266%29.jpg/1280px-Santorini_%2852294146266%29.jpg", "area", "david delewski from Washington, DC, United States · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Santorini_(52294146266).jpg"],
        ["3/35/D%C3%B4mes_bleus_%C3%A0_Oia.jpg/1280px-D%C3%B4mes_bleus_%C3%A0_Oia.jpg", "sunset", "Anthony Baratier · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:D%C3%B4mes_bleus_%C3%A0_Oia.jpg"]
      ] },
    { title: "Stirling Castle View Townhouse", location: "Stirling, Scotland", country: "United Kingdom", category: "city",
      price: 12500, weekendPrice: 14400, guests: 5, bedrooms: 3, beds: 3, bathrooms: 2, lat: 56.123, lng: -3.946,
      amenities: ["wifi","kitchen","washer","tv","geyser"],
      description: "A Georgian townhouse in Stirling's old town, five minutes on foot from Stirling Castle. Great base for the Wallace Monument, Loch Lomond and the Trossachs.",
      photos: [
        ["4/4e/Mainberger_Stra%C3%9Fe_10_Schweinfurt_20181019_001.jpg/1280px-Mainberger_Stra%C3%9Fe_10_Schweinfurt_20181019_001.jpg", "exterior", "Tilman2007 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mainberger_Stra%C3%9Fe_10_Schweinfurt_20181019_001.jpg"],
        ["0/01/Dietenheim_-Ansitz_Wohnzimmer.jpg/1280px-Dietenheim_-Ansitz_Wohnzimmer.jpg", "living", "Wolfgang Sauber · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dietenheim_-Ansitz_Wohnzimmer.jpg"],
        ["c/ce/%E0%B8%AB%E0%B9%89%E0%B8%AD%E0%B8%87_VIP_Room.jpg/1280px-%E0%B8%AB%E0%B9%89%E0%B8%AD%E0%B8%87_VIP_Room.jpg", "bedroom", "Teetrikart · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:%E0%B8%AB%E0%B9%89%E0%B8%AD%E0%B8%87_VIP_Room.jpg"],
        ["d/d4/Charlotte_Amalie_%E2%80%94_Windward_Passage_Hotel_%E2%80%94_hotel_room.JPG/1280px-Charlotte_Amalie_%E2%80%94_Windward_Passage_Hotel_%E2%80%94_hotel_room.JPG", "bedroom", "User:Mattes · CC BY 2.0 de · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Charlotte_Amalie_%E2%80%94_Windward_Passage_Hotel_%E2%80%94_hotel_room.JPG"],
        ["e/e5/Nassauer_Hof_%28DerHexer%29_2013-02-27_54.jpg/1280px-Nassauer_Hof_%28DerHexer%29_2013-02-27_54.jpg", "bathroom", "Martin Rulsch, Wikimedia Commons · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nassauer_Hof_(DerHexer)_2013-02-27_54.jpg"],
        ["a/aa/Alter_Friedhof_bei_Stirling_Castle_%282%29.jpg/1280px-Alter_Friedhof_bei_Stirling_Castle_%282%29.jpg", "area", "Otto Domes · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Alter_Friedhof_bei_Stirling_Castle_(2).jpg"],
        ["a/ad/Stirling_-_Wallace_Monument_-_20240528014008.jpg/1280px-Stirling_-_Wallace_Monument_-_20240528014008.jpg", "area", "Gillfoto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Stirling_-_Wallace_Monument_-_20240528014008.jpg"],
        ["c/cd/71_km%C2%B2_gro%C3%9F_ist_Loch_Lomond%2C_der_gr%C3%B6%C3%9Fte_See_in_Schottland._02.jpg/1280px-71_km%C2%B2_gro%C3%9F_ist_Loch_Lomond%2C_der_gr%C3%B6%C3%9Fte_See_in_Schottland._02.jpg", "activity", "Holger Uwe Schmitt · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:71_km%C2%B2_gro%C3%9F_ist_Loch_Lomond,_der_gr%C3%B6%C3%9Fte_See_in_Schottland._02.jpg"]
      ] },
    { title: "Swiss Farmhouse in Appenzell", location: "Appenzell", country: "Switzerland", category: "farm",
      price: 15500, weekendPrice: 17800, guests: 5, bedrooms: 2, beds: 3, bathrooms: 1, lat: 47.331, lng: 9.409,
      amenities: ["wifi","kitchen","parking","breakfast","pets"],
      description: "A painted wooden farmhouse with cows in the meadow and cheese from the farm for breakfast. Hike to the cliffside Aescher guesthouse and the Seealpsee lake.",
      photos: [
        ["c/c1/Happy_Flowergarden.JPG/1280px-Happy_Flowergarden.JPG", "exterior", "Burkhard Mücke · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Happy_Flowergarden.JPG"],
        ["1/1c/English_Limestone_Cottage_with_Garden_in_full_bloom_%289712009894%29.jpg/1280px-English_Limestone_Cottage_with_Garden_in_full_bloom_%289712009894%29.jpg", "exterior", "F. D. Richards from Clinton, MI · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:English_Limestone_Cottage_with_Garden_in_full_bloom_(9712009894).jpg"],
        ["c/ca/Livingroom.jpg/1280px-Livingroom.jpg", "living", "IFERREIRO · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Livingroom.jpg"],
        ["e/ec/At_Lisbon_2025_113.jpg/1280px-At_Lisbon_2025_113.jpg", "bedroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Lisbon_2025_113.jpg"],
        ["8/8e/JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_0838am_June_2026_N13P_03.jpg/1280px-JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_0838am_June_2026_N13P_03.jpg", "bathroom", "HAGAT hOMSZE · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_0838am_June_2026_N13P_03.jpg"],
        ["6/65/Alps_of_Switzerland_Berggasthaus_Aescher_%2838681588534%29.jpg/1280px-Alps_of_Switzerland_Berggasthaus_Aescher_%2838681588534%29.jpg", "area", "kuhnmi · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Alps_of_Switzerland_Berggasthaus_Aescher_(38681588534).jpg"],
        ["6/61/Appenzell_0194.jpg/1280px-Appenzell_0194.jpg", "activity", "Joana Kruse joanaimages.com · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Appenzell_0194.jpg"],
        ["5/50/Moody_%C3%84scher.jpg/1280px-Moody_%C3%84scher.jpg", "area", "Deralpinbergsteiger · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Moody_%C3%84scher.jpg"]
      ] },
    { title: "Spiti Mud House near Key Monastery", location: "Kaza, Spiti Valley", country: "India", category: "countryside",
      price: 2200, weekendPrice: 2500, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 32.297, lng: 78.011,
      amenities: ["geyser","breakfast","firstaid"],
      description: "A traditional mud-brick house in a cold-desert village at 4,000 m, run by a local family. See Key Monastery, the fossil village of Langza and the world's highest post office in Hikkim.",
      photos: [
        ["c/c4/KeyMonastery_topview_Spiti_Himachal_Jun18_D72_7663.jpg/1280px-KeyMonastery_topview_Spiti_Himachal_Jun18_D72_7663.jpg", "exterior", "Timothy Gonsalves · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:KeyMonastery_topview_Spiti_Himachal_Jun18_D72_7663.jpg"],
        ["5/5e/Gfp-room-in-house.jpg/1280px-Gfp-room-in-house.jpg", "living", "Yinan Chen · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gfp-room-in-house.jpg"],
        ["1/1f/JPAD_living_room.jpg/1280px-JPAD_living_room.jpg", "living", "Jannahplace · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:JPAD_living_room.jpg"],
        ["2/25/Den_%28jnewland%29.jpg/1280px-Den_%28jnewland%29.jpg", "living", "Jesse Newland · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Den_(jnewland).jpg"],
        ["3/38/Princess_Luxury_Hotels_-_Bedroom.jpg/1280px-Princess_Luxury_Hotels_-_Bedroom.jpg", "bedroom", "Mrkunmee · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Princess_Luxury_Hotels_-_Bedroom.jpg"],
        ["5/57/Elizabeth_Gaskell%27s_House_Dining_Room.jpg/1280px-Elizabeth_Gaskell%27s_House_Dining_Room.jpg", "dining", "Michael D Beckwith · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Elizabeth_Gaskell%27s_House_Dining_Room.jpg"],
        ["d/d3/Salle_de_bains_en_granite_hotel_nice.jpg/1280px-Salle_de_bains_en_granite_hotel_nice.jpg", "bathroom", "Paikan06 · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Salle_de_bains_en_granite_hotel_nice.jpg"],
        ["8/83/Chau_Chau_Kang_Nilda_Peak_from_Langza%2C_Spiti_Valley.jpg/1280px-Chau_Chau_Kang_Nilda_Peak_from_Langza%2C_Spiti_Valley.jpg", "view", "Avantikac98 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chau_Chau_Kang_Nilda_Peak_from_Langza,_Spiti_Valley.jpg"]
      ] },
    { title: "Seychelles Granite-Beach Villa", location: "La Digue", country: "Seychelles", category: "beach",
      price: 46000, weekendPrice: 52900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: -4.37, lng: 55.83,
      amenities: ["wifi","ac","pool","breakfast","kitchen"],
      description: "A villa near Anse Source d'Argent, with giant granite boulders and calm, clear water. Cycle around the island, meet giant tortoises and snorkel in the reef.",
      photos: [
        ["e/e9/Maldivian_seascape23.jpg/1280px-Maldivian_seascape23.jpg", "exterior", "www.travellife.blog · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Maldivian_seascape23.jpg"],
        ["f/f7/Hotel_da_Bahia-12808_02.jpg/1280px-Hotel_da_Bahia-12808_02.jpg", "living", "Paul R. Burley · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_da_Bahia-12808_02.jpg"],
        ["b/b4/Maldives_islands%2C_Indian_Ocean_-_14903799360.jpg/1280px-Maldives_islands%2C_Indian_Ocean_-_14903799360.jpg", "bedroom", "flowcomm · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Maldives_islands,_Indian_Ocean_-_14903799360.jpg"],
        ["4/42/Blat_kuchenny_o%C5%9Bwietlony_ta%C5%9Bm%C4%85_LED_3000K.jpg/1280px-Blat_kuchenny_o%C5%9Bwietlony_ta%C5%9Bm%C4%85_LED_3000K.jpg", "kitchen", "MickelPL · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Blat_kuchenny_o%C5%9Bwietlony_ta%C5%9Bm%C4%85_LED_3000K.jpg"],
        ["1/10/Badezimmer_-_Verkaufsausstellung.JPG/1280px-Badezimmer_-_Verkaufsausstellung.JPG", "bathroom", "User:Mattes · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Badezimmer_-_Verkaufsausstellung.JPG"],
        ["b/bd/Vythiri_Village_%28resort%29_%2849103222292%29.jpg/1280px-Vythiri_Village_%28resort%29_%2849103222292%29.jpg", "pool", "Dinesh Valke from Thane, India · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Vythiri_Village_(resort)_(49103222292).jpg"],
        ["7/74/ANSE_SOURCE_D%27ARGENT%2C_APRIL_2013_-_panoramio_%2847%29.jpg/1280px-ANSE_SOURCE_D%27ARGENT%2C_APRIL_2013_-_panoramio_%2847%29.jpg", "beach", "otterboris · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:ANSE_SOURCE_D%27ARGENT,_APRIL_2013_-_panoramio_(47).jpg"],
        ["b/b6/Wandern_auf_La_Digue%2C_Seychellen_%2838908776794%29.jpg/1280px-Wandern_auf_La_Digue%2C_Seychellen_%2838908776794%29.jpg", "view", "dronepicr · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Wandern_auf_La_Digue,_Seychellen_(38908776794).jpg"],
        ["4/48/Traumstrand_Anse_Lazio%2C_Praslin_Seychellen_%2825746003328%29.jpg/1280px-Traumstrand_Anse_Lazio%2C_Praslin_Seychellen_%2825746003328%29.jpg", "area", "dronepicr · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Traumstrand_Anse_Lazio,_Praslin_Seychellen_(25746003328).jpg"]
      ] },
    { title: "Living Root Bridge Homestay", location: "Cherrapunji, Meghalaya", country: "India", category: "countryside",
      price: 2500, weekendPrice: 2900, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 25.27, lng: 91.732,
      amenities: ["breakfast","geyser","firstaid"],
      description: "A Khasi family homestay near the double-decker living root bridges. Trek through the rainforest, swim in blue pools and see Nohkalikai, India's tallest plunge waterfall.",
      photos: [
        ["5/56/Nohkalikai_Waterfalls_in_Cherrapunji%2C_Meghalaya.jpg/1280px-Nohkalikai_Waterfalls_in_Cherrapunji%2C_Meghalaya.jpg", "exterior", "Soham Sil · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nohkalikai_Waterfalls_in_Cherrapunji,_Meghalaya.jpg"],
        ["d/d3/Casa_de_H%C3%B3spedes%2C_Bolama%2C_Guin%C3%A9-Bissau_%E2%80%93_2018-03-02_%E2%80%93_DSCN1023.jpg/1280px-Casa_de_H%C3%B3spedes%2C_Bolama%2C_Guin%C3%A9-Bissau_%E2%80%93_2018-03-02_%E2%80%93_DSCN1023.jpg", "living", "Helena Maria Pestana · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Casa_de_H%C3%B3spedes,_Bolama,_Guin%C3%A9-Bissau_%E2%80%93_2018-03-02_%E2%80%93_DSCN1023.jpg"],
        ["b/b8/At_Wiki_Indaba_2024_143.jpg/1280px-At_Wiki_Indaba_2024_143.jpg", "bedroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Wiki_Indaba_2024_143.jpg"],
        ["c/ca/Chb._-_salon_Clemen_1er_et.jpeg/1280px-Chb._-_salon_Clemen_1er_et.jpeg", "living", "The original uploader was Padawane at French Wikipedia. · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chb._-_salon_Clemen_1er_et.jpeg"],
        ["2/28/Hotel_bedroom_windows_%28Unsplash%29.jpg/1280px-Hotel_bedroom_windows_%28Unsplash%29.jpg", "bedroom", "Markus Spiske markusspiske · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_bedroom_windows_(Unsplash).jpg"],
        ["a/ab/Dining_Room_Suite%2C_Greene_%26_Greene_-_Indianapolis_Museum_of_Art_-_DSC00550.JPG/1280px-Dining_Room_Suite%2C_Greene_%26_Greene_-_Indianapolis_Museum_of_Art_-_DSC00550.JPG", "dining", "Daderot · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_Room_Suite,_Greene_%26_Greene_-_Indianapolis_Museum_of_Art_-_DSC00550.JPG"],
        ["2/2f/Birthday%21_%2815044063011%29.jpg/1280px-Birthday%21_%2815044063011%29.jpg", "bathroom", "Christopher Michel · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Birthday!_(15044063011).jpg"],
        ["3/31/The_Lone_House.jpg/1280px-The_Lone_House.jpg", "area", "Arup Malakar · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Lone_House.jpg"]
      ] },
    { title: "Royal Deeside Castle Lodge", location: "Banchory, Scotland", country: "United Kingdom", category: "villa",
      price: 24000, weekendPrice: 27600, guests: 6, bedrooms: 3, beds: 4, bathrooms: 2, lat: 57.056, lng: -2.499,
      amenities: ["wifi","kitchen","parking","geyser","pets","tv"],
      description: "A granite lodge in the grounds of a Scottish tower house, with walled gardens and the River Dee nearby. Ideal for families who want castles, forests and the Cairngorms.",
      photos: [
        ["b/bd/CRATHES_CASTLE_Showing_topiary.JPG/1280px-CRATHES_CASTLE_Showing_topiary.JPG", "exterior", "HARTLEPOOLMARINA2014 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:CRATHES_CASTLE_Showing_topiary.JPG"],
        ["c/c2/Campeche_-_Kaufmannshaus_4.jpg/1280px-Campeche_-_Kaufmannshaus_4.jpg", "living", "Wolfgang Sauber · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Campeche_-_Kaufmannshaus_4.jpg"],
        ["0/0e/Stora_salongen_med_flygeln_Hmdig6870.jpg/1280px-Stora_salongen_med_flygeln_Hmdig6870.jpg", "living", "Erik Lernestål · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Stora_salongen_med_flygeln_Hmdig6870.jpg"],
        ["e/ec/Hotel_Room_%2832259665218%29.jpg/1280px-Hotel_Room_%2832259665218%29.jpg", "bedroom", "Open Grid Scheduler / Grid Engine · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Room_(32259665218).jpg"],
        ["0/0d/Radisson_Suites_Covina.jpg/1280px-Radisson_Suites_Covina.jpg", "bedroom", "Prayitno from Los Angeles, USA · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Radisson_Suites_Covina.jpg"],
        ["0/07/Wiesbadener_Nassauer-Hof_Suite_Waschraum.JPG/1280px-Wiesbadener_Nassauer-Hof_Suite_Waschraum.JPG", "bathroom", "Oliver Abels (SBT) · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Wiesbadener_Nassauer-Hof_Suite_Waschraum.JPG"],
        ["e/ed/154_Kilometer_flie%C3%9Ft_der_Fluss_Dee_durch_Schottland._09.jpg/1280px-154_Kilometer_flie%C3%9Ft_der_Fluss_Dee_durch_Schottland._09.jpg", "area", "Holger Uwe Schmitt · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:154_Kilometer_flie%C3%9Ft_der_Fluss_Dee_durch_Schottland._09.jpg"],
        ["b/ba/In_Cairngorms_-_Flickr_-_Dmitry_Djouce.jpg/1280px-In_Cairngorms_-_Flickr_-_Dmitry_Djouce.jpg", "view", "Dmitry Djouce from London · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:In_Cairngorms_-_Flickr_-_Dmitry_Djouce.jpg"]
      ] },
    { title: "Lakeside Cottage in Iseltwald", location: "Iseltwald, Lake Brienz", country: "Switzerland", category: "lake",
      price: 21000, weekendPrice: 24100, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 46.711, lng: 7.964,
      amenities: ["wifi","kitchen","balcony","geyser"],
      description: "A small cottage on turquoise Lake Brienz in one of Switzerland's prettiest villages. Swim from the shore, walk to the Giessbach Falls and watch the sunset from the jetty.",
      photos: [
        ["5/56/Vaadi_3.jpg/1280px-Vaadi_3.jpg", "exterior", "Pankaj Kathane · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Vaadi_3.jpg"],
        ["d/d2/English_Limestone_Cottage_with_Garden_in_full_bloom_%289712148652%29.jpg/1280px-English_Limestone_Cottage_with_Garden_in_full_bloom_%289712148652%29.jpg", "exterior", "F. D. Richards from Clinton, MI · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:English_Limestone_Cottage_with_Garden_in_full_bloom_(9712148652).jpg"],
        ["4/41/English_Limestone_Cottage_with_Garden_in_full_bloom_%289708824109%29.jpg/1280px-English_Limestone_Cottage_with_Garden_in_full_bloom_%289708824109%29.jpg", "exterior", "F. D. Richards from Clinton, MI · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:English_Limestone_Cottage_with_Garden_in_full_bloom_(9708824109).jpg"],
        ["6/6a/At_La_Palma_2021_1854.jpg/1280px-At_La_Palma_2021_1854.jpg", "living", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_La_Palma_2021_1854.jpg"],
        ["8/81/Caravelle_Saigon_-_Signature_Studio_Room.jpg/1280px-Caravelle_Saigon_-_Signature_Studio_Room.jpg", "bedroom", "BaonguyenCaravelas · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Caravelle_Saigon_-_Signature_Studio_Room.jpg"],
        ["3/3c/Nassauer_Hof_%28DerHexer%29_2013-02-27_30.jpg/1280px-Nassauer_Hof_%28DerHexer%29_2013-02-27_30.jpg", "bathroom", "Martin Rulsch, Wikimedia Commons · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nassauer_Hof_(DerHexer)_2013-02-27_30.jpg"],
        ["c/c4/Blick_auf_den_Brienzersee_-_panoramio.jpg/1280px-Blick_auf_den_Brienzersee_-_panoramio.jpg", "view", "qwesy qwesy · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Blick_auf_den_Brienzersee_-_panoramio.jpg"],
        ["d/dc/2025-08-22_-_Lake_Brienz_-_02.jpg/1280px-2025-08-22_-_Lake_Brienz_-_02.jpg", "area", "Oleg Yunakov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025-08-22_-_Lake_Brienz_-_02.jpg"]
      ] },
    { title: "Chandratal Lake Camp", location: "Chandratal, Spiti", country: "India", category: "camping",
      price: 2600, weekendPrice: 3000, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 32.475, lng: 77.617,
      amenities: ["breakfast","firstaid"],
      description: "Camp near the moon-shaped Chandratal Lake at 4,300 m. Blue water, bare mountains and one of the clearest night skies in India. Open June to September.",
      photos: [
        ["3/30/Glamping_Thorbjornrud_Hotel.jpg/1280px-Glamping_Thorbjornrud_Hotel.jpg", "exterior", "JLunder96 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Glamping_Thorbjornrud_Hotel.jpg"],
        ["b/b8/Klafferkessel00182.JPG/1280px-Klafferkessel00182.JPG", "exterior", "Ewald Gabardi · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Klafferkessel00182.JPG"],
        ["b/be/Chegem-001.jpg/1280px-Chegem-001.jpg", "exterior", "Alexander Novikov · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chegem-001.jpg"],
        ["0/00/WikiCon_2018%2C_St._Gallen_%281Y7A2179%29.jpg/1280px-WikiCon_2018%2C_St._Gallen_%281Y7A2179%29.jpg", "bedroom", "Matti Blume · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:WikiCon_2018,_St._Gallen_(1Y7A2179).jpg"],
        ["5/52/Mount_Zion_Hotel_IMG_1611.JPG/1280px-Mount_Zion_Hotel_IMG_1611.JPG", "bathroom", "Deror avi · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mount_Zion_Hotel_IMG_1611.JPG"],
        ["7/78/Chandra_Tal_Lake.jpg/1280px-Chandra_Tal_Lake.jpg", "view", "Gupta.aayush22 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chandra_Tal_Lake.jpg"],
        ["4/48/Kunzum_La-04-ascending_from_Spiti-gje.jpg/1280px-Kunzum_La-04-ascending_from_Spiti-gje.jpg", "area", "Gerd Eichmann · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kunzum_La-04-ascending_from_Spiti-gje.jpg"],
        ["d/dc/NH505_Spiti_Kaza_Losar_Jun18_D72_7800.jpg/1280px-NH505_Spiti_Kaza_Losar_Jun18_D72_7800.jpg", "activity", "Timothy Gonsalves · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:NH505_Spiti_Kaza_Losar_Jun18_D72_7800.jpg"]
      ] },
    { title: "Amalfi Coast Cliffside Suite", location: "Positano", country: "Italy", category: "luxury",
      price: 41000, weekendPrice: 47100, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 40.628, lng: 14.485,
      amenities: ["wifi","ac","balcony","breakfast","pool"],
      description: "A suite carved into the cliff above Positano's colourful houses and the sea. Take a boat to Capri, walk the Path of the Gods and have lemon granita in Amalfi.",
      photos: [
        ["6/63/Cris_Saur_2016_%28Unsplash%29.jpg/1280px-Cris_Saur_2016_%28Unsplash%29.jpg", "exterior", "Cris Saur crisaur · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cris_Saur_2016_(Unsplash).jpg"],
        ["c/c5/Cozy_living_room_with_a_gray_sofa.jpg/1280px-Cozy_living_room_with_a_gray_sofa.jpg", "living", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cozy_living_room_with_a_gray_sofa.jpg"],
        ["c/c7/GB_Suites_on_second_floor.jpg/1280px-GB_Suites_on_second_floor.jpg", "bedroom", "Kmurray427 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:GB_Suites_on_second_floor.jpg"],
        ["d/db/Croft_Castle_2015_030.jpg/1280px-Croft_Castle_2015_030.jpg", "dining", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Croft_Castle_2015_030.jpg"],
        ["0/05/Hotel_Du_Louvre_Paris_Room_377_n01.jpg/1280px-Hotel_Du_Louvre_Paris_Room_377_n01.jpg", "bathroom", "Gary Bembridge from London, UK · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Du_Louvre_Paris_Room_377_n01.jpg"],
        ["5/5c/Kebun_villas_and_resort_Lombok.jpg/1280px-Kebun_villas_and_resort_Lombok.jpg", "pool", "Lasthib · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kebun_villas_and_resort_Lombok.jpg"],
        ["7/70/Amalfi_Coast_%28Italy%2C_October_2020%29_-_50_%2850558364076%29.jpg/1280px-Amalfi_Coast_%28Italy%2C_October_2020%29_-_50_%2850558364076%29.jpg", "area", "Bruno Rijsman · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Amalfi_Coast_(Italy,_October_2020)_-_50_(50558364076).jpg"],
        ["3/3f/84010_Ravello%2C_Province_of_Salerno%2C_Italy_-_panoramio_%281%29.jpg/1280px-84010_Ravello%2C_Province_of_Salerno%2C_Italy_-_panoramio_%281%29.jpg", "activity", "gian luca bucci · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:84010_Ravello,_Province_of_Salerno,_Italy_-_panoramio_(1).jpg"]
      ] },
    { title: "Luxury Ski Lodge in St. Moritz", location: "St. Moritz", country: "Switzerland", category: "luxury",
      price: 52000, weekendPrice: 59800, guests: 6, bedrooms: 3, beds: 3, bathrooms: 3, lat: 46.4908, lng: 9.8355,
      amenities: ["wifi","kitchen","gym","geyser","tv","parking","pool"],
      description: "A glamorous lodge in the Engadin valley with a spa, ski storage and views over the frozen lake. Ski Corviglia, ride the Bernina Express and dine in the village.",
      photos: [
        ["0/03/Chalet_dominant_Valberg.jpg/1280px-Chalet_dominant_Valberg.jpg", "exterior", "Aeroceanaute · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chalet_dominant_Valberg.jpg"],
        ["3/3f/Ruka_Cottage_%285517968072%29.jpg/1280px-Ruka_Cottage_%285517968072%29.jpg", "living", "Timo Newton-Syms from Helsinki, Finland and Chalfont St Giles, Bucks, UK · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ruka_Cottage_(5517968072).jpg"],
        ["f/f7/Hotel_Castle_Inn_w_kamienicy_Ko%C5%9Bcielskich_w_Warszawie_2026c.jpg/1280px-Hotel_Castle_Inn_w_kamienicy_Ko%C5%9Bcielskich_w_Warszawie_2026c.jpg", "bedroom", "Adrian Grycuk · CC BY 3.0 pl · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Castle_Inn_w_kamienicy_Ko%C5%9Bcielskich_w_Warszawie_2026c.jpg"],
        ["4/4f/Bed_in_hotel_room_5.jpg/1280px-Bed_in_hotel_room_5.jpg", "bedroom", "Kurt Kaiser · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bed_in_hotel_room_5.jpg"],
        ["a/ac/2021-10-11_17_20_04_Bathroom_sink_within_a_standard_king_bedroom_on_the_22nd_floor_of_the_Diamond_Head_Tower_at_the_Hyatt_Regency_Waikiki_Resort_and_Spa_in_Waikiki%2C_Honolulu%2C_Oahu%2C_Hawaii.jpg/1280px-thumbnail.jpg", "bathroom", "Famartin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2021-10-11_17_20_04_Bathroom_sink_within_a_standard_king_bedroom_on_the_22nd_floor_of_the_Diamond_Head_Tower_at_the_Hyatt_Regency_Waikiki_Resort_and_Spa_in_Waikiki,_Honolulu,_Oahu,_Hawaii.jpg"],
        ["f/f1/Ro%C3%A7a_Santo_Ant%C3%B3nio_Ecolodge_%28S%C3%A3o_Tom%C3%A9%29_%282%29.jpg/1280px-Ro%C3%A7a_Santo_Ant%C3%B3nio_Ecolodge_%28S%C3%A3o_Tom%C3%A9%29_%282%29.jpg", "pool", "Ji-Elle · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ro%C3%A7a_Santo_Ant%C3%B3nio_Ecolodge_(S%C3%A3o_Tom%C3%A9)_(2).jpg"],
        ["d/d6/Clay_tennis_courts_melbourne_looking_from_one_end_of_the_court.jpg/1280px-Clay_tennis_courts_melbourne_looking_from_one_end_of_the_court.jpg", "activity", "KeepActive Australia from Melbourne, VIC, Australia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Clay_tennis_courts_melbourne_looking_from_one_end_of_the_court.jpg"],
        ["1/17/Holzbr%C3%BCcke_En_St_Moritzersee_%281%29_Ansicht_St_Moritz_TR259159_2026-04-02_yj.jpg/1280px-Holzbr%C3%BCcke_En_St_Moritzersee_%281%29_Ansicht_St_Moritz_TR259159_2026-04-02_yj.jpg", "view", "Fyrtaarn · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Holzbr%C3%BCcke_En_St_Moritzersee_(1)_Ansicht_St_Moritz_TR259159_2026-04-02_yj.jpg"],
        ["e/e9/Lake_St._Moritz_-_St._Moritz%2C_Switzerland_-_August_18%2C_2022_01.jpg/1280px-Lake_St._Moritz_-_St._Moritz%2C_Switzerland_-_August_18%2C_2022_01.jpg", "area", "Giorgio Galeotti · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lake_St._Moritz_-_St._Moritz,_Switzerland_-_August_18,_2022_01.jpg"],
        ["d/d0/2025_06_21_2031_-_Flickr_-_Papinou49_26.jpg/1280px-2025_06_21_2031_-_Flickr_-_Papinou49_26.jpg", "activity", "Jean-Yves Paprus from Sevremoine, France · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025_06_21_2031_-_Flickr_-_Papinou49_26.jpg"]
      ] },
    { title: "Dhankar Cliff Homestay", location: "Dhankar, Spiti Valley", country: "India", category: "budget",
      price: 1400, weekendPrice: 1600, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 32.088, lng: 78.217,
      amenities: ["breakfast","geyser"],
      description: "A simple homestay below the cliff-top Dhankar Monastery, looking down on the meeting of the Spiti and Pin rivers. Short hike to Dhankar Lake.",
      photos: [
        ["a/ae/Dhankar_Gompa_WLM22-07699.jpg/1280px-Dhankar_Gompa_WLM22-07699.jpg", "exterior", "Schwiki · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dhankar_Gompa_WLM22-07699.jpg"],
        ["0/07/Hotel-suite-living-room.jpg/1280px-Hotel-suite-living-room.jpg", "living", "Derek Jensen (Tysto) · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel-suite-living-room.jpg"],
        ["1/12/California_Cut_In.jpg/1280px-California_Cut_In.jpg", "living", "Jodistansfield · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:California_Cut_In.jpg"],
        ["e/e9/Hotel%2C_%28IMG_8916%29.jpg/1280px-Hotel%2C_%28IMG_8916%29.jpg", "bedroom", "Matti Blume · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel,_(IMG_8916).jpg"],
        ["6/6e/At_Berrington_Hall_2022_094.jpg/1280px-At_Berrington_Hall_2022_094.jpg", "dining", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Berrington_Hall_2022_094.jpg"],
        ["3/31/2021_%E2%80%94_Erste_Julireise_Mateus2019_%E2%80%94_Batch_%28359%29.jpg/1280px-2021_%E2%80%94_Erste_Julireise_Mateus2019_%E2%80%94_Batch_%28359%29.jpg", "bathroom", "Mateus2019 · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2021_%E2%80%94_Erste_Julireise_Mateus2019_%E2%80%94_Batch_(359).jpg"],
        ["a/aa/Pin_Valley_Park.jpg/1280px-Pin_Valley_Park.jpg", "view", "Vishrutpanday · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pin_Valley_Park.jpg"],
        ["7/73/Arial_View_of_Tabo_Monastery%2C_World_Heritage_Site.jpg/1280px-Arial_View_of_Tabo_Monastery%2C_World_Heritage_Site.jpg", "area", "Trina Singha Roy · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Arial_View_of_Tabo_Monastery,_World_Heritage_Site.jpg"]
      ] },
    { title: "Pangong Lake Camp", location: "Pangong Tso, Ladakh", country: "India", category: "camping",
      price: 3500, weekendPrice: 4000, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 33.759, lng: 78.667,
      amenities: ["breakfast","geyser","firstaid"],
      description: "Insulated tents on the shore of Pangong Lake at 4,250 m, whose water turns from blue to green during the day. Cross Chang La pass and see a sky full of stars.",
      photos: [
        ["e/e2/2sadasdad.jpg/1280px-2sadasdad.jpg", "exterior", "M.a.abdallah2 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2sadasdad.jpg"],
        ["1/1c/ZC15_Grasnapolsky_3.JPG/1280px-ZC15_Grasnapolsky_3.JPG", "exterior", "Ciell · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:ZC15_Grasnapolsky_3.JPG"],
        ["4/4e/ZC15_Grasnapolsky_1.JPG/1280px-ZC15_Grasnapolsky_1.JPG", "exterior", "Ciell · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:ZC15_Grasnapolsky_1.JPG"],
        ["1/16/29._Bonner_Stammtisch%2C_Petersberg_%28Hotelzimmer_2.OG%29.jpg/1280px-29._Bonner_Stammtisch%2C_Petersberg_%28Hotelzimmer_2.OG%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:29._Bonner_Stammtisch,_Petersberg_(Hotelzimmer_2.OG).jpg"],
        ["6/6c/HK_Shatin_%E5%A4%A7%E5%9C%8D_%E6%BA%B1%E5%B2%B88%E8%99%9F_Riverpark_decorated_showflat_bathroom_Dec-2012.JPG/1280px-HK_Shatin_%E5%A4%A7%E5%9C%8D_%E6%BA%B1%E5%B2%B88%E8%99%9F_Riverpark_decorated_showflat_bathroom_Dec-2012.JPG", "bathroom", "Semceiatm · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:HK_Shatin_%E5%A4%A7%E5%9C%8D_%E6%BA%B1%E5%B2%B88%E8%99%9F_Riverpark_decorated_showflat_bathroom_Dec-2012.JPG"],
        ["8/84/Pangong_Lak_shore.jpg/1280px-Pangong_Lak_shore.jpg", "view", "Shyam.akirala · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Pangong_Lak_shore.jpg"],
        ["d/d8/Chang_La_Pass_%2828527613381%29.jpg/1280px-Chang_La_Pass_%2828527613381%29.jpg", "area", "Ashwin Kumar from Bangalore, India · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chang_La_Pass_(28527613381).jpg"],
        ["6/65/Base_of_Leh_Palace_%2848975840846%29.jpg/1280px-Base_of_Leh_Palace_%2848975840846%29.jpg", "activity", "Chris Hunkeler from Carlsbad, California, USA · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Base_of_Leh_Palace_(48975840846).jpg"]
      ] },
    { title: "Aletsch Glacier Mountain Hut", location: "Riederalp", country: "Switzerland", category: "mountain",
      price: 19500, weekendPrice: 22400, guests: 4, bedrooms: 2, beds: 4, bathrooms: 1, lat: 46.381, lng: 8.026,
      amenities: ["geyser","kitchen","breakfast","firstaid"],
      description: "A car-free alpine village at 1,900 m, a short walk from the viewpoint over the Aletsch Glacier, the longest glacier in the Alps. Hike, ski or just watch the ice from the terrace.",
      photos: [
        ["e/ed/Saunowisko_w_Kr%C4%85gu_01.jpg/1280px-Saunowisko_w_Kr%C4%85gu_01.jpg", "exterior", "www.saunowisko.pl Lucjan Morawski · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Saunowisko_w_Kr%C4%85gu_01.jpg"],
        ["3/3b/Office_Building%2C_Mizuhono_Natural_Forest_Park.jpg/1280px-Office_Building%2C_Mizuhono_Natural_Forest_Park.jpg", "exterior", "Miyuki Meinaka · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Office_Building,_Mizuhono_Natural_Forest_Park.jpg"],
        ["6/63/Looking_NNE_from_entry_hall_at_parlour_-_Tinsley_Living_Farm_-_Museum_of_the_Rockies_-_2013-07-08.jpg/1280px-Looking_NNE_from_entry_hall_at_parlour_-_Tinsley_Living_Farm_-_Museum_of_the_Rockies_-_2013-07-08.jpg", "living", "Tim Evanson · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Looking_NNE_from_entry_hall_at_parlour_-_Tinsley_Living_Farm_-_Museum_of_the_Rockies_-_2013-07-08.jpg"],
        ["e/e3/Modern_bedroom_design_in_a_stylish_hotel_room_featuring_geometric_patterns_and_soft_linens.jpg/1280px-Modern_bedroom_design_in_a_stylish_hotel_room_featuring_geometric_patterns_and_soft_linens.jpg", "bedroom", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Modern_bedroom_design_in_a_stylish_hotel_room_featuring_geometric_patterns_and_soft_linens.jpg"],
        ["7/7d/Inn_at_Piazza_de_Campovida_-_Stierch_07.jpg/1280px-Inn_at_Piazza_de_Campovida_-_Stierch_07.jpg", "bathroom", "Missvain · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Inn_at_Piazza_de_Campovida_-_Stierch_07.jpg"],
        ["8/8a/052_Aletsch_Glacier_in_Canton_of_Wallis_Photo_by_Giles_Laurent.jpg/1280px-052_Aletsch_Glacier_in_Canton_of_Wallis_Photo_by_Giles_Laurent.jpg", "view", "Giles Laurent · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:052_Aletsch_Glacier_in_Canton_of_Wallis_Photo_by_Giles_Laurent.jpg"],
        ["f/f3/Ried-M%C3%B6rel.jpg/1280px-Ried-M%C3%B6rel.jpg", "area", "Daniel Reust · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ried-M%C3%B6rel.jpg"],
        ["f/f6/Bettmeralp_mit_Bettmersee.jpg/1280px-Bettmeralp_mit_Bettmersee.jpg", "area", "Reustli · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bettmeralp_mit_Bettmersee.jpg"]
      ] },
    { title: "Tirthan Valley Riverside Cottage", location: "Tirthan Valley, Himachal Pradesh", country: "India", category: "countryside",
      price: 3200, weekendPrice: 3700, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 31.637, lng: 77.438,
      amenities: ["wifi","geyser","kitchen","parking","breakfast"],
      description: "A cottage on the trout-filled Tirthan River near the Great Himalayan National Park. Fish, hike to waterfalls and visit the wooden village of Jibhi.",
      photos: [
        ["a/a5/Oppdalsmuseet_Bygdemuseum_L%C3%B8nsetburet_Undbua_Stabbur_Log_storehouse_1739_Lafteverk_T%C3%B8mmer_Old_cog-jointed_timber_Skifer_Slate_etc_Oppdal_open-air_museum_Norway_2019-04-25_5218.jpg/1280px-thumbnail.jpg", "exterior", "Wolfmann · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Oppdalsmuseet_Bygdemuseum_L%C3%B8nsetburet_Undbua_Stabbur_Log_storehouse_1739_Lafteverk_T%C3%B8mmer_Old_cog-jointed_timber_Skifer_Slate_etc_Oppdal_open-air_museum_Norway_2019-04-25_5218.jpg"],
        ["a/a8/In_Context_%284522859217%29.jpg/1280px-In_Context_%284522859217%29.jpg", "living", "Casey Fleser from Nashville, TN · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:In_Context_(4522859217).jpg"],
        ["f/f5/Camera_din_centru_rezidential.jpg/1280px-Camera_din_centru_rezidential.jpg", "bedroom", "Enayatimedicalcity · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Camera_din_centru_rezidential.jpg"],
        ["3/37/Cooking_utensils_3.jpg/1280px-Cooking_utensils_3.jpg", "kitchen", "Wilfredo Rodríguez (Wilfredor) · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cooking_utensils_3.jpg"],
        ["f/f2/Masikryong_North_Korea_Ski_Resort_%2812299717243%29.jpg/1280px-Masikryong_North_Korea_Ski_Resort_%2812299717243%29.jpg", "bathroom", "Uri Tours · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Masikryong_North_Korea_Ski_Resort_(12299717243).jpg"],
        ["e/e5/Tirthan_River.jpg/1280px-Tirthan_River.jpg", "view", "Vishrutpanday · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tirthan_River.jpg"],
        ["2/28/Great_Himalayn_National_Park_-_GHNP.jpg/1280px-Great_Himalayn_National_Park_-_GHNP.jpg", "area", "Vishrutpanday · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Great_Himalayn_National_Park_-_GHNP.jpg"],
        ["f/ff/Jalori_Pass.jpg/1280px-Jalori_Pass.jpg", "area", "Manish57335 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jalori_Pass.jpg"]
      ] },
    { title: "Dharamshala Mountain-View Studio", location: "McLeod Ganj, Dharamshala", country: "India", category: "budget",
      price: 1900, weekendPrice: 2200, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 32.242, lng: 76.323,
      amenities: ["wifi","geyser","kitchen","workspace"],
      description: "A small studio with a balcony over the Dhauladhar range. Walk to the Dalai Lama temple, do the Triund trek and enjoy Tibetan momos in McLeod Ganj.",
      photos: [
        ["7/7d/Chalet_Beuil.jpg/1280px-Chalet_Beuil.jpg", "exterior", "Aeroceanaute · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chalet_Beuil.jpg"],
        ["f/fb/Beach_House_Bridgehampton_%2812%29.jpg/1280px-Beach_House_Bridgehampton_%2812%29.jpg", "living", "Interior Designer Amy Lau · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Beach_House_Bridgehampton_(12).jpg"],
        ["e/e7/HABITACION_COLONIAL_GRANDE_II_BANCAS_FIQUE.jpg/1280px-HABITACION_COLONIAL_GRANDE_II_BANCAS_FIQUE.jpg", "bedroom", "HOTELSANTANDERALEMAN · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:HABITACION_COLONIAL_GRANDE_II_BANCAS_FIQUE.jpg"],
        ["5/55/8527-Brier-Dr-1.jpg/1280px-8527-Brier-Dr-1.jpg", "kitchen", "ChrisCaparro · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:8527-Brier-Dr-1.jpg"],
        ["9/95/Hotels%2C_SFA022005683.jpg/1280px-Hotels%2C_SFA022005683.jpg", "bathroom", "Unknown author · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotels,_SFA022005683.jpg"],
        ["4/43/Mcleodganj_city_of_hills.jpg/1280px-Mcleodganj_city_of_hills.jpg", "area", "Officialkt · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mcleodganj_city_of_hills.jpg"],
        ["f/f5/Dhauladhar_Mountains%2C_Dharamsala%2C_Himachal_Pradesh.jpg/1280px-Dhauladhar_Mountains%2C_Dharamsala%2C_Himachal_Pradesh.jpg", "view", "V Yasaswy · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dhauladhar_Mountains,_Dharamsala,_Himachal_Pradesh.jpg"],
        ["6/64/Evening_Beauy_from_Triund_Base_Camp_9000ft.jpg/1280px-Evening_Beauy_from_Triund_Base_Camp_9000ft.jpg", "activity", "Alok Kumar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Evening_Beauy_from_Triund_Base_Camp_9000ft.jpg"]
      ] },
    { title: "Shimla Colonial Heritage Villa", location: "Shimla, Himachal Pradesh", country: "India", category: "villa",
      price: 8900, weekendPrice: 10200, guests: 8, bedrooms: 4, beds: 4, bathrooms: 3, lat: 31.1048, lng: 77.1734,
      amenities: ["wifi","geyser","kitchen","parking","tv","breakfast"],
      description: "A British-era villa with wooden floors, fireplaces and a garden on the ridge. Five minutes to the Mall Road and Christ Church, and the toy train to Kalka.",
      photos: [
        ["2/2d/Lebenswertes_chemnitz_winter_stadtpark_schnee_rotes_holzhaus_kleingartensparte_rosarium_1.jpg/1280px-Lebenswertes_chemnitz_winter_stadtpark_schnee_rotes_holzhaus_kleingartensparte_rosarium_1.jpg", "exterior", "Dirk Liesch · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lebenswertes_chemnitz_winter_stadtpark_schnee_rotes_holzhaus_kleingartensparte_rosarium_1.jpg"],
        ["9/9d/21-13-013-parlor.jpg/1280px-21-13-013-parlor.jpg", "living", "Dsdugan · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:21-13-013-parlor.jpg"],
        ["8/8f/Hotel_Castle_Inn_w_kamienicy_Ko%C5%9Bcielskich_w_Warszawie_2026b.jpg/1280px-Hotel_Castle_Inn_w_kamienicy_Ko%C5%9Bcielskich_w_Warszawie_2026b.jpg", "bedroom", "Adrian Grycuk · CC BY 3.0 pl · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Castle_Inn_w_kamienicy_Ko%C5%9Bcielskich_w_Warszawie_2026b.jpg"],
        ["4/4a/Chambre_Royale.jpg/1280px-Chambre_Royale.jpg", "bedroom", "Sgagnon · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chambre_Royale.jpg"],
        ["9/9c/Coffee_station_set_up_on_a_wooden_counter_in_a_modern_kitchen_showing_coffee_machines_and_organized_jars.jpg/1280px-Coffee_station_set_up_on_a_wooden_counter_in_a_modern_kitchen_showing_coffee_machines_and_organized_jars.jpg", "kitchen", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Coffee_station_set_up_on_a_wooden_counter_in_a_modern_kitchen_showing_coffee_machines_and_organized_jars.jpg"],
        ["3/32/Gfp-bathroom.jpg/1280px-Gfp-bathroom.jpg", "bathroom", "Yinan Chen · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gfp-bathroom.jpg"],
        ["d/d3/Cityscape_of_Shimla.jpg/1280px-Cityscape_of_Shimla.jpg", "area", "Navneet Sharma · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cityscape_of_Shimla.jpg"],
        ["8/83/An_evening-Shimla_%288167342644%29.jpg/1280px-An_evening-Shimla_%288167342644%29.jpg", "view", "Samir Azad · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:An_evening-Shimla_(8167342644).jpg"],
        ["9/99/Toy_Train_Of_Shimla.jpg/1280px-Toy_Train_Of_Shimla.jpg", "activity", "Ronil Baruah · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Toy_Train_Of_Shimla.jpg"]
      ] },
    { title: "Kasauli Pine Forest Cottage", location: "Kasauli, Himachal Pradesh", country: "India", category: "countryside",
      price: 3600, weekendPrice: 4100, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 30.901, lng: 76.966,
      amenities: ["wifi","geyser","kitchen","parking","balcony"],
      description: "A quiet cottage in the pine and oak forest of Kasauli. Walk to Monkey Point, watch the lights of the plains at night and enjoy old colonial churches.",
      photos: [
        ["6/62/Casina_di_Caccia_Torlonia.jpg/1280px-Casina_di_Caccia_Torlonia.jpg", "exterior", "Valemdc77 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Casina_di_Caccia_Torlonia.jpg"],
        ["8/8c/Living_room.jpg/1280px-Living_room.jpg", "living", "Linsenhejhej · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Living_room.jpg"],
        ["f/f5/Costa_Favolosa_cabin_1.jpg/1280px-Costa_Favolosa_cabin_1.jpg", "bedroom", "Rachmaninoff · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Costa_Favolosa_cabin_1.jpg"],
        ["d/d4/Kitchen_-_equipment_from_the_80s.jpg/1280px-Kitchen_-_equipment_from_the_80s.jpg", "kitchen", "Tarasna0922 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kitchen_-_equipment_from_the_80s.jpg"],
        ["3/33/Hotel_Suite_-_Bathroom.JPG/1280px-Hotel_Suite_-_Bathroom.JPG", "bathroom", "Quant · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Suite_-_Bathroom.JPG"],
        ["3/3e/Hills_of_Kasauli_from_bird%27s_eye_view.jpg/1280px-Hills_of_Kasauli_from_bird%27s_eye_view.jpg", "area", "Taran m.r. · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hills_of_Kasauli_from_bird%27s_eye_view.jpg"],
        ["0/08/Narkanda_DSC_5929_%2821487303793%29.jpg/1280px-Narkanda_DSC_5929_%2821487303793%29.jpg", "view", "Ashish Gupta from Noida, India · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Narkanda_DSC_5929_(21487303793).jpg"],
        ["5/50/The_Church_in_Kasauli.jpg/1280px-The_Church_in_Kasauli.jpg", "area", "Vikramarora1981 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Church_in_Kasauli.jpg"]
      ] },
    { title: "Amazon Canopy Treehouse with Jungle Balcony", location: "Manaus, Amazonas", country: "Brazil", category: "camping",
      price: 13500, weekendPrice: 15500, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: -3.119, lng: -60.0217,
      amenities: ["breakfast","firstaid","balcony"],
      description: "A treehouse 20 m up in the rainforest canopy with a balcony looking straight over the Amazon jungle. Hear howler monkeys at dawn, canoe the flooded forest and see the Meeting of the Waters.",
      photos: [
        ["7/7a/Semanai2017CampusChiapas040.jpg/1280px-Semanai2017CampusChiapas040.jpg", "exterior", "Thelmadatter · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Semanai2017CampusChiapas040.jpg"],
        ["4/42/Cabane_perch%C3%A9e.jpg/1280px-Cabane_perch%C3%A9e.jpg", "exterior", "Stagiairemarketingsaintecroix · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cabane_perch%C3%A9e.jpg"],
        ["2/26/Opo%C4%8Dno_castle_in_2009_27.JPG/1280px-Opo%C4%8Dno_castle_in_2009_27.JPG", "living", "Kozuch · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Opo%C4%8Dno_castle_in_2009_27.JPG"],
        ["c/c5/H%2B_Hotel%2C_Mannheim_%28IMG_8735%29.jpg/1280px-H%2B_Hotel%2C_Mannheim_%28IMG_8735%29.jpg", "bedroom", "Matti Blume · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:H%2B_Hotel,_Mannheim_(IMG_8735).jpg"],
        ["9/9d/At_Berrington_Hall_2022_095.jpg/1280px-At_Berrington_Hall_2022_095.jpg", "dining", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Berrington_Hall_2022_095.jpg"],
        ["e/e7/Heritage_4.jpg/1280px-Heritage_4.jpg", "bathroom", "Gshiknis · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Heritage_4.jpg"],
        ["7/70/Cockscomb_Basin_Wildlife_Sanctuary_08.JPG/1280px-Cockscomb_Basin_Wildlife_Sanctuary_08.JPG", "view", "Cephas · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cockscomb_Basin_Wildlife_Sanctuary_08.JPG"],
        ["1/1f/Bairro_de_Educandos_from_the_Rio_Negro%2C_Manaus%2C_Amazonas%2C_Brazil_%28May_2026%29.jpg/1280px-Bairro_de_Educandos_from_the_Rio_Negro%2C_Manaus%2C_Amazonas%2C_Brazil_%28May_2026%29.jpg", "area", "Ch1pabeck · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bairro_de_Educandos_from_the_Rio_Negro,_Manaus,_Amazonas,_Brazil_(May_2026).jpg"]
      ] }
];

// Added in v2: themed stays (blue nights, purple lavender and wisteria, red poppies and volcano nights, fairy-tale
// lakes), palaces of Rajasthan and the rest of India, castles in Europe and cabins under the northern lights
const EXTRA_LISTINGS = [
    { title: "Sea-of-Stars Beach Villa in the Maldives", location: "Raa Atoll", country: "Maldives", category: "luxury",
      price: 92000, weekendPrice: 105800, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 5.6, lng: 72.95,
      amenities: ["wifi","ac","pool","breakfast","tv"],
      description: "An overwater villa on a quiet Maldives island. On some nights tiny plankton light up the waves in glowing blue along the shore. Snorkel the reef by day and swim in your own pool at sunset.",
      photos: [
        ["c/c9/Maldivian_seascape22.jpg/1280px-Maldivian_seascape22.jpg", "exterior", "www.travellife.blog · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Maldivian_seascape22.jpg"],
        ["7/7c/Maldivian_seascape21.jpg/1280px-Maldivian_seascape21.jpg", "exterior", "www.travellife.blog · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Maldivian_seascape21.jpg"],
        ["5/53/Hohenloher_Freilandmuseum_-_Baugruppe_Waldberge_-_Forsthaus_-_Wohnzimmer_von_SW_%281%29.jpg/1280px-Hohenloher_Freilandmuseum_-_Baugruppe_Waldberge_-_Forsthaus_-_Wohnzimmer_von_SW_%281%29.jpg", "living", "Roman Eisele · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hohenloher_Freilandmuseum_-_Baugruppe_Waldberge_-_Forsthaus_-_Wohnzimmer_von_SW_(1).jpg"],
        ["7/77/Hotel%2C_Mannheim_%28IMG_8739%29.jpg/1280px-Hotel%2C_Mannheim_%28IMG_8739%29.jpg", "bedroom", "Matti Blume · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel,_Mannheim_(IMG_8739).jpg"],
        ["3/3a/Stadtmuseum_Aichach_B%C3%BCrgerstube_2.jpg/1280px-Stadtmuseum_Aichach_B%C3%BCrgerstube_2.jpg", "dining", "Ricardalovesmonuments · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Stadtmuseum_Aichach_B%C3%BCrgerstube_2.jpg"],
        ["3/38/Salle_d%27eau_%28Dinan%29.jpg/1280px-Salle_d%27eau_%28Dinan%29.jpg", "bathroom", "Gzen92 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Salle_d%27eau_(Dinan).jpg"],
        ["d/da/Chill_out._It%27s_morning_%28Unsplash%29.jpg/1280px-Chill_out._It%27s_morning_%28Unsplash%29.jpg", "pool", "Oshomah Abubakar oshomah · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chill_out._It%27s_morning_(Unsplash).jpg"],
        ["d/d4/Bioluminescence_in_San_Diego.jpg/1280px-Bioluminescence_in_San_Diego.jpg", "beach", "Saltytog · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bioluminescence_in_San_Diego.jpg"],
        ["a/ab/Bioluminescence_at_Paraparaumu_Beach_224020.jpg/1280px-Bioluminescence_at_Paraparaumu_Beach_224020.jpg", "view", "Panamitsu · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bioluminescence_at_Paraparaumu_Beach_224020.jpg"],
        ["1/13/Black_sky_with_moon.jpg/1280px-Black_sky_with_moon.jpg", "view", "Dipranjan Gupta · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Black_sky_with_moon.jpg"]
      ] },
    { title: "Lavender Farmhouse in Valensole", location: "Valensole, Provence", country: "France", category: "farm",
      price: 72000, weekendPrice: 82800, guests: 6, bedrooms: 3, beds: 3, bathrooms: 2, lat: 43.837, lng: 5.983,
      amenities: ["wifi","kitchen","pool","parking","breakfast"],
      description: "A stone farmhouse on the Valensole plateau, in the middle of the lavender fields that turn the land purple from late June to July. Pool, long dinners outside and the smell of lavender everywhere.",
      photos: [
        ["3/33/Holly_cottage_Old_Cottage.jpg/1280px-Holly_cottage_Old_Cottage.jpg", "exterior", "Francesbell · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Holly_cottage_Old_Cottage.jpg"],
        ["4/49/Modern_living_room_with_stylish_furniture_and_a_view_of_the_outdoors_in_a_cozy_apartment_setting.jpg/1280px-Modern_living_room_with_stylish_furniture_and_a_view_of_the_outdoors_in_a_cozy_apartment_setting.jpg", "living", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Modern_living_room_with_stylish_furniture_and_a_view_of_the_outdoors_in_a_cozy_apartment_setting.jpg"],
        ["5/52/Religionsp%C3%A4dagogisches_Zentrum_Heilsbronn_Innenr%C3%A4ume_53.jpg/1280px-Religionsp%C3%A4dagogisches_Zentrum_Heilsbronn_Innenr%C3%A4ume_53.jpg", "bedroom", "Burkhard Mücke · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Religionsp%C3%A4dagogisches_Zentrum_Heilsbronn_Innenr%C3%A4ume_53.jpg"],
        ["a/a0/2023-07-30_Effringer_Schloessle_Vogtsbauernhof_008.jpg/1280px-2023-07-30_Effringer_Schloessle_Vogtsbauernhof_008.jpg", "kitchen", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2023-07-30_Effringer_Schloessle_Vogtsbauernhof_008.jpg"],
        ["a/a0/2016_Grevillia_%2828681424721%29.jpg/1280px-2016_Grevillia_%2828681424721%29.jpg", "bathroom", "thierrytutin · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2016_Grevillia_(28681424721).jpg"],
        ["f/f4/Highlander_Hotel_PNG_%2814%29_%286381191371%29.jpg/1280px-Highlander_Hotel_PNG_%2814%29_%286381191371%29.jpg", "pool", "eGuide Travel · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Highlander_Hotel_PNG_(14)_(6381191371).jpg"],
        ["b/b7/Plateau_de_Valensole.jpg/1280px-Plateau_de_Valensole.jpg", "view", "Ylliab Photo · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Plateau_de_Valensole.jpg"],
        ["8/81/Lavender_field_at_the_foot_of_the_Alps%2C_Provence%2C_France_%2851695209778%29.jpg/1280px-Lavender_field_at_the_foot_of_the_Alps%2C_Provence%2C_France_%2851695209778%29.jpg", "view", "dronepicr · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lavender_field_at_the_foot_of_the_Alps,_Provence,_France_(51695209778).jpg"],
        ["f/fb/A_purple_sunrise_in_Valensole.jpg/1280px-A_purple_sunrise_in_Valensole.jpg", "view", "Nuno Alves · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_purple_sunrise_in_Valensole.jpg"],
        ["2/22/Lavender_%26_snail_shell_outside_Aix-en-Provence.jpg/1280px-Lavender_%26_snail_shell_outside_Aix-en-Provence.jpg", "view", "Victorgrigas · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lavender_%26_snail_shell_outside_Aix-en-Provence.jpg"]
      ] },
    { title: "Gothic Castle Stay in Transylvania", location: "Bran, Brașov", country: "Romania", category: "luxury",
      price: 76000, weekendPrice: 87400, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 45.515, lng: 25.367,
      amenities: ["wifi","breakfast","parking","geyser","tv"],
      description: "A guest house in the shadow of Bran Castle, the medieval fortress on a rock linked with the Dracula legend. Candle-lit dinners, misty Carpathian forests and red moonrise nights.",
      photos: [
        ["a/aa/Bran_castle_%2847626731362%29.jpg/1280px-Bran_castle_%2847626731362%29.jpg", "exterior", "Borja González Blázquez · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bran_castle_(47626731362).jpg"],
        ["1/1a/Bran_Castle_04.jpg/1280px-Bran_Castle_04.jpg", "exterior", "Dieglop · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bran_Castle_04.jpg"],
        ["d/d2/K%C3%B6nigswart_Schloss_-_Speisesaal_1a.jpg/1280px-K%C3%B6nigswart_Schloss_-_Speisesaal_1a.jpg", "living", "Wolfgang Sauber · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:K%C3%B6nigswart_Schloss_-_Speisesaal_1a.jpg"],
        ["5/52/Park_Single_1.jpg/1280px-Park_Single_1.jpg", "bedroom", "Stig Morten Bredvei · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Park_Single_1.jpg"],
        ["1/1e/K%C3%B6nigswart_Schloss_-_Speisesaal_1b.jpg/1280px-K%C3%B6nigswart_Schloss_-_Speisesaal_1b.jpg", "dining", "Wolfgang Sauber · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:K%C3%B6nigswart_Schloss_-_Speisesaal_1b.jpg"],
        ["0/0f/Cold_Splash_%283537823221%29.jpg/1280px-Cold_Splash_%283537823221%29.jpg", "bathroom", "Consulat de la Boirie · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cold_Splash_(3537823221).jpg"],
        ["2/28/CH.LU.Kastanienbaum_Hammetschwand-Elevator_1118_3x2-R_5K.jpg/1280px-CH.LU.Kastanienbaum_Hammetschwand-Elevator_1118_3x2-R_5K.jpg", "view", "Roy Egloff · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:CH.LU.Kastanienbaum_Hammetschwand-Elevator_1118_3x2-R_5K.jpg"],
        ["f/f6/024_Full_moon_rising_behind_Tourbillon_Castle_at_night_Photo_by_Giles_Laurent.jpg/1280px-024_Full_moon_rising_behind_Tourbillon_Castle_at_night_Photo_by_Giles_Laurent.jpg", "view", "Giles Laurent · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:024_Full_moon_rising_behind_Tourbillon_Castle_at_night_Photo_by_Giles_Laurent.jpg"],
        ["f/fa/Red_Moon_%286495705599%29.jpg/1280px-Red_Moon_%286495705599%29.jpg", "view", "Charles Lam from Hong Kong, China · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Red_Moon_(6495705599).jpg"],
        ["a/ac/Total_lunar_eclipse_from_Estonia.jpg/1280px-Total_lunar_eclipse_from_Estonia.jpg", "view", "Taavi Niittee/Tõrva Astronoomiaklubi/Tõrva Astronomy Club · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Total_lunar_eclipse_from_Estonia.jpg"]
      ] },
    { title: "Lake Bled Castle View Villa", location: "Bled", country: "Slovenia", category: "lake",
      price: 70000, weekendPrice: 80500, guests: 6, bedrooms: 3, beds: 3, bathrooms: 2, lat: 46.364, lng: 14.094,
      amenities: ["wifi","kitchen","parking","balcony","geyser"],
      description: "A villa on the shore of Lake Bled with the cliff-top castle above and the island church in the middle of the lake. Row a pletna boat to the island and swim in the clear alpine water.",
      photos: [
        ["a/a8/Villa_I_Busini_-.jpg/1280px-Villa_I_Busini_-.jpg", "exterior", "Villaibusini · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Villa_I_Busini_-.jpg"],
        ["5/56/La_Boisserie_-_int%C3%A9rieur.jpg/1280px-La_Boisserie_-_int%C3%A9rieur.jpg", "living", "Gzen92 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:La_Boisserie_-_int%C3%A9rieur.jpg"],
        ["0/01/Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2806%29.jpg/1280px-Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2806%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Kasererbr%C3%A4u,_Salzburg_-_Zimmer_323_(06).jpg"],
        ["f/f8/Comera_-_Fusion_vue_generale.jpg/1280px-Comera_-_Fusion_vue_generale.jpg", "kitchen", "Comera Cuisines · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Comera_-_Fusion_vue_generale.jpg"],
        ["3/3c/Villa_Cavrois%2C_les_salles_de_bains_%28_Croix%29_%281%29.jpg/1280px-Villa_Cavrois%2C_les_salles_de_bains_%28_Croix%29_%281%29.jpg", "bathroom", "Pierre André Leclercq · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Villa_Cavrois,_les_salles_de_bains_(_Croix)_(1).jpg"],
        ["8/85/Lake_Bled_2018.jpg/1280px-Lake_Bled_2018.jpg", "view", "Linguaddict · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lake_Bled_2018.jpg"],
        ["e/e5/Sveta_Marija_Vnebovzeta_na_Otoku.jpg/1280px-Sveta_Marija_Vnebovzeta_na_Otoku.jpg", "view", "Jan Sobotka · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sveta_Marija_Vnebovzeta_na_Otoku.jpg"],
        ["1/11/Bled_%2853371287329%29.jpg/1280px-Bled_%2853371287329%29.jpg", "view", "Julien Maury · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bled_(53371287329).jpg"],
        ["f/ff/Bled_%2886_von_91%29_%2819140810200%29.jpg/1280px-Bled_%2886_von_91%29_%2819140810200%29.jpg", "view", "Milo van Kovacevic from Linz, Austria · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bled_(86_von_91)_(19140810200).jpg"],
        ["8/8d/Bled_Island_%2853954052723%29.jpg/1280px-Bled_Island_%2853954052723%29.jpg", "view", "David Blaikie from Hampshire, UK · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bled_Island_(53954052723).jpg"]
      ] },
    { title: "Starlight Lake Cabin at Lake Tekapo", location: "Lake Tekapo, Canterbury", country: "New Zealand", category: "mountain",
      price: 68000, weekendPrice: 78200, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: -44.004, lng: 170.477,
      amenities: ["wifi","kitchen","geyser","parking","balcony"],
      description: "A cabin above turquoise Lake Tekapo, inside one of the world's largest dark sky reserves. Watch the Milky Way rise over the Church of the Good Shepherd and the Southern Alps.",
      photos: [
        ["f/fc/D%C3%B6llach_-_Schustermuseum2.JPG/1280px-D%C3%B6llach_-_Schustermuseum2.JPG", "exterior", "Mefusbren69 · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:D%C3%B6llach_-_Schustermuseum2.JPG"],
        ["5/5c/Hohenloher_Freilandmuseum_-_Baugruppe_Waldberge_-_Forsthaus_-_Wohnzimmer_von_SW_%282%29.jpg/1280px-Hohenloher_Freilandmuseum_-_Baugruppe_Waldberge_-_Forsthaus_-_Wohnzimmer_von_SW_%282%29.jpg", "living", "Roman Eisele · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hohenloher_Freilandmuseum_-_Baugruppe_Waldberge_-_Forsthaus_-_Wohnzimmer_von_SW_(2).jpg"],
        ["1/1a/Religionsp%C3%A4dagogisches_Zentrum_Heilsbronn_Innenr%C3%A4ume_52.jpg/1280px-Religionsp%C3%A4dagogisches_Zentrum_Heilsbronn_Innenr%C3%A4ume_52.jpg", "bedroom", "Burkhard Mücke · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Religionsp%C3%A4dagogisches_Zentrum_Heilsbronn_Innenr%C3%A4ume_52.jpg"],
        ["1/17/2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_004.jpg/1280px-2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_004.jpg", "kitchen", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_004.jpg"],
        ["c/c5/2016_Grevillia_%2827581407034%29.jpg/1280px-2016_Grevillia_%2827581407034%29.jpg", "bathroom", "thierrytutin · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2016_Grevillia_(27581407034).jpg"],
        ["7/77/Church_of_good_Shepherd%2C_lake_Tekapo%2C_stargazing_view_4.jpg/1280px-Church_of_good_Shepherd%2C_lake_Tekapo%2C_stargazing_view_4.jpg", "view", "Sky_xe · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Church_of_good_Shepherd,_lake_Tekapo,_stargazing_view_4.jpg"],
        ["8/89/Church_Of_The_Good_Shepherd%2C_Lake_Tekapo.jpg/1280px-Church_Of_The_Good_Shepherd%2C_Lake_Tekapo.jpg", "view", "Jose Gallego · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Church_Of_The_Good_Shepherd,_Lake_Tekapo.jpg"],
        ["2/22/Lake_Tekapo%2C_New_Zealand_06.jpg/1280px-Lake_Tekapo%2C_New_Zealand_06.jpg", "view", "Σ64 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lake_Tekapo,_New_Zealand_06.jpg"],
        ["9/9e/Lake_Tekapo%2C_New_Zealand_03.jpg/1280px-Lake_Tekapo%2C_New_Zealand_03.jpg", "view", "Σ64 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lake_Tekapo,_New_Zealand_03.jpg"],
        ["2/2d/A_full_moon_rises_%28potw2402a%29.jpg/1280px-A_full_moon_rises_%28potw2402a%29.jpg", "view", "P. Horálek/ESO · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_full_moon_rises_(potw2402a).jpg"]
      ] },
    { title: "Lavender Farm Cottage in Furano, Hokkaido", location: "Nakafurano, Hokkaido", country: "Japan", category: "farm",
      price: 49000, weekendPrice: 56300, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 43.418, lng: 142.427,
      amenities: ["wifi","kitchen","geyser","parking","breakfast"],
      description: "A wooden cottage next to the famous flower farms of Furano, where rows of lavender and rainbow flower beds bloom every July, with the Tokachi mountains behind.",
      photos: [
        ["a/a0/Takao_Komagino_Garden_-_Jul_31%2C_2021_%285%29.jpg/1280px-Takao_Komagino_Garden_-_Jul_31%2C_2021_%285%29.jpg", "exterior", "Junpei Abe · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Takao_Komagino_Garden_-_Jul_31,_2021_(5).jpg"],
        ["f/fa/Cozy_living_room_setting_with_a_yellow_sofa_and_a_coffee_table_adorned_with_cups_and_a_flower_pot.jpg/1280px-Cozy_living_room_setting_with_a_yellow_sofa_and_a_coffee_table_adorned_with_cups_and_a_flower_pot.jpg", "living", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cozy_living_room_setting_with_a_yellow_sofa_and_a_coffee_table_adorned_with_cups_and_a_flower_pot.jpg"],
        ["1/18/%E5%92%8C%E6%B4%8B%E5%AE%A4%E3%82%B9%E3%82%A4%E3%83%BC%E3%83%88.jpg/1280px-%E5%92%8C%E6%B4%8B%E5%AE%A4%E3%82%B9%E3%82%A4%E3%83%BC%E3%83%88.jpg", "bedroom", "Awashima Hotel · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:%E5%92%8C%E6%B4%8B%E5%AE%A4%E3%82%B9%E3%82%A4%E3%83%BC%E3%83%88.jpg"],
        ["3/38/2024-09-28_ORM_Offenburg_037.jpg/1280px-2024-09-28_ORM_Offenburg_037.jpg", "kitchen", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2024-09-28_ORM_Offenburg_037.jpg"],
        ["e/e0/2016_Grevillia_%2830694293614%29.jpg/1280px-2016_Grevillia_%2830694293614%29.jpg", "bathroom", "thierrytutin · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2016_Grevillia_(30694293614).jpg"],
        ["1/14/Farm_Tomita_Lavender_East_20260704c.jpg/1280px-Farm_Tomita_Lavender_East_20260704c.jpg", "view", "掬茶 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Farm_Tomita_Lavender_East_20260704c.jpg"],
        ["f/fe/Farm_Tomita_Lavender_East_20260704e.jpg/1280px-Farm_Tomita_Lavender_East_20260704e.jpg", "view", "掬茶 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Farm_Tomita_Lavender_East_20260704e.jpg"],
        ["4/47/Yuri_in_a_field_of_purple_%2852271982345%29.jpg/1280px-Yuri_in_a_field_of_purple_%2852271982345%29.jpg", "view", "Big Ben in Japan from Kawasaki, Japan · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Yuri_in_a_field_of_purple_(52271982345).jpg"],
        ["8/8a/140726_Farm_Tomita_Nakafurano_Hokkaido_Japan01s3.jpg/1280px-140726_Farm_Tomita_Nakafurano_Hokkaido_Japan01s3.jpg", "view", "663highland · CC BY 2.5 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:140726_Farm_Tomita_Nakafurano_Hokkaido_Japan01s3.jpg"],
        ["4/47/Farm-Tomita.Irodori-no-Hatake01.JPG/1280px-Farm-Tomita.Irodori-no-Hatake01.JPG", "view", "RJD · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Farm-Tomita.Irodori-no-Hatake01.JPG"]
      ] },
    { title: "Poppy Field Villa in Val d'Orcia", location: "Pienza, Tuscany", country: "Italy", category: "villa",
      price: 84000, weekendPrice: 96600, guests: 8, bedrooms: 4, beds: 4, bathrooms: 3, lat: 43.077, lng: 11.679,
      amenities: ["wifi","kitchen","pool","parking","breakfast"],
      description: "A Tuscan stone villa above the rolling hills of Val d'Orcia, a World Heritage landscape. In May the fields around it fill with red poppies. Pool, olive trees and wine from the next farm.",
      photos: [
        ["f/f6/Parco_di_Villa_Caruso_di_Bellosguardo_%2823842575008%29.jpg/1280px-Parco_di_Villa_Caruso_di_Bellosguardo_%2823842575008%29.jpg", "exterior", "Jacopo from Prato, Italia · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Parco_di_Villa_Caruso_di_Bellosguardo_(23842575008).jpg"],
        ["9/91/2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_006.jpg/1280px-2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_006.jpg", "living", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2023-07-30_Vogtsbauernhof_Hermann-Schilli-Haus_006.jpg"],
        ["8/83/Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2810%29.jpg/1280px-Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2810%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Kasererbr%C3%A4u,_Salzburg_-_Zimmer_323_(10).jpg"],
        ["9/90/2024-09-28_ORM_Offenburg_041.jpg/1280px-2024-09-28_ORM_Offenburg_041.jpg", "kitchen", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2024-09-28_ORM_Offenburg_041.jpg"],
        ["9/9d/JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_June_2026_N13P_07.jpg/1280px-JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_June_2026_N13P_07.jpg", "bathroom", "TKdows 2026 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_June_2026_N13P_07.jpg"],
        ["8/81/Highlander_Hotel_PNG_%2815%29_%286381222053%29.jpg/1280px-Highlander_Hotel_PNG_%2815%29_%286381222053%29.jpg", "pool", "eGuide Travel · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Highlander_Hotel_PNG_(15)_(6381222053).jpg"],
        ["1/10/Poppies_and_cornflowers_%2827198990953%29.jpg/1280px-Poppies_and_cornflowers_%2827198990953%29.jpg", "view", "Susanne Nilsson · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Poppies_and_cornflowers_(27198990953).jpg"],
        ["4/4e/Poppies_and_cornflowers_%2827957712495%29.jpg/1280px-Poppies_and_cornflowers_%2827957712495%29.jpg", "view", "Susanne Nilsson · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Poppies_and_cornflowers_(27957712495).jpg"],
        ["b/bd/Poppies_and_cornflowers_%2827669166913%29.jpg/1280px-Poppies_and_cornflowers_%2827669166913%29.jpg", "view", "Susanne Nilsson · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Poppies_and_cornflowers_(27669166913).jpg"],
        ["3/3a/No_poppies_were_harmed_in_the_taking_of_this_picture_-_Flickr_-_chris_lovelock.jpg/1280px-No_poppies_were_harmed_in_the_taking_of_this_picture_-_Flickr_-_chris_lovelock.jpg", "view", "chris lovelock · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:No_poppies_were_harmed_in_the_taking_of_this_picture_-_Flickr_-_chris_lovelock.jpg"]
      ] },
    { title: "Hallstatt Lakeside House", location: "Hallstatt", country: "Austria", category: "lake",
      price: 74000, weekendPrice: 85100, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 47.562, lng: 13.649,
      amenities: ["wifi","kitchen","geyser","balcony"],
      description: "A wooden lake house in the fairy-tale village of Hallstatt, between the lake and the mountains. Morning mist on the water, the old salt mine and the Five Fingers viewpoint.",
      photos: [
        ["9/9c/Badergraben%2C_s%C3%BCdlicher_Teil%2C_Hallstatt%2C_17.05.2019.jpg/1280px-Badergraben%2C_s%C3%BCdlicher_Teil%2C_Hallstatt%2C_17.05.2019.jpg", "exterior", "Liberaler Humanist · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Badergraben,_s%C3%BCdlicher_Teil,_Hallstatt,_17.05.2019.jpg"],
        ["9/95/Salon_%28Ottrott%29.jpg/1280px-Salon_%28Ottrott%29.jpg", "living", "Gzen92 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Salon_(Ottrott).jpg"],
        ["4/42/Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2805%29.jpg/1280px-Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2805%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Kasererbr%C3%A4u,_Salzburg_-_Zimmer_323_(05).jpg"],
        ["4/46/Ch%C3%A2teau_de_Tanlay%2C_cuisine_%286%29.jpg/1280px-Ch%C3%A2teau_de_Tanlay%2C_cuisine_%286%29.jpg", "kitchen", "Ibex73 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ch%C3%A2teau_de_Tanlay,_cuisine_(6).jpg"],
        ["9/9a/BAUHAUS-DESSAU-2009_022.jpg/1280px-BAUHAUS-DESSAU-2009_022.jpg", "bathroom", "Extrabreit · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:BAUHAUS-DESSAU-2009_022.jpg"],
        ["e/e7/Hallstatt_2.jpg/1280px-Hallstatt_2.jpg", "view", "Dimitry Anikin · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hallstatt_2.jpg"],
        ["9/95/Hallstatt_1.jpg/1280px-Hallstatt_1.jpg", "view", "Dimitry Anikin · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hallstatt_1.jpg"],
        ["d/d3/Ortsansicht%2C_Hallstatt%2C_17.05.2019.jpg/1280px-Ortsansicht%2C_Hallstatt%2C_17.05.2019.jpg", "view", "Liberaler Humanist · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ortsansicht,_Hallstatt,_17.05.2019.jpg"],
        ["0/0f/20190130_Hallstatt_0981_%2833534322358%29.jpg/1280px-20190130_Hallstatt_0981_%2833534322358%29.jpg", "view", "Ray Swi-hymn from Sijhih-Taipei, Taiwan · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20190130_Hallstatt_0981_(33534322358).jpg"],
        ["d/d2/20190130_Hallstatt_0982_%2840444612163%29.jpg/1280px-20190130_Hallstatt_0982_%2840444612163%29.jpg", "view", "Ray Swi-hymn from Sijhih-Taipei, Taiwan · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:20190130_Hallstatt_0982_(40444612163).jpg"]
      ] },
    { title: "Blue Flower Hill Cottage near Hitachi Seaside Park", location: "Hitachinaka, Ibaraki", country: "Japan", category: "countryside",
      price: 54000, weekendPrice: 62100, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 36.404, lng: 140.594,
      amenities: ["wifi","ac","kitchen","parking","breakfast"],
      description: "A Japanese country house near Hitachi Seaside Park, where millions of sky-blue nemophila flowers cover the hills every spring. Walk the flower hills at sunrise and the Pacific beach at dusk.",
      photos: [
        ["a/a2/Gokayama_Ainokura_Gassho-zukuri_16.jpg/1280px-Gokayama_Ainokura_Gassho-zukuri_16.jpg", "exterior", "Zairon · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gokayama_Ainokura_Gassho-zukuri_16.jpg"],
        ["e/ee/Irori_Hearth.jpg/1280px-Irori_Hearth.jpg", "living", "JosephCoston · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Irori_Hearth.jpg"],
        ["1/1a/The_Gate_Hotel_Kyoto_Takasegawa_by_Hulic_3F_Retreat_Room_20200812-001.jpg/1280px-The_Gate_Hotel_Kyoto_Takasegawa_by_Hulic_3F_Retreat_Room_20200812-001.jpg", "bedroom", "J o · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Gate_Hotel_Kyoto_Takasegawa_by_Hulic_3F_Retreat_Room_20200812-001.jpg"],
        ["d/d1/2023-07-30_Vogtsbauernhof_Ortenauhaus_003.jpg/1280px-2023-07-30_Vogtsbauernhof_Ortenauhaus_003.jpg", "kitchen", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2023-07-30_Vogtsbauernhof_Ortenauhaus_003.jpg"],
        ["b/b3/2016_Grevillia_%2828143141143%29.jpg/1280px-2016_Grevillia_%2828143141143%29.jpg", "bathroom", "thierrytutin · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2016_Grevillia_(28143141143).jpg"],
        ["2/2a/%E3%81%B2%E3%81%9F%E3%81%A1%E6%B5%B7%E6%B5%9C%E5%85%AC%E5%9C%92_-_panoramio_%28123%29.jpg/1280px-%E3%81%B2%E3%81%9F%E3%81%A1%E6%B5%B7%E6%B5%9C%E5%85%AC%E5%9C%92_-_panoramio_%28123%29.jpg", "view", "くろふね · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:%E3%81%B2%E3%81%9F%E3%81%A1%E6%B5%B7%E6%B5%9C%E5%85%AC%E5%9C%92_-_panoramio_(123).jpg"],
        ["f/f0/%E3%81%B2%E3%81%9F%E3%81%A1%E6%B5%B7%E6%B5%9C%E5%85%AC%E5%9C%92_-_panoramio_%28124%29.jpg/1280px-%E3%81%B2%E3%81%9F%E3%81%A1%E6%B5%B7%E6%B5%9C%E5%85%AC%E5%9C%92_-_panoramio_%28124%29.jpg", "view", "くろふね · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:%E3%81%B2%E3%81%9F%E3%81%A1%E6%B5%B7%E6%B5%9C%E5%85%AC%E5%9C%92_-_panoramio_(124).jpg"],
        ["c/c8/Hitachi_beach_park20260422e.jpg/1280px-Hitachi_beach_park20260422e.jpg", "view", "武田信徳 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hitachi_beach_park20260422e.jpg"],
        ["8/87/Hitachi_beach_park20260422h.jpg/1280px-Hitachi_beach_park20260422h.jpg", "view", "武田信徳 · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hitachi_beach_park20260422h.jpg"],
        ["e/e1/Nemophila_flower_fields_%2851847182388%29.jpg/1280px-Nemophila_flower_fields_%2851847182388%29.jpg", "view", "Raita Futo from Tokyo, Japan · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nemophila_flower_fields_(51847182388).jpg"]
      ] },
    { title: "Wisteria Garden Ryokan near Ashikaga", location: "Ashikaga, Tochigi", country: "Japan", category: "luxury",
      price: 58000, weekendPrice: 66700, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 36.315, lng: 139.52,
      amenities: ["wifi","ac","breakfast","geyser"],
      description: "A traditional ryokan a short ride from Ashikaga Flower Park, where giant wisteria trees hang curtains of purple flowers in late April and May. Tatami rooms, kaiseki dinners and a hot bath.",
      photos: [
        ["3/34/Aizu_Bukeyashiki_Garden_03.jpg/1280px-Aizu_Bukeyashiki_Garden_03.jpg", "exterior", "Miyuki Meinaka · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aizu_Bukeyashiki_Garden_03.jpg"],
        ["9/9f/Modern_lounge_area_featuring_a_stone_wall_and_stylish_furniture_in_a_contemporary_setting.jpg/1280px-Modern_lounge_area_featuring_a_stone_wall_and_stylish_furniture_in_a_contemporary_setting.jpg", "living", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Modern_lounge_area_featuring_a_stone_wall_and_stylish_furniture_in_a_contemporary_setting.jpg"],
        ["3/33/The_Gate_Hotel_Kyoto_Takasegawa_by_Hulic_3F_Retreat_Room_20200811-001.jpg/1280px-The_Gate_Hotel_Kyoto_Takasegawa_by_Hulic_3F_Retreat_Room_20200811-001.jpg", "bedroom", "J o · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Gate_Hotel_Kyoto_Takasegawa_by_Hulic_3F_Retreat_Room_20200811-001.jpg"],
        ["2/20/2023-07-30_Effringer_Schloessle_Vogtsbauernhof_007.jpg/1280px-2023-07-30_Effringer_Schloessle_Vogtsbauernhof_007.jpg", "dining", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2023-07-30_Effringer_Schloessle_Vogtsbauernhof_007.jpg"],
        ["d/db/At_Frankfurt_am_Main_2024_007.jpg/1280px-At_Frankfurt_am_Main_2024_007.jpg", "bathroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Frankfurt_am_Main_2024_007.jpg"],
        ["4/48/Ashikaga_Flower_Park%2C_Tochigi_Prefecture%3B_May_2019_%2806%29.jpg/1280px-Ashikaga_Flower_Park%2C_Tochigi_Prefecture%3B_May_2019_%2806%29.jpg", "view", "雷太 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ashikaga_Flower_Park,_Tochigi_Prefecture;_May_2019_(06).jpg"],
        ["0/0b/T%C5%8Dnose_Fujinosato_20210526d.jpg/1280px-T%C5%8Dnose_Fujinosato_20210526d.jpg", "view", "掬茶 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:T%C5%8Dnose_Fujinosato_20210526d.jpg"],
        ["3/30/Ashikaga_Flower_Park%2C_Tochigi_Prefecture%3B_May_2019_%2807%29.jpg/1280px-Ashikaga_Flower_Park%2C_Tochigi_Prefecture%3B_May_2019_%2807%29.jpg", "view", "雷太 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ashikaga_Flower_Park,_Tochigi_Prefecture;_May_2019_(07).jpg"],
        ["1/19/Giant_wisteria_at_Ahikaga_Flower_Park_2013_-_panoramio.jpg/1280px-Giant_wisteria_at_Ahikaga_Flower_Park_2013_-_panoramio.jpg", "view", "Toshihiro Matsui · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Giant_wisteria_at_Ahikaga_Flower_Park_2013_-_panoramio.jpg"],
        ["f/f9/Ashikaga_Flower_Park_20221030-1.jpg/1280px-Ashikaga_Flower_Park_20221030-1.jpg", "view", "Suicasmo · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ashikaga_Flower_Park_20221030-1.jpg"]
      ] },
    { title: "Volcano View Lodge on Mount Etna", location: "Nicolosi, Sicily", country: "Italy", category: "mountain",
      price: 62000, weekendPrice: 71300, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 37.615, lng: 15.02,
      amenities: ["wifi","kitchen","parking","geyser","balcony"],
      description: "A lava-stone lodge on the slopes of Mount Etna, Europe's most active volcano. On eruption nights the summit glows red; by day hike the craters and taste the volcanic wines.",
      photos: [
        ["a/a2/Fuste_%C3%A0_Roubion.jpg/1280px-Fuste_%C3%A0_Roubion.jpg", "exterior", "Kleauvys · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Fuste_%C3%A0_Roubion.jpg"],
        ["f/f1/2023-07-30_Effringer_Schloessle_Vogtsbauernhof_006.jpg/1280px-2023-07-30_Effringer_Schloessle_Vogtsbauernhof_006.jpg", "living", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2023-07-30_Effringer_Schloessle_Vogtsbauernhof_006.jpg"],
        ["5/5d/Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2807%29.jpg/1280px-Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2807%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Kasererbr%C3%A4u,_Salzburg_-_Zimmer_323_(07).jpg"],
        ["0/00/2025-04-30_Maimarkt_MA_063.jpg/1280px-2025-04-30_Maimarkt_MA_063.jpg", "kitchen", "Ahmet Düz, Dreiländer- & Oberrheinfotograf · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:2025-04-30_Maimarkt_MA_063.jpg"],
        ["c/ce/%E3%83%90%E3%82%B9%E3%82%BF%E3%83%96%E3%83%88%E3%83%AC%E3%83%BC_%E6%B5%B4%E6%A7%BD%E3%81%AB%E3%81%8B%E3%81%91%E3%82%8B%E3%83%A9%E3%83%83%E3%82%AF_%2854035076604%29.jpg/1280px-%E3%83%90%E3%82%B9%E3%82%BF%E3%83%96%E3%83%88%E3%83%AC%E3%83%BC_%E6%B5%B4%E6%A7%BD%E3%81%AB%E3%81%8B%E3%81%91%E3%82%8B%E3%83%A9%E3%83%83%E3%82%AF_%2854035076604%29.jpg", "bathroom", "Haydn Blackey from Cardiff, Wales · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:%E3%83%90%E3%82%B9%E3%82%BF%E3%83%96%E3%83%88%E3%83%AC%E3%83%BC_%E6%B5%B4%E6%A7%BD%E3%81%AB%E3%81%8B%E3%81%91%E3%82%8B%E3%83%A9%E3%83%83%E3%82%AF_(54035076604).jpg"],
        ["9/91/Etna_%2845485281975%29.jpg/1280px-Etna_%2845485281975%29.jpg", "view", "andrea · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Etna_(45485281975).jpg"],
        ["1/1f/Etna_%2844580807000%29.jpg/1280px-Etna_%2844580807000%29.jpg", "view", "andrea · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Etna_(44580807000).jpg"],
        ["0/0e/Eruzione_Etna_%2831458270887%29.jpg/1280px-Eruzione_Etna_%2831458270887%29.jpg", "view", "andrea · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Eruzione_Etna_(31458270887).jpg"],
        ["d/d4/Etna_in_eruzione_%2829361038667%29.jpg/1280px-Etna_in_eruzione_%2829361038667%29.jpg", "view", "andrea · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Etna_in_eruzione_(29361038667).jpg"],
        ["a/aa/Mount_Etna_2021_eruption.jpg/1280px-Mount_Etna_2021_eruption.jpg", "view", "Official U.S. Navy Page · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mount_Etna_2021_eruption.jpg"]
      ] },
    { title: "Plitvice Waterfall Lodge", location: "Plitvička Jezera", country: "Croatia", category: "countryside",
      price: 56000, weekendPrice: 64400, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 44.88, lng: 15.62,
      amenities: ["wifi","kitchen","parking","breakfast","geyser"],
      description: "A forest lodge at the edge of Plitvice Lakes National Park, where sixteen turquoise lakes spill into each other over waterfalls. Wooden walkways lead right over the water.",
      photos: [
        ["6/62/Tavibois-H%C3%A9rouxville-Vue_d%27un_chalet_%28haut_du_c%C3%B4teau%29-2014-06-21.jpg/1280px-Tavibois-H%C3%A9rouxville-Vue_d%27un_chalet_%28haut_du_c%C3%B4teau%29-2014-06-21.jpg", "exterior", "Veillg1 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tavibois-H%C3%A9rouxville-Vue_d%27un_chalet_(haut_du_c%C3%B4teau)-2014-06-21.jpg"],
        ["e/e4/Fireplace_in_hotel_bar_-_Laggan_Hotel%2C_Newtonmore_%282017-06-22_16.07.39_by_Nick_Amoscato%29.jpg/1280px-Fireplace_in_hotel_bar_-_Laggan_Hotel%2C_Newtonmore_%282017-06-22_16.07.39_by_Nick_Amoscato%29.jpg", "living", "Nick Amoscato · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Fireplace_in_hotel_bar_-_Laggan_Hotel,_Newtonmore_(2017-06-22_16.07.39_by_Nick_Amoscato).jpg"],
        ["a/a5/Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2803%29.jpg/1280px-Hotel_Kasererbr%C3%A4u%2C_Salzburg_-_Zimmer_323_%2803%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Kasererbr%C3%A4u,_Salzburg_-_Zimmer_323_(03).jpg"],
        ["2/26/Salle_%C3%A0_manger_de_la_chartreuse.jpg/1280px-Salle_%C3%A0_manger_de_la_chartreuse.jpg", "dining", "Stagiaire.sigalas · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Salle_%C3%A0_manger_de_la_chartreuse.jpg"],
        ["c/c5/JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_0838am_June_2026_N13P_04.jpg/1280px-JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_0838am_June_2026_N13P_04.jpg", "bathroom", "HAGAT hOMSZE · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:JP_%E6%97%A5%E6%9C%AC_Japan_%E4%BA%AC%E9%83%BD%E5%9B%9B%E6%9D%A1%E6%B2%B3%E5%8E%9F%E7%94%BAFORZA%E9%85%92%E5%BA%97_Hotel_Forza_Kyoto_Shijo_Kawaramachi_room_toilet_n_bathroom_0838am_June_2026_N13P_04.jpg"],
        ["5/5b/Nacionalni_park_Plitvi%C4%8Dka_jezera_%283%29.jpg/1280px-Nacionalni_park_Plitvi%C4%8Dka_jezera_%283%29.jpg", "view", "Miroslav.vajdic · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nacionalni_park_Plitvi%C4%8Dka_jezera_(3).jpg"],
        ["6/6f/NP06_Nacionalni_park_Plitvi%C4%8Dka_jezera_-Lika-Senj_13.jpg/1280px-NP06_Nacionalni_park_Plitvi%C4%8Dka_jezera_-Lika-Senj_13.jpg", "view", "Miroslav.vajdic · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:NP06_Nacionalni_park_Plitvi%C4%8Dka_jezera_-Lika-Senj_13.jpg"],
        ["7/7e/Nacionalni_park_Plitvi%C4%8Dka_jezera_%282%29.jpg/1280px-Nacionalni_park_Plitvi%C4%8Dka_jezera_%282%29.jpg", "view", "Miroslav.vajdic · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nacionalni_park_Plitvi%C4%8Dka_jezera_(2).jpg"],
        ["c/c6/Luftbild_von_Plitvicer_Seen_in_Kroatien_%2848607638371%29.jpg/1280px-Luftbild_von_Plitvicer_Seen_in_Kroatien_%2848607638371%29.jpg", "view", "dronepicr · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Luftbild_von_Plitvicer_Seen_in_Kroatien_(48607638371).jpg"],
        ["e/ed/NP06_Nacionalni_park_Plitvi%C4%8Dka_jezera_-Lika-Senj_12.jpg/1280px-NP06_Nacionalni_park_Plitvi%C4%8Dka_jezera_-Lika-Senj_12.jpg", "view", "Miroslav.vajdic · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:NP06_Nacionalni_park_Plitvi%C4%8Dka_jezera_-Lika-Senj_12.jpg"]
      ] },
    { title: "Mount Fuji Lake Ryokan on Lake Kawaguchi", location: "Fujikawaguchiko, Yamanashi", country: "Japan", category: "lake",
      price: 64000, weekendPrice: 73600, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 35.51, lng: 138.76,
      amenities: ["wifi","ac","breakfast","geyser","tv"],
      description: "A lakeside ryokan facing Mount Fuji across Lake Kawaguchi. Watch Fuji reflected in the still blue water at dawn, take a boat out on the lake and end the day in a hot bath. Cherry blossom in April, red maples in November.",
      photos: [
        ["e/ec/Takayama_%2854537325024%29.jpg/1280px-Takayama_%2854537325024%29.jpg", "exterior", "dave massie · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Takayama_(54537325024).jpg"],
        ["3/30/Modern_lounge_interior_with_stylish_decor_and_comfortable_seating_in_an_inviting_atmosphere.jpg/1280px-Modern_lounge_interior_with_stylish_decor_and_comfortable_seating_in_an_inviting_atmosphere.jpg", "living", "Shixart1985 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Modern_lounge_interior_with_stylish_decor_and_comfortable_seating_in_an_inviting_atmosphere.jpg"],
        ["2/2a/29._Bonner_Stammtisch%2C_Petersberg_%28Hotel-Suite%2C_1._OG%29.jpg/1280px-29._Bonner_Stammtisch%2C_Petersberg_%28Hotel-Suite%2C_1._OG%29.jpg", "bedroom", "© 1971markus · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:29._Bonner_Stammtisch,_Petersberg_(Hotel-Suite,_1._OG).jpg"],
        ["3/38/Heiligengrabe%2C_Kloster_Stift_zum_Heiligengrabe%2C_Abtei%2C_Speiseraum_--_2017_--_7082-8.jpg/1280px-Heiligengrabe%2C_Kloster_Stift_zum_Heiligengrabe%2C_Abtei%2C_Speiseraum_--_2017_--_7082-8.jpg", "dining", "Dietmar Rabich · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Heiligengrabe,_Kloster_Stift_zum_Heiligengrabe,_Abtei,_Speiseraum_--_2017_--_7082-8.jpg"],
        ["9/95/Int%C3%A9rieur_du_ch%C3%A2teau_de_Hautefort_%2822148%29.jpg/1280px-Int%C3%A9rieur_du_ch%C3%A2teau_de_Hautefort_%2822148%29.jpg", "bathroom", "Mith · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Int%C3%A9rieur_du_ch%C3%A2teau_de_Hautefort_(22148).jpg"],
        ["c/cd/Mount_Fuji_and_Laka_Kawaguchi_from_Shindo_Pass.jpg/1280px-Mount_Fuji_and_Laka_Kawaguchi_from_Shindo_Pass.jpg", "view", "Alpsdake · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mount_Fuji_and_Laka_Kawaguchi_from_Shindo_Pass.jpg"],
        ["5/52/Mount_Fuji_from_Tenkachaya.jpg/1280px-Mount_Fuji_from_Tenkachaya.jpg", "view", "Alpsdake · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mount_Fuji_from_Tenkachaya.jpg"],
        ["e/e5/Kawaguchiko%2C_Part_I_-_Kawaguchiko6814.jpg/1280px-Kawaguchiko%2C_Part_I_-_Kawaguchiko6814.jpg", "view", "lumoplank · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kawaguchiko,_Part_I_-_Kawaguchiko6814.jpg"],
        ["8/86/Mount_Kuro_from_Lake_Kawaguchi.JPG/1280px-Mount_Kuro_from_Lake_Kawaguchi.JPG", "view", "Alpsdake · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mount_Kuro_from_Lake_Kawaguchi.JPG"],
        ["9/96/Lake_Kawaguchi_%2814740114030%29.jpg/1280px-Lake_Kawaguchi_%2814740114030%29.jpg", "view", "Yoshikazu TAKADA from Tokyo, Japan · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lake_Kawaguchi_(14740114030).jpg"]
      ] },
    { title: "Lake Palace Suite on Lake Pichola", location: "Udaipur, Rajasthan", country: "India", category: "luxury",
      price: 65000, weekendPrice: 74800, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 24.5754, lng: 73.68,
      amenities: ["wifi","ac","pool","breakfast","tv","security"],
      description: "A white marble palace hotel that seems to float in the middle of Lake Pichola. Arrive by boat, sleep in a suite with lattice windows over the water, and watch the City Palace glow at sunset.",
      photos: [
        ["7/7f/Uda%C3%AFpur-VPL_01-Jag_Niwas-20131013.jpg/1280px-Uda%C3%AFpur-VPL_01-Jag_Niwas-20131013.jpg", "exterior", "Daniel VILLAFRUELA · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Uda%C3%AFpur-VPL_01-Jag_Niwas-20131013.jpg"],
        ["b/b9/Royal_Jal_Mahal_%40_Udaipur.jpg/1280px-Royal_Jal_Mahal_%40_Udaipur.jpg", "exterior", "Bhartrihari Pandiya · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Royal_Jal_Mahal_@_Udaipur.jpg"],
        ["b/b3/Kilkenny_Castle_Drawing_Room_2018.jpg/1280px-Kilkenny_Castle_Drawing_Room_2018.jpg", "living", "Antony-22 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kilkenny_Castle_Drawing_Room_2018.jpg"],
        ["5/53/Bari_Kothi_4.jpg/1280px-Bari_Kothi_4.jpg", "bedroom", "Rangan Datta Wiki · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bari_Kothi_4.jpg"],
        ["4/48/At_Berrington_Hall_2022_153.jpg/1280px-At_Berrington_Hall_2022_153.jpg", "dining", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Berrington_Hall_2022_153.jpg"],
        ["5/5e/HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_bathroom_view_bedroom_Apr-2013.JPG/1280px-HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_bathroom_view_bedroom_Apr-2013.JPG", "bathroom", "Ngsyatowuahg · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:HK_Yau_Ma_Tei_%E7%A2%A7%E6%A1%82%E5%9C%92_Country_Garden_%E5%AE%8F%E5%88%A9%E5%85%AC%E7%A9%8D%E9%87%91%E5%A4%A7%E5%BB%88_Manulife_MPF_Place_ShowFlat_bathroom_view_bedroom_Apr-2013.JPG"],
        ["3/3c/Icrisat_08.JPG/1280px-Icrisat_08.JPG", "pool", "Malyadri · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Icrisat_08.JPG"],
        ["d/dd/Lake_Pichola_at_sunset%2C_Udaipur%2C_Rajasthan%2C_India.jpg/1280px-Lake_Pichola_at_sunset%2C_Udaipur%2C_Rajasthan%2C_India.jpg", "view", "UnpetitproleX · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lake_Pichola_at_sunset,_Udaipur,_Rajasthan,_India.jpg"],
        ["2/20/Jagmandir_%28Udaipur%29.jpg/1280px-Jagmandir_%28Udaipur%29.jpg", "view", "Kshitiz Sikka · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jagmandir_(Udaipur).jpg"],
        ["1/1a/CityPalace.jpg/1280px-CityPalace.jpg", "area", "Sharad Yadav · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:CityPalace.jpg"]
      ] },
    { title: "Lapland Aurora Log Cabin in Saariselkä", location: "Saariselkä, Lapland", country: "Finland", category: "mountain",
      price: 21000, weekendPrice: 24100, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 68.419, lng: 27.414,
      amenities: ["wifi","geyser","breakfast","kitchen"],
      description: "A warm log cabin in the snowy forest of Finnish Lapland. Step out onto the porch to watch the aurora dance overhead, then go husky sledding in the morning.",
      photos: [
        ["c/c9/Saariselk%C3%A4%2C_Finland_%2815620908878%29.jpg/1280px-Saariselk%C3%A4%2C_Finland_%2815620908878%29.jpg", "exterior", "Ninara from Helsinki, Finland · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Saariselk%C3%A4,_Finland_(15620908878).jpg"],
        ["7/7d/Aufenthaltsraum_im_Simplon-Hospiz%2C_Schweiz.jpg/1280px-Aufenthaltsraum_im_Simplon-Hospiz%2C_Schweiz.jpg", "living", "Olga Ernst · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aufenthaltsraum_im_Simplon-Hospiz,_Schweiz.jpg"],
        ["b/bd/Hotel_room_at_Hotel_Kiilop%C3%A4%C3%A4.jpg/1280px-Hotel_room_at_Hotel_Kiilop%C3%A4%C3%A4.jpg", "bedroom", "JIP · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_room_at_Hotel_Kiilop%C3%A4%C3%A4.jpg"],
        ["5/58/Exceed_home_group_parallax_kitchen.jpg/1280px-Exceed_home_group_parallax_kitchen.jpg", "kitchen", "Kestutis Seskevicius · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Exceed_home_group_parallax_kitchen.jpg"],
        ["5/55/Opening_the_wrong_window_%2840739799223%29.jpg/1280px-Opening_the_wrong_window_%2840739799223%29.jpg", "bathroom", "Paul Asman and Jill Lenoble · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Opening_the_wrong_window_(40739799223).jpg"],
        ["7/74/Y1A9855_Lapland_%2815620934948%29.jpg/1280px-Y1A9855_Lapland_%2815620934948%29.jpg", "area", "Ninara from Helsinki, Finland · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Y1A9855_Lapland_(15620934948).jpg"],
        ["8/8d/Jonathan_Bean_2016-10-20_%28Unsplash%29.jpg/1280px-Jonathan_Bean_2016-10-20_%28Unsplash%29.jpg", "view", "Jonathan Bean jonathanbean · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jonathan_Bean_2016-10-20_(Unsplash).jpg"],
        ["9/9a/Aurora_Borealis_-_Flickr_-_marceloquinan.jpg/1280px-Aurora_Borealis_-_Flickr_-_marceloquinan.jpg", "view", "Marcelo Quinan · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_Borealis_-_Flickr_-_marceloquinan.jpg"],
        ["9/9e/Y1A9781_Lapland_%2815186870053%29.jpg/1280px-Y1A9781_Lapland_%2815186870053%29.jpg", "area", "Ninara from Helsinki, Finland · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Y1A9781_Lapland_(15186870053).jpg"],
        ["1/1d/Y1A9713_Lapland_%2815620906338%29.jpg/1280px-Y1A9713_Lapland_%2815620906338%29.jpg", "area", "Ninara from Helsinki, Finland · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Y1A9713_Lapland_(15620906338).jpg"]
      ] },
    { title: "Royal Suite in a Jodhpur Palace", location: "Jodhpur, Rajasthan", country: "India", category: "luxury",
      price: 58000, weekendPrice: 66700, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 26.281, lng: 73.047,
      amenities: ["wifi","ac","pool","breakfast","tv","gym","security"],
      description: "An Art Deco palace on Chittar Hill, still home to the royal family. Golden sandstone halls, a sunken pool and views over the blue city to Mehrangarh Fort.",
      photos: [
        ["2/25/Rajsthan-1_%28200%29.JPG/1280px-Rajsthan-1_%28200%29.JPG", "exterior", "Deepak Bansi · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Rajsthan-1_(200).JPG"],
        ["1/10/Umaid_bhawan.jpg/1280px-Umaid_bhawan.jpg", "exterior", "Shivani28g · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Umaid_bhawan.jpg"],
        ["4/49/Bucharest_-_Athenee_Palace_Hilton_lobby_01.jpg/1280px-Bucharest_-_Athenee_Palace_Hilton_lobby_01.jpg", "living", "Joe Mabel · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bucharest_-_Athenee_Palace_Hilton_lobby_01.jpg"],
        ["8/8a/Restored_Shashi_Kapoor_Room.jpg/1280px-Restored_Shashi_Kapoor_Room.jpg", "bedroom", "Wiki.webscapeoy · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Restored_Shashi_Kapoor_Room.jpg"],
        ["d/d7/Flinders_Rest_Hotel%2C_Warnertown_20250905-134411.jpg/1280px-Flinders_Rest_Hotel%2C_Warnertown_20250905-134411.jpg", "dining", "RegionVisitor90 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Flinders_Rest_Hotel,_Warnertown_20250905-134411.jpg"],
        ["0/09/Grohe_Essence_Ceramics_Line.jpg/1280px-Grohe_Essence_Ceramics_Line.jpg", "bathroom", "JBJDus17 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Grohe_Essence_Ceramics_Line.jpg"],
        ["8/83/Overview%40africana.jpg/1280px-Overview%40africana.jpg", "pool", "Tonylyongreas · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Overview@africana.jpg"],
        ["6/60/Fort_w_Jodhpurze.jpg/1280px-Fort_w_Jodhpurze.jpg", "area", "Dlinemedia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Fort_w_Jodhpurze.jpg"],
        ["1/14/BEAUTIFUL_MORNING_IN_BLUE_CITY.jpg/1280px-BEAUTIFUL_MORNING_IN_BLUE_CITY.jpg", "view", "Noopur_18 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:BEAUTIFUL_MORNING_IN_BLUE_CITY.jpg"],
        ["f/fc/A_view_of_the_Mehrangarh_Fort%2C_Jodhpur%2C_Rajasthan.jpg/1280px-A_view_of_the_Mehrangarh_Fort%2C_Jodhpur%2C_Rajasthan.jpg", "area", "Kronnied · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_view_of_the_Mehrangarh_Fort,_Jodhpur,_Rajasthan.jpg"]
      ] },
    { title: "Arctic Aurora Cabin near Tromsø", location: "Tromsø", country: "Norway", category: "mountain",
      price: 27000, weekendPrice: 31000, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 69.6492, lng: 18.9553,
      amenities: ["wifi","kitchen","geyser","parking"],
      description: "A fjord-side cabin outside Tromsø, right under the aurora oval. Chase the northern lights, watch whales in winter and see the midnight sun in summer.",
      photos: [
        ["4/42/Vartohytta_.jpg/1280px-Vartohytta_.jpg", "exterior", "Audun.johnsen · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Vartohytta_.jpg"],
        ["6/60/Aufenthaltsraum_im_Simplon-Hospiz_%28Schweiz%29.jpg/1280px-Aufenthaltsraum_im_Simplon-Hospiz_%28Schweiz%29.jpg", "living", "Olga Ernst · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aufenthaltsraum_im_Simplon-Hospiz_(Schweiz).jpg"],
        ["6/64/Deluxe_Room_-_Twin_beds.jpg/1280px-Deluxe_Room_-_Twin_beds.jpg", "bedroom", "Holidayinnklg · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Deluxe_Room_-_Twin_beds.jpg"],
        ["c/ca/Hamptons_Kitchen_Design_1.jpg/1280px-Hamptons_Kitchen_Design_1.jpg", "kitchen", "JessofWoodnCo · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hamptons_Kitchen_Design_1.jpg"],
        ["1/19/Bathroom_of_the_ANA_InterContinental_Appi_Kogen_Resort.jpg/1280px-Bathroom_of_the_ANA_InterContinental_Appi_Kogen_Resort.jpg", "bathroom", "掬茶 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bathroom_of_the_ANA_InterContinental_Appi_Kogen_Resort.jpg"],
        ["1/17/Aurora_borealis_substorm_at_Brosmetinden_Kval%C3%B8ya_Troms%C3%B8_by_Alshemal_Norway_%28September_2025%29.jpg/1280px-Aurora_borealis_substorm_at_Brosmetinden_Kval%C3%B8ya_Troms%C3%B8_by_Alshemal_Norway_%28September_2025%29.jpg", "view", "Alshemal Norway · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_borealis_substorm_at_Brosmetinden_Kval%C3%B8ya_Troms%C3%B8_by_Alshemal_Norway_(September_2025).jpg"],
        ["f/f3/Folded_aurora_borealis_substorm_surge_over_Rekvikskaret_pass_Kval%C3%B8ya_Troms%C3%B8_Norway_by_Alshemal_Norway_%28December_2026%29.jpg/1280px-Folded_aurora_borealis_substorm_surge_over_Rekvikskaret_pass_Kval%C3%B8ya_Troms%C3%B8_Norway_by_Alshemal_Norway_%28December_2026%29.jpg", "area", "Alshemal Norway · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Folded_aurora_borealis_substorm_surge_over_Rekvikskaret_pass_Kval%C3%B8ya_Troms%C3%B8_Norway_by_Alshemal_Norway_(December_2026).jpg"],
        ["2/29/Aurora_Borealis_%2824641937989%29.jpg/1280px-Aurora_Borealis_%2824641937989%29.jpg", "view", "Lenny K Photography from Sydney, Australia · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_Borealis_(24641937989).jpg"],
        ["7/7f/Rypdalsvatnan_eller_Fugldalsvatnan_53t634636.jpg/1280px-Rypdalsvatnan_eller_Fugldalsvatnan_53t634636.jpg", "activity", "Snurre86 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Rypdalsvatnan_eller_Fugldalsvatnan_53t634636.jpg"],
        ["0/0f/FORREST_CAVALE_2015_%28Unsplash%29.jpg/1280px-FORREST_CAVALE_2015_%28Unsplash%29.jpg", "view", "FORREST CAVALE forrestcavale · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:FORREST_CAVALE_2015_(Unsplash).jpg"]
      ] },
    { title: "Heritage Palace Rooms in Udaipur's City Palace", location: "Udaipur, Rajasthan", country: "India", category: "luxury",
      price: 34000, weekendPrice: 39100, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 24.5764, lng: 73.6835,
      amenities: ["wifi","ac","pool","breakfast","tv"],
      description: "Stay inside the City Palace complex, in rooms that once hosted royal guests. Courtyards, mirror work and balconies over Lake Pichola.",
      photos: [
        ["4/4a/City_palace_%28Udaipur%29.jpg/1280px-City_palace_%28Udaipur%29.jpg", "exterior", "Kshitiz Sikka · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:City_palace_(Udaipur).jpg"],
        ["b/bd/City_palace_%28in_Udaipur%29.jpg/1280px-City_palace_%28in_Udaipur%29.jpg", "exterior", "Kshitiz Sikka · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:City_palace_(in_Udaipur).jpg"],
        ["3/33/Drawing_room_of_the_Jai_Vilas_Mahal%2C_Gwalior.jpg/1280px-Drawing_room_of_the_Jai_Vilas_Mahal%2C_Gwalior.jpg", "living", "Deepak-nsk · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Drawing_room_of_the_Jai_Vilas_Mahal,_Gwalior.jpg"],
        ["9/9e/Canopy_bed_of_Khan_Pool_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg/1280px-Canopy_bed_of_Khan_Pool_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg", "bedroom", "Basile Morin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Canopy_bed_of_Khan_Pool_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg"],
        ["0/0c/Dining_Room_-_panoramio.jpg/1280px-Dining_Room_-_panoramio.jpg", "dining", "pomarius · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_Room_-_panoramio.jpg"],
        ["3/3d/Badkamer_ontwerp_met_nissen.jpg/1280px-Badkamer_ontwerp_met_nissen.jpg", "bathroom", "Robert Ulrich 66 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Badkamer_ontwerp_met_nissen.jpg"],
        ["a/ad/P%C3%B6rtschach_Hauptstrasse_161_P%C3%B6rtschacher_Hof_Swimming_Pool_21012016_0244.jpg/1280px-P%C3%B6rtschach_Hauptstrasse_161_P%C3%B6rtschacher_Hof_Swimming_Pool_21012016_0244.jpg", "pool", "Johann Jaritz · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:P%C3%B6rtschach_Hauptstrasse_161_P%C3%B6rtschacher_Hof_Swimming_Pool_21012016_0244.jpg"],
        ["c/cf/Udaipur-Lac_Pichola-Jag_Mandir-201311213.jpg/1280px-Udaipur-Lac_Pichola-Jag_Mandir-201311213.jpg", "view", "Daniel VILLAFRUELA · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Udaipur-Lac_Pichola-Jag_Mandir-201311213.jpg"],
        ["7/7a/Udaipur-Jagmandir-04-Picholasee-2018-gje.jpg/1280px-Udaipur-Jagmandir-04-Picholasee-2018-gje.jpg", "view", "Gerd Eichmann · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Udaipur-Jagmandir-04-Picholasee-2018-gje.jpg"],
        ["3/3b/Udaipur_2.jpg/1280px-Udaipur_2.jpg", "area", "Ganesh Mohan T · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Udaipur_2.jpg"]
      ] },
    { title: "Lofoten Fisherman's Cabin with Aurora View", location: "Reine, Lofoten", country: "Norway", category: "lake",
      price: 24000, weekendPrice: 27600, guests: 4, bedrooms: 2, beds: 3, bathrooms: 1, lat: 67.933, lng: 13.089,
      amenities: ["wifi","kitchen","geyser","balcony"],
      description: "A red rorbu cabin on stilts over the sea in Reine, with sharp peaks all around. On clear winter nights the aurora lights up the bay.",
      photos: [
        ["6/6b/Sunrise_at_Reine%2C_Lofoten%2C_Norway.jpg/1280px-Sunrise_at_Reine%2C_Lofoten%2C_Norway.jpg", "exterior", "Christoph Strässler from Oberdorf BL, Schweiz · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sunrise_at_Reine,_Lofoten,_Norway.jpg"],
        ["1/19/Hochwurzenh%C3%BCtte8340.JPG/1280px-Hochwurzenh%C3%BCtte8340.JPG", "living", "Ewald Gabardi · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hochwurzenh%C3%BCtte8340.JPG"],
        ["c/c2/Inbal_Room_Photo.jpg/1280px-Inbal_Room_Photo.jpg", "bedroom", "Inbalhotel2020 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Inbal_Room_Photo.jpg"],
        ["0/0b/Cocina_en_M%C3%A9xico.jpg/1280px-Cocina_en_M%C3%A9xico.jpg", "kitchen", "Mirandars · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cocina_en_M%C3%A9xico.jpg"],
        ["a/a2/Hotel_Zero_1_%2814806845433%29.jpg/1280px-Hotel_Zero_1_%2814806845433%29.jpg", "bathroom", "Tony Webster from Portland, Oregon, United States · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Zero_1_(14806845433).jpg"],
        ["8/8b/Cabins_%28Unsplash%29.jpg/1280px-Cabins_%28Unsplash%29.jpg", "view", "Andreea Chidu achidu · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cabins_(Unsplash).jpg"],
        ["a/a1/Reine%2C_Lofoten%2C_Norway_-_40639849633.jpg/1280px-Reine%2C_Lofoten%2C_Norway_-_40639849633.jpg", "area", "Christoph Strässler · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Reine,_Lofoten,_Norway_-_40639849633.jpg"],
        ["f/f8/Nancy_Porcino_-_Northern_lights_at_Lofoten.jpg/1280px-Nancy_Porcino_-_Northern_lights_at_Lofoten.jpg", "view", "Nancyporcino · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nancy_Porcino_-_Northern_lights_at_Lofoten.jpg"],
        ["4/41/Moskenes_Olstinden_lub_2025-07-21_img02.jpg/1280px-Moskenes_Olstinden_lub_2025-07-21_img02.jpg", "area", "Lukas Beck · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Moskenes_Olstinden_lub_2025-07-21_img02.jpg"],
        ["b/b6/Reine_Gravdalsbukta_lub_2025-07-21_img01.jpg/1280px-Reine_Gravdalsbukta_lub_2025-07-21_img01.jpg", "area", "Lukas Beck · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Reine_Gravdalsbukta_lub_2025-07-21_img01.jpg"]
      ] },
    { title: "Pink City Palace Stay", location: "Jaipur, Rajasthan", country: "India", category: "luxury",
      price: 42000, weekendPrice: 48300, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 26.898, lng: 75.808,
      amenities: ["wifi","ac","pool","breakfast","tv","gym"],
      description: "A former royal residence in gardens of peacocks and fountains, ten minutes from the Hawa Mahal and the bazaars of the Pink City.",
      photos: [
        ["e/ef/Rambagh_Palace_hotel_Jaipur_lobby_courtyard.jpg/1280px-Rambagh_Palace_hotel_Jaipur_lobby_courtyard.jpg", "exterior", "Chainwit. · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Rambagh_Palace_hotel_Jaipur_lobby_courtyard.jpg"],
        ["1/17/Rambagh_Palace_Jaipur_courtyard%2C_July_2016.jpg/1280px-Rambagh_Palace_Jaipur_courtyard%2C_July_2016.jpg", "exterior", "Sunnya343 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Rambagh_Palace_Jaipur_courtyard,_July_2016.jpg"],
        ["c/c2/Drawing_room_with_mounted_tiger%2C_Jai_Vilas_Mahal%2C_Gwalior.jpg/1280px-Drawing_room_with_mounted_tiger%2C_Jai_Vilas_Mahal%2C_Gwalior.jpg", "living", "Deepak-nsk · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Drawing_room_with_mounted_tiger,_Jai_Vilas_Mahal,_Gwalior.jpg"],
        ["4/42/Canopy_bed_of_Amantaka_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg/1280px-Canopy_bed_of_Amantaka_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg", "bedroom", "Basile Morin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Canopy_bed_of_Amantaka_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg"],
        ["7/72/Dining_table_laid_at_Chatsworth_House.jpg/1280px-Dining_table_laid_at_Chatsworth_House.jpg", "dining", "Whiteghost.ink · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_table_laid_at_Chatsworth_House.jpg"],
        ["d/d3/Badkamer_met_schuin_dak.jpg/1280px-Badkamer_met_schuin_dak.jpg", "bathroom", "Robert Ulrich 66 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Badkamer_met_schuin_dak.jpg"],
        ["3/31/At_Wiki_Indaba_2023_194.jpg/1280px-At_Wiki_Indaba_2023_194.jpg", "pool", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Wiki_Indaba_2023_194.jpg"],
        ["1/17/Hawa_Mahal_the_beauty.jpg/1280px-Hawa_Mahal_the_beauty.jpg", "area", "Jupiterthescholar · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hawa_Mahal_the_beauty.jpg"],
        ["c/c9/Amer_fort11.jpg/1280px-Amer_fort11.jpg", "activity", "Shahriar Amin Fahim247 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Amer_fort11.jpg"],
        ["e/e8/Hawa_Mahal17.jpg/1280px-Hawa_Mahal17.jpg", "area", "Shahriar Amin Fahim247 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hawa_Mahal17.jpg"]
      ] },
    { title: "Abisko Aurora Lodge", location: "Abisko, Lapland", country: "Sweden", category: "mountain",
      price: 22000, weekendPrice: 25300, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 68.349, lng: 18.831,
      amenities: ["wifi","kitchen","geyser","breakfast"],
      description: "A timber lodge in Abisko, one of the best places on Earth to see the aurora thanks to its clear 'blue hole' sky. Ride the chairlift to the Aurora Sky Station.",
      photos: [
        ["4/4b/Aurora_dancing_in_the_Swedish_Lapland_sky.jpg/1280px-Aurora_dancing_in_the_Swedish_Lapland_sky.jpg", "exterior", "CangemiY · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_dancing_in_the_Swedish_Lapland_sky.jpg"],
        ["f/f4/Looking_down_on_the_dining_area_and_conversation_pit_%282046480306%29.jpg/1280px-Looking_down_on_the_dining_area_and_conversation_pit_%282046480306%29.jpg", "living", "Justin Hall from Culver City, USA · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Looking_down_on_the_dining_area_and_conversation_pit_(2046480306).jpg"],
        ["1/19/Nassauer_Hof_%28DerHexer%29_2013-02-27_43.jpg/1280px-Nassauer_Hof_%28DerHexer%29_2013-02-27_43.jpg", "bedroom", "Martin Rulsch, Wikimedia Commons · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nassauer_Hof_(DerHexer)_2013-02-27_43.jpg"],
        ["2/26/Hostel-garant-kitchen.jpg/1280px-Hostel-garant-kitchen.jpg", "kitchen", "Станислав Митяев · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hostel-garant-kitchen.jpg"],
        ["0/0f/The_Pacific_Suite_Bathroom_%286175829262%29.jpg/1280px-The_Pacific_Suite_Bathroom_%286175829262%29.jpg", "bathroom", "Pan Pacific · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Pacific_Suite_Bathroom_(6175829262).jpg"],
        ["6/68/Aurora_in_the_Swedish_Lapland_sky.jpg/1280px-Aurora_in_the_Swedish_Lapland_sky.jpg", "view", "CangemiY · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_in_the_Swedish_Lapland_sky.jpg"],
        ["8/81/Letonia.jpg/1280px-Letonia.jpg", "area", "Zneno · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Letonia.jpg"],
        ["7/71/Birch_forest_by_Tornetr%C3%A4sk_in_Kiruna%2C_Norrbottens_l%C3%A4n%2C_Sweden%2C_2022_June.jpg/1280px-Birch_forest_by_Tornetr%C3%A4sk_in_Kiruna%2C_Norrbottens_l%C3%A4n%2C_Sweden%2C_2022_June.jpg", "activity", "Ximonic (Simo Räsänen) · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Birch_forest_by_Tornetr%C3%A4sk_in_Kiruna,_Norrbottens_l%C3%A4n,_Sweden,_2022_June.jpg"],
        ["b/b0/Blick_%C3%B6ver_Abisko_nationalpark_med_Sl%C3%A5ttaj%C3%A5kka_och_Nuolja_i_bakgrunden.jpg/1280px-Blick_%C3%B6ver_Abisko_nationalpark_med_Sl%C3%A5ttaj%C3%A5kka_och_Nuolja_i_bakgrunden.jpg", "area", "Fjallvaxter.och.norrsken · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Blick_%C3%B6ver_Abisko_nationalpark_med_Sl%C3%A5ttaj%C3%A5kka_och_Nuolja_i_bakgrunden.jpg"],
        ["5/52/Aurora_borealis_%2821869626819%29.jpg/1280px-Aurora_borealis_%2821869626819%29.jpg", "view", "Tero Laakso from Hyvinkää, Finland · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_borealis_(21869626819).jpg"]
      ] },
    { title: "Samode Palace Haveli Suite", location: "Samode, Rajasthan", country: "India", category: "luxury",
      price: 26000, weekendPrice: 29900, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 27.226, lng: 75.79,
      amenities: ["wifi","ac","pool","breakfast"],
      description: "A 475-year-old palace in the Aravalli hills, famous for its painted Sheesh Mahal. Rooftop dinners, a hillside pool and quiet village lanes.",
      photos: [
        ["1/10/Samode_Palace_courtyard_arcades_-_panoramio.jpg/1280px-Samode_Palace_courtyard_arcades_-_panoramio.jpg", "exterior", "Walter Schärer · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Samode_Palace_courtyard_arcades_-_panoramio.jpg"],
        ["e/e4/Samode_Palace_main_entrance_stairs_-_panoramio.jpg/1280px-Samode_Palace_main_entrance_stairs_-_panoramio.jpg", "exterior", "Walter Schärer · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Samode_Palace_main_entrance_stairs_-_panoramio.jpg"],
        ["3/35/Gjirokast%C3%ABr_Skenduli-Haus_-_Wintergeschoss_1_Wohnzimmmer.jpg/1280px-Gjirokast%C3%ABr_Skenduli-Haus_-_Wintergeschoss_1_Wohnzimmmer.jpg", "living", "Wolfgang Sauber · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gjirokast%C3%ABr_Skenduli-Haus_-_Wintergeschoss_1_Wohnzimmmer.jpg"],
        ["b/b5/The_Suite_Room.jpg/1280px-The_Suite_Room.jpg", "bedroom", "The Down Town Hotel · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Suite_Room.jpg"],
        ["0/0b/Bawialnia_w_pa%C5%82acu_Lasot%C3%B3w.JPG/1280px-Bawialnia_w_pa%C5%82acu_Lasot%C3%B3w.JPG", "dining", "Małgorzata Armo · CC BY-SA 3.0 pl · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bawialnia_w_pa%C5%82acu_Lasot%C3%B3w.JPG"],
        ["3/31/Badkamer_klassiek.jpg/1280px-Badkamer_klassiek.jpg", "bathroom", "Robert Ulrich 66 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Badkamer_klassiek.jpg"],
        ["1/12/At_Wiki_Indaba_2023_183.jpg/1280px-At_Wiki_Indaba_2023_183.jpg", "pool", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Wiki_Indaba_2023_183.jpg"],
        ["f/f9/Canopy_bed_in_Samode_Palace_Hotel_suite_-_panoramio.jpg/1280px-Canopy_bed_in_Samode_Palace_Hotel_suite_-_panoramio.jpg", "view", "Walter Schärer · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Canopy_bed_in_Samode_Palace_Hotel_suite_-_panoramio.jpg"],
        ["c/ce/A_blissful_morning.jpg/1280px-A_blissful_morning.jpg", "view", "Tulja Korukonda · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:A_blissful_morning.jpg"],
        ["1/1f/Samode_Palace%27s_hotel_lounge_-_panoramio.jpg/1280px-Samode_Palace%27s_hotel_lounge_-_panoramio.jpg", "view", "Walter Schärer · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Samode_Palace%27s_hotel_lounge_-_panoramio.jpg"]
      ] },
    { title: "Kirkjufell Northern Lights Cottage", location: "Grundarfjörður", country: "Iceland", category: "countryside",
      price: 25000, weekendPrice: 28700, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 64.941, lng: -23.306,
      amenities: ["wifi","kitchen","geyser","parking"],
      description: "A cottage facing Kirkjufell, Iceland's most photographed mountain, with waterfalls in front. Watch the northern lights over the peak from the hot tub.",
      photos: [
        ["b/b8/Southland_log_home_by_lake_at_dusk.jpg/1280px-Southland_log_home_by_lake_at_dusk.jpg", "exterior", "Bertram8 · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Southland_log_home_by_lake_at_dusk.jpg"],
        ["e/e1/Dining_area%2C_conversaiton_pit_%282045685789%29.jpg/1280px-Dining_area%2C_conversaiton_pit_%282045685789%29.jpg", "living", "Justin Hall from Culver City, USA · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_area,_conversaiton_pit_(2045685789).jpg"],
        ["f/f5/Dila_Hotel%2C_Kad%C4%B1k%C3%B6y_%2820191210-IMG_20191210_175617%29.jpg/1280px-Dila_Hotel%2C_Kad%C4%B1k%C3%B6y_%2820191210-IMG_20191210_175617%29.jpg", "bedroom", "Matti Blume · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dila_Hotel,_Kad%C4%B1k%C3%B6y_(20191210-IMG_20191210_175617).jpg"],
        ["0/0b/Dsc_1236_Jpg_%28165474987%29.jpeg/1280px-Dsc_1236_Jpg_%28165474987%29.jpeg", "dining", "Ian Walsh · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dsc_1236_Jpg_(165474987).jpeg"],
        ["b/bc/Jagdschloss_Waldsee_Rosensuite_Badezimmer_01.jpg/1280px-Jagdschloss_Waldsee_Rosensuite_Badezimmer_01.jpg", "bathroom", "J.-H. Janßen · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jagdschloss_Waldsee_Rosensuite_Badezimmer_01.jpg"],
        ["7/78/Kirkjufell_6-2023.jpg/1280px-Kirkjufell_6-2023.jpg", "view", "Eric Kilby · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kirkjufell_6-2023.jpg"],
        ["f/f4/Kirkjufell_mountain_%28Unsplash%29.jpg/1280px-Kirkjufell_mountain_%28Unsplash%29.jpg", "view", "Ivars Krutainis krutainis · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kirkjufell_mountain_(Unsplash).jpg"],
        ["0/09/Kirkjufell_Mountain.jpg/1280px-Kirkjufell_Mountain.jpg", "view", "Anjali Kiggal · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kirkjufell_Mountain.jpg"],
        ["8/81/Aurora_borealis_%2821868630118%29.jpg/1280px-Aurora_borealis_%2821868630118%29.jpg", "view", "Tero Laakso from Hyvinkää, Finland · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aurora_borealis_(21868630118).jpg"],
        ["4/40/Arctic_Lights_%E2%80%93_Division-_North_%E2%80%93_Seed-_13_%2825718566681%29.jpg/1280px-Arctic_Lights_%E2%80%93_Division-_North_%E2%80%93_Seed-_13_%2825718566681%29.jpg", "view", "Coast Guard · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Arctic_Lights_%E2%80%93_Division-_North_%E2%80%93_Seed-_13_(25718566681).jpg"]
      ] },
    { title: "Red Sandstone Palace in Bikaner", location: "Bikaner, Rajasthan", country: "India", category: "luxury",
      price: 18000, weekendPrice: 20700, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 28.037, lng: 73.327,
      amenities: ["wifi","ac","breakfast","parking","tv","pool"],
      description: "A carved red-sandstone palace of the Bikaner Maharajas, with old billiard rooms and jharokha balconies. Visit Junagarh Fort and ride a camel into the Thar at sunset.",
      photos: [
        ["6/63/Laxmi_Niwas_Palace_hotel%2C_Bikaner%2C_Rajasthan.jpg/1280px-Laxmi_Niwas_Palace_hotel%2C_Bikaner%2C_Rajasthan.jpg", "exterior", "Kanad Sanyal · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Laxmi_Niwas_Palace_hotel,_Bikaner,_Rajasthan.jpg"],
        ["a/ae/Lalgardh_Palace_1.jpg/1280px-Lalgardh_Palace_1.jpg", "exterior", "MAKWANA CHIRANJIV · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lalgardh_Palace_1.jpg"],
        ["d/dd/Hotel_Riu_Garopa%2C_Sal%2C_Cape_Verde_Islands_%284334056593%29.jpg/1280px-Hotel_Riu_Garopa%2C_Sal%2C_Cape_Verde_Islands_%284334056593%29.jpg", "living", "IDS.photos from Tiverton, UK · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotel_Riu_Garopa,_Sal,_Cape_Verde_Islands_(4334056593).jpg"],
        ["e/ec/The_Lallgarh_Palace-A_Heritage_Hotel%2C_Bikaner%2C_Rajasthan%2C_India.jpg/1280px-The_Lallgarh_Palace-A_Heritage_Hotel%2C_Bikaner%2C_Rajasthan%2C_India.jpg", "bedroom", "Worldchoiceseo · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Lallgarh_Palace-A_Heritage_Hotel,_Bikaner,_Rajasthan,_India.jpg"],
        ["2/24/19DiningRmDiegoRGTO.JPG/1280px-19DiningRmDiegoRGTO.JPG", "dining", "AlejandroLinaresGarcia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:19DiningRmDiegoRGTO.JPG"],
        ["1/13/Badkamer_voorbeelden%2C_badmeubel_tot_de_grond.jpg/1280px-Badkamer_voorbeelden%2C_badmeubel_tot_de_grond.jpg", "bathroom", "Robert Ulrich 66 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Badkamer_voorbeelden,_badmeubel_tot_de_grond.jpg"],
        ["0/0c/At_Wiki_Indaba_2023_193.jpg/1280px-At_Wiki_Indaba_2023_193.jpg", "pool", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Wiki_Indaba_2023_193.jpg"],
        ["1/1d/Laxmi_Niwas_Palace_hotel_ornamented_courtyard_Bikaner_India_29Aug2006.jpg/1280px-Laxmi_Niwas_Palace_hotel_ornamented_courtyard_Bikaner_India_29Aug2006.jpg", "area", "Everhard van Eimeren · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Laxmi_Niwas_Palace_hotel_ornamented_courtyard_Bikaner_India_29Aug2006.jpg"],
        ["d/dd/Cour_d%27audience_publique_du_Palais_Karan_Mahal_%28Fort_de_Bikaner%2C_Inde%29_-_03.jpg/1280px-Cour_d%27audience_publique_du_Palais_Karan_Mahal_%28Fort_de_Bikaner%2C_Inde%29_-_03.jpg", "activity", "Thérèse Gaigé · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cour_d%27audience_publique_du_Palais_Karan_Mahal_(Fort_de_Bikaner,_Inde)_-_03.jpg"],
        ["9/98/Laxmi_niwas_palace.JPG/1280px-Laxmi_niwas_palace.JPG", "view", "Archan dave · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Laxmi_niwas_palace.JPG"]
      ] },
    { title: "Yellowknife Aurora Lodge on the Lake", location: "Yellowknife, Northwest Territories", country: "Canada", category: "lake",
      price: 19000, weekendPrice: 21900, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 62.454, lng: -114.3718,
      amenities: ["wifi","kitchen","geyser","breakfast"],
      description: "A log lodge on Great Slave Lake, where the aurora shows up more than 200 nights a year. Ice roads, dog sledding and warm teepees for watching the sky.",
      photos: [
        ["4/49/Down_to_Earth_Gallery%2C_Yellowknife%2C_NT.jpg/1280px-Down_to_Earth_Gallery%2C_Yellowknife%2C_NT.jpg", "exterior", "Daniel Case · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Down_to_Earth_Gallery,_Yellowknife,_NT.jpg"],
        ["0/00/Crown_Jewel_Vista.jpg/1280px-Crown_Jewel_Vista.jpg", "living", "Auntsusies · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Crown_Jewel_Vista.jpg"],
        ["6/60/Guatemala_Hotel_%2852633736890%29.jpg/1280px-Guatemala_Hotel_%2852633736890%29.jpg", "bedroom", "Chad Davis from Minneapolis, United States · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Guatemala_Hotel_(52633736890).jpg"],
        ["d/dd/Heatherlie_House_Dinning_Room.jpg/1280px-Heatherlie_House_Dinning_Room.jpg", "dining", "Q-conner · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Heatherlie_House_Dinning_Room.jpg"],
        ["e/e8/Bathroom_with_bathtube.jpg/1280px-Bathroom_with_bathtube.jpg", "bathroom", "Gürkan Sengün · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bathroom_with_bathtube.jpg"],
        ["3/3b/Camping_Under_the_Stars_and_Aurora_Borealis_-_Flickr_-_stevehfung.jpg/1280px-Camping_Under_the_Stars_and_Aurora_Borealis_-_Flickr_-_stevehfung.jpg", "view", "Steve FUNG · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Camping_Under_the_Stars_and_Aurora_Borealis_-_Flickr_-_stevehfung.jpg"],
        ["b/b7/Northern_Light_%40_Aurora_Village%2C_Yellowknife.jpg/1280px-Northern_Light_%40_Aurora_Village%2C_Yellowknife.jpg", "view", "GoToVan · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Northern_Light_@_Aurora_Village,_Yellowknife.jpg"],
        ["8/8c/Boats_in_Yellowknife_Bay_from_Old_Town.jpg/1280px-Boats_in_Yellowknife_Bay_from_Old_Town.jpg", "view", "Daniel Case · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Boats_in_Yellowknife_Bay_from_Old_Town.jpg"],
        ["0/01/Hay_River_beach_05.jpg/1280px-Hay_River_beach_05.jpg", "view", "CambridgeBayWeather · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hay_River_beach_05.jpg"],
        ["e/e4/PIXNIO-1094468-aurora_borealis.jpg/1280px-PIXNIO-1094468-aurora_borealis.jpg", "view", "Yuliya · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:PIXNIO-1094468-aurora_borealis.jpg"]
      ] },
    { title: "Neemrana Hill Fort Palace", location: "Neemrana, Rajasthan", country: "India", category: "luxury",
      price: 15500, weekendPrice: 17800, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 27.987, lng: 76.384,
      amenities: ["wifi","ac","pool","breakfast","parking"],
      description: "A 15th-century fort palace built down a hillside in fourteen levels, two hours from Delhi. Terraces, hanging gardens and a zip line over the walls.",
      photos: [
        ["a/a3/Neemrana_Fort_Inside.jpg/1280px-Neemrana_Fort_Inside.jpg", "exterior", "Kavinash25 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Neemrana_Fort_Inside.jpg"],
        ["0/0c/Neemrana_Fort2.jpg/1280px-Neemrana_Fort2.jpg", "exterior", "Archit Ratan · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Neemrana_Fort2.jpg"],
        ["6/6a/Manila_Hotel_Lobby_Lounge.jpg/1280px-Manila_Hotel_Lobby_Lounge.jpg", "living", "Richmond Chi · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Manila_Hotel_Lobby_Lounge.jpg"],
        ["7/74/Levant_Room.jpg/1280px-Levant_Room.jpg", "bedroom", "Krasotel · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Levant_Room.jpg"],
        ["6/66/Floors-6_%2827958408862%29.jpg/1280px-Floors-6_%2827958408862%29.jpg", "dining", "Lee Hoffman · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Floors-6_(27958408862).jpg"],
        ["8/8e/Badkamerideeen.jpg/1280px-Badkamerideeen.jpg", "bathroom", "Robert Ulrich 66 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Badkamerideeen.jpg"],
        ["9/98/Neemrana_Fort_Palace_pool.jpg/1280px-Neemrana_Fort_Palace_pool.jpg", "pool", "RunningToddler · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Neemrana_Fort_Palace_pool.jpg"],
        ["a/a9/Neemrana_fort.jpg/1280px-Neemrana_fort.jpg", "area", "Archit Ratan · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Neemrana_fort.jpg"],
        ["8/84/Sagar%28Pond%29_At_Cenotaph_of_Musi_Maharani%2C_Alwar.jpg/1280px-Sagar%28Pond%29_At_Cenotaph_of_Musi_Maharani%2C_Alwar.jpg", "activity", "Adityavijayavargia · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sagar(Pond)_At_Cenotaph_of_Musi_Maharani,_Alwar.jpg"],
        ["a/a8/Neemrana_Fort_and_the_Palace_Hotel.jpg/1280px-Neemrana_Fort_and_the_Palace_Hotel.jpg", "view", "Abhinav Swara from Gurgaon, India · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Neemrana_Fort_and_the_Palace_Hotel.jpg"]
      ] },
    { title: "Fairbanks Aurora Cabin with Hot Springs", location: "Fairbanks, Alaska", country: "United States", category: "countryside",
      price: 20000, weekendPrice: 23000, guests: 4, bedrooms: 2, beds: 3, bathrooms: 1, lat: 64.8378, lng: -147.7164,
      amenities: ["wifi","kitchen","geyser","parking"],
      description: "A cosy cabin in the boreal forest outside Fairbanks. Soak in the Chena hot springs under the aurora and visit the ice museum.",
      photos: [
        ["8/8e/Chena_Hot_Springs%2C_Alaska_ENBLA11.jpg/1280px-Chena_Hot_Springs%2C_Alaska_ENBLA11.jpg", "exterior", "Enrico Blasutto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chena_Hot_Springs,_Alaska_ENBLA11.jpg"],
        ["5/5a/Gfp-family-room.jpg/1280px-Gfp-family-room.jpg", "living", "Yinan Chen · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gfp-family-room.jpg"],
        ["4/41/Oyo_Hotel_Interior.jpg/1280px-Oyo_Hotel_Interior.jpg", "bedroom", "Microrao · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Oyo_Hotel_Interior.jpg"],
        ["5/51/La_salle_%C3%A0_manger_de_l%27h%C3%B4tel_Guimard.jpg/1280px-La_salle_%C3%A0_manger_de_l%27h%C3%B4tel_Guimard.jpg", "dining", "User:Antholor · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:La_salle_%C3%A0_manger_de_l%27h%C3%B4tel_Guimard.jpg"],
        ["3/30/Beijing_2012_%288208567825%29.jpg/1280px-Beijing_2012_%288208567825%29.jpg", "bathroom", "Marko Kudjerski from Toronto, Canada · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Beijing_2012_(8208567825).jpg"],
        ["d/dd/Chena_Hot_Springs%2C_Alaska_ENBLA07.jpg/1280px-Chena_Hot_Springs%2C_Alaska_ENBLA07.jpg", "activity", "Enrico Blasutto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chena_Hot_Springs,_Alaska_ENBLA07.jpg"],
        ["1/1e/Chena_Hot_Springs%2C_Alaska_ENBLA05.jpg/1280px-Chena_Hot_Springs%2C_Alaska_ENBLA05.jpg", "activity", "Enrico Blasutto · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Chena_Hot_Springs,_Alaska_ENBLA05.jpg"],
        ["6/62/Auroras_2_-_panoramio.jpg/1280px-Auroras_2_-_panoramio.jpg", "view", "jansku136 · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Auroras_2_-_panoramio.jpg"],
        ["1/14/Auroras_5_-_panoramio.jpg/1280px-Auroras_5_-_panoramio.jpg", "view", "jansku136 · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Auroras_5_-_panoramio.jpg"],
        ["7/7d/Ken_Cheung_2017_%28Unsplash%29.jpg/1280px-Ken_Cheung_2017_%28Unsplash%29.jpg", "view", "Ken Cheung kencheungphoto · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ken_Cheung_2017_(Unsplash).jpg"]
      ] },
    { title: "Haveli Room inside Jaisalmer Fort", location: "Jaisalmer, Rajasthan", country: "India", category: "luxury",
      price: 9500, weekendPrice: 10900, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 26.9124, lng: 70.9124,
      amenities: ["wifi","ac","breakfast","geyser","pool"],
      description: "Sleep inside the living golden fort of Jaisalmer, in a carved sandstone haveli. Rooftop views over the desert city and camel safaris to the Sam dunes.",
      photos: [
        ["8/8c/Jaisalmer_Fort_1.jpg/1280px-Jaisalmer_Fort_1.jpg", "exterior", "Sanyamgoyal007 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jaisalmer_Fort_1.jpg"],
        ["d/d4/Jaisalmer-Citadel-09-Mah%C3%A2r%C3%A2wal_Palace-20131010.jpg/1280px-Jaisalmer-Citadel-09-Mah%C3%A2r%C3%A2wal_Palace-20131010.jpg", "exterior", "Daniel VILLAFRUELA. · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jaisalmer-Citadel-09-Mah%C3%A2r%C3%A2wal_Palace-20131010.jpg"],
        ["6/63/KNOUPM.jpg/1280px-KNOUPM.jpg", "living", "Kirgyt12 · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:KNOUPM.jpg"],
        ["4/4c/Tower_premium.jpg/1280px-Tower_premium.jpg", "bedroom", "BTLVEC · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tower_premium.jpg"],
        ["5/50/Dining_Room_with_radiator_-_Flickr_-_gailhampshire.jpg/1280px-Dining_Room_with_radiator_-_Flickr_-_gailhampshire.jpg", "dining", "gailhampshire from Cradley, Malvern, U.K · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_Room_with_radiator_-_Flickr_-_gailhampshire.jpg"],
        ["2/2c/Badkamervoorbeeld_badkamer_in_boerderij.jpg/1280px-Badkamervoorbeeld_badkamer_in_boerderij.jpg", "bathroom", "Robert Ulrich 66 · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Badkamervoorbeeld_badkamer_in_boerderij.jpg"],
        ["e/ef/Swimming_pool_and_main_building_of_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg/1280px-Swimming_pool_and_main_building_of_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg", "pool", "Basile Morin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Swimming_pool_and_main_building_of_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg"],
        ["e/e3/Jaisalmer-29-Balkon-2018-gje.jpg/1280px-Jaisalmer-29-Balkon-2018-gje.jpg", "area", "Gerd Eichmann · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jaisalmer-29-Balkon-2018-gje.jpg"],
        ["5/54/Dunes%2C_D%C3%A9sert_du_Thar.jpg/1280px-Dunes%2C_D%C3%A9sert_du_Thar.jpg", "activity", "Clément Bardot · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dunes,_D%C3%A9sert_du_Thar.jpg"],
        ["c/c0/Jaisalmer_Fort_Palace_Museum-2-Marble_throne_-20131010.jpg/1280px-Jaisalmer_Fort_Palace_Museum-2-Marble_throne_-20131010.jpg", "view", "Daniel VILLAFRUELA · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Jaisalmer_Fort_Palace_Museum-2-Marble_throne_-20131010.jpg"]
      ] },
    { title: "Fairy-Tale Castle View Chalet", location: "Schwangau, Bavaria", country: "Germany", category: "mountain",
      price: 21000, weekendPrice: 24100, guests: 4, bedrooms: 2, beds: 2, bathrooms: 1, lat: 47.5576, lng: 10.7498,
      amenities: ["wifi","kitchen","balcony","parking","geyser"],
      description: "A wooden chalet in Schwangau with Neuschwanstein Castle on the hill above. Walk to Marienbrücke, swim in the Alpsee and cycle around the lakes.",
      photos: [
        ["1/10/Snowy_Chalet_%2826367256047%29.jpg/1280px-Snowy_Chalet_%2826367256047%29.jpg", "exterior", "salomon10 from Germany · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Snowy_Chalet_(26367256047).jpg"],
        ["5/53/Bettelwurfh%C3%BCtte_%28DSC02414%29.jpg/1280px-Bettelwurfh%C3%BCtte_%28DSC02414%29.jpg", "living", "Simon Legner (User:simon04) · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bettelwurfh%C3%BCtte_(DSC02414).jpg"],
        ["a/a5/Bedroom_twin_beds.jpg/1280px-Bedroom_twin_beds.jpg", "bedroom", "IFERREIRO · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bedroom_twin_beds.jpg"],
        ["e/e6/Exclusive_Kitchen_Design.jpg/1280px-Exclusive_Kitchen_Design.jpg", "kitchen", "Architect Rahat Chowdhury · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Exclusive_Kitchen_Design.jpg"],
        ["7/79/Neuschwanstein_Castle_06.jpg/1280px-Neuschwanstein_Castle_06.jpg", "view", "Llez · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Neuschwanstein_Castle_06.jpg"],
        ["8/8c/Alpsee_and_Schloss_Neuschwanstein.jpg/1280px-Alpsee_and_Schloss_Neuschwanstein.jpg", "activity", "Christoph Strässler · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Alpsee_and_Schloss_Neuschwanstein.jpg"],
        ["7/75/Schloss_Neuschwanstein_%2836_mm%29.jpg/1280px-Schloss_Neuschwanstein_%2836_mm%29.jpg", "view", "AuHaidhausen · CC BY 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Schloss_Neuschwanstein_(36_mm).jpg"],
        ["9/9b/Alpsee_-_Bavaria.jpg/1280px-Alpsee_-_Bavaria.jpg", "activity", "Christoph Strässler · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Alpsee_-_Bavaria.jpg"],
        ["b/ba/Alpsee_and_Schloss_Neuschwanstein1.jpg/1280px-Alpsee_and_Schloss_Neuschwanstein1.jpg", "activity", "Christoph Strässler · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Alpsee_and_Schloss_Neuschwanstein1.jpg"],
        ["8/8d/Sunset_in_Schwangau.jpg/1280px-Sunset_in_Schwangau.jpg", "area", "Christoph Strässler · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Sunset_in_Schwangau.jpg"]
      ] },
    { title: "Mysore Palace-View Heritage Suite", location: "Mysuru, Karnataka", country: "India", category: "luxury",
      price: 21000, weekendPrice: 24100, guests: 3, bedrooms: 1, beds: 2, bathrooms: 1, lat: 12.2958, lng: 76.6394,
      amenities: ["wifi","ac","pool","breakfast","tv"],
      description: "A white neoclassical palace built for the Maharaja's European guests, on a hill above Mysuru. See Mysore Palace lit by 97,000 bulbs on Sunday evenings.",
      photos: [
        ["b/be/Lalit_Mahal_2789.jpg/1280px-Lalit_Mahal_2789.jpg", "exterior", "Basavaraj M · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lalit_Mahal_2789.jpg"],
        ["4/4a/Lalith_Mahal_Mysore4.JPG/1280px-Lalith_Mahal_Mysore4.JPG", "exterior", "Chitra sivakumar · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lalith_Mahal_Mysore4.JPG"],
        ["f/fb/Interior_casa_otilia_galindo%2C_jpg.jpg/1280px-Interior_casa_otilia_galindo%2C_jpg.jpg", "living", "Andres felipe ortiz · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Interior_casa_otilia_galindo,_jpg.jpg"],
        ["4/4c/Tower_premium_king_room.jpg/1280px-Tower_premium_king_room.jpg", "bedroom", "BTLVEC · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tower_premium_king_room.jpg"],
        ["6/61/Lalitha_Mahal_Palace_Conference_Hall.jpg/1280px-Lalitha_Mahal_Palace_Conference_Hall.jpg", "dining", "DeepanjanGhosh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lalitha_Mahal_Palace_Conference_Hall.jpg"],
        ["4/42/Copper_Point_Resort_Standard_Guest_Room_%289611584264%29.jpg/1280px-Copper_Point_Resort_Standard_Guest_Room_%289611584264%29.jpg", "bathroom", "CK Golf from Vancouver, Canada · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Copper_Point_Resort_Standard_Guest_Room_(9611584264).jpg"],
        ["7/73/Swimming_pool_and_terrasse_of_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg/1280px-Swimming_pool_and_terrasse_of_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg", "pool", "Basile Morin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Swimming_pool_and_terrasse_of_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg"],
        ["d/d1/Mysore_palace%21_%2848722109636%29.jpg/1280px-Mysore_palace%21_%2848722109636%29.jpg", "area", "lensnmatter · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mysore_palace!_(48722109636).jpg"],
        ["5/50/Lalith_Mahal_Mysore3.JPG/1280px-Lalith_Mahal_Mysore3.JPG", "view", "Chitra sivakumar · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Lalith_Mahal_Mysore3.JPG"],
        ["d/db/Mysore_-_Chamundeshwari_Temple_2.jpg/1280px-Mysore_-_Chamundeshwari_Temple_2.jpg", "view", "Venkygrams · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Mysore_-_Chamundeshwari_Temple_2.jpg"]
      ] },
    { title: "Irish Castle Estate by the Lake", location: "County Clare", country: "Ireland", category: "luxury",
      price: 52000, weekendPrice: 59800, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 52.783, lng: -8.907,
      amenities: ["wifi","breakfast","gym","parking","tv","pool"],
      description: "A 16th-century castle estate on a lake in the west of Ireland, with walled gardens, falconry and a golf course. The Cliffs of Moher are an hour away.",
      photos: [
        ["a/ad/Dromoland_-_Castle_-_View_to_Northwest_-_geograph.org.uk_-_3040104.jpg/1280px-Dromoland_-_Castle_-_View_to_Northwest_-_geograph.org.uk_-_3040104.jpg", "exterior", "Joseph Mischyshyn · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dromoland_-_Castle_-_View_to_Northwest_-_geograph.org.uk_-_3040104.jpg"],
        ["3/33/Dromoland_Castle_Grounds_-_Castle_-_NW_Side_-_geograph.org.uk_-_3113511.jpg/1280px-Dromoland_Castle_Grounds_-_Castle_-_NW_Side_-_geograph.org.uk_-_3113511.jpg", "exterior", "Suzanne Mischyshyn · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dromoland_Castle_Grounds_-_Castle_-_NW_Side_-_geograph.org.uk_-_3113511.jpg"],
        ["d/d3/Hadjigeorgakis_Kornesios_Cypriot_Mansion_living_room_in_Nicosia_Republic_of_Cyprus.jpg/1280px-Hadjigeorgakis_Kornesios_Cypriot_Mansion_living_room_in_Nicosia_Republic_of_Cyprus.jpg", "living", "AncientNicosia · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hadjigeorgakis_Kornesios_Cypriot_Mansion_living_room_in_Nicosia_Republic_of_Cyprus.jpg"],
        ["e/ed/Dromoland_bedroom.jpg/1280px-Dromoland_bedroom.jpg", "bedroom", "Jlahorn · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dromoland_bedroom.jpg"],
        ["b/b3/Gfp-private-dining-room.jpg/1280px-Gfp-private-dining-room.jpg", "dining", "Yinan Chen · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gfp-private-dining-room.jpg"],
        ["5/55/Bathroom_Design_my_Maya.jpg/1280px-Bathroom_Design_my_Maya.jpg", "bathroom", "Maya Kaizer · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bathroom_Design_my_Maya.jpg"],
        ["c/c7/Hotelpool_am_Mittelmeer.jpg/1280px-Hotelpool_am_Mittelmeer.jpg", "pool", "DEspel · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hotelpool_am_Mittelmeer.jpg"],
        ["2/28/Tenis_dhe_rrjeta.jpg/1280px-Tenis_dhe_rrjeta.jpg", "activity", "Fisnik Ramdani 01 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Tenis_dhe_rrjeta.jpg"],
        ["1/19/Cliffs_of_Moher_%2832270513577%29.jpg/1280px-Cliffs_of_Moher_%2832270513577%29.jpg", "activity", "Bernd Thaller from Graz, Austria · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Cliffs_of_Moher_(32270513577).jpg"],
        ["9/9e/Ireland_Cliffs_of_Moher_BW_2025-09-11_14-27-07.jpg/1280px-Ireland_Cliffs_of_Moher_BW_2025-09-11_14-27-07.jpg", "activity", "Berthold Werner · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ireland_Cliffs_of_Moher_BW_2025-09-11_14-27-07.jpg"]
      ] },
    { title: "Nizam's Palace Suite in Hyderabad", location: "Hyderabad, Telangana", country: "India", category: "luxury",
      price: 55000, weekendPrice: 63200, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 17.331, lng: 78.467,
      amenities: ["wifi","ac","pool","breakfast","tv","gym","security"],
      description: "A palace of the Nizams on a hilltop 2,000 feet above sea level, looking over Hyderabad, with Venetian chandeliers, a 101-seat dining table and a library of rare books.",
      photos: [
        ["c/cb/Twilight_Indian_Palace_%2849525748402%29.jpg/1280px-Twilight_Indian_Palace_%2849525748402%29.jpg", "exterior", "Sanshiro KUBOTA from London, UK · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Twilight_Indian_Palace_(49525748402).jpg"],
        ["e/e8/Taj_Falaknuma_Gatehouse.jpg/1280px-Taj_Falaknuma_Gatehouse.jpg", "exterior", "Tijl Vercaemer · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Taj_Falaknuma_Gatehouse.jpg"],
        ["d/d8/Living_Room.JPG/1280px-Living_Room.JPG", "living", "Chakzon · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Living_Room.JPG"],
        ["2/24/Smoking_room_%289921527734%29.jpg/1280px-Smoking_room_%289921527734%29.jpg", "bedroom", "Tijl Vercaemer from Gent, Flanders (Belgium) · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Smoking_room_(9921527734).jpg"],
        ["d/df/Gfp-dining-room.jpg/1280px-Gfp-dining-room.jpg", "dining", "Yinan Chen · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gfp-dining-room.jpg"],
        ["c/c0/Bathroom_%283032058580%29.jpg/1280px-Bathroom_%283032058580%29.jpg", "bathroom", "Matt @ PEK from Taipei, Taiwan · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bathroom_(3032058580).jpg"],
        ["b/b0/Swimming_pool_of_Khan_Pool_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg/1280px-Swimming_pool_of_Khan_Pool_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg", "pool", "Basile Morin · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Swimming_pool_of_Khan_Pool_Suite_in_Amantaka_luxury_Resort_%26_Hotel_in_Luang_Prabang_Laos.jpg"],
        ["3/3e/Charminar_at_Hyderabad_Telangana_India.jpg/1280px-Charminar_at_Hyderabad_Telangana_India.jpg", "area", "Kavali Chandrakanth KCK · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Charminar_at_Hyderabad_Telangana_India.jpg"],
        ["b/ba/FalakNuma_DiningTable.jpg/1280px-FalakNuma_DiningTable.jpg", "view", "Tijl Vercaemer · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:FalakNuma_DiningTable.jpg"],
        ["1/1e/Bala_Hissar_Darwaza_in_Golconda_Fort.jpg/1280px-Bala_Hissar_Darwaza_in_Golconda_Fort.jpg", "activity", "iMahesh · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bala_Hissar_Darwaza_in_Golconda_Fort.jpg"]
      ] },
    { title: "Bavarian Alpine Castle Hotel", location: "Krün, Bavaria", country: "Germany", category: "luxury",
      price: 46000, weekendPrice: 52900, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 47.461, lng: 11.191,
      amenities: ["wifi","pool","gym","breakfast","parking"],
      description: "A castle hotel in a hidden Alpine valley below the Wetterstein mountains, with spa pools, concerts and long hikes from the door.",
      photos: [
        ["c/c0/Schloss_Elmau_Hotel.jpg/1280px-Schloss_Elmau_Hotel.jpg", "exterior", "Stefano Vigorelli · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Schloss_Elmau_Hotel.jpg"],
        ["8/83/Schloss_Elmau_in_spring.JPG/1280px-Schloss_Elmau_in_spring.JPG", "exterior", "Bertie79 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Schloss_Elmau_in_spring.JPG"],
        ["f/fd/Monte_Carlo_%2893922983%29.jpg/1280px-Monte_Carlo_%2893922983%29.jpg", "living", "Herry Lawford from Stockbridge, UK · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Monte_Carlo_(93922983).jpg"],
        ["5/58/Wedding_Suite.jpg/1280px-Wedding_Suite.jpg", "bedroom", "Indushotel · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Wedding_Suite.jpg"],
        ["7/76/Ruth_Paine_Breakfast_Nook.JPG/1280px-Ruth_Paine_Breakfast_Nook.JPG", "dining", "Timcdfw · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ruth_Paine_Breakfast_Nook.JPG"],
        ["c/cf/HK_CSW_Greenview_Villa_%E7%B6%A0%E6%82%A0%E9%9B%85%E8%8B%91_Showflat_%E7%A4%BA%E4%BD%8D_Tower_2_Unit_E_bathroom_20-Jan-2013.jpg/1280px-HK_CSW_Greenview_Villa_%E7%B6%A0%E6%82%A0%E9%9B%85%E8%8B%91_Showflat_%E7%A4%BA%E4%BD%8D_Tower_2_Unit_E_bathroom_20-Jan-2013.jpg", "bathroom", "Heanailee · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:HK_CSW_Greenview_Villa_%E7%B6%A0%E6%82%A0%E9%9B%85%E8%8B%91_Showflat_%E7%A4%BA%E4%BD%8D_Tower_2_Unit_E_bathroom_20-Jan-2013.jpg"],
        ["3/3b/Schloss_Elmau_Resort.jpg/1280px-Schloss_Elmau_Resort.jpg", "pool", "Stefano Vigorelli · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Schloss_Elmau_Resort.jpg"],
        ["2/2b/Harry_B._Anderson_Tennis_Center_-_Tennis_Courts_16-18.jpg/1280px-Harry_B._Anderson_Tennis_Center_-_Tennis_Courts_16-18.jpg", "activity", "GA Kevin · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Harry_B._Anderson_Tennis_Center_-_Tennis_Courts_16-18.jpg"],
        ["d/dd/Austieg_Kramer_Felsenkanzel.jpg/1280px-Austieg_Kramer_Felsenkanzel.jpg", "view", "Pixelwuwu · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Austieg_Kramer_Felsenkanzel.jpg"],
        ["f/f2/Wetterstein_-_Flickr_-_DaOpfer.jpg/1280px-Wetterstein_-_Flickr_-_DaOpfer.jpg", "view", "Andreas Kretschmer · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Wetterstein_-_Flickr_-_DaOpfer.jpg"]
      ] },
    { title: "Kumbhalgarh Fort Retreat", location: "Kumbhalgarh, Rajasthan", country: "India", category: "countryside",
      price: 12000, weekendPrice: 13800, guests: 4, bedrooms: 2, beds: 2, bathrooms: 2, lat: 25.148, lng: 73.587,
      amenities: ["wifi","ac","pool","breakfast","parking"],
      description: "A heritage retreat below Kumbhalgarh Fort, whose 36 km wall is the second longest in the world. Leopard safaris, the light show and quiet Aravalli hills.",
      photos: [
        ["9/93/Hoa_Co_Villa.jpg/1280px-Hoa_Co_Villa.jpg", "exterior", "Lê Huỳnh Bộ · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Hoa_Co_Villa.jpg"],
        ["f/f4/Holiday_Accomodation_in_Atenas_Costa_Rica.JPG/1280px-Holiday_Accomodation_in_Atenas_Costa_Rica.JPG", "living", "Hacienda La Jacaranda · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Holiday_Accomodation_in_Atenas_Costa_Rica.JPG"],
        ["a/a7/13-02-27-wiesbaden-nassauer-hof-by-RalfR-021.jpg/1280px-13-02-27-wiesbaden-nassauer-hof-by-RalfR-021.jpg", "bedroom", "Ralf Roletschek · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:13-02-27-wiesbaden-nassauer-hof-by-RalfR-021.jpg"],
        ["4/4d/Dining_room_in_lodge.jpg/1280px-Dining_room_in_lodge.jpg", "dining", "Kimmyfari · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Dining_room_in_lodge.jpg"],
        ["4/47/Bali_Hyatt_%283031218717%29.jpg/1280px-Bali_Hyatt_%283031218717%29.jpg", "bathroom", "Matt @ PEK from Taipei, Taiwan · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bali_Hyatt_(3031218717).jpg"],
        ["f/f0/The_Pench_International.jpg/1280px-The_Pench_International.jpg", "pool", "Penchinternational · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:The_Pench_International.jpg"],
        ["5/57/Kumbhalgarh_Fort_0063.jpg/1280px-Kumbhalgarh_Fort_0063.jpg", "view", "Kartikr.naturephotography · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kumbhalgarh_Fort_0063.jpg"],
        ["f/f1/Kumbalgarh_fort_udaipur.jpg/1280px-Kumbalgarh_fort_udaipur.jpg", "view", "Shivani28g · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Kumbalgarh_fort_udaipur.jpg"],
        ["b/b9/Ranakpur_mandir.jpg/1280px-Ranakpur_mandir.jpg", "activity", "Meena choudhary · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ranakpur_mandir.jpg"],
        ["3/38/KUMBHALGARH_BIRTH_PLACE_OF_RANA_PRATAP.jpg/1280px-KUMBHALGARH_BIRTH_PLACE_OF_RANA_PRATAP.jpg", "view", "Sailinghermit · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:KUMBHALGARH_BIRTH_PLACE_OF_RANA_PRATAP.jpg"]
      ] },
    { title: "French Château in Beaujolais", location: "Bagnols, Beaujolais", country: "France", category: "luxury",
      price: 39000, weekendPrice: 44900, guests: 2, bedrooms: 1, beds: 1, bathrooms: 1, lat: 45.915, lng: 4.606,
      amenities: ["wifi","pool","breakfast","parking"],
      description: "A 13th-century golden-stone château among the Beaujolais vineyards, with a moat, a medieval kitchen and wine tastings in the cellar.",
      photos: [
        ["1/15/Bagnols_Ch%C3%A2teau_de_Bagnols%2C_69_France.jpg/1280px-Bagnols_Ch%C3%A2teau_de_Bagnols%2C_69_France.jpg", "exterior", "René Boncompain · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bagnols_Ch%C3%A2teau_de_Bagnols,_69_France.jpg"],
        ["f/fe/Ch%C3%A2teau_Bagnols_-_Bagnols_%28FR69%29_-_2026-03-06_-_4.jpg/1280px-Ch%C3%A2teau_Bagnols_-_Bagnols_%28FR69%29_-_2026-03-06_-_4.jpg", "exterior", "Chabe01 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ch%C3%A2teau_Bagnols_-_Bagnols_(FR69)_-_2026-03-06_-_4.jpg"],
        ["f/f4/B%C3%A9atrice-von-Wattenwyl-Haus_-_Saal_8.jpg/1280px-B%C3%A9atrice-von-Wattenwyl-Haus_-_Saal_8.jpg", "living", "Sandstein · CC BY 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:B%C3%A9atrice-von-Wattenwyl-Haus_-_Saal_8.jpg"],
        ["0/0e/HABITACION_JIJUEPUERCA_MARZO_2022.jpg/1280px-HABITACION_JIJUEPUERCA_MARZO_2022.jpg", "bedroom", "HOTELSANTANDERALEMAN · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:HABITACION_JIJUEPUERCA_MARZO_2022.jpg"],
        ["1/19/Gotland-Bunge_Museum_Hof_19.Jhdt._03.jpg/1280px-Gotland-Bunge_Museum_Hof_19.Jhdt._03.jpg", "dining", "Wolfgang Sauber · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Gotland-Bunge_Museum_Hof_19.Jhdt._03.jpg"],
        ["2/27/Nana_Hotel%2C_Bangkok_%2837781390446%29.jpg/1280px-Nana_Hotel%2C_Bangkok_%2837781390446%29.jpg", "pool", "Blemished Paradise · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Nana_Hotel,_Bangkok_(37781390446).jpg"],
        ["5/5f/Harry_B._Anderson_Tennis_Center_-_Tennis_Courts_13-15.jpg/1280px-Harry_B._Anderson_Tennis_Center_-_Tennis_Courts_13-15.jpg", "activity", "GA Kevin · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Harry_B._Anderson_Tennis_Center_-_Tennis_Courts_13-15.jpg"],
        ["8/85/Ch%C3%A2teau_Bagnols_-_Bagnols_%28FR69%29_-_2026-03-06_-_1.jpg/1280px-Ch%C3%A2teau_Bagnols_-_Bagnols_%28FR69%29_-_2026-03-06_-_1.jpg", "view", "Chabe01 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ch%C3%A2teau_Bagnols_-_Bagnols_(FR69)_-_2026-03-06_-_1.jpg"],
        ["c/ce/Vue_de_Thel.jpg/1280px-Vue_de_Thel.jpg", "view", "Camster · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Vue_de_Thel.jpg"],
        ["c/c1/Ch%C3%A2teau_Bagnols_-_Bagnols_%28FR69%29_-_2026-03-06_-_10.jpg/1280px-Ch%C3%A2teau_Bagnols_-_Bagnols_%28FR69%29_-_2026-03-06_-_10.jpg", "view", "Chabe01 · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Ch%C3%A2teau_Bagnols_-_Bagnols_(FR69)_-_2026-03-06_-_10.jpg"]
      ] }
];

// Older sample listings (init/galleries.js) with fewer than 7 photos: [seed cover photo id, photos to add]
const TOP_UPS = [
    ["photo-1501785888041-af3ef285b470", [
        ["7/72/At_Wiki_Indaba_2024_145.jpg/1280px-At_Wiki_Indaba_2024_145.jpg", "bedroom", "Photograph by Mike Peel (www.mikepeel.net). · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:At_Wiki_Indaba_2024_145.jpg"],
        ["2/2d/MelvL_P8280484_%285169826884%29.jpg/1280px-MelvL_P8280484_%285169826884%29.jpg", "bedroom", "Melv_L - MACASR · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:MelvL_P8280484_(5169826884).jpg"]
    ]],
    ["photo-1602088113235-229c19758e9f", [
        ["b/bf/English_Limestone_Cottage_with_Garden_in_full_bloom_%289712161832%29.jpg/1280px-English_Limestone_Cottage_with_Garden_in_full_bloom_%289712161832%29.jpg", "exterior", "F. D. Richards from Clinton, MI · CC BY-SA 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:English_Limestone_Cottage_with_Garden_in_full_bloom_(9712161832).jpg"],
        ["f/f6/H%C3%B4tel_Ibis_d%27Erevan_-_chambre.JPG/1280px-H%C3%B4tel_Ibis_d%27Erevan_-_chambre.JPG", "bedroom", "Benoît Prieur · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:H%C3%B4tel_Ibis_d%27Erevan_-_chambre.JPG"],
        ["a/ad/Millgreen_Cottage%2C_Well_Road%2C_Moffat.jpg/1280px-Millgreen_Cottage%2C_Well_Road%2C_Moffat.jpg", "exterior", "Victuallers · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Millgreen_Cottage,_Well_Road,_Moffat.jpg"]
    ]],
    ["photo-1533619239233-6280475a633a", [
        ["2/2a/Indianapolis%2C_October_2%2C_2024_-_004.jpg/1280px-Indianapolis%2C_October_2%2C_2024_-_004.jpg", "bedroom", "Another Believer · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Indianapolis,_October_2,_2024_-_004.jpg"],
        ["d/d9/Bavaro_%E2%80%94_Iberostar_%E2%80%94_bungalow_inside_%28main_room%29.JPG/1280px-Bavaro_%E2%80%94_Iberostar_%E2%80%94_bungalow_inside_%28main_room%29.JPG", "bedroom", "User:Mattes · CC BY 2.0 de · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bavaro_%E2%80%94_Iberostar_%E2%80%94_bungalow_inside_(main_room).JPG"],
        ["3/30/Titanic%27s_first_class_stateroom.jpg/1280px-Titanic%27s_first_class_stateroom.jpg", "living", "Cliff1066 · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Titanic%27s_first_class_stateroom.jpg"]
    ]],
    ["photo-1585543805890-6051f7829f98", [
        ["a/ae/Room_Hotel_Sofitel_Strasbourg_307.jpg/1280px-Room_Hotel_Sofitel_Strasbourg_307.jpg", "bedroom", "Tangopaso · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Room_Hotel_Sofitel_Strasbourg_307.jpg"],
        ["8/82/Living_room_Fanny_Elssler.jpg/1280px-Living_room_Fanny_Elssler.jpg", "living", "Unknown author · Public domain · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Living_room_Fanny_Elssler.jpg"]
    ]],
    ["photo-1488462237308-ecaa28b729d7", [
        ["7/79/Treehouse_at_Treebones_Big_Sur.jpg/1280px-Treehouse_at_Treebones_Big_Sur.jpg", "exterior", "Peretz Partensky from San Francisco, USA · CC BY 2.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Treehouse_at_Treebones_Big_Sur.jpg"],
        ["a/aa/%E0%A6%AA%E0%A7%8D%E0%A6%B0%E0%A6%95%E0%A7%83%E0%A6%A4%E0%A6%BF_%E0%A6%AA%E0%A7%8D%E0%A6%B0%E0%A7%87%E0%A6%AE%E0%A6%BF%E0%A6%A6%E0%A7%87%E0%A6%B0_%E0%A6%98%E0%A6%B0.jpg/1280px-%E0%A6%AA%E0%A7%8D%E0%A6%B0%E0%A6%95%E0%A7%83%E0%A6%A4%E0%A6%BF_%E0%A6%AA%E0%A7%8D%E0%A6%B0%E0%A7%87%E0%A6%AE%E0%A6%BF%E0%A6%A6%E0%A7%87%E0%A6%B0_%E0%A6%98%E0%A6%B0.jpg", "exterior", "Ashraful Alam Noyan · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:%E0%A6%AA%E0%A7%8D%E0%A6%B0%E0%A6%95%E0%A7%83%E0%A6%A4%E0%A6%BF_%E0%A6%AA%E0%A7%8D%E0%A6%B0%E0%A7%87%E0%A6%AE%E0%A6%BF%E0%A6%A6%E0%A7%87%E0%A6%B0_%E0%A6%98%E0%A6%B0.jpg"],
        ["d/de/Aloft_San_Francisco_Airport_-_July_2025_-_Sarah_Stierch_03.jpg/1280px-Aloft_San_Francisco_Airport_-_July_2025_-_Sarah_Stierch_03.jpg", "bedroom", "Missvain · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Aloft_San_Francisco_Airport_-_July_2025_-_Sarah_Stierch_03.jpg"]
    ]],
    ["photo-1587381420270-3e1a5b9e6904", [
        ["2/2e/Old_cottage%2CPoreba_Spytkowska%2CBrzesko_county%2CPoland.JPG/1280px-Old_cottage%2CPoreba_Spytkowska%2CBrzesko_county%2CPoland.JPG", "exterior", "Zygmunt Put · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Old_cottage,Poreba_Spytkowska,Brzesko_county,Poland.JPG"],
        ["1/1b/JoshUORoom.jpg/1280px-JoshUORoom.jpg", "bedroom", "Sguedj · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:JoshUORoom.jpg"],
        ["7/71/Bedroom_king_size.jpg/1280px-Bedroom_king_size.jpg", "bedroom", "IFERREIRO · CC BY-SA 3.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Bedroom_king_size.jpg"]
    ]],
    ["photo-1578645510447-e20b4311e3ce", [
        ["3/39/3_na_restauratie.jpg/1280px-3_na_restauratie.jpg", "exterior", "AmelandArchitect · CC BY-SA 4.0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:3_na_restauratie.jpg"],
        ["f/f2/Un_lit_-_h%C3%B4tel_Les_Nomades_%28Beaune%29.jpg/1280px-Un_lit_-_h%C3%B4tel_Les_Nomades_%28Beaune%29.jpg", "bedroom", "Benoît Prieur · CC0 · Wikimedia Commons", "https://commons.wikimedia.org/wiki/File:Un_lit_-_h%C3%B4tel_Les_Nomades_(Beaune).jpg"]
    ]]
];

const ALL_TITLES = () => [...MORE_LISTINGS, ...EXTRA_LISTINGS].map((l) => l.title);
const imagesOf = (photos) => photos.map(([p, category, credit, creditUrl]) => ({ url: THUMB + p, category, credit, creditUrl }));

const toDoc = (l) => {
    const images = imagesOf(l.photos);
    const { photos, ...rest } = l;
    return { ...rest, images, image: images[0].url, demo: true };
};

// Runs fn once per database under the marker; a failed run can be tried again on the next start
async function once(marker, fn) {
    const { acquire, release, JobLock } = require("../utils/jobLock.js");
    if (await JobLock.exists({ _id: marker, lastFinishedAt: { $exists: true } })) return null;
    const owner = await acquire(marker, 10 * 60 * 1000);
    if (!owner) return null;
    try {
        const result = await fn();
        await release(marker, owner, result);
        return result;
    } catch (e) {
        await JobLock.updateOne({ _id: marker, owner }, { $set: { until: new Date(0) } }).catch(() => { });
        throw e;
    }
}

// insert the listings whose title is missing, last to first, so the first entry gets the newest id
async function insertMissing(Listing, list) {
    const have = new Set(await Listing.find({ title: { $in: list.map((l) => l.title) } }).distinct("title"));
    let added = 0;
    for (const d of list.filter((l) => !have.has(l.title)).reverse().map(toDoc)) { await Listing.create(d); added++; }
    return added;
}

async function addMoreListings(Listing) {
    const r = await once(MARKER, async () => ({ added: await insertMissing(Listing, MORE_LISTINGS) }));
    return r ? r.added : 0;
}

// The views (and other outside photos) go after the rooms
const OUTSIDE = new Set(["view", "area", "beach", "sunset", "activity", "garden", "outdoor"]);

async function upgradeListings(Listing) {
    const r = await once(MARKER_V2, async () => {
        let upgraded = 0, toppedUp = 0;
        // 1) the first 50: only demo listings that still have the first small gallery of Commons photos
        for (const l of MORE_LISTINGS) {
            const images = imagesOf(l.photos);
            const res = await Listing.collection.updateOne(
                { title: l.title, demo: true, "images.0": { $exists: true }, "images.3": { $exists: false }, images: { $not: { $elemMatch: { url: { $not: /^https:\/\/upload\.wikimedia\.org\// } } } } },
                { $set: { images, image: images[0].url }, $addToSet: { amenities: { $each: l.amenities } } });
            upgraded += res.modifiedCount;
        }
        // 2) older sample listings with fewer than 7 photos: only while the gallery is still the original one
        const { GALLERIES, galleryFor } = require("./galleries.js");
        for (const [key, add] of TOP_UPS) {
            const g = GALLERIES.find(([k]) => k === key);
            if (!g) continue;
            const orig = galleryFor(g[1]).map((p) => p.url);
            const docs = await Listing.collection.find({ demo: true, "images.url": orig[0], images: { $size: orig.length } }, { projection: { images: 1 } }).toArray();
            for (const d of docs) {
                if (d.images.some((p, i) => !p || p.url !== orig[i])) continue;
                const extra = imagesOf(add);
                const rooms = d.images.filter((p, i) => i === 0 || !OUTSIDE.has(p.category));
                const outside = d.images.filter((p, i) => i > 0 && OUTSIDE.has(p.category));
                // a new house photo goes right after the cover, new rooms after the old rooms
                const houses = extra.filter((p) => p.category === "exterior"), others = extra.filter((p) => p.category !== "exterior");
                const images = [rooms[0], ...houses, ...rooms.slice(1), ...others, ...outside];
                const res = await Listing.collection.updateOne({ _id: d._id, images: { $size: orig.length }, "images.url": orig[0] }, { $set: { images } });
                toppedUp += res.modifiedCount;
            }
        }
        // 3) the new listings
        const added = await insertMissing(Listing, EXTRA_LISTINGS);
        return { upgraded, toppedUp, added };
    });
    return r || { upgraded: 0, toppedUp: 0, added: 0 };
}

// The host of the existing demo listings: the owner of most of them (not suspended). null if there is none.
async function demoHost(Listing) {
    const [row] = await Listing.aggregate([
        { $match: { demo: true, owner: { $type: "objectId" }, ownerSuspended: { $ne: true }, title: { $nin: ALL_TITLES() } } },
        { $group: { _id: "$owner", n: { $sum: 1 } } },
        { $sort: { n: -1, _id: 1 } },
        { $limit: 1 }
    ]);
    return row ? row._id : null;
}

// These listings were first added without a host, so they could not be booked. Give the ones that still have no
// host the demo host. Only demo listings with these titles and no owner change; running it again changes nothing.
async function giveDemoHost(Listing) {
    const missing = { title: { $in: ALL_TITLES() }, demo: true, owner: { $exists: false } };
    if (!(await Listing.exists(missing))) return 0;
    const host = await demoHost(Listing);
    if (!host) return 0;
    const r = await Listing.collection.updateMany(missing, { $set: { owner: host } });
    return r.modifiedCount;
}

module.exports = { MORE_LISTINGS, EXTRA_LISTINGS, TOP_UPS, addMoreListings, upgradeListings, giveDemoHost, demoHost, toDoc };
