/* ============================================================
   matzourana_tools.js – page features of the Matzourana website
   ------------------------------------------------------------
   Load order (all with defer): matzourana_data.js → matzourana_messages.js →
   matzourana_utils.js → matzourana_tools.js.
   initPage() starts on DOMContentLoaded and reads <body data-page="...">
   (home | menu | gallery | reviews | about | contact). Every feature checks that its
   elements exist, so a page only runs what it has.
   ============================================================ */

// ===== FIREBASE (public config by design; the database rules protect the data) =====
const firebaseConfig = {
    apiKey: "AIzaSyCQym9rOl6nX4kD_vs0dR3LyxsrD_aQfKA",
    authDomain: "matzouranaeatery-ratings.firebaseapp.com",
    databaseURL: "https://matzouranaeatery-ratings-default-rtdb.europe-west1.firebasedatabase.app",
    projectId: "matzouranaeatery-ratings",
    storageBucket: "matzouranaeatery-ratings.firebasestorage.app",
    messagingSenderId: "396072691292",
    appId: "1:396072691292:web:39c93ba4db33ff5991e899"
};

// ===== DISH VIEW COUNTER (public, Firebase 'matzourana_dish_views/<dishKey>' = Number) =====
// The dish pages (dishes/<slug>/) count their own views (tools/generate-dish-pages.js);
// home + menu only read the counts once to mark the most viewed dishes.
const DISH_VIEWS_MIN_SHOWN = 10;   // counts below this are never shown / never "most popular"
const DISH_VIEWS_TOP_N = 3;        // how many dishes get the "Πιο δημοφιλές" badge
let dishViewCounts = null;         // { dishKey: Number } after loadDishViewCounts, else null

// ===== RUNTIME STATE =====
let isPlaying = false;          // background music (music panel is off: load_music_menu = false)
let zoomableImages = [];        // images the lightbox can step through
let currentImageIndex = -1;     // position of the open image in zoomableImages
let touchStartX = 0;            // lightbox swipe start
let touchEndX = 0;              // lightbox swipe end

// Labels of the daily-dish categories (daily table + Menu JSON-LD)
const DAILY_CATEGORY_LABELS = {
    "freshly-cooked": { el: "Φρεσκομαγειρεμένα", en: "Freshly Cooked Dishes" },
    "meat-cooked":    { el: "Πιάτα Κρεατικών", en: "Meat Dishes" },
    "veg-cooked":     { el: "Πιάτα Λαχανικών", en: "Vegetable Dishes" },
    "seafood":        { el: "Πιάτα Θαλασσινών", en: "Seafood Dishes" },
    "soups":          { el: "Σούπες", en: "Soups" },
    "legumes":        { el: "Όσπρια/Σούπες", en: "Legumes/Soups" },
    "sweets":         { el: "Γλυκά", en: "Sweets" }
};

/*-------------------
Purpose: Tell whether this page runs on the real website (www.matzourana.gr).
On Input: none (reads location.hostname).
On Output: Boolean - false on local previews (127.0.0.1, localhost, file://).
Used by: publishDailyMenuToFirebase, so previews and tests never write to Firebase.
---------------------*/
function isLiveSite() {
    return /(^|\.)matzourana\.gr$/.test(location.hostname);
}

// ===== LIGHTBOX =====

/*-------------------
Purpose: Collect the images the lightbox can step through with next/prev.
On Input: none. Uses <body data-page>: on the gallery page only gallery photos,
          on the menu page only the visible menu photos.
On Output: none.
Side effects: fills the global zoomableImages array. Hidden or broken gallery tiles
          are skipped. Called on every zoom open, so the list is always fresh
          (showMenu re-shuffles the menu photos).
---------------------*/
function collectZoomableImages() {
    const page = document.body.dataset.page || '';
    const gallerySection = document.querySelector('#gallery');
    const galleryMode = gallerySection && (page === 'gallery' || gallerySection.classList.contains('active'));

    if (galleryMode) {
        zoomableImages = Array.from(gallerySection.querySelectorAll('img[onclick*="zoomImage"]'))
            .filter(img => img.style.display !== 'none' && !(img.complete && img.naturalWidth === 0));
    } else if (document.querySelector('.menu .image-panel')) {
        zoomableImages = Array.from(document.querySelectorAll('.image-panel img[onclick*="zoomImage"][style*="display: block"]'));
    } else {
        zoomableImages = Array.from(document.querySelectorAll('img[onclick*="zoomImage"]:not([style*="display: none"])'));
    }
}

