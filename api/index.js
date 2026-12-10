const { app, main } = require("../app.js");

let ready = null;

module.exports = async (req, res) => {
    try {
        if (!ready) ready = main();
        await ready;
    } catch (e) {
        ready = null;
        console.error("[vercel] database connect nahi hua:", e.message);
        res.statusCode = 503;
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end("Database unavailable. Check MONGO_URL and Atlas Network Access (0.0.0.0/0).");
        return;
    }
    return app(req, res);
};
