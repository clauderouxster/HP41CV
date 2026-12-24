// =====================================================================
// Le moteur des applications de l'Atelier. Il sert dans deux cas :
//   - une application Web exportée (menu ☰ : « Créer une application Web ») : programme.js
//     définit APPLI (le programme déjà traduit en LispE, la bibliothèque, les données du
//     projet) ; les images, les sons et les données sont à côté de la page ;
//   - une application de l'espace Applications du site (appli/index.html?paquet=…, voir
//     js/apps.js et js/paquets.js) : APPLI est le paquet rangé dans le navigateur, et le
//     programme travaille sur un VRAI projet, celui de l'éditeur ou un projet installé
//     (FichiersProjet.attache, voir js/fichiers-projet.js), comme dans l'éditeur.
// Une application est un projet comme un autre : ce qu'elle écrit reste. range_base,
// sauve_données et sauve_programme écrivent dans son projet (application du site), ou dans le
// navigateur de l'élève, sous une clé propre à l'application (application exportée).
// Le LispE du programme ne contient pas les onglets de la base : leurs définitions (don0 = …)
// sont évaluées juste avant lui, avec les onglets à jour (Paquets.définitionsLispE).
// Ce fichier tient, pour canevas.js et bibliothèque.lisp, le rôle de atelier.js : la
// console, demande(), lire(), lit_fichier(), charge_programme(), sauve_programme(),
// vérifie_code(), les données du projet et les événements du canevas.
// =====================================================================

const DU_SITE = !!window.APPLI_SITE;

// ------------------------------------------------------------------
// Le projet de l'application : { onglets, programmes, texte, écritTexte, écritOnglets, écritProgramme }
// ------------------------------------------------------------------
const ProjetAppli = (function () {
    const nfc = (s) => String(s).normalize('NFC');
    if (DU_SITE) {
        // le projet est servi par fichiers-projet.js (déjà attaché par appli/index.html)
        const instant = APPLI.instant || { programmes: {}, onglets: [''] };
        return {
            onglets: (instant.onglets && instant.onglets.length ? instant.onglets : ['']).slice(),
            programmes: { ...(instant.programmes || {}) },
            texte: (chemin) => FichiersProjet.texte(chemin),
            écritTexte: (chemin, texte) => FichiersProjet.écritTexte(chemin, texte),
            écritOnglets: (liste) => FichiersProjet.écritOnglets(liste),
            écritProgramme: (chemin, code) => FichiersProjet.écritProgramme(chemin, code)
        };
    }
    // Une application exportée : ce qu'elle écrit est gardé dans le localStorage de son site,
    // sous une clé propre à l'application (son dossier sur le site, son titre, son programme)
    const CLÉ = 'atelier.appli.' + location.pathname.replace(/[^/]*$/, '') + '|' + APPLI.titre + '|' + APPLI.programme;
    let gardé = {};
    try { gardé = JSON.parse(localStorage.getItem(CLÉ) || '{}') || {}; } catch (e) { gardé = {}; }
    const données = { ...(APPLI.données || {}), ...(gardé.données || {}) };
    const programmes = { ...(APPLI.programmes || {}), ...(gardé.programmes || {}) };
    Object.keys(données).forEach(c => { if (!APPLI.fichiers.includes(c)) APPLI.fichiers.push(c); });
    const garde = () => {
        try {
            localStorage.setItem(CLÉ, JSON.stringify({ onglets: projet.onglets, données: gardé.données || {}, programmes: gardé.programmes || {} }));
            return Promise.resolve();
        } catch (e) { return Promise.reject(e); }
    };
    const projet = {
        onglets: (Array.isArray(gardé.onglets) && gardé.onglets.length ? gardé.onglets : (APPLI.onglets || [''])).slice(),
        programmes,
        texte: (chemin) => (données[nfc(chemin)] !== undefined ? données[nfc(chemin)] : null),
        écritTexte(chemin, texte) {
            données[chemin] = texte;
            (gardé.données = gardé.données || {})[chemin] = texte;
            if (!APPLI.fichiers.includes(chemin)) APPLI.fichiers.push(chemin);
            return garde();
        },
        écritOnglets: () => garde(),
        écritProgramme(chemin, code) { (gardé.programmes = gardé.programmes || {})[chemin] = code; return garde(); }
    };
    return projet;
})();

