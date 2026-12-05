// ImageLayer: black full-screen layer with a contained image, 300 ms fade.
// show(url) preloads + decodes (LRU cache, max 10). A newer show() always wins.
// slideshow(urls, files, intervalMs) cycles images in the same layer: each slide
// crossfades over the previous one (300 ms) and stays `intervalMs`; runs until
// hide() / show() / another slideshow().

const FADE_MS = 300;
const CACHE_MAX = 5;      // decoded bitmaps are big (1536x1024 ≈ 6 MB): keep few

export class ImageLayer {
    constructor(opts) {
        opts = opts || {};
        this.container = opts.container || null;
        this.onError = opts.onError || function () {};
        this.current = null;     // file name currently shown / being loaded
        this.visible = false;
        this.covering = false;   // fully faded in
        this._root = null;
        this._img = null;
        this._cache = new Map(); // url -> decoded HTMLImageElement
        this._req = 0;
        this._timer = null;
        // slideshow
        this.slideKey = null;    // identifies the running slideshow (null = none)
        this.slideIndex = -1;    // index of the slide on screen
        this.slideCount = 0;     // slides shown so far (test hook)
        this._slides = null;     // {urls, files, ms, cueId}
        this._slideTimer = null;
        this._xfade = null;      // temporary <img> used for the crossfade
        this._xfadeTimer = null;
    }

    _ensure() {
        if (this._root) return;
        var c = this.container || document.getElementById("image-layer");
        if (!c) {
            c = document.createElement("div");
            c.id = "image-layer";
            c.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;z-index:1100;pointer-events:none";
            document.body.appendChild(c);
        }
        this.container = c;
        var root = document.createElement("div");
        root.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;background:#000;" +
            "opacity:0;visibility:hidden;transition:opacity " + FADE_MS + "ms ease;";
        var img = document.createElement("img");
        img.style.cssText = "position:absolute;top:0;left:0;width:100%;height:100%;object-fit:contain;background:#000";
        img.alt = "";
        root.appendChild(img);
        c.appendChild(root);
        this._root = root;
        this._img = img;
    }

    _load(url) {
        var hit = this._cache.get(url);
        if (hit) {
            this._cache.delete(url);
            this._cache.set(url, hit);       // refresh LRU order
            return Promise.resolve(hit);
        }
        return new Promise((resolve, reject) => {
            var im = new Image();
            var done = () => {
                this._cache.set(url, im);
                while (this._cache.size > CACHE_MAX) {
                    this._cache.delete(this._cache.keys().next().value);
                }
                resolve(im);
            };
            im.onload = () => {
                if (typeof im.decode === "function") im.decode().then(done, done);
                else done();
            };
            im.onerror = () => reject(new Error("image load failed"));
            im.src = url;
        });
    }

    // Warm the cache for an upcoming cue (errors ignored: show() reports them).
    preload(url) {
        try { this._load(url).catch(function () {}); } catch (e) { /* ignore */ }
    }

    // url: what to load; file: display name (defaults to last path segment)
    show(url, file, cueId) {
        this._stopSlides();
        var req = ++this._req;
        var name = file || decodeURIComponent(String(url).split("/").pop());
        this.current = name;
        return this._load(url).then((im) => {
            if (req !== this._req) return;           // a newer call won
            this._ensure();
            this._img.src = im.src;
            this._reveal();
        }, () => {
            if (req !== this._req) return;
            this.hide();
            this.onError("image error: " + name, cueId == null ? null : cueId);
        });
    }

    _reveal() {
        var root = this._root;
        if (this._timer) { clearTimeout(this._timer); this._timer = null; }
        this.visible = true;
        if (root.style.visibility !== "visible") {
            root.style.visibility = "visible";
            void root.offsetWidth;
        }
        root.style.opacity = "1";
        if (!this.covering) {
            this._timer = setTimeout(() => {
                this._timer = null;
                if (this.visible) this.covering = true;
            }, FADE_MS);
        }
    }

    // ---- slideshow ---------------------------------------------------------
    // key: identity of the slideshow (same key while running = no restart)
    slideshow(urls, files, intervalMs, cueId, key) {
        this._stopSlides();
        if (!Array.isArray(urls) || !urls.length) { this.hide(); return; }
        this._req++;                                 // cancel a pending single image
        this.slideKey = key == null ? urls.join("|") + "@" + intervalMs : key;
        this._slides = { urls: urls.slice(), files: (files || []).slice(),
                         ms: Math.max(100, +intervalMs || 5000), cueId: cueId == null ? null : cueId,
                         fails: 0 };
        this.slideIndex = -1;
        this._slideGo(0, this._slides);
    }

    _slideName(sl, i) {
        return sl.files[i] || decodeURIComponent(String(sl.urls[i]).split("/").pop());
    }

    _slideGo(i, sl) {
        if (sl !== this._slides) return;             // stopped or replaced
        var n = sl.urls.length;
        this._load(sl.urls[i]).then((im) => {
            if (sl !== this._slides) return;
            sl.fails = 0;
            this._ensure();
            var first = this.slideIndex < 0 || !this.visible;
            this.slideIndex = i;
            this.slideCount++;
            this.current = this._slideName(sl, i);
            if (first) { this._img.src = im.src; this._reveal(); }
            else this._crossfade(im.src);
            if (n > 1) {
                this.preload(sl.urls[(i + 1) % n]);
                this._slideTimer = setTimeout(() => { this._slideTimer = null; this._slideGo((i + 1) % n, sl); }, sl.ms);
            }
        }, () => {
            if (sl !== this._slides) return;
            this.onError("image error: " + this._slideName(sl, i), sl.cueId);
            if (++sl.fails >= n) { this.hide(); return; }    // nothing loads: give up
            this._slideGo((i + 1) % n, sl);
        });
    }

    // New slide fades in over the current one; then it becomes the only <img>.
    _crossfade(src) {
        this._endXfade();
        var top = document.createElement("img");
        top.alt = "";
        top.style.cssText = this._img.style.cssText + ";opacity:0;transition:opacity " + FADE_MS + "ms ease";
        top.src = src;
        this._root.appendChild(top);
        this._xfade = top;
        void top.offsetWidth;
        top.style.opacity = "1";
        this._xfadeTimer = setTimeout(() => this._endXfade(), FADE_MS + 20);
    }

    _endXfade() {
        if (this._xfadeTimer) { clearTimeout(this._xfadeTimer); this._xfadeTimer = null; }
        var top = this._xfade;
        if (!top) return;
        this._xfade = null;
        if (this._img && top.getAttribute("src")) this._img.src = top.src;
        if (top.parentNode) top.parentNode.removeChild(top);
    }

    _stopSlides() {
        if (this._slideTimer) { clearTimeout(this._slideTimer); this._slideTimer = null; }
        this._endXfade();
        this._slides = null;
        this.slideKey = null;
        this.slideIndex = -1;
    }

    hide() {
        this._stopSlides();
        this._req++;                                 // cancel pending loads
        this.current = null;
        if (this._timer) { clearTimeout(this._timer); this._timer = null; }
        this.covering = false;
        if (!this.visible) return;
        this.visible = false;
        var root = this._root;
        if (!root) return;
        root.style.opacity = "0";
        this._timer = setTimeout(() => {
            this._timer = null;
            if (!this.visible && this._root) {
                this._root.style.visibility = "hidden";
                this._img.removeAttribute("src");
            }
        }, FADE_MS);
    }
}
