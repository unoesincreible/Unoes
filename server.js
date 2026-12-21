const express = require("express");
const path = require("path");
const { fetchMissingCovers } = require("./fetch-cover");

const app = express();
const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;

let coverFetch;

app.post("/api/covers/fetch-missing", async (req, res, next) => {
    try {
        if (!coverFetch) {
            coverFetch = fetchMissingCovers().finally(() => {
                coverFetch = null;
            });
        }

        const result = await coverFetch;
        res.json(result);
    } catch (error) {
        next(error);
    }
});

app.get("/", (req, res) => {
    res.sendFile(path.join(ROOT, "index.html"));
});

app.use("/JS", express.static(path.join(ROOT, "JS")));
app.use("/CSS", express.static(path.join(ROOT, "CSS")));
app.use("/Album", express.static(path.join(ROOT, "Album")));
app.use("/Music", express.static(path.join(ROOT, "Music")));

app.get("/unoeslogo.png", (req, res) => {
    res.sendFile(path.join(ROOT, "unoeslogo.png"));
});

app.get("/unoeslogo.svg", (req, res) => {
    res.sendFile(path.join(ROOT, "unoeslogo.svg"));
});

app.use((error, req, res, next) => {
    console.error("Request failed:", error);
    res.status(500).json({ error: "Internal server error" });
});

app.listen(PORT, "127.0.0.1", () => {
    console.log(`Unoes is running at http://127.0.0.1:${PORT}`);
});