// Les images, les sons et les données d'une application exportée sont à côté de la page, dans
// images/, sons/ et données/ : canevas.js les trouve par FichiersProjet, comme dans l'Atelier.
// (Une application du site a le vrai FichiersProjet, celui de fichiers-projet.js.)
if (typeof FichiersProjet === 'undefined') {
    window.FichiersProjet = {
        RÉPERTOIRES: {
            images: { extensions: ['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'hdr'] },
            sons: { extensions: ['wav', 'mp3', 'ogg'] },
            données: { extensions: ['txt', 'csv', 'tsv', 'json', 'md'] },
            vidéos: { extensions: ['mp4', 'webm'] },
            GLB: { extensions: ['glb'] }
        },
        existe: (chemin) => APPLI.fichiers.includes(String(chemin).normalize('NFC')),
        url: (chemin) => encodeURI(String(chemin).normalize('NFC')),
        texte: (chemin) => ProjetAppli.texte(chemin),
        // pour liste_sons, liste_images et liste_données
        liste: () => APPLI.fichiers.map(chemin => ({ chemin }))
    };
}

// La langue de l'application : celle du programme (APPLI.langue). Le dictionnaire
// (APPLI.traductions, une copie de traductions.lisp) est lu tout de suite : les textes de la page
// (index.html, écrits en français) sont traduits avant que LispE soit prêt. Langues.utilise fait
// de APPLI.langue la langue courante de cette page (erreurs.js s'en sert), sans la retenir dans le
// localStorage, que l'application peut partager avec l'Atelier (même site, GitHub Pages).
if (typeof Langues !== 'undefined') {
    if (APPLI.traductions) Langues.chargeTexte(APPLI.traductions);
    if (APPLI.langue) Langues.utilise(APPLI.langue);
    const iso = Langues.langue(APPLI.langue || Langues.DÉFAUT).iso;
    if (iso) document.documentElement.lang = iso;
    Langues.traduitPage();
}
// Une application du site : son titre vient du paquet (la page n'a pas été remplie à l'export)
if (DU_SITE && APPLI.titre) {
    document.title = APPLI.titre;
    document.querySelector('.entête h1').textContent = APPLI.titre;
}

const Atelier = (function () {
    const $ = (id) => document.getElementById(id);
    // Les messages de l'application, écrits en français (les clés du dictionnaire), dans la langue
    // du programme ; sans dictionnaire, les trous {0}, {1}… sont remplis dans le texte français
    const T = (texte, ...args) => (typeof Langues !== 'undefined'
        ? (Langues.uiDans || ((c, t, ...a) => Langues.ui(t, ...a)))(APPLI.langue || Langues.DÉFAUT, texte, ...args)
        : String(texte).replace(/\{(\d+)\}/g, (tout, i) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : tout)));
    const nfc = (texte) => String(texte).normalize('NFC');
    const { nettoieErreur, LIGNE_PILE } = ErreursLispE;
    const plein = !!(window.APPLI_SITE && window.APPLI_SITE.plein);

    // ------------------------------------------------------------------
    // La console : cachée par défaut. Le bouton ▤ l'affiche ou la cache, ⌫ l'efface ;
    // affiche_console() et cache_console() du programme font de même ; une erreur l'affiche.
    // Quand elle est cachée, le bouton ▤ signale ce qui y a été écrit.
    // ------------------------------------------------------------------
    let ligneOuverte = null;      // ligne commencée par écris() et pas encore terminée

    function montreConsole(oui) {
        $('zoneConsole').hidden = !oui;
        $('btnEffaceConsole').hidden = !oui;
        $('btnConsole').classList.toggle('actif', oui);
        $('btnConsole').setAttribute('aria-pressed', String(oui));
        if (oui) {
            $('btnConsole').classList.remove('signal');
            if (!document.fullscreenElement && !plein) $('zoneConsole').scrollIntoView({ block: 'nearest' });
            défile();
        }
    }

    function nouvelleLigne(genre) {
        if (genre === 'erreur') montreConsole(true);
        else if ($('zoneConsole').hidden) $('btnConsole').classList.add('signal');
        const div = document.createElement('div');
        div.className = 'console-ligne ' + genre;
        $('console').appendChild(div);
        return div;
    }

    function défile() { $('console').scrollTop = $('console').scrollHeight; }

    function écrisPartiel(texte) {
        const morceaux = texte.split('\n');
        morceaux.forEach((m, i) => {
            const dernière = i === morceaux.length - 1;
            if (dernière && m === '') return;
            if (!ligneOuverte) ligneOuverte = nouvelleLigne('sortie');
            ligneOuverte.textContent += m;
            if (!dernière) ligneOuverte = null;
        });
        défile();
    }

    function écritConsole(texte, genre) {
        if (ligneOuverte && (genre || 'sortie') === 'sortie') {
            ligneOuverte.textContent += texte;
            ligneOuverte = null;
            défile();
            return;
        }
        ligneOuverte = null;
        nouvelleLigne(genre || 'sortie').textContent = texte;
        défile();
    }

    // efface_console() du programme, ⌫, et chaque lancement : le contenu seulement (la console
    // reste visible ou cachée, comme l'élève l'a choisi)
    function effaceConsole() {
        ligneOuverte = null;
        $('console').innerHTML = '';
        $('btnConsole').classList.remove('signal');
    }

    // Sortie de affiche() (Module.print). En cas d'erreur, le WebAssembly y écrit aussi la
    // pile d'appels, une ligne vide et le message brut : on les avale, l'erreur est affichée
    // proprement (comme dans atelier.js)
    const MESSAGE_BRUT = /line: \d+ in: /;
    let aprèsPile = false;
    let ligneVide = null;
    function sortie(texte) {
        if (LIGNE_PILE.test(texte)) { aprèsPile = true; return; }
        if (aprèsPile) {
            if (MESSAGE_BRUT.test(texte)) aprèsPile = false;
            return;
        }
        if (/^Error: /.test(texte) && MESSAGE_BRUT.test(texte)) {
            if (ligneVide && ligneVide.parentNode && ligneVide === $('console').lastElementChild) ligneVide.remove();
            ligneVide = null;
            return;
        }
        écritConsole(texte, 'sortie');
        ligneVide = texte === '' ? $('console').lastElementChild : null;
    }

    // ------------------------------------------------------------------
    // Les attentes, comme dans l'Atelier (voir Pyt.wait, dans canevas.js) : demande(),
    // lire() et lit_fichier() rendent la main tout de suite, puis la fonction de rappel reçoit
    // la réponse. Rien ne relance le programme. Ici, la question de lire(), dans la console.
    // ------------------------------------------------------------------

    function écritQuestion(question, réponse) {
        let ligne = ligneOuverte;
        ligneOuverte = null;
        if (!ligne) {
            ligne = nouvelleLigne('question');
            ligne.textContent = question;
        } else if (question) {
            ligne.appendChild(document.createTextNode(question));
        }
        if (réponse !== null) {
            const r = document.createElement('span');
            r.className = 'réponse-élève';
            r.textContent = (question && !/\s$/.test(question) ? ' ' : '') + réponse;
            ligne.appendChild(r);
        }
        défile();
        return ligne;
    }

    function poseQuestion() {
        $('saisieQuestion').hidden = false;
        $('réponse').value = '';
        $('réponse').focus();
    }

    function fermeQuestion() {
        $('saisieQuestion').hidden = true;
    }

    // La question de lire() attend sa réponse sous la console (qui apparaît) ; { ligne, répond, abandonne }, ou null
    let questionConsole = null;
    function poseQuestionConsole(question, répond, abandonne) {
        montreConsole(true);
        const ligne = écritQuestion(question, null);
        poseQuestion();
        questionConsole = { ligne, répond, abandonne };
    }
    function fermeQuestionConsole() {
        if (!questionConsole) return;
        questionConsole = null;
        fermeQuestion();
    }

    // ------------------------------------------------------------------
    // La base du projet : les fichiers du répertoire données (charge_données, sauve_données)
    // et les onglets don0, don1… (prend_base, range_base), gardés dans le projet
    // ------------------------------------------------------------------
    const ONGLETS_MAX = 100;
    const onglets = ProjetAppli.onglets;
    // le nom des onglets dans la langue du programme : don3, 데이터3, data3 (voir traductions.lisp)
    const préfixeOnglet = () => (typeof Langues !== 'undefined' ? Langues.langue(APPLI.langue).données : 'don');
    const regexOnglet = () => new RegExp('^' + préfixeOnglet().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\d+)$', 'i');
    let dataError = '';
    const EXTENSIONS_DONNÉES = ['txt', 'csv', 'tsv', 'json', 'md'];

    function chargeDonnées(nom) {
        nom = nfc(nom).trim().replace(/^données\//, '');
        const texte = ProjetAppli.texte('données/' + nom);
        if (texte === null || texte === undefined) return { erreur: T('les données « {0} » ne sont pas dans le répertoire données du projet', nom) };
        return { contenu: texte };
    }

    function sauveDonnées(nom, texte) {
        nom = nfc(nom).trim().replace(/^données\//, '');
        if (!nom || /[\\/:*?"<>|]/.test(nom) || nom.startsWith('.')) return T('sauve_données : nom de fichier invalide : « {0} » (un simple nom, sans répertoire)', nom);
        if (!nom.includes('.')) nom += '.txt';
        if (!EXTENSIONS_DONNÉES.includes(nom.slice(nom.lastIndexOf('.') + 1).toLowerCase())) {
            return T('sauve_données : « {0} » doit finir par {1}', nom, EXTENSIONS_DONNÉES.map(e => '.' + e).join(', '));
        }
        texte = nfc(texte).replace(/\r\n?/g, '\n');
        if (new Blob([texte]).size > 5 * 1024 * 1024) return T('sauve_données : « {0} » est trop gros (5 Mo au plus)', nom);
        ProjetAppli.écritTexte('données/' + nom, texte)
            .catch(e => écritConsole(T('sauve_données : « {0} » n\'a pas pu être gardé : {1}', nom, (e && e.message) || String(e)), 'erreur'));
        return '';
    }

    function storeData(nom, texte) {
        const m = regexOnglet().exec(nfc(nom).trim());
        if (!m) return T('range_base : « {0} » n\'est pas un nom d\'onglet ({1}0, {1}1…)', nom, préfixeOnglet());
        const n = Number(m[1]);
        if (n > onglets.length || n >= ONGLETS_MAX) {
            return T('range_base : l\'onglet « {0} » n\'existe pas ; le dernier est {1}{2}, on peut seulement créer {1}{3}',
                nom, préfixeOnglet(), onglets.length - 1, onglets.length);
        }
        if (n === onglets.length) onglets.push('');
        onglets[n] = nfc(texte).replace(/\r\n?/g, '\n');
        ProjetAppli.écritOnglets(onglets.slice())
            .catch(e => écritConsole(T('Les données n\'ont pas pu être enregistrées : {0}', (e && e.message) || String(e)), 'erreur'));
        return '';
    }

    function fetchData(nom) {
        dataError = '';
        const m = regexOnglet().exec(nfc(nom).trim());
        if (!m) { dataError = T('prend_base : « {0} » n\'est pas un nom d\'onglet ({1}0, {1}1…)', nom, préfixeOnglet()); return ''; }
        const n = Number(m[1]);
        if (n >= onglets.length) {
            dataError = T('prend_base : l\'onglet « {0} » n\'existe pas ; le dernier est {1}{2}', nom, préfixeOnglet(), onglets.length - 1);
            return '';
        }
        return onglets[n];
    }

    // ajoute_base(valeur) : un nouvel onglet après le dernier, avec la valeur ; rend son nom
    // (don3). L'erreur éventuelle (plus de place) est lue ensuite par dataError().
    function addData(texte) {
        dataError = '';
        if (onglets.length >= ONGLETS_MAX) { dataError = T('ajoute_base : la base a déjà {0} onglets, le maximum', ONGLETS_MAX); return ''; }
        const nom = préfixeOnglet() + onglets.length;
        dataError = storeData(nom, texte);
        return dataError ? '' : nom;
    }

    // ------------------------------------------------------------------
    // Les programmes du projet : charge_programme, sauve_programme (comme dans atelier.js ;
    // un programme est cherché à partir du répertoire du programme principal, puis à la racine)
    // ------------------------------------------------------------------
    const RE_PROGRAMME = /\.(pyf|pyk|pye|py)$/i;
    function chargeProgramme(nom) {
        const chemin = typeof Paquets !== 'undefined' ? Paquets.trouveProgramme({ programmes: ProjetAppli.programmes }, String(nom), APPLI.programme) : null;
        if (!chemin) return { erreur: T('charge_programme : il n\'y a pas de programme « {0} » dans le projet', nom) };
        return { contenu: nfc(ProjetAppli.programmes[chemin]) };
    }

    function sauveProgramme(nom, code) {
        nom = nfc(String(nom)).trim().replace(RE_PROGRAMME, '');
        const chemin = typeof Paquets !== 'undefined'
            ? (Paquets.trouveProgramme({ programmes: ProjetAppli.programmes }, nom, APPLI.programme) || Paquets.cheminValide(nom)) : null;
        if (!chemin) return T('sauve_programme : nom de programme invalide : « {0} »', nom);
        code = nfc(String(code));
        ProjetAppli.programmes[chemin] = code;
        ProjetAppli.écritProgramme(chemin, code)
            .catch(e => écritConsole(T('sauve_programme : « {0} » n\'a pas pu être enregistré : {1}', chemin, (e && e.message) || String(e)), 'erreur'));
        return '';
    }

    // vérifie_code(code) : '' si le code se traduit, sinon le message d'erreur (rien n'est exécuté).
    // Le transpileur est préparé avant de lancer un programme qui s'en sert (voir lispePrêt).
    let vérificationPrête = false;
    function vérifieCode(code) {
        if (!vérificationPrête) return T('vérifie_code n\'est pas disponible ici');
        return Paquets.vérifie(APPLI.langue, String(code));
    }
    async function prépareVérification() {
        if (typeof Paquets === 'undefined') return;
        const veut = APPLI.vérifie || !!APPLI.transpileur;
        if (!veut) return;
        try {
            Paquets.configure({ racine: '', lispePrêt: true, version: DU_SITE ? window.APPLI_SITE.version : '' });
            // une application exportée emporte les sources du transpileur (APPLI.transpileur)
            if (APPLI.transpileur) Paquets.fournitSources(APPLI.langue, { ...APPLI.transpileur, bibliothèque: APPLI.bibliothèque });
            await Paquets.prêtPourVérifier(APPLI.langue);
            vérificationPrête = true;
        } catch (e) {
            écritConsole(T('vérifie_code n\'est pas disponible ici') + ' (' + ((e && e.message) || e) + ')', 'erreur');
        }
    }

    // ------------------------------------------------------------------
    // Exécution
    // ------------------------------------------------------------------
    let idx = null;

    function évalue(i, code) {
        const r = callEvalLispE(i, nfc(code));
        if (typeof r === 'string' && /^Error:/.test(r)) throw new Error(r);
        return r;
    }

    function nouvelInterpréteur() {
        if (idx !== null) {
            try { callCleanLispE(idx); } catch (e) { /* rien */ }
        }
        idx = callCreateLispE();
        évalue(idx, APPLI.bibliothèque);
        libsExécution = new Set();
    }

    // (importlib "libworld"), par Pyt.importLib : la bibliothèque, lue avant le lancement (voir
    // lance), est évaluée dans l'interpréteur du programme, une fois ; '' ou le message d'erreur
    let libsExécution = new Set();
    function importeLib(nom) {
        if (libsExécution.has(nom)) return '';
        if (typeof Libs === 'undefined' || !Libs.estChargée(nom)) return T('importe {0} : la bibliothèque n\'est pas chargée', nom);
        libsExécution.add(nom);
        // ses bibliothèques requises d'abord (lib.json : requires), dans le même interpréteur
        for (const requise of Libs.requis(nom)) { const e = importeLib(requise); if (e) return e; }
        try { évalue(idx, Libs.lisp(nom)); }
        catch (e) { return T('importe {0} : {1}', nom, nettoieErreur(e)); }
        return '';
    }

    // Appelé par le canevas (animations, clics, touches)
    // Une variable du programme reçoit une valeur sans passer par l'évaluateur (callSetq… de LispE) : c'est le retour
    // d'un calcul fait hors de la boucle, dans un worker (Pyt.calcule). Le type dit quelle primitive sert :
    // "integers", "floats", "strings" (des listes typées), "integer", "float", "string". La variable doit exister dans le
    // programme, qui la relit ensuite (dans animer, par exemple).
    function poseVariable(nom, type, valeur) {
        if (idx === null) return false;
        try {
            if (type === 'integers') { const t = valeur instanceof Int32Array ? valeur : Int32Array.from(valeur); callSetqInts(idx, nom, t, t.length); }
            else if (type === 'floats') { const t = valeur instanceof Float64Array ? valeur : Float64Array.from(valeur); callSetqFloats(idx, nom, t, t.length); }
            else if (type === 'integer') callSetqInt(idx, nom, Math.trunc(Number(valeur)) || 0);
            else if (type === 'float') callSetqFloat(idx, nom, Number(valeur) || 0);
            else if (type === 'string') callSetqString(idx, nom, String(valeur));
            else if (type === 'strings' && typeof callSetqStrings === 'function') callSetqStrings(idx, nom, Array.from(valeur, String));
            else if (type === 'json') {
                // n'importe quelle valeur (nombre, texte, liste, dictionnaire), en JSON : le retour d'une
                // fonction worker (Pyt.callWorker) ; le nom entre dans le code évalué, il est donc vérifié
                if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(String(nom))) return false;
                callSetqString(idx, '_worker_json', String(valeur));
                // json_parse ne lit qu'une liste ou un dictionnaire : la valeur passe entre crochets
                const r = callEvalLispE(idx, '(setg ' + nom + ' (car (json_parse (+ "[" _worker_json "]"))))');
                if (typeof r === 'string' && /^Error:/.test(r)) return false;
            }
            else return false;
            return true;
        } catch (e) { return false; }
    }

    function rappel(code) {
        if (idx === null) return;
        try {
            évalue(idx, code);
        } catch (e) {
            Pyt.stoppeTout();
            écritConsole(nettoieErreur(e), 'erreur');
            metAJourBoutons();
        }
    }

    // Le LispE d'une application (compilé à l'export, ou écrit directement en LispE) peut avoir été
    // fabriqué à la main : s'il contient une instruction dangereuse (evaljs, eval… : voir
    // Paquets.instructionsDangereuses), il ne part pas. La console dit pourquoi, et le bouton « Lancer
    // quand même » le lance, pour ce chargement de la page.
    let risqueAccepté = false, enAlerte = false;
    function signaleDanger(noms) {
        const liste = noms.join(', ');
        écritConsole(T('⚠ Ce programme n\'est pas sûr. Il contient {0} : des instructions de LispE qui peuvent exécuter n\'importe quel code dans cette page, lire tes clés d\'IA et de MCP, et les envoyer ailleurs. Ne le lance que si tu sais d\'où il vient.', liste), 'erreur');
        montreConsole(true);
        const b = $('btnLancer');
        b.textContent = T('⚠ Lancer quand même');
        b.disabled = false;
        b.hidden = false;
        enAlerte = true;
    }

    let numéroExécution = 0;
    async function lance() {
        Pyt.stoppeTout();
        Pyt.réinitialise();
        // appel_ia : la permission vaut pour une exécution (comme dans l'éditeur)
        iaPermise = false;
        mcpPermis.clear();
        if (fermeDemande) fermeDemande(false);
        effaceConsole();
        aprèsPile = false;
        // les sons du programme sont décodés avant de commencer (voir atelier.js)
        const attente = APPLI.sons.length ? Pyt.préchargeSons(APPLI.sons) : null;
        if (attente) {
            const numéro = ++numéroExécution;
            await attente;
            if (numéro !== numéroExécution) return;
        }
        // les bibliothèques importées, (importlib "libworld") : leur LispE et leurs modules, lus dans
        // lib/ (le site ou l'application), avant le lancement
        const libs = typeof Libs !== 'undefined' ? Libs.duCode(APPLI.lispe) : [];
        if (libs.some(n => !Libs.estChargée(n))) {
            const numéro = ++numéroExécution;
            try { await Libs.charge(libs, { js: true }); }
            catch (e) { écritConsole(nettoieErreur(e), 'erreur'); metAJourBoutons(); return; }
            if (numéro !== numéroExécution) return;
        }
        try {
            nouvelInterpréteur();
            // le LispE d'une application n'est pas retraduit : il est vérifié avant de partir (voir signaleDanger)
            if (!risqueAccepté) {
                const noms = Paquets.instructionsDangereuses(idx, APPLI.lispe);
                if (noms.length) { signaleDanger(noms); metAJourBoutons(); return; }
            }
            // les onglets de la base, à jour : don0 = …, don1 = … (comme en tête du programme dans l'éditeur)
            if (typeof Paquets !== 'undefined') {
                const défs = Paquets.définitionsLispE(onglets, APPLI.langue);
                if (défs) évalue(idx, défs);
            }
            évalue(idx, APPLI.lispe);
        } catch (e) {
            écritConsole(nettoieErreur(e), 'erreur');
            Pyt.stoppeTout();
        }
        metAJourBoutons();
    }

    function arrête() {
        numéroExécution++;
        Pyt.stoppeTout();
        écritConsole(T('— Programme arrêté'), 'info');
        metAJourBoutons();
    }

    function metAJourBoutons() {
        $('btnArrêter').disabled = !Pyt.enCours();
    }

    // affiche_console() / cache_console() du programme
    function afficheConsole() { montreConsole(true); }
    function cacheConsole() { montreConsole(false); document.body.classList.remove('sans-canevas'); }
    // appel_ia (voir Pyt.callAI) : dans l'espace Applications, l'IA réglée dans l'éditeur (le même
    // site, donc les mêmes réglages, la même clé) ; une application Web exportée emporte js/ia.js
    // et le dialogue 🔧 seulement si son programme parle à une IA (voir Paquets.appelleIA), et
    // chacun y donne sa clé. La première fois dans une exécution, l'application demande la permission.
    let iaPermise = false;
    // La question est posée dans la page, pas par confirm() : dans l'espace Applications, une
    // fenêtre du navigateur fait sortir du plein écran, l'espace referme alors l'application
    // pendant que confirm() bloque la page (et la page de l'espace avec elle) : un écran blanc.
    // En plein écran, seul l'élément en plein écran se voit : la fenêtre y entre.
    let questionOuverte = null, fermeDemande = null;
    function demande(titre, texte, oui, non) {
        if (questionOuverte) return questionOuverte;
        questionOuverte = new Promise(résout => {
            const fond = document.createElement('div');
            fond.className = 'fond-question';
            fond.setAttribute('role', 'dialog');
            fond.setAttribute('aria-modal', 'true');
            const boîte = document.createElement('div');
            boîte.className = 'question';
            const h = document.createElement('h2');
            h.textContent = titre;
            const p = document.createElement('p');
            p.textContent = texte;
            const boutons = document.createElement('div');
            boutons.className = 'question-boutons';
            const bOui = document.createElement('button');
            bOui.className = 'btn';
            bOui.textContent = oui;
            const bNon = document.createElement('button');
            bNon.className = 'btn secondaire';
            bNon.textContent = non;
            boutons.append(bNon, bOui);
            boîte.append(h, p, boutons);
            fond.appendChild(boîte);
            const ferme = (valeur) => {
                document.removeEventListener('keydown', clavier, true);
                fond.remove();
                questionOuverte = null;
                fermeDemande = null;
                résout(valeur);
            };
            // le clavier va à la question, pas au programme
            const clavier = (ev) => {
                if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); ferme(false); }
                else if (ev.key === 'Enter' && document.activeElement !== bNon) { ev.preventDefault(); ev.stopPropagation(); ferme(true); }
                else if (ev.key !== 'Tab' && ev.key !== 'Enter') ev.stopPropagation();
            };
            bOui.addEventListener('click', () => ferme(true));
            bNon.addEventListener('click', () => ferme(false));
            fermeDemande = ferme;
            document.addEventListener('keydown', clavier, true);
            (document.fullscreenElement || document.body).appendChild(fond);
            bOui.focus();
        });
        return questionOuverte;
    }
    // Le dialogue 🔧 de l'IA (js/reglages-ia.js) : il demande à la page une fenêtre
    // dialogue(titre, texte, boutons, contenu), faite ici comme celle de demande
    function dialogue(titre, texte, boutons, contenu) {
        return new Promise(résout => {
            const fond = document.createElement('div');
            fond.className = 'fond-question';
            fond.setAttribute('role', 'dialog');
            fond.setAttribute('aria-modal', 'true');
            const boîte = document.createElement('div');
            boîte.className = 'question' + (contenu ? ' question-large' : '');
            const h = document.createElement('h2');
            h.textContent = titre;
            const p = document.createElement('p');
            p.textContent = texte;
            const zone = document.createElement('div');
            zone.className = 'question-boutons';
            boîte.append(h, p);
            if (contenu) boîte.appendChild(contenu);
            boîte.appendChild(zone);
            fond.appendChild(boîte);
            const ferme = (valeur) => {
                document.removeEventListener('keydown', clavier, true);
                fond.remove();
                résout(valeur);
            };
            // le clavier va au dialogue, pas au programme
            const clavier = (ev) => {
                if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); ferme(null); }
                else if (ev.key !== 'Tab' && ev.key !== 'Enter') ev.stopPropagation();
            };
            boutons.forEach(b => {
                const bouton = document.createElement('button');
                bouton.className = 'btn' + (b.genre === 'danger' ? ' danger' : b.genre === 'principal' ? '' : ' secondaire');
                bouton.textContent = b.texte;
                bouton.addEventListener('click', () => ferme(b.valeur));
                zone.appendChild(bouton);
            });
            document.addEventListener('keydown', clavier, true);
            (document.fullscreenElement || document.body).appendChild(fond);
            const premier = boîte.querySelector('select, input, button');
            if (premier) premier.focus();
        });
    }
    // Un seul dialogue 🔧 à la fois : deux IA qui jouent l'une contre l'autre peuvent manquer de
    // clé en même temps ; la seconde attend la réponse donnée à la première
    let réglagesOuverts = null;
    function ouvreRéglagesIA(fournisseur) {
        if (typeof RéglagesIA === 'undefined') return Promise.resolve(false);
        if (!réglagesOuverts)
            réglagesOuverts = RéglagesIA.ouvre({ T, dialogue, application: true, fournisseur })
                .finally(() => { réglagesOuverts = null; });
        return réglagesOuverts;
    }
    // choix : le fournisseur et le modèle de choisir_modèle (pour appel_ia_modèle), ou null (appel_ia : 🔧)
    async function appelIA(messages, signal, surMorceau, choix, outils) {
        if (typeof IA === 'undefined') throw new Error(T('l\'IA n\'est pas disponible ici'));
        await IA.chargeRegistre();
        let a = IA.accèsDuProgramme(choix);
        // il manque la clé (ou le modèle) : le dialogue 🔧 s'ouvre de lui-même, puis on recommence
        if (a && IA.manque(a) && typeof RéglagesIA !== 'undefined') {
            await ouvreRéglagesIA(a.f.id);
            a = IA.accèsDuProgramme(choix);
        }
        if (!a) throw new Error(T('choisir_modèle : fournisseur inconnu « {0} » (ceux de 🔧 : {1})', choix.fournisseur, IA.fournisseurs().map(x => x.id).join(', ')));
        if (choix && IA.manque(a) === 'clé') throw new Error(T('choisir_modèle : il manque la clé d\'accès de {0} : donne-la dans 🔧', a.f.nom));
        if (IA.manque(a)) throw new Error(T('règle d\'abord l\'IA avec 🔧 : il manque la clé d\'accès ou le modèle'));
        if (IA.réglages().permissionProgrammes === false) iaPermise = true;
        if (!iaPermise) {
            const texte = T('« {0} » envoie des messages à {1} ({2}), avec ta clé d\'accès : c\'est elle qui paie. L\'autoriser pendant cette exécution ?', APPLI.titre || '', a.f.nom, a.modèle);
            if (!await demande(T('Ce programme veut parler à l\'IA'), texte, T('Autoriser'), T('Refuser'))) throw new Error(T('tu as refusé que ce programme parle à l\'IA'));
            iaPermise = true;
        }
        if (surMorceau) montreConsole(true);
        try { return await IA.discute(a, messages, signal, surMorceau, outils); }
        catch (e) {
            if (e && (e.name === 'AbortError' || e.genre === 'interrompu')) { const x = new Error('interrompu'); x.name = 'AbortError'; throw x; }
            if (e && e.genre && typeof RéglagesIA !== 'undefined') throw new Error(RéglagesIA.texteErreur(T, e.genre, e.détail));
            throw e;
        }
    }

    // appel_mcp (voir Pyt.callMCP) : les canaux MCP connectés dans l'éditeur (le même site, donc les
    // mêmes réglages) ; une application Web exportée n'en a pas (js/mcp.js n'y est pas). Un service
    // à clé ou à compte demande la permission, une fois par exécution et par service.
    const mcpPermis = new Set();
    async function appelMCP(service, outil, args, signal) {
        if (typeof MCP === 'undefined') throw new Error(T('MCP n\'est pas disponible ici'));
        try {
            await MCP.chargeCatalogue();
            const s = MCP.service(service);
            if (!s) throw new MCP.ErreurMCP('inconnu', String(service));
            if (s.auth.type !== 'aucune' && !mcpPermis.has(s.id)) {
                const texte = T('« {0} » appelle l\'outil « {1} » de {2}, avec ta clé ou ton compte. L\'autoriser pendant cette exécution ?', APPLI.titre || '', outil, s.nom);
                if (!await demande(T('Ce programme veut utiliser {0}', s.nom), texte, T('Autoriser'), T('Refuser'))) throw new Error(T('tu as refusé que ce programme utilise {0}', s.nom));
                mcpPermis.add(s.id);
            }
            return await MCP.appelle(s.id, outil, args, signal);
        } catch (e) {
            if (e && (e.name === 'AbortError' || e.name !== 'ErreurMCP')) throw e;
            throw new Error(MCP.texteErreur(T, e));
        }
    }
    // activer_mcp (voir Pyt.activateMCP) : les canaux se connectent dans l'éditeur (le dialogue
    // 🔌 MCP n'est pas ici) ; un canal déjà connecté rend vrai, sinon on dit où le connecter
    async function activeMCP(service) {
        if (typeof MCP === 'undefined') throw new Error(T('MCP n\'est pas disponible ici'));
        await MCP.chargeCatalogue();
        const s = MCP.service(service);
        if (!s) throw new Error(MCP.texteErreur(T, new MCP.ErreurMCP('inconnu', String(service))));
        if (MCP.état(s.id).connecté) return true;
        écritConsole(T('connecte {0} dans l\'éditeur, avec le bouton 🔌 MCP', s.nom), 'erreur');
        return false;
    }

    // console(mode) : 0 le canevas seul, 1 la console seule, 2 les deux
    function modeConsole(m) {
        document.body.classList.toggle('sans-canevas', m === 1);
        montreConsole(m !== 0);
    }

    function basculePleinÉcran() {
        if (document.fullscreenElement) document.exitFullscreen();
        else if ($('scène').requestFullscreen) $('scène').requestFullscreen().catch(() => { /* refusé */ });
    }

    // Appelé quand le WebAssembly de LispE est prêt
    async function lispePrêt() {
        // la langue du programme : ses couleurs, ses touches et ses appareils (voir js/langues.js ;
        // le dictionnaire est déjà lu, au chargement de ce fichier)
        if (typeof HangulLispE !== 'undefined' && typeof Langues !== 'undefined') HangulLispE.actif = Langues.langue(APPLI.langue).hangul;
        // les médias du site : à côté de la page (application exportée), ou dans le répertoire de
        // la langue (application du site : APPLI.répertoire) ; les médias communs (médias/…) à la racine du site
        Pyt.setLanguage(APPLI.langue || 'French', APPLI.répertoire || '');
        Pyt.installe($('canevas'), $('coucheTortue'), rappel);
        // la console et ses boutons ; dans l'espace Applications, ils flottent en haut à droite
        if (plein) document.body.appendChild($('outilsConsole'));
        $('btnConsole').addEventListener('click', () => montreConsole($('zoneConsole').hidden));
        $('btnEffaceConsole').addEventListener('click', effaceConsole);
        await prépareVérification();
        // 🔧 : seulement si le programme parle à une IA
        if (typeof RéglagesIA !== 'undefined' && typeof Paquets !== 'undefined' && Paquets.appelleIA(APPLI.bibliothèque, APPLI.lispe)) {
            $('btnRéglagesIA').hidden = false;
            $('btnRéglagesIA').addEventListener('click', () => ouvreRéglagesIA());
        }
        // Le bouton au milieu du canevas dit « Chargement… » tant que LispE n'est pas prêt, puis
        // disparaît : le programme part tout seul. Il ne revient que pour un programme qui n'est pas
        // sûr (« Lancer quand même », voir signaleDanger).
        const lancer = $('btnLancer');
        lancer.hidden = true;
        lancer.addEventListener('click', () => {
            if (enAlerte) { risqueAccepté = true; enAlerte = false; }
            lancer.hidden = true;
            lance();
        });
        $('btnRecommencer').addEventListener('click', () => lance());
        $('btnArrêter').addEventListener('click', arrête);
        $('btnPleinÉcran').addEventListener('click', basculePleinÉcran);
        // en plein écran, glisser le doigt (vers le bas surtout) ne doit pas le faire quitter
        // (dans l'espace Applications, ?plein=1 : toujours, la page entière est l'application)
        Pyt.retientGlissés($('scène'), () => plein || document.fullscreenElement === $('scène'));
        // en plein écran, la console passe dans la scène, sous le canevas ; elle revient après.
        // Ses boutons (▤, ⌫, 🔧) y passent aussi, flottants : l'en-tête ne se voit plus, et sans eux
        // on ne pourrait ni afficher la console ni la cacher (après une erreur, par exemple)
        const repèreOutils = document.createComment('outils de la console');
        document.addEventListener('fullscreenchange', () => {
            const dedans = document.fullscreenElement === $('scène');
            if (dedans) $('scène').appendChild($('zoneConsole'));
            else $('scène').after($('zoneConsole'));
            if (plein) return;      // dans l'espace Applications, les boutons flottent déjà
            if (dedans) {
                $('outilsConsole').before(repèreOutils);
                $('scène').appendChild($('outilsConsole'));
            } else if (repèreOutils.parentNode) {
                repèreOutils.replaceWith($('outilsConsole'));
            }
        });
        $('réponse').addEventListener('keydown', (ev) => {
            if (questionConsole) {
                if (ev.key === 'Enter') {
                    ev.preventDefault();
                    const r = nfc($('réponse').value), q = questionConsole;
                    fermeQuestionConsole();
                    const span = document.createElement('span');
                    span.className = 'réponse-élève';
                    span.textContent = (/\s$/.test(q.ligne.textContent) ? '' : ' ') + r;
                    q.ligne.appendChild(span);
                    q.répond(r);
                } else if (ev.key === 'Escape') {
                    ev.preventDefault();
                    const q = questionConsole;
                    fermeQuestionConsole();
                    écritConsole(T('— Question abandonnée.'), 'info');
                    q.abandonne();
                }
                return;
            }
        });
        // Le programme part tout de suite, sans bouton à toucher. Le son, que le navigateur retient
        // tant que la page n'a pas reçu de geste, se réveille au premier clic ou à la première
        // touche, n'importe où (voir réveilleAudio dans canevas.js). Dans l'espace Applications,
        // le toucher de l'icône a servi de premier geste, et la page qui nous contient est prévenue.
        $('btnRecommencer').disabled = false;
        lance();
        if (plein && window.parent !== window) window.parent.postMessage({ appli: 'prête' }, location.origin);
    }

    return {
        lispePrêt, sortie, effaceConsole, écrisPartiel,
        // pour l'espace Applications (apps.html) : relancer ou arrêter le programme
        recommence: () => lance(), arrête,
        chargeDonnées, sauveDonnées, storeData, fetchData, addData,
        chargeProgramme, sauveProgramme, vérifieCode, importeLib,
        dataError: () => dataError,
        erreur: (texte) => écritConsole(texte, 'erreur'),
        info: (texte) => écritConsole(texte, 'info'),
        signaleAnimation: () => metAJourBoutons(),
        afficheConsole, cacheConsole, poseQuestionConsole, fermeQuestionConsole, poseVariable,
        // la bibliothèque du programme : le worker LispE des fonctions worker la charge aussi (Pyt.callWorker)
        bibliothèqueExécution: () => APPLI.bibliothèque, modeConsole, appelIA, appelMCP, activeMCP, dialogue,
        // login() : une application Web ne connaît pas l'utilisateur
        élève: () => '',
        // les médias du site emportés avec l'application (médias/sounds/..., médias/images/...)
        médias: () => APPLI.médias
    };
})();

window.Atelier = Atelier;