/*-------------------
Purpose: Build the lightbox caption from an image alt text "Greek | English".
On Input: altText - String (may be empty); lang - 'el' | 'en'.
On Output: String of HTML: the dish name in bold, the description in brackets,
           "Matzourana Eatery Καλλιθέα/Kallithea" on its own line.
---------------------*/
function buildZoomCaption(altText, lang) {
    let displayText;
    if (altText && altText.includes('|')) {
        const parts = altText.split('|').map(part => part.trim());
        displayText = lang === 'el' ? parts[0] : parts[1];
    } else {
        displayText = lang === 'el'
            ? (altText || "Φωτό Matzourana Eatery Καλλιθέα")
            : (altText || "Photo Matzourana Eatery Kallithea");
    }
    // Line break before brand/location
    displayText = lang === 'el'
        ? displayText.replace(/Matzourana Eatery Καλλιθέα/g, '\nMatzourana Eatery Καλλιθέα')
        : displayText.replace(/Matzourana Eatery Kallithea/g, '\nMatzourana Eatery Kallithea');
    // "Name - (description)" → "Name\n(description)"
    displayText = displayText.replace(/ - /g, '\n');
    // Bold text before '(', regular inside the brackets
    displayText = displayText.replace(/([^()]+)(?=\()/g, '<strong>$1</strong>');
    return displayText;
}

/*-------------------
Purpose: Find the dish (catalog key) whose dish page uses a given photo, so the
         lightbox caption can link to that dish page.
On Input: src - String, image path or URL (e.g. 'DishImages/web/greek-dish-13.webp').
On Output: String catalog key (dishImageMap or fixedMenuDishPages) whose photo has the
          same file name (any extension), or "" when no dish page uses that photo.
---------------------*/
function dishKeyForImage(src) {
    if (!src) return '';
    const base = f => String(f).split('?')[0].split('/').pop().replace(/\.[a-z0-9]+$/i, '');
    const name = base(src);
    if (typeof dishImageMap !== 'undefined') {
        for (const k in dishImageMap) {
            if (dishImageMap[k] && dishImageMap[k].file && base(dishImageMap[k].file) === name) return k;
        }
    }
    if (typeof fixedMenuDishPages !== 'undefined') {
        for (const k in fixedMenuDishPages) {
            const ph = fixedMenuDishPages[k].photo;
            if (ph && ph.file && base(ph.file) === name) return k;
        }
    }
    return '';
}

/*-------------------
Purpose: Build the lightbox caption and, when the photo belongs to a dish with its own
         page, turn the bold dish name into a link to that page.
On Input: src - String image path; altText - String "Greek | English"; lang - 'el' | 'en'.
On Output: String of HTML for #caption-current.
---------------------*/
function buildZoomCaptionLinked(src, altText, lang) {
    const html = buildZoomCaption(altText, lang);
    const key = dishKeyForImage(src);
    if (!key) return html;
    const href = dishPagePath(key);
    const title = lang === 'el' ? 'Δείτε τη σελίδα του πιάτου' : 'See the dish page';
    const linkOpen = '<a class="zoom-dish-link" href="' + href + '" title="' + title + '" onclick="event.stopPropagation()" ontouchend="event.stopPropagation()">';
    if (/<strong>/.test(html)) {
        return html.replace(/<strong>([\s\S]*?)<\/strong>/, linkOpen + '<strong>$1</strong></a>');
    }
    return html + '\n' + linkOpen + title + ' →</a>';
}

/*-------------------
Purpose: Open the full-screen lightbox with an enlarged menu or gallery photo,
         with caption, next/prev navigation and, for Google Maps album photos,
         a link to the photo on Google Maps.
On Input: src - String, image path or URL (e.g. 'DishImages/greek-dish-3.png');
          altText - String, "Greek | English" alt text (optional).
On Output: none.
Side effects: shows .zoom-overlay; sets #zoomed-image, #caption-current, #zoom-maps-link;
          updates currentImageIndex. Keyboard (arrows, Esc) and swipe: initLightboxControls.
Notes: The zoomed image keeps the descriptive alt text of the thumbnail (SEO / a11y).
---------------------*/
function zoomImage(src, altText) {
    playButtonSound();
    collectZoomableImages();

    const overlay = document.querySelector('.zoom-overlay');
    const zoomedImage = document.querySelector('#zoomed-image');
    const captionCurrent = document.getElementById('caption-current');
    if (!overlay || !zoomedImage) return;

    currentImageIndex = zoomableImages.findIndex(img => img.src.includes(src));
    if (currentImageIndex === -1) currentImageIndex = 0;

    zoomedImage.src = src;
    zoomedImage.alt = altText || "Μεγενθυμένη φωτογραφία πιάτου από το Matzourana Eatery Καλλιθέα";
    if (captionCurrent) captionCurrent.innerHTML = buildZoomCaptionLinked(src, altText, getLang());

    const mapsLink = document.getElementById('zoom-maps-link');
    if (mapsLink) {
        const cur = zoomableImages[currentImageIndex];
        const mapsUrl = cur && cur.dataset ? cur.dataset.mapsUrl : '';
        if (mapsUrl && cur.src.includes(src)) {
            mapsLink.href = mapsUrl;
            mapsLink.textContent = getLang() === 'el' ? 'Δείτε τη φωτογραφία στο Google Maps ↗' : 'View this photo on Google Maps ↗';
            mapsLink.hidden = false;
        } else {
            mapsLink.hidden = true;
        }
    }

    overlay.style.display = 'flex';
    setTimeout(() => zoomedImage.classList.add('zoomed'), 50);
}

/*-------------------
Purpose: Close the lightbox.
On Input: none. On Output: none.
Side effects: hides .zoom-overlay and clears the caption.
---------------------*/
function closeZoom() {
    playButtonSound();
    const overlay = document.querySelector('.zoom-overlay');
    const zoomedImage = document.querySelector('#zoomed-image');
    const captionCurrent = document.getElementById('caption-current');
    if (zoomedImage) zoomedImage.classList.remove('zoomed');
    if (captionCurrent) captionCurrent.textContent = '';
    if (overlay) overlay.style.display = 'none';
}

/*-------------------
Purpose: Show the next image in the open lightbox.
On Input: none. On Output: none (calls zoomImage with the next image).
---------------------*/
function nextImage() {
    if (currentImageIndex < zoomableImages.length - 1) {
        currentImageIndex++;
        const nextImg = zoomableImages[currentImageIndex];
        zoomImage(nextImg.src, nextImg.alt);
    }
}

/*-------------------
Purpose: Show the previous image in the open lightbox.
On Input: none. On Output: none (calls zoomImage with the previous image).
---------------------*/
function prevImage() {
    if (currentImageIndex > 0) {
        currentImageIndex--;
        const prevImg = zoomableImages[currentImageIndex];
        zoomImage(prevImg.src, prevImg.alt);
    }
}

/*-------------------
Purpose: Turn a finished swipe on the lightbox into next/prev.
On Input: none (uses touchStartX / touchEndX).
On Output: none. Swipe right → previous, swipe left → next (minimum 50 px).
---------------------*/
function handleGesture() {
    const diff = touchEndX - touchStartX;
    if (Math.abs(diff) > 50) {
        if (diff > 0) prevImage(); else nextImage();
    }
}

/*-------------------
Purpose: Keyboard and touch control of the lightbox: arrows step, Esc closes, swipe steps.
On Input: none. On Output: none.
Side effects: adds ONE keydown listener (the old page had two, so one arrow press
          could move two images) and the touch listeners on .zoom-overlay.
---------------------*/
function initLightboxControls() {
    const overlay = document.querySelector('.zoom-overlay');
    if (!overlay) return;
    document.addEventListener('keydown', (e) => {
        if (overlay.style.display === 'flex') {
            if (e.key === 'ArrowRight') nextImage();
            if (e.key === 'ArrowLeft') prevImage();
            if (e.key === 'Escape') closeZoom();
        }
    });
    overlay.addEventListener('touchstart', (e) => { touchStartX = e.changedTouches[0].screenX; }, false);
    overlay.addEventListener('touchend', (e) => { touchEndX = e.changedTouches[0].screenX; handleGesture(); }, false);
}

/*-------------------
Purpose: Re-write the caption of an open lightbox when the language changes.
On Input: none (reads the alt text of #zoomed-image).
On Output: none.
Used by: the 'languageChange' event.
---------------------*/
function updateZoomCaption() {
    const overlay = document.querySelector('.zoom-overlay');
    const zoomedImage = document.querySelector('#zoomed-image');
    const captionCurrent = document.getElementById('caption-current');
    if (overlay && overlay.style.display === 'flex' && zoomedImage && captionCurrent && zoomedImage.alt) {
        captionCurrent.innerHTML = buildZoomCaptionLinked(zoomedImage.getAttribute('src'), zoomedImage.alt, getLang());
    }
}

// ===== MENU =====

/*-------------------
Purpose: Switch the active menu tab (Appetizers, Salads, Potatoes, Daily Dishes,
         Grilled) and refresh the dish photos next to it.
On Input: menuId - String, id of the tab content ('appetizers', 'salads', 'potatoes',
          'daily-dishes', 'grilled-dishes', 'soft-drinks', 'beers', 'wines');
          silent - Boolean (optional): true = no click sound (page start).
On Output: none.
Side effects: sets .active on the tab content and its button; shows up to 24 photos
          (even number, at least 10): photos of today's daily dishes first, the rest
          shuffled. Keeps the rich bilingual alt texts (dishAlts) for SEO.
          Data: imageList, dishAlts, dishImageMap, currentDailyMenu (matzourana_data.js).
---------------------*/
function showMenu(menuId, silent) {
    if (!silent) playButtonSound();
    const selectedContent = document.querySelector(`#${menuId}`);
    if (!selectedContent) return;

    document.querySelectorAll('.menu-content').forEach(content => content.classList.remove('active'));
    document.querySelectorAll('.menu-buttons button').forEach(button => button.classList.remove('active'));
    selectedContent.classList.add('active');
    const selectedButton = document.querySelector(`button[onclick="showMenu('${menuId}')"]`);
    if (selectedButton) selectedButton.classList.add('active');

    // Count the dish rows (not header rows) to decide how many photos to show
    let menuItemCount = 0;
    selectedContent.querySelectorAll('table tr').forEach(row => { if (!row.querySelector('th')) menuItemCount++; });
    let numImagesToShow = Math.min(menuItemCount, 24);
    numImagesToShow = Math.floor(numImagesToShow / 2) * 2;
    if (numImagesToShow < 6) numImagesToShow = 10;

    // Photos of today's daily dishes first, then the rest at random
    const prioritizedImages = [];
    let remainingImages = [...imageList];
    currentDailyMenu.forEach(key => {
        const imgInfo = dishPhotoOf(key);
        if (imgInfo) {
            const fullPath = `DishImages/${imgInfo.file}`;
            if (imageList.includes(fullPath)) {
                prioritizedImages.push(fullPath);
                remainingImages = remainingImages.filter(img => img !== fullPath);
            }
        }
    });
    const shuffledRemaining = remainingImages.sort(() => Math.random() - 0.5);
    const finalImageList = [...prioritizedImages, ...shuffledRemaining].slice(0, numImagesToShow);

    document.querySelectorAll('.menu .image-panel img').forEach((imgElement, index) => {
        if (index < numImagesToShow) {
            const imageName = finalImageList[index];
            const alt = dishAlts[imageName] || "Πιάτο από το Matzourana Eatery Καλλιθέα";
            imgElement.src = imageName;
            imgElement.alt = alt;
            imgElement.setAttribute('onclick', `zoomImage('${imageName}', '${alt.replace(/'/g, "\\'")}')`);
            imgElement.style.display = 'block';
        } else {
            imgElement.style.display = 'none';
        }
    });
    collectZoomableImages();
}


/*-------------------
Purpose: Resolve a catalog key to the key whose photo and dish page it uses
         (dishPageAlias in matzourana_data.js, e.g. kokoras_hilopites -> kokoras_krasatos).
On Input: key - String, catalog key.
On Output: String - the alias target key, or the key itself when it has no alias.
---------------------*/
function dishPageKey(key) {
    if (key && typeof dishPageAlias !== 'undefined' && dishPageAlias[key]) return dishPageAlias[key];
    return key;
}

/*-------------------
Purpose: Look up the photo (dishImageMap entry) a catalog key shows, following dishPageAlias.
On Input: key - String, catalog key.
On Output: Object { file, alt } from dishImageMap, or null when the dish has no photo.
---------------------*/
function dishPhotoOf(key) {
    if (!key || typeof dishImageMap === 'undefined') return null;
    return dishImageMap[key] || dishImageMap[dishPageKey(key)] || null;
}

/*-------------------
Purpose: Build the public URL path of a dish SEO page from its catalog key.
On Input: key - String, a menuCatalog / dishImageMap key (e.g. "pastitsio").
On Output: String path "/dishes/<slug>/" (underscores become hyphens; dishPageAlias keys get
          their target's page), or "" when key is empty.
---------------------*/
function dishPagePath(key) {
    if (!key) return '';
    key = dishPageKey(key);
    return '/dishes/' + String(key).toLowerCase().replace(/_/g, '-') + '/';
}

/*-------------------
Purpose: Tell whether a catalog key has a crawlable dish SEO page.
On Input: key - String, catalog key.
On Output: Boolean - true when dishImageMap has an entry for that key (page with photo),
          or the key is listed in dishPagesNoPhoto (page kept, no correct photo yet);
          dishPageAlias keys answer for their target key.
---------------------*/
function hasDishPage(key) {
    if (!key) return false;
    key = dishPageKey(key);
    if (typeof dishImageMap !== 'undefined' && dishImageMap[key]) return true;
    return typeof dishPagesNoPhoto !== 'undefined' && dishPagesNoPhoto.includes(key);
}

/*-------------------
Purpose: Wrap a dish name in a plain <a href> to its dish page when one exists
         (crawlable internal link). Keeps bilingual data-el / data-en on the cell.
On Input: key - String catalog key; elHtml - String Greek HTML name; enHtml - String English HTML name;
          lang - String 'el' | 'en' (which text to show now).
On Output: String HTML for the table cell contents (with or without the link).
---------------------*/
function dishNameLinked(key, elHtml, enHtml, lang) {
    const shown = (lang === 'en' ? enHtml : elHtml);
    if (!hasDishPage(key)) return shown;
    const href = dishPagePath(key);
    const label = String(shown).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return '<a class="dish-page-link" href="' + href + '" aria-label="' + label.replace(/"/g, '&quot;') + '">' + shown + '</a>';
}

/*-------------------
Purpose: Put today's date into the header row of the daily dishes table.
On Input: lang - String 'el' | 'en' (optional; default the current language).
On Output: none. Side effects: text of #daily-dishes-header, e.g. "🍽️ 20 Οκτωβρίου 2026".
---------------------*/
function updateDailyDishesDate(lang) {
    const header = document.getElementById('daily-dishes-header');
    if (header) header.textContent = `🍽️ ${getFormattedDate(lang || getLang())}`;
}

/*-------------------
Purpose: Build the daily dishes table from today's list, grouped by category.
On Input: none. Data: currentDailyMenu + menuCatalog (matzourana_data.js);
          language from getLang() (the old code read <html lang>, which never changed).
On Output: none.
Side effects: replaces the contents of <table id="daily-menu-table"> and its date row;
          does nothing when the table is not on the page.
Used by: initPage and the 'languageChange' event.
---------------------*/
function renderDailyMenuTable() {
    const table = document.getElementById('daily-menu-table');
    if (!table) return;
    const lang = getLang();
    const t = (el, en) => (lang === 'en' ? en : el);

    let html = `
        <tr>
            <th class="lang" data-el="Πιάτα Ημέρας" data-en="Daily Dishes">${t('Πιάτα Ημέρας', 'Daily Dishes')}</th>
            <th class="lang" data-el="Τιμή" data-en="Price">${t('Τιμή', 'Price')}</th>
        </tr>
        <tr>
            <th class="lang" data-el="" data-en="" id="daily-dishes-header" colspan="2"></th>
        </tr>
    `;
    const grouped = {};
    Object.keys(DAILY_CATEGORY_LABELS).forEach(cat => { grouped[cat] = []; });
    currentDailyMenu.forEach(key => {
        const dish = menuCatalog[key];
        if (dish && grouped[dish.category]) grouped[dish.category].push({ key, dish });
    });
    Object.keys(grouped).forEach(cat => {
        if (grouped[cat].length === 0) return;
        const catLabel = DAILY_CATEGORY_LABELS[cat];
        html += `<tr><th class="lang" data-el="${catLabel.el}" data-en="${catLabel.en}">${catLabel[lang] || catLabel.el}</th><th></th></tr>`;
        grouped[cat].forEach(({ key, dish }) => {
            const linked = dishNameLinked(key, dish.el, dish.en, lang);
            html += `
                <tr>
                    <td class="lang" data-el="${dish.el}" data-en="${dish.en}">
                        ${linked}
                    </td>
                    <td>${dish.price}</td>
                </tr>
            `;
        });
    });
    table.innerHTML = html;
    updateDailyDishesDate(lang);
    markPopularDishes();
}

/*-------------------
Purpose: Read all public dish view counts in ONE small request (Firebase REST, no SDK),
         after the page has loaded, then mark the most viewed dishes.
On Input: none. Uses firebaseConfig.databaseURL.
On Output: none.
Side effects: sets dishViewCounts ({ dishKey: Number }, {} on any error) and calls
          markPopularDishes. Runs once per page view, when the browser is idle, so it never
          competes with the first paint. Read only: the counting itself happens on the dish
          pages.
---------------------*/
function loadDishViewCounts() {
    if (dishViewCounts || typeof fetch !== 'function') return;
    const run = () => fetch(firebaseConfig.databaseURL + '/matzourana_dish_views.json')
        .then(r => (r.ok ? r.json() : null))
        .catch(() => null)
        .then(data => {
            dishViewCounts = (data && typeof data === 'object') ? data : {};
            markPopularDishes();
        });
    const idle = () => (window.requestIdleCallback ? requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 1500));
    if (document.readyState === 'complete') idle(); else window.addEventListener('load', idle, { once: true });
}

/*-------------------
Purpose: Pick the most viewed dishes among the dishes shown on this page.
On Input: keys - String[] catalog keys that are on the page (today's menu / highlights).
On Output: Set<String> of up to DISH_VIEWS_TOP_N keys, each with at least
           DISH_VIEWS_MIN_SHOWN views, most viewed first; empty Set before the counts load.
---------------------*/
function popularDishKeys(keys) {
    if (!dishViewCounts) return new Set();
    const seen = new Set();
    const ranked = (keys || []).filter(k => {
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return Number(dishViewCounts[k]) >= DISH_VIEWS_MIN_SHOWN;
    }).sort((a, b) => Number(dishViewCounts[b]) - Number(dishViewCounts[a]));
    return new Set(ranked.slice(0, DISH_VIEWS_TOP_N));
}

/*-------------------
Purpose: Put a small "Πιο δημοφιλές / Most popular" badge (hand-drawn Matzourana icon)
         next to the top viewed dishes in the daily table (menu page) and the highlights
         notebook (home page).
On Input: none. Uses dishViewCounts, currentDailyMenu, currentHighlights, getLang().
On Output: none.
Side effects: removes old .popular-badge spans, then adds one for each popular dish.
          On the daily menu table the badge is a sibling after the dish link; in the
          highlights notepad it is appended inside .nb-dish-title, under the name.
          Each list ranks its own dishes. The link text stays the dish name. Safe to
          call before the counts arrive (does nothing).
---------------------*/
function markPopularDishes() {
    if (!dishViewCounts) return;
    const lang = getLang();
    const label = lang === 'en' ? 'Most popular' : 'Πιο δημοφιλές';
    const lists = [
        { box: document.getElementById('daily-menu-table'), keys: typeof currentDailyMenu !== 'undefined' ? currentDailyMenu : [] },
        { box: document.querySelector('.nb-redesign .nb-dishes') || document.getElementById('daily-highlights-body'), keys: typeof currentHighlights !== 'undefined' ? currentHighlights : [] }
    ];
    lists.forEach(({ box, keys }) => {
        if (!box) return;
        box.querySelectorAll('.popular-badge').forEach(b => b.remove());
        popularDishKeys(keys.filter(hasDishPage)).forEach(key => {
            const link = box.querySelector('a.dish-page-link[href="' + dishPagePath(key) + '"]');
            if (!link) return;
            const badge = document.createElement('span');
            badge.className = 'popular-badge';
            badge.title = label + ' – ' + dishViewCounts[key] + (lang === 'en' ? ' views' : ' προβολές');
            badge.innerHTML = '<img class="popular-icon" src="Logos/dish/views.webp" alt="" width="17" height="12" decoding="async">' + label;
            const title = link.closest('.nb-dish-title');
            if (title) title.appendChild(badge);
            else link.insertAdjacentElement('afterend', badge);
        });
    });
}

/*-------------------
Purpose: Tell the admin page which dishes are on today's menu (Firebase
         'matzourana_daily' = { updatedAt, keys }).
On Input: none. Data: currentDailyMenu.
On Output: Boolean - true when written.
Notes: Runs on the home page only (decision D5), only on the live site
       (isLiveSite: local previews never write), and only when the Firebase SDK
       is loaded and initialised (initRatingWidget).
---------------------*/
function publishDailyMenuToFirebase() {
    if (!isLiveSite()) return false;
    if (typeof firebase === "undefined" || !firebase.apps.length) return false;
    const keys = (currentDailyMenu || []).filter(Boolean);
    firebase.database().ref("matzourana_daily").set({ updatedAt: new Date().toISOString(), keys });
    return true;
}

/*-------------------
Purpose: Add the Menu JSON-LD (schema.org) for Google, generated from the same data
         the visitor sees: today's daily dishes (menuCatalog + currentDailyMenu +
         dishImageMap) and the static price tables (appetizers, salads, potatoes, grilled).
On Input: menuUrl - String, the page URL the Menu belongs to (its @id is menuUrl + '#menu').
On Output: none.
Side effects: appends <script type="application/ld+json" id="menu-schema"> to <head>.
          Does nothing when the page has no menu tables.
---------------------*/
function buildMenuSchema(menuUrl) {
    if (!document.getElementById('appetizers') && !document.getElementById('daily-menu-table')) return;
    try {
        const BASE = 'https://www.matzourana.gr/';
        const item = (el, en, p, img) => {
            const g = splitDishText(el), e = splitDishText(en), pr = parsePrice(p);
            if (!g.name || !pr) return null;
            const it = {
                '@type': 'MenuItem',
                'name': g.name,
                'description': (g.desc ? g.desc + '. ' : '') + g.name + ' στην Καλλιθέα – Matzourana, Δημοσθένους 48.',
                'offers': { '@type': 'Offer', 'price': pr, 'priceCurrency': 'EUR' }
            };
            if (e.name && e.name !== g.name) it.alternateName = e.name;
            if (img) it.image = BASE + 'DishImages/' + img;
            return it;
        };
        const sections = [];
        const addSection = (nameEl, nameEn, items) => {
            items = items.filter(Boolean);
            if (items.length) sections.push({ '@type': 'MenuSection', 'name': nameEl, 'alternateName': nameEn, 'hasMenuItem': items });
        };
        // Daily dishes (same grouping as the daily menu table)
        const groups = {};
        currentDailyMenu.forEach(k => {
            const d = menuCatalog[k];
            if (!d || !d.el) return;
            const ph = dishPhotoOf(k);
            const img = ph ? ph.file : null;
            (groups[d.category] = groups[d.category] || []).push(item(d.el, d.en, d.price, img));
        });
        Object.keys(DAILY_CATEGORY_LABELS).forEach(c => {
            if (groups[c]) addSection('Πιάτα Ημέρας – ' + DAILY_CATEGORY_LABELS[c].el, 'Daily Dishes – ' + DAILY_CATEGORY_LABELS[c].en, groups[c]);
        });
        // Static food price tables
        ['appetizers', 'salads', 'potatoes', 'grilled-dishes'].forEach(id => {
            const box = document.getElementById(id);
            if (!box) return;
            const th = box.querySelector('th.lang');
            const items = [];
            box.querySelectorAll('tr').forEach(tr => {
                const td = tr.querySelectorAll('td');
                if (td.length < 2 || !td[0].hasAttribute('data-el')) return;
                items.push(item(td[0].getAttribute('data-el'), td[0].getAttribute('data-en'), td[1].textContent, null));
            });
            addSection(th ? th.getAttribute('data-el') : id, th ? th.getAttribute('data-en') : id, items);
        });
        const menu = {
            '@context': 'https://schema.org',
            '@type': 'Menu',
            '@id': (menuUrl || BASE) + '#menu',
            'name': 'Μενού Matzourana Καλλιθέα – Μαγειρευτά, Πιάτα Ημέρας & Ψητά',
            'inLanguage': 'el',
            'hasMenuSection': sections
        };
        const tag = document.createElement('script');
        tag.type = 'application/ld+json';
        tag.id = 'menu-schema';
        tag.text = JSON.stringify(menu);
        document.head.appendChild(tag);
    } catch (err) {
        console.warn('Menu schema not generated', err);
    }
}

// ===== DISH VIDEOS (menu page exhibition) =====

/*-------------------
Purpose: List today's dish videos: keys of the daily menu that have a video.
On Input: none. Data: currentDailyMenu + dishVideoCatalog.
On Output: Array of { key, src, titleEl, titleEn }.
---------------------*/
function getActiveDishVideos() {
    return currentDailyMenu
        .filter(key => dishVideoCatalog[key])
        .map(key => Object.assign({ key }, dishVideoCatalog[key]));
}

/*-------------------
Purpose: Build the two video cards of the dishes exhibition: today's dishes (left)
         and making-of (right).
On Input: none. Data: getActiveDishVideos(), makingVideoCatalog; language getLang().
On Output: none.
Side effects: replaces the contents of .video-panels; hides .dishes-exhibition when
          there is nothing to show. The card labels are written in the current
          language (they are re-built on 'languageChange').
---------------------*/
function renderDishVideos() {
    const container = document.querySelector('.video-panels');
    if (!container) return;
    const lang = getLang();
    container.innerHTML = '';

    const activeVideos = getActiveDishVideos();
    if (activeVideos.length > 0) {
        const dailyCard = document.createElement('div');
        dailyCard.className = 'video-card';
        dailyCard.onclick = () => zoomDailyDishesSequence(0);
        dailyCard.innerHTML = `
            <video muted autoplay loop playsinline>
                <source src="${activeVideos[0].src}" type="video/mp4">
            </video>
            <div class="play-overlay">▶</div>
            <div class="panel-label lang" data-el="Πιάτα Ημέρας" data-en="Daily Dishes">${lang === 'en' ? 'Daily Dishes' : 'Πιάτα Ημέρας'}</div>
        `;
        container.appendChild(dailyCard);
    }
    if (makingVideoCatalog.length > 0) {
        const makingCard = document.createElement('div');
        makingCard.className = 'video-card';
        makingCard.onclick = () => zoomMakingSequence(0);
        makingCard.innerHTML = `
            <video muted autoplay loop playsinline>
                <source src="${makingVideoCatalog[0].src}" type="video/mp4">
            </video>
            <div class="play-overlay">▶</div>
            <div class="panel-label lang"
              data-el="Παρασκευή Πιάτων και Δημιουργίες από την Matzourana"
              data-en="Matzourana Dishes Making Off and Creations">${lang === 'en' ? 'Matzourana Dishes Making Off and Creations' : 'Παρασκευή Πιάτων και Δημιουργίες από την Matzourana'}</div>
        `;
        container.appendChild(makingCard);
    }
    const exhibition = document.querySelector('.dishes-exhibition');
    if (exhibition) exhibition.style.display = container.children.length > 0 ? 'block' : 'none';
}

/*-------------------
Purpose: Play today's dish videos one after the other in a video lightbox.
On Input: startIndex - Number (default 0).
On Output: none.
---------------------*/
function zoomDailyDishesSequence(startIndex = 0) {
    const activeVideos = getActiveDishVideos();
    if (activeVideos.length === 0) return;
    openVideoSequence(activeVideos, startIndex);
}

/*-------------------
Purpose: Play the making-of videos one after the other in a video lightbox.
On Input: startIndex - Number (default 0).
On Output: none.
---------------------*/
function zoomMakingSequence(startIndex = 0) {
    if (makingVideoCatalog.length === 0) return;
    openVideoSequence(makingVideoCatalog, startIndex);
}

/*-------------------
Purpose: Style text of the round ‹ › buttons of the video lightbox.
On Input: none.
On Output: String, CSS declarations.
---------------------*/
function videoNavButtonStyle() {
    return 'background: rgba(255,255,255,0.15); border: none; color: white; width: 44px; height: 44px; border-radius: 50%;' +
        'font-size: 1.7rem; cursor: pointer; display: flex; align-items: center; justify-content: center;';
}

/*-------------------
Purpose: Video lightbox that plays a list of videos with title, counter, ‹ › buttons,
         and moves on by itself when a video ends.
On Input: videoList - Array of { src, titleEl, titleEn }; startIndex - Number (default 0).
On Output: none.
Side effects: adds/replaces <div id="zoom-lightbox">; click outside the video closes it.
---------------------*/
function openVideoSequence(videoList, startIndex = 0) {
    let current = startIndex % videoList.length;
    const existing = document.getElementById('zoom-lightbox');
    if (existing) existing.remove();

    const lightbox = document.createElement('div');
    lightbox.id = 'zoom-lightbox';
    lightbox.style.cssText = 'position: fixed; inset: 0; background: rgba(0, 0, 0, 0.95); display: flex; flex-direction: column;' +
        'justify-content: center; align-items: center; z-index: 99999; cursor: zoom-out; padding: 16px; box-sizing: border-box;';
    lightbox.onclick = (e) => {
        if (e.target === lightbox) {
            const vid = lightbox.querySelector('video');
            if (vid) { vid.pause(); vid.src = ""; }
            lightbox.remove();
        }
    };

    const title = document.createElement('div');
    title.style.cssText = "color: white; font-size: 1.2rem; margin-bottom: 14px; text-align: center; font-family: 'Montserrat', sans-serif; max-width: 90%; line-height: 1.4;";
    lightbox.appendChild(title);

    const video = document.createElement('video');
    video.controls = true;
    video.autoplay = true;
    video.playsInline = true;
    video.style.cssText = 'max-width: 92%; max-height: 72vh; border-radius: 12px; background: #000; box-shadow: 0 12px 40px rgba(0,0,0,0.6);';
    video.onclick = (e) => e.stopPropagation();
    lightbox.appendChild(video);

    const nav = document.createElement('div');
    nav.style.cssText = 'display: flex; gap: 14px; margin-top: 18px; align-items: center;';
    const counter = document.createElement('span');
    counter.style.cssText = 'color: #ccc; font-size: 0.95rem; min-width: 60px; text-align: center;';
    const prevBtn = document.createElement('button');
    prevBtn.textContent = '‹';
    prevBtn.style.cssText = videoNavButtonStyle();
    prevBtn.onclick = (e) => { e.stopPropagation(); playVideo(current - 1); };
    const nextBtn = document.createElement('button');
    nextBtn.textContent = '›';
    nextBtn.style.cssText = videoNavButtonStyle();
    nextBtn.onclick = (e) => { e.stopPropagation(); playVideo(current + 1); };
    nav.appendChild(prevBtn);
    nav.appendChild(counter);
    nav.appendChild(nextBtn);
    lightbox.appendChild(nav);

    /*-------------------
    Purpose: Show video number `index` of the list (wraps around both ways).
    On Input: index - Number.
    On Output: none. Side effects: title (current language), counter, video source.
    ---------------------*/
    function playVideo(index) {
        current = (index + videoList.length) % videoList.length;
        const item = videoList[current];
        title.textContent = getLang() === 'en' ? item.titleEn : item.titleEl;
        counter.textContent = `${current + 1} / ${videoList.length}`;
        video.src = item.src;
        video.load();
        video.play().catch(() => {});
    }

    video.addEventListener('ended', () => playVideo(current + 1));
    playVideo(current);
    document.body.appendChild(lightbox);
}


// ===== SEASONAL MESSAGES & THEMES (data: matzourana_messages.js) =====
const SEASONAL_THEME_STYLES = {
    'notice': 'font-weight: bold; color: #4A5D4A;',
    'urgent': 'font-weight: bold; color: #8B3A3A;',
    'plain': '',
    'tree-love': ''
};

/*-------------------
Purpose: Make a calendar day from a 'MM-DD' text in a given year; a day past the end of
         the month (e.g. '02-29' in a normal year) becomes the last day of that month.
On Input: year - Number; mmdd - String 'MM-DD'.
On Output: Date at 00:00.
---------------------*/
function dayFromMonthDay(year, mmdd) {
    const [m, d] = mmdd.split('-').map(Number);
    const last = makeDay(year, m + 1, 0).getDate();
    return makeDay(year, m, Math.min(d, last));
}

/*-------------------
Purpose: Turn one message rule into the concrete date window for the current year
         (and the previous/next year for ranges that wrap over New Year), including the
         early-announcement days.
On Input: rule - Object from seasonalMessages (type fixed|once|easter|nthWeekday|weekly|manual);
          today - Date (Athens calendar day).
On Output: { show:Date, from:Date, to:Date, reopen:Date } for the window that is live
           today, else the next upcoming one; null if the rule cannot apply
           (manual, or weekly on another weekday → weekly is today..today when it matches).
Used by: getActiveMessages, isShopClosedToday, applySeasonalTheme.
---------------------*/
function resolveRuleRange(rule, today) {
    if (!rule) return null;
    const y = today.getFullYear();
    const pairs = [];
    if (rule.type === 'fixed') {
        [y - 1, y, y + 1].forEach(yy => {
            const from = dayFromMonthDay(yy, rule.from);
            let to = dayFromMonthDay(yy, rule.to);
            if (toIsoDay(to) < toIsoDay(from)) to = dayFromMonthDay(yy + 1, rule.to);
            pairs.push([from, to]);
        });
    } else if (rule.type === 'once') {
        const f = rule.from.split('-').map(Number), t = rule.to.split('-').map(Number);
        pairs.push([makeDay(f[0], f[1], f[2]), makeDay(t[0], t[1], t[2])]);
    } else if (rule.type === 'easter') {
        [y, y + 1].forEach(yy => {
            const e = getOrthodoxEaster(yy);
            pairs.push([addDays(e, rule.from || 0), addDays(e, rule.to || 0)]);
        });
    } else if (rule.type === 'nthWeekday') {
        [y, y + 1].forEach(yy => {
            const base = nthWeekdayOfMonth(yy, rule.month, rule.weekday, rule.n);
            pairs.push([addDays(base, rule.from || 0), addDays(base, rule.to || 0)]);
        });
    } else if (rule.type === 'weekly') {
        if ((rule.weekdays || []).indexOf(today.getDay()) >= 0) pairs.push([today, today]);
    } else {
        return null; // 'manual': only with forceOn
    }
    const windows = pairs.map(([from, to]) => ({ show: addDays(from, -(rule.showBefore || 0)), from, to, reopen: addDays(to, 1) }));
    const live = windows.find(w => isDateInRange(today, w.show, w.to));
    if (live) return live;
    const next = windows.filter(w => toIsoDay(w.show) > toIsoDay(today)).sort((a, b) => (toIsoDay(a.show) < toIsoDay(b.show) ? -1 : 1))[0];
    return next || null;
}

/*-------------------
Purpose: Decide whether one message / theme entry is live today and with which dates.
On Input: entry - Object (seasonalMessages or seasonalThemes item); today - Date.
On Output: the resolved window { show, from, to, reopen }, or null when not live.
Rules: live if forceOn (window of the rule if it is live, else today only), or
       enabled AND today is within show..to.
---------------------*/
function getLiveWindow(entry, today) {
    if (entry.forceOn) {
        const r = resolveRuleRange(entry.rule, today);
        return (r && isDateInRange(today, r.show, r.to)) ? r : { show: today, from: today, to: today, reopen: addDays(today, 1) };
    }
    if (!entry.enabled) return null;
    const r = resolveRuleRange(entry.rule, today);
    return (r && isDateInRange(today, r.show, r.to)) ? r : null;
}

/*-------------------
Purpose: Pick which seasonal / holiday messages are live right now, one winner per slot.
On Input: today - Date (Athens calendar day; default getAthensToday());
          messages - Array (default seasonalMessages).
On Output: Object keyed by slot, e.g. { header:[msg], notice:[msg,msg], specials:[msg] },
           each msg a copy carrying `range` (its resolved dates for the placeholders).
Rules: per slot sort by priority desc, then shortest range; keep SEASONAL_MAX_PER_SLOT
       (notice: 2, others: 1). Entries without both el and en are refused (warning).
---------------------*/
function getActiveMessages(today, messages) {
    today = today || getAthensToday();
    messages = messages || (typeof seasonalMessages !== 'undefined' ? seasonalMessages : []);
    const bySlot = {};
    messages.forEach(m => {
        if (!m.el || !m.en) { console.warn('Seasonal message without el/en skipped:', m.id); return; }
        const range = getLiveWindow(m, today);
        if (!range) return;
        (bySlot[m.slot] = bySlot[m.slot] || []).push(Object.assign({}, m, { range }));
    });
    const span = r => (r.to - r.from);
    Object.keys(bySlot).forEach(slot => {
        bySlot[slot].sort((a, b) => (b.priority - a.priority) || (span(a.range) - span(b.range)));
        const max = (typeof SEASONAL_MAX_PER_SLOT !== 'undefined' && SEASONAL_MAX_PER_SLOT[slot]) || 1;
        bySlot[slot] = bySlot[slot].slice(0, max);
    });
    return bySlot;
}

/*-------------------
Purpose: The texts of one live message with its placeholders filled.
On Input: msg - Object from getActiveMessages (with .range); today - Date.
On Output: { el:String, en:String }.
---------------------*/
function getMessageTexts(msg, today) {
    const r = msg.range;
    const values = {
        from: formatDayMonth(r.from), to: formatDayMonth(r.to), reopen: formatDayMonth(r.reopen),
        year: r.from.getFullYear(), nextYear: r.from.getFullYear() + 1, date: formatDayMonth(today)
    };
    return { el: fillPlaceholders(msg.el, values), en: fillPlaceholders(msg.en, values) };
}

/*-------------------
Purpose: Build the HTML element(s) of one message for the notice / specials slots:
         the bilingual text, plus optional picture and YouTube thumbnails.
On Input: msg - Object (live message); texts - { el, en }; lang - 'el' | 'en'.
On Output: DocumentFragment.
---------------------*/
function buildMessageElement(msg, texts, lang) {
    const frag = document.createDocumentFragment();
    const p = document.createElement('p');
    p.className = 'lang seasonal-message';
    p.dataset.messageId = msg.id;
    const style = SEASONAL_THEME_STYLES[msg.theme] || '';
    if (style) p.setAttribute('style', style);
    p.setAttribute('data-el', texts.el);
    p.setAttribute('data-en', texts.en);
    p.innerHTML = lang === 'en' ? texts.en : texts.el;
    frag.appendChild(p);
    if (msg.image) {
        const img = document.createElement('img');
        img.src = msg.image;
        img.alt = texts.el;
        img.style.maxWidth = '100%';
        frag.appendChild(img);
    }
    if (msg.youtube && msg.youtube.length) {
        const box = document.createElement('div');
        box.className = 'yt-previews';
        msg.youtube.forEach(id => {
            const a = document.createElement('a');
            a.href = 'https://youtube.com/shorts/' + id;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.className = 'yt-preview';
            const img = document.createElement('img');
            img.src = 'https://img.youtube.com/vi/' + id + '/hqdefault.jpg';
            img.alt = 'YouTube Shorts Preview';
            img.className = 'yt-thumb';
            a.appendChild(img);
            box.appendChild(a);
        });
        frag.appendChild(box);
    }
    return frag;
}

/*-------------------
Purpose: Show the live seasonal / holiday / closure messages in their places on the
         page (header greeting, home notice, specials line, specials heading), always
         bilingual and in the visitor's current language.
On Input: none. Language getLang(); date getAthensToday() (?testDate= previews).
          Data: seasonalMessages (matzourana_messages.js).
On Output: none.
Side effects: fills #seasonal-header, #seasonal-notice, #seasonal-specials and the
          #specials-title override with elements of class "lang" + data-el / data-en
          (placeholders already filled), plus optional image / YouTube thumbnails;
          empties a slot when nothing is live; the specials line stays empty on closed
          days (Mondays, holiday closures). Missing slots on a page are skipped.
          At the end it calls styleXmasHeaderWish(), so the header message gets the
          Christmas wish style (and the pencil tree) while body.mz-xmas is live.
Used by: initPage() on every page, and the 'languageChange' event.
---------------------*/
function renderSeasonalMessages() {
    if (typeof seasonalMessages === 'undefined') return;
    const today = getAthensToday();
    const lang = getLang();
    const active = getActiveMessages(today);

    const header = document.getElementById('seasonal-header');
    if (header) {
        const msg = (active.header || [])[0];
        if (msg) {
            const texts = getMessageTexts(msg, today);
            header.className = (msg.theme === 'tree-love' ? 'tree-love ' : '') + 'lang';
            header.setAttribute('data-el', texts.el);
            header.setAttribute('data-en', texts.en);
            header.innerHTML = lang === 'en' ? texts.en : texts.el;
            header.style.display = '';
        } else {
            header.removeAttribute('data-el');
            header.removeAttribute('data-en');
            header.innerHTML = '';
            header.style.display = 'none';
        }
    }
    const closedToday = isShopClosedToday(today).closed;
    ['notice', 'specials'].forEach(slot => {
        const box = document.getElementById('seasonal-' + slot);
        if (!box) return;
        box.innerHTML = '';
        if (slot === 'specials' && closedToday) return;   // no specials line (e.g. "Καλή Κυριακή") on a closed day
        (active[slot] || []).forEach(msg => box.appendChild(buildMessageElement(msg, getMessageTexts(msg, today), lang)));
    });
    const title = document.getElementById('specials-title');
    if (title) {
        if (!title.hasAttribute('data-default-el')) {
            title.setAttribute('data-default-el', title.getAttribute('data-el'));
            title.setAttribute('data-default-en', title.getAttribute('data-en'));
        }
        const msg = (active.specialsTitle || [])[0];
        const texts = msg ? getMessageTexts(msg, today)
            : { el: title.getAttribute('data-default-el'), en: title.getAttribute('data-default-en') };
        title.setAttribute('data-el', texts.el);
        title.setAttribute('data-en', texts.en);
        title.innerHTML = '<strong>' + (lang === 'en' ? texts.en : texts.el) + '</strong>';
    }
    styleXmasHeaderWish();

}

/*-------------------
Purpose: Say whether Matzourana is closed today: every Monday, or a live message
         with closesShop:true whose from..to covers today (announcement days don't count).
On Input: today - Date (default getAthensToday()).
On Output: { closed:Boolean, reason:'monday'|'message'|null, message:Object|null,
             texts:{el,en}|null }.
Used by: renderDailyHighlights (hides dishes and shows the closed text; on Mondays the
         Monday video as today).
---------------------*/
function isShopClosedToday(today) {
    today = today || getAthensToday();
    if (today.getDay() === 1) return { closed: true, reason: 'monday', message: null, texts: null };
    const list = typeof seasonalMessages !== 'undefined' ? seasonalMessages : [];
    for (const m of list) {
        if (!m.closesShop || !m.el || !m.en) continue;
        const range = getLiveWindow(m, today);
        if (range && isDateInRange(today, range.from, range.to)) {
            const msg = Object.assign({}, m, { range });
            return { closed: true, reason: 'message', message: msg, texts: getMessageTexts(msg, today) };
        }
    }
    return { closed: false, reason: null, message: null, texts: null };
}

/*-------------------
Purpose: Switch the header logo video to the live seasonal theme (autumn, winter,
         spring, summer, and the holiday sets when enabled), optionally a different
         video for every weekday.
On Input: none. Data: seasonalThemes (matzourana_messages.js); date getAthensToday().
On Output: none.
Side effects: changes the <source> of .logo-video only when it differs from the
          current file (no reload otherwise); then drops the autumn poster and starts the
          new video through playLogoVideoWhenReady (after page load, not for reduced motion).
          If the theme lists logoPosters (same order as logoVideos), the poster of the chosen
          video is set; otherwise the poster is removed as before.
          Replaces the old #logoVideo code that threw a TypeError on every visit.
          Also calls applySeasonalDecor() first, so the falling header decor follows the
          season even when the logo video is missing or reduced motion is on.
---------------------*/
function applySeasonalTheme() {
    applySeasonalDecor();
    if (typeof seasonalThemes === 'undefined') return;
    const video = document.querySelector('.logo-video');
    const source = video && video.querySelector('source');
    if (!source) return;
    const today = getAthensToday();
    const live = seasonalThemes
        .map(t => ({ t, r: getLiveWindow(t, today) }))
        .filter(x => x.r && x.t.logoVideos && x.t.logoVideos.length)
        .sort((a, b) => (b.t.priority - a.t.priority) || ((a.r.to - a.r.from) - (b.r.to - b.r.from)));
    if (!live.length) return;
    const theme = live[0].t;
    const index = theme.rotateByWeekday ? today.getDay() % theme.logoVideos.length : 0;
    const file = theme.logoVideos[index];
    if (source.getAttribute('src') !== file) {
        source.setAttribute('src', file);
        // A theme may give a still poster per video (theme_xmas: first frame of each xmas video),
        // shown before the video starts and kept for visitors who ask for reduced motion.
        const poster = theme.logoPosters && theme.logoPosters[index];
        if (poster) video.setAttribute('poster', poster);
        else video.removeAttribute('poster');
        video.load();
        playLogoVideoWhenReady(video);
    }
}

/*-------------------
Purpose: Find the logo theme that is live today (the same choice as applySeasonalTheme).
On Input: none. Data: seasonalThemes (matzourana_messages.js); date getAthensToday().
On Output: Object|null - the winning seasonalThemes entry, or null when none is live.
Used by: isXmasDecorLive().
---------------------*/
function getLiveLogoTheme() {
    if (typeof seasonalThemes === 'undefined') return null;
    const today = getAthensToday();
    const live = seasonalThemes
        .map(t => ({ t, r: getLiveWindow(t, today) }))
        .filter(x => x.r && x.t.logoVideos && x.t.logoVideos.length)
        .sort((a, b) => (b.t.priority - a.t.priority) || ((a.r.to - a.r.from) - (b.r.to - b.r.from)));
    return live.length ? live[0].t : null;
}

/*-------------------
Purpose: Say whether the Christmas page decor (body.mz-xmas: garland, greeting, gentle
         greeting, title touches; the existing winter snow stays) should be on. It is on exactly when the xmas logo
         theme is the live header theme, so theme_xmas in matzourana_messages.js
         (enabled / dates) is the single switch for videos and decor.
On Input: none.
On Output: Boolean - true when the live logo theme is theme_xmas.
Used by: applySeasonalDecor(); js/mz-xmas.js on the dish pages (its own copy).
---------------------*/
function isXmasDecorLive() {
    const theme = getLiveLogoTheme();
    return !!theme && theme.id === 'theme_xmas';
}

/*-------------------
Purpose: Give the seasonal header message (#seasonal-header) the Christmas wish style
         while the Christmas decor is live (body.mz-xmas): class mz-xmas-wish (Mynerve,
         cream-gold, see matzourana_styles.css), the leading 🎄 emoji replaced by the small
         pencil-sketch tree Logos/xmas/xmas-tree-tiers-art.webp, and the trailing ✨ removed.
         Works for the Greek and the English text. When mz-xmas is not live, the class and
         the tree are removed and the message text is put back from data-el / data-en.
On Input: none. Reads #seasonal-header (data-el / data-en set by renderSeasonalMessages)
          and body.mz-xmas (set by applySeasonalDecor).
On Output: none.
Side effects: changes #seasonal-header innerHTML and class list.
Used by: renderSeasonalMessages(), applySeasonalDecor().
---------------------*/
function styleXmasHeaderWish() {
    const header = document.getElementById('seasonal-header');
    if (!header || !document.body) return;
    const on = document.body.classList.contains('mz-xmas');
    const lang = document.documentElement.lang === 'en' ? 'en' : 'el';
    const text = header.getAttribute('data-' + lang);
    header.classList.toggle('mz-xmas-wish', on);
    if (text === null) return;
    if (!on) {
        if (header.innerHTML !== text) header.innerHTML = text;
        return;
    }
    const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    let t = text.trim().replace(/\s*✨\s*$/u, '');
    let html;
    if (t.startsWith('🎄')) {
        t = t.replace(/^🎄\uFE0F?\s*/u, '');
        html = '<img class="mz-xmas-wish-tree" src="Logos/xmas/xmas-tree-tiers-art.webp" alt="" width="199" height="400" decoding="async"> ' + esc(t);
    } else {
        html = esc(t);
    }
    if (header.innerHTML !== html) header.innerHTML = html;
}

/*-------------------
Purpose: Tag the page with the current seasonal falling-decor set so the CSS can
         switch the header decorations by itself: winter snow from 1 December to
         the end of February (Athens time), and the existing autumn leaves otherwise.
On Input: none. Date getAthensToday() (?testDate= previews).
On Output: none.
Side effects: sets document.body dataset.season to 'winter' or 'autumn'. The
          falling motion itself stays in CSS and is turned off when the visitor
          asks for reduced motion.
          Also adds / removes the class mz-xmas on <body> (Christmas decor, see
          isXmasDecorLive), so the decor follows the same switch as the xmas videos.
          Then calls styleXmasHeaderWish() so the header message style follows mz-xmas.
Used by: applySeasonalTheme().
---------------------*/
function applySeasonalDecor() {
    if (!document.body) return;
    const month = getAthensToday().getMonth() + 1;
    document.body.dataset.season = (month === 12 || month === 1 || month === 2) ? 'winter' : 'autumn';
    document.body.classList.toggle('mz-xmas', isXmasDecorLive());
    styleXmasHeaderWish();

}

// ===== HOME =====

/*-------------------
Purpose: Seasonal YouTube Shorts for the Monday notebook: which Short plays inline after
         the sleeping Matzourana video (Videos/Matzourana_Monday.mp4), per live logo theme.
On Input: none (constant table, keyed by theme id from matzourana_messages.js).
On Output: Object - themeId -> { id: YouTube video id, el: Greek title, en: English title }.
          theme_xmas (12-15..01-06) -> "Let Christmas Ride On!" (i0nDRwIKk6w);
          theme_winter_december (12-01..12-31) and theme_winter_january (01-01..02-29)
          -> "Winter Hero Matzourana" (Y2sTOF5MLqk).
Used by: getMondayShorts().
---------------------*/
const MONDAY_SHORTS = {
    theme_xmas: { id: 'i0nDRwIKk6w', el: 'Ας έρθουν τα Χριστούγεννα! 🎄', en: 'Let Christmas Ride On! 🎄' },
    theme_winter_december: { id: 'Y2sTOF5MLqk', el: 'Η Χειμερινή Ηρωίδα ❄️', en: 'Winter Hero Matzourana ❄️' },
    theme_winter_january: { id: 'Y2sTOF5MLqk', el: 'Η Χειμερινή Ηρωίδα ❄️', en: 'Winter Hero Matzourana ❄️' }
};

/*-------------------
Purpose: Featured videos for specific days, shown first in the home notebook, in the same
         place as the inline YouTube Shorts. Automatic end after the given Athens dates.
On Input: none (constant table).
On Output: Array of video objects.
          type: 'video'   -> src (self-hosted video), poster, hasAudio;
          type: 'youtube' -> id (YouTube video id).
          from / to: inclusive Athens dates 'YYYY-MM-DD'; el / en: titles.
Used by: renderFeaturedDayVideos().
---------------------*/
const FEATURED_DAY_VIDEOS = [
    {
        type: 'video',
        src: 'Videos/newyear-2027-site.mp4?v=20270101e',
        poster: 'Videos/newyear-2027-site-poster.jpg?v=20270101e',
        hasAudio: true,
        from: '2027-01-01',
        to: '2027-01-01',
        el: 'Matzourana 2027 – Καλή Χρονιά!',
        en: 'Happy New Year 2027!'
    }
];

/*-------------------
Purpose: Keep clicks on a featured video inside the notebook from opening the menu.
On Input: e - the click Event bubbling up to the video wrapper.
On Output: none (stops propagation; default link behaviour is preserved).
Used by: startFeaturedSiteVideo().
---------------------*/
function stopFeaturedVideoClick(e) {
    e.stopPropagation();
}

/*-------------------
Purpose: Handle a browser refusing to autoplay a featured video.
On Input: none. Called when the video's play() promise is rejected.
On Output: none. The poster and any existing state remain visible.
Used by: playFeaturedSiteVideo().
---------------------*/
function ignoreFeaturedVideoPlayError() {}

/*-------------------
Purpose: Start or resume a featured self-hosted video.
On Input: player - HTMLVideoElement.
On Output: none. Starts playback; if the browser blocks it, the video keeps showing
          its poster or current frame.
Used by: startFeaturedSiteVideo() and its sound toggle; placeFeaturedDayVideosForWidth().
---------------------*/
function playFeaturedSiteVideo(player) {
    const promise = player.play();
    if (promise && typeof promise.catch === 'function') {
        promise.catch(ignoreFeaturedVideoPlayError);
    }
}

/*-------------------
Purpose: Build a self-hosted, muted, looping featured video with its title and, if it has
         audio, a small sound on/off button.
On Input: wrap - Element already attached to the page;
          lang - 'el' | 'en';
          video - FEATURED_DAY_VIDEOS entry with src, poster, hasAudio, el and en.
On Output: none. Adds the title, HTML5 video and optional sound button, and starts autoplay.
Used by: renderFeaturedDayVideos().
---------------------*/
function startFeaturedSiteVideo(wrap, lang, video) {
    wrap.classList.add('nb-featured-site-video');
    const title = document.createElement('p');
    title.className = 'nb-xs-title lang';
    title.setAttribute('data-el', video.el);
    title.setAttribute('data-en', video.en);
    title.textContent = lang === 'en' ? video.en : video.el;
    wrap.appendChild(title);

    const player = document.createElement('video');
    player.setAttribute('autoplay', '');
    player.setAttribute('muted', '');
    player.setAttribute('loop', '');
    player.setAttribute('playsinline', '');
    player.autoplay = true;
    player.defaultMuted = true;
    player.muted = true;
    player.loop = true;
    player.playsInline = true;
    player.preload = 'metadata';
    player.setAttribute('poster', video.poster);
    player.setAttribute('aria-label', lang === 'en' ? video.en : video.el);
    player.src = video.src;
    wrap.appendChild(player);

    if (video.hasAudio) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'nb-featured-sound lang';
        /*-------------------
        Purpose: Show whether the next click turns the featured video's sound on or off.
        On Input: none. Reads player.muted and the current language through getLang().
        On Output: none. Updates the sound button's bilingual label and aria-pressed state.
        ---------------------*/
        function updateFeaturedSoundLabel() {
            button.setAttribute('data-el', player.muted ? '🔇 Ενεργοποίηση ήχου' : '🔊 Απενεργοποίηση ήχου');
            button.setAttribute('data-en', player.muted ? '🔇 Turn sound on' : '🔊 Turn sound off');
            button.textContent = button.getAttribute(getLang() === 'en' ? 'data-en' : 'data-el');
            button.setAttribute('aria-pressed', player.muted ? 'false' : 'true');
        }
        /*-------------------
        Purpose: Turn the featured video's sound on or off.
        On Input: e - the button's click Event.
        On Output: none. Toggles player.muted, updates the button, and resumes playback if paused.
        ---------------------*/
        function toggleFeaturedSound(e) {
            e.stopPropagation();
            player.muted = !player.muted;
            if (!player.muted) player.volume = 1;
            updateFeaturedSoundLabel();
            if (player.paused) playFeaturedSiteVideo(player);
        }
        updateFeaturedSoundLabel();
        button.addEventListener('click', toggleFeaturedSound);
        wrap.appendChild(button);
    }
    wrap.addEventListener('click', stopFeaturedVideoClick);
}

