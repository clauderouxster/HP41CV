// =====================================================================
// The Atelier of the Apps — le worker LispE
// ---------------------------------------------------------------------
// Les fonctions déclarées avec `worker` (au lieu de `def`) sont calculées ici, hors du fil du
// dessin, dans UN SEUL interpréteur LispE qui contient la bibliothèque de la langue et le code de
// toutes ces fonctions (du LispE déjà traduit : aucun transpileur ici). canevas.js crée ce worker
// au premier appel (Pyt.callWorker) et l'arrête avec le programme.
//
// Deux versions de LispE :
//   - lispe_mt.js / lispe_mt.wasm (avec threads) quand la page est isolée (crossOriginIsolated :
//     en-têtes Cross-Origin-Opener-Policy et Cross-Origin-Embedder-Policy) : chaque appel tourne
//     dans un thread LispE (dethread), les appels de fonctions différentes vont en parallèle ;
//   - lispe.js / lispe.wasm sinon : les appels se suivent, un à la fois.
// Dans les deux cas, une fonction n'a qu'un appel en cours : un nouvel appel pendant qu'elle calcule
// remplace celui qui attendait (le programme ne veut que le résultat le plus récent).
//
// Messages reçus :
//   { genre: 'démarre', lispe: url du répertoire lispe/, version: '?v=…', bibliothèque, code, langue }
//   { genre: 'appel', fonction, variable, arguments }   (arguments : la liste des arguments, en JSON)
// Messages envoyés :
//   { genre: 'prêt', threads }   { genre: 'résultat', variable, json }
//   { genre: 'erreur', fonction, message }   { genre: 'sortie', texte }   { genre: 'échec', message }
// =====================================================================

let idx = null;               // l'interpréteur des fonctions worker
let threads = false;          // lispe_mt (threads) ou lispe (un appel à la fois)
let enAttente = [];           // les appels reçus avant que LispE soit prêt
const enCours = new Map();    // fonction -> clé du thread qui la calcule
const suivants = new Map();   // fonction -> le dernier appel reçu pendant qu'elle calcule
const clés = new Map();       // clé du thread -> { fonction, variable }
let numéro = 0;
let veille = null;            // la relève des résultats des threads (setInterval)
let file = [];                // sans threads : les appels à faire, un à la fois
let fileActive = false;

const dit = (m) => self.postMessage(m);

