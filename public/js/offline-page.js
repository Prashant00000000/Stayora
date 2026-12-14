// For the offline page (public/offline.html), which the service worker shows when a page can't be loaded.
// That happens when the internet is gone, but also when the internet works and Stayora's server doesn't answer.
// Say which one it is, so nobody is told to check their internet when the problem is on our side.
(function () {
    "use strict";
    var h1 = document.getElementById("offTitle"), p = document.getElementById("offText");
    if (!h1 || !p) return;
    var OFFLINE = {
        title: "You're offline",
        heading: "You're offline",
        text: "Check your internet connection. Your bookings are safe, and this page will work again as soon as you're back online."
    };
    var SERVER = {
        title: "Stayora can't be reached",
        heading: "Stayora can't be reached right now",
        text: "Your internet connection is working, but Stayora isn't answering. Your bookings are safe. Please try again in a minute."
    };
    function render() {
        var m = navigator.onLine ? SERVER : OFFLINE;
        h1.textContent = m.heading;
        p.textContent = m.text;
        document.title = m.title + " | Stayora";
    }
    render();
    window.addEventListener("online", render);
    window.addEventListener("offline", render);
})();