/*-------------------
Purpose: Stop featured videos before the home notebook is rebuilt, so no detached video
         keeps playing audio.
On Input: none.
On Output: none. Pauses every featured self-hosted video and releases its media
          connection, so the replacement video can load.
Used by: renderDailyHighlights().
---------------------*/
function stopFeaturedSiteVideos() {
    const players = document.querySelectorAll('.nb-featured-site-video video');
    for (let i = 0; i < players.length; i++) {
        players[i].pause();
        players[i].removeAttribute('src');
        players[i].load();
    }
}

/*-------------------
Purpose: Put today's featured videos at the top of the home notebook's video area,
         before any regular Monday or seasonal YouTube video and before the dishes.
         On 2027-01-01 (Athens time), show the featured self-hosted video instead of the
         highlighted dishes. Other days keep their normal dish list.
On Input: body - the .nb-body Element of the notebook, attached to the page;
          lang - 'el' | 'en'. Date: getAthensToday() (?testDate aware).
On Output: none. Inserts the active FEATURED_DAY_VIDEOS after the closed message (if any)
          or after the weekday line. Does nothing on dates without a featured video.
          On 2027-01-01, hides the rendered .nb-dishes list without changing menu data.
Used by: renderDailyHighlights().
---------------------*/
function renderFeaturedDayVideos(body, lang) {
    const day = toIsoDay(getAthensToday());
    const videos = FEATURED_DAY_VIDEOS.filter(v => day >= v.from && day <= v.to);
    if (!videos.length) return;
    let anchor = body.querySelector(':scope > .nb-closed') || body.querySelector(':scope > .nb-day');
    if (!anchor) return;

    /*-------------------
    Purpose: Create and start one featured video after the current insertion anchor.
    On Input: v - one FEATURED_DAY_VIDEOS entry (self-hosted video or YouTube).
    On Output: none (inserts a .nb-monday-video wrapper and advances anchor to it).
    ---------------------*/
    function renderFeaturedDayVideo(v) {
        const wrap = document.createElement('div');
        wrap.className = 'nb-monday-video nb-featured-video';
        anchor.insertAdjacentElement('afterend', wrap);
        anchor = wrap;
        if (v.type === 'video') startFeaturedSiteVideo(wrap, lang, v);
        else if (v.type === 'youtube') startMondayXmasShort(wrap, lang, [v]);
    }
    videos.forEach(renderFeaturedDayVideo);
    if (day === '2027-01-01') {
        const dishes = body.querySelector(':scope > .nb-dishes');
        if (dishes) {
            dishes.hidden = true;
            dishes.style.display = 'none';
        }
    }
    placeFeaturedDayVideosForWidth();
    watchFeaturedDayVideoWidth();
    const players = document.querySelectorAll('.nb-featured-site-video video');
    for (let i = 0; i < players.length; i++) {
        if (players[i].paused) playFeaturedSiteVideo(players[i]);
    }
}

