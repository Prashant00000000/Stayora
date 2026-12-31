// Sums for the map page: where is the sun, how far is it, what is the weather like. No page and no network needed.
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.MapMath = make(); })(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var R = Math.PI / 180;

  // The point on earth where the sun stands straight overhead at this moment (good to about half a degree)
  function sunAt(ms) {
    var n = ms / 86400000 - 10957.5;                                   // days since 1 January 2000, 12:00 UTC
    var g = (357.528 + 0.9856003 * n) * R, l = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * R, e = 23.439 * R;
    var ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / R, dec = Math.asin(Math.sin(e) * Math.sin(l)) / R;
    var lng = ra - (18.697374558 + 24.06570982441908 * n) * 15;
    return { lat: dec, lng: ((lng + 180) % 360 + 360) % 360 - 180 };
  }
  // Height of the sun above the horizon, in degrees. Below 0: the sun has set.
  function sunHeight(lat, lng, sun) {
    return Math.asin(Math.sin(lat * R) * Math.sin(sun.lat * R) + Math.cos(lat * R) * Math.cos(sun.lat * R) * Math.cos((lng - sun.lng) * R)) / R;
  }
  function km(a, b, c, d) {
    var x = Math.pow(Math.sin((c - a) * R / 2), 2) + Math.cos(a * R) * Math.cos(c * R) * Math.pow(Math.sin((d - b) * R / 2), 2);
    return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
  }
  // c: average temperature of the month (day and night), r: rain or snow in mm a day
  function weather(c, r) { return c <= 2 && r >= 0.3 ? "snow" : r >= 5 ? "rain" : c >= 29 ? "hot" : c >= 16 ? "warm" : "cool"; }
  // Is the point inside the drawn shape? poly: [[lat, lng], ...]
  function inside(lat, lng, poly) {
    var yes = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a[0] > lat) !== (b[0] > lat) && lng < (b[1] - a[1]) * (lat - a[0]) / (b[0] - a[0]) + a[1]) yes = !yes;
    }
    return yes;
  }
  // Pins that would lie on each other become one group. pts: [{ x, y }] in pixels. Returns lists of indexes.
  function group(pts, w, h) {
    var out = [];
    pts.forEach(function (p, i) {
      for (var k = 0; k < out.length; k++) { var s = pts[out[k][0]]; if (Math.abs(s.x - p.x) < w && Math.abs(s.y - p.y) < h) { out[k].push(i); return; } }
      out.push([i]);
    });
    return out;
  }
  // The budget slider: 0..100 -> a round price. Cheap stays get more room on it than expensive ones.
  function budget(v, min, max) {
    if (v >= 100) return max;
    if (v <= 0) return min;
    var p = min * Math.pow(max / min, v / 100), step = p < 5000 ? 250 : p < 20000 ? 500 : p < 50000 ? 1000 : 5000;
    return Math.max(min, Math.round(p / step) * step);
  }
  var CITIES = { "Agra": [27.18, 78.01], "Ahmedabad": [23.02, 72.57], "Ajmer": [26.45, 74.64], "Aligarh": [27.88, 78.08], "Allahabad": [25.44, 81.85], "Amritsar": [31.63, 74.87], "Aurangabad": [19.88, 75.34], "Bareilly": [28.37, 79.43],
    "Bengaluru": [12.97, 77.59], "Bhopal": [23.26, 77.41], "Bhubaneswar": [20.3, 85.82], "Chandigarh": [30.73, 76.78], "Chennai": [13.08, 80.27], "Coimbatore": [11.02, 76.96], "Dehradun": [30.32, 78.03], "Delhi": [28.61, 77.21],
    "Dhanbad": [23.8, 86.43], "Faridabad": [28.41, 77.32], "Ghaziabad": [28.67, 77.45], "Goa (Panaji)": [15.49, 73.83], "Gorakhpur": [26.76, 83.37], "Greater Noida": [28.47, 77.5], "Gurugram": [28.46, 77.03], "Guwahati": [26.14, 91.74],
    "Gwalior": [26.22, 78.18], "Hyderabad": [17.39, 78.49], "Indore": [22.72, 75.86], "Jabalpur": [23.18, 79.99], "Jaipur": [26.91, 75.79], "Jalandhar": [31.33, 75.58], "Jammu": [32.73, 74.87], "Jamshedpur": [22.8, 86.2],
    "Jodhpur": [26.24, 73.02], "Kanpur": [26.45, 80.33], "Kochi": [9.93, 76.27], "Kolkata": [22.57, 88.36], "Kota": [25.21, 75.86], "Kozhikode": [11.26, 75.78], "Leh": [34.15, 77.58], "Lucknow": [26.85, 80.95], "Ludhiana": [30.9, 75.86],
    "Madurai": [9.93, 78.12], "Mangaluru": [12.91, 74.86], "Mathura": [27.49, 77.67], "Meerut": [28.98, 77.71], "Mumbai": [19.08, 72.88], "Mysuru": [12.3, 76.64], "Nagpur": [21.15, 79.09], "Nashik": [20, 73.79], "Noida": [28.54, 77.39],
    "Patna": [25.59, 85.14], "Prayagraj": [25.44, 81.85], "Puducherry": [11.94, 79.81], "Pune": [18.52, 73.86], "Raipur": [21.25, 81.63], "Rajkot": [22.3, 70.8], "Ranchi": [23.34, 85.31], "Rishikesh": [30.09, 78.27], "Shillong": [25.57, 91.89],
    "Shimla": [31.1, 77.17], "Srinagar": [34.08, 74.8], "Surat": [21.17, 72.83], "Thiruvananthapuram": [8.52, 76.94], "Tiruchirappalli": [10.79, 78.7], "Udaipur": [24.59, 73.71], "Vadodara": [22.31, 73.18], "Varanasi": [25.32, 82.97],
    "Vijayawada": [16.51, 80.65], "Visakhapatnam": [17.69, 83.22], "Bangkok": [13.76, 100.5], "Dubai": [25.2, 55.27], "Kathmandu": [27.72, 85.32], "London": [51.51, -0.13], "New York": [40.71, -74.01], "Paris": [48.86, 2.35], "San Francisco": [37.77, -122.42], "Singapore": [1.35, 103.82], "Sydney": [-33.87, 151.21], "Tokyo": [35.68, 139.69], "Toronto": [43.65, -79.38] };
  var OTHER = { bangalore: "Bengaluru", bombay: "Mumbai", calcutta: "Kolkata", madras: "Chennai", "new delhi": "Delhi", gurgaon: "Gurugram", panaji: "Goa (Panaji)", goa: "Goa (Panaji)", banaras: "Varanasi", kashi: "Varanasi", mysore: "Mysuru", mangalore: "Mangaluru", cochin: "Kochi", trivandrum: "Thiruvananthapuram", vizag: "Visakhapatnam", pondicherry: "Puducherry", baroda: "Vadodara", trichy: "Tiruchirappalli", calicut: "Kozhikode" };
  function city(text) {
    var s = String(text || "").trim().toLowerCase(), name = (Object.prototype.hasOwnProperty.call(OTHER, s) && OTHER[s]) || Object.keys(CITIES).find(function (c) { return c.toLowerCase() === s; });
    return name ? { name: name, lat: CITIES[name][0], lng: CITIES[name][1] } : null;
  }
  return { sunAt: sunAt, sunHeight: sunHeight, km: km, weather: weather, inside: inside, group: group, budget: budget, city: city, cities: Object.keys(CITIES) };
});
