// =====================================================================
// The Atelier of the Apps — les paquets : un projet déjà traduit en LispE, prêt à être lancé
// ---------------------------------------------------------------------
// Un paquet a le même format que l'objet APPLI d'une application Web exportée (voir
// créeApplicationWeb dans atelier.js et appli/appli.js) :
//   { titre, programme, langue, lispe, bibliothèque, traductions, sons, fichiers, médias,
//     données, onglets }
// avec, en plus, ce qu'il faut pour le ranger dans le navigateur et le relancer sans le
// retraduire :
//   id          « French:exemple:01_bonjour.pyf », « French:projet:Unique:Mon jeu:Jeu »…
//   clé         l'id sans le programme principal (l'icône du projet)
//   empreinte   l'empreinte de ce qui a été traduit : le format, la langue, le programme
//               principal, le texte assemblé (avec les programmes importés, sans les onglets),
//               et la version du transpileur (basic_opt.lisp, transpiler.lisp, bibliothèque.lisp,
//               le fichier des noms, lispe.wasm). On ne retraduit que si elle a changé.
//   projet      le projet de l'application : { genre: 'espace' } (le projet ouvert dans l'éditeur)
//               ou { genre: 'rangé', utilisateur, nom } (magasin « projets ») ; l'application y lit
//               et y écrit ses fichiers, ses onglets et ses programmes (FichiersProjet.attache)
//   vérifie     le programme appelle vérifie_code : le transpileur est préparé avant de le lancer
//   icône       l'icône du projet (icôneDe) : son champ icône, ou images/icone.png, ou null
// Le LispE d'un paquet est traduit SANS les onglets de la base : leurs définitions (don0 = …)
// sont évaluées juste avant le programme, avec les onglets à jour (définitionsLispE).
// Les paquets sont rangés dans IndexedDB (base « atelier.paquets », commune aux langues :
// la langue est dans l'id). La bibliothèque et les traductions, les mêmes pour tous les
// paquets d'une langue, sont rangées une seule fois (magasin « textes », par empreinte).
//
// Ce fichier reprend fidèlement la chaîne de atelier.js (chargeSources, prépareCompilateur,
// compile, assembleProgramme, définitionsDonnées, lisProjet, lisProjetJSON) : le LispE produit
// est le même que celui de ▶ Exécuter. Il ne dépend ni de l'éditeur ni de la page : il sert à
// apps.html, à appli/index.html (qui relit un paquet) et, en Node, au banc de vérification.
// Le transpileur n'est chargé qu'une fois par page, et seulement s'il faut (re)traduire.
// =====================================================================