/*-------------------
Purpose: On narrow screens (max-width 600px), move the featured video out of the
         narrow highlights column so it can use the full usable width of the home page.
         On wider screens, put it back in its original place in the notebook.
         The notebook clips overflow, so a CSS breakout alone cannot show the full video.
         Paused self-hosted videos are resumed after moving.
On Input: none. Reads the featured .nb-featured-video blocks and the viewport width.
On Output: none. On narrow screens, inserts a .nb-featured-day-slot as the first child of
          the home .section-container and moves the featured videos into it, leaving a
          hidden .nb-featured-home marker where each video came from. On wider screens,
          moves each video back after its marker and removes the slot.
Used by: renderFeaturedDayVideos(), watchFeaturedDayVideoWidth().
---------------------*/
function placeFeaturedDayVideosForWidth() {
    const narrow = window.matchMedia('(max-width: 600px)').matches;
    const row = document.querySelector('#home .section-container');
    if (!row) return;

    if (narrow) {
        const videos = [...document.querySelectorAll('.nb-body .nb-featured-video')];
        if (!videos.length) return;
        let slot = row.querySelector(':scope > .nb-featured-day-slot');
        if (!slot) {
            slot = document.createElement('div');
            slot.className = 'nb-featured-day-slot';
            row.insertBefore(slot, row.firstChild);
        }
        /*-------------------
        Purpose: Move one featured video from the notebook into the full-width slot.
        On Input: video - the .nb-featured-video Element still inside .nb-body.
        On Output: none. Leaves a hidden marker in the notebook and appends the video to the slot.
        ---------------------*/
        videos.forEach(function moveFeaturedDayVideoToSlot(video) {
            const marker = document.createElement('span');
            marker.className = 'nb-featured-home';
            marker.hidden = true;
            video.parentNode.insertBefore(marker, video);
            slot.appendChild(video);
            const player = video.querySelector('video');
            if (player && video.classList.contains('nb-featured-site-video')) playFeaturedSiteVideo(player);
        });
        return;
    }

    /*-------------------
    Purpose: Put one featured video back where its marker was left in the notebook.
    On Input: marker - the hidden .nb-featured-home Element.
    On Output: none. Moves the matching video after the marker, then removes the marker.
    ---------------------*/
    document.querySelectorAll('.nb-featured-home').forEach(function restoreFeaturedDayVideo(marker) {
        const slot = row.querySelector(':scope > .nb-featured-day-slot');
        const video = slot && slot.querySelector('.nb-featured-video');
        if (video) {
            marker.insertAdjacentElement('afterend', video);
            const player = video.querySelector('video');
            if (player && video.classList.contains('nb-featured-site-video')) playFeaturedSiteVideo(player);
        }
        marker.remove();
    });
    const slot = row.querySelector(':scope > .nb-featured-day-slot');
    if (slot) slot.remove();
}