// Le JSON des arguments passe par une variable (callSetqString), ce qui évite toute citation ;
// seuls les noms (fonction, clé) entrent dans le code évalué : ils sont vérifiés (nomValide).
function démarre(m) {
    const base = String(m.lispe), version = String(m.version || '');
    threads = !!(self.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined');
    // lispe_mt.js peut manquer (une application exportée ne l'embarque pas) : on prend alors lispe.js
    if (threads) {
        try {
            const x = new XMLHttpRequest();
            x.open('HEAD', base + 'lispe_mt.js' + version, false);
            x.send();
            if (x.status < 200 || x.status >= 300) threads = false;
        } catch (e) { threads = false; }
    }
    const nom = threads ? 'lispe_mt.js' : 'lispe.js';
    self.Module = {
        print: (...t) => dit({ genre: 'sortie', texte: t.join(' ') }),
        printErr: () => { /* les messages internes de LispE : déjà rendus par les erreurs */ },
        locateFile: (f) => base + f + version,
        // les threads d'Emscripten chargent ce script (et non worker-lispe.js)
        mainScriptUrlOrBlob: base + nom + version,
        onRuntimeInitialized: () => {
            try {
                idx = callCreateLispE();
                évalue('(setq language "' + String(m.langue || 'English').replace(/[^A-Za-z]/g, '') + '")');
                évalue(m.bibliothèque);
                évalue(m.code);
                évalue(CALCULE);
                if (threads) {
                    // Un thread de LispE ne voit pas les variables globales de l'interpréteur (voir
                    // lispe/documents/threading.md) : celles de la bibliothèque et du code des
                    // workers (_types_listes, pi, language…) sont relevées ici, une fois, dans
                    // _worker_globaux, puis reposées par setg au début de chaque thread.
                    const noms = globalesDe(m.bibliothèque + '\n' + m.code);
                    évalue('(setq _worker_globaux ())');
                    évalue('(loop _n (quote (' + noms.join(' ') + ')) (setq _v (catch (eval _n))) (if (not (maybe _v)) (push _worker_globaux (list _n _v))))');
                    // un appel = un thread ; il range "0" + le JSON du résultat, ou "1" + le message
                    évalue('(dethread _worker_thread (_clé _fonction _arguments _globaux)' +
                        ' (loop _p _globaux (eval (list (atom "setg") (car _p) (list (atom "quote") (cadr _p)))))' +
                        ' (threadstore _clé (_worker_calcule _fonction _arguments)))');
                }
                dit({ genre: 'prêt', threads });
                const reçus = enAttente; enAttente = [];
                reçus.forEach(appel);
            } catch (e) {
                dit({ genre: 'échec', message: String(e && e.message || e) });
            }
        },
    };
    try {
        importScripts(base + nom + version, base + 'lispe_functions.js' + version);
    } catch (e) {
        dit({ genre: 'échec', message: String(e && e.message || e) });
    }
}

function évalue(code) {
    const r = callEvalLispE(idx, String(code));
    if (typeof r === 'string' && /^Error:/.test(r)) throw new Error(r);
    return r;
}

// le calcul lui-même, dans l'interpréteur (ou dans un thread) : "0" + JSON, ou "1" + message.
// apply réévalue les éléments de sa liste : une liste ["a", "b"] serait prise pour un appel ;
// chaque argument est donc cité, (quote valeur).
const CALCULE = '(defun _worker_calcule (_fonction _arguments)' +
    ' (setq _r (catch (apply (atom _fonction) (maplist (λ (_v) (list (atom "quote") _v)) _arguments))))' +
    ' (if (eq (type _r) \'maybe_) (+ "1" (string _r))' +
    ' (block (setq _j (catch (json _r))) (if (eq (type _j) \'maybe_) (+ "1" (string _j)) (+ "0" _j)))))';

// un nom de fonction LispE, sans guillemet, espace ni parenthèse
const nomValide = (n) => /^[^\s"\\()'`;]+$/u.test(n);

// les variables posées au premier niveau du code LispE : (setq nom …) ou (setg nom …) en début de ligne
function globalesDe(texte) {
    const noms = new Set(['language']);
    for (const r of String(texte).matchAll(/^\((?:setq|setg)\s+([^\s()'"`;]+)/gmu)) noms.add(r[1]);
    return [...noms].filter(nomValide);
}

function appel(m) {
    const fonction = String(m.fonction);
    if (!nomValide(fonction)) { dit({ genre: 'erreur', fonction, message: 'invalid function name' }); return; }
    if (idx === null) { enAttente.push(m); return; }
    if (enCours.has(fonction)) { suivants.set(fonction, m); return; }
    lance(m);
}

function lance(m) {
    const fonction = String(m.fonction);
    try {
        if (threads) {
            // le thread reçoit ses arguments au lancement : ils sont posés juste avant
            callSetqString(idx, '_worker_arguments', String(m.arguments || '[]'));
            const clé = 'w' + (++numéro);
            clés.set(clé, { fonction, variable: String(m.variable) });
            enCours.set(fonction, clé);
            évalue('(_worker_thread "' + clé + '" "' + fonction + '" (json_parse _worker_arguments) _worker_globaux)');
            if (!veille) veille = setInterval(relève, 4);
        } else {
            enCours.set(fonction, 'seul');
            file.push(m);
            if (!fileActive) { fileActive = true; setTimeout(suivantDeLaFile, 0); }
        }
    } catch (e) {
        enCours.delete(fonction);
        dit({ genre: 'erreur', fonction, message: String(e && e.message || e) });
    }
}

// avec threads : les résultats rangés par les threads (threadstore), lus dès qu'ils arrivent
function relève() {
    for (const [clé, a] of clés) {
        let r;
        try { r = callEvalLispE(idx, '(ife (threadretrieve "' + clé + '") (car (threadretrieve "' + clé + '")) "")'); }
        catch (e) { r = '1' + String(e && e.message || e); }
        if (typeof r !== 'string' || r === '') continue;
        try { callEvalLispE(idx, '(threadclear "' + clé + '")'); } catch (e) { /* rien */ }
        clés.delete(clé);
        termine(a.fonction, a.variable, r);
    }
    if (!clés.size && veille) { clearInterval(veille); veille = null; }
}

// sans threads : un appel à la fois ; setTimeout laisse arriver les messages entre deux calculs
function suivantDeLaFile() {
    const m = file.shift();
    if (!m) { fileActive = false; return; }
    let r;
    try {
        callSetqString(idx, '_worker_arguments', String(m.arguments || '[]'));
        r = évalue('(_worker_calcule "' + String(m.fonction) + '" (json_parse _worker_arguments))');
    }
    catch (e) { r = '1' + String(e && e.message || e); }
    termine(String(m.fonction), String(m.variable), String(r));
    setTimeout(suivantDeLaFile, 0);
}

function termine(fonction, variable, r) {
    enCours.delete(fonction);
    if (r.charAt(0) === '0') dit({ genre: 'résultat', variable, json: r.slice(1) });
    else dit({ genre: 'erreur', fonction, message: r.slice(1) });
    const suivant = suivants.get(fonction);
    if (suivant) { suivants.delete(fonction); lance(suivant); }
}

self.onmessage = (e) => {
    const m = e.data || {};
    if (m.genre === 'démarre') démarre(m);
    else if (m.genre === 'appel') appel(m);
};
