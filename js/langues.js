// =====================================================================
// The Atelier of the Apps — les langues
// ---------------------------------------------------------------------
// Chaque langue a son répertoire dans docs/ (French/, Korean/, English/...) : la grammaire et
// le transpileur (basic/), la bibliothèque, les exemples et les matériels. Le JavaScript, lui,
// est commun et ne connaît que l'anglais : les services appelés par les bibliothèques
// (Pyt.circle, Pyt.wait...), les noms des touches ("left"), des appareils ("computer") et des
// couleurs ("red") sont anglais.
//
// Le fichier traductions.lisp, lu ici au démarrage, contient toutes les langues :
//   (language "French" (name "Français") (extension "pyf") (names "français.lisp")
//                      (examples "exemples") (materials "matériels"))
//   (translation "French" "color" "rouge" "red")
//   (translation "French" "key" "gauche" "left")
//   (translation "French" "ui" "menu.run" "Exécuter")
// Les catégories color, key et device traduisent dans les deux sens : la valeur que le
// programme donne (couleur("rouge")) vers l'anglais du JavaScript, et la valeur que le
// JavaScript rend ("left") vers le mot de la langue du programme (« gauche »). Quand plusieurs
// mots d'une langue donnent le même mot anglais, le premier du fichier est celui qui est rendu.
//
// La langue du programme : le code LispE produit commence par (setq language "French") ;
// la langue de l'interface : ?langue=... dans l'adresse, puis le choix mémorisé, puis
// l'attribut data-langue de <html>, puis French.
// =====================================================================