/*-------------------
Purpose: Keep the featured Reel placement in sync when the viewport crosses 600px,
         for example when a phone is rotated. Registers the listener only once.
On Input: none.
On Output: none. Calls placeFeaturedDayVideosForWidth() when the narrow-screen match changes.
Used by: renderFeaturedDayVideos().
---------------------*/
function watchFeaturedDayVideoWidth() {
    if (watchFeaturedDayVideoWidth.bound) return;
    watchFeaturedDayVideoWidth.bound = true;
    const mq = window.matchMedia('(max-width: 600px)');
    /*-------------------
    Purpose: React to the viewport crossing the 600px breakpoint.
    On Input: none.
    On Output: none. Re-runs the featured video placement.
    ---------------------*/
    const onFeaturedDayVideoWidthChange = () => placeFeaturedDayVideosForWidth();
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onFeaturedDayVideoWidthChange);
    else if (typeof mq.addListener === 'function') mq.addListener(onFeaturedDayVideoWidthChange);
}

/*-------------------
Purpose: Current hour of the day in Greek time (Europe/Athens), for the Christmas
         evening video window; ?testHour=HH (0..23) overrides it for previews.
On Input: none (reads the clock, or ?testHour= in the URL).
On Output: Number 0..23 - the Athens hour.
Used by: isXmasVideoTime().
---------------------*/
function getAthensHour() {
    const m = /[?&]testHour=(\d{1,2})(?:&|$)/.exec(location.search);
    if (m && Number(m[1]) <= 23) return Number(m[1]);
    const h = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', hourCycle: 'h23' }).format(new Date());
    return parseInt(h, 10) % 24;
}

