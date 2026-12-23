// Les bibliothèques de l'Atelier : importe libworld (sans guillemets) ajoute au programme une
// bibliothèque écrite directement en LispE, qui n'est pas traduite par le transpileur.
// Avec des guillemets, importe "outils" reste l'import d'un programme du projet (paquets.js).
//
// Une bibliothèque est un répertoire docs/lib/<nom>/ (le nom commence par lib) avec lib.json :
//   { "lisp": "libworld.lisp",          le LispE, évalué par (importlib "libworld")
//     "js": ["libworld.js"],            modules chargés avant l'exécution (ils complètent Pyt)
//     "files": ["libworld.lisp", …],    tout ce qu'une application Web exportée doit emporter
//     "files_if": {"models/x/": "x"},    un répertoire de files qui ne part que si le programme cite
//                                        "x" entre guillemets (ou l'un des mots d'une liste ["x", "y"]) :
//                                        des modèles lourds, rarement servis
//     "vendor": ["three"],              les bibliothèques de docs/vendor dont elle a besoin
//     "requires": ["libdata"],          les bibliothèques de l'Atelier dont elle se sert : chargées et
//                                        importées avant elle (importe librecord importe aussi libdata)
//     "description": { "fr": …, "en": …, "ko": … } }
// docs/lib/index.json (écrit par version.py) les liste toutes : la complétion de « importe lib… ».
//
// Le chemin d'un programme, comme pour les sons de charge_son :
//   détecte(source, mot)  les bibliothèques que le source importe (avant la traduction : leurs
//                         noms sont réservés, voir nomsRéservés) ; dans un programme écrit en
//                         LispE, ses (importlib "…")
//   charge(libs)          lit leur LispE et leur lib.json (et leurs modules, avec js: true)
//   le transpileur traduit « importe libworld » en (importlib "libworld") ; duCode(lispe) les
//   retrouve dans le LispE produit, pour les charger avant le lancement ; à l'exécution,
//   importlib appelle Pyt.importLib, qui évalue le LispE de la bibliothèque dans l'interpréteur
//   du programme (Atelier.importeLib, dans atelier.js et appli.js)
// Le LispE d'une bibliothèque est évalué pendant l'appel de importlib : ses defun sont globaux, mais
// une variable globale s'y crée avec setg (un setq au premier niveau serait locale à cet appel).
const Libs = (function () {
    'use strict';

    const RÉPERTOIRE = 'lib/';
    const NOM = /^lib[A-Za-z0-9_]+$/;
    const T = (texte, ...args) => (typeof Langues !== 'undefined' && Langues.ui ? Langues.ui(texte, ...args)
        : texte.replace(/\{(\d+)\}/g, (tout, i) => (args[i] !== undefined ? args[i] : tout)));
    const duSite = (a) => (typeof Langues !== 'undefined' ? Langues.duSite(a) : a);
    const échappe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const manifestes = {};       // nom -> lib.json
    const lisps = {};            // nom -> texte LispE
    const modules = {};          // nom -> Promise des modules JS
    let index = null;            // Promise de lib/index.json

    // La liste des bibliothèques du site : [{ name, description }]
    function disponibles() {
        if (!index) {
            index = fetch(duSite(RÉPERTOIRE + 'index.json'))
                .then(r => (r.ok ? r.json() : []))
                .catch(() => []);
        }
        return index;
    }
    // la même liste, tout de suite (vide tant que index.json n'est pas lu) : pour la complétion ;
    // le premier appel la demande (une application exportée n'a pas d'index.json et ne la demande pas)
    let connues = null;
    function listeConnue() {
        if (connues === null) {
            connues = [];
            disponibles().then(l => { connues = Array.isArray(l) ? l : []; });
        }
        return connues;
    }

    // Les bibliothèques importées par le source (« importe libworld », sans guillemets) : [noms]
    // Une erreur (Error) pour un nom sans guillemets qui n'est pas celui d'une bibliothèque
    function détecte(source, mot) {
        // un programme écrit en LispE (son en-tête (setq language "…")) : ses (importlib "libworld")
        if (/^\s*\(setq language "[^"]*"\)/.test(String(source))) return duCode(source);
        const re = new RegExp('^' + échappe(mot || 'importe') + '\\s+([^\\s"\'#]+)\\s*(#.*)?$', 'u');
        const libs = [];
        String(source).split('\n').forEach((ligne, i) => {
            const m = re.exec(ligne);
            if (!m) return;
            if (!NOM.test(m[1])) {
                throw new Error(T('{0} {1} : sans guillemets, on importe une bibliothèque de l\'Atelier, dont le nom commence par lib ({0} libworld) ; un programme du projet s\'importe entre guillemets : {0} "{1}" (ligne {2})', mot, m[1], i + 1));
            }
            if (!libs.includes(m[1])) libs.push(m[1]);
        });
        return libs;
    }

    async function lit(chemin) {
        const r = await fetch(duSite(chemin));
        if (!r.ok) throw new Error(String(r.status));
        return r.text();
    }

    // Lit le lib.json et le LispE de chaque bibliothèque ; avec { js: true }, charge aussi ses
    // modules (avant l'exécution). Une erreur (Error) si l'une n'existe pas.
    async function charge(libs, options = {}) {
        for (const nom of libs) {
            if (!manifestes[nom]) {
                let manifeste;
                try { manifeste = JSON.parse(await lit(RÉPERTOIRE + nom + '/lib.json')); }
                catch (e) {
                    const noms = (await disponibles()).map(l => l.name).join(', ');
                    throw new Error(T('importe {0} : il n\'y a pas de bibliothèque « {0} » dans l\'Atelier (bibliothèques : {1})', nom, noms || '—'));
                }
                let texte = '';
                if (manifeste.lisp) {
                    try { texte = await lit(RÉPERTOIRE + nom + '/' + manifeste.lisp); }
                    catch (e) { throw new Error(T('importe {0} : impossible de lire {1} (erreur {2})', nom, manifeste.lisp, e.message)); }
                }
                lisps[nom] = texte.normalize('NFC');
                manifestes[nom] = manifeste;
            }
            // ses bibliothèques requises d'abord (leurs modules complètent Pyt avant les siens)
            const requises = requis(nom);
            if (requises.length) await charge(requises, options);
            if (options.js && !modules[nom]) {
                // le numéro de version (?v=…) va sur le chemin relatif, avant d'en faire une adresse
                const adresse = (f) => new URL(duSite(RÉPERTOIRE + nom + '/' + f), document.baseURI).href;
                modules[nom] = Promise.all((manifestes[nom].js || []).map(f => import(adresse(f))));
                modules[nom].catch(() => { delete modules[nom]; });
            }
            if (options.js) {
                try { await modules[nom]; }
                catch (e) { throw new Error(T('importe {0} : impossible de charger {1}', nom, (e && e.message) || e)); }
            }
        }
    }

    // Les fichiers qu'une application Web exportée emporte (chemins dans lib/<nom>/) : la liste
    // de index.json (version.py y a remplacé les répertoires par leurs fichiers), sinon celle de lib.json
    async function fichiers(nom) {
        const entrée = (await disponibles()).find(l => l.name === nom);
        const liste = (entrée && entrée.files) || ((manifestes[nom] || {}).files || []).filter(f => !f.endsWith('/'));
        return [...new Set(['lib.json', ...liste])];
    }

    // les bibliothèques que requiert nom (lib.json : requires), une fois son lib.json lu
    const requis = (nom) => [].concat((manifestes[nom] || {}).requires || []).filter(n => NOM.test(n) && n !== nom);
    // libs et toutes leurs bibliothèques requises, chacune avant celles qui s'en servent (après charge)
    function avecRequis(libs) {
        const ordre = [], vues = new Set();
        const visite = (nom) => { if (vues.has(nom)) return; vues.add(nom); requis(nom).forEach(visite); ordre.push(nom); };
        libs.forEach(visite);
        return ordre;
    }

    const estChargée = (nom) => lisps[nom] !== undefined;
    const lisp = (nom) => lisps[nom] || '';
    const manifeste = (nom) => manifestes[nom] || null;

    // Les bibliothèques que charge le LispE produit : (importlib "libworld")
    const duCode = (lispe) => [...new Set([...String(lispe || '').matchAll(/\(importlib "([^"\n]+)"\)/g)].map(m => m[1]))];

    // Le LispE qui règle les noms réservés du transpileur pour ces bibliothèques : une fonction de
    // l'élève qui porte le nom d'une de leurs fonctions sera renommée (comme avec la bibliothèque
    // de la langue). noms_bibliothèque_langue est fixé par prépareCompilateur.
    function nomsRéservés(libs, base64) {
        let code = '(setq noms_bibliothèque (clone noms_bibliothèque_langue))';
        for (const nom of avecRequis(libs)) code += '(extend noms_bibliothèque (noms_définis (atob «' + base64(lisp(nom)) + '»)))';
        return code;
    }

    return { détecte, charge, estChargée, lisp, manifeste, fichiers, duCode, nomsRéservés, disponibles, listeConnue, requis, avecRequis, RÉPERTOIRE };
})();
window.Libs = Libs;