const Langues = (function () {
    // Le numéro de version du site, celui de l'adresse de ce script (?v=…, écrit par version.py).
    // Ajouté aux fichiers du site que lisent les scripts, il permet au navigateur de les garder
    // sans redemander au serveur s'ils ont changé : une nouvelle version change leur adresse.
    const VERSION = (() => {
        try { const m = /\?v=[^&#]+/.exec(document.currentScript.src); return m ? m[0] : ''; } catch (e) { return ''; }
    })();
    // L'adresse d'un fichier du site, avec ce numéro ; une adresse d'un autre site, d'un blob ou
    // de données reste telle quelle (de même dans une application exportée, sans numéro)
    function duSite(adresse) {
        const a = String(adresse);
        if (!VERSION || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(a)) return a;
        return a + (a.includes('?') ? '&' + VERSION.slice(1) : VERSION);
    }

    const CLÉ = 'atelier.langue';
    const DÉFAUT = 'French';
    const langues = {};          // code -> { code, nom, extension, noms, exemples, matériels, hangul }
    const ordre = [];            // les codes, dans l'ordre du fichier
    const vers = {};             // code -> catégorie -> mot normalisé -> anglais
    const depuis = {};           // code -> catégorie -> anglais normalisé -> mot
    const interface_ = {};       // code -> texte de l'interface (français, tel qu'écrit) -> texte traduit
    let courante = null;

    const nfc = (s) => String(s).normalize('NFC');
    // la clef d'un mot : minuscules, sans les espaces de trop (« Vert  clair » = « vert clair »)
    const clef = (s) => nfc(s).trim().toLowerCase().replace(/\s+/g, ' ');

    // ---------- Un petit lecteur de LispE : listes, chaînes, atomes, nombres ----------
    function lit(texte) {
        const formes = [];
        let i = 0;
        const n = texte.length;
        function élément() {
            while (i < n) {
                const c = texte[i];
                if (c === ';') { while (i < n && texte[i] !== '\n') i++; continue; }
                if (/\s/.test(c)) { i++; continue; }
                break;
            }
            if (i >= n) return undefined;
            const c = texte[i];
            if (c === '(') {
                i++;
                const l = [];
                for (;;) {
                    while (i < n && (/\s/.test(texte[i]) || texte[i] === ';')) {
                        if (texte[i] === ';') { while (i < n && texte[i] !== '\n') i++; } else i++;
                    }
                    if (i >= n) return l;
                    if (texte[i] === ')') { i++; return l; }
                    const e = élément();
                    if (e === undefined) return l;
                    l.push(e);
                }
            }
            if (c === ')') { i++; return élément(); }
            if (c === '"') {
                let s = '';
                i++;
                while (i < n && texte[i] !== '"') {
                    if (texte[i] === '\\' && i + 1 < n) { i++; s += { n: '\n', t: '\t' }[texte[i]] || texte[i]; }
                    else s += texte[i];
                    i++;
                }
                i++;
                return nfc(s);
            }
            let j = i;
            while (j < n && !/[\s()"]/.test(texte[j])) j++;
            const mot = texte.slice(i, j);
            i = j;
            if (/^-?\d+(\.\d+)?$/.test(mot)) return Number(mot);
            if (mot === 'true') return true;
            if (mot === 'false' || mot === 'nil') return false;
            return { atome: mot };
        }
        for (;;) {
            const e = élément();
            if (e === undefined) break;
            formes.push(e);
        }
        return formes;
    }

    function ajoute(code, catégorie, mot, anglais) {
        // ui : le texte tel qu'il est écrit dans index.html ou le JavaScript (en français) -> le texte
        // dans la langue ; la casse et les espaces comptent, sauf aux extrémités
        if (catégorie === 'ui') {
            (interface_[code] = interface_[code] || {})[nfc(mot).trim()] = nfc(anglais);
            return;
        }
        vers[code] = vers[code] || {};
        depuis[code] = depuis[code] || {};
        const v = vers[code][catégorie] = vers[code][catégorie] || {};
        const d = depuis[code][catégorie] = depuis[code][catégorie] || {};
        const k = clef(mot);
        v[k] = anglais;
        if (k.includes(' ')) v[k.replace(/ /g, '')] = anglais;      // « vert clair » et « vertclair »
        const ka = clef(anglais);
        if (!(ka in d)) d[ka] = nfc(mot);
    }

    // Lit le texte de traductions.lisp
    function chargeTexte(texte) {
        lit(nfc(texte)).forEach(f => {
            if (!Array.isArray(f) || !f.length || !f[0].atome) return;
            if (f[0].atome === 'language' && typeof f[1] === 'string') {
                const l = { code: f[1], nom: f[1], iso: '', suffixe: '', fonctions: ['def'], importe: 'import', extension: 'py', noms: '', exemples: 'examples', matériels: 'materials', données: 'data', hangul: false };
                f.slice(2).forEach(p => {
                    if (!Array.isArray(p) || !p[0].atome) return;
                    const valeur = p[1];
                    switch (p[0].atome) {
                        case 'name': l.nom = valeur; break;
                        case 'iso': l.iso = valeur; break;
                        case 'suffix': l.suffixe = valeur; break;
                        case 'imports': l.importe = valeur; break;
                        case 'readme': l.lisezmoi = valeur; break;
                        case 'aiguide': l.guideIA = valeur; break;
                        case 'functions': l.fonctions = p.slice(1).filter(x => typeof x === 'string'); break;
                        case 'extension': l.extension = String(valeur).replace(/^\./, ''); break;
                        case 'names': l.noms = valeur; break;
                        case 'examples': l.exemples = valeur; break;
                        case 'materials': l.matériels = valeur; break;
                        case 'data': l.données = valeur; break;
                        case 'hangul': l.hangul = valeur === true; break;
                    }
                });
                if (!langues[l.code]) ordre.push(l.code);
                langues[l.code] = l;
            } else if (f[0].atome === 'translation' && f.length >= 5) {
                ajoute(String(f[1]), String(f[2]), String(f[3]), String(f[4]));
            }
        });
        if (!langues[DÉFAUT]) { langues[DÉFAUT] = { code: DÉFAUT, nom: DÉFAUT, iso: 'fr', suffixe: '_perso', fonctions: ['fonction', 'def'], importe: 'importe', extension: 'pyf', noms: 'français.lisp', exemples: 'exemples', matériels: 'matériels', données: 'don', hangul: false }; ordre.push(DÉFAUT); }
    }

    async function charge(adresse) {
        const r = await fetch(duSite(adresse || 'traductions.lisp'));
        if (!r.ok) throw new Error('Impossible de charger ' + (adresse || 'traductions.lisp'));
        chargeTexte(await r.text());
    }

    // ---------- La langue de l'interface ----------
    function codeDemandé() {
        try {
            const p = new URLSearchParams(location.search).get('langue') || new URLSearchParams(location.search).get('lang');
            if (p) return p;
        } catch (e) { /* rien */ }
        try { const m = localStorage.getItem(CLÉ); if (m) return m; } catch (e) { /* rien */ }
        return (document.documentElement && document.documentElement.dataset.langue) || DÉFAUT;
    }
    function codeCourant() {
        if (courante === null) courante = codeDemandé();
        return courante;
    }
    function choisit(code) {
        courante = code;
        try { localStorage.setItem(CLÉ, code); } catch (e) { /* rien */ }
    }
    // la langue courante de cette page seulement, sans la retenir (une application exportée)
    function utilise(code) { courante = code; }
    // la description de la langue de l'interface (ou d'une autre)
    function langue(code) {
        const c = code || codeCourant();
        return langues[c] || { code: c, nom: c, iso: '', suffixe: '', fonctions: ['def'], importe: 'import', extension: 'py', noms: '', exemples: 'examples', matériels: 'materials', données: 'data', hangul: false };
    }
    // le préfixe des clefs de stockage : le français garde les clefs d'origine (atelier.…),
    // chaque autre langue a les siennes (atelier.Korean.…) : les programmes ne se mélangent pas
    function préfixeStockage(code) {
        const c = code || codeCourant();
        return c === DÉFAUT ? 'atelier.' : 'atelier.' + c + '.';
    }
    function baseDonnées(code) {
        const c = code || codeCourant();
        return c === DÉFAUT ? 'atelier' : 'atelier.' + c;
    }

    // ---------- Les traductions ----------
    // le mot anglais d'un mot de la langue (le mot lui-même s'il n'est pas dans le dictionnaire)
    function traduit(code, catégorie, mot) {
        const t = vers[code] && vers[code][catégorie];
        if (!t) return nfc(mot);
        const k = clef(mot);
        const r = t[k] !== undefined ? t[k] : t[k.replace(/ /g, '')];
        return r !== undefined ? r : nfc(mot);
    }
    // le mot de la langue pour un mot anglais (le mot anglais s'il n'est pas dans le dictionnaire)
    function rend(code, catégorie, anglais) {
        const t = depuis[code] && depuis[code][catégorie];
        if (!t) return nfc(anglais);
        const r = t[clef(anglais)];
        return r !== undefined ? r : nfc(anglais);
    }
    // Un texte de l'interface, dans la langue courante : ui("▶ Exécuter") ; le texte français
    // est la clé. Les trous {0}, {1}… sont remplis par les arguments : ui("{0} programmes", n).
    // Un texte inconnu du dictionnaire est rendu tel quel : le français reste le repli.
    function ui(texte, ...args) { return uiDans(codeCourant(), texte, ...args); }
    // la même chose pour une langue donnée : le canevas écrit dans la langue du programme qui tourne
    function uiDans(code, texte, ...args) {
        const t = interface_[code];
        const clé = nfc(texte).trim();
        let r = t && t[clé] !== undefined ? t[clé] : nfc(texte);
        if (args.length) r = r.replace(/\{(\d+)\}/g, (tout, i) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : tout));
        return r;
    }
    // Traduit les textes d'une page. Une « unité » est le plus grand sous-arbre sans élément de
    // bloc (un <p> avec ses <code>, un <td>, un <button> avec son <span>...) : sa clé est son
    // innerHTML (ou son texte), les blancs réduits ; la traduction remplace l'innerHTML, ce qui
    // permet de réordonner les mots autour des balises. À défaut, chaque nœud de texte est tenté
    // seul. Puis les attributs title, placeholder, aria-label, alt, et le titre de la page.
    const BLOC = new Set(['DIV', 'P', 'LI', 'UL', 'OL', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'SECTION', 'HEADER', 'FOOTER',
        'MAIN', 'NAV', 'DETAILS', 'SUMMARY', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'FORM', 'ASIDE', 'FIGURE', 'FIGCAPTION', 'PRE',
        'BUTTON', 'LABEL', 'SELECT', 'OPTION', 'DL', 'DT', 'DD', 'BLOCKQUOTE', 'ARTICLE', 'DIALOG', 'SCRIPT', 'STYLE', 'TEXTAREA', 'CANVAS', 'SVG']);
    const IGNORÉS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CANVAS', 'svg', 'SVG']);
    const norme = (s) => s.replace(/\s+/g, ' ').trim();
    function traduitPage(racine) {
        const t = interface_[codeCourant()];
        if (!t) return 0;
        let n = 0;
        const aBloc = (e) => [...e.children].some(c => BLOC.has(c.nodeName) || aBloc(c));
        const traduitNœuds = (e) => {
            [...e.childNodes].forEach(nœud => {
                if (nœud.nodeType !== 3) return;
                const brut = nœud.nodeValue, texte = brut.trim();
                if (texte && t[texte] !== undefined) { nœud.nodeValue = brut.replace(texte, t[texte]); n++; }
            });
        };
        function visite(e) {
            if (IGNORÉS.has(e.nodeName)) return;
            if (aBloc(e)) { [...e.children].forEach(visite); traduitNœuds(e); return; }
            if (e.children.length) {
                const clé = norme(e.innerHTML);
                if (!/\?v=/.test(clé) && t[clé] !== undefined) { e.innerHTML = t[clé]; n++; return; }
                [...e.querySelectorAll('*')].concat([e]).forEach(traduitNœuds);
            } else {
                const texte = norme(e.textContent);
                if (texte && t[texte] !== undefined) { e.textContent = t[texte]; n++; }
            }
        }
        [...(racine || document.body).children].forEach(visite);
        ['title', 'placeholder', 'aria-label', 'alt'].forEach(attr => {
            (racine || document).querySelectorAll('[' + attr + ']').forEach(e => {
                const v = e.getAttribute(attr).trim();
                if (t[v] !== undefined) { e.setAttribute(attr, t[v]); n++; }
            });
        });
        if (!racine) document.title = ui(document.title);
        return n;
    }

    // la langue annoncée en tête d'un code LispE : (setq language "French")
    function langueDuCode(lispe) {
        const m = /^\s*\(setq language "([^"]+)"\)/.exec(String(lispe || ''));
        return m ? m[1] : codeCourant();
    }
    function enTête(code) { return '(setq language "' + (code || codeCourant()) + '")\n'; }

    return {
        chargeTexte, charge, lit, duSite, VERSION,
        codeCourant, choisit, utilise, langue, préfixeStockage, baseDonnées,
        liste: () => ordre.map(c => langues[c]),
        traduit, rend, ui, uiDans, traduitPage, langueDuCode, enTête,
        DÉFAUT
    };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Langues;