/*-------------------
Purpose: Is the Christmas video ("Let Christmas Ride On!") on in the notebook right now?
         Christmas days are Athens dates 2026-12-15..2026-12-30: on closed days (Mondays,
         closesShop holidays) all day; on open days only 20:00-05:59 Athens time. On
         2026-12-31 00:00-05:59 the overnight slot of 30/12 also counts.
On Input: isClosed - Boolean, true when the shop is closed today (isShopClosedToday()).
          Date getAthensToday() (?testDate=), hour getAthensHour() (?testHour=).
On Output: Boolean - true when the notebook should show the inline Christmas player.
Used by: renderDailyHighlights().
---------------------*/
function isXmasVideoTime(isClosed) {
    const day = toIsoDay(getAthensToday());
    const hour = getAthensHour();
    if (day === '2026-12-31') return hour < 6;
    if (day < '2026-12-15' || day > '2026-12-30') return false;
    return !!isClosed || hour >= 20 || hour < 6;
}

/*-------------------
Purpose: Playlist for the Christmas notebook player (cycled continuously).
On Input: none. Date getAthensToday() (?testDate=).
On Output: Array of { id, el, en } - on 2026-12-21: [Let Christmas Ride On (i0nDRwIKk6w),
          Winter Hero (Y2sTOF5MLqk)]; on the other Christmas days: [Let Christmas Ride On].
Used by: renderDailyHighlights().
---------------------*/
function getXmasShorts() {
    if (toIsoDay(getAthensToday()) === '2026-12-21') return [MONDAY_SHORTS.theme_xmas, MONDAY_SHORTS.theme_winter_december];
    return [MONDAY_SHORTS.theme_xmas];
}

/*-------------------
Purpose: List the Monday notebook Shorts to play, in order, after the sleeping Matzourana
         (Mondays outside the Christmas days, e.g. 4/1 and the winter Mondays to 29/2).
On Input: none. Uses getLiveLogoTheme() (Athens day, ?testDate aware).
On Output: Array of { id, el, en } - the one-item array from MONDAY_SHORTS for the live
          theme, or [] when that theme has no Monday Short.
Used by: initMondayXmasShort(), startMondayXmasShort().
---------------------*/
function getMondayShorts() {
    const theme = (typeof getLiveLogoTheme === 'function') ? getLiveLogoTheme() : null;
    return (theme && MONDAY_SHORTS[theme.id]) ? [MONDAY_SHORTS[theme.id]] : [];
}

/*-------------------
Purpose: Remember the visitor's first tap / key press (window.mzUserGesture) so the
         inline player may start with sound.
On Input: none.
On Output: none (adds one-time pointerdown / keydown listeners, only once per page).
Used by: initMondayXmasShort(), renderDailyHighlights().
---------------------*/
function hookUserGesture() {
    if (window.mzGestureHooked) return;
    window.mzGestureHooked = true;
    const mark = () => { window.mzUserGesture = true; };
    ['pointerdown', 'keydown'].forEach(e => document.addEventListener(e, mark, { once: true, passive: true }));
}

/*-------------------
Purpose: Is the visitor asking for reduced motion (then no autoplaying Shorts)?
On Input: none.
On Output: Boolean.
Used by: initMondayXmasShort(), renderDailyHighlights().
---------------------*/
function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/*-------------------
Purpose: Monday seasonal treat inside the notebook: the sleeping Matzourana video
         (Videos/Matzourana_Monday.mp4) plays ONCE, then the same .nb-monday-video frame
         switches to the seasonal YouTube Short(s) from getMondayShorts() - Christmas:
         "Let Christmas Ride On!" (i0nDRwIKk6w); Winter: "Winter Hero Matzourana"
         (Y2sTOF5MLqk) - played inline from YouTube without leaving the site.
On Input: wrap - the .nb-monday-video element built by renderDailyHighlights;
          lang - 'el' | 'en'.
On Output: Boolean - true when the seasonal Short mode was set up (the caller then leaves
          the video without loop), false to keep the normal looping Monday video.
Side effects: only while the live logo theme has a Monday Short (theme_xmas,
          theme_winter_december, theme_winter_january) and the visitor does not ask
          for reduced motion. Remembers the first pointerdown / keydown on the page
          (window.mzUserGesture) so sound may start unmuted; on 'ended' of the Monday
          video calls startMondayXmasShort().
Used by: renderDailyHighlights() (Mondays only).
---------------------*/
function initMondayXmasShort(wrap, lang) {
    if (!getMondayShorts().length) return false;
    if (prefersReducedMotion()) return false;
    hookUserGesture();
    const video = wrap.querySelector('video');
    if (!video) return false;
    video.addEventListener('ended', () => startMondayXmasShort(wrap, lang), { once: true });
    return true;
}

/*-------------------
Purpose: Fill the .nb-monday-video frame with an inline YouTube IFrame API player that
         plays the given Shorts one after the other and cycles back to the first
         ((currentIndex + 1) % list.length) - e.g. 21/12/2026: Let Christmas Ride On
         i0nDRwIKk6w -> Winter Hero Y2sTOF5MLqk -> Christmas ...; one Short just loops -
         in the SAME 9:16 notebook frame, with title, sound and replay controls.
On Input: wrap - the .nb-monday-video element; lang - 'el' | 'en';
          shorts - optional Array of { id, el, en } (default getMondayShorts()).
On Output: none.
Side effects: adds .nb-xmas to wrap, builds title + .nb-xs-frame + controls, loads
          https://www.youtube.com/iframe_api once. Player: autoplay=1, mute=1, playsinline=1,
          rel=0, enablejsapi=1. If the visitor already tapped / pressed a key it calls
          unMute + setVolume(100) + playVideo; whenever the player is still muted the
          "🔊 Ήχος / Sound" button shows and unmutes on one tap (then hides). On ENDED it
          (or when a Short silently loops back to its start, checked every 400 ms) loads the
          next Short and updates the title, keeping the sound state; ↻ restarts from the
          first Short.
Used by: initMondayXmasShort().
---------------------*/
function startMondayXmasShort(wrap, lang, shorts) {
    if (wrap.classList.contains('nb-xmas')) return;
    const en = lang === 'en';
    const list = (shorts && shorts.length) ? shorts : getMondayShorts();
    if (!list.length) return;
    let currentIndex = 0;
    const id = 'nb-xs-player-' + Date.now();
    wrap.classList.add('nb-xmas');
    wrap.innerHTML =
        '<p class="nb-xs-title lang"></p>' +
        '<div class="nb-xs-frame"><div id="' + id + '"></div></div>' +
        '<div class="nb-xs-bar">' +
        '<button type="button" class="nb-xs-sound lang" data-el="🔊 Ήχος" data-en="🔊 Sound">' + (en ? '🔊 Sound' : '🔊 Ήχος') + '</button>' +
        '<button type="button" class="nb-xs-replay" aria-label="' + (en ? 'Replay' : 'Ξανά') + '" title="' + (en ? 'Replay' : 'Ξανά') + '">↻</button>' +
        '</div>';
    const titleP = wrap.querySelector('.nb-xs-title');
    const soundBtn = wrap.querySelector('.nb-xs-sound');
    let player = null;
    /*-------------------
    Purpose: Show list[i]'s Greek / English title above the frame.
    On Input: i - Number, index into list.
    On Output: none (sets data-el / data-en and the visible text of the title).
    ---------------------*/
    const setTitle = i => {
        titleP.dataset.el = list[i].el; titleP.dataset.en = list[i].en;
        titleP.textContent = en ? list[i].en : list[i].el;
    };
    /*-------------------
    Purpose: Load list[i] into the player and keep the current sound state.
    On Input: i - Number, index into list.
    On Output: none (updates currentIndex + title, loadVideoById; re-unmutes when the
              player was unmuted, otherwise stays muted with the sound button shown).
    ---------------------*/
    const playAt = i => {
        if (!player) return;
        const muted = player.isMuted();
        currentIndex = i; setTitle(i);
        player.loadVideoById(list[i].id);
        if (!muted) { player.unMute(); player.setVolume(100); }
        soundBtn.hidden = !muted;
    };
    setTitle(0);
    /*-------------------
    Purpose: Keep every click / tap inside the player frame (sound, replay, video) from
             reaching the parent notebook <button onclick="goToPage(...)">, which would
             otherwise navigate to the menu.
    On Input: e - the click Event bubbling up to wrap.
    On Output: none (calls stopPropagation; preventDefault for button clicks).
    ---------------------*/
    wrap.addEventListener('click', e => {
        e.stopPropagation();
        if (e.target.closest('button')) e.preventDefault();
    });
    soundBtn.addEventListener('click', () => {
        if (!player) return;
        player.unMute(); player.setVolume(100); player.playVideo();
        soundBtn.hidden = true;
    });
    wrap.querySelector('.nb-xs-replay').addEventListener('click', () => {
        if (!player) return;
        if (list.length > 1 || currentIndex !== 0) playAt(0);
        else { player.seekTo(0, true); player.playVideo(); }
    });
    const build = () => {
        if (!document.getElementById(id) || !wrap.isConnected) return;
        player = new YT.Player(id, {
            videoId: list[0].id, width: '100%', height: '100%',
            playerVars: { autoplay: 1, mute: 1, playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin },
            events: {
                onReady: e => {
                    if (window.mzUserGesture) { e.target.unMute(); e.target.setVolume(100); }
                    e.target.playVideo();
                    setTimeout(() => { soundBtn.hidden = !e.target.isMuted(); }, 600);
                },
                onStateChange: e => {
                    if (e.data === YT.PlayerState.ENDED) playAt((currentIndex + 1) % list.length);
                }
            }
        });
        // Some browsers loop a Short without ever firing ENDED: treat a jump from the
        // last ~1.5 s back to the start as the end of the current Short.
        let lastT = 0;
        const loopWatch = setInterval(() => {
            if (!wrap.isConnected) { clearInterval(loopWatch); return; }
            if (!player || typeof player.getCurrentTime !== 'function') return;
            const t = player.getCurrentTime(), d = player.getDuration();
            if (list.length > 1 && d > 0 && lastT > d - 1.5 && t < lastT - 2) { lastT = 0; playAt((currentIndex + 1) % list.length); return; }
            lastT = t;
        }, 400);
    };
    if (window.YT && window.YT.Player) { build(); return; }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { if (prev) prev(); build(); };
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
        const s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        document.head.appendChild(s);
    }
}