const Paquets = (function () {
    'use strict';

    const FORMAT = 'paquet-atelier';
    const VERSION = 2;                       // change l'empreinte de tous les paquets (2 : sans les onglets)
    const BASE = 'atelier.paquets';
    const VERSION_BASE = 1;
    const RE_PROGRAMME = /\.(pyf|pyk|pye|py)$/i;
    // un programme dont le nom finit par .lisp est écrit directement en LispE (la case λ de l'éditeur) :
    // il n'est pas traduit ; son texte commence par l'en-tête (setq language "…") du LispE produit
    const estLispE = (chemin) => /\.lisp$/i.test(String(chemin || ''));
    const EN_TÊTE_LISPE = /^\s*\(setq language "[^"]*"\)/;
    const FORMAT_PROJET = 'projet-atelier';
    const ONGLETS_MAX = 100;
    const RÉPERTOIRES = {
        images: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'hdr'],
        sons: ['wav', 'mp3', 'ogg'],
        données: ['txt', 'csv', 'tsv', 'json', 'md'],
        vidéos: ['mp4', 'webm'],
        GLB: ['glb']
    };
    const TYPES = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp',
        wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg',
        txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', json: 'application/json', md: 'text/markdown',
        mp4: 'video/mp4', webm: 'video/webm',
        glb: 'model/gltf-binary'
    };
    const TAILLE_MAX = 5 * 1024 * 1024;

    const nfc = (s) => String(s).normalize('NFC');
    const aLangues = () => typeof Langues !== 'undefined';
    // les messages, écrits en français (les clés du dictionnaire, comme dans atelier.js)
    const T = (texte, ...args) => (aLangues() ? Langues.ui(texte, ...args)
        : String(texte).replace(/\{(\d+)\}/g, (tout, i) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : tout)));
    const langueDe = (code) => (aLangues() ? Langues.langue(code) : { code, données: 'don', importe: 'importe', hangul: false, noms: '' });
    const extensionDe = (nom) => { const i = nom.lastIndexOf('.'); return i < 0 ? '' : nom.slice(i + 1).toLowerCase(); };
    const parentDe = (chemin) => chemin.includes('/') ? chemin.slice(0, chemin.lastIndexOf('/')) : '';
    const joint = (dossier, nom) => dossier ? dossier + '/' + nom : nom;
    const échappeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // ------------------------------------------------------------------
    // L'environnement : la racine du site ('' pour une page de docs/, '../' pour appli/),
    // le numéro de version (?v=…) des scripts chargés, et, en Node, une fonction de lecture
    // ------------------------------------------------------------------
    const env = { racine: '', version: '', lit: null, entête: null, lispePrêt: false, trace: null };
    function configure(options) { Object.assign(env, options || {}); }
    const trace = (...m) => { if (env.trace) env.trace(...m); };

    // Lit un fichier du site : texte (NFC) ou octets ; avec le numéro de version du site, le
    // navigateur le garde jusqu'à la version suivante (Langues.duSite)
    async function litSite(chemin, binaire) {
        if (env.lit) return env.lit(chemin, binaire);
        const adresse = env.racine + chemin;
        const r = await fetch(aLangues() && Langues.duSite ? Langues.duSite(adresse) : adresse);
        if (!r.ok) throw new Error(T('Impossible de charger {0}', chemin));
        return binaire ? new Uint8Array(await r.arrayBuffer()) : nfc(await r.text());
    }

    // Une empreinte de texte (deux hachages de 53 bits, cyrb53) : rapide, sans crypto.subtle
    // (absent d'une page servie en http:// par l'adresse du réseau local)
    function hache(texte) {
        const h = (graine) => {
            let h1 = 0xdeadbeef ^ graine, h2 = 0x41c6ce57 ^ graine;
            for (let i = 0; i < texte.length; i++) {
                const c = texte.charCodeAt(i);
                h1 = Math.imul(h1 ^ c, 2654435761);
                h2 = Math.imul(h2 ^ c, 1597334677);
            }
            h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
            h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
            return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
        };
        return h(1) + h(7919) + texte.length.toString(16);
    }

    // Encode un texte unicode en base64 (comme atelier.js)
    function base64(texte) {
        const octets = new TextEncoder().encode(texte);
        let binaire = '';
        for (let i = 0; i < octets.length; i += 0x8000) {
            binaire += String.fromCharCode.apply(null, octets.subarray(i, i + 0x8000));
        }
        return btoa(binaire);
    }

    // ------------------------------------------------------------------
    // Les sources de la langue : grammaire, transpileur, bibliothèque, fichier des noms,
    // la liste des médias du site et le dictionnaire (traductions.lisp). Lues une fois par
    // page ; leur signature entre dans l'empreinte des paquets.
    // ------------------------------------------------------------------
    const sources = {};          // code -> Promise<{ basic, transpileur, bibliothèque, noms, médias, traductions, signature }>
    async function identitéWasm() {
        if (env.entête) return env.entête('lispe/lispe.wasm');
        // sans réseau, fetch échoue : chargeSources échoue aussi, et prépare rend le paquet rangé
        const r = await fetch(env.racine + 'lispe/lispe.wasm', { method: 'HEAD', cache: 'no-cache' });
        if (!r.ok) return '';
        return [r.headers.get('etag'), r.headers.get('last-modified'), r.headers.get('content-length')].filter(Boolean).join(' ');
    }
    const sourcesPrêtes = {};    // code -> les sources déjà lues (pour vérifie, qui est synchrone)
    // Une application exportée emporte ses sources (APPLI.transpileur) : pas de site à lire
    function fournitSources(code, s) {
        const complètes = { basic: '', transpileur: '', bibliothèque: '', noms: '', médias: [], traductions: '', signature: '', ...s };
        sources[code] = Promise.resolve(complètes);
        sourcesPrêtes[code] = complètes;
    }
    function chargeSources(code) {
        if (!sources[code]) {
            sources[code] = (async () => {
                const L = langueDe(code);
                const b = code + '/basic/';
                const [basic, transpileur, bibliothèque, noms, wasm] = await Promise.all([
                    litSite(b + 'basic_opt.lisp'), litSite(b + 'transpiler.lisp'), litSite(b + 'bibliothèque.lisp'),
                    L.noms ? litSite(b + L.noms) : Promise.resolve(''), identitéWasm()
                ]);
                let médias = [];
                try { médias = JSON.parse(await litSite(code + '/médias.json')).map(nfc); } catch (e) { médias = []; }
                const traductions = await litSite('traductions.lisp');
                const signature = hache(JSON.stringify([basic, transpileur, bibliothèque, noms, wasm]));
                return (sourcesPrêtes[code] = { basic, transpileur, bibliothèque, noms, médias, traductions, signature });
            })();
            sources[code].catch(() => { delete sources[code]; });
        }
        return sources[code];
    }

    // ------------------------------------------------------------------
    // LispE et le transpileur : chargés seulement s'il faut traduire un programme
    // ------------------------------------------------------------------
    let lispe = null;
    function chargeLispE() {
        if (lispe) return lispe;
        if (env.lispePrêt) return (lispe = Promise.resolve());
        lispe = new Promise((résout, rejette) => {
            let reste = 2;                   // le WebAssembly prêt, et le dernier script chargé
            const un = () => { if (--reste === 0) résout(); };
            const M = window.Module = Object.assign({ preRun: [], postRun: [] }, window.Module || {});
            if (!M.print) M.print = (...t) => console.log(t.join(' '));
            if (!M.printErr) M.printErr = (...t) => console.error(t.join(' '));
            M.locateFile = (fichier, répertoire) => répertoire + fichier + env.version;
            M.onRuntimeInitialized = un;
            const scripts = ['lispe/lispe.js', 'lispe/lispe_functions.js'];
            // hangul.js enrobe les fonctions de lispe_functions.js : il vient après
            if (typeof HangulLispE === 'undefined') scripts.push('js/hangul.js');
            scripts.forEach((src, i) => {
                const s = document.createElement('script');
                s.src = env.racine + src + env.version;
                s.async = false;
                s.onerror = () => rejette(new Error(T('Impossible de charger {0}', src)));
                if (i === scripts.length - 1) s.onload = un;
                document.head.appendChild(s);
            });
        });
        lispe.catch(() => { lispe = null; });
        return lispe;
    }

    // l'encodage des noms hangul (js/hangul.js) suit la langue du programme traduit
    function avecHangul(code, action) {
        if (typeof HangulLispE === 'undefined') return action();
        const avant = HangulLispE.actif;
        HangulLispE.actif = !!langueDe(code).hangul;
        try { return action(); } finally { HangulLispE.actif = avant; }
    }

    const compilateurs = {};      // code -> idx de l'interpréteur qui contient le transpileur
    let transpilations = 0;

    // Comme prépareCompilateur de atelier.js
    function prépareCompilateur(code, s) {
        avecHangul(code, () => {
            const idxNeuf = callCreateLispE();
            const instructions = callEvalLispE(idxNeuf, '(join (maplist (λ (x) (string x)) (atoms) false) "\\n")');
            callCleanLispE(idxNeuf);
            const idx = callCreateLispE();
            callEvalLispE(idx, s.basic);
            callEvalLispE(idx, s.transpileur);
            callEvalLispE(idx, '(setq noms_bibliothèque (noms_définis (atob «' + base64(s.bibliothèque) + '»)))');
            // ceux de la langue seule : les bibliothèques importées (importe libworld) s'y ajoutent
            callEvalLispE(idx, '(setq noms_bibliothèque_langue (clone noms_bibliothèque))');
            libsDesCompilateurs[code] = '';
            callEvalLispE(idx, '(charge_noms_lispe (atob «' + base64(instructions) + '»))');
            callEvalLispE(idx, s.noms);
            callEvalLispE(idx, '(charge_noms_français (atob «' + base64(s.noms) + '»))');
            compilateurs[code] = idx;
        });
    }

    async function compilateur(code) {
        const s = await chargeSources(code);
        await chargeLispE();
        if (compilateurs[code] === undefined) {
            const t0 = Date.now();
            prépareCompilateur(code, s);
            trace('transpileur ' + code + ' prêt en ' + (Date.now() - t0) + ' ms');
        }
        return s;
    }

    // Comme compile de atelier.js : { lispe } ou { erreur }
    async function compile(code, source) {
        transpilations++;
        await compilateur(code);
        // les bibliothèques importées (importe libworld, voir libs.js) : leur LispE, avant de traduire
        if (typeof Libs !== 'undefined') {
            try { await Libs.charge(Libs.détecte(source, langueDe(code).importe)); }
            catch (e) { return { erreur: e.message || String(e) }; }
        }
        return compileSync(code, source);
    }

    // Les bibliothèques importées (importe libworld) : les noms de leurs fonctions sont réservés
    // pour cette traduction ; '' ou le message d'erreur
    const libsDesCompilateurs = {};      // code -> bibliothèques dont les noms sont réservés
    function prépareLibs(code, source) {
        if (typeof Libs === 'undefined') return '';
        let libs;
        try { libs = Libs.détecte(source, langueDe(code).importe); } catch (e) { return e.message || String(e); }
        const manquante = libs.find(n => !Libs.estChargée(n));
        if (manquante) return T('importe {0} : la bibliothèque n\'est pas chargée', manquante);
        const clé = libs.join(' ');
        if (clé !== libsDesCompilateurs[code]) {
            callEvalLispE(compilateurs[code], Libs.nomsRéservés(libs, base64));
            libsDesCompilateurs[code] = clé;
        }
        return '';
    }
    // La même chose, quand le transpileur est déjà prêt (voir prêtPourVérifier) : vérifie_code,
    // appelé par un programme, attend sa réponse tout de suite
    function compileSync(code, source) {
        const s = sourcesPrêtes[code];
        if (compilateurs[code] === undefined || !s) return { erreur: T('vérifie_code n\'est pas disponible ici') };
        if (EN_TÊTE_LISPE.test(source)) return { lispe: nfc(source) };
        return avecHangul(code, () => {
            try {
                const erreurLibs = prépareLibs(code, source);
                if (erreurLibs) return { erreur: erreurLibs };
                const r = callEvalLispE(compilateurs[code], '(compilepython (atob «' + base64(nfc(source) + '\n') + '»))');
                if (typeof r === 'string' && /^\s*(Erreur|Error|오류)/.test(r)) {
                    return { erreur: r.replace(/ :\n>> /g, '\n  ').replace(/ <<\s*$/, '').replace(/ ' /g, "'") };
                }
                return { lispe: (aLangues() ? Langues.enTête(code) : '(setq language "' + code + '")\n') + r };
            } catch (e) {
                try { callCleanLispE(compilateurs[code]); } catch (e2) { /* rien */ }
                delete compilateurs[code];
                try { prépareCompilateur(code, s); } catch (e3) { /* rien */ }
                const nettoie = typeof ErreursLispE !== 'undefined' ? ErreursLispE.nettoieErreur : (x) => String(x && x.message || x);
                return { erreur: nettoie(e) };
            }
        });
    }

    // vérifie_code dans une application : le transpileur est préparé avant de lancer le programme
    async function prêtPourVérifier(code) { await compilateur(code); }
    // vérifie_code(code) : '' si le code se traduit, sinon le message (comme vérifieCode de atelier.js)
    function vérifie(code, source) { const c = compileSync(code, String(source)); return c.erreur || ''; }

    // Les instructions de LispE qu'un programme de l'Atelier ne doit pas appeler : elles exécutent du
    // JavaScript dans la page (evaljs…, asyncjs…), qui peut lire les clés d'IA et de MCP et les envoyer
    // ailleurs, évaluent un texte (eval, loadcode, load), font un atome d'un texte (atom) ou changent les
    // noms du langage (use, link). Le transpileur les refuse (instructions_interdites, dans
    // basic/transpiler.lisp : les deux listes vont ensemble). Mais un programme écrit en LispE (case λ), ou
    // le LispE compilé d'un projet ou d'une application reçus, n'est pas transpilé : il est vérifié juste
    // avant d'être exécuté (atelier.js, appli.js), et l'utilisateur est averti.
    //
    // Le texte est découpé par LispE lui-même : (tokenize (tokenizer_main) texte) applique les règles de
    // son lecteur ; les commentaires disparaissent, une chaîne reste un seul morceau, guillemets compris.
    // Une expression régulière sur le texte ne suffit pas : les commentaires « ;; … ;; », la citation « '; »
    // et les chaînes « """…""" » ou « “…” » la trompent. Essayé sur 12 000 programmes tirés au hasard,
    // comparés à ce que LispE exécute vraiment : aucun appel caché. Si le découpage échoue, tous les mots
    // du texte comptent, chaînes et commentaires compris (par prudence).
    // Rend les noms trouvés ; [] : rien à craindre.
    const INSTRUCTION_DANGEREUSE = /^(?:eval|atom|atoms|use|link|load|loadcode|evaljs\w*|asyncjs\w*)$/;
    function instructionsDangereuses(idx, lispe) {
        const texte = nfc(String(lispe || ''));
        let morceaux = null;
        try {
            const l = JSON.parse(callEvalLispE(idx, '(json (tokenize (tokenizer_main) (atob «' + base64(texte) + '»)))'));
            if (Array.isArray(l)) morceaux = l;
        } catch (e) { morceaux = null; }
        if (!morceaux) morceaux = texte.match(/[\p{L}\p{N}_]+/gu) || [];
        return [...new Set(morceaux.filter(m => typeof m === 'string' && INSTRUCTION_DANGEREUSE.test(m)))];
    }

    // ------------------------------------------------------------------
    // L'assemblage, comme assembleProgramme et définitionsDonnées de atelier.js. Un projet :
    // { programmes: { chemin: code }, onglets: [texte de don0, don1…], fichiers: [{ chemin, type, blob }] }
    // ------------------------------------------------------------------
    const ligneImporte = (L) => new RegExp('^' + échappeRegExp(L.importe) + '\\s+(["\'])(.+?)\\1\\s*(#.*)?$', 'u');

    function trouveProgramme(projet, nom, depuis) {
        nom = nfc(nom).trim().replace(RE_PROGRAMME, '').replace(/^\/+|\/+$/g, '');
        const existe = (c) => Object.prototype.hasOwnProperty.call(projet.programmes, c);
        const ici = depuis ? parentDe(depuis) : '';
        if (ici && existe(joint(ici, nom))) return joint(ici, nom);
        return existe(nom) ? nom : null;
    }

    function lignesLogiques(texte) {
        return texte.replace(/"{3}[\s\S]*?"{3}|'{3}[\s\S]*?'{3}/g, 'X').split('\n').length;
    }

    function littéralDonnées(t) {
        const risqué = t.includes('`') || t.includes('KX§') || t.includes('f"')
            || t.split('\n').some(l => /^rem /i.test(l.trim()));
        const sûr = (d) => !risqué && !t.includes(d) && !t.endsWith(d[0]);
        if (sûr('"""')) return '"""' + t + '"""';
        if (sûr("'''")) return "'''" + t + "'''";
        return 'de_base64("' + base64(t) + '")';
    }

    function définitionsDonnées(onglets, code) {
        const L = langueDe(code);
        const défs = [];
        (onglets || []).forEach((t, i) => { if (t !== '') défs.push(L.données + i + ' = ' + littéralDonnées(t)); });
        return défs;
    }

    // Les onglets de la base en LispE : (setq don0 (atob "…")) pour chaque onglet non vide. Une
    // application les évalue juste avant son programme, dont le LispE est traduit SANS les
    // définitions des onglets : changer de données (range_base, un meilleur score) ne demande
    // pas de retraduire. Le transpileur rend pour « don0 = """…""" » exactement (setq don0 …) :
    // le programme se comporte comme avec ▶ Exécuter, qui met ces lignes en tête du texte traduit.
    function définitionsLispE(onglets, code) {
        const L = langueDe(code);
        return (onglets || []).map((t, i) => (t === '' ? '' : '(setq ' + L.données + i + ' (atob "' + base64(nfc(t)) + '"))'))
            .filter(Boolean).join('\n');
    }

    // { source, morceaux } ; une erreur (Error) si un import manque ou tourne en boucle
    function assemble(projet, chemin, code) {
        if (estLispE(chemin)) return assembleLispE(projet, chemin, code);
        const L = langueDe(code);
        const re = ligneImporte(L);
        const défs = définitionsDonnées(projet.onglets, code);
        const faits = new Set();
        const modules = [];
        const traite = (cheminProg, texte, pile) => {
            const lignes = texte.split('\n');
            for (let i = 0; i < lignes.length; i++) {
                const m = re.exec(lignes[i]);
                if (!m) continue;
                const où = ' ' + (cheminProg && cheminProg !== chemin ? T('(dans « {0} », ligne {1})', cheminProg, i + 1) : T('(ligne {0})', i + 1));
                const cible = trouveProgramme(projet, m[2], cheminProg);
                if (!cible) throw new Error(T('importe : il n\'y a pas de programme « {0} » dans le projet', m[2]) + où);
                if (estLispE(cible)) throw new Error(T('importe : « {0} » est écrit en LispE : il ne s\'importe pas dans un programme', cible) + où);
                if (pile.includes(cible)) throw new Error(T('importe : les programmes s\'importent en boucle : {0}', [...pile, cible].join(' → ')));
                lignes[i] = '# ' + lignes[i];
                if (faits.has(cible)) continue;
                faits.add(cible);
                modules.push({ chemin: cible, texte: traite(cible, projet.programmes[cible], [...pile, cible]) });
            }
            return lignes.join('\n');
        };
        const principal = traite(chemin, projet.programmes[chemin], chemin ? [chemin] : []);
        const morceaux = [];
        let source = '';
        // lignes : lignes logiques (une chaîne """…""" compte pour une), comme les erreurs du
        // transpileur ; physiques : vraies lignes du texte (alignement.js)
        if (défs.length) { source += défs.join('\n') + '\n'; morceaux.push({ nom: null, lignes: défs.length, physiques: défs.join('\n').split('\n').length }); }
        modules.forEach(m => { source += m.texte + '\n'; morceaux.push({ nom: m.chemin, lignes: lignesLogiques(m.texte), physiques: m.texte.split('\n').length }); });
        source += principal;
        morceaux.push({ nom: '', lignes: Infinity });
        return { source, morceaux };
    }

    // Un programme écrit en LispE : son texte, avec son en-tête de langue (ajouté s'il manque) et,
    // juste après, les onglets de la base en LispE ; ses lignes d'erreur sont celles de ce texte
    function assembleLispE(projet, chemin, code) {
        let texte = String(projet.programmes[chemin] || '');
        if (!EN_TÊTE_LISPE.test(texte)) texte = '(setq language "' + code + '")\n' + texte;
        const défs = définitionsLispE(projet.onglets, code);
        if (défs) {
            const fin = texte.indexOf('\n');
            texte = fin < 0 ? texte + '\n' + défs : texte.slice(0, fin + 1) + défs + '\n' + texte.slice(fin + 1);
        }
        return { source: texte, morceaux: [{ nom: '', lignes: Infinity }], lispe: true };
    }

    function placeLignes(message, morceaux) {
        if (morceaux.length === 1) return message;
        return message.replace(/\b(ligne|line:?) (\d+)/g, (tout, mot, n) => {
            let k = Number(n);
            for (const m of morceaux) {
                if (k <= m.lignes) {
                    if (m.nom === null) return T('{0} {1} des données', mot, k);
                    return m.nom ? T('{0} {1} de « {2} »', mot, k, m.nom) : mot + ' ' + k;
                }
                k -= m.lignes;
            }
            return tout;
        });
    }

    // Un programme principal peut le dire : « #__main__ » en première ligne, le même repère dans
    // toutes les langues (un commentaire, que le transpileur ignore)
    const REPÈRE_PRINCIPAL = /^\uFEFF?\s*#\s*__main__\s*$/;
    const estPrincipal = (code) => REPÈRE_PRINCIPAL.test(String(code || '').split('\n', 1)[0]);
    // un exemple ouvert en projet est son programme principal : #__main__ en première ligne, si
    // le fichier ne l'a pas déjà. Une IA qui ajoute ensuite des programmes (des essais, des
    // fichiers temporaires) ne change pas celui que ▶ Exécuter et les applications lancent
    const enPrincipal = (code) => estPrincipal(code) ? code : '#__main__\n' + code;

    // Les programmes qu'on peut lancer, triés par nom : ceux qui commencent par #__main__ (tous
    // proposés s'il y en a plusieurs) ; sans repère, ceux qu'aucun autre programme du projet
    // n'importe (tous, si chacun est importé par un autre)
    function programmesPrincipaux(projet, code) {
        const re = ligneImporte(langueDe(code));
        const chemins = Object.keys(projet.programmes).sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }));
        const repérés = chemins.filter(c => estPrincipal(projet.programmes[c]));
        if (repérés.length) return repérés;
        const importés = new Set();
        chemins.forEach(c => {
            String(projet.programmes[c]).split('\n').forEach(l => {
                const m = re.exec(l);
                const cible = m && trouveProgramme(projet, m[2], c);
                if (cible && cible !== c) importés.add(cible);
            });
        });
        const r = chemins.filter(c => !importés.has(c));
        return r.length ? r : chemins;
    }

    // ------------------------------------------------------------------
    // Les services du canevas cités par le code (comme atelier.js) : les sons à précharger,
    // les médias du site à emporter
    // ------------------------------------------------------------------
    function fonctionsPourService(bibliothèque, service) {
        const noms = new Set();
        let courante = null;
        bibliothèque.split('\n').forEach(l => {
            const m = /^\((?:defun|defpat|defmacro)\s+(\S+)/.exec(l);
            if (m) courante = m[1];
            if (courante && !courante.startsWith('_') && l.includes('"' + service)) noms.add(courante);
        });
        return [...noms];
    }
    const codeAppelle = (bibliothèque, lispe, service) =>
        fonctionsPourService(bibliothèque, service).some(n => new RegExp('\\(' + échappeRegExp(n) + '[\\s)]').test(lispe));
    // Le programme parle-t-il à une IA ? (appel_ia, appel_ia_modèle, choisir_modèle, modèle_ia…)
    // Les fonctions publiques de la bibliothèque qui mènent aux services de l'IA, directement ou
    // par une fonction cachée (_appel_ia) : on suit les appels de proche en proche. Une
    // application exportée n'emporte l'IA et son bouton 🔧 que si c'est le cas.
    const SERVICES_IA = ['"Pyt.callAI', '"Pyt.chooseModel', '"Pyt.aiModel'];
    function appelleIA(bibliothèque, lispe) {
        if (!bibliothèque || !lispe) return false;
        const corps = new Map();
        let courante = null;
        bibliothèque.split('\n').forEach(l => {
            const m = /^\((?:defun|defpat|defmacro)\s+(\S+)/.exec(l);
            if (m) { courante = m[1]; if (!corps.has(courante)) corps.set(courante, ''); }
            if (courante) corps.set(courante, corps.get(courante) + '\n' + l);
        });
        const mènent = new Set([...corps].filter(([, c]) => SERVICES_IA.some(s => c.includes(s))).map(([n]) => n));
        for (let encore = true; encore;) {
            encore = false;
            corps.forEach((c, n) => {
                if (!mènent.has(n) && [...mènent].some(m => new RegExp('\\(' + échappeRegExp(m) + '[\\s)]').test(c))) { mènent.add(n); encore = true; }
            });
        }
        return [...mènent].some(n => !n.startsWith('_') && new RegExp('\\(' + échappeRegExp(n) + '[\\s)]').test(lispe));
    }
    function sonsCités(bibliothèque, lispe) {
        const sons = [];
        fonctionsPourService(bibliothèque, 'Pyt.loadSound').forEach(n => {
            for (const m of lispe.matchAll(new RegExp('\\(' + échappeRegExp(n) + '\\s+"([^"\\n]+)"', 'g'))) sons.push(m[1]);
        });
        return [...new Set(sons)];
    }

    // ------------------------------------------------------------------
    // Lire un projet (.zip ou .json), comme lisProjet et lisProjetJSON de atelier.js
    // ------------------------------------------------------------------
    function nomValide(nom) {
        nom = nfc(nom || '').trim();
        if (!nom) return null;
        if (nom.length > 60 || !/^[\p{L}\p{N} _\-.()]+$/u.test(nom) || nom.startsWith('.')) return null;
        return nom.replace(RE_PROGRAMME, '');
    }
    function cheminValide(chemin) {
        const morceaux = nfc(String(chemin)).split('/');
        return morceaux.length <= 8 && morceaux.every(m => nomValide(m) === m) ? morceaux.join('/') : null;
    }
    function nomFichierValide(nom) {
        nom = nfc(nom).trim();
        if (!nom || nom.length > 80 || nom.startsWith('.') || /[\/\\:*?"<>|]/.test(nom)) return null;
        return nom;
    }
    // { chemin, type, blob } pour un fichier des répertoires images, sons, données, vidéos ou GLB ; ou une erreur
    function entrée(c, octets) {
        const chemin = nfc(c);
        const i = chemin.indexOf('/');
        const répertoire = chemin.slice(0, i), nom = i < 0 ? null : nomFichierValide(chemin.slice(i + 1));
        if (!RÉPERTOIRES[répertoire] || !nom || !RÉPERTOIRES[répertoire].includes(extensionDe(nom))) throw new Error(chemin);
        if (octets.length > (répertoire === 'vidéos' || répertoire === 'GLB' ? 50 * 1024 * 1024 : TAILLE_MAX)) throw new Error(chemin);
        const type = TYPES[extensionDe(nom)] || 'application/octet-stream';
        return { chemin: répertoire + '/' + nom, type, blob: new Blob([octets], { type }) };
    }

    // La langue d'un projet relu (« French », « Korean »…) : son champ langue, sinon l'extension de
    // ses programmes (.pyf, .pye, .pyk), sinon null (un ancien projet en JSON : on ne sait pas).
    // Un projet d'une autre langue que l'interface s'exécute (avec la bibliothèque de sa langue),
    // mais ne s'édite pas : le transpileur de l'interface ne lit pas son code.
    function langueDeProjet(déclarée, extensions = []) {
        const connues = aLangues() ? Langues.liste() : [];
        if (typeof déclarée === 'string' && connues.some(l => l.code === déclarée)) return déclarée;
        for (const x of extensions) {
            const l = connues.find(l => l.extension === String(x).toLowerCase());
            if (l) return l.code;
        }
        return null;
    }
    // le LispE compilé à l'export : { "Jeu": "(setq language …) …" } (programmes principaux, sans les onglets)
    function lispeValide(l) {
        if (!l || typeof l !== 'object' || Array.isArray(l)) return null;
        const r = {};
        for (const [c, code] of Object.entries(l)) { const chemin = cheminValide(c); if (chemin && typeof code === 'string' && code.trim()) r[chemin] = nfc(code); }
        return Object.keys(r).length ? r : null;
    }

    async function lisProjetZip(tampon) {
        const caché = (n) => n.split('/').some(m => m.startsWith('.') || m === '__MACOSX');
        // tchat.json, la conversation avec l'IA, ne sert qu'à l'éditeur : il n'est pas décompressé ici
        const pasLeTchat = (n) => !/(^|\/)tchat\.json$/i.test(n);
        const entrées = (await Zip.lit(tampon, { garde: (n) => !caché(n) && pasLeTchat(n) })).filter(e => !caché(e.nom));
        const fiche = entrées.filter(e => e.octets && /(^|\/)projet\.json$/.test(e.nom)).sort((x, y) => x.nom.length - y.nom.length)[0];
        if (!fiche) throw new Error(T('il ne contient pas de fichier projet.json'));
        const texte = (octets) => nfc(new TextDecoder().decode(octets)).replace(/\r\n?/g, '\n');
        let info = null;
        try { info = JSON.parse(texte(fiche.octets)); } catch (e) { /* info reste null */ }
        if (!info || info.format !== FORMAT_PROJET) throw new Error(T('son fichier projet.json ne décrit pas un projet de l\'Atelier'));
        const racine = fiche.nom.slice(0, -'projet.json'.length);
        const projet = { nom: typeof info.nom === 'string' ? nfc(info.nom).trim() : '', programmes: {}, dossiers: [], fichiers: [], onglets: [] };
        if (typeof info.icône === 'string' && info.icône.trim()) projet.icône = nfc(info.icône).trim();
        const extensions = [], lispe = {};
        for (const e of entrées) {
            if (e === fiche || !e.nom.startsWith(racine) || !e.octets) continue;
            const nom = e.nom.slice(racine.length);
            let m;
            if ((m = /^programmes\/(.+)\.(pyf|pyk|pye|py)$/i.exec(nom))) {
                const c = cheminValide(m[1]);
                if (c) { projet.programmes[c] = texte(e.octets); extensions.push(m[2]); }
            } else if ((m = /^programmes\/(.+\.lisp)$/i.exec(nom))) {
                const c = cheminValide(m[1]);
                if (c) projet.programmes[c] = texte(e.octets);
            } else if ((m = /^lispe\/(.+)\.lisp$/i.exec(nom))) {
                lispe[m[1]] = texte(e.octets);
            } else if ((m = /^onglets\/\D+(\d+)\.txt$/i.exec(nom)) && Number(m[1]) < ONGLETS_MAX) {
                projet.onglets[Number(m[1])] = texte(e.octets);
            } else {
                try { projet.fichiers.push(entrée(nom, e.octets)); } catch (err) { /* laissé de côté */ }
            }
        }
        projet.onglets = Array.from(projet.onglets, o => o || '');
        projet.langue = langueDeProjet(info.langue, extensions);
        const compilé = lispeValide(lispe);
        if (compilé) projet.lispe = compilé;
        return projet;
    }

    async function lisProjetJSON(texte) {
        let p;
        try { p = JSON.parse(nfc(texte)); } catch (e) { throw new Error(T('ce n\'est pas du JSON valide ({0})', e.message)); }
        if (!p || typeof p !== 'object' || p.format !== FORMAT_PROJET) throw new Error(T('il y manque "format": "projet-atelier"'));
        if (!p.programmes || typeof p.programmes !== 'object' || Array.isArray(p.programmes)) throw new Error(T('il y manque "programmes"'));
        const ligne = (s) => s.replace(/\r\n?/g, '\n');
        const projet = { nom: typeof p.nom === 'string' ? p.nom.trim() : '', programmes: {}, dossiers: [], fichiers: [], onglets: [] };
        if (typeof p.icône === 'string' && p.icône.trim()) projet.icône = nfc(p.icône).trim();
        for (const [c, code] of Object.entries(p.programmes)) {
            const chemin = cheminValide(c.replace(RE_PROGRAMME, ''));
            if (chemin && typeof code === 'string') projet.programmes[chemin] = ligne(code);
        }
        if (Array.isArray(p.onglets)) projet.onglets = p.onglets.slice(0, ONGLETS_MAX).map(o => typeof o === 'string' ? ligne(o) : '');
        projet.langue = langueDeProjet(p.langue);
        const compilé = lispeValide(p.lispe);
        if (compilé) projet.lispe = compilé;
        const fichiers = p.fichiers && typeof p.fichiers === 'object' && !Array.isArray(p.fichiers) ? p.fichiers : {};
        await Promise.all(Object.entries(fichiers).map(async ([c, v]) => {
            try {
                let octets;
                if (v && typeof v.url === 'string') {
                    if (!/^https:\/\//i.test(v.url)) return;
                    const r = await fetch(v.url);
                    if (!r.ok) return;
                    octets = new Uint8Array(await r.arrayBuffer());
                } else if (typeof v === 'string') {
                    if (!c.startsWith('données/') && !/\.svg$/i.test(c)) return;
                    octets = new TextEncoder().encode(ligne(v));
                } else if (v && typeof v.base64 === 'string') {
                    const binaire = atob(v.base64.replace(/^data:[^,]*,/, '').replace(/\s+/g, ''));
                    octets = Uint8Array.from(binaire, x => x.charCodeAt(0));
                } else return;
                projet.fichiers.push(entrée(c, octets));
            } catch (e) { /* laissé de côté */ }
        }));
        return projet;
    }

    // un projet .zip ou .json du site (Matériels) : son adresse, relative à la racine
    async function lisProjetSite(chemin) {
        if (/\.json$/i.test(chemin)) return lisProjetJSON(await litSite(chemin));
        return lisProjetZip((await litSite(chemin, true)).buffer);
    }

    // ------------------------------------------------------------------
    // IndexedDB : la base des paquets
    // ------------------------------------------------------------------
    let base = null;
    function ouvreBase() {
        if (base) return base;
        base = new Promise((résout, rejette) => {
            if (typeof indexedDB === 'undefined') { rejette(new Error(T('ce navigateur ne permet pas de garder les fichiers du projet'))); return; }
            const r = indexedDB.open(BASE, VERSION_BASE);
            r.onupgradeneeded = () => {
                const b = r.result;
                if (!b.objectStoreNames.contains('paquets')) b.createObjectStore('paquets', { keyPath: 'id' }).createIndex('langue', 'langue');
                if (!b.objectStoreNames.contains('textes')) b.createObjectStore('textes', { keyPath: 'empreinte' });
            };
            r.onsuccess = () => {
                const b = r.result;
                // une autre page veut changer la base : on la laisse faire
                b.onversionchange = () => { b.close(); base = null; };
                // Safari coupe parfois la connexion (page restée longtemps en arrière-plan)
                b.onclose = () => { console.warn('[Atelier · IndexedDB] connexion à la base des paquets coupée : elle sera rouverte'); base = null; };
                résout(b);
            };
            r.onerror = () => rejette(r.error || new Error(T('IndexedDB refuse de s\'ouvrir')));
        });
        base.catch(() => { base = null; });
        return base;
    }
    function transaction(magasins, mode, action, essai = 0) {
        return ouvreBase().then(b => new Promise((résout, rejette) => {
            let t;
            try { t = b.transaction(magasins, mode); }
            catch (e) {
                // la connexion perdue (Safari) : on rouvre la base et on recommence une fois
                base = null;
                console.warn('[Atelier · IndexedDB] base des paquets :', e.name, e.message, essai ? '' : '— nouvel essai');
                if (essai < 1) transaction(magasins, mode, action, essai + 1).then(résout, rejette); else rejette(e);
                return;
            }
            let résultat;
            const r = action(...[].concat(magasins).map(m => t.objectStore(m)));
            if (r) r.onsuccess = () => { résultat = r.result; };
            t.oncomplete = () => résout(résultat);
            t.onerror = () => rejette(t.error);
            t.onabort = () => rejette(t.error || new Error(T('écriture interrompue (place insuffisante ?)')));
        }));
    }

    // Range un paquet : la bibliothèque et les traductions à part, une fois pour toutes
    async function range(paquet) {
        const p = { ...paquet };
        const textes = [];
        for (const champ of ['bibliothèque', 'traductions']) {
            if (typeof p[champ] !== 'string') continue;
            const e = 't' + hache(p[champ]);
            textes.push({ empreinte: e, texte: p[champ] });
            p[champ] = { réf: e };
        }
        await transaction(['paquets', 'textes'], 'readwrite', (mp, mt) => { textes.forEach(t => mt.put(t)); return mp.put(p); });
    }

    // Le paquet rangé sous cet id (avec sa bibliothèque et ses traductions), ou null
    async function lit(id, { textes = true } = {}) {
        const p = await transaction('paquets', 'readonly', m => m.get(id));
        if (!p) return null;
        if (textes) {
            for (const champ of ['bibliothèque', 'traductions']) {
                if (p[champ] && p[champ].réf) {
                    const t = await transaction('textes', 'readonly', m => m.get(p[champ].réf));
                    p[champ] = t ? t.texte : '';
                }
            }
        }
        return p;
    }

    async function oublie(id) { await transaction('paquets', 'readwrite', m => m.delete(id)); }

    // Les paquets d'une langue, sans leurs textes : [{ id, clé, titre, icône, … }]
    async function liste(code) {
        const tous = await transaction('paquets', 'readonly', m => (code ? m.index('langue').getAll(IDBKeyRange.only(code)) : m.getAll()));
        return tous || [];
    }

    // Retire les textes (bibliothèques, traductions) qu'aucun paquet ne cite plus
    async function nettoie() {
        const tous = await liste(null);
        const cités = new Set();
        tous.forEach(p => ['bibliothèque', 'traductions'].forEach(c => { if (p[c] && p[c].réf) cités.add(p[c].réf); }));
        const clés = await transaction('textes', 'readonly', m => m.getAllKeys());
        const inutiles = (clés || []).filter(k => !cités.has(k));
        if (inutiles.length) await transaction('textes', 'readwrite', m => { inutiles.forEach(k => m.delete(k)); return null; });
        return inutiles.length;
    }

    // ------------------------------------------------------------------
    // Préparer un paquet : on reprend le LispE du paquet rangé si l'empreinte n'a pas changé,
    // sinon on traduit. Les fichiers, les données et les médias sont toujours ceux du projet.
    //   prépare(id, projet, { langue, programme, titre, clé, lispe })
    // lispe : le LispE que l'éditeur vient de produire pour ce même projet (▶ Exécuter) : il est
    // pris tel quel au lieu de retraduire (même assemblage, même transpileur)
    //   -> { paquet, transpilé } ; une erreur (Error, avec .programme) si le programme en contient une
    // Sans réseau (sources illisibles), le paquet rangé est rendu tel quel, s'il existe.
    // ------------------------------------------------------------------
    // L'icône d'un projet : son champ icône (un fichier du projet, ou une icône du site, chemin depuis
    // docs/ : « images/icones/serpent.svg »), sinon images/icone.png (.svg, .jpg…) du projet ; null sinon.
    //   -> { chemin, type, blob, explicite } (un fichier du projet) ou { site, explicite: true }
    function icôneDe(projet) {
        const fichiers = projet.fichiers || [];
        const voulue = typeof projet.icône === 'string' ? nfc(projet.icône).trim() : '';
        if (voulue) {
            const f = fichiers.find(x => x.chemin === voulue && x.blob);
            if (f) return { chemin: f.chemin, type: f.type, blob: f.blob, explicite: true };
            if (/^[^:]+$/.test(voulue) && !voulue.startsWith('/') && !voulue.includes('..')) return { site: voulue, explicite: true };
        }
        const f = fichiers.find(x => /^images\/ic[oô]ne\.(png|svg|jpe?g|webp|gif)$/i.test(x.chemin) && x.blob);
        return f ? { chemin: f.chemin, type: f.type, blob: f.blob, explicite: false } : null;
    }

    async function empreinte(code, programme, assemblé, s) {
        return hache(JSON.stringify([FORMAT, VERSION, code, programme, assemblé.source, s.signature]));
    }

    // précompilé : le LispE compilé à l'export (sans les onglets), pour un projet relu d'un fichier ;
    // il sert tel quel, en particulier pour un projet d'une autre langue que l'interface
    async function prépare(id, projet, { langue: code, programme, titre, clé = id, lispe: déjàTraduit = null, précompilé = null, projet: où = null }) {
        let s;
        try { s = await chargeSources(code); }
        catch (e) {
            let ancien = null;
            try { ancien = await lit(id); } catch (x) { /* rien */ }
            if (ancien) return { paquet: ancien, transpilé: false, horsLigne: true };
            throw e;
        }
        if (!Object.prototype.hasOwnProperty.call(projet.programmes, programme)) {
            throw new Error(T('Programme introuvable : {0}', programme));
        }
        // le programme est traduit sans les onglets (voir définitionsLispE) : l'empreinte ne
        // change pas quand le programme range ses données
        const assemblé = assemble({ ...projet, onglets: [] }, programme, code);
        const e = await empreinte(code, programme, assemblé, s);
        let ancien = null;
        try { ancien = await lit(id, { textes: false }); } catch (x) { /* pas de base : on traduit */ }
        // le LispE de ▶ Exécuter contient les onglets en tête : il ne sert que s'il n'y en a pas
        const éditeurUtilisable = déjàTraduit && !définitionsDonnées(projet.onglets, code).length;
        let lispe, transpilé = false;
        if (ancien && ancien.empreinte === e && ancien.lispe) {
            lispe = ancien.lispe;
            trace('paquet ' + id + ' : déjà traduit');
        } else if (précompilé) {
            lispe = précompilé;
            trace('paquet ' + id + ' : compilé à l\'export');
        } else if (éditeurUtilisable) {
            lispe = déjàTraduit;
            transpilé = true;
            trace('paquet ' + id + ' : traduit par l\'éditeur');
        } else if (déjàTraduit) {
            // l'éditeur (sans transpileur ici) : l'espace Applications traduira au lancement
            lispe = null;
            trace('paquet ' + id + ' : à traduire au lancement');
        } else {
            const t0 = Date.now();
            const c = await compile(code, assemblé.source);
            if (c.erreur) {
                const err = new Error(placeLignes(c.erreur, assemblé.morceaux));
                err.programme = programme;
                throw err;
            }
            lispe = c.lispe;
            transpilé = true;
            trace('paquet ' + id + ' : traduit en ' + (Date.now() - t0) + ' ms');
        }
        const fichiers = (projet.fichiers || []).slice().sort((a, b) => a.chemin.localeCompare(b.chemin, 'fr', { numeric: true }));
        const données = [];
        for (const f of fichiers) {
            if (f.chemin.startsWith('données/')) données.push(nfc(await f.blob.text()));
        }
        // les médias du site, comme créeApplicationWeb : tous, si le programme s'en sert
        // « médias/ » (les médias communs), et ceux d'éventuels médias propres à la langue
        const racines = [...new Set(s.médias.map(m => m.split('/').slice(0, m.startsWith('médias/') ? 1 : 2).join('/') + '/'))];
        const textes = assemblé.source + '\n' + (projet.onglets || []).join('\n') + '\n' + données.join('\n');
        const avecMédias = racines.some(r => textes.includes(r)) || (lispe && codeAppelle(s.bibliothèque, lispe, 'Pyt.listFiles'));
        const icône = icôneDe(projet);
        // une copie en mémoire, pas le blob d'un autre enregistrement (voir FichiersProjet.détache)
        if (icône && icône.blob && typeof FichiersProjet !== 'undefined' && FichiersProjet.détache) icône.blob = await FichiersProjet.détache(icône.blob, 'icône de ' + id);
        const paquet = {
            format: FORMAT, version: VERSION, id, clé, langue: code, empreinte: e,
            modifié: Date.now() / 1000,
            transpiléLe: transpilé ? Date.now() / 1000 : (ancien && ancien.transpiléLe) || Date.now() / 1000,
            titre, programme,
            lispe,
            bibliothèque: s.bibliothèque,
            traductions: s.traductions,
            sons: lispe ? sonsCités(s.bibliothèque, lispe) : [],
            médias: avecMédias ? s.médias.slice() : [],
            avec3D: !!lispe && codeAppelle(s.bibliothèque, lispe, 'Pyt.show3D'),
            // vérifie_code : l'application prépare le transpileur avant de lancer le programme
            vérifie: !!lispe && codeAppelle(s.bibliothèque, lispe, 'Pyt.checkCode'),
            // le projet sur lequel l'application travaille (voir FichiersProjet.attache) : ses
            // fichiers, ses onglets et ses programmes y sont lus et écrits au lancement
            projet: où || (ancien && ancien.projet) || null,
            icône
        };
        await range(paquet);
        return { paquet, transpilé };
    }

    return {
        FORMAT, VERSION, configure,
        chargeSources, fournitSources, chargeLispE, compile, compileSync, prêtPourVérifier, vérifie, instructionsDangereuses,
        assemble, estLispE, définitionsDonnées, définitionsLispE, placeLignes, programmesPrincipaux, estPrincipal, enPrincipal, trouveProgramme,
        appelle: codeAppelle, appelleIA, icôneDe,
        lisProjetZip, lisProjetJSON, lisProjetSite, nomValide, cheminValide, langueDeProjet, lispeValide,
        prépare, range, lit, oublie, liste, nettoie, hache,
        transpilations: () => transpilations
    };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Paquets;