/*-------------------
Purpose: Flatten a highlight label: drop forced <br> so the name can wrap naturally,
         and remove a soft hyphen immediately before a <br> ("Λαχανο- <br> ντολμάδες"
         becomes "Λαχανοντολμάδες", not "Λαχανο- ντολμάδες").
On Input: html - String, possibly with <br> tags.
On Output: String, single-spaced plain text (tags other than that hyphen+br stripped
          of the breaks only; remaining markup is left as text after the br pass).
Used by: renderDailyHighlights.
---------------------*/
function flattenBreaks(html) {
    return String(html || '')
        .replace(/-\s*<br\s*\/?>\s*/gi, '')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

/*-------------------
Purpose: Draw the "today's highlights" notebook on the home page: the girl-and-notebook
         art with a Mynerve heading, the weekday line, the highlighted dishes in two
         columns (icons, name, live menuCatalog price) with the official logo as a
         watermark, and on closed days the closed message instead of dishes (Mondays:
         plus the Matzourana_Monday video; holiday closures with closesShop:true: that
         message's text).
On Input: none. Language: getLang().
          Data: currentHighlights + highlightsCatalog + menuCatalog (matzourana_data.js);
          isShopClosedToday().
On Output: none.
Side effects: builds .nb-art / .nb-body on the .daily-highlights panel (adds .nb-redesign),
          hides the legacy highlights table, and empties <tbody id="daily-highlights-body">.
          Does nothing if that element is not on the page. Then asks
          scheduleMusicStoriesFit() to re-fit the Music Stories (the notebook height
          may have changed).
          Christmas days (isXmasVideoTime(): 15/12-30/12 all day when closed, 20:00-05:59
          Athens on open days, plus 31/12 before 06:00): no sleeping Matzourana; the inline
          Christmas player (getXmasShorts(), via addXmasPlayer) goes under the closed
          message, or above the dishes on open evenings.
          Christmas closure (closedInfo.message.id === 'christmas_closure', 25-26/12):
          the closed line in the notebook is the short wish "🎄 Καλά Χριστούγεννα από τη
          Matzourana! 🎄" / "🎄 Merry Christmas from Matzourana! 🎄" instead of repeating
          the full closure notice. Other winter Mondays: the
          sleeping Matzourana plays once, then initMondayXmasShort() swaps to the Short.
          Featured day videos (FEATURED_DAY_VIDEOS): on their Athens dates, the featured
          videos are placed first, above any regular video or dishes, via
          renderFeaturedDayVideos(). On 2027-01-01 this is the self-hosted Matzourana New Year video, shown instead of
          the highlighted dishes.
Used by: initPage('home') and the 'languageChange' event.
---------------------*/
function renderDailyHighlights() {
    const tbody = document.getElementById('daily-highlights-body');
    if (!tbody) return;
    const panel = tbody.closest('.daily-highlights');
    if (!panel) return;

    const lang = getLang();
    const dayIndex = getAthensDayIndex();
    const closedInfo = isShopClosedToday();
    const isClosed = closedInfo.closed;              // Mondays + holiday closures
    const isMonday = closedInfo.reason === 'monday';
    const dayEl = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'][dayIndex];
    const dayEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][dayIndex];
    const xmasNow = isXmasVideoTime(isClosed) && !prefersReducedMotion();
    /*-------------------
    Purpose: Append the inline Christmas player frame to the notebook body.
    On Input: none (uses body, lang from renderDailyHighlights).
    On Output: none (appends a .nb-monday-video and starts getXmasShorts() in it).
    ---------------------*/
    const addXmasPlayer = () => {
        hookUserGesture();
        const wrap = document.createElement('div');
        wrap.className = 'nb-monday-video';
        body.appendChild(wrap);
        startMondayXmasShort(wrap, lang, getXmasShorts());
    };
    const dayLabelEl = '🗓️ ' + dayEl;
    const dayLabelEn = '🗓️ ' + dayEn;

    stopFeaturedSiteVideos();
    panel.classList.add('nb-redesign');
    panel.setAttribute('lang', lang === 'en' ? 'en' : 'el');
    panel.querySelectorAll('.nb-art, .nb-body').forEach(el => el.remove());
    document.querySelectorAll('.nb-featured-day-slot').forEach(el => el.remove());
    tbody.innerHTML = '';

    const art = document.createElement('div');
    art.className = 'nb-art';
    art.innerHTML =
        '<img src="Logos/dish/views-note.webp" alt="" width="360" height="256" decoding="async">' +
        '<p class="nb-heading lang" data-el="Σημερινές προτάσεις από την Matzourana" ' +
        'data-en="Today\'s picks from Matzourana"></p>';
    art.querySelector('.nb-heading').textContent = (lang === 'en')
        ? "Today's picks from Matzourana"
        : 'Σημερινές προτάσεις από την Matzourana';
    const table = panel.querySelector('.highlights-table');
    panel.insertBefore(art, table || panel.firstChild);

    const body = document.createElement('div');
    body.className = 'nb-body';

    const mark = document.createElement('img');
    mark.className = 'nb-watermark';
    mark.src = 'MatzouranaImages/matzourana-logo.png';
    mark.alt = '';
    mark.setAttribute('aria-hidden', 'true');
    mark.decoding = 'async';
    body.appendChild(mark);

    const dayNode = document.createElement('div');
    dayNode.className = 'nb-day lang';
    dayNode.setAttribute('data-el', dayLabelEl);
    dayNode.setAttribute('data-en', dayLabelEn);
    dayNode.textContent = (lang === 'en' ? dayLabelEn : dayLabelEl);
    body.appendChild(dayNode);

    if (isMonday) {
        const closedEl = 'Δευτέρα – Κλειστά. Καλή ξεκούραση! 🌿 Ανυπομονούμε να σας εξυπηρετήσουμε από αύριο!';
        const closedEn = 'Monday – Closed. Enjoy your day off! 🌿 We look forward to serving you tomorrow!';
        const closed = document.createElement('p');
        closed.className = 'nb-closed lang';
        closed.setAttribute('data-el', closedEl);
        closed.setAttribute('data-en', closedEn);
        closed.textContent = (lang === 'en' ? closedEn : closedEl);
        body.appendChild(closed);
        if (xmasNow) addXmasPlayer();
        else {
        const videoWrap = document.createElement('div');
        videoWrap.className = 'nb-monday-video';
        const aria = (lang === 'en')
            ? 'Closed every Monday – see you again from Tuesday!'
            : 'Κάθε Δευτέρα κλειστά – από την Τρίτη και πάλι μαζί!';
        videoWrap.innerHTML = '<video src="Videos/Matzourana_Monday.mp4" poster="Videos/matzourana-monday-poster.jpg" autoplay muted loop playsinline preload="metadata" ' +
            'aria-label="' + aria + '"></video>';
        body.appendChild(videoWrap);
        // Christmas: play the sleeping Matzourana once, then the YouTube Short in the same frame.
        if (initMondayXmasShort(videoWrap, lang)) {
            const mv = videoWrap.querySelector('video');
            mv.loop = false; mv.removeAttribute('loop');
        }
        }
    } else if (isClosed) {
        // Christmas closure: the notebook keeps a short Christmas wish above the video,
        // the full closure notice stays above the notebook (#seasonal-notice).
        const xmasClosure = !!closedInfo.message && closedInfo.message.id === 'christmas_closure';
        const texts = xmasClosure
            ? { el: '🎄 Καλά Χριστούγεννα από τη Matzourana! 🎄', en: '🎄 Merry Christmas from Matzourana! 🎄' }
            : closedInfo.texts;
        const closed = document.createElement('p');
        closed.className = 'nb-closed lang';
        closed.setAttribute('data-el', texts.el);
        closed.setAttribute('data-en', texts.en);
        closed.textContent = (lang === 'en' ? texts.en : texts.el);
        body.appendChild(closed);
        if (xmasNow) addXmasPlayer();
    } else {
        if (xmasNow) addXmasPlayer();
        const grid = document.createElement('div');
        grid.className = 'nb-dishes';
        currentHighlights.forEach(key => {
            if (key === 'line') return;
            const dish = highlightsCatalog[key];
            if (!dish) return;
            const elName = flattenBreaks(dish.el);
            const enName = flattenBreaks(dish.en);
            let iconHTML = '';
            dish.icons.forEach(icon => {
                iconHTML += '<img src="Logos/' + icon.replace(/\.png$/i, '.webp') + '" alt="' + icon + '" class="category-icon" decoding="async">';
            });
            const item = document.createElement('div');
            item.className = 'nb-dish';
            item.setAttribute('data-key', key);

            const ic = document.createElement('div');
            ic.className = 'nb-dish-icons';
            ic.innerHTML = iconHTML;

            const title = document.createElement('div');
            title.className = 'nb-dish-title';
            const nm = document.createElement('div');
            nm.className = 'nb-dish-name lang';
            nm.setAttribute('data-el', elName);
            nm.setAttribute('data-en', enName);
            nm.innerHTML = dishNameLinked(key, elName, enName, lang);
            title.appendChild(nm);

            const pr = document.createElement('div');
            pr.className = 'nb-dish-price';
            if (typeof menuCatalog !== 'undefined' && menuCatalog[key] && menuCatalog[key].price) {
                pr.textContent = String(menuCatalog[key].price);
            }

            item.appendChild(ic);
            item.appendChild(title);
            item.appendChild(pr);
            grid.appendChild(item);
        });
        body.appendChild(grid);
    }

    panel.appendChild(body);
    renderFeaturedDayVideos(body, lang);
    markPopularDishes();
    scheduleMusicStoriesFit();
}

// ===== HOME: MUSIC STORIES FIT =====

/*-------------------
Purpose: Measure the content height of one column of the home hero (the column itself
         is stretched by the flex row, so its own height says nothing).
On Input: col - Element (.text-panel or .image-panel).
On Output: Number, px from the top margin of the first visible child to the bottom
          margin of the last visible child (0 if none).
Used by: fitMusicStories.
---------------------*/
function columnContentHeight(col) {
    let top = Infinity, bottom = -Infinity;
    Array.from(col.children).forEach(el => {
        if (!el.getClientRects().length) return;            // display:none, <template>, ...
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        top = Math.min(top, r.top - parseFloat(cs.marginTop || 0));
        bottom = Math.max(bottom, r.bottom + parseFloat(cs.marginBottom || 0));
    });
    return bottom > top ? bottom - top : 0;
}

/*-------------------
Purpose: Make the right column of the home hero (ending with the Music Stories) end
         where the left column (ending with the rating card) ends, by showing only as
         many whole rows of Music Stories as fit: minimum 1 row, maximum all cards.
On Input: none. Reads the DOM: .yt-grid inside the hero .section-container.
On Output: Number of stories shown (0 if there is no Music Stories grid on the page).
Side effects: toggles class 'yt-fit-hidden' on the .yt-preview cards (only when the
          result changes) and sets data-fit-shown on the grid.
How: 1) show all cards and measure, in the same task (no paint in between);
     2) both columns are vertically centred, so equal content heights = equal bottoms;
        pick the row count whose right content height is closest to the left one
        (ties: more rows). The result depends only on the content heights with all
        cards shown, never on the current hidden state, so it cannot loop.
     When the columns are stacked (flex-direction: column) all cards are shown.
Used by: scheduleMusicStoriesFit (load, resize, ResizeObserver, languageChange,
          renderDailyHighlights).
---------------------*/
function fitMusicStories() {
    const grid = document.querySelector('.yt-previews.yt-grid');
    const row = grid && grid.closest('.section-container');
    const left = row && row.querySelector(':scope > .text-panel');
    const right = row && row.querySelector(':scope > .image-panel');
    if (!grid || !left || !right) return 0;
    const cards = Array.from(grid.querySelectorAll(':scope > .yt-preview'));
    const before = cards.map(c => c.classList.contains('yt-fit-hidden'));
    cards.forEach(c => c.classList.remove('yt-fit-hidden'));

    let shown = cards.length;
    if (getComputedStyle(row).flexDirection === 'row' && cards.length) {
        const cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length);
        const rows = Math.ceil(cards.length / cols);
        const rowStep = rows > 1 ? cards[cols].getBoundingClientRect().top - cards[0].getBoundingClientRect().top : 0;
        const leftH = columnContentHeight(left);
        const rightH = columnContentHeight(right);              // with all rows shown
        let bestRows = rows, bestDiff = Math.abs(rightH - leftH);
        for (let k = rows - 1; k >= 1; k--) {
            const d = Math.abs(rightH - (rows - k) * rowStep - leftH);
            if (d < bestDiff) { bestDiff = d; bestRows = k; }
        }
        shown = Math.min(cards.length, bestRows * cols);
    }
    cards.forEach((c, i) => {
        const hide = i >= shown;
        if (hide) c.classList.add('yt-fit-hidden');
        if (hide !== before[i]) grid.dataset.fitChanged = String((+grid.dataset.fitChanged || 0) + 1);
    });
    grid.dataset.fitShown = String(shown);
    return shown;
}

let musicFitFrame = 0;
/*-------------------
Purpose: Run fitMusicStories once on the next animation frame, however many times it
         is asked for in the meantime (resize bursts, several observers at once).
On Input: none.
On Output: none.
Used by: renderDailyHighlights, initMusicStoriesFit.
---------------------*/
function scheduleMusicStoriesFit() {
    if (musicFitFrame || !document.querySelector('.yt-previews.yt-grid')) return;
    musicFitFrame = requestAnimationFrame(() => { musicFitFrame = 0; fitMusicStories(); });
}

/*-------------------
Purpose: Keep the Music Stories fitted to the left column on the home page.
On Input: none.
On Output: none.
Side effects: fits now; re-fits on window load (fonts, thumbnails), on resize
          (debounced 150 ms), on 'languageChange', and through a ResizeObserver on the
          left column's cards, the notebook and the Music Stories grid (the observed
          boxes have their natural height, not the stretched column height, and an
          unchanged result writes nothing, so the observer settles).
          Does nothing on pages without the grid.
Used by: initPage('home').
---------------------*/
function initMusicStoriesFit() {
    const grid = document.querySelector('.yt-previews.yt-grid');
    const row = grid && grid.closest('.section-container');
    if (!grid || !row) return;
    scheduleMusicStoriesFit();
    window.addEventListener('load', scheduleMusicStoriesFit);
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(scheduleMusicStoriesFit, 150);
    });
    document.addEventListener('languageChange', scheduleMusicStoriesFit);
    if ('ResizeObserver' in window) {
        const ro = new ResizeObserver(scheduleMusicStoriesFit);
        const left = row.querySelector(':scope > .text-panel');
        if (left) Array.from(left.children).forEach(el => ro.observe(el));
        const notebook = row.querySelector('.daily-highlights');
        if (notebook) ro.observe(notebook);
        ro.observe(grid);
    }
}

/*-------------------
Purpose: The live star rating on the home page: visitors give 1–5 stars once per
         visit, the average and number of ratings are shown live.
On Input: none. Needs the Firebase SDK (loaded on the home page only).
On Output: none.
Side effects: initialises Firebase (firebaseConfig); reads 'matzourana_ratings' live;
          a star click adds +1 to that star's counter. Writes #rating-display
          (re-written on 'languageChange'). Does NOT add aggregateRating to the
          Restaurant JSON-LD any more (self-serving review markup, removed on purpose).
---------------------*/
function initRatingWidget() {
    const container = document.getElementById('star-rating');
    if (!container) return;
    if (typeof firebase === 'undefined') { console.warn('Rating: Firebase SDK not loaded'); return; }
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    const ratingsRef = firebase.database().ref('matzourana_ratings');
    const stars = container.querySelectorAll('.star');
    const ratingDisplay = document.getElementById('rating-display');
    const thankYouMsg = document.getElementById('thank-you-message');
    let hasRatedThisVisit = false;
    let last = null; // { avg, total }

    /*-------------------
    Purpose: Write the average and the number of ratings in the current language.
    On Input: none (uses `last`). On Output: none.
    ---------------------*/
    function drawDisplay() {
        if (!last || !ratingDisplay) return;
        const text = getLang() === 'el' ? ` (${last.total} βαθμολογίες)` : ` (${last.total} ratings)`;
        ratingDisplay.innerHTML = `
            <span style="font-size:1.6em;color:#4A5D4A;">${last.avg}</span>
            <span style="font-size:0.65em;vertical-align:super;color:#4A5D4A;">/5</span>
            <span style="font-size:0.9em;color:#666;margin-left:10px;">${text}</span>
        `;
    }

    /*-------------------
    Purpose: Read the rating counters once and redraw the display.
    On Input: none. On Output: none.
    ---------------------*/
    function updateDisplay() {
        ratingsRef.once('value', (snapshot) => {
            const data = snapshot.val() || {};
            let total = 0, sum = 0;
            Object.keys(data).forEach(key => { total += data[key]; sum += parseInt(key) * data[key]; });
            last = { avg: total > 0 ? parseFloat((sum / total).toFixed(1)) : 4.9, total };
            drawDisplay();
        });
    }

    /*-------------------
    Purpose: Colour the stars up to the chosen rating.
    On Input: rating - Number 1..5. On Output: none.
    ---------------------*/
    function highlightStars(rating) {
        stars.forEach(star => {
            const on = parseInt(star.dataset.value) <= rating;
            star.style.color = on ? '#4A5D4A' : '#e0e0e0';
            star.style.transform = on ? 'scale(1.25)' : 'scale(1)';
        });
    }

    container.addEventListener('click', (e) => {
        if (!e.target.classList.contains('star') || hasRatedThisVisit) return;
        const rating = parseInt(e.target.dataset.value);
        hasRatedThisVisit = true;
        ratingsRef.child(rating).transaction((c) => (c || 0) + 1);
        highlightStars(rating);
        if (thankYouMsg) thankYouMsg.style.display = 'block';
        setTimeout(updateDisplay, 800);
    });
    document.addEventListener('languageChange', drawDisplay);
    updateDisplay();
    ratingsRef.on('value', updateDisplay);
}

/*-------------------
Purpose: Keep the header greeting visible when the logo video ends (the video stops
         on its first frame).
On Input: none. On Output: none.
---------------------*/
/*-------------------
Purpose: Start the header logo video only after the page has loaded, so its download does
         not compete with the first paint / LCP; visitors who ask for reduced motion keep
         the still poster.
On Input: video - HTMLVideoElement (optional; default the header .logo-video).
On Output: none.
Side effects: after window 'load' (or at once if already loaded) sets preload="auto" and
          calls play(); does nothing when prefers-reduced-motion: reduce.
---------------------*/
function playLogoVideoWhenReady(video) {
    video = video || document.querySelector('header .logo-video');
    if (!video) return;
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = () => {
        video.preload = 'auto';
        const p = video.play(); if (p && p.catch) p.catch(() => {});
    };
    if (document.readyState === 'complete') start();
    else window.addEventListener('load', start, { once: true });
}

function initLogoVideo() {
    const video = document.querySelector('.logo-video');
    const text = document.querySelector('.logo-container .lang, .logo-container #seasonal-header');
    if (!video || !text) return;
    text.style.opacity = 1;
    video.addEventListener('ended', () => {
        video.pause();
        video.currentTime = 0;
        text.style.transition = 'opacity 1.5s ease';
        text.style.opacity = 1;
    });
}

/*-------------------
Purpose: Play or pause the Matzourana song (music panel; currently switched off,
         so this is only active if the panel HTML is put back).
On Input: none. On Output: none.
Notes: Guarded: does nothing when the music button / audio are not on the page.
---------------------*/
function toggleMusic() {
    const music = document.getElementById('background-music');
    const musicBtn = document.querySelector('.music-btn');
    if (!music || !musicBtn) return;
    playButtonSound();
    const musicIcon = document.querySelector('.music-player-icon');
    const info = document.getElementById('music-info');
    if (isPlaying) {
        music.pause();
        musicBtn.textContent = getLang() === 'el' ? 'Αναπαραγωγή Μουσικής' : 'Play Music';
        if (musicIcon) musicIcon.style.display = 'none';
        if (info) info.style.display = 'none';
    } else {
        const p = music.play();
        if (p && p.catch) p.catch(() => {});
        musicBtn.textContent = getLang() === 'el' ? 'Παύση Μουσικής' : 'Pause Music';
        if (musicIcon) musicIcon.style.display = 'block';
        if (info) info.style.display = 'block';
    }
    isPlaying = !isPlaying;
}

// ===== REVIEWS =====
const reviewsShowOriginal = {};   // per review: true = show the original text (kept across language switches)

/*-------------------
Purpose: Show every review in the site language; a translated review gets a small
         "see original / see translation" toggle.
On Input: none. Data: reviewsData (matzourana_data.js); language getLang().
On Output: none.
Side effects: text + lang attribute of #reviews .rv-text, and the .rv-trans bars.
---------------------*/
function renderReviews() {
    const lang = getLang(), ui = reviewsData.ui[lang];
    document.querySelectorAll('#reviews .rv-text').forEach(bq => {
        const i = +bq.getAttribute('data-review'), r = reviewsData.reviews[i];
        const bar = document.querySelector('#reviews .rv-trans[data-review="' + i + '"]');
        if (!r) return;
        const translated = r.origLang !== lang && r.text[lang];
        const useOrig = !translated || reviewsShowOriginal[i];
        const shownLang = useOrig ? r.origLang : lang;
        bq.textContent = r.text[shownLang];
        bq.setAttribute('lang', shownLang);
        if (!bar) return;
        if (!translated) { bar.hidden = true; return; }
        bar.hidden = false;
        bar.querySelector('.rv-trans-note').textContent = useOrig
            ? ui.origNote.replace('{lang}', ui.langsShort[r.origLang])
            : ui.note.replace('{lang}', ui.langs[r.origLang]);
        bar.querySelector('.rv-trans-toggle').textContent = useOrig ? ui.trans : ui.orig;
    });
}

/*-------------------
Purpose: Start the reviews: first render and the "see original" toggle buttons.
On Input: none. On Output: none.
---------------------*/
function initReviews() {
    if (!document.querySelector('#reviews .rv-text')) return;
    document.querySelectorAll('#reviews .rv-trans-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
            const i = +btn.parentNode.getAttribute('data-review');
            reviewsShowOriginal[i] = !reviewsShowOriginal[i];
            renderReviews();
        });
    });
    renderReviews();
}

/*-------------------
Purpose: Reviews video panel: load and play the featured video only while it is
         visible, and swap it when a thumbnail is clicked.
On Input: none. On Output: none.
---------------------*/
function initReviewsVideoPanel() {
    const player = document.getElementById('rv-player');
    const caption = document.getElementById('rv-caption');
    const thumbs = document.querySelectorAll('#reviews .rv-thumb');
    if (!player) return;

    /*-------------------
    Purpose: Load (first time) and play the featured video.
    On Input: none. On Output: none.
    ---------------------*/
    function start() {
        if (!player.getAttribute('src')) player.src = player.dataset.src;
        const p = player.play(); if (p && p.catch) p.catch(() => {});
    }
    if ('IntersectionObserver' in window) {
        new IntersectionObserver(entries => {
            entries.forEach(e => { if (e.isIntersecting) start(); else player.pause(); });
        }, { threshold: 0.25 }).observe(player);
    } else {
        start();
    }
    thumbs.forEach(btn => {
        btn.addEventListener('click', () => {
            thumbs.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            player.dataset.src = btn.dataset.video;
            player.poster = btn.dataset.poster;
            player.src = btn.dataset.video;
            player.setAttribute('aria-label', btn.dataset.capEl);
            if (caption) {
                caption.setAttribute('data-el', btn.dataset.capEl);
                caption.setAttribute('data-en', btn.dataset.capEn);
                caption.textContent = getLang() === 'en' ? btn.dataset.capEn : btn.dataset.capEl;
            }
            const p = player.play(); if (p && p.catch) p.catch(() => {});
        });
    });
}

// ===== STARTUP =====

/*-------------------
Purpose: Menu page start: open the tab named in the address (e.g.
         matzourana_menu.html#daily-dishes from the home notebook or the dish pages),
         else Appetizers, and bring the tab buttons into view when a tab was asked for.
On Input: none (reads location.hash).
On Output: none.
Side effects: showMenu(tab, silent) for the food tab and, if the hash names a drinks
          tab, that one too; scrolls to the tab's button row.
---------------------*/
function initMenuPage() {
    const hash = decodeURIComponent((location.hash || '').slice(1));
    const target = hash ? document.getElementById(hash) : null;
    const isTab = target && target.classList.contains('menu-content');
    showMenu(isTab ? hash : 'appetizers', true);
    if (isTab) {
        let row = target.previousElementSibling;
        while (row && !row.classList.contains('menu-buttons')) row = row.previousElementSibling;
        (row || target).scrollIntoView({ block: 'start' });
    }
}

/*-------------------
Purpose: Start a page: language from the visitor's last choice, then only the
         features this page has.
On Input: pageName - String (optional; default <body data-page>, else 'home').
On Output: none.
Side effects: sets currentLang / <html lang>; renders the daily table, highlights,
          videos, reviews, seasonal messages + logo theme (each only if its place is on
          the page); applies the language to all .lang texts; lightbox controls;
          on 'menu' the tab from the address + Menu JSON-LD; on 'home' also
          old-#anchor redirects, the rating widget, the daily Firebase publish (D5)
          and the Music Stories fit (initMusicStoriesFit).
          On 'home' and 'menu' reads the dish view counts once (loadDishViewCounts) for the
          "Πιο δημοφιλές" badges.
          Registers the 'languageChange' re-renderers. Starts the header logo video after
          page load (playLogoVideoWhenReady).
---------------------*/
function initPage(pageName) {
    const page = pageName || document.body.dataset.page || 'home';
    if (page === 'home' && redirectOldAnchors()) return;   // old /#gallery links → own page
    currentLang = loadSavedLanguage();
    document.documentElement.lang = currentLang;

    // Static .lang texts first; then JS-built tables so applyLanguage cannot
    // wipe the <a class="dish-page-link"> links those renderers insert.
    applyLanguage(currentLang);

    renderDailyMenuTable();
    renderDailyHighlights();
    renderDishVideos();
    initReviews();
    initReviewsVideoPanel();
    renderSeasonalMessages();
    applySeasonalTheme();
    if (page === 'menu') {
        initMenuPage();
        buildMenuSchema('https://www.matzourana.gr/matzourana_menu.html');
    }
    initLightboxControls();
    initLogoVideo();
    playLogoVideoWhenReady();

    updateDailyDishesDate(currentLang);

    if (page === 'home' || page === 'menu') loadDishViewCounts();

    if (page === 'home') {
        initRatingWidget();
        publishDailyMenuToFirebase();
        initMusicStoriesFit();
    }

    document.addEventListener('languageChange', () => {
        renderDailyMenuTable();
        renderDailyHighlights();
        renderDishVideos();
        renderReviews();
        renderSeasonalMessages();
        updateZoomCaption();
    });
}

document.addEventListener('DOMContentLoaded', () => initPage());
