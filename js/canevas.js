// =====================================================================
// The Atelier of the Apps — API de dessin
// ---------------------------------------------------------------------
// L'objet Pyt (window.Pyt) est appelé depuis LispE via evaljsc
// (voir basic/bibliothèque.lisp) : (evaljsc (list "Pyt.circle" x y r false))
// exécute en JavaScript : Pyt.circle(x, y, r, false);
//
// Le canevas a une taille logique (LARGEUR x HAUTEUR, 800 x 600 sauf appel à canevas) ; il est mis à
// l'échelle à l'écran. L'origine (0, 0) est en haut à gauche, y vers le bas.
// Une seconde couche transparente affiche la tortue sans laisser de trace.
// =====================================================================

const Pyt = (function () {
    // 800 x 600 par défaut ; canevas(largeur, hauteur) la change pour le programme en cours
    const LARGEUR_DÉFAUT = 800;
    const HAUTEUR_DÉFAUT = 600;
    const TAILLE_MAX = 4000;
    let LARGEUR = LARGEUR_DÉFAUT;
    let HAUTEUR = HAUTEUR_DÉFAUT;

    // Le canevas ne connaît que l'anglais : les couleurs, les noms des touches et des appareils
    // sont traduits avec le dictionnaire de la langue du programme (js/langues.js,
    // traductions.lisp) ; une application Web exportée embarque ce dictionnaire.
    let langue = 'English';          // la langue du programme en cours : (setq language "French")
    let répertoireLangue = '';       // son répertoire sur le site (French/...) ; "" dans une application
    const traduit = (catégorie, mot) => (typeof Langues !== 'undefined' ? Langues.traduit(langue, catégorie, mot) : String(mot));
    const rend = (catégorie, anglais) => (typeof Langues !== 'undefined' ? Langues.rend(langue, catégorie, anglais) : anglais);
    // Les messages pour l'élève sont écrits en français (la clé du dictionnaire, catégorie ui de
    // traductions.lisp) et rendus dans la langue du programme, qui n'est pas forcément celle de
    // l'interface : T("canevas : … entre 1 et {0}", 4000). Sans dictionnaire, les trous {0}, {1}…
    // sont remplis dans le texte français.
    const remplit = (texte, args) => String(texte).replace(/\{(\d+)\}/g, (tout, i) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : tout));
    const T = (texte, ...args) => (typeof Langues !== 'undefined'
        ? (Langues.uiDans || ((c, t, ...a) => Langues.ui(t, ...a)))(langue, texte, ...args)
        : remplit(texte, args));

    // Les couleurs nommées (toute couleur CSS reste utilisable : "#ff8800", "rgb(...)") : la
    // palette remplace les couleurs CSS du même nom, trop criardes (red, green...)
    const COLORS = {
        red: '#e53935', green: '#43a047', blue: '#1e88e5', yellow: '#fdd835',
        orange: '#fb8c00', purple: '#8e24aa', pink: '#ec407a', brown: '#6d4c41',
        black: '#000000', white: '#ffffff', gray: '#9e9e9e', grey: '#9e9e9e', cyan: '#00acc1',
        magenta: '#d81b60', turquoise: '#26a69a', beige: '#f5f0e1', gold: '#ffb300',
        silver: '#bdbdbd', navy: '#1a237e',
        // les nuances : light et dark
        'light red': '#ef9a9a', 'dark red': '#b71c1c',
        'light green': '#9ccc65', 'dark green': '#1b5e20',
        'light blue': '#64b5f6', 'dark blue': '#0d47a1',
        'light yellow': '#fff59d', 'dark yellow': '#f9a825',
        'light orange': '#ffcc80', 'dark orange': '#e65100',
        'light purple': '#ce93d8', 'dark purple': '#4a148c',
        'light pink': '#f8bbd0', 'dark pink': '#ad1457',
        'light brown': '#a1887f', 'dark brown': '#3e2723',
        'light gray': '#e0e0e0', 'dark gray': '#424242', 'light grey': '#e0e0e0', 'dark grey': '#424242',
        transparent: 'rgba(0,0,0,0)'
    };

    // Les noms des touches : le programme reçoit "left", "space", "enter"... traduits dans sa
    // langue ("gauche", "espace", "entrée") ; une lettre, un chiffre ou un signe reste tel quel
    const NOMS_TOUCHES = {
        ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down',
        ' ': 'space', Enter: 'enter', Escape: 'escape', Backspace: 'backspace',
        Tab: 'tab', Delete: 'delete', Insert: 'insert', Home: 'home', End: 'end',
        PageUp: 'pageup', PageDown: 'pagedown', Shift: 'shift', CapsLock: 'capslock',
        Control: 'ctrl', Alt: 'alt', AltGraph: 'altgr', Meta: 'cmd'
    };
    // le nom d'une touche dans la langue du programme, tel que quand_touche le reçoit
    const touchePourProgramme = (nom) => chaîneLispE(rend('key', nom));

    // ---------- La manette (API Gamepad) ----------
    // Le navigateur ne prévient pas : on lit l'état de la manette (navigator.getGamepads()) quand
    // le programme le demande (bouton_manette, stick_manette… dans la fonction d'animer), et, pour
    // quand_manette, à chaque image tant qu'un gestionnaire est posé. Les boutons suivent la
    // disposition « standard » (Xbox, PlayStation, Switch Pro, MFi) : leur nom anglais est leur
    // place dans gamepad.buttons ; la langue du programme les nomme (catégorie gamepad de
    // traductions.lisp). Une manette n'apparaît qu'après un appui sur l'un de ses boutons, une
    // fois la page ouverte (règle du navigateur).
    const BOUTONS_MANETTE = ['a', 'b', 'x', 'y', 'left_shoulder', 'right_shoulder', 'left_trigger', 'right_trigger',
        'select', 'start', 'left_stick', 'right_stick', 'up', 'down', 'left', 'right', 'home'];
    const ZONE_MORTE = 0.15;
    // la n-ième manette branchée (1 : la première), ou null
    function manette(n) {
        if (!navigator.getGamepads) return null;
        let liste;
        try { liste = [...navigator.getGamepads()].filter(Boolean); } catch (e) { return null; }
        return liste[Math.max(1, Math.trunc(nombre(n) || 1)) - 1] || null;
    }
    const enfoncé = (b) => !!b && (b.pressed || b.value > 0.5);
    // Safari ne donne les manettes qu'aux pages qui écoutent l'événement
    if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('gamepadconnected', () => { /* voir manette */ });
    // quand_manette : une boucle par image, tant qu'un gestionnaire est posé ; f(bouton) à chaque appui
    let boucleManette = null;
    const étatsManettes = new Map();         // index de la manette -> [bouton enfoncé…]
    function suisManettes() {
        boucleManette = null;
        if (!gestionnaires.manette) { étatsManettes.clear(); return; }
        let liste = [];
        try { liste = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : []; } catch (e) { liste = []; }
        for (const g of liste) {
            const avant = étatsManettes.get(g.index) || [];
            const maintenant = g.buttons.map(enfoncé);
            maintenant.forEach((oui, i) => {
                if (oui && !avant[i] && i < BOUTONS_MANETTE.length && gestionnaires.manette)
                    appelle(gestionnaires.manette, [chaîneLispE(rend('gamepad', BOUTONS_MANETTE[i]))]);
            });
            étatsManettes.set(g.index, maintenant);
        }
        boucleManette = requestAnimationFrame(suisManettes);
    }

    // ---------- La webcam, le micro et la parole ----------
    // ouvre_webcam(f), ouvre_micro(f) : le navigateur demande l'autorisation ; rien n'attend, f(Vrai)
    // ou f(Faux) vient plus tard (une continuation, voir attendsFin). Seulement sur une page sûre
    // (https ou localhost). ■ Arrêter et chaque exécution éteignent tout (arrêteMédias).
    const médias = { webcam: null, vidéo: null, miroir: false, micro: null, source: null, analyseur: null, enregistreurs: new Set(), parole: null };
    const pageSûre = () => !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    function coupe(flux) { if (flux) flux.getTracks().forEach(t => { try { t.stop(); } catch (e) { /* déjà fini */ } }); }
    function fermeWebcam() {
        coupe(médias.webcam);
        médias.webcam = null; médias.ouverture = false;
        const o = champs.get('\u0000webcam');
        if (o) { o.élément.remove(); champs.delete('\u0000webcam'); }
        if (médias.vidéo) { médias.vidéo.srcObject = null; médias.vidéo = null; }
    }
    function fermeMicro() {
        médias.enregistreurs.forEach(r => { try { r.onstop = null; r.stop(); } catch (e) { /* rien */ } });
        médias.enregistreurs.clear();
        if (médias.source) { try { médias.source.disconnect(); } catch (e) { /* rien */ } }
        coupe(médias.micro);
        médias.micro = null; médias.source = null; médias.analyseur = null;
    }
    function arrêteMédias() {
        arrêteCapteurs();
        midi.enfoncées.clear();
        midi.sansSortie = false;
        fermeWebcam();
        fermeMicro();
        if (médias.parole) { try { médias.parole.onend = null; médias.parole.abort(); } catch (e) { /* rien */ } médias.parole = null; }
    }
    // le message d'un refus de getUserMedia, dans la langue de l'interface
    function raisonRefus(quoi, e) {
        const n = e && e.name;
        if (n === 'NotAllowedError' || n === 'SecurityError') return T('{0} : le navigateur n\'a pas le droit d\'utiliser cet appareil (autorise-le pour ce site, puis recommence)', quoi);
        if (n === 'NotFoundError' || n === 'OverconstrainedError') return T('{0} : aucun appareil trouvé', quoi);
        if (n === 'NotReadableError') return T('{0} : l\'appareil est déjà utilisé par une autre application', quoi);
        return T('{0} : impossible d\'ouvrir l\'appareil ({1})', quoi, (e && e.message) || n || '');
    }
    // ---------- Les capteurs du téléphone et le GPS ----------
    // ouvre_capteurs(f) : l'orientation (deviceorientation) et le mouvement (devicemotion). Sur
    // iPhone, Safari exige une autorisation demandée pendant un clic (requestPermission) ; ailleurs,
    // rien n'est demandé, et un ordinateur sans capteur n'envoie rien (ou des valeurs nulles) :
    // f(Faux) au bout d'une seconde. Le GPS (geolocation) demande toujours l'autorisation.
    const capteurs = { actifs: false, beta: 0, gamma: 0, cap: -1, acc: [0, 0, 0], dernièreSecousse: 0, reçu: false, gps: null };
    function surOrientation(e) {
        if (e.beta === null && e.gamma === null) return;
        capteurs.reçu = true;
        capteurs.beta = e.beta || 0;
        capteurs.gamma = e.gamma || 0;
        if (typeof e.webkitCompassHeading === 'number') capteurs.cap = e.webkitCompassHeading;
        else if (e.alpha !== null && e.alpha !== undefined) capteurs.cap = (360 - e.alpha) % 360;
    }
    function surMouvement(e) {
        const a = e.acceleration, g = e.accelerationIncludingGravity;
        if (a && a.x !== null) capteurs.acc = [a.x || 0, a.y || 0, a.z || 0];
        // une secousse : une forte accélération (sans la pesanteur, ou avec, moins 9,8)
        const force = a && a.x !== null ? Math.hypot(a.x || 0, a.y || 0, a.z || 0)
            : g && g.x !== null ? Math.abs(Math.hypot(g.x || 0, g.y || 0, g.z || 0) - 9.81) : 0;
        if (force > 0) capteurs.reçu = true;
        const t = performance.now();
        if (force > 14 && t - capteurs.dernièreSecousse > 800 && gestionnaires.secousse) {
            capteurs.dernièreSecousse = t;
            appelle(gestionnaires.secousse, []);
        }
    }
    function arrêteCapteurs() {
        if (capteurs.actifs) {
            window.removeEventListener('deviceorientation', surOrientation);
            window.removeEventListener('devicemotion', surMouvement);
        }
        capteurs.actifs = false;
        if (capteurs.gps !== null && navigator.geolocation) navigator.geolocation.clearWatch(capteurs.gps);
        capteurs.gps = null;
    }
    // l'angle de l'écran : 0 en portrait, 90 ou -90 (270) en paysage
    function angleÉcran() {
        const a = (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);
        return ((a % 360) + 360) % 360;
    }
    const nombreGPS = (p) => [Math.round(p.coords.latitude * 1e7) / 1e7, Math.round(p.coords.longitude * 1e7) / 1e7, Math.round(p.coords.accuracy * 10) / 10];
    function raisonGPS(e) {
        if (e && e.code === 1) return T('GPS : le navigateur n\'a pas le droit de connaître la position (autorise-le pour ce site, puis recommence)');
        if (e && e.code === 3) return T('GPS : la position n\'est pas arrivée à temps');
        return T('GPS : la position n\'est pas disponible ({0})', (e && e.message) || '');
    }

    // ---------- Le MIDI (Web MIDI : Chrome, Edge, Firefox ; pas Safari) ----------
    // ouvre_midi(f) : l'accès aux appareils ; chaque entrée (clavier, contrôleur) envoie ses messages
    // à surMessageMidi, aussi pour un appareil branché ensuite (onstatechange). Les notes tenues sont
    // gardées pour note_midi_enfoncée ; quand_note_midi et quand_contrôle_midi rappellent le programme.
    const midi = { accès: null, enfoncées: new Set(), sansSortie: false };
    function surMessageMidi(e) {
        const [st, d1, d2] = e.data;
        const genre = st & 0xf0;
        if (genre === 0x90 && d2 > 0) {
            midi.enfoncées.add(d1);
            if (gestionnaires.noteMidi) appelle(gestionnaires.noteMidi, [String(d1), String(d2)]);
        } else if (genre === 0x80 || (genre === 0x90 && d2 === 0)) {
            midi.enfoncées.delete(d1);
            if (gestionnaires.noteMidi) appelle(gestionnaires.noteMidi, [String(d1), '0']);
        } else if (genre === 0xb0) {
            if (gestionnaires.contrôleMidi) appelle(gestionnaires.contrôleMidi, [String(d1), String(d2)]);
        }
    }
    function brancheMidi(a) { a.inputs.forEach(entrée => { entrée.onmidimessage = surMessageMidi; }); }

    // les échantillons du micro, de -1 à 1 (null sans micro)
    function échantillonsMicro() {
        const a = médias.analyseur;
        if (!a) return null;
        const t = new Float32Array(a.fftSize);
        a.getFloatTimeDomainData(t);
        return t;
    }

    // Les répertoires d'un projet, nommés en anglais par la bibliothèque (listFiles)
    const RÉPERTOIRES_PROJET = { images: 'images', sounds: 'sons', data: 'données', videos: 'vidéos' };

    let canevas = null, ctx = null, couche = null, ctxTortue = null;
    let état = null, tortue = null;
    let minuteries = [];        // appel_dans : [{ nom, ms, prochain, id }], id du setInterval (null en pause)
    // animer : une seule boucle requestAnimationFrame pour toutes les animations. Chaque animation
    // a un calendrier : un appel est prévu toutes les délai millisecondes ; une image de l'écran
    // déclenche l'appel prévu si elle tombe à moins d'une demi-image de son échéance. On obtient
    // ainsi le rythme demandé (50 par seconde pour 20 ms, 20 pour 50 ms), arrondi aux images de
    // l'écran, et une fois par image pour un délai plus court qu'une image. Après un retard, un
    // seul appel, sans rattrapage. La boucle s'arrête quand la page est cachée (le navigateur
    // suspend requestAnimationFrame) et quand il n'y a plus d'animation.
    let animations = [];        // [{ nom, ms, prochain }]
    // les bibliothèques qui animent à chaque image (lib3d : caméra qui suit, particules ; libanimation) :
    // [{ f(t), phase }], appelées avant ('avant') ou après ('après') les fonctions d'animer, au temps du
    // programme : elles suivent la pause et les sauts de l'horloge ; effacées par stop()
    let abonnésImage = [];
    const bouclePrévue = () => animations.length > 0 || abonnésImage.length > 0;
    let imageDemandée = null;
    let imagePrécédente = null;

    // ---------- L'écran qui reste allumé (Wake Lock) ----------
    // Un appareil qui s'endort suspend la page : une boucle d'agents ou un long calcul s'arrêterait.
    // garde_éveillé() (keep_awake) demande au navigateur de garder l'écran allumé tant que le programme
    // tourne ; l'éditeur le demande aussi pendant un tour de son IA. Le navigateur rend le verrou dès que
    // la page est cachée : on le redemande quand elle revient. Sans l'API (vieux navigateurs), rien ne se passe.
    const veille = { raisons: new Set(), verrou: null, demande: null };
    const veillePossible = () => typeof navigator !== 'undefined' && 'wakeLock' in navigator;
    function tientVeille() {
        if (!veille.raisons.size || veille.verrou || veille.demande || !veillePossible() || document.hidden) return;
        veille.demande = navigator.wakeLock.request('screen').then((v) => {
            veille.demande = null;
            if (!veille.raisons.size) { v.release().catch(() => {}); return; }
            veille.verrou = v;
            v.addEventListener('release', () => { if (veille.verrou === v) veille.verrou = null; });
        }).catch(() => { veille.demande = null; });
    }
    function règleVeille(raison, oui) {
        if (oui) veille.raisons.add(raison); else veille.raisons.delete(raison);
        if (veille.raisons.size) tientVeille();
        else if (veille.verrou) { const v = veille.verrou; veille.verrou = null; v.release().catch(() => {}); }
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) tientVeille(); });

    // ---------- L'horloge du programme (et du débogage par l'IA) ----------
    // animer, appel_dans et heure() lisent le temps ici. En marche normale, c'est l'horloge de la
    // page (performance.now), multipliée par une vitesse (1 par défaut). Les outils de l'IA
    // (control_time, capture_sequence, dans atelier.js) peuvent la mettre en pause : le temps du
    // programme est alors figé, et seul avanceTemps le fait avancer, image par image (60 par
    // seconde) : les animations et les appels réguliers tombent à leur heure, sans attendre en vrai.
    // Une nouvelle exécution remet la vitesse à 1 et repart en marche normale (sauf démarreEnPause).
    // Les boucles propres aux bibliothèques (libworld, librobot) gardent le temps réel.
    const horloge = { pause: false, vitesse: 1, réf: 0, base: 0, figé: 0, début: 0, enAvance: false, pauseAuDépart: false,
                      mesures: { images: 0, total: 0, max: 0, depuis: 0 } };
    function tempsProgramme() {
        if (horloge.pause) return horloge.figé;
        return horloge.base + (performance.now() - horloge.réf) * horloge.vitesse;
    }
    // la référence de la marche normale repart de l'instant présent (après une pause, un changement de vitesse)
    function recaleHorloge(v) { horloge.réf = performance.now(); horloge.base = v; }
    // les appels d'une image : animations dues à l'instant t (temps du programme), image = durée d'une image
    function uneImage(t, image) {
        // appel_dans : en pause, ce sont les images qui les déclenchent (voir callEvery)
        if (horloge.pause) {
            for (const m of minuteries.slice()) {
                // 0,01 ms de tolérance : l'instant demandé tombe pile sur un appel malgré les arrondis
                while (minuteries.includes(m) && m.prochain <= t + 0.01) { m.prochain += m.ms; appelle(m.nom, []); }
            }
        }
        const abonnés = (phase) => {
            for (const x of abonnésImage.slice()) {
                if (x.phase !== phase || !abonnésImage.includes(x)) continue;
                try { x.f(t); } catch (e) { signaleErreur(e.message || String(e)); abonnésImage = abonnésImage.filter(y => y !== x); }
            }
        };
        abonnés('avant');
        for (const a of animations.slice()) {
            if (!animations.includes(a)) continue;          // arrêtée par une animation précédente
            if (t < a.prochain - image / 2) continue;
            a.prochain += a.ms;
            if (a.prochain <= t) a.prochain = t + a.ms;     // en retard : pas de rattrapage
            const d = performance.now();
            appelle(a.nom, []);
            const durée = performance.now() - d;
            const m = horloge.mesures;
            m.images++; m.total += durée; if (durée > m.max) m.max = durée;
        }
        abonnés('après');
    }
    function boucleAnimations(t) {
        imageDemandée = null;
        if (horloge.pause) return;                          // reprendTemps relance la boucle
        t = tempsProgramme();
        // la durée d'une image de l'écran (16,7 ms à 60 Hz, 8,3 ms à 120 Hz), estimée
        const image = imagePrécédente === null ? 16.7 : Math.min(50, Math.max(4, (t - imagePrécédente) / horloge.vitesse));
        imagePrécédente = t;
        uneImage(t, image * horloge.vitesse);
        if (bouclePrévue() && imageDemandée === null) imageDemandée = requestAnimationFrame(boucleAnimations);
        else if (!bouclePrévue()) imagePrécédente = null;
    }
    // appel_dans en marche normale : un setInterval par minuterie, au rythme de la vitesse
    function lanceMinuterie(m) {
        m.id = setInterval(() => { m.prochain = tempsProgramme() + m.ms; appelle(m.nom, []); }, Math.max(10, m.ms / horloge.vitesse));
    }
    function arrêteMinuterie(m) { if (m.id !== null) clearInterval(m.id); m.id = null; }
    // laisser respirer la page pendant un saut dans le temps : un message, que le navigateur ne ralentit pas
    // dans un onglet caché (setTimeout(0) y attend une seconde)
    const canalRespire = new MessageChannel();
    const enAttenteRespire = [];
    canalRespire.port1.onmessage = () => { const f = enAttenteRespire.shift(); if (f) f(); };
    const respire = () => new Promise(r => { enAttenteRespire.push(r); canalRespire.port2.postMessage(0); });
    let gestionnaires = { clic: null, souris: null, glisse: null, touche: null, relâche: null, clicObjet: null, manette: null, secousse: null, noteMidi: null, contrôleMidi: null };
    // Images et sons chargés par le programme : charge_image et charge_son renvoient leur numéro
    let images = [];
    let sons = [];
    let vidéos = [];          // { vidéo (l'élément <video>), adresse, erreur } : voir charge_vidéo
    // Dessins préparés par le programme (nouveau_dessin, montre_dessin) : leurs commandes, par numéro
    let dessins = new Map();
    let enLecture = [];        // lecteurs <audio> en cours (solution de repli)
    let sourcesActives = [];   // sons Web Audio en cours
    const scènesVivantes = new Map();   // nom -> lien vivant d'une scène (Pyt.sceneLink)
    let audio = null;
    // Le contexte Web Audio est créé au premier son (pendant le clic sur « Exécuter »), et refait
    // si le navigateur l'a fermé (les sons déjà décodés servent dans le nouveau)
    function contexteAudio() {
        if (!audio || audio.state === 'closed') {
            const Contexte = window.AudioContext || window.webkitAudioContext;
            audio = Contexte ? new Contexte({ latencyHint: 'interactive' }) : null;
        }
        return audio;
    }
    // Réveille le son : le navigateur le garde « suspendu » tant que la page n'a pas reçu de geste,
    // et Safari le met en plus « interrompu » (interrupted, un état à lui) quand on change d'onglet,
    // quand l'ordinateur se met en veille, quand une autre application prend le son ou qu'un casque
    // se branche : sans resume(), il resterait muet jusqu'au rechargement de la page
    function réveilleAudio() {
        if (audio && audio.state !== 'running' && audio.state !== 'closed') audio.resume().catch(() => {});
    }
    // Augmente à chaque efface() ou fond() : une image qui finit de se charger après
    // un effacement n'est plus dessinée
    let génération = 0;
    // une scène 3D est montrée (montre_3d) : le canevas 2D devient une vitre transparente, posée
    // sur la couche 3D (voir scene3d.js) ; efface() et fond() en tiennent compte
    let mode3D = false;
    const scène3D = () => (typeof Scène3D !== 'undefined' ? Scène3D : null);
    // Fonction fournie par l'application pour exécuter du LispE : rappel(code)
    let rappel = null;
    let dessinTortuePrévu = false;

    function étatInitial() {
        return {
            trait: '#1a1a1a', remplissage: '#1a1a1a', épaisseur: 2,
            taille: 20, police: 'Inter, sans-serif'
        };
    }

    function tortueInitiale() {
        // La tortue n'apparaît qu'à la première commande de tortue (sauf si on l'a cachée)
        return { x: LARGEUR / 2, y: HAUTEUR / 2, cap: 0, crayon: true, visible: false, cachée: false };
    }

    function couleurCSS(c) {
        if (c === null || c === undefined) return '#000000';
        const nom = String(c).normalize('NFC').trim();
        const anglais = traduit('color', nom);
        return COLORS[anglais.toLowerCase()] || anglais;
    }

    function nombre(v, défaut) {
        const n = Number(v);
        return Number.isFinite(n) ? n : (défaut === undefined ? 0 : défaut);
    }

    function appliqueStyle() {
        ctx.strokeStyle = état.trait;
        ctx.fillStyle = état.remplissage;
        ctx.lineWidth = état.épaisseur;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.font = état.taille + 'px ' + état.police;
        ctx.textBaseline = 'top';
    }

    function traceForme(plein) {
        if (plein) ctx.fill(); else ctx.stroke();
    }

    // ---------------- La tortue (couche séparée) ----------------
    function utiliseTortue() {
        if (!tortue.cachée) tortue.visible = true;
        prévoitTortue();
    }

    function prévoitTortue() {
        if (dessinTortuePrévu) return;
        dessinTortuePrévu = true;
        requestAnimationFrame(() => {
            dessinTortuePrévu = false;
            dessineTortue();
        });
    }

    function dessineTortue() {
        if (!ctxTortue) return;
        ctxTortue.clearRect(0, 0, LARGEUR, HAUTEUR);
        if (!tortue.visible) return;
        const a = tortue.cap * Math.PI / 180;
        const t = 14;
        ctxTortue.save();
        ctxTortue.translate(tortue.x, tortue.y);
        ctxTortue.rotate(a);
        ctxTortue.beginPath();
        ctxTortue.moveTo(t, 0);
        ctxTortue.lineTo(-t * 0.7, t * 0.6);
        ctxTortue.lineTo(-t * 0.35, 0);
        ctxTortue.lineTo(-t * 0.7, -t * 0.6);
        ctxTortue.closePath();
        ctxTortue.fillStyle = 'rgba(179, 92, 42, 0.85)';
        ctxTortue.strokeStyle = '#5a2a10';
        ctxTortue.lineWidth = 1.5;
        ctxTortue.fill();
        ctxTortue.stroke();
        ctxTortue.restore();
    }

    // ---------------- Événements ----------------
    function positionSouris(ev) {
        const r = canevas.getBoundingClientRect();
        return {
            x: Math.round((ev.clientX - r.left) * LARGEUR / r.width),
            y: Math.round((ev.clientY - r.top) * HAUTEUR / r.height)
        };
    }

    // Le nom d'une fonction de rappel arrive en texte (animer("image", 20) aussi bien
    // qu'animer(image, 20)) : le transpileur ne le voit pas. On n'appelle donc qu'un
    // identifiant, et jamais une instruction de instructions_interdites (basic/transpiler.lisp)
    const instructionsInterdites = new Set(['eval', 'atom', 'atoms', 'use', 'link',
        'evaljs', 'evaljs_i', 'evaljs_d', 'evaljs_b', 'evaljs_j', 'evaljs_li', 'evaljs_ld', 'evaljs_lf',
        'asyncjs', 'evaljsc', 'asyncjsc', 'loadcode', 'load']);

    function appelle(nom, args) {
        if (!nom || !rappel) return;
        if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(nom) || instructionsInterdites.has(nom)) return;
        rappel('(' + nom + (args.length ? ' ' + args.join(' ') : '') + ')');
    }

    // ---------- Les attentes : demande, lire, lit_fichier ----------
    // Rien n'attend l'élève en bloquant la page : demande(question, f) pose la question dans
    // une petite fenêtre sur le canevas, lire(question, f) dans la console, lit_fichier(f)
    // ouvre la fenêtre de choix d'un fichier ; l'appel rend la main tout de suite, et le
    // programme continue. Quand l'élève a répondu, la valeur est gardée dans valeurReçue, puis
    // (_réponse_lue numéro) est évalué : bibliothèque.lisp y retrouve la fonction de rappel et
    // son argument, lit la valeur (Pyt.receivedValue) et appelle f(valeur) ou f(valeur, a).
    // Les attentes sont servies l'une après l'autre, dans l'ordre. ■ Arrêter, ou une nouvelle
    // exécution, les oublie : la génération change, et une réponse tardive (un fichier choisi
    // après coup) ne va pas au programme suivant.
    let attentes = [];            // [{ genre, question, id }] : celles qui attendent leur tour
    let attenteEnCours = null;    // celle qui est posée, ou null
    let générationAttentes = 0;
    // les calculs hors de la boucle (Pyt.calcule) : un worker par script, et les modules qui écoutent une variable
    const calculs = { workers: new Map(), écoutes: new Map() };
    // Le worker LispE des fonctions `worker` (js/worker-lispe.js) : un seul, avec un seul interpréteur
    // qui contient le code de toutes ces fonctions ; créé au premier appel, arrêté avec le programme
    const ICI_CANEVAS = (document.currentScript && document.currentScript.src) || document.baseURI;
    const VERSION_CANEVAS = (() => { const m = /\?v=[^&#]+/.exec(ICI_CANEVAS); return m ? m[0] : ''; })();
    const ouvrier = { w: null, code: null, échec: null };
    function arrêteOuvrier() {
        if (ouvrier.w) ouvrier.w.terminate();
        ouvrier.w = null; ouvrier.code = null;
    }
    // le répertoire de lispe.js, tel que la page l'a chargé (éditeur, Applications, application exportée)
    function répertoireLispE() {
        const s = Array.from(document.scripts).find(x => /\/lispe\.js(\?|$)/.test(x.src));
        return s ? s.src.replace(/lispe\.js(\?.*)?$/, '') : new URL('../lispe/', ICI_CANEVAS).href;
    }
    // le message d'une erreur LispE, sans la pile des appels du worker
    const messageOuvrier = (m) => {
        const lignes = String(m).split('\n').map(l => l.trim()).filter(Boolean);
        let texte = (lignes.reverse().find(l => /^Error/.test(l)) || lignes[0] || '').replace(/^Error:\s*/, '');
        // traduit comme les erreurs du programme (erreurs.js), sans « line: … in: … » : la ligne
        // désigne le code du worker, pas celui du programme
        texte = texte.replace(/,?\s*line:\s*\d+(\s*in:\s*[^,\n]*)?/g, '');
        if (typeof ErreursLispE !== 'undefined')
            texte = ErreursLispE.nettoieErreur(texte).replace(/^(Erreur|Error|오류)\s*:\s*/, '');
        return texte;
    };
    let valeurReçue = '';
    let cadreEnAttente = null;    // la fenêtre posée sur le canevas, ou null

    function prochaineAttente() {
        attenteEnCours = attentes.shift() || null;
        if (!attenteEnCours) return;
        const l = attenteEnCours, génération = générationAttentes;
        const répond = (valeur) => {
            if (génération !== générationAttentes) return;
            attenteEnCours = null;
            valeurReçue = String(valeur).normalize('NFC');
            if (rappel) rappel('(_réponse_lue ' + l.id + ')');
            valeurReçue = '';
            // la fonction de rappel a pu poser la question suivante
            if (!attenteEnCours) prochaineAttente();
        };
        const abandonne = (message) => {
            if (génération !== générationAttentes) return;
            attenteEnCours = null;
            if (message && window.Atelier && window.Atelier.info) window.Atelier.info(message);
            prochaineAttente();
        };
        if (l.genre === 'console') {
            if (window.Atelier && window.Atelier.afficheConsole) window.Atelier.afficheConsole();
            window.Atelier.poseQuestionConsole(l.question, répond, () => abandonne(''));
        } else if (l.genre === 'file') choisisFichier(répond, abandonne);
        else poseQuestionSurCanevas(l.question, répond, abandonne);
    }

    // appel_ia : les conversations avec l'IA en cours (■ Arrêter les interrompt)
    const appelsIA = new Set();

    // ---------- charge_page, ouvre_onglet : le Web (voir Pyt.loadPage, Pyt.openTab) ----------
    // l'adresse d'une page, en http:// ou https:// seulement (pas de javascript:, data:, file:…)
    function adresseWeb(adresse) {
        const texte = String(adresse === undefined || adresse === null ? '' : adresse).normalize('NFC').trim();
        if (!/^https?:\/\//i.test(texte)) return '';
        try { return new URL(texte).href; } catch (e) { return ''; }
    }
    // Avant chaque lecture ou chaque onglet, une fenêtre demande la permission, avec la case « Ne
    // pas redemander » (décochée) : cochée, les demandes de ce genre ne reviennent plus jusqu'au
    // rechargement de la page (la session ; rien n'est enregistré). Le dialogue 🔧 de l'IA peut
    // aussi ne jamais demander (permissionWeb : false dans ses réglages). Une seule fenêtre à la
    // fois : les demandes suivantes attendent leur tour.
    const webPermis = { page: false, onglet: false };
    let fileWeb = Promise.resolve();
    function permissionWeb(genre, url) {
        try { if (typeof IA !== 'undefined' && IA.réglages().permissionWeb === false) return Promise.resolve(true); } catch (e) { /* rien */ }
        const tour = fileWeb.then(async () => {
            if (webPermis[genre]) return true;
            const titre = genre === 'page' ? T('Ce programme veut lire une page Web') : T('Ce programme veut ouvrir un onglet');
            // l'adresse lisible (서울 plutôt que %EC%84%9C%EC%9A%B8)
            let lisible = url;
            try { lisible = decodeURI(url); } catch (e) { /* rien */ }
            const texte = genre === 'page'
                ? T('Le programme veut lire le contenu de la page {0}. L\'autoriser ?', lisible)
                : T('Le programme veut ouvrir {0} dans un nouvel onglet. L\'autoriser ?', lisible);
            const P = window.Atelier;
            if (!P || !P.dialogue) return window.confirm(titre + '\n\n' + texte);
            const caseRedemande = document.createElement('label');
            caseRedemande.className = 'case-dialogue';
            const coche = document.createElement('input');
            coche.type = 'checkbox';
            coche.checked = false;
            const étiquette = document.createElement('span');
            étiquette.textContent = T('Ne pas redemander pendant cette session');
            caseRedemande.append(coche, étiquette);
            const oui = await P.dialogue(titre, texte,
                [{ texte: T('Autoriser'), valeur: true, genre: 'principal' }, { texte: T('Refuser'), valeur: false }], caseRedemande);
            if (oui && coche.checked) webPermis[genre] = true;
            return !!oui;
        });
        fileWeb = tour.catch(() => false);
        return tour;
    }
    // le texte d'une page HTML : sans scripts, styles ni balises, un saut de ligne entre les blocs
    const BLOCS_HTML = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE',
        'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE',
        'TR', 'UL', 'CAPTION', 'DETAILS', 'SUMMARY']);
    function texteDeHTML(html) {
        const doc = new DOMParser().parseFromString(html, 'text/html');
        doc.querySelectorAll('script, style, noscript, template, svg, canvas, iframe, object').forEach(n => n.remove());
        const morceaux = [];
        const parcours = (n, pré) => {
            for (const x of n.childNodes) {
                if (x.nodeType === 3) morceaux.push(pré ? x.nodeValue : x.nodeValue.replace(/\s+/g, ' '));
                else if (x.nodeType === 1) {
                    const t = x.tagName;
                    if (t === 'BR') { morceaux.push('\n'); continue; }
                    const bloc = BLOCS_HTML.has(t);
                    if (bloc) morceaux.push('\n');
                    parcours(x, pré || t === 'PRE');
                    if (t === 'TD' || t === 'TH') morceaux.push('\t');
                    if (bloc) morceaux.push('\n');
                }
            }
        };
        const titre = (doc.title || '').trim();
        if (doc.body) parcours(doc.body, false);
        const corps = morceaux.join('').split('\n').map(l => l.replace(/[  ]+/g, ' ').replace(/^[ \t]+|[ \t]+$/g, '')).join('\n')
            .replace(/\n{3,}/g, '\n\n').trim();
        return titre && !corps.startsWith(titre) ? titre + '\n\n' + corps : corps;
    }
    const PAGE_MAX = 5 * 1024 * 1024;
    // La page, lue directement si le site le permet (CORS), sinon par le relais /page de
    // server.py (s'il sert l'Atelier). Le texte, si c'est du HTML ; sinon le fichier tel quel.
    async function lisPageWeb(url, signal) {
        let r = null;
        try { r = await fetch(url, { signal, credentials: 'omit' }); }
        catch (e) {
            if (e && e.name === 'AbortError') throw e;
            // refusée par le site (CORS) ou injoignable : on essaie le relais
            let relais = null;
            if (/^https?:$/.test(location.protocol)) {
                try { relais = await fetch(location.origin + '/page?url=' + encodeURIComponent(url), { signal }); }
                catch (e2) { if (e2 && e2.name === 'AbortError') throw e2; relais = null; }
            }
            if (!relais || !relais.headers.get('X-Atelier-Relay'))
                throw new Error(T('{0} ne se laisse pas lire depuis une autre page (CORS), ou ne répond pas. Avec python3 server.py, l\'Atelier passe par son relais et lit toutes les pages.', url));
            r = relais;
            if (r.status === 502) throw new Error(T('{0} ne répond pas : {1}', url, (await r.text().catch(() => '')).slice(0, 200)));
        }
        if (!r.ok) throw new Error(T('{0} a répondu {1}', url, r.status + (r.statusText ? ' ' + r.statusText : '')));
        const taille = Number(r.headers.get('Content-Length') || 0);
        if (taille > PAGE_MAX) throw new Error(T('la page est trop grande ({0} Mo ; 5 Mo au plus)', (taille / 1048576).toFixed(1)));
        let texte = await r.text();
        if (texte.length > PAGE_MAX) texte = texte.slice(0, PAGE_MAX);
        const genre = (r.headers.get('Content-Type') || '').toLowerCase();
        const html = genre.includes('html') || (!genre && /^\s*<(!doctype html|html)/i.test(texte));
        return html ? texteDeHTML(texte) : texte;
    }

    function oublieAttentes() {
        générationAttentes++;
        fermeNœud();
        appelsIA.forEach(c => { try { c.abort(); } catch (e) { /* rien */ } });
        appelsIA.clear();
        attentes = [];
        if (attenteEnCours && attenteEnCours.genre === 'console' && window.Atelier && window.Atelier.fermeQuestionConsole)
            window.Atelier.fermeQuestionConsole();
        if (cadreEnAttente) { cadreEnAttente.remove(); cadreEnAttente = null; }
        attenteEnCours = null;
    }

    // Une continuation : joue_son(son, f), joue_vidéo(v, x, y, f)… f(valeur) est appelée quand c'est
    // fini, par (_continuation numéro) (bibliothèque.lisp y retrouve f). L'attente compte dans
    // enCours (le programme ne s'arrête pas avant) ; Arrêter et chaque exécution l'oublient. Rend
    // null sans continuation (numéro < 0), sinon fin(valeur), avec fin.annule() pour y renoncer.
    function attendsFin(id) {
        const numéro = Math.trunc(nombre(id, -1));
        if (!(numéro >= 0)) return null;
        const génération = générationAttentes;
        const attente = { abort() {} };
        appelsIA.add(attente);
        let fait = false;
        const fin = (valeur) => {
            if (fait) return;
            fait = true;
            appelsIA.delete(attente);
            if (génération !== générationAttentes) return;
            valeurReçue = JSON.stringify({ v: valeur });
            if (rappel) rappel('(_continuation ' + numéro + ')');
            valeurReçue = '';
            if (window.Atelier && window.Atelier.signaleAnimation) window.Atelier.signaleAnimation();
        };
        fin.annule = () => { fait = true; appelsIA.delete(attente); if (window.Atelier && window.Atelier.signaleAnimation) window.Atelier.signaleAnimation(); };
        return fin;
    }

    // ---------- Les nœuds : un programme partagé sur le réseau local (voir server.py) ----------
    // ouvre_noeud(nom) : le programme devient un nœud MCP du serveur qui sert l'Atelier (server.py,
    // lancé avec --host 0.0.0.0 pour le réseau local) ; les autres appareils l'appellent par
    // appel_noeud(nom, outil, arguments, f), et tout client MCP par l'adresse <serveur>/mcp/<nom>.
    // Ses outils sont des fonctions du programme (outil_noeud(nom, f, description)) : f(arguments)
    // rend la réponse. Le serveur relaie : il envoie les appels au navigateur par un flux
    // d'événements (EventSource), et le navigateur poste les réponses. Arrêter ferme le nœud.
    let nœud = null;                  // { nom, jeton, flux }
    let outilsNœud = new Map();       // outil -> { fonction, description }
    let réponseNœud;                  // la réponse que Pyt.nodeAnswer range pendant l'appel d'un outil
    // une adresse du serveur qui sert la page ; une adresse complète (http://…) telle quelle
    const adresseServeur = (chemin) => new URL(chemin, location.origin).href;
    const segment = (s) => encodeURIComponent(String(s).normalize('NFC'));
    const MESSAGE_SANS_SERVEUR = 'les nœuds ne marchent que si l\'Atelier est servi par server.py (python3 server.py --host 0.0.0.0 pour le réseau local) : pas sur GitHub Pages, ni dans une application ouverte comme un fichier';

    function fermeNœud() {
        if (!nœud) return;
        const n = nœud;
        nœud = null;
        if (n.flux) n.flux.close();
        if (n.jeton) fetch(adresseServeur('/nodes/' + segment(n.nom) + '?token=' + encodeURIComponent(n.jeton)), { method: 'DELETE', keepalive: true }).catch(() => {});
    }

    // déclare le nœud au serveur (ou ses outils, quand il est déjà ouvert) : { token, mcp }
    async function déclareNœud(n) {
        let r = null, j = null;
        try {
            r = await fetch(adresseServeur('/nodes/' + segment(n.nom)), {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: n.nom, token: n.jeton || undefined,
                    tools: [...outilsNœud].map(([name, o]) => ({ name, description: o.description, inputSchema: { type: 'object' } })) })
            });
            j = await r.json();
        } catch (e) { j = null; }
        if (r && r.status === 409) throw new Error(T('le nom « {0} » est déjà pris par un autre nœud de ce serveur', n.nom));
        if (!r || !r.ok || !j || !j.token) throw new Error(T(MESSAGE_SANS_SERVEUR));
        n.jeton = j.token;
        return j;
    }

    // un appel arrive : la fonction du programme répond (par Pyt.nodeAnswer), la réponse repart
    function reçoitAppel(n, c) {
        const poste = (corps) => fetch(adresseServeur('/nodes/' + segment(n.nom) + '/answers?token=' + encodeURIComponent(n.jeton)), {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps)
        }).catch(() => {});
        const o = outilsNœud.get(String(c.tool));
        if (!o) { poste({ id: c.id, error: 'unknown tool ' + c.tool }); return; }
        valeurReçue = JSON.stringify({ v: c.arguments && typeof c.arguments === 'object' ? c.arguments : {} });
        réponseNœud = undefined;
        try { if (rappel) rappel('(_appel_noeud "' + o.fonction + '" ' + Math.trunc(nombre(c.id)) + ')'); }
        finally { valeurReçue = ''; }
        const r = réponseNœud;
        réponseNœud = undefined;
        poste(r === undefined ? { id: c.id, error: T('la fonction « {0} » du nœud a échoué (voir sa console)', o.fonction) } : { id: c.id, value: r });
        if (window.Atelier && window.Atelier.signaleAnimation) window.Atelier.signaleAnimation();
    }

    // la réponse d'un nœud (le résultat d'un outil MCP) en valeur du programme
    function valeurNœud(res) {
        const sc = res && res.structuredContent;
        if (sc && typeof sc === 'object') return Object.keys(sc).length === 1 && 'result' in sc ? sc.result : sc;
        const texte = ((res && res.content) || []).filter(x => x.type === 'text').map(x => x.text).join('\n');
        try { return JSON.parse(texte); } catch (e) { return texte; }
    }

    function erreurNœud(nom, outil, e) {
        const d = (e && e.data) || {};
        if (d.kind === 'node') return T('il n\'y a pas de nœud « {0} » sur ce serveur (nœuds ouverts : {1})', nom, (d.nodes || []).join(', ') || '—');
        if (d.kind === 'tool') return T('le nœud « {0} » n\'a pas d\'outil « {1} » (ses outils : {2})', nom, outil, (d.tools || []).join(', '));
        if (d.kind === 'timeout') return T('le nœud « {0} » n\'a pas répondu à temps', nom);
        return (e && e.message) || String(e);
    }

    // Une petite fenêtre sur le canevas : un texte, puis un champ (demande) ou un bouton
    // (lit_fichier) ; Entrée ou le bouton valide, Échap abandonne
    function cadreSurCanevas(texte, avecChamp, libelléBouton, valide, abandonne) {
        const cadre = document.createElement('form');
        cadre.className = 'question-canevas';
        const t = document.createElement('div');
        t.textContent = texte;
        cadre.appendChild(t);
        let champ = null;
        if (avecChamp) {
            champ = document.createElement('input');
            champ.type = 'text';
            champ.spellcheck = false;
            cadre.appendChild(champ);
        } else {
            const b = document.createElement('button');
            b.type = 'submit';
            b.className = 'question-canevas-bouton';
            b.textContent = libelléBouton;
            cadre.appendChild(b);
        }
        const aide = document.createElement('div');
        aide.className = 'question-canevas-aide';
        aide.textContent = avecChamp ? T('Entrée : répondre — Échap : abandonner') : T('Échap : abandonner');
        cadre.appendChild(aide);
        const ferme = () => { cadre.remove(); if (cadreEnAttente === cadre) cadreEnAttente = null; };
        cadre.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        const envoie = () => { const v = champ ? champ.value : ''; ferme(); valide(v); };
        cadre.addEventListener('submit', (ev) => { ev.preventDefault(); envoie(); });
        cadre.addEventListener('keydown', (ev) => {
            ev.stopPropagation();
            if (ev.key === 'Escape') { ev.preventDefault(); ferme(); abandonne(T('— Question abandonnée.')); }
            else if (ev.key === 'Enter' && champ) { ev.preventDefault(); envoie(); }
        });
        canevas.parentElement.appendChild(cadre);
        cadreEnAttente = cadre;
        (champ || cadre.querySelector('button')).focus();
    }

    function poseQuestionSurCanevas(question, répond, abandonne) {
        cadreSurCanevas(question || T('Ta réponse :'), true, '', répond, abandonne);
    }

    // lit_fichier : la fenêtre de choix d'un fichier. Le navigateur ne l'ouvre que juste après
    // un geste de l'élève (▶ Exécuter, un clic, une touche) ; sinon, un bouton sur le canevas
    // demande ce geste.
    function choisisFichier(répond, abandonne) {
        const entrée = document.createElement('input');
        entrée.type = 'file';
        entrée.addEventListener('change', async () => {
            const f = entrée.files[0];
            if (!f) { abandonne(T('— Aucun fichier choisi.')); return; }
            try { répond(await f.text()); }
            catch (e) { abandonne(T('Impossible de lire le fichier « {0} » : {1}', f.name, e.message)); }
        });
        entrée.addEventListener('cancel', () => abandonne(T('— Aucun fichier choisi.')));
        if (!navigator.userActivation || navigator.userActivation.isActive) { entrée.click(); return; }
        cadreSurCanevas(T('Le programme a besoin d\'un fichier de ton ordinateur.'), false, T('📂 Choisir le fichier'),
            () => entrée.click(), abandonne);
    }

    // une chaîne "..." de LispE : les sauts de ligne s'écrivent \n (un vrai saut de ligne
    // entre guillemets ne peut pas être relu par LispE)
    function chaîneLispE(s) {
        return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
            .replace(/\r\n?/g, '\n').replace(/\n/g, '\\n').replace(/\t/g, '\\t') + '"';
    }

    // GitHub Pages refuse parfois une requête (erreur 503) quand on en envoie beaucoup
    // à la fois (les 36 notes du piano) : on réessaie jusqu'à trois fois
    async function téléchargeAvecReprise(adresse, essais = 3) {
        for (let k = 1; ; k++) {
            const r = await fetch(adresse);
            if (r.ok) return r;
            if (k >= essais || r.status < 500) throw new Error(String(r.status));
            await new Promise(fin => setTimeout(fin, 300 * k));
        }
    }

    let dernièreErreur = '';

    // Le hasard de l'Atelier (aléatoire, hasard, choisis) : un générateur à graine
    // (mulberry32). Quand le programme repart du début après une réponse à demande(), il
    // reprend la même graine : il refait les mêmes tirages, et pose les mêmes questions.
    // set_random_seed(n) (graine_aléatoire en français, bibliothèque.lisp) la fixe avec Pyt.graine, en même
    // temps que celle de LispE (random_seed). Les bibliothèques (bruit des capteurs de librobot, sons de
    // libsound, personnages de libworld) tirent chacune dans leur propre flux (Pyt.randomFor(nom)), issu de
    // la même graine : un son de pas, qui tombe au rythme de l'affichage, ne décale pas les tirages du programme.
    let étatHasard = (Math.random() * 4294967296) >>> 0;
    const mélangeHasard = (x) => {
        x = Math.imul(x ^ (x >>> 15), x | 1);
        x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
        return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    function aléa() {
        étatHasard = (étatHasard + 0x6D2B79F5) >>> 0;
        return mélangeHasard(étatHasard);
    }
    let graineFlux = (Math.random() * 4294967296) >>> 0;
    const flux = new Map();               // nom de la bibliothèque -> état de son générateur
    function aléaDe(nom) {
        let s = flux.get(nom);
        if (s === undefined) {
            // l'état de départ : la graine mêlée au nom (FNV-1a), pour des flux différents d'une bibliothèque à l'autre
            let h = 2166136261;
            for (const c of nom) h = Math.imul(h ^ c.codePointAt(0), 16777619);
            s = (graineFlux ^ h) >>> 0;
        }
        s = (s + 0x6D2B79F5) >>> 0;
        flux.set(nom, s);
        return mélangeHasard(s);
    }
    // Les sons déjà décodés, par adresse (blob: d'un son du projet, fichier du site, https://).
    // Le programme s'exécute d'un seul trait, et demande() bloque la page : un son décodé
    // pendant que le programme tourne ne serait prêt qu'à la fin. Les sons nommés dans le
    // code sont donc décodés avant l'exécution (préchargeSons), et charge_son les trouve ici.
    const sonsDécodés = new Map();      // adresse -> AudioBuffer

    // Taille logique des deux calques ; le cadre suit les proportions (voir style.css)
    // ---------- Champs de saisie : saisie(clef, x, y, fonction) ----------
    // Un vrai champ <input>, posé sur le canevas en coordonnées du canevas (il suit
    // l'agrandissement et le plein écran). Entrée, ou un clic dans un autre champ,
    // appelle fonction(clef, valeur) ; la valeur est toujours un texte.
    const champs = new Map();     // clef -> { élément, fonction, x, y, l, envoyé }
    const LARGEUR_CHAMP = 200;    // en points du canevas ; largeur_saisie(l) la change
    let largeurChamp = LARGEUR_CHAMP;

    function placeChamp(champ) {
        const e = champ.élément;
        e.style.left = (champ.x * 100 / LARGEUR) + '%';
        e.style.top = (champ.y * 100 / HAUTEUR) + '%';
        // un bouton, une case ou un radio prend la largeur de son texte
        e.style.width = champ.l ? (champ.l * 100 / LARGEUR) + '%' : '';
        // les zones (zone_défilante, zone_texte) ont aussi une hauteur
        e.style.height = champ.h ? (champ.h * 100 / HAUTEUR) + '%' : '';
        // la police et la taille courantes (police, taille_texte) au moment de saisie() ;
        // la taille suit la largeur affichée du canevas (unités cqw)
        e.style.fontFamily = champ.police;
        e.style.fontSize = (champ.taille * 100 / LARGEUR) + 'cqw';
    }

    function envoieChamp(clef, toujours) {
        const champ = champs.get(clef);
        if (!champ) return;
        const valeur = champ.élément.value.normalize('NFC');
        // un clic dans un autre champ n'envoie la valeur que si elle a changé
        if (!toujours && valeur === champ.envoyé) return;
        champ.envoyé = valeur;
        // un instant plus tard : le champ peut être quitté pendant que le programme
        // s'exécute (active_saisie dans quand_touche), qu'on ne relance pas en plein milieu
        const fonction = champ.fonction;
        setTimeout(() => appelle(fonction, [chaîneLispE(clef), chaîneLispE(valeur)]), 0);
    }

    // Dans un champ, les flèches et Entrée vont aussi à quand_touche (pour passer d'un
    // champ à l'autre) ; gauche et droite seulement au bord du texte, pour pouvoir
    // encore déplacer le curseur pendant qu'on corrige
    function transmetTouche(ev) {
        if (!gestionnaires.touche) return;
        const e = ev.target, n = e.value.length, d = e.selectionStart, f = e.selectionEnd;
        const tout = d === 0 && f === n;
        let nom = null;
        if (ev.key === 'ArrowUp') nom = 'up';
        else if (ev.key === 'ArrowDown') nom = 'down';
        else if (ev.key === 'Enter') nom = 'enter';
        else if (ev.key === 'ArrowLeft' && ((d === 0 && f === 0) || tout)) nom = 'left';
        else if (ev.key === 'ArrowRight' && ((d === n && f === n) || tout)) nom = 'right';
        if (!nom) return;
        ev.preventDefault();
        appelle(gestionnaires.touche, [touchePourProgramme(nom)]);
    }

    // ---------- Les objets du canevas : saisie, bouton, case à cocher, bouton radio,
    // glissière, zone d'édition. Ils partagent la table champs (une clef = un objet) ;
    // un nouvel appel avec la même clef déplace l'objet, ou le remplace s'il est d'un autre genre.
    function objetDe(clef, genre, fabrique) {
        let o = champs.get(clef);
        if (o && o.genre !== genre) { o.élément.remove(); champs.delete(clef); o = null; }
        if (!o) {
            o = { clef, genre, envoyé: null };
            o.élément = fabrique(o);
            // un clic sur l'objet ne doit pas être pris pour un clic dans le canevas
            o.élément.addEventListener('pointerdown', (ev) => ev.stopPropagation());
            canevas.parentElement.appendChild(o.élément);
            champs.set(clef, o);
        }
        return o;
    }

    function poseObjet(o, nom, x, y, l) {
        o.fonction = String(nom);
        o.x = nombre(x);
        o.y = nombre(y);
        o.l = l;
        o.police = état.police;
        o.taille = état.taille;
        placeChamp(o);
        if (window.Atelier) window.Atelier.signaleAnimation(true);
    }

    // une case à cocher ou un bouton radio : la case, puis son texte, dans un <label>
    function fabriqueCoche(o, type, quandChange) {
        const l = document.createElement('label');
        l.className = 'objet-canevas coche-canevas';
        const c = document.createElement('input');
        c.type = type;
        const t = document.createElement('span');
        l.append(c, t);
        // la case rend le focus : la barre d'espace d'un jeu ne la changera pas
        c.addEventListener('change', () => { c.blur(); quandChange(); });
        o.entrée = c;
        o.texte = t;
        return l;
    }

    // une valeur venue de LispE en JSON (liste imbriquée) ; sinon la valeur telle quelle
    function lisJSON(v, défaut) {
        if (typeof v !== 'string') return v === undefined || v === null ? défaut : v;
        try { return JSON.parse(v); } catch (e) { return v; }
    }

    // Les pixels d'une zone du dessin : quatre valeurs par point (rouge, vert, bleu, opacité, de 0 à
    // 255), ligne après ligne. evaljs_li en fait une liste d'entiers, sans passer par du texte.
    // Une zone qui déborde du canevas y lit des points transparents (0, 0, 0, 0).
    // Une image venue d'un autre site interdit au navigateur de lire le dessin : l'erreur est
    // signalée au programme (voir _erreur_navigateur dans bibliothèque.lisp).
    // Une image du programme (numéro de capture_image ou de charge_image), prête pour appel_ia :
    // { type: 'image/jpeg', données: base64 }, réduite à 1024 points au plus de côté (une image coûte
    // des jetons à chaque envoi), sur fond blanc (le JPEG n'a pas de transparence)
    async function imagePourIA(numéro) {
        const img = images[numéro].img;
        try { if (img.decode) await img.decode(); } catch (e) { /* déjà prête, ou illisible : vu plus bas */ }
        const l0 = img.naturalWidth || img.width, h0 = img.naturalHeight || img.height;
        if (!(l0 > 0 && h0 > 0)) throw new Error(T('l\'image {0} n\'est pas encore chargée', numéro));
        const k = Math.min(1, 1024 / Math.max(l0, h0));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(l0 * k));
        c.height = Math.max(1, Math.round(h0 * k));
        const g = c.getContext('2d');
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        let url;
        try { url = c.toDataURL('image/jpeg', 0.85); }
        catch (e) { throw new Error(T('l\'image {0} vient d\'un autre site : le navigateur interdit de la lire', numéro)); }
        return { type: 'image/jpeg', données: url.slice(url.indexOf(',') + 1) };
    }

    // Le dessin tel qu'on le voit : en 3D, la couche 3D, puis le canevas 2D (transparent) par-dessus ;
    // sinon, le canevas 2D lui-même. Pour capture_image, couleur_pixel et pixels (et dessinAvecObjets).
    function dessinComplet() {
        const couche3D = mode3D && scène3D() ? scène3D().canevas() : null;
        if (!couche3D) return canevas;
        const c = document.createElement('canvas');
        c.width = LARGEUR;
        c.height = HAUTEUR;
        const cc = c.getContext('2d');
        cc.drawImage(couche3D, 0, 0, LARGEUR, HAUTEUR);   // la couche 3D peut être plus fine (écran haute densité)
        cc.drawImage(canevas, 0, 0);
        return c;
    }

    // Le dessin avec les objets du canevas (boutons, champs, cases, listes, zones…) peints par-dessus,
    // à leur place et avec leur aspect à l'écran : pour le bouton Image et l'image que reçoit l'IA.
    // Les objets sont des éléments de la page posés sur le canevas : on les repeint d'après leur
    // position et leur style calculé. couleur_pixel, pixels et capture_image lisent le dessin seul.
    function dessinAvecObjets() {
        const base = dessinComplet();
        if (!champs.size) return base;
        const rc = canevas.getBoundingClientRect();
        // un canevas caché (autre onglet, téléphone) n'a pas de disposition : le dessin seul
        if (!(rc.width > 0 && rc.height > 0)) return base;
        const c = document.createElement('canvas');
        c.width = LARGEUR;
        c.height = HAUTEUR;
        const g = c.getContext('2d');
        g.drawImage(base, 0, 0);
        const k = LARGEUR / rc.width;
        const boîte = (e) => {
            const r = e.getBoundingClientRect();
            return { x: (r.left - rc.left) * k, y: (r.top - rc.top) * HAUTEUR / rc.height, l: r.width * k, h: r.height * HAUTEUR / rc.height };
        };
        for (const o of champs.values()) {
            const e = o.élément;
            if (!e.isConnected || !e.getClientRects().length) continue;
            const s = getComputedStyle(e);
            if (s.visibility === 'hidden' || s.display === 'none') continue;
            g.save();
            try { peintObjet(g, o, s, boîte(e), boîte, k); } catch (x) { /* un objet mal peint ne doit pas priver de l'image */ }
            g.restore();
        }
        return c;
    }

    // les mesures d'un style calculé, en points du canevas
    const px = (v, k) => (parseFloat(v) || 0) * k;
    function policeDe(s, k) { return (s.fontStyle || 'normal') + ' ' + (s.fontWeight || '400') + ' ' + px(s.fontSize, k) + 'px ' + s.fontFamily; }
    function interligne(s, k) {
        const t = parseFloat(s.fontSize) || 16;
        if (s.lineHeight === 'normal') return 1.2 * t * k;
        return /px$/.test(s.lineHeight) ? px(s.lineHeight, k) : (parseFloat(s.lineHeight) || 1.2) * t * k;
    }
    function contour(g, b, rayon) {
        g.beginPath();
        if (g.roundRect && rayon > 0) g.roundRect(b.x, b.y, b.l, b.h, rayon); else g.rect(b.x, b.y, b.l, b.h);
    }
    // le fond et la bordure de l'élément ; rend la boîte intérieure (sans bordure ni marge intérieure)
    function peintBoîte(g, s, b, k) {
        const rayon = Math.min(px(s.borderTopLeftRadius, k), b.l / 2, b.h / 2);
        const fond = s.backgroundColor;
        if (fond && fond !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(fond)) { contour(g, b, rayon); g.fillStyle = fond; g.fill(); }
        const bord = px(s.borderTopWidth, k);
        if (bord > 0 && s.borderTopStyle !== 'none') {
            contour(g, { x: b.x + bord / 2, y: b.y + bord / 2, l: b.l - bord, h: b.h - bord }, Math.max(0, rayon - bord / 2));
            g.lineWidth = bord; g.strokeStyle = s.borderTopColor; g.stroke();
        }
        contour(g, b, rayon);
        g.clip();
        return { x: b.x + bord + px(s.paddingLeft, k), y: b.y + bord + px(s.paddingTop, k),
                 l: b.l - 2 * bord - px(s.paddingLeft, k) - px(s.paddingRight, k), h: b.h - 2 * bord - px(s.paddingTop, k) - px(s.paddingBottom, k),
                 bord };
    }
    function écrit(g, texte, s, k, x, y, aligne) {
        g.font = policeDe(s, k);
        g.fillStyle = s.color;
        g.textAlign = aligne || 'left';
        g.textBaseline = 'middle';
        g.fillText(texte, x, y);
    }
    // des lignes de texte, coupées à la largeur l si coupe est vrai (zone_édition)
    function lignesDe(g, texte, l, coupe) {
        const lignes = [];
        for (const ligne of String(texte).split('\n')) {
            if (!coupe) { lignes.push(ligne); continue; }
            let courante = '';
            for (const mot of ligne.split(/(\s+)/)) {
                if (courante && g.measureText(courante + mot).width > l) { lignes.push(courante); courante = mot.trimStart(); }
                else courante += mot;
            }
            lignes.push(courante);
        }
        return lignes;
    }
    // les barres de défilement (fines, grises, comme dans style.css) : il y a plus à voir
    function peintBarres(g, e, b, k, bord) {
        const épaisseur = 8 * k, x0 = b.x + bord, y0 = b.y + bord;
        g.fillStyle = '#9a9a9a';
        if (e.scrollHeight > e.clientHeight + 1) {
            const h = e.clientHeight * k, haut = Math.max(épaisseur * 2, h * e.clientHeight / e.scrollHeight);
            const y = y0 + (h - haut) * e.scrollTop / Math.max(1, e.scrollHeight - e.clientHeight);
            contour(g, { x: b.x + b.l - bord - épaisseur, y, l: épaisseur, h: haut }, épaisseur / 2); g.fill();
        }
        if (e.scrollWidth > e.clientWidth + 1) {
            const l = e.clientWidth * k, large = Math.max(épaisseur * 2, l * e.clientWidth / e.scrollWidth);
            const x = x0 + (l - large) * e.scrollLeft / Math.max(1, e.scrollWidth - e.clientWidth);
            contour(g, { x, y: b.y + b.h - bord - épaisseur, l: large, h: épaisseur }, épaisseur / 2); g.fill();
        }
    }
    function accentDe(e) {
        const a = getComputedStyle(e).accentColor;
        return a && a !== 'auto' ? a : '#1a73e8';
    }

    function peintObjet(g, o, s, b, boîte, k) {
        const e = o.élément;
        switch (o.genre) {
            case 'bouton': {
                const i = peintBoîte(g, s, b, k);
                écrit(g, e.textContent, s, k, i.x + i.l / 2, b.y + b.h / 2, 'center');
                break;
            }
            case 'bouton_image': {
                const img = e.querySelector('img');
                if (img && img.complete && img.naturalWidth) { const r = boîte(img); g.drawImage(img, r.x, r.y, r.l, r.h); }
                break;
            }
            case 'saisie': {
                const i = peintBoîte(g, s, b, k);
                écrit(g, e.value, s, k, i.x - e.scrollLeft * k, b.y + b.h / 2);
                break;
            }
            case 'zone': case 'texte': {
                const i = peintBoîte(g, s, b, k);
                g.font = policeDe(s, k);
                const lh = interligne(s, k);
                const lignes = lignesDe(g, o.genre === 'zone' ? e.value : e.textContent, i.l, o.genre === 'zone');
                lignes.forEach((l, n) => {
                    const y = i.y - e.scrollTop * k + (n + 0.5) * lh;
                    if (y > b.y - lh && y < b.y + b.h + lh) écrit(g, l, s, k, i.x - e.scrollLeft * k, y);
                });
                if (o.genre === 'texte') peintBarres(g, e, b, k, i.bord);
                break;
            }
            case 'défilante': {
                const i = peintBoîte(g, s, b, k);
                g.beginPath(); g.rect(b.x + i.bord, b.y + i.bord, b.l - 2 * i.bord, b.h - 2 * i.bord); g.clip();
                const r = boîte(o.surface);
                g.drawImage(o.surface, r.x, r.y, r.l, r.h);
                peintBarres(g, e, b, k, i.bord);
                break;
            }
            case 'case': case 'radio': {
                const r = boîte(o.entrée), coché = o.entrée.checked, accent = accentDe(o.entrée);
                const côté = Math.min(r.l, r.h);
                const cx = r.x + r.l / 2, cy = r.y + r.h / 2;
                g.lineWidth = Math.max(1, k);
                if (o.genre === 'case') {
                    contour(g, { x: cx - côté / 2, y: cy - côté / 2, l: côté, h: côté }, côté * 0.15);
                    g.fillStyle = coché ? accent : '#ffffff'; g.fill();
                    g.strokeStyle = coché ? accent : '#767676'; g.stroke();
                    if (coché) {
                        g.beginPath();
                        g.moveTo(cx - côté * 0.28, cy); g.lineTo(cx - côté * 0.07, cy + côté * 0.22); g.lineTo(cx + côté * 0.3, cy - côté * 0.22);
                        g.lineWidth = côté * 0.15; g.strokeStyle = '#ffffff'; g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke();
                    }
                } else {
                    g.beginPath(); g.arc(cx, cy, côté / 2 - g.lineWidth / 2, 0, 2 * Math.PI);
                    g.fillStyle = '#ffffff'; g.fill();
                    g.strokeStyle = coché ? accent : '#767676'; g.stroke();
                    if (coché) { g.beginPath(); g.arc(cx, cy, côté * 0.27, 0, 2 * Math.PI); g.fillStyle = accent; g.fill(); }
                }
                const t = boîte(o.texte);
                écrit(g, o.texte.textContent, getComputedStyle(o.texte), k, t.x, t.y + t.h / 2);
                break;
            }
            case 'glissière': {
                const min = Number(e.min), max = Number(e.max), v = Number(e.value);
                const p = max > min ? Math.max(0, Math.min(1, (v - min) / (max - min))) : 0;
                const rayon = Math.min(b.h * 0.36, b.l / 2), cy = b.y + b.h / 2;
                const x0 = b.x + rayon, x1 = b.x + b.l - rayon, x = x0 + p * (x1 - x0);
                const accent = accentDe(e);
                g.lineCap = 'round'; g.lineWidth = Math.max(2, b.h * 0.18);
                g.beginPath(); g.moveTo(x0, cy); g.lineTo(x1, cy); g.strokeStyle = '#d0d0d0'; g.stroke();
                g.beginPath(); g.moveTo(x0, cy); g.lineTo(x, cy); g.strokeStyle = accent; g.stroke();
                g.beginPath(); g.arc(x, cy, rayon, 0, 2 * Math.PI); g.fillStyle = accent; g.fill();
                break;
            }
            case 'déroulante': {
                const i = peintBoîte(g, s, b, k);
                const choix = e.options[e.selectedIndex];
                écrit(g, choix ? choix.text : '', s, k, i.x, b.y + b.h / 2);
                écrit(g, '▾', s, k, b.x + b.l - i.bord - px(s.paddingRight, k) - px(s.fontSize, k) * 0.3, b.y + b.h / 2, 'right');
                break;
            }
            case 'arbre': {
                const i = peintBoîte(g, s, b, k);
                // dans une branche repliée (Chrome donne quand même une place à son contenu caché) ;
                // le titre (summary) d'une branche fermée, lui, reste visible
                const repliée = (l) => {
                    for (let n = l.parentElement; n && n !== e; n = n.parentElement)
                        if (n.tagName === 'DETAILS' && !n.open && !(l.parentElement === n && l.tagName === 'SUMMARY')) return true;
                    return false;
                };
                for (const ligne of e.querySelectorAll('.arbre-élément')) {
                    if (!ligne.getClientRects().length || repliée(ligne)) continue;
                    const r = boîte(ligne);
                    if (r.y + r.h < b.y || r.y > b.y + b.h) continue;
                    const sl = getComputedStyle(ligne);
                    if (ligne.classList.contains('choisi')) { g.fillStyle = sl.backgroundColor; g.fillRect(r.x, r.y, r.l, r.h); }
                    let texte = ligne.textContent;
                    if (ligne.classList.contains('arbre-branche')) texte = (ligne.parentElement.open ? '▾ ' : '▸ ') + texte;
                    écrit(g, texte, sl, k, r.x + px(sl.paddingLeft, k), r.y + r.h / 2);
                }
                peintBarres(g, e, b, k, i.bord);
                break;
            }
        }
    }

    function lisPixels(fonction, x, y, l, h) {
        dernièreErreur = '';
        l = Math.round(l); h = Math.round(h);
        if (!(l > 0 && h > 0)) {
            // une clé par fonction (couleur_pixel, pixels) : son nom change avec la langue
            dernièreErreur = T(fonction + ' : la largeur et la hauteur doivent être plus grandes que 0');
            return new Uint8ClampedArray(0);
        }
        try {
            return dessinComplet().getContext('2d').getImageData(Math.round(x), Math.round(y), l, h).data;
        } catch (e) {
            dernièreErreur = T(fonction + ' : le dessin contient une image venue d\'un autre site, le navigateur interdit d\'en lire les pixels');
            return new Uint8ClampedArray(0);
        }
    }

    function valeurGlissière(o) {
        const v = Number(o.élément.value);
        return o.entiers ? Math.round(v) : Math.round(v * 1e6) / 1e6;
    }

    // l'appel au programme se fait un instant plus tard (voir envoieChamp)
    function appelleBientôt(fonction, args) {
        setTimeout(() => appelle(fonction, args), 0);
    }

    // Un bouton du canevas : à la souris, il agit au clic ; au doigt, dès qu'on le touche.
    // Un autre doigt peut alors rester posé sur le canevas (piloter le vaisseau d'une main,
    // tirer de l'autre) : les navigateurs ne font pas de « click » pour un toucher pendant
    // qu'un autre doigt est posé. Le click qui suit un toucher seul est ignoré : une seule fois.
    // (Chrome dit qu'un click vient du doigt, pointerType ; Safari non : on regarde alors s'il
    // suit de près un toucher.)
    function réagitAuClic(e, action) {
        let dernierToucher = -Infinity;
        e.addEventListener('pointerdown', (ev) => {
            if (ev.pointerType !== 'touch') return;
            dernierToucher = performance.now();
            action();
        });
        e.addEventListener('click', (ev) => {
            if (ev.pointerType === 'touch') return;
            if (!ev.pointerType && performance.now() - dernierToucher < 700) return;
            action();
        });
    }

    function retireChamps() {
        champs.forEach(c => c.élément.remove());
        champs.clear();
    }

    function dimensionne(lg, ht) {
        LARGEUR = lg;
        HAUTEUR = ht;
        if (canevas.width !== lg) canevas.width = couche.width = lg;
        if (canevas.height !== ht) canevas.height = couche.height = ht;
        canevas.parentElement.style.aspectRatio = lg + ' / ' + ht;
        canevas.parentElement.style.setProperty('--ratio', String(lg / ht));
        if (scène3D()) scène3D().dimensionne(lg, ht);
        const étiquette = document.getElementById('tailleCanevas');
        if (étiquette) étiquette.textContent = lg + ' × ' + ht;
        champs.forEach(placeChamp);
    }

    // portrait(l, h) — c'est canevas(l, h) — et paysage(l, h) : la taille du canevas selon le sens
    // de l'écran, pour une tablette ou un téléphone qu'on tourne (un ordinateur est en largeur).
    // Écran en largeur : la taille paysage, si le programme en a donné une ; sinon la taille
    // portrait (ou 800 × 600). Quand on tourne l'appareil, l'autre taille est prise aussitôt, et le
    // dessin est effacé, comme avec canevas(). Les deux tailles sont oubliées à chaque exécution.
    const formats = { portrait: null, paysage: null };
    let modèlesChoisis = [];        // choisir_modèle : les { fournisseur, modèle } de cette exécution ; l'identifiant n est modèlesChoisis[n - 1] (voir chooseModel)
    const requêteLargeur = window.matchMedia ? window.matchMedia('(orientation: landscape)') : null;
    const enLargeur = () => !requêteLargeur || requêteLargeur.matches;
    const formatVoulu = () => (enLargeur() && formats.paysage) || formats.portrait || [LARGEUR_DÉFAUT, HAUTEUR_DÉFAUT];
    // prend la taille voulue : toujours si forcé, sinon seulement si elle change ; le dessin est effacé
    function appliqueFormat(forcé) {
        const [lg, ht] = formatVoulu();
        if (!forcé && lg === LARGEUR && ht === HAUTEUR) return;
        dimensionne(lg, ht);
        const t = tortueInitiale();
        tortue.x = t.x; tortue.y = t.y; tortue.cap = t.cap;
        window.Pyt.clear();
        prévoitTortue();
    }
    if (requêteLargeur) {
        const tourne = () => { if (formats.portrait || formats.paysage) appliqueFormat(false); };
        if (requêteLargeur.addEventListener) requêteLargeur.addEventListener('change', tourne);
        else if (requêteLargeur.addListener) requêteLargeur.addListener(tourne);
    }
    // la taille donnée à canevas, portrait ou paysage ; null (et dernièreErreur) si elle ne va pas
    function taille(l, h, nom) {
        const lg = Math.round(nombre(l, NaN)), ht = Math.round(nombre(h, NaN));
        if (lg >= 1 && lg <= TAILLE_MAX && ht >= 1 && ht <= TAILLE_MAX) return [lg, ht];
        dernièreErreur = nom
            ? T('{0} : la largeur et la hauteur sont des nombres entre 1 et {1} (« {2} », « {3} »)', nom, TAILLE_MAX, l, h)
            : T('canevas : la largeur et la hauteur sont des nombres entre 1 et {0} (« {1} », « {2} »)', TAILLE_MAX, l, h);
        return null;
    }

    // L'adresse d'une image ou d'un son : un simple nom (« chat.png ») désigne un fichier
    // du répertoire images ou sons du projet ; une adresse avec un « / » (médias/sounds/coin.wav,
    // médias/images/étoile.svg) ou complète (https://...) garde son sens. null : le nom n'est pas
    // dans le projet.
    // Les médias du site, communs à toutes les langues, sont à la racine du site, dans médias/ :
    // médias/sounds (les sons, voir fabrique_sons.py) et médias/images.
    const RÉPERTOIRE_COMMUN = 'médias/';
    // Les anciens chemins mènent au même fichier : ceux des programmes déjà écrits ou des
    // applications déjà installées. Les sons étaient dans sounds/ (jusqu'au 2026-10-25), et avant
    // cela dans les médias des exemples de chaque langue (exemples/médias/ding.wav,
    // examples/media/tir.wav, 예제/미디어/딩.wav, …/piano/do_dièse_4.wav), comme les images.
    const ANCIENS_SONS = { ding: 'ding', pop: 'pop', tir: 'laser_shot', explosion: 'explosion', boum: 'boom',
        '딩': 'ding', '팝': 'pop', '발사': 'laser_shot', '폭발': 'explosion', '쿵': 'boom' };
    const ANCIENNES_IMAGES = { 'logo.png': 'logo.png', '로고.png': 'logo.png', 'étoile.svg': 'étoile.svg', '별.svg': 'étoile.svg' };
    const ANCIENNES_NOTES = {};
    ['C', 'C_sharp', 'D', 'D_sharp', 'E', 'F', 'F_sharp', 'G', 'G_sharp', 'A', 'A_sharp', 'B'].forEach((n, i) => {
        ANCIENNES_NOTES[['do', 'do_dièse', 'ré', 'ré_dièse', 'mi', 'fa', 'fa_dièse', 'sol', 'sol_dièse', 'la', 'la_dièse', 'si'][i]] = n;
        ANCIENNES_NOTES[['도', '도_샵', '레', '레_샵', '미', '파', '파_샵', '솔', '솔_샵', '라', '라_샵', '시'][i]] = n;
    });
    function médiaDéplacé(a) {
        if (a.startsWith('sounds/')) return RÉPERTOIRE_COMMUN + a;
        const m = /^(?:exemples\/médias|examples\/media|예제\/미디어)\/(.+)$/.exec(a);
        if (!m) return null;
        if (ANCIENNES_IMAGES[m[1]]) return RÉPERTOIRE_COMMUN + 'images/' + ANCIENNES_IMAGES[m[1]];
        const s = /^(?:(?:piano|피아노)\/(.+)_([345])|(.+))\.wav$/.exec(m[1]);
        if (!s) return null;
        if (s[1]) return ANCIENNES_NOTES[s[1]] ? RÉPERTOIRE_COMMUN + 'sounds/piano/' + ANCIENNES_NOTES[s[1]] + '_' + s[2] + '.wav' : null;
        const pas = /^(?:pas|발소리)_([1-4])$/.exec(s[3]);
        if (pas) return RÉPERTOIRE_COMMUN + 'sounds/march_' + pas[1] + '.wav';
        return ANCIENS_SONS[s[3]] ? RÉPERTOIRE_COMMUN + 'sounds/' + ANCIENS_SONS[s[3]] + '.wav' : null;
    }
    function adresseMédia(adresse, répertoire) {
        const brute = String(adresse).normalize('NFC').trim();
        const a = médiaDéplacé(brute) || brute;
        if (/^[a-z]+:/i.test(a)) return a;
        const chemin = a.startsWith(répertoire + '/') ? a : (a.includes('/') ? null : répertoire + '/' + a);
        // (FichiersProjet est une constante de fichiers-projet.js : elle n'est pas dans window)
        if (chemin && typeof FichiersProjet !== 'undefined' && FichiersProjet.existe(chemin)) return FichiersProjet.url(chemin);
        if (!a.includes('/') || a.startsWith(répertoire + '/')) return null;
        // les médias communs : à la racine du site, ou à côté de la page d'une application Web
        // (avec le numéro de version du site : le navigateur les garde, voir Langues.duSite)
        const duSite = (x) => (typeof Langues !== 'undefined' && Langues.duSite ? Langues.duSite(x) : x);
        if (a.startsWith(RÉPERTOIRE_COMMUN)) return duSite(a);
        // une autre adresse du site : dans le répertoire de la langue du programme
        // (French/…) ; une application Web la garde telle quelle
        return duSite(répertoireLangue ? répertoireLangue + '/' + a : a);
    }

    function signaleErreur(message) {
        if (window.Atelier && window.Atelier.erreur) window.Atelier.erreur(message);
        else console.error(message);
    }

    // ---------- Les glissés du doigt, sur une tablette ----------
    // Un doigt qui glisse sur le jeu ne doit pas faire défiler la page, ni être pris par le
    // navigateur pour un de ses gestes : quitter le plein écran en glissant vers le bas
    // (Safari sur iPad), tirer pour rafraîchir (Chrome sur Android), zoomer en pinçant.
    // touch-action (style.css) ne suffit pas toujours dans Safari : on annule aussi touchmove.
    // Les événements « pointer » du programme (quand_glisse, quand_souris) arrivent quand même.
    // Ce qui défile vraiment (la console sous le canevas, une zone d'édition, une liste)
    // garde son défilement.
    function défilable(élément, limite) {
        for (let e = élément; e && e !== limite; e = e.parentElement) {
            if (e.matches && e.matches('textarea, select, input')) return true;
            const s = getComputedStyle(e);
            if (/(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight) return true;
            if (/(auto|scroll)/.test(s.overflowX) && e.scrollWidth > e.clientWidth) return true;
        }
        return false;
    }

    // actif() : la protection ne vaut que tant qu'il rend vrai (par exemple en plein écran)
    function retientGlissés(élément, actif) {
        élément.addEventListener('touchmove', (ev) => {
            if (actif && !actif()) return;
            if (défilable(ev.target, élément)) return;
            if (ev.cancelable) ev.preventDefault();
        }, { passive: false });
        // le pincement de Safari, qui zoome la page et peut faire sortir du plein écran
        élément.addEventListener('gesturestart', (ev) => {
            if (actif && !actif()) return;
            ev.preventDefault();
        });
    }

    function installeÉvénements() {
        // le doigt qui glisse sur le canevas joue, il ne fait pas défiler la page
        retientGlissés(couche);
        // Événements « pointer » : la souris, mais aussi le doigt sur une tablette
        couche.addEventListener('pointerdown', (ev) => {
            // on garde le pointeur même s'il sort du canevas pendant un glissé
            if (couche.setPointerCapture) couche.setPointerCapture(ev.pointerId);
            const p = positionSouris(ev);
            // quand_clic_objet(f) : f(numéro) reçoit l'objet 3D sous la souris
            if (gestionnaires.clicObjet && mode3D) {
                const n = scène3D().objetSous(p.x, p.y);
                if (n >= 0) appelle(gestionnaires.clicObjet, [n]);
            }
            if (!gestionnaires.clic) return;
            appelle(gestionnaires.clic, [p.x, p.y]);
        });
        couche.addEventListener('pointermove', (ev) => {
            const p = positionSouris(ev);
            const aff = document.getElementById('coordonnées');
            if (aff) aff.textContent = T('x : {0}   y : {1}', p.x, p.y);
            // les valeurs d'un graphique, sous la souris
            montreBulleGraphique(ev, p);
            if (gestionnaires.souris) appelle(gestionnaires.souris, [p.x, p.y]);
            // bouton appuyé (ou doigt posé) : on fait glisser
            if (gestionnaires.glisse && (ev.buttons & 1)) appelle(gestionnaires.glisse, [p.x, p.y]);
        });
        couche.addEventListener('pointerleave', () => {
            const aff = document.getElementById('coordonnées');
            if (aff) aff.textContent = '';
            cacheBulleGraphique();
        });
        window.addEventListener('keydown', (ev) => {
            // On laisse l'éditeur et les champs de saisie tranquilles
            const cible = ev.target;
            if (cible && (cible.closest && cible.closest('.CodeMirror, input, textarea, select'))) return;
            const nom = (NOMS_TOUCHES[ev.key] || ev.key).normalize('NFC');
            // la touche est tenue : on retient son nom sous sa position physique (event.code),
            // pour lui associer exactement un relâchement, avec le même nom
            if (!ev.repeat) enfoncées.set(ev.code || ev.key, nom);
            if (!gestionnaires.touche && !gestionnaires.relâche && !minuteries.length && !animations.length) return;
            if (ev.key.startsWith('Arrow') || ev.key === ' ') ev.preventDefault();
            // quand_touche reçoit aussi les répétitions du système, comme avant
            if (gestionnaires.touche) appelle(gestionnaires.touche, [touchePourProgramme(nom)]);
        });
        // Le relâchement est toujours traité si l'appui a été retenu, même si le focus
        // est passé entre-temps à un champ de saisie : tout appui retenu reçoit un relâchement
        window.addEventListener('keyup', (ev) => {
            const code = ev.code || ev.key;
            if (!enfoncées.has(code)) return;
            const nom = enfoncées.get(code);
            enfoncées.delete(code);
            if (gestionnaires.relâche) appelle(gestionnaires.relâche, [touchePourProgramme(nom)]);
        });
        // Une touche relâchée pendant que la page n'a pas le focus n'envoie pas de keyup :
        // on relâche tout quand la fenêtre perd le focus ou que l'onglet est caché
        window.addEventListener('blur', () => relâcheTout(true));
        // sortie du plein écran (Échap, ou le navigateur) : une question posée sur le canevas
        // est abandonnée
        document.addEventListener('visibilitychange', () => { if (document.hidden) relâcheTout(true); });
    }

    // Les touches tenues : event.code -> le nom transmis au programme lors de l'appui
    const enfoncées = new Map();

    // ---------- Les gestes simulés par l'IA (outil simulate_input, dans atelier.js) ----------
    // De vrais événements du navigateur, envoyés là où la souris, le doigt ou le clavier les
    // enverraient : ils suivent le même chemin (quand_clic, quand_glisse, caméra libre, boutons,
    // touche_appuyée…). Ils ne quittent pas le canevas et ses objets, et n'ouvrent rien que le
    // navigateur réserve à un vrai geste (plein écran, micro, fichiers).
    function pointDuCanevas(x, y) {
        const r = canevas.getBoundingClientRect();
        if (!(r.width > 0 && r.height > 0)) throw new Error('the canvas is not visible on the screen');
        return { clientX: r.left + nombre(x) * r.width / LARGEUR, clientY: r.top + nombre(y) * r.height / HAUTEUR };
    }
    function pointeur(type, x, y, boutons) {
        const c = pointDuCanevas(x, y);
        const init = { bubbles: true, cancelable: true, composed: true, clientX: c.clientX, clientY: c.clientY,
                       pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: boutons };
        const ev = type.startsWith('pointer') ? new PointerEvent(type, init) : new MouseEvent(type, init);
        // un pointeur simulé n'existe pas pour le navigateur : le retenir (setPointerCapture, ici et dans
        // les contrôles de la caméra libre) échouerait ; le temps de l'événement, retenir ne fait rien
        couche.setPointerCapture = couche.releasePointerCapture = () => {};
        try { couche.dispatchEvent(ev); }
        finally { delete couche.setPointerCapture; delete couche.releasePointerCapture; }
    }
    // l'objet du canevas (bouton, champ, liste…) sous le point (x, y), s'il y en a un
    function objetSousPoint(x, y) {
        const c = pointDuCanevas(x, y);
        const e = document.elementFromPoint(c.clientX, c.clientY);
        return e && e.closest ? e.closest('.objet-canevas') : null;
    }
    function toucheDuNavigateur(nom) {
        const anglais = traduit('key', String(nom).normalize('NFC'));
        const k = Object.keys(NOMS_TOUCHES).find(x => NOMS_TOUCHES[x] === anglais);
        return k || anglais;
    }
    function clavier(type, nom) {
        const key = toucheDuNavigateur(nom);
        window.dispatchEvent(new KeyboardEvent(type, { key, code: 'Simulé' + key, bubbles: true, cancelable: true }));
    }
    function simule(g) {
        const genre = String(g.type || '');
        switch (genre) {
            case 'click': {
                const o = objetSousPoint(g.x, g.y);
                if (o) {
                    if (o.matches('input, textarea, select')) o.focus();
                    else o.click();
                    return 'widget';
                }
                pointeur('pointerdown', g.x, g.y, 1);
                pointeur('pointerup', g.x, g.y, 0);
                pointeur('click', g.x, g.y, 0);
                return 'canvas';
            }
            case 'move': pointeur('pointermove', g.x, g.y, 0); return 'canvas';
            case 'press': pointeur('pointerdown', g.x, g.y, 1); return 'canvas';
            case 'drag_to': pointeur('pointermove', g.x, g.y, 1); return 'canvas';
            case 'release': pointeur('pointerup', g.x, g.y, 0); return 'canvas';
            case 'wheel': {
                const c = pointDuCanevas(g.x ?? LARGEUR / 2, g.y ?? HAUTEUR / 2);
                couche.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: c.clientX, clientY: c.clientY, deltaY: nombre(g.delta, 100) }));
                return 'canvas';
            }
            case 'key_down': clavier('keydown', g.key); return 'keyboard';
            case 'key_up': clavier('keyup', g.key); return 'keyboard';
            case 'type': {
                const o = objetSousPoint(g.x, g.y);
                if (!o || !o.matches('input, textarea')) throw new Error('there is no text field at (' + g.x + ', ' + g.y + ')');
                o.focus();
                o.value = String(g.text ?? '');
                o.dispatchEvent(new Event('input', { bubbles: true }));
                if (g.enter !== false) o.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
                return 'widget';
            }
            default: throw new Error('unknown gesture "' + genre + '"');
        }
    }

    // prévenir : appeler quand_relâche pour chacune (perte du focus) ; sinon (nouvelle
    // exécution, Arrêter), on oublie simplement les touches
    function relâcheTout(prévenir) {
        const noms = [...enfoncées.values()];
        enfoncées.clear();
        if (prévenir && gestionnaires.relâche) noms.forEach(nom => appelle(gestionnaires.relâche, [touchePourProgramme(nom)]));
    }

    // ================= API publique =================
    // les graphiques parlent la langue du programme (les nombres, « Autre », « Total »…)
    const langueDesGraphiques = () => langue;
    // ---------- Graphiques : graphique(genre, valeurs, étiquettes, options) ----------
    // Les graphiques d'un tableur : colonnes, barres (groupées, empilées, à 100 %), courbes,
    // aires, camembert, anneau, nuage de points, bulles, radar, répartition (histogramme des
    // classes), boîte à moustaches, cascade, entonnoir et mosaïque. Ils se dessinent dans tout
    // le canevas ou dans une zone [x, y, largeur, hauteur] (option zone), à partir d'un seul
    // texte JSON : [genre, valeurs, étiquettes, options], préparé par bibliothèque.lisp.
    // Le genre et les clés des options s'écrivent dans n'importe quelle langue du site (avec ou
    // sans accents) : GENRES_GRAPHIQUE et OPTIONS_GRAPHIQUE donnent le nom de chaque langue.
    // Les couleurs suivent une palette vérifiée pour les daltoniens, toujours dans le même ordre ;
    // au-delà de huit parts, un camembert regroupe les plus petites dans « Autre ». Les textes ne
    // prennent jamais la couleur d'une série. Le survol de la souris montre les valeurs
    // (survolsGraphiques, voir installeÉvénements).
    const PALETTE_GRAPHIQUE = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'];
    // le texte posé sur une couleur : blanc, sauf sur le jaune
    const ENCRE_SUR = (couleur) => (couleur === '#eda100' ? '#0b0b0b' : '#ffffff');
    const ENCRE = { titre: '#0b0b0b', texte: '#52514e', discret: '#898781', grille: '#e1e0d9', axe: '#c3c2b7' };
    // une seule teinte, du plus foncé au plus clair (mosaïque, entonnoir)
    const RAMPE_BLEUE = ['#104281', '#184f95', '#1c5cab', '#256abf', '#2a78d6', '#3987e5', '#5598e7'];
    const HAUSSE = '#2a78d6', BAISSE = '#e34948', CUMUL = '#898781';
    const POLICE_GRAPHIQUE = 'system-ui, -apple-system, "Segoe UI", sans-serif';
    // [anglais, français, coréen, autres noms acceptés]
    const GENRES_GRAPHIQUE = [
        ['column', 'colonnes', '세로막대', ['colonne', 'histogramme', 'columns', '세로막대형', '막대']],
        ['bar', 'barres', '가로막대', ['barre', 'bars', '가로막대형']],
        ['stacked_column', 'colonnes_empilées', '누적세로막대', ['colonne_empilée', 'histogramme_empilé', 'stacked_columns', '누적세로막대형']],
        ['stacked_bar', 'barres_empilées', '누적가로막대', ['barre_empilée', 'stacked_bars', '누적가로막대형']],
        ['line', 'courbes', '꺾은선', ['courbe', 'lignes', 'lines', '꺾은선형', '선']],
        ['area', 'aires', '영역', ['aire', 'areas', '영역형']],
        ['stacked_area', 'aires_empilées', '누적영역', ['aire_empilée', 'stacked_areas', '누적영역형']],
        ['pie', 'camembert', '원형', ['secteurs', 'disque', 'pie_chart', '파이', '원그래프']],
        ['doughnut', 'anneau', '도넛', ['beignet', 'donut', '도넛형']],
        ['scatter', 'nuage', '분산형', ['nuage_de_points', 'points', 'dispersion', '분산', '산점도']],
        ['bubble', 'bulles', '거품형', ['bulle', 'bubbles', '거품', '버블']],
        ['radar', 'radar', '방사형', ['toile', 'spider', '레이더']],
        ['histogram', 'répartition', '히스토그램', ['repartition', 'distribution', 'classes', '도수분포']],
        ['box', 'boîte', '상자수염', ['boîte_à_moustaches', 'moustaches', 'boxplot', 'box_plot', '상자', '상자그림']],
        ['waterfall', 'cascade', '폭포', ['waterfall_chart', '폭포형']],
        ['funnel', 'entonnoir', '깔때기', ['funnel_chart', '깔때기형']],
        ['treemap', 'mosaïque', '트리맵', ['mosaique', 'carte_proportionnelle', 'tree_map']]
    ];
    const OPTIONS_GRAPHIQUE = [
        ['title', 'titre', '제목', []],
        ['series', 'séries', '계열', ['serie', 'série']],
        ['zone', 'zone', '위치', ['region', 'area']],
        ['colors', 'couleurs', '색', ['colours', 'couleur', 'color', '색상']],
        ['x_axis', 'axe_x', 'x축', ['xlabel', 'titre_x']],
        ['y_axis', 'axe_y', 'y축', ['ylabel', 'titre_y']],
        ['values', 'valeurs', '값', ['valeur', 'show_values']],
        ['legend', 'légende', '범례', []],
        ['percent', 'pourcentage', '백분율', ['pourcent', 'percentage', '100']],
        ['bins', 'classes', '구간', ['bin', 'intervalles']],
        ['trend', 'tendance', '추세선', ['trendline', 'droite']],
        ['total', 'total', '합계', []],
        ['min', 'min', '최소', ['minimum']],
        ['max', 'max', '최대', ['maximum']],
        ['background', 'fond', '배경', []],
        ['hover', 'survol', '툴팁', ['tooltips', 'infobulles', 'tooltip']],
        ['markers', 'points', '표식', ['marqueurs', 'marker']]
    ];
    const INDEX_LANGUE_GRAPHIQUE = { English: 0, French: 1, Korean: 2 };
    // sans accents, en minuscules, les espaces et les tirets deviennent _ : « Colonnes empilées »
    // et « colonnes_empilees » désignent le même genre
    const clefGraphique = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC')
        .toLowerCase().trim().replace(/[\s\-]+/g, '_');
    function indexeNoms(table) {
        const index = new Map();
        for (const [en, fr, ko, autres] of table) for (const nom of [en, fr, ko, ...autres]) index.set(clefGraphique(nom), en);
        return index;
    }
    const INDEX_GENRES = indexeNoms(GENRES_GRAPHIQUE);
    const INDEX_OPTIONS = indexeNoms(OPTIONS_GRAPHIQUE);
    const nomsDansLangue = (table) => table.map(l => l[INDEX_LANGUE_GRAPHIQUE[langueDesGraphiques()] ?? 1]).join(', ');
    const LOCALE_GRAPHIQUE = { French: 'fr-FR', English: 'en-US', Korean: 'ko-KR' };
    const localeGraphique = () => LOCALE_GRAPHIQUE[langueDesGraphiques()] || 'fr-FR';

    // Les zones survolées des graphiques du canevas : { x, y, l, h, texte } (un rectangle),
    // { cx, cy, r0, r1, a0, a1, texte } (une part) ou { cx, cy, r, texte } (un point).
    // efface() et fond() les oublient ; un graphique redessiné remplace ceux de sa zone.
    let survolsGraphiques = [];
    let bulleGraphique = null;
    function survolSous(x, y) {
        for (let i = survolsGraphiques.length - 1; i >= 0; i--) {
            const s = survolsGraphiques[i];
            if (s.l !== undefined) { if (x >= s.x && x <= s.x + s.l && y >= s.y && y <= s.y + s.h) return s; }
            else if (s.r0 !== undefined) {
                const d = Math.hypot(x - s.cx, y - s.cy);
                if (d < s.r0 || d > s.r1) continue;
                let a = Math.atan2(y - s.cy, x - s.cx);
                while (a < s.a0) a += 2 * Math.PI;
                if (a <= s.a1) return s;
            } else if (Math.hypot(x - s.cx, y - s.cy) <= s.r) return s;
        }
        return null;
    }
    function montreBulleGraphique(ev, p) {
        const s = survolsGraphiques.length ? survolSous(p.x, p.y) : null;
        if (!s) { cacheBulleGraphique(); return; }
        if (!bulleGraphique) {
            bulleGraphique = document.createElement('div');
            bulleGraphique.className = 'bulle-graphique';
            Object.assign(bulleGraphique.style, {
                position: 'fixed', zIndex: 50, pointerEvents: 'none', whiteSpace: 'pre', background: '#ffffff',
                color: ENCRE.titre, font: '12px/1.45 ' + POLICE_GRAPHIQUE, padding: '6px 9px', borderRadius: '6px',
                border: '1px solid rgba(11,11,11,0.10)', boxShadow: '0 2px 8px rgba(0,0,0,0.12)'
            });
        }
        // dans le cadre du canevas, pour rester visible en plein écran
        const parent = canevas.parentElement || document.body;
        if (bulleGraphique.parentElement !== parent) parent.appendChild(bulleGraphique);
        bulleGraphique.textContent = s.texte;
        bulleGraphique.hidden = false;
        const l = bulleGraphique.offsetWidth, h = bulleGraphique.offsetHeight;
        let gauche = ev.clientX + 14, haut = ev.clientY + 14;
        if (gauche + l > window.innerWidth - 4) gauche = ev.clientX - l - 14;
        if (haut + h > window.innerHeight - 4) haut = ev.clientY - h - 14;
        bulleGraphique.style.left = Math.max(4, gauche) + 'px';
        bulleGraphique.style.top = Math.max(4, haut) + 'px';
    }
    function cacheBulleGraphique() { if (bulleGraphique) bulleGraphique.hidden = true; }
    function oublieGraphiques() { survolsGraphiques = []; cacheBulleGraphique(); }

    function dessineGraphique(texte) {
        let spec;
        try { spec = typeof texte === 'string' ? JSON.parse(texte) : texte; } catch (e) { return T('graphique : données illisibles'); }
        let [genreDonné, valeurs, étiquettes, optionsDonnées] = Array.isArray(spec) ? spec : [];
        // graphique(genre, valeurs, options) : les options à la place des étiquettes
        if (étiquettes && typeof étiquettes === 'object' && !Array.isArray(étiquettes) && !optionsDonnées) {
            optionsDonnées = étiquettes; étiquettes = null;
        }
        if (typeof genreDonné !== 'string') return T('graphique : le genre est un texte, par exemple « {0} » (genres : {1})', GENRES_GRAPHIQUE[0][INDEX_LANGUE_GRAPHIQUE[langueDesGraphiques()] ?? 1], nomsDansLangue(GENRES_GRAPHIQUE));
        const genre = INDEX_GENRES.get(clefGraphique(genreDonné));
        if (!genre) return T('graphique : genre inconnu « {0} » (genres : {1})', genreDonné, nomsDansLangue(GENRES_GRAPHIQUE));
        const o = {};
        if (optionsDonnées !== null && optionsDonnées !== undefined) {
            if (typeof optionsDonnées !== 'object' || Array.isArray(optionsDonnées)) return T('graphique : les options sont un dictionnaire, par exemple {"titre": "Mon graphique"}');
            for (const [k, v] of Object.entries(optionsDonnées)) {
                const clef = INDEX_OPTIONS.get(clefGraphique(k));
                if (!clef) return T('graphique : option inconnue « {0} » (options : {1})', k, nomsDansLangue(OPTIONS_GRAPHIQUE));
                o[clef] = v;
            }
        }
        // la zone du graphique
        let zx = 0, zy = 0, zl = LARGEUR, zh = HAUTEUR;
        if (o.zone !== undefined && o.zone !== null) {
            const z = o.zone;
            if (!Array.isArray(z) || z.length !== 4 || z.some(v => typeof v !== 'number' || !Number.isFinite(v)) || z[2] < 40 || z[3] < 40)
                return T('graphique : la zone est [x, y, largeur, hauteur], avec une largeur et une hauteur d\'au moins 40');
            [zx, zy, zl, zh] = z;
        }
        const g = { genre, o, zx, zy, zl, zh, étiquettes: Array.isArray(étiquettes) ? étiquettes.map(e => (e === null || e === undefined ? '' : String(e))) : [] };
        const principal = ctx.canvas === canevas;
        if (principal) survolsGraphiques = survolsGraphiques.filter(s => !dansZone(s, g));
        g.survols = principal && o.hover !== false ? survolsGraphiques : [];
        ctx.save();
        try {
            ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.setLineDash([]);
            ctx.globalAlpha = 1;
            const peintre = {
                column: graphiqueCatégories, bar: graphiqueCatégories, stacked_column: graphiqueCatégories,
                stacked_bar: graphiqueCatégories, line: graphiqueCatégories, area: graphiqueCatégories,
                stacked_area: graphiqueCatégories, pie: graphiqueCamembert, doughnut: graphiqueCamembert,
                scatter: graphiqueNuage, bubble: graphiqueNuage, radar: graphiqueRadar, histogram: graphiqueRépartition,
                box: graphiqueBoîte, waterfall: graphiqueCascade, funnel: graphiqueEntonnoir, treemap: graphiqueMosaïque
            }[genre];
            return peintre(g, valeurs) || '';
        } finally { ctx.restore(); }
    }
    const dansZone = (s, g) => {
        const x = s.l !== undefined ? s.x + s.l / 2 : s.cx, y = s.l !== undefined ? s.y + s.h / 2 : s.cy;
        return x >= g.zx && x <= g.zx + g.zl && y >= g.zy && y <= g.zy + g.zh;
    };

    // ---- les données ----
    const estNombre = (v) => typeof v === 'number' && Number.isFinite(v);
    // une liste de nombres (une série) ou une liste de listes (une série chacune) ; Rien est un trou
    function sériesDe(valeurs, max = PALETTE_GRAPHIQUE.length) {
        if (!Array.isArray(valeurs) || !valeurs.length) return T('graphique : il faut une liste de nombres, ou une liste de listes de nombres (une par série)');
        const séries = valeurs.every(v => Array.isArray(v)) ? valeurs : [valeurs];
        for (const s of séries) for (const v of s) {
            if (v !== null && !estNombre(v)) return T('graphique : « {0} » n\'est pas un nombre', Array.isArray(v) ? JSON.stringify(v) : v);
        }
        if (séries.length > max) return T('graphique : {0} séries au plus (il y en a {1})', max, séries.length);
        return séries;
    }
    const nomsSéries = (g, n) => Array.from({ length: n }, (_, i) =>
        (Array.isArray(g.o.series) && g.o.series[i] !== undefined && g.o.series[i] !== null) ? String(g.o.series[i]) : (n === 1 ? (g.o.title ? String(g.o.title) : T('Valeur')) : T('Série {0}', i + 1)));
    const étiquette = (g, i) => (g.étiquettes[i] !== undefined && g.étiquettes[i] !== '' ? g.étiquettes[i] : String(i + 1));
    function couleursSéries(g, n) {
        const données = Array.isArray(g.o.colors) ? g.o.colors : (typeof g.o.colors === 'string' ? [g.o.colors] : []);
        return Array.from({ length: n }, (_, i) => (données[i] !== undefined && données[i] !== null ? couleurCSS(données[i]) : PALETTE_GRAPHIQUE[i % PALETTE_GRAPHIQUE.length]));
    }
    function formatGraphique(v, options = {}) {
        if (!estNombre(v)) return '—';
        const opt = Math.abs(v) >= 10000 && options.compact !== false
            ? { notation: 'compact', maximumFractionDigits: 1 }
            : { maximumFractionDigits: options.décimales ?? (Math.abs(v) >= 100 ? 1 : 2) };
        try { return new Intl.NumberFormat(localeGraphique(), opt).format(v); } catch (e) { return String(Math.round(v * 100) / 100); }
    }
    const pourcent = (v) => { try { return new Intl.NumberFormat(localeGraphique(), { style: 'percent', maximumFractionDigits: 1 }).format(v); } catch (e) { return Math.round(v * 1000) / 10 + ' %'; } };

    // ---- l'échelle : des graduations rondes ----
    function pasRond(x) {
        const e = Math.floor(Math.log10(x)), f = x / 10 ** e;
        return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * 10 ** e;
    }
    function échelle(min, max, n = 5) {
        if (!(max > min)) { if (max === 0) max = 1; else if (max > 0) min = 0; else max = 0; }
        if (!(max > min)) { min -= 1; max += 1; }
        const pas = pasRond((max - min) / n);
        const bas = Math.floor(min / pas + 1e-9) * pas, haut = Math.ceil(max / pas - 1e-9) * pas;
        const décimales = Math.max(0, -Math.floor(Math.log10(pas) + 1e-9));
        const graduations = [];
        for (let v = bas; v <= haut + pas / 2; v += pas) graduations.push(Number(v.toFixed(décimales)));
        return { min: bas, max: haut, graduations, décimales };
    }
    const étiquetteGraduation = (v, é) => formatGraphique(v, { décimales: é.décimales, compact: true });

    // ---- le texte ----
    const police = (taille, gras) => (gras ? '600 ' : '') + taille + 'px ' + POLICE_GRAPHIQUE;
    function écritGraphique(texte, x, y, { taille = 12, gras = false, couleur = ENCRE.texte, align = 'left', base = 'middle', angle = 0 } = {}) {
        ctx.save();
        ctx.font = police(taille, gras);
        ctx.fillStyle = couleur;
        ctx.textAlign = align;
        ctx.textBaseline = base;
        if (angle) { ctx.translate(x, y); ctx.rotate(angle); ctx.fillText(texte, 0, 0); }
        else ctx.fillText(texte, x, y);
        ctx.restore();
    }
    function mesure(texte, taille = 12, gras = false) { ctx.save(); ctx.font = police(taille, gras); const l = ctx.measureText(texte).width; ctx.restore(); return l; }
    // le texte raccourci par « … » pour tenir dans la largeur
    function raccourci(texte, largeur, taille = 12, gras = false) {
        if (mesure(texte, taille, gras) <= largeur) return texte;
        let t = texte;
        while (t.length > 1 && mesure(t + '…', taille, gras) > largeur) t = t.slice(0, -1);
        return t.length > 1 ? t + '…' : '';
    }

    // ---- les marques ----
    // un rectangle aux coins arrondis là où sont les données (r : [haut-gauche, haut-droit, bas-droit, bas-gauche])
    function rectangleArrondi(x, y, l, h, r) {
        if (l < 0) { x += l; l = -l; }
        if (h < 0) { y += h; h = -h; }
        const m = Math.min(l / 2, h / 2);
        const [a, b, c, d] = r.map(v => Math.max(0, Math.min(v, m)));
        ctx.beginPath();
        ctx.moveTo(x + a, y);
        ctx.lineTo(x + l - b, y); if (b) ctx.arcTo(x + l, y, x + l, y + b, b);
        ctx.lineTo(x + l, y + h - c); if (c) ctx.arcTo(x + l, y + h, x + l - c, y + h, c);
        ctx.lineTo(x + d, y + h); if (d) ctx.arcTo(x, y + h, x, y + h - d, d);
        ctx.lineTo(x, y + a); if (a) ctx.arcTo(x, y, x + a, y, a);
        ctx.closePath();
    }
    function peintForme(couleur) { ctx.fillStyle = couleur; ctx.fill(); }
    function trait(x1, y1, x2, y2, couleur, épaisseur = 1) {
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
        ctx.strokeStyle = couleur; ctx.lineWidth = épaisseur; ctx.stroke();
    }
    // un point de 4 de rayon, entouré de 2 points de la couleur du fond
    function marqueur(x, y, couleur, fond, r = 4) {
        ctx.beginPath(); ctx.arc(x, y, r + 2, 0, 2 * Math.PI); peintForme(fond);
        ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI); peintForme(couleur);
    }
    const avecAlpha = (couleur, alpha) => { ctx.save(); ctx.globalAlpha = alpha; peintForme(couleur); ctx.restore(); };

    // ---- le cadre : le fond, le titre, la légende ; rend la place qui reste ----
    function cadreGraphique(g, légende) {
        const fond = g.o.background === undefined ? '#ffffff' : (g.o.background === null || g.o.background === false ? null : couleurCSS(g.o.background));
        g.fond = fond || '#ffffff';
        if (fond) { ctx.fillStyle = fond; ctx.fillRect(g.zx, g.zy, g.zl, g.zh); }
        const marge = Math.max(8, Math.min(16, g.zl / 30));
        let x = g.zx + marge, y = g.zy + marge, l = g.zl - 2 * marge, h = g.zh - 2 * marge;
        if (g.o.title !== undefined && g.o.title !== null && g.o.title !== '') {
            const taille = Math.max(13, Math.min(18, g.zl / 36));
            écritGraphique(raccourci(String(g.o.title), l, taille, true), x, y, { taille, gras: true, couleur: ENCRE.titre, base: 'top' });
            y += taille * 1.3 + 6; h -= taille * 1.3 + 6;
        }
        const avecLégende = g.o.legend === true || (g.o.legend !== false && légende.length >= 2);
        if (avecLégende && légende.length) {
            // les clés, en lignes : une pastille (ou un trait pour une courbe) puis le nom
            let cx = x, cy = y + 7;
            for (const é of légende) {
                const nom = raccourci(é.texte, l - 20);
                const largeur = 16 + mesure(nom) + 14;
                if (cx > x && cx + largeur > x + l) { cx = x; cy += 18; }
                if (é.trait) { trait(cx, cy, cx + 12, cy, é.couleur, 2); }
                else { rectangleArrondi(cx, cy - 5, 10, 10, [2, 2, 2, 2]); peintForme(é.couleur); }
                écritGraphique(nom, cx + 16, cy, { couleur: ENCRE.texte });
                cx += largeur;
            }
            const occupé = cy + 11 - y + 8;
            y += occupé; h -= occupé;
        }
        return { x, y, l, h };
    }

    // ---- les axes d'un graphique à catégories ----
    // horizontal : les catégories de haut en bas (barres) ; sinon de gauche à droite
    function axesCatégories(g, place, n, min, max, horizontal) {
        const é = échelle(estNombre(g.o.min) ? g.o.min : min, estNombre(g.o.max) ? g.o.max : max);
        if (estNombre(g.o.min)) é.min = g.o.min;
        if (estNombre(g.o.max)) é.max = g.o.max;
        é.graduations = é.graduations.filter(v => v >= é.min - 1e-9 && v <= é.max + 1e-9);
        const noms = Array.from({ length: n }, (_, i) => étiquette(g, i));
        const titreX = g.o.x_axis ? String(g.o.x_axis) : '', titreY = g.o.y_axis ? String(g.o.y_axis) : '';
        const largeurGrad = Math.max(...é.graduations.map(v => mesure(étiquetteGraduation(v, é) + (g.pourCent ? ' %' : ''))));
        let gauche, bas, angle = 0, maxÉtiquette;
        if (horizontal) {
            maxÉtiquette = Math.min(Math.max(...noms.map(t => mesure(t))), place.l * 0.3);
            gauche = maxÉtiquette + 10 + (titreY ? 20 : 0);
            bas = 22 + (titreX ? 20 : 0);
        } else {
            gauche = largeurGrad + 10 + (titreY ? 20 : 0);
            const caseL = (place.l - gauche - 6) / n;
            const plusLarge = Math.max(...noms.map(t => mesure(t)));
            if (plusLarge > caseL - 4) {
                angle = -Math.PI / 4;
                maxÉtiquette = Math.min(plusLarge, place.h * 0.3 / 0.71);
                bas = maxÉtiquette * 0.71 + 14 + (titreX ? 20 : 0);
            } else { maxÉtiquette = caseL - 4; bas = 22 + (titreX ? 20 : 0); }
        }
        const zone = { x: place.x + gauche, y: place.y + 6, l: place.l - gauche - 6, h: place.h - bas - 6 };
        const val = horizontal
            ? (v) => zone.x + (v - é.min) / (é.max - é.min) * zone.l
            : (v) => zone.y + zone.h - (v - é.min) / (é.max - é.min) * zone.h;
        const caseT = (horizontal ? zone.h : zone.l) / n;
        const centre = horizontal ? (i) => zone.y + (i + 0.5) * caseT : (i) => zone.x + (i + 0.5) * caseT;
        // la grille : des traits fins, discrets, à chaque graduation
        for (const v of é.graduations) {
            const p = val(v);
            if (horizontal) {
                trait(p, zone.y, p, zone.y + zone.h, ENCRE.grille);
                écritGraphique(étiquetteGraduation(v, é) + (g.pourCent ? ' %' : ''), p, zone.y + zone.h + 6, { couleur: ENCRE.discret, align: 'center', base: 'top' });
            } else {
                trait(zone.x, p, zone.x + zone.l, p, ENCRE.grille);
                écritGraphique(étiquetteGraduation(v, é) + (g.pourCent ? ' %' : ''), zone.x - 8, p, { couleur: ENCRE.discret, align: 'right' });
            }
        }
        // la ligne de base : zéro s'il est dans l'échelle
        const zéro = Math.min(é.max, Math.max(é.min, 0));
        const base = val(zéro);
        if (horizontal) trait(base, zone.y, base, zone.y + zone.h, ENCRE.axe);
        else trait(zone.x, base, zone.x + zone.l, base, ENCRE.axe);
        // les noms des catégories, raccourcis s'il le faut ; en biais quand ils sont trop larges
        const pasNoms = horizontal ? Math.max(1, Math.ceil(16 / caseT)) : 1;
        noms.forEach((t, i) => {
            if (i % pasNoms) return;
            const court = raccourci(t, maxÉtiquette);
            if (horizontal) écritGraphique(court, zone.x - 8, centre(i), { align: 'right', couleur: ENCRE.texte });
            else if (angle) écritGraphique(court, centre(i) + 4, zone.y + zone.h + 8, { align: 'right', base: 'middle', angle });
            else écritGraphique(court, centre(i), zone.y + zone.h + 7, { align: 'center', base: 'top' });
        });
        if (titreY) écritGraphique(raccourci(titreY, horizontal ? zone.h : zone.h), place.x + 6, zone.y + zone.h / 2, { align: 'center', angle: -Math.PI / 2, couleur: ENCRE.texte });
        if (titreX) écritGraphique(raccourci(titreX, zone.l), zone.x + zone.l / 2, place.y + place.h - 6, { align: 'center', base: 'bottom', couleur: ENCRE.texte });
        return { zone, val, base, centre, caseT, noms, é };
    }

    // ---- colonnes, barres, courbes, aires (groupées ou empilées) ----
    function graphiqueCatégories(g, valeurs, réglages = {}) {
        const séries = sériesDe(valeurs);
        if (typeof séries === 'string') return séries;
        const genre = g.genre;
        const horizontal = genre === 'bar' || genre === 'stacked_bar';
        const empilé = genre.startsWith('stacked_');
        const enCourbe = genre === 'line' || genre === 'area' || genre === 'stacked_area';
        const pourCent = g.pourCent = empilé && (g.o.percent === true);
        const n = Math.max(...séries.map(s => s.length), 1);
        const noms = réglages.noms || nomsSéries(g, séries.length);
        const couleurs = réglages.couleurs || couleursSéries(g, séries.length);
        const val = (s, i) => (estNombre(séries[s][i]) ? séries[s][i] : null);
        // les piles : le haut et le bas de chaque segment, les positifs vers le haut, les négatifs vers le bas
        let min = 0, max = 0;
        const piles = [];
        if (empilé) {
            for (let i = 0; i < n; i++) {
                let total = 0;
                if (pourCent) for (let s = 0; s < séries.length; s++) total += Math.abs(val(s, i) || 0);
                let haut = 0, bas = 0;
                piles.push(séries.map((_, s) => {
                    let v = val(s, i);
                    if (v === null) return null;
                    if (pourCent) v = total ? v / total * 100 : 0;
                    const seg = v >= 0 ? [haut, haut += v] : [bas, bas += v];
                    return seg;
                }));
                max = Math.max(max, haut); min = Math.min(min, bas);
            }
        } else {
            for (const s of séries) for (const v of s) if (estNombre(v)) { max = Math.max(max, v); min = Math.min(min, v); }
        }
        if (pourCent) { min = Math.min(min, 0); max = Math.max(max, 0) > 0 ? 100 : 0; }
        const légende = noms.map((t, s) => ({ texte: t, couleur: couleurs[s], trait: genre === 'line' }));
        const place = cadreGraphique(g, réglages.légende || légende);
        const a = axesCatégories(g, place, n, min, max, horizontal);
        const fond = g.fond;
        const montreValeurs = g.o.values === true;
        const texteValeur = (v) => (pourCent ? formatGraphique(v, { décimales: 0 }) + ' %' : formatGraphique(v));
        if (enCourbe) {
            // les aires d'abord, puis les traits, puis les points
            const pts = séries.map((_, s) => Array.from({ length: n }, (_, i) => {
                const seg = empilé ? piles[i][s] : null;
                const v = empilé ? (seg ? seg[1] : null) : val(s, i);
                return v === null ? null : { x: a.centre(i), y: a.val(v), bas: empilé ? a.val(seg[0]) : a.base, v: val(s, i) };
            }));
            const morceaux = (liste) => { const m = []; let c = []; for (const p of liste) { if (p) c.push(p); else if (c.length) { m.push(c); c = []; } } if (c.length) m.push(c); return m; };
            if (genre !== 'line') {
                pts.forEach((liste, s) => morceaux(liste).forEach(m => {
                    ctx.beginPath();
                    m.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
                    for (let j = m.length - 1; j >= 0; j--) ctx.lineTo(m[j].x, m[j].bas);
                    ctx.closePath();
                    avecAlpha(couleurs[s], empilé ? 0.35 : 0.12);
                }));
            }
            pts.forEach((liste, s) => morceaux(liste).forEach(m => {
                ctx.beginPath();
                m.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
                ctx.strokeStyle = couleurs[s]; ctx.lineWidth = 2; ctx.stroke();
            }));
            const avecPoints = g.o.markers === true || (g.o.markers !== false && genre === 'line' && n <= 24);
            pts.forEach((liste, s) => liste.forEach(p => { if (p && (avecPoints || liste.filter(Boolean).length === 1)) marqueur(p.x, p.y, couleurs[s], fond); }));
            if (montreValeurs) pts.forEach(liste => liste.forEach(p => { if (p) écritGraphique(texteValeur(p.v), p.x, p.y - 10, { align: 'center', base: 'bottom' }); }));
            else if (genre === 'line' && séries.length <= 4) {
                // la dernière valeur de chaque courbe, au bout
                pts.forEach(liste => { const p = [...liste].reverse().find(Boolean); if (p && p.x + 40 < place.x + place.l + 16) écritGraphique(texteValeur(p.v), p.x + 8, p.y, { couleur: ENCRE.texte }); });
            }
        } else {
            // les colonnes : 24 points au plus, un espace de 2 points de la couleur du fond entre deux voisines
            const k = empilé ? 1 : séries.length;
            const groupe = réglages.serré ? a.caseT - 2 : a.caseT * 0.72;
            const épaisseur = réglages.serré ? groupe : Math.max(1, Math.min(24 * Math.max(1, Math.min(2, (horizontal ? a.zone.h : a.zone.l) / 600)), (groupe - 2 * (k - 1)) / k));
            const largeurGroupe = réglages.serré ? groupe : épaisseur * k + 2 * (k - 1);
            for (let i = 0; i < n; i++) {
                const début = a.centre(i) - largeurGroupe / 2;
                séries.forEach((_, s) => {
                    let de, à;
                    if (empilé) { const seg = piles[i][s]; if (!seg) return; [de, à] = seg; }
                    else { const v = val(s, i); if (v === null) return; de = 0; à = v; }
                    if (à === de) return;
                    const p0 = a.val(Math.max(a.é.min, Math.min(a.é.max, de))), p1 = a.val(Math.max(a.é.min, Math.min(a.é.max, à)));
                    const pos = début + (empilé ? 0 : s * (épaisseur + 2));
                    // l'arrondi au bout des données seulement : au sommet de la pile, ou de chaque colonne
                    const auBout = !empilé || piles[i].every((seg, t) => t <= s || !seg || Math.sign(seg[1] - seg[0]) !== Math.sign(à - de));
                    const r = auBout ? 4 : 0;
                    const positif = à > de;
                    if (horizontal) {
                        rectangleArrondi(Math.min(p0, p1), pos, Math.abs(p1 - p0), épaisseur, positif ? [0, r, r, 0] : [r, 0, 0, r]);
                    } else {
                        rectangleArrondi(pos, Math.min(p0, p1), épaisseur, Math.abs(p1 - p0), positif ? [r, r, 0, 0] : [0, 0, r, r]);
                    }
                    peintForme(couleurs[s]);
                    // l'espace entre deux segments d'une pile
                    if (empilé && Math.abs(p1 - p0) > 3) {
                        if (horizontal) trait(p1, pos, p1, pos + épaisseur, fond, 2);
                        else trait(pos, p1, pos + épaisseur, p1, fond, 2);
                    }
                    if (montreValeurs) {
                        const t = texteValeur(empilé ? (pourCent ? à - de : val(s, i)) : à);
                        const lt = mesure(t);
                        if (empilé) {
                            const place = Math.abs(p1 - p0);
                            if (horizontal ? place > lt + 8 : place > 16 && épaisseur > lt + 6) {
                                const cx = horizontal ? (p0 + p1) / 2 : pos + épaisseur / 2, cy = horizontal ? pos + épaisseur / 2 : (p0 + p1) / 2;
                                écritGraphique(t, cx, cy, { align: 'center', couleur: ENCRE_SUR(couleurs[s]) });
                            }
                        } else if (horizontal) écritGraphique(t, p1 + (positif ? 5 : -5), pos + épaisseur / 2, { align: positif ? 'left' : 'right' });
                        else écritGraphique(t, pos + épaisseur / 2, p1 + (positif ? -4 : 4), { align: 'center', base: positif ? 'bottom' : 'top' });
                    }
                });
            }
        }
        // le survol : toute la case de la catégorie, avec la valeur de chaque série
        for (let i = 0; i < n; i++) {
            const lignes = [réglages.titreCase ? réglages.titreCase(i) : a.noms[i]];
            séries.forEach((_, s) => {
                const v = val(s, i);
                if (v === null) return;
                lignes.push((séries.length > 1 || réglages.noms ? noms[s] + ' : ' : '') + formatGraphique(v, { compact: false }) + (pourCent && piles[i][s] ? '  (' + formatGraphique(piles[i][s][1] - piles[i][s][0], { décimales: 1 }) + ' %)' : ''));
            });
            if (horizontal) g.survols.push({ x: a.zone.x, y: a.centre(i) - a.caseT / 2, l: a.zone.l, h: a.caseT, texte: lignes.join('\n') });
            else g.survols.push({ x: a.centre(i) - a.caseT / 2, y: a.zone.y, l: a.caseT, h: a.zone.h, texte: lignes.join('\n') });
        }
        return '';
    }

    // ---- répartition : les valeurs comptées par classes de même largeur ----
    function graphiqueRépartition(g, valeurs) {
        const séries = sériesDe(valeurs);
        if (typeof séries === 'string') return séries;
        const toutes = séries.flat().filter(estNombre);
        if (!toutes.length) return T('graphique : il faut une liste de nombres, ou une liste de listes de nombres (une par série)');
        let min = Math.min(...toutes), max = Math.max(...toutes);
        const k = estNombre(g.o.bins) && g.o.bins >= 1 ? Math.min(100, Math.round(g.o.bins)) : Math.ceil(Math.log2(toutes.length) + 1);
        if (max === min) { min -= 0.5; max += 0.5; }
        const pas = pasRond((max - min) / k);
        const début = Math.floor(min / pas) * pas;
        // la plus grande valeur entre dans la dernière classe, comme dans un tableur
        const nb = Math.max(1, Math.ceil((max - début) / pas - 1e-9));
        const décimales = Math.max(0, -Math.floor(Math.log10(pas) + 1e-9));
        const bornes = Array.from({ length: nb + 1 }, (_, i) => Number((début + i * pas).toFixed(décimales)));
        const comptes = séries.map(s => {
            const c = new Array(nb).fill(0);
            for (const v of s) if (estNombre(v)) c[Math.min(nb - 1, Math.floor((v - début) / pas + 1e-9))]++;
            return c;
        });
        const nf = (v) => formatGraphique(v, { décimales, compact: false });
        g.étiquettes = bornes.slice(0, -1).map((b, i) => nf(b) + '–' + nf(bornes[i + 1]));
        const titreCase = (i) => '[' + nf(bornes[i]) + ' ; ' + nf(bornes[i + 1]) + '[';
        if (g.o.y_axis === undefined) g.o.y_axis = T('Effectif');
        g.genre = 'column';
        return graphiqueCatégories(g, comptes, { serré: séries.length === 1, titreCase, noms: séries.length > 1 ? nomsSéries(g, séries.length) : [T('Effectif')] });
    }

    // ---- cascade : les variations, puis le total ----
    function graphiqueCascade(g, valeurs) {
        const séries = sériesDe(valeurs, 1);
        if (typeof séries === 'string') return séries;
        const v = séries[0].map(x => (estNombre(x) ? x : 0));
        const avecTotal = g.o.total !== false;
        const n = v.length + (avecTotal ? 1 : 0);
        const noms = Array.from({ length: v.length }, (_, i) => étiquette(g, i));
        if (avecTotal) noms.push(typeof g.o.total === 'string' ? g.o.total : T('Total'));
        g.étiquettes = noms;
        let cumul = 0, min = 0, max = 0;
        const marches = v.map(x => { const de = cumul; cumul += x; min = Math.min(min, cumul); max = Math.max(max, cumul); return [de, cumul, x]; });
        if (avecTotal) marches.push([0, cumul, cumul]);
        const place = cadreGraphique(g, [{ texte: T('Hausse'), couleur: HAUSSE }, { texte: T('Baisse'), couleur: BAISSE }].concat(avecTotal ? [{ texte: noms[n - 1], couleur: CUMUL }] : []));
        const a = axesCatégories(g, place, n, min, max, false);
        const épaisseur = Math.min(a.caseT * 0.72, 24 * Math.max(1, Math.min(2, a.zone.l / 600)));
        marches.forEach(([de, à, x], i) => {
            const total = avecTotal && i === n - 1;
            const p0 = a.val(de), p1 = a.val(à), pos = a.centre(i) - épaisseur / 2;
            if (à !== de) { rectangleArrondi(pos, Math.min(p0, p1), épaisseur, Math.max(1, Math.abs(p1 - p0)), [2, 2, 2, 2]); peintForme(total ? CUMUL : x >= 0 ? HAUSSE : BAISSE); }
            // le trait qui relie une marche à la suivante
            if (i < n - 1) trait(pos + épaisseur, p1, a.centre(i + 1) - épaisseur / 2, p1, ENCRE.axe);
            if (g.o.values !== false) {
                const t = (total || x < 0 ? '' : '+') + formatGraphique(x);
                écritGraphique(t, a.centre(i), Math.min(p0, p1) - 4, { align: 'center', base: 'bottom' });
            }
            g.survols.push({ x: a.centre(i) - a.caseT / 2, y: a.zone.y, l: a.caseT, h: a.zone.h,
                texte: noms[i] + '\n' + (total ? formatGraphique(à, { compact: false }) : (x >= 0 ? '+' : '') + formatGraphique(x, { compact: false }) + '  →  ' + formatGraphique(à, { compact: false })) });
        });
        return '';
    }

    // ---- camembert et anneau ----
    function graphiqueCamembert(g, valeurs) {
        const séries = sériesDe(valeurs, 1);
        if (typeof séries === 'string') return séries;
        let parts = séries[0].map((v, i) => ({ v: estNombre(v) ? v : 0, nom: étiquette(g, i), i }));
        if (parts.some(p => p.v < 0)) return T('graphique : un camembert ou un anneau ne montre que des nombres positifs ou nuls');
        const couleursDonnées = couleursSéries(g, parts.length);
        parts.forEach(p => { p.couleur = couleursDonnées[p.i]; });
        // au-delà de huit parts, les plus petites se regroupent dans « Autre »
        if (parts.length > PALETTE_GRAPHIQUE.length && !Array.isArray(g.o.colors)) {
            const gardées = new Set([...parts].sort((a, b) => b.v - a.v).slice(0, PALETTE_GRAPHIQUE.length - 1).map(p => p.i));
            const autres = parts.filter(p => !gardées.has(p.i));
            parts = parts.filter(p => gardées.has(p.i));
            parts.forEach((p, j) => { p.couleur = PALETTE_GRAPHIQUE[j]; });
            parts.push({ v: autres.reduce((s, p) => s + p.v, 0), nom: T('Autre'), couleur: CUMUL, détail: autres });
        }
        const total = parts.reduce((s, p) => s + p.v, 0);
        const anneau = g.genre === 'doughnut';
        const place = cadreGraphique(g, []);
        // la légende à droite quand la place est large, sinon dessous
        const àDroite = place.l > place.h * 1.25;
        const largeurLégende = àDroite ? Math.min(place.l * 0.4, Math.max(...parts.map(p => mesure(p.nom))) + 90) : place.l;
        const lignes = àDroite ? parts.length : Math.ceil(parts.length / Math.max(1, Math.floor(place.l / 150)));
        const hauteurLégende = àDroite ? 0 : lignes * 18 + 8;
        const disque = { x: place.x, y: place.y, l: place.l - (àDroite ? largeurLégende + 16 : 0), h: place.h - hauteurLégende };
        const r = Math.max(10, Math.min(disque.l, disque.h) / 2 - 4);
        const cx = disque.x + disque.l / 2, cy = disque.y + disque.h / 2;
        const r0 = anneau ? r * 0.58 : 0;
        // rien à partager (tous les nombres à 0) : un cercle vide
        if (!total) { ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.strokeStyle = ENCRE.axe; ctx.lineWidth = 1; ctx.stroke(); }
        let angle = -Math.PI / 2;
        parts.forEach(p => {
            const a0 = angle, a1 = angle + (total ? p.v / total : 0) * 2 * Math.PI;
            angle = a1;
            p.a0 = a0; p.a1 = a1;
            if (a1 - a0 <= 0) return;
            ctx.beginPath();
            ctx.arc(cx, cy, r, a0, a1);
            if (anneau) ctx.arc(cx, cy, r0, a1, a0, true); else ctx.lineTo(cx, cy);
            ctx.closePath();
            peintForme(p.couleur);
            ctx.strokeStyle = g.fond; ctx.lineWidth = 2; ctx.stroke();
        });
        // les pourcentages (ou les valeurs) dans les parts assez grandes
        parts.forEach(p => {
            const a = p.a1 - p.a0;
            if (!(a > 0)) return;
            const t = g.o.values === true ? formatGraphique(p.v) : pourcent(p.v / total);
            const rm = anneau ? (r + r0) / 2 : r * 0.64;
            const mx = cx + Math.cos(p.a0 + a / 2) * rm, my = cy + Math.sin(p.a0 + a / 2) * rm;
            const lt = mesure(t, 12, true);
            if (a * rm > lt + 10 && (anneau ? r - r0 : r) > 22) écritGraphique(t, mx, my, { align: 'center', gras: true, couleur: ENCRE_SUR(p.couleur) });
            g.survols.push({ cx, cy, r0, r1: r, a0: p.a0, a1: p.a1,
                texte: p.nom + '\n' + formatGraphique(p.v, { compact: false }) + '  (' + pourcent(p.v / total) + ')' + (p.détail ? '\n' + p.détail.map(d => d.nom + ' : ' + formatGraphique(d.v, { compact: false })).join('\n') : '') });
        });
        if (anneau && r0 > 30) {
            écritGraphique(formatGraphique(total), cx, cy - 2, { align: 'center', base: 'bottom', taille: Math.min(28, r0 * 0.45), gras: true, couleur: ENCRE.titre });
            écritGraphique(T('Total'), cx, cy + 4, { align: 'center', base: 'top', couleur: ENCRE.discret });
        }
        // la légende, toujours là : le nom, et la valeur à droite
        if (g.o.legend !== false) {
            if (àDroite) {
                const lx = place.x + place.l - largeurLégende, haut = Math.max(place.y, cy - parts.length * 11);
                parts.forEach((p, j) => {
                    const ly = haut + j * 22 + 8;
                    rectangleArrondi(lx, ly - 5, 10, 10, [2, 2, 2, 2]); peintForme(p.couleur);
                    const valeur = formatGraphique(p.v);
                    écritGraphique(raccourci(p.nom, largeurLégende - 30 - mesure(valeur)), lx + 16, ly);
                    écritGraphique(valeur, lx + largeurLégende, ly, { align: 'right', couleur: ENCRE.discret });
                });
            } else {
                const colonnes = Math.max(1, Math.floor(place.l / 150)), lc = place.l / colonnes;
                parts.forEach((p, j) => {
                    const lx = place.x + (j % colonnes) * lc, ly = disque.y + disque.h + 12 + Math.floor(j / colonnes) * 18;
                    rectangleArrondi(lx, ly - 5, 10, 10, [2, 2, 2, 2]); peintForme(p.couleur);
                    écritGraphique(raccourci(p.nom, lc - 22), lx + 16, ly);
                });
            }
        }
        return '';
    }

    // ---- nuage de points et bulles : [x, y] ou [x, y, taille] ----
    function graphiqueNuage(g, valeurs) {
        const bulles = g.genre === 'bubble';
        const attendu = bulles ? 3 : 2;
        const estPoint = (p) => Array.isArray(p) && p.length >= 2 && !Array.isArray(p[0]);
        if (!Array.isArray(valeurs) || !valeurs.length) return T('graphique : il faut des points [x, y] (ou [x, y, taille] pour des bulles)');
        const séries = estPoint(valeurs[0]) ? [valeurs] : valeurs;
        for (const s of séries) {
            if (!Array.isArray(s)) return T('graphique : il faut des points [x, y] (ou [x, y, taille] pour des bulles)');
            for (const p of s) if (!estPoint(p) || p.length < attendu || p.slice(0, attendu).some(v => !estNombre(v)))
                return T('graphique : il faut des points [x, y] (ou [x, y, taille] pour des bulles), pas « {0} »', JSON.stringify(p));
        }
        if (séries.length > PALETTE_GRAPHIQUE.length) return T('graphique : {0} séries au plus (il y en a {1})', PALETTE_GRAPHIQUE.length, séries.length);
        const noms = nomsSéries(g, séries.length), couleurs = couleursSéries(g, séries.length);
        const tous = séries.flat();
        const xs = tous.map(p => p[0]), ys = tous.map(p => p[1]);
        // les bulles ont besoin d'air autour d'elles : l'échelle déborde un peu des données
        const marge = (v) => (bulles ? (Math.max(...v) - Math.min(...v) || 1) * 0.12 : 0);
        const éx = échelle(Math.min(...xs) - marge(xs), Math.max(...xs) + marge(xs));
        const éy = échelle(estNombre(g.o.min) ? g.o.min : Math.min(...ys) - marge(ys), estNombre(g.o.max) ? g.o.max : Math.max(...ys) + marge(ys));
        const place = cadreGraphique(g, noms.map((t, s) => ({ texte: t, couleur: couleurs[s] })));
        const titreX = g.o.x_axis ? String(g.o.x_axis) : '', titreY = g.o.y_axis ? String(g.o.y_axis) : '';
        const gauche = Math.max(...éy.graduations.map(v => mesure(étiquetteGraduation(v, éy)))) + 10 + (titreY ? 20 : 0);
        const zone = { x: place.x + gauche, y: place.y + 6, l: place.l - gauche - 12, h: place.h - 28 - (titreX ? 20 : 0) };
        const px = (v) => zone.x + (v - éx.min) / (éx.max - éx.min) * zone.l;
        const py = (v) => zone.y + zone.h - (v - éy.min) / (éy.max - éy.min) * zone.h;
        for (const v of éy.graduations) { trait(zone.x, py(v), zone.x + zone.l, py(v), ENCRE.grille); écritGraphique(étiquetteGraduation(v, éy), zone.x - 8, py(v), { couleur: ENCRE.discret, align: 'right' }); }
        for (const v of éx.graduations) { trait(px(v), zone.y, px(v), zone.y + zone.h, ENCRE.grille); écritGraphique(étiquetteGraduation(v, éx), px(v), zone.y + zone.h + 6, { couleur: ENCRE.discret, align: 'center', base: 'top' }); }
        trait(zone.x, zone.y + zone.h, zone.x + zone.l, zone.y + zone.h, ENCRE.axe);
        trait(zone.x, zone.y, zone.x, zone.y + zone.h, ENCRE.axe);
        if (titreY) écritGraphique(raccourci(titreY, zone.h), place.x + 6, zone.y + zone.h / 2, { align: 'center', angle: -Math.PI / 2 });
        if (titreX) écritGraphique(raccourci(titreX, zone.l), zone.x + zone.l / 2, place.y + place.h - 6, { align: 'center', base: 'bottom' });
        const tailleMax = bulles ? Math.max(...tous.map(p => Math.abs(p[2]))) || 1 : 1;
        const rayonMax = Math.max(8, Math.min(zone.l, zone.h) / 12);
        séries.forEach((s, k) => {
            // la droite de tendance (moindres carrés), en tirets
            if (g.o.trend === true && s.length >= 2) {
                const n = s.length, mx = s.reduce((t, p) => t + p[0], 0) / n, my = s.reduce((t, p) => t + p[1], 0) / n;
                const sxx = s.reduce((t, p) => t + (p[0] - mx) ** 2, 0);
                if (sxx > 0) {
                    const pente = s.reduce((t, p) => t + (p[0] - mx) * (p[1] - my), 0) / sxx, origine = my - pente * mx;
                    ctx.save(); ctx.beginPath(); ctx.rect(zone.x, zone.y, zone.l, zone.h); ctx.clip();
                    ctx.setLineDash([6, 4]);
                    trait(px(éx.min), py(origine + pente * éx.min), px(éx.max), py(origine + pente * éx.max), couleurs[k], 2);
                    ctx.restore();
                }
            }
            // les grosses bulles d'abord, pour que les petites restent visibles
            const ordre = bulles ? [...s].sort((a, b) => Math.abs(b[2]) - Math.abs(a[2])) : s;
            for (const p of ordre) {
                const x = px(p[0]), y = py(p[1]);
                const r = bulles ? Math.max(3, Math.sqrt(Math.abs(p[2]) / tailleMax) * rayonMax) : 4;
                if (bulles) {
                    ctx.beginPath(); ctx.arc(x, y, r, 0, 2 * Math.PI);
                    avecAlpha(couleurs[k], 0.55);
                    ctx.strokeStyle = couleurs[k]; ctx.lineWidth = 1.5; ctx.stroke();
                } else marqueur(x, y, couleurs[k], g.fond, r);
                g.survols.push({ cx: x, cy: y, r: Math.max(r, 4) + 6,
                    texte: (séries.length > 1 ? noms[k] + '\n' : '') + (titreX || 'x') + ' : ' + formatGraphique(p[0], { compact: false }) + '\n' + (titreY || 'y') + ' : ' + formatGraphique(p[1], { compact: false })
                        + (bulles ? '\n' + T('taille') + ' : ' + formatGraphique(p[2], { compact: false }) : '') });
            }
        });
        return '';
    }

    // ---- radar : une branche par catégorie ----
    function graphiqueRadar(g, valeurs) {
        const séries = sériesDe(valeurs);
        if (typeof séries === 'string') return séries;
        const n = Math.max(...séries.map(s => s.length));
        if (n < 3) return T('graphique : un radar a besoin d\'au moins trois valeurs (une par branche)');
        const noms = nomsSéries(g, séries.length), couleurs = couleursSéries(g, séries.length);
        const place = cadreGraphique(g, noms.map((t, s) => ({ texte: t, couleur: couleurs[s] })));
        const toutes = séries.flat().filter(estNombre);
        const é = échelle(Math.min(0, ...toutes), estNombre(g.o.max) ? g.o.max : Math.max(...toutes), 4);
        const étiq = Array.from({ length: n }, (_, i) => étiquette(g, i));
        const marge = Math.min(Math.max(...étiq.map(t => mesure(t))) + 12, place.l * 0.22);
        const r = Math.max(10, Math.min(place.l / 2 - marge, place.h / 2 - 18));
        const cx = place.x + place.l / 2, cy = place.y + place.h / 2;
        const angle = (i) => -Math.PI / 2 + i * 2 * Math.PI / n;
        const rayon = (v) => (v - é.min) / (é.max - é.min) * r;
        // la toile : un polygone par graduation, une branche par catégorie
        for (const v of é.graduations) {
            if (v === é.min) continue;
            ctx.beginPath();
            for (let i = 0; i < n; i++) { const x = cx + Math.cos(angle(i)) * rayon(v), y = cy + Math.sin(angle(i)) * rayon(v); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
            ctx.closePath(); ctx.strokeStyle = ENCRE.grille; ctx.lineWidth = 1; ctx.stroke();
            écritGraphique(étiquetteGraduation(v, é), cx + 5, cy - rayon(v), { couleur: ENCRE.discret, taille: 11 });
        }
        for (let i = 0; i < n; i++) {
            const x = cx + Math.cos(angle(i)) * r, y = cy + Math.sin(angle(i)) * r;
            trait(cx, cy, x, y, ENCRE.grille);
            const c = Math.cos(angle(i)), s = Math.sin(angle(i));
            écritGraphique(raccourci(étiq[i], marge - 8), cx + c * (r + 8), cy + s * (r + 10), { align: Math.abs(c) < 0.2 ? 'center' : c > 0 ? 'left' : 'right', base: Math.abs(s) < 0.2 ? 'middle' : s > 0 ? 'top' : 'bottom' });
        }
        séries.forEach((s, k) => {
            const pts = Array.from({ length: n }, (_, i) => { const v = estNombre(s[i]) ? s[i] : é.min; return [cx + Math.cos(angle(i)) * rayon(v), cy + Math.sin(angle(i)) * rayon(v), s[i]]; });
            ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
            avecAlpha(couleurs[k], 0.12);
            ctx.strokeStyle = couleurs[k]; ctx.lineWidth = 2; ctx.stroke();
            pts.forEach(([x, y, v], i) => {
                marqueur(x, y, couleurs[k], g.fond, 3.5);
                g.survols.push({ cx: x, cy: y, r: 10, texte: étiq[i] + '\n' + (séries.length > 1 ? noms[k] + ' : ' : '') + formatGraphique(v, { compact: false }) });
            });
        });
        return '';
    }

    // ---- boîte à moustaches : une boîte par liste de valeurs ----
    function quantile(triées, q) {
        const p = (triées.length - 1) * q, i = Math.floor(p);
        return i + 1 < triées.length ? triées[i] + (p - i) * (triées[i + 1] - triées[i]) : triées[i];
    }
    function graphiqueBoîte(g, valeurs) {
        const séries = sériesDe(valeurs, 100);
        if (typeof séries === 'string') return séries;
        const boîtes = séries.map((s, i) => {
            const t = s.filter(estNombre).sort((a, b) => a - b);
            if (!t.length) return null;
            const q1 = quantile(t, 0.25), méd = quantile(t, 0.5), q3 = quantile(t, 0.75), iqr = q3 - q1;
            const basM = t.find(v => v >= q1 - 1.5 * iqr), hautM = [...t].reverse().find(v => v <= q3 + 1.5 * iqr);
            return { i, t, q1, méd, q3, basM, hautM, moyenne: t.reduce((a, b) => a + b, 0) / t.length, isolées: t.filter(v => v < basM || v > hautM) };
        });
        const toutes = séries.flat().filter(estNombre);
        if (!toutes.length) return T('graphique : il faut une liste de nombres, ou une liste de listes de nombres (une par série)');
        const couleurs = couleursSéries(g, 1);
        const place = cadreGraphique(g, []);
        const a = axesCatégories(g, place, séries.length, Math.min(...toutes), Math.max(...toutes), false);
        const l = Math.min(a.caseT * 0.5, 48);
        boîtes.forEach(b => {
            if (!b) return;
            const x = a.centre(b.i), c = couleurs[0];
            trait(x, a.val(b.basM), x, a.val(b.q1), ENCRE.texte, 1.5);
            trait(x, a.val(b.q3), x, a.val(b.hautM), ENCRE.texte, 1.5);
            trait(x - l / 4, a.val(b.basM), x + l / 4, a.val(b.basM), ENCRE.texte, 1.5);
            trait(x - l / 4, a.val(b.hautM), x + l / 4, a.val(b.hautM), ENCRE.texte, 1.5);
            rectangleArrondi(x - l / 2, a.val(b.q3), l, Math.max(1, a.val(b.q1) - a.val(b.q3)), [4, 4, 4, 4]);
            avecAlpha(c, 0.18);
            ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.stroke();
            trait(x - l / 2, a.val(b.méd), x + l / 2, a.val(b.méd), c, 2.5);
            // la moyenne : une petite croix
            const ym = a.val(b.moyenne);
            trait(x - 4, ym - 4, x + 4, ym + 4, ENCRE.titre, 1.5); trait(x - 4, ym + 4, x + 4, ym - 4, ENCRE.titre, 1.5);
            for (const v of b.isolées) marqueur(x, a.val(v), c, g.fond, 3);
            const f = (v) => formatGraphique(v, { compact: false });
            g.survols.push({ x: x - a.caseT / 2, y: a.zone.y, l: a.caseT, h: a.zone.h,
                texte: a.noms[b.i] + '\n' + T('maximum') + ' : ' + f(b.t[b.t.length - 1]) + '\n' + T('3e quartile') + ' : ' + f(b.q3) + '\n' + T('médiane') + ' : ' + f(b.méd)
                    + '\n' + T('1er quartile') + ' : ' + f(b.q1) + '\n' + T('minimum') + ' : ' + f(b.t[0]) + '\n' + T('moyenne') + ' : ' + f(b.moyenne) });
        });
        return '';
    }

    // ---- entonnoir : des barres centrées, de la plus large à la plus étroite ----
    function graphiqueEntonnoir(g, valeurs) {
        const séries = sériesDe(valeurs, 1);
        if (typeof séries === 'string') return séries;
        const v = séries[0].map(x => (estNombre(x) ? Math.max(0, x) : 0));
        const place = cadreGraphique(g, []);
        const noms = v.map((_, i) => étiquette(g, i));
        const gauche = Math.min(Math.max(...noms.map(t => mesure(t))) + 12, place.l * 0.3);
        const zone = { x: place.x + gauche, y: place.y, l: place.l - gauche, h: place.h };
        const maxV = Math.max(...v) || 1, caseT = zone.h / v.length, épaisseur = Math.max(4, caseT - 4);
        const couleur = Array.isArray(g.o.colors) || typeof g.o.colors === 'string' ? couleursSéries(g, 1)[0] : PALETTE_GRAPHIQUE[0];
        v.forEach((x, i) => {
            const l = Math.max(2, x / maxV * zone.l), cy = zone.y + (i + 0.5) * caseT;
            rectangleArrondi(zone.x + (zone.l - l) / 2, cy - épaisseur / 2, l, épaisseur, [4, 4, 4, 4]);
            peintForme(couleur);
            écritGraphique(raccourci(noms[i], gauche - 12), zone.x - 12, cy, { align: 'right' });
            const t = formatGraphique(x) + (i ? '  (' + pourcent(x / (v[0] || 1)) + ')' : '');
            if (g.o.values !== false) {
                if (mesure(t, 12, true) + 12 < l) écritGraphique(t, zone.x + zone.l / 2, cy, { align: 'center', gras: true, couleur: ENCRE_SUR(couleur) });
                else écritGraphique(t, zone.x + (zone.l + l) / 2 + 6, cy, { gras: true });
            }
            g.survols.push({ x: zone.x, y: cy - caseT / 2, l: zone.l, h: caseT, texte: noms[i] + '\n' + formatGraphique(x, { compact: false }) + (i ? '\n' + T('par rapport au début') + ' : ' + pourcent(x / (v[0] || 1)) : '') });
        });
        return '';
    }

    // ---- mosaïque : des rectangles dont l'aire suit la valeur (disposition « squarified ») ----
    function graphiqueMosaïque(g, valeurs) {
        const séries = sériesDe(valeurs, 1);
        if (typeof séries === 'string') return séries;
        const éléments = séries[0].map((v, i) => ({ v: estNombre(v) ? v : 0, nom: étiquette(g, i), i })).filter(e => e.v > 0).sort((a, b) => b.v - a.v);
        if (!éléments.length) return T('graphique : une mosaïque a besoin de nombres plus grands que 0');
        const place = cadreGraphique(g, []);
        const total = éléments.reduce((s, e) => s + e.v, 0);
        const échelleAire = place.l * place.h / total;
        let reste = { x: place.x, y: place.y, l: place.l, h: place.h };
        let file = éléments.slice();
        const pire = (rangée, côté) => {
            const s = rangée.reduce((t, e) => t + e.v * échelleAire, 0), max = Math.max(...rangée.map(e => e.v * échelleAire)), min = Math.min(...rangée.map(e => e.v * échelleAire));
            return Math.max(côté * côté * max / (s * s), (s * s) / (côté * côté * min));
        };
        while (file.length) {
            const côté = Math.min(reste.l, reste.h);
            let rangée = [file[0]], k = 1;
            while (k < file.length && pire([...rangée, file[k]], côté) <= pire(rangée, côté)) rangée.push(file[k++]);
            file = file.slice(k);
            const aire = rangée.reduce((t, e) => t + e.v * échelleAire, 0);
            if (reste.l >= reste.h) {
                const l = aire / reste.h; let y = reste.y;
                for (const e of rangée) { const h = e.v * échelleAire / l; e.r = { x: reste.x, y, l, h }; y += h; }
                reste = { x: reste.x + l, y: reste.y, l: reste.l - l, h: reste.h };
            } else {
                const h = aire / reste.l; let x = reste.x;
                for (const e of rangée) { const l = e.v * échelleAire / h; e.r = { x, y: reste.y, l, h }; x += l; }
                reste = { x: reste.x, y: reste.y + h, l: reste.l, h: reste.h - h };
            }
        }
        const données = Array.isArray(g.o.colors) ? g.o.colors.map(couleurCSS) : null;
        éléments.forEach((e, rang) => {
            const { x, y, l, h } = e.r;
            const couleur = données ? données[e.i % données.length] : RAMPE_BLEUE[Math.min(RAMPE_BLEUE.length - 1, Math.floor(rang * RAMPE_BLEUE.length / éléments.length))];
            // 2 points de fond entre deux rectangles
            rectangleArrondi(x + 1, y + 1, Math.max(0, l - 2), Math.max(0, h - 2), [4, 4, 4, 4]);
            peintForme(couleur);
            const encre = données ? ENCRE_SUR(couleur) : '#ffffff';
            if (l > 40 && h > 22) {
                const nom = raccourci(e.nom, l - 14, 13, true);
                if (nom) écritGraphique(nom, x + 7, y + 7, { base: 'top', taille: 13, gras: true, couleur: encre });
                if (h > 42) écritGraphique(raccourci(formatGraphique(e.v), l - 14), x + 7, y + 25, { base: 'top', couleur: encre });
            }
            g.survols.push({ x, y, l, h, texte: e.nom + '\n' + formatGraphique(e.v, { compact: false }) + '  (' + pourcent(e.v / total) + ')' });
        });
        return '';
    }

    return {
        COLORS,
        // l'adresse d'une image (du projet, des médias du site ou complète), pour les bibliothèques (libworld)
        mediaAddress: (adresse) => adresseMédia(adresse, 'images'),

        // La langue du programme qui va s'exécuter (voir atelier.js, nouvelInterpréteur) :
        // ses couleurs, ses touches, ses appareils, et le répertoire de ses médias sur le site
        setLanguage(code, répertoire) {
            langue = String(code || 'English');
            répertoireLangue = répertoire ? String(répertoire).replace(/\/+$/, '') : '';
        },
        language() { return langue; },

        // Appelé une fois par l'application
        installe(élémentCanevas, élémentCouche, fonctionRappel) {
            canevas = élémentCanevas;
            couche = élémentCouche;
            ctx = canevas.getContext('2d');
            ctxTortue = couche.getContext('2d');
            rappel = fonctionRappel;
            if (scène3D()) scène3D().installe({
                cadre: canevas.parentElement, élémentÉvénements: couche, couleurCSS,
                image: (n) => (images[n] ? images[n].img : null),
                largeur: () => LARGEUR, hauteur: () => HAUTEUR,
                erreur: (m) => signaleErreur(m),
                // les messages de la 3D, dans la langue du programme
                traduit: T
            });
            installeÉvénements();
            // Le son suspendu ou interrompu (voir réveilleAudio) : un clic ou une touche, n'importe où,
            // le réveille, comme le retour sur la page
            ['pointerdown', 'keydown', 'touchend'].forEach(type => window.addEventListener(type, réveilleAudio, { capture: true }));
            document.addEventListener('visibilitychange', () => { if (!document.hidden) réveilleAudio(); });
            window.addEventListener('pageshow', réveilleAudio);
            this.réinitialise();
        },

        // Avant chaque exécution : on arrête tout et on repart d'une page blanche
        réinitialise() {
            this.arrêteCalculs();
            fermeNœud();
            outilsNœud = new Map();
            retireChamps();
            relâcheTout(false);
            largeurChamp = LARGEUR_CHAMP;
            formats.portrait = formats.paysage = null;
            modèlesChoisis = [];
            dimensionne(LARGEUR_DÉFAUT, HAUTEUR_DÉFAUT);
            this.stop();
            // l'horloge repart à 0, en marche normale et à vitesse 1 (en pause si capture_sequence l'a demandé)
            const maintenant = performance.now();
            horloge.pause = horloge.pauseAuDépart;
            horloge.pauseAuDépart = false;
            horloge.vitesse = 1;
            recaleHorloge(maintenant);
            horloge.figé = horloge.début = maintenant;
            horloge.mesures = { images: 0, total: 0, max: 0, depuis: maintenant };
            this.arrêteSons();
            arrêteMédias();
            gestionnaires = { clic: null, souris: null, glisse: null, touche: null, relâche: null, clicObjet: null, manette: null, secousse: null, noteMidi: null, contrôleMidi: null };
            if (scène3D()) scène3D().réinitialise();
            mode3D = false;
            images = [];
            // les vidéos s'arrêtent et lâchent leur fichier (retireChamps les a retirées du canevas)
            vidéos.forEach(e => { try { e.vidéo.pause(); e.vidéo.removeAttribute('src'); e.vidéo.load(); } catch (x) { /* rien */ } });
            vidéos = [];
            sons = [];
            dessins = new Map();
            état = étatInitial();
            tortue = tortueInitiale();
            this.clear();
            prévoitTortue();
        },

        // ---------- Console ----------
        // affiche_console() / cache_console() : voir atelier.js (ou appli.js)
        showConsole() { if (window.Atelier && window.Atelier.afficheConsole) window.Atelier.afficheConsole(); },
        hideConsole() { if (window.Atelier && window.Atelier.cacheConsole) window.Atelier.cacheConsole(); },
        // console(mode) : 0 le canevas seul, 1 la console seule, 2 les deux (voir changeAffichage dans atelier.js)
        consoleMode(mode) {
            const m = Math.trunc(nombre(mode, -1));
            if (![0, 1, 2].includes(m) || m !== nombre(mode, -1)) { signaleErreur(T('console : le mode est 0 (le canevas seul), 1 (la console seule) ou 2 (les deux), pas « {0} »', mode)); return; }
            if (window.Atelier && window.Atelier.modeConsole) window.Atelier.modeConsole(m);
        },
        clearConsole() {
            if (window.Atelier) window.Atelier.effaceConsole();
        },
        // écris() : texte sans retour à la ligne
        write(texte) {
            if (window.Atelier) window.Atelier.écrisPartiel(String(texte));
        },
        // demande, lire, lit_fichier : genre "fenêtre", "console" ou "fichier" ; id : le numéro sous
        // lequel bibliothèque.lisp a rangé la fonction de rappel (voir prochaineAttente)
        wait(genre, question, id) {
            attentes.push({ genre: String(genre), question: String(question), id: Math.trunc(nombre(id)) });
            if (!attenteEnCours) prochaineAttente();
            return true;
        },
        // modèle_ia() : le nom du modèle de l'IA réglée dans l'éditeur (🔧), celui que appel_ia
        // utilise ; "" si aucune IA n'est réglée, ou dans une application Web exportée (sans ia.js).
        // Réglée veut dire prête à partir : sans la clé d'accès (pour un fournisseur qui en demande
        // une) ou sans modèle, c'est "" aussi (le modèle par défaut du registre ne suffit pas).
        // modèle_ia(ia) : le nom du modèle que choisir_modèle a rendu sous cet identifiant
        aiModel(id) {
            const n = Math.trunc(nombre(id || 0));
            if (n) {
                const choix = modèlesChoisis[n - 1];
                return choix ? choix.modèle : '';
            }
            if (typeof IA === 'undefined') return '';
            try {
                const r = IA.réglages();
                const a = IA.accèsDuProgramme(null);
                if (a) return IA.manque(a) ? '' : a.modèle;
                // le registre des fournisseurs n'est pas encore lu
                const p = r.par[r.actif] || {};
                return String(p.modèle || '').trim();
            } catch (e) { return ''; }
        },
        // la réponse (ou le contenu du fichier) que (_réponse_lue numéro) vient chercher
        receivedValue() { return valeurReçue; },
        // appel_ia(messages, flux, f, v1, v2, v3) : la conversation (une liste de { role, content })
        // part vers l'IA réglée dans l'éditeur (window.Atelier.appelIA) ; la réponse revient,
        // comme celle d'une question, par (_réponse_ia numéro), qui appelle f(réponse, v1…).
        // flux vrai : la réponse s'écrit aussi dans la console au fur et à mesure que l'IA l'écrit.
        // Une erreur s'écrit dans la console, et f n'est pas appelée.
        // choisir_modèle(fournisseur, modèle) : rend l'identifiant (1, 2, 3…) de ce fournisseur (son
        // id ou son nom, avec sa clé gardée dans 🔧) et de ce modèle ; appel_ia_modèle(ia, messages,
        // flux, f…) leur parle. appel_ia, lui, garde l'IA de 🔧 : plusieurs modèles cohabitent dans
        // un programme. Le même couple rend le même identifiant. 0 et lastError en cas d'erreur.
        // Oubliés à chaque exécution (réinitialise) : les réglages de 🔧 ne changent pas.
        chooseModel(f, m) {
            dernièreErreur = '';
            const fournisseur = String(f === undefined || f === null ? '' : f).normalize('NFC').trim();
            const modèle = String(m === undefined || m === null ? '' : m).normalize('NFC').trim();
            if (!fournisseur || !modèle) {
                dernièreErreur = T('choisir_modèle : il faut le fournisseur et le nom du modèle, par exemple choisir_modèle("anthropic", "claude-opus-5-5")');
                return 0;
            }
            // la liste des fournisseurs, si elle est déjà lue ; sinon, appel_ia vérifiera
            if (typeof IA !== 'undefined' && IA.fournisseurs().length && !IA.trouveFournisseur(fournisseur)) {
                dernièreErreur = T('choisir_modèle : fournisseur inconnu « {0} » (ceux de 🔧 : {1})', fournisseur, IA.fournisseurs().map(x => x.id).join(', '));
                return 0;
            }
            const déjà = modèlesChoisis.findIndex(c => c.fournisseur === fournisseur && c.modèle === modèle);
            if (déjà >= 0) return déjà + 1;
            modèlesChoisis.push({ fournisseur, modèle });
            return modèlesChoisis.length;
        },
        // outilsTexte : les outils déclarés avec outils_ia ("[]" sinon), en JSON. Avec des outils,
        // la réponse revient en JSON { "v": { tool, arguments, text, calls } } : l'outil que l'IA
        // appelle ("" si elle répond seulement par un texte), ses arguments, son texte, et tous
        // ses appels [{ tool, arguments }] ; pas de flux. Rien ne s'exécute : le programme décide.
        // ia : 0 pour appel_ia (l'IA de 🔧), l'identifiant de choisir_modèle pour appel_ia_modèle
        callAI(texte, id, flux, outilsTexte, ia) {
            const génération = générationAttentes;
            const P = window.Atelier;
            const numéroIA = Math.trunc(nombre(ia || 0));
            const erreur = (m) => signaleErreur(numéroIA ? T('appel_ia_modèle : {0}', m) : T('appel_ia : {0}', m));
            const choix = numéroIA ? modèlesChoisis[numéroIA - 1] : null;
            if (numéroIA && !choix) {
                erreur(T('{0} n\'est pas un identifiant rendu par choisir_modèle dans cette exécution : ia = choisir_modèle("anthropic", "claude-haiku-5-5"), puis appel_ia_modèle(ia, messages, Faux, f)', ia));
                return false;
            }
            let messages = null;
            try { messages = JSON.parse(String(texte)); } catch (e) { messages = null; }
            // content : un texte, ou (role "user") une liste de textes et d'images {"image": numéro},
            // le numéro rendu par capture_image ou charge_image : l'IA voit l'image
            const estImage = (x) => x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && Number.isInteger(x.image);
            const bonContenu = (m) => typeof m.content === 'string'
                || (m.role === 'user' && Array.isArray(m.content) && m.content.length && m.content.every(x => typeof x === 'string' || estImage(x)));
            const bon = (m) => m && typeof m === 'object' && ['system', 'user', 'assistant'].includes(m.role) && bonContenu(m);
            if (!Array.isArray(messages) || !messages.length || !messages.every(bon)) {
                erreur(T('il faut une liste de messages {"role": …, "content": …}, où role vaut "system", "user" ou "assistant", et content est un texte (pour "user", aussi une liste de textes et d\'images {"image": numéro})'));
                return false;
            }
            for (const m of messages) {
                if (typeof m.content === 'string') continue;
                const absente = m.content.find(x => estImage(x) && !(images[x.image] && images[x.image].img && !images[x.image].erreur));
                if (absente) { erreur(T('l\'image {0} n\'existe pas (un numéro rendu par capture_image ou charge_image)', absente.image)); return false; }
            }
            let outils = [];
            try { outils = outilsTexte ? JSON.parse(String(outilsTexte)) : []; } catch (e) { outils = null; }
            const outilBon = (o) => o && typeof o === 'object' && !Array.isArray(o) && typeof o.name === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(o.name)
                && (o.parameters === undefined || (o.parameters && typeof o.parameters === 'object' && !Array.isArray(o.parameters)));
            if (!Array.isArray(outils) || !outils.every(outilBon)) {
                erreur(T('outils_ia : chaque outil est un dictionnaire {"name": …, "description": …, "parameters": …} ; name : lettres sans accents, chiffres, _ ou - ; parameters : le schéma JSON de ses arguments'));
                return false;
            }
            const avecOutils = outils.length > 0;
            if (avecOutils) outils = outils.map(o => ({ name: o.name, description: String(o.description || '').normalize('NFC'), parameters: o.parameters }));
            if (!P || !P.appelIA) { erreur(T('l\'IA n\'est pas disponible ici')); return false; }
            const contrôle = new AbortController();
            appelsIA.add(contrôle);
            if (P.signaleAnimation) P.signaleAnimation();
            const enFlux = !avecOutils && (flux === true || flux === 'true' || flux === 1);
            let écrit = false;
            const morceau = enFlux ? (t) => {
                if (génération !== générationAttentes || !P.écrisPartiel) return;
                écrit = true;
                P.écrisPartiel(String(t).normalize('NFC'));
            } : null;
            // les textes d'une liste se suivent (séparés par un saut de ligne), les images partent avec eux
            const prépare = async (m) => {
                if (typeof m.content === 'string') return { role: m.role, content: m.content.normalize('NFC') };
                const textes = m.content.filter(x => typeof x === 'string').map(x => x.normalize('NFC'));
                const vues = [];
                for (const x of m.content) if (estImage(x)) vues.push(await imagePourIA(x.image));
                return { role: m.role, content: textes.join('\n'), images: vues };
            };
            Promise.all(messages.map(prépare))
                .then(prêts => P.appelIA(prêts, contrôle.signal, morceau, choix, avecOutils ? outils : null))
                .then(réponse => {
                    // la ligne du flux se termine avant ce que le programme écrira ensuite
                    if (écrit && génération === générationAttentes) P.écrisPartiel('\n');
                    if (génération !== générationAttentes) return;
                    if (avecOutils) {
                        const appels = (réponse && réponse.appels || []).map(x => ({ tool: x.nom, arguments: x.entrée || {} }));
                        valeurReçue = JSON.stringify({ v: { tool: appels.length ? appels[0].tool : '', arguments: appels.length ? appels[0].arguments : {},
                            text: String(réponse && réponse.texte || '').normalize('NFC'), calls: appels } });
                    } else valeurReçue = String(réponse).normalize('NFC');
                    if (rappel) rappel('(_réponse_ia ' + Math.trunc(nombre(id)) + ')');
                    valeurReçue = '';
                })
                .catch(e => { if (génération === générationAttentes && !(e && e.name === 'AbortError')) erreur((e && e.message) || String(e)); })
                .finally(() => { appelsIA.delete(contrôle); if (P.signaleAnimation) P.signaleAnimation(); });
            return true;
        },
        // appel_mcp(service, outil, arguments, f, v1, v2, v3) : l'outil d'un canal MCP connecté par
        // l'utilisateur (🔌 MCP, voir js/mcp.js) part par window.Atelier.appelMCP ; le résultat
        // revient par (_réponse_mcp numéro), écrit en JSON { "v": valeur } : le contenu structuré
        // (un dictionnaire) si l'outil en donne un, sinon son texte. Une erreur s'écrit dans la
        // console, et f n'est pas appelée.
        callMCP(service, outil, texte, id) {
            const génération = générationAttentes;
            const P = window.Atelier;
            const erreur = (m) => signaleErreur(T('appel_mcp : {0}', m));
            let args = null;
            try { args = JSON.parse(String(texte)); } catch (e) { args = null; }
            if (args === null || args === '' || (Array.isArray(args) && !args.length)) args = {};
            if (typeof args !== 'object' || Array.isArray(args)) { erreur(T('les arguments sont un dictionnaire, par exemple {"repoName": "facebook/react"} ({} s\'il n\'y en a pas)')); return false; }
            if (!P || !P.appelMCP) { erreur(T('MCP n\'est pas disponible ici')); return false; }
            const contrôle = new AbortController();
            appelsIA.add(contrôle);
            if (P.signaleAnimation) P.signaleAnimation();
            P.appelMCP(String(service).normalize('NFC'), String(outil).normalize('NFC'), args, contrôle.signal)
                .then(r => {
                    if (génération !== générationAttentes) return;
                    if (r.erreur) { erreur(T('l\'outil « {0} » a répondu par une erreur : {1}', outil, r.texte || '?')); return; }
                    valeurReçue = JSON.stringify({ v: typeof r.valeur === 'string' ? r.valeur.normalize('NFC') : r.valeur });
                    if (rappel) rappel('(_réponse_mcp ' + Math.trunc(nombre(id)) + ')');
                    valeurReçue = '';
                })
                .catch(e => { if (génération === générationAttentes && !(e && e.name === 'AbortError')) erreur((e && e.message) || String(e)); })
                .finally(() => { appelsIA.delete(contrôle); if (P.signaleAnimation) P.signaleAnimation(); });
            return true;
        },
        // charge_page(adresse, f, v1, v2, v3) : le texte d'une page Web (sans ses balises, ses
        // scripts ni ses styles ; un fichier qui n'est pas du HTML, tel quel) revient par
        // (_réponse_mcp numéro), en JSON { "v": texte }, comme pour appel_mcp. La permission est
        // demandée d'abord (voir permissionWeb). Le site doit permettre la lecture depuis une autre
        // page (CORS) ; sinon, avec server.py, la page passe par son relais /page.
        loadPage(adresse, id) {
            const génération = générationAttentes;
            const P = window.Atelier;
            const erreur = (m) => signaleErreur(T('charge_page : {0}', m));
            const url = adresseWeb(adresse);
            if (!url) { erreur(T('il faut une adresse qui commence par https:// ou http://, par exemple "https://fr.wikipedia.org/wiki/Lyon"')); return false; }
            const contrôle = new AbortController();
            appelsIA.add(contrôle);
            if (P && P.signaleAnimation) P.signaleAnimation();
            permissionWeb('page', url)
                .then(oui => {
                    if (!oui) throw new Error(T('tu as refusé que ce programme lise {0}', url));
                    return lisPageWeb(url, contrôle.signal);
                })
                .then(texte => {
                    if (génération !== générationAttentes) return;
                    valeurReçue = JSON.stringify({ v: texte.normalize('NFC') });
                    if (rappel) rappel('(_réponse_mcp ' + Math.trunc(nombre(id)) + ')');
                    valeurReçue = '';
                })
                .catch(e => { if (génération === générationAttentes && !(e && e.name === 'AbortError')) erreur((e && e.message) || String(e)); })
                .finally(() => { appelsIA.delete(contrôle); if (P && P.signaleAnimation) P.signaleAnimation(); });
            return true;
        },
        // ouvre_onglet(adresse) : la page s'ouvre dans un nouvel onglet du navigateur, après la
        // permission (voir permissionWeb). Rend la main tout de suite.
        openTab(adresse) {
            const génération = générationAttentes;
            const P = window.Atelier;
            const erreur = (m) => signaleErreur(T('ouvre_onglet : {0}', m));
            const url = adresseWeb(adresse);
            if (!url) { erreur(T('il faut une adresse qui commence par https:// ou http://, par exemple "https://fr.wikipedia.org/wiki/Lyon"')); return false; }
            permissionWeb('onglet', url).then(oui => {
                if (génération !== générationAttentes) return;
                if (!oui) { erreur(T('tu as refusé que ce programme ouvre {0}', url)); return; }
                // sans « noopener » dans window.open, qui rendrait toujours null : un onglet bloqué
                // ne se verrait pas. La page ouverte perd aussitôt l'accès à l'Atelier (opener).
                const w = window.open(url, '_blank');
                if (!w) { erreur(T('le navigateur a bloqué le nouvel onglet : autorise les fenêtres surgissantes (pop-up) pour ce site')); return; }
                try { w.opener = null; } catch (e) { /* rien */ }
            });
            return true;
        },
        // outils_mcp(service) : les noms des outils d'un canal connecté ; services_mcp() : les
        // canaux connectés. En JSON { "v": [...] } ; une erreur passe par lastError
        mcpTools(service) {
            dernièreErreur = '';
            if (typeof MCP === 'undefined') { dernièreErreur = T('outils_mcp : MCP n\'est pas disponible ici'); return '{"v": []}'; }
            const s = MCP.service(String(service).normalize('NFC'));
            if (!s) { dernièreErreur = T('outils_mcp : service MCP inconnu « {0} » (ceux du bouton 🔌 MCP : {1})', service, MCP.services().map(x => x.id).join(', ')); return '{"v": []}'; }
            const é = MCP.état(s.id);
            if (!é.connecté) { dernièreErreur = T('outils_mcp : {0} n\'est pas connecté : connecte-le avec le bouton 🔌 MCP de l\'éditeur', s.nom); return '{"v": []}'; }
            return JSON.stringify({ v: é.outils.map(o => o.name) });
        },
        mcpServices() {
            if (typeof MCP === 'undefined') return '{"v": []}';
            return JSON.stringify({ v: MCP.connectés().map(s => s.id) });
        },
        // activer_mcp(service), activer_mcp(service, f) : si le canal n'est pas connecté, le dialogue
        // du service s'ouvre (le même que dans le menu 🔌 MCP, par window.Atelier.activeMCP), pour
        // que l'utilisateur le connecte. Rend tout de suite { "v": connecté } ; avec un numéro (f
        // donnée), (_réponse_mcp numéro) est appelée quand le dialogue se ferme, avec { "v": connecté }.
        activateMCP(service, id) {
            dernièreErreur = '';
            const P = window.Atelier;
            if (typeof MCP === 'undefined' || !P || !P.activeMCP) { dernièreErreur = T('activer_mcp : MCP n\'est pas disponible ici'); return '{"v": false}'; }
            const nom = String(service).normalize('NFC');
            const s = MCP.service(nom);
            if (!s && MCP.services().length) { dernièreErreur = T('activer_mcp : service MCP inconnu « {0} » (ceux du bouton 🔌 MCP : {1})', service, MCP.services().map(x => x.id).join(', ')); return '{"v": false}'; }
            const connecté = !!(s && MCP.état(s.id).connecté);
            const numéro = Math.trunc(nombre(id));
            const génération = générationAttentes;
            if (P.signaleAnimation) P.signaleAnimation();
            (connecté ? Promise.resolve(true) : P.activeMCP(nom))
                .then(c => {
                    if (génération !== générationAttentes || numéro < 0) return;
                    valeurReçue = JSON.stringify({ v: !!c });
                    if (rappel) rappel('(_réponse_mcp ' + numéro + ')');
                    valeurReçue = '';
                })
                .catch(e => { if (génération === générationAttentes) signaleErreur(T('activer_mcp : {0}', (e && e.message) || String(e))); })
                .finally(() => { if (P.signaleAnimation) P.signaleAnimation(); });
            return JSON.stringify({ v: connecté });
        },
        // ---------- Les nœuds (voir fermeNœud, déclareNœud, reçoitAppel) ----------
        // outil_noeud(nom, f, description) : la fonction f (son nom) devient l'outil « nom » du nœud ;
        // si le nœud est déjà ouvert, le serveur apprend le nouvel outil
        nodeTool(nom, fonction, description) {
            nom = String(nom).normalize('NFC').trim();
            if (!nom) return;
            outilsNœud.set(nom, { fonction: String(fonction).normalize('NFC'), description: String(description || '').normalize('NFC') });
            if (nœud && nœud.jeton) déclareNœud(nœud).catch(e => signaleErreur(T('outil_noeud : {0}', e.message)));
        },
        // ouvre_noeud(nom, f) : le nœud s'ouvre sur le serveur ; avec un numéro (f donnée),
        // (_réponse_mcp numéro) reçoit { "v": l'adresse MCP du nœud } quand il est ouvert
        nodeOpen(nom, id) {
            dernièreErreur = '';
            nom = String(nom).normalize('NFC').trim();
            if (!/^[^\s/?#%]{1,64}$/u.test(nom)) { dernièreErreur = T('ouvre_noeud : le nom d\'un nœud est un mot sans espace ni « / » (64 caractères au plus), par exemple "morpion"'); return; }
            if (!outilsNœud.size) { dernièreErreur = T('ouvre_noeud : déclare d\'abord ses outils avec outil_noeud(nom, fonction, description)'); return; }
            fermeNœud();
            const n = { nom, jeton: null, flux: null };
            nœud = n;
            const numéro = Math.trunc(nombre(id)), génération = générationAttentes;
            déclareNœud(n).then(j => {
                if (nœud !== n) return;
                n.flux = new EventSource(adresseServeur('/nodes/' + segment(nom) + '/calls?token=' + encodeURIComponent(n.jeton)));
                n.flux.onmessage = (ev) => {
                    let c = null;
                    try { c = JSON.parse(ev.data); } catch (e) { c = null; }
                    if (c && nœud === n) reçoitAppel(n, c);
                };
                // le serveur ne connaît plus le nœud (il a été relancé) : le flux est fermé pour de bon
                n.flux.onerror = () => {
                    if (nœud === n && n.flux.readyState === EventSource.CLOSED) { nœud = null; signaleErreur(T('ouvre_noeud : le serveur a fermé le nœud « {0} »', nom)); }
                };
                if (numéro >= 0 && génération === générationAttentes) {
                    valeurReçue = JSON.stringify({ v: adresseServeur(j.mcp) });
                    if (rappel) rappel('(_réponse_mcp ' + numéro + ')');
                    valeurReçue = '';
                }
            }).catch(e => { if (nœud === n) { nœud = null; signaleErreur(T('ouvre_noeud : {0}', e.message)); } });
        },
        nodeClose() { fermeNœud(); },
        // la fonction d'un outil a rendu sa réponse (en JSON { "v": valeur }), voir reçoitAppel
        nodeAnswer(id, texte) {
            try { réponseNœud = JSON.parse(String(texte)).v; } catch (e) { réponseNœud = null; }
            if (réponseNœud === undefined) réponseNœud = null;
        },
        // appel_noeud(nom, outil, arguments, f, v1, v2, v3) : l'outil d'un nœud (un nom : celui du
        // serveur de cette page ; ou l'adresse MCP complète d'un nœud) ; le résultat revient par
        // (_réponse_mcp numéro), comme pour appel_mcp. Une erreur s'écrit dans la console.
        nodeCall(nom, outil, texte, id) {
            const génération = générationAttentes;
            nom = String(nom).normalize('NFC').trim();
            outil = String(outil).normalize('NFC');
            const erreur = (m) => signaleErreur(T('appel_noeud : {0}', m));
            let args = null;
            try { args = JSON.parse(String(texte)); } catch (e) { args = null; }
            if (args === null || args === '' || (Array.isArray(args) && !args.length)) args = {};
            if (typeof args !== 'object' || Array.isArray(args)) { erreur(T('les arguments sont un dictionnaire, par exemple {"case": 4} ({} s\'il n\'y en a pas)')); return false; }
            const adresse = /^https?:\/\//i.test(nom) ? nom : adresseServeur('/mcp/' + segment(nom));
            const contrôle = new AbortController();
            appelsIA.add(contrôle);
            fetch(adresse, {
                method: 'POST', signal: contrôle.signal,
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream' },
                body: JSON.stringify({ jsonrpc: '2.0', id: Math.trunc(nombre(id)), method: 'tools/call', params: { name: outil, arguments: args } })
            })
                .then(async r => {
                    let j = null;
                    try { j = await r.json(); } catch (e) { j = null; }
                    if (génération !== générationAttentes) return;
                    if (!j || (!j.result && !j.error)) { erreur(T(MESSAGE_SANS_SERVEUR)); return; }
                    if (j.error) { erreur(erreurNœud(nom, outil, j.error)); return; }
                    if (j.result.isError) { erreur(T('le nœud « {0} » a répondu par une erreur : {1}', nom, valeurNœud({ content: j.result.content }))); return; }
                    valeurReçue = JSON.stringify({ v: valeurNœud(j.result) });
                    if (rappel) rappel('(_réponse_mcp ' + Math.trunc(nombre(id)) + ')');
                    valeurReçue = '';
                })
                .catch(e => { if (génération === générationAttentes && !(e && e.name === 'AbortError')) erreur(T(MESSAGE_SANS_SERVEUR)); })
                .finally(() => { appelsIA.delete(contrôle); if (window.Atelier && window.Atelier.signaleAnimation) window.Atelier.signaleAnimation(); });
            return true;
        },
        // liste_noeuds(f) : f(nœuds), les nœuds ouverts sur le serveur : [{ "name", "title", "tools" }]
        nodeList(id) {
            const génération = générationAttentes;
            const contrôle = new AbortController();
            appelsIA.add(contrôle);
            fetch(adresseServeur('/nodes'), { signal: contrôle.signal })
                .then(r => r.json())
                .then(l => {
                    if (génération !== générationAttentes) return;
                    if (!Array.isArray(l)) throw new Error('');
                    valeurReçue = JSON.stringify({ v: l.map(x => ({ name: x.name, title: x.title, tools: x.tools })) });
                    if (rappel) rappel('(_réponse_mcp ' + Math.trunc(nombre(id)) + ')');
                    valeurReçue = '';
                })
                .catch(e => { if (génération === générationAttentes && !(e && e.name === 'AbortError')) signaleErreur(T('liste_noeuds : {0}', T(MESSAGE_SANS_SERVEUR))); })
                .finally(() => { appelsIA.delete(contrôle); if (window.Atelier && window.Atelier.signaleAnimation) window.Atelier.signaleAnimation(); });
        },
        // ---------- Les calculs hors de la boucle : des workers qui rendent une variable ----------
        // Pyt.calcule(script, variable, type, données[, transferts]) : le worker `script` reçoit { variable, type, données }
        // et répond, quand il a fini, par postMessage({ variable, type, valeurs }). À l'arrivée, la valeur est posée :
        //   - dans la variable LispE de ce nom (Atelier.poseVariable : callSetqInts, callSetqFloats… selon le type) ;
        //   - ou, si un module JavaScript écoute ce nom (Pyt.écouteCalcul), dans ce module.
        // Rien n'attend : la boucle d'image ne fait que lire la dernière valeur reçue. Les workers s'arrêtent avec
        // le programme : une réponse en retard ne touche jamais l'exécution suivante.
        calcule(script, variable, type, données, transferts) {
            const url = String(script);
            let w = calculs.workers.get(url);
            if (!w) {
                try { w = new Worker(url); } catch (e) { return false; }
                w.onmessage = (e) => {
                    const m = e.data || {};
                    if (calculs.workers.get(url) !== w || typeof m.variable !== 'string') return;
                    const f = calculs.écoutes.get(m.variable);
                    if (f) f(m.valeurs, m.type);
                    else if (window.Atelier && window.Atelier.poseVariable) window.Atelier.poseVariable(m.variable, m.type, m.valeurs);
                };
                w.onerror = () => { if (calculs.workers.get(url) === w) calculs.workers.delete(url); w.terminate(); };
                calculs.workers.set(url, w);
            }
            w.postMessage({ variable: String(variable), type: String(type), données }, transferts || []);
            return true;
        },
        écouteCalcul(variable, f) { if (f) calculs.écoutes.set(String(variable), f); else calculs.écoutes.delete(String(variable)); },
        arrêteCalculs() { calculs.workers.forEach(w => w.terminate()); calculs.workers.clear(); calculs.écoutes.clear(); arrêteOuvrier(); ouvrier.échec = null; },
        // Pyt.callWorker(code, fonction, variable, arguments, langue) : appelé par call_worker (bibliothèque.lisp),
        // que le transpileur met dans le double d'une fonction `worker`. code : le LispE de toutes les fonctions
        // worker du programme (_code_workers) ; arguments : leur liste, en JSON. Le résultat (la valeur rendue
        // par la fonction) est posé, à son arrivée, dans la variable nommée (Atelier.poseVariable, type "json").
        // Rend '' ou le message d'erreur.
        callWorker(code, fonction, variable, argumentsJSON, langueProgramme) {
            fonction = String(fonction); variable = String(variable); code = String(code);
            if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(variable)) return T('worker {0} : « {1} » n\'est pas un nom de variable', fonction, variable);
            if (typeof Worker === 'undefined') return T('worker {0} : ce navigateur n\'a pas de workers', fonction);
            const P = window.Atelier;
            const H = typeof HangulLispE !== 'undefined' && HangulLispE.actif;
            const encode = (t) => (H ? HangulLispE.encode(t) : t);
            const décode = (t) => (H ? HangulLispE.decode(t) : t);
            if (!ouvrier.w || ouvrier.code !== code) {
                // le même code a déjà échoué : on ne recommence pas à chaque image
                if (ouvrier.échec === code) return '';
                arrêteOuvrier();
                let w;
                try { w = new Worker(new URL('worker-lispe.js', ICI_CANEVAS).href + VERSION_CANEVAS); }
                catch (e) { return T('Le worker LispE n\'a pas pu démarrer : {0}', e.message || String(e)); }
                ouvrier.w = w; ouvrier.code = code;
                const échoue = (message) => {
                    if (ouvrier.w !== w) return;
                    signaleErreur(T('Le worker LispE n\'a pas pu démarrer : {0}', décode(messageOuvrier(message))));
                    ouvrier.échec = code;
                    arrêteOuvrier();
                };
                w.onmessage = (e) => {
                    if (ouvrier.w !== w) return;
                    const m = e.data || {};
                    if (m.genre === 'résultat') {
                        if (!(P && P.poseVariable && P.poseVariable(m.variable, 'json', m.json)))
                            signaleErreur(T('worker : la variable « {0} » n\'a pas pu recevoir le résultat', m.variable));
                    } else if (m.genre === 'erreur') signaleErreur(T('worker {0} : {1}', décode(m.fonction), décode(messageOuvrier(m.message))));
                    else if (m.genre === 'sortie') { if (P && P.sortie) P.sortie(décode(m.texte)); }
                    else if (m.genre === 'échec') échoue(m.message);
                };
                w.onerror = (e) => { e.preventDefault(); échoue(e.message || ''); };
                const bibliothèque = P && P.bibliothèqueExécution ? P.bibliothèqueExécution() : '';
                w.postMessage({ genre: 'démarre', lispe: répertoireLispE(), version: VERSION_CANEVAS,
                    bibliothèque: encode(bibliothèque), code: encode(code), langue: String(langueProgramme || langue) });
            }
            ouvrier.w.postMessage({ genre: 'appel', fonction: encode(fonction), variable, arguments: String(argumentsJSON) });
            return '';
        },
        // ---------- Pour les bibliothèques de l'Atelier (lib/…, voir js/libs.js) ----------
        // appelle une fonction LispE (de la bibliothèque) avec des valeurs déjà écrites en LispE
        libraryCall(nom, ...args) { appelle(String(nom), args.map(String)); },
        // une question à l'IA réglée dans l'éditeur, comme appel_ia (avec la permission) :
        // la promesse de la réponse ; ■ Arrêter l'interrompt. ia : l'identifiant d'un modèle de
        // choisir_modèle (comme appel_ia_modèle), 0 ou absent pour l'IA de 🔧
        libraryAI(messages, ia) {
            const P = window.Atelier;
            if (!P || !P.appelIA) return Promise.reject(new Error(T('l\'IA n\'est pas disponible ici')));
            const numéroIA = Math.trunc(nombre(ia || 0));
            const choix = numéroIA ? modèlesChoisis[numéroIA - 1] : null;
            if (numéroIA && !choix) return Promise.reject(new Error(T('{0} n\'est pas un identifiant rendu par choisir_modèle dans cette exécution : ia = choisir_modèle("anthropic", "claude-haiku-5-5"), puis appel_ia_modèle(ia, messages, Faux, f)', ia)));
            const contrôle = new AbortController();
            appelsIA.add(contrôle);
            if (P.signaleAnimation) P.signaleAnimation();
            return P.appelIA(messages.map(m => ({ role: m.role, content: String(m.content).normalize('NFC') })), contrôle.signal, null, choix)
                .then(r => String(r).normalize('NFC'))
                .finally(() => { appelsIA.delete(contrôle); if (P.signaleAnimation) P.signaleAnimation(); });
        },
        // une erreur de la bibliothèque, dans la console (comme celles du canevas)
        libraryError(message) { signaleErreur(String(message)); },
        // les scènes vivantes (lib/FORMAT_SCENE.md) : une bibliothèque y inscrit le lien de sa scène,
        // sceneLink(nom, lien), une autre le retrouve par son nom, sceneLink(nom), sans la connaître
        sceneLink(nom, lien) {
            if (lien !== undefined) scènesVivantes.set(String(nom), lien);
            return scènesVivantes.get(String(nom)) || null;
        },

        randomInt(a, b) {
            a = Math.ceil(nombre(a)); b = Math.floor(nombre(b));
            if (b < a) [a, b] = [b, a];
            return Math.floor(aléa() * (b - a + 1)) + a;
        },
        randomFloat() { return aléa(); },
        graine(g) { étatHasard = g >>> 0; graineFlux = étatHasard; flux.clear(); },
        // le hasard d'une bibliothèque, dans son propre flux (voir aléaDe)
        randomFor(nom) { return aléaDe(String(nom)); },

        // ---------- Styles ----------
        clear() {
            génération++;
            oublieGraphiques();
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, LARGEUR, HAUTEUR);
            // en 3D, le canevas 2D reste transparent : on voit la scène au travers
            if (!mode3D) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, LARGEUR, HAUTEUR);
            }
            ctx.restore();
        },
        background(c) {
            génération++;
            oublieGraphiques();
            // en 3D, fond() colore le fond de la scène, et la 2D redevient transparente
            if (mode3D) {
                scène3D().fond(c);
                ctx.save();
                ctx.setTransform(1, 0, 0, 1, 0, 0);
                ctx.clearRect(0, 0, LARGEUR, HAUTEUR);
                ctx.restore();
                return;
            }
            ctx.save();
            ctx.fillStyle = couleurCSS(c);
            ctx.fillRect(0, 0, LARGEUR, HAUTEUR);
            ctx.restore();
        },
        color(c) { état.trait = état.remplissage = couleurCSS(c); },
        // une couleur du programme (son nom dans la langue, #rrggbb…) en couleur CSS : pour les bibliothèques (librobot)
        cssColor(c) { return couleurCSS(c); },
        // pour lib3d : l'élément <img> d'une image chargée (load_image), ou null
        imageElement(n) { const e = images[Math.trunc(nombre(n, -1))]; return e ? e.img : null; },
        // le mot anglais d'un mot de la langue du programme (traductions.lisp), pour les bibliothèques :
        // englishWord("material", "bois") → "wood" ; un mot inconnu est rendu tel quel
        englishWord(catégorie, mot) { return traduit(String(catégorie), String(mot)); },
        // l'inverse : le mot de la langue du programme pour un mot anglais (localWord("material", "wood") → "bois")
        localWord(catégorie, anglais) { return typeof Langues !== 'undefined' ? Langues.rend(langue, String(catégorie), String(anglais)) : String(anglais); },
        strokeColor(c) { état.trait = couleurCSS(c); },
        fillColor(c) { état.remplissage = couleurCSS(c); },
        lineWidth(e) { état.épaisseur = Math.max(0.1, nombre(e, 1)); },

        // ---------- Formes ----------
        dot(x, y) {
            appliqueStyle();
            const r = Math.max(1, état.épaisseur / 2);
            ctx.beginPath();
            ctx.arc(nombre(x), nombre(y), r, 0, 2 * Math.PI);
            ctx.fillStyle = état.trait;
            ctx.fill();
        },
        line(x1, y1, x2, y2) {
            appliqueStyle();
            ctx.beginPath();
            ctx.moveTo(nombre(x1), nombre(y1));
            ctx.lineTo(nombre(x2), nombre(y2));
            ctx.stroke();
        },
        rectangle(x, y, l, h, plein) {
            appliqueStyle();
            ctx.beginPath();
            ctx.rect(nombre(x), nombre(y), nombre(l), nombre(h));
            traceForme(plein);
        },
        circle(x, y, r, plein) {
            appliqueStyle();
            ctx.beginPath();
            ctx.arc(nombre(x), nombre(y), Math.abs(nombre(r)), 0, 2 * Math.PI);
            traceForme(plein);
        },
        ellipse(x, y, rx, ry, plein) {
            appliqueStyle();
            ctx.beginPath();
            ctx.ellipse(nombre(x), nombre(y), Math.abs(nombre(rx)), Math.abs(nombre(ry)), 0, 0, 2 * Math.PI);
            traceForme(plein);
        },
        polygon(points, plein) {
            if (typeof points === 'string') {
                try { points = JSON.parse(points); } catch (e) { return; }
            }
            if (!Array.isArray(points) || points.length < 2) return;
            appliqueStyle();
            ctx.beginPath();
            points.forEach((p, i) => {
                const x = nombre(p[0]), y = nombre(p[1]);
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            ctx.closePath();
            traceForme(plein);
        },

        // ---------- Pixels (voir lisPixels) ----------
        pixelColor(x, y) { return lisPixels('couleur_pixel', nombre(x), nombre(y), 1, 1); },
        pixels(x, y, l, h) { return lisPixels('pixels', nombre(x), nombre(y), nombre(l), nombre(h)); },
        // pose_pixels : les valeurs arrivent en JSON ; Uint8ClampedArray arrondit et ramène
        // chaque valeur entre 0 et 255 (une moyenne comme 127.5 devient 128)
        putPixels(x, y, l, h, valeurs) {
            dernièreErreur = '';
            l = Math.round(nombre(l)); h = Math.round(nombre(h));
            if (!(l > 0 && h > 0)) {
                dernièreErreur = T('pose_pixels : la largeur et la hauteur doivent être plus grandes que 0');
                return;
            }
            const v = lisJSON(valeurs, []);
            const attendu = l * h * 4;
            if (!Array.isArray(v) || v.length !== attendu) {
                dernièreErreur = T('pose_pixels : il faut {0} valeurs ({1} × {2} points, 4 valeurs par point), la liste en a {3}',
                    attendu, l, h, Array.isArray(v) ? v.length : 0);
                return;
            }
            ctx.putImageData(new ImageData(Uint8ClampedArray.from(v, n => Number(n)), l, h), Math.round(nombre(x)), Math.round(nombre(y)));
        },

        // ---------- Texte ----------
        text(x, y, message) {
            appliqueStyle();
            ctx.fillStyle = état.remplissage;
            String(message).split('\n').forEach((l, i) => {
                ctx.fillText(l, nombre(x), nombre(y) + i * état.taille * 1.2);
            });
        },
        // largeur_texte(message) : la largeur, en points du canevas, qu'aurait message écrit par
        // texte() avec la police et la taille du moment (la plus longue ligne, s'il y en a plusieurs)
        textWidth(message) {
            appliqueStyle();
            return Math.max(...String(message).split('\n').map(l => ctx.measureText(l).width));
        },
        // hauteur_texte(message) : la hauteur, en points du canevas, de l'encre de message écrit par
        // texte() : du haut de la plus haute lettre au bas de la plus basse (« a » est moins haut
        // que « Ag »). Sur plusieurs lignes : du haut de la première au bas de la dernière.
        textHeight(message) {
            appliqueStyle();
            const lignes = String(message).split('\n');
            const premier = ctx.measureText(lignes[0]), dernier = ctx.measureText(lignes[lignes.length - 1]);
            if (lignes.length === 1 && !lignes[0]) return 0;
            return Math.max(0, premier.actualBoundingBoxAscent + dernier.actualBoundingBoxDescent + (lignes.length - 1) * état.taille * 1.2);
        },
        textSize(n) { état.taille = Math.max(4, nombre(n, 20)); },
        font(nom) { état.police = String(nom || 'Inter, sans-serif'); },

        // canevas(largeur, hauteur) : change la taille du canevas (le dessin est effacé et
        // la tortue revient au centre). À chaque exécution, il reprend sa taille de 800 x 600.
        // canevas(l, h) et portrait(l, h) (nom : celui de l'instruction, pour le message d'erreur) ;
        // la taille s'applique, et le dessin s'efface, quand c'est elle que demande le sens de l'écran
        canvas(l, h, nom) {
            dernièreErreur = '';
            const f = taille(l, h, nom);
            if (!f) return;
            formats.portrait = f;
            appliqueFormat(formatVoulu() === f);
        },
        // paysage(l, h) : la taille du canevas quand l'écran est en largeur
        landscape(l, h, nom) {
            dernièreErreur = '';
            const f = taille(l, h, nom || 'paysage');
            if (!f) return;
            formats.paysage = f;
            appliqueFormat(formatVoulu() === f);
        },
        width() { return LARGEUR; },
        height() { return HAUTEUR; },
        // appareil() : sur quoi tourne le programme, pour l'adapter. Le genre d'appareil, puis la
        // largeur et la hauteur de l'écran (en points CSS), dans le sens où on le tient :
        // ["ordinateur", 1440, 900], ["tablette", 1180, 820], ["téléphone", 390, 844].
        // Le navigateur dit souvent ce qu'il est (iPhone, Android « Mobile », iPad) ; un iPad récent
        // se dit Mac, mais il est tactile ; sinon, un doigt (pointer: coarse) plutôt qu'une souris
        // fait une tablette ou un téléphone, selon la taille de l'écran. Un ordinateur portable à
        // écran tactile garde la souris ou le pavé comme pointeur principal : il reste un ordinateur.
        device() {
            const ua = navigator.userAgent || '';
            const tactile = (navigator.maxTouchPoints || 0) > 0;
            const doigt = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
            const petit = Math.min(screen.width, screen.height), grand = Math.max(screen.width, screen.height);
            let genre;
            if (/iPhone|iPod|Windows Phone|Android.*Mobile|Mobile.*Firefox/i.test(ua)) genre = 'phone';
            else if (/iPad|Android|Tablet|Silk|Kindle/i.test(ua) || (/Macintosh/.test(ua) && tactile)) genre = 'tablet';
            else if (tactile && doigt) genre = petit < 600 ? 'phone' : 'tablet';
            else genre = 'computer';
            // l'écran d'un iPhone ou d'un iPad ne tourne pas avec l'appareil (screen.width reste
            // la largeur en portrait) : on suit l'orientation
            const paysage = !!(window.matchMedia && window.matchMedia('(orientation: landscape)').matches);
            return [rend('device', genre), paysage ? grand : petit, paysage ? petit : grand];
        },

        // ---------- Tortue ----------
        forward(d) {
            d = nombre(d);
            const a = tortue.cap * Math.PI / 180;
            const nx = tortue.x + d * Math.cos(a);
            const ny = tortue.y + d * Math.sin(a);
            if (tortue.crayon) this.line(tortue.x, tortue.y, nx, ny);
            tortue.x = nx;
            tortue.y = ny;
            utiliseTortue();
        },
        // angle positif : on tourne dans le sens des aiguilles d'une montre (vers la droite)
        turn(a) {
            tortue.cap = (tortue.cap + nombre(a)) % 360;
            utiliseTortue();
        },
        pen(baisse) { tortue.crayon = !!baisse; },
        goTo(x, y) {
            x = nombre(x); y = nombre(y);
            if (tortue.crayon) this.line(tortue.x, tortue.y, x, y);
            tortue.x = x;
            tortue.y = y;
            utiliseTortue();
        },
        setHeading(a) { tortue.cap = nombre(a) % 360; utiliseTortue(); },
        home() {
            const { crayon, cachée } = tortue;
            tortue = tortueInitiale();
            tortue.crayon = crayon;
            tortue.cachée = cachée;
            utiliseTortue();
        },
        showTurtle(v) { tortue.visible = !!v; tortue.cachée = !v; prévoitTortue(); },
        turtleX() { return tortue.x; },
        turtleY() { return tortue.y; },
        turtleHeading() { return tortue.cap; },
        // La scène en plein écran (atelier.js, appli.js) : voir retientGlissés plus haut
        retientGlissés(élément, actif) { retientGlissés(élément, actif); },

        // ---------- Dessins : voir nouveau_dessin et montre_dessin (bibliothèque.lisp) ----------
        // Les commandes d'un dessin arrivent en deux listes : nombres (un Float64Array : chaque
        // commande est un code suivi de ses nombres) et textes (couleurs, messages, polices, dans
        // l'ordre des commandes). Le dessin est gardé sous son numéro : redessine le rejoue sans
        // qu'il soit renvoyé. Chaque commande passe par la méthode du dessin immédiat.
        // zone : la clef d'une zone_défilante, où le dessin est rejoué (sur sa surface, effacée
        // d'abord) au lieu du canevas
        showDrawing(numéro, nombres, textes, zone) {
            dessins.set(numéro, { nombres, textes: Array.isArray(textes) ? textes : [] });
            this.redraw(numéro, zone);
        },
        // graphique(genre, valeurs, étiquettes, options) : un seul texte JSON (voir dessineGraphique)
        chart(texte) {
            dernièreErreur = dessineGraphique(texte);
        },
        redraw(numéro, zone) {
            dernièreErreur = '';
            const d = dessins.get(numéro);
            if (!d) return;
            if (zone !== undefined && zone !== null && String(zone) !== '') {
                const z = champs.get(String(zone).normalize('NFC'));
                if (!z || z.genre !== 'défilante') { dernièreErreur = T('montre_dessin : il n\'y a pas de zone_défilante « {0} »', zone); return; }
                // le temps de rejouer, les commandes dessinent sur la surface de la zone, à sa taille
                const sauvé = { ctx, LARGEUR, HAUTEUR, mode3D };
                ctx = z.ctx; LARGEUR = z.largeur; HAUTEUR = z.hauteur; mode3D = false;
                try {
                    ctx.setTransform(1, 0, 0, 1, 0, 0);
                    ctx.clearRect(0, 0, LARGEUR, HAUTEUR);
                    this.redraw(numéro);
                } finally { ({ ctx, LARGEUR, HAUTEUR, mode3D } = sauvé); }
                return;
            }
            const n = d.nombres, t = d.textes;
            let i = 0, k = 0;
            while (i < n.length) {
                switch (n[i++]) {
                    case 1: this.clear(); break;
                    case 2: this.background(t[k++]); break;
                    case 3: this.color(t[k++]); break;
                    case 4: this.strokeColor(t[k++]); break;
                    case 5: this.fillColor(t[k++]); break;
                    case 6: this.lineWidth(n[i++]); break;
                    case 7: this.dot(n[i], n[i + 1]); i += 2; break;
                    case 8: this.line(n[i], n[i + 1], n[i + 2], n[i + 3]); i += 4; break;
                    case 9: this.rectangle(n[i], n[i + 1], n[i + 2], n[i + 3], n[i + 4] === 1); i += 5; break;
                    case 10: this.circle(n[i], n[i + 1], n[i + 2], n[i + 3] === 1); i += 4; break;
                    case 11: this.ellipse(n[i], n[i + 1], n[i + 2], n[i + 3], n[i + 4] === 1); i += 5; break;
                    case 12: {
                        // le nombre de points, leurs coordonnées, puis plein (1) ou non (0)
                        const nb = n[i++], points = [];
                        for (let p = 0; p < nb; p++, i += 2) points.push([n[i], n[i + 1]]);
                        this.polygon(points, n[i++] === 1);
                        break;
                    }
                    case 13: this.text(n[i], n[i + 1], t[k++]); i += 2; break;
                    case 14: this.textSize(n[i++]); break;
                    case 15: this.font(t[k++]); break;
                    case 16: this.forward(n[i++]); break;
                    case 17: this.turn(n[i++]); break;
                    case 18: this.pen(n[i++] === 1); break;
                    case 19: this.goTo(n[i], n[i + 1]); i += 2; break;
                    case 20: this.setHeading(n[i++]); break;
                    case 21: this.home(); break;
                    case 22: this.showTurtle(n[i++] === 1); break;
                    // une image inconnue arrête le dessin : son erreur remonte au programme
                    case 23: this.drawImage(n[i], n[i + 1], n[i + 2]); i += 3; if (dernièreErreur) return; break;
                    case 24: this.drawImage(n[i], n[i + 1], n[i + 2], n[i + 3]); i += 4; if (dernièreErreur) return; break;
                    case 25: this.drawImage(n[i], n[i + 1], n[i + 2], n[i + 3], n[i + 4]); i += 5; if (dernièreErreur) return; break;
                    // un graphique : son texte JSON ; une erreur arrête le dessin
                    case 26: this.chart(t[k++]); if (dernièreErreur) return; break;
                    default: dernièreErreur = T('montre_dessin : commande inconnue {0}', n[i - 1]); return;
                }
            }
        },

        // ---------- Animation et événements ----------
        // animer(f, délai) : f() à chaque image de l'écran, au plus toutes les délai millisecondes
        animate(nom, délai) {
            const ms = Math.max(1, nombre(délai, 50));
            animations.push({ nom, ms, prochain: tempsProgramme() + ms });
            if (imageDemandée === null && !horloge.pause) imageDemandée = requestAnimationFrame(boucleAnimations);
            if (window.Atelier) window.Atelier.signaleAnimation(true);
        },
        // appel_dans(f, délai) : f() toutes les délai millisecondes, au rythme d'une horloge, même
        // quand l'écran n'est pas redessiné (une horloge, un compte à rebours, une sauvegarde régulière)
        callEvery(nom, délai) {
            const ms = Math.max(10, nombre(délai, 1000));
            const m = { nom, ms, prochain: tempsProgramme() + ms, id: null };
            minuteries.push(m);
            if (!horloge.pause) lanceMinuterie(m);
            if (window.Atelier) window.Atelier.signaleAnimation(true);
        },
        // heure() : [heures, minutes, secondes, millisecondes], l'heure de l'appareil (décalée
        // comme le temps du programme quand l'IA l'a mis en pause, avancé ou accéléré)
        now() {
            const d = new Date(Date.now() + tempsProgramme() - performance.now());
            return [d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds()];
        },

        // garde_éveillé(oui) : l'écran reste allumé tant que le programme tourne ; rend 1 si le navigateur le permet
        keepAwake(oui) { règleVeille('programme', !!nombre(oui, 1)); return veillePossible() ? 1 : 0; },
        // pendant un tour de l'IA de l'éditeur (atelier.js)
        veilleIA(oui) { règleVeille('ia', !!oui); },
        // ---------- L'horloge, pour les outils de l'IA (atelier.js) ----------
        // le temps du programme depuis son départ, en ms
        tempsÉcoulé() { return tempsProgramme() - horloge.début; },
        enPause() { return horloge.pause; },
        // la prochaine exécution démarre en pause, au temps 0 (capture_sequence)
        démarreEnPause() { horloge.pauseAuDépart = true; },
        pauseTemps() {
            if (horloge.pause) return;
            horloge.figé = tempsProgramme();
            horloge.pause = true;
            minuteries.forEach(arrêteMinuterie);
            if (imageDemandée !== null) { cancelAnimationFrame(imageDemandée); imageDemandée = null; }
            imagePrécédente = null;
        },
        reprendTemps() {
            if (!horloge.pause) return;
            horloge.pause = false;
            recaleHorloge(horloge.figé);
            minuteries.forEach(lanceMinuterie);
            if (bouclePrévue() && imageDemandée === null) imageDemandée = requestAnimationFrame(boucleAnimations);
        },
        vitesseTemps(f) {
            const v = tempsProgramme();
            horloge.vitesse = Math.max(0.05, Math.min(20, nombre(f, 1)));
            if (!horloge.pause) {
                recaleHorloge(v);
                minuteries.forEach(m => { arrêteMinuterie(m); lanceMinuterie(m); });
            }
        },
        // avance le temps du programme de ms, image par image (en pause : il y reste) ; s'arrête
        // plus tôt si cela prend plus de limite ms en vrai ; rend le temps réellement avancé
        async avanceTemps(ms, limite = 60000) {
            this.pauseTemps();
            const fin = horloge.figé + Math.max(0, nombre(ms)), image = 1000 / 60, départ = performance.now();
            horloge.enAvance = true;
            let n = 0;
            try {
                while (horloge.figé < fin - 1e-6) {
                    horloge.figé = Math.min(fin, horloge.figé + image);
                    uneImage(horloge.figé, image);
                    // de temps en temps, la page respire (chargements, réponses, rendu)
                    if (++n % 20 === 0) {
                        await respire();
                        if (!horloge.pause || performance.now() - départ > limite) break;
                    }
                }
            } finally { horloge.enAvance = false; }
            if (scène3D()) scène3D().rends();
            dessineTortue();
            return { images: n, réel: performance.now() - départ };
        },
        // fps, temps des fonctions d'animer (moyen, maximal), depuis la dernière lecture
        mesuresTemps(remetÀZéro) {
            const m = horloge.mesures, durée = performance.now() - m.depuis;
            const r = { appels: m.images, secondes: durée / 1000, moyenne: m.images ? m.total / m.images : 0, max: m.max };
            if (remetÀZéro) horloge.mesures = { images: 0, total: 0, max: 0, depuis: performance.now() };
            return r;
        },
        // pour une bibliothèque : f(t) à chaque image, t le temps du programme depuis son départ (ms) ;
        // phase 'avant' ou 'après' les fonctions d'animer ; décrit() : une phrase pour control_time ;
        // rend une fonction qui désabonne
        chaqueImage(f, phase = 'après', décrit = null) {
            const x = { f: (t) => f(t - horloge.début), phase, décrit };
            abonnésImage.push(x);
            if (imageDemandée === null && !horloge.pause) imageDemandée = requestAnimationFrame(boucleAnimations);
            if (window.Atelier) window.Atelier.signaleAnimation(true);
            // actif() : encore abonné (stop() et une nouvelle exécution désabonnent tout)
            return Object.assign(() => { abonnésImage = abonnésImage.filter(y => y !== x); }, { actif: () => abonnésImage.includes(x) });
        },
        // un geste simulé par l'IA (voir simule) : rend où il est arrivé (canvas, widget, keyboard)
        simule(g) { return simule(g); },
        // inspect_3d : la scène 3D montrée (voir Scène3D.inspecte), ou null
        inspecte3D(numéros) { return mode3D && scène3D() ? scène3D().inspecte(numéros) : null; },
        étatTemps() {
            return { pause: horloge.pause, vitesse: horloge.vitesse, écoulé: this.tempsÉcoulé(),
                     bibliothèques: abonnésImage.map(x => { try { return x.décrit ? x.décrit() : ''; } catch (e) { return ''; } }).filter(Boolean),
                     animations: animations.map(a => ({ fonction: a.nom, ms: a.ms })), appels: minuteries.map(m => ({ fonction: m.nom, ms: m.ms })) };
        },
        // tri_localisé(liste, langue) : les textes triés selon l'ordre d'une langue (Intl.Collator) :
        // « é » avec les « e », les majuscules avec les minuscules, le hangul dans l'ordre coréen.
        // locale : un code comme "fr", "fr-CA", "de", "ko" ; vide : la langue du programme.
        localizedSort(texte, locale) {
            const liste = JSON.parse(String(texte)).map(x => String(x));
            let code = String(locale || '').trim()
                || (typeof Langues !== 'undefined' && Langues.langue(langue).iso) || undefined;
            let ordre;
            try { ordre = new Intl.Collator(code); }
            catch (e) { ordre = new Intl.Collator(); }
            return liste.sort(ordre.compare);
        },
        onClick(nom) { gestionnaires.clic = nom; },
        onObjectClick(nom) { gestionnaires.clicObjet = nom; },

        // ---------- La 3D (voir scene3d.js et les primitives de bibliothèque.lisp) ----------
        // montre_3d(scène) : la scène, décrite en JSON par la bibliothèque, devient visible
        show3D(texteJSON) {
            dernièreErreur = '';
            if (!scène3D()) { dernièreErreur = T('la 3D n\'est pas disponible ici'); return; }
            mode3D = true;
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, LARGEUR, HAUTEUR);
            ctx.restore();
            scène3D().montre(String(texteJSON));
        },
        // une primitive appelée après montre_3d : parent est le numéro de sa scène ou de son groupe
        add3D(parent, texteJSON) { if (scène3D()) scène3D().ajoute(Math.trunc(nombre(parent)), String(texteJSON)); },
        // déplace, tourne, oriente, colore, texture, cache, montre, regarde
        change3D(genre, numéro, a, b, c) { if (scène3D()) scène3D().change(String(genre), Math.trunc(nombre(numéro)), a, b, c); },
        freeCamera() { if (scène3D()) scène3D().caméraLibre(); },
        // lighting_gauge(niveau) : l'éclairage de la 3D, de "off" à "high", ou "auto" (voir scene3d.js)
        lightingGauge(x) {
            dernièreErreur = '';
            if (scène3D()) dernièreErreur = scène3D().règleÉclairage(String(x));
        },
        onMouseMove(nom) { gestionnaires.souris = nom; },
        onDrag(nom) { gestionnaires.glisse = nom; },
        onKeyDown(nom) { gestionnaires.touche = nom; },
        // quand_relâche(f) : f(touche) au relâchement, avec le nom reçu à l'appui
        onKeyUp(nom) { gestionnaires.relâche = nom; },
        // touche_enfoncée(nom) : 1 si la touche est tenue, 0 sinon
        keyPressed(nom) {
            nom = traduit('key', String(nom).normalize('NFC'));
            for (const n of enfoncées.values()) if (n === nom) return 1;
            return 0;
        },
        // à la sortie du plein écran (voir atelier.js)
        relâcheTouches() { relâcheTout(true); },

        // ---------- La manette (voir BOUTONS_MANETTE) ; n : 1 pour la première branchée ----------
        // manette_connectée(n) : 1 si elle est branchée (et déjà vue par le navigateur)
        gamepadConnected(n) { return manette(n) ? 1 : 0; },
        // bouton_manette(nom, n) : 1 tant que le bouton est tenu, 0 sinon, -1 pour un nom inconnu
        gamepadButton(nom, n) {
            const i = BOUTONS_MANETTE.indexOf(traduit('gamepad', String(nom).normalize('NFC')).toLowerCase());
            if (i < 0) return -1;
            const g = manette(n);
            return g && enfoncé(g.buttons[i]) ? 1 : 0;
        },
        // les noms des boutons dans la langue du programme (pour le message d'un nom inconnu)
        gamepadButtonNames() { return BOUTONS_MANETTE.map(b => rend('gamepad', b)).join(', '); },
        // stick_manette(côté, n) : [x, y] entre -1 et 1 (y vers le bas, comme le canevas) ; une zone
        // morte au centre (un stick au repos rend [0, 0]), puis le reste ramené de 0 à 1 ; [] pour un
        // côté inconnu
        gamepadStick(côté, n) {
            const c = traduit('gamepad', String(côté).normalize('NFC')).toLowerCase();
            if (c !== 'left' && c !== 'right') return [];
            const g = manette(n);
            if (!g) return [0, 0];
            const k = c === 'left' ? 0 : 2;
            const x = g.axes[k] || 0, y = g.axes[k + 1] || 0;
            const r = Math.hypot(x, y);
            if (r < ZONE_MORTE) return [0, 0];
            const f = Math.min(1, (r - ZONE_MORTE) / (1 - ZONE_MORTE)) / r;
            return [Math.round(x * f * 1000) / 1000, Math.round(y * f * 1000) / 1000];
        },
        // gâchette_manette(côté, n) : de 0 (relâchée) à 1 (enfoncée), -1 pour un côté inconnu
        gamepadTrigger(côté, n) {
            const c = traduit('gamepad', String(côté).normalize('NFC')).toLowerCase();
            if (c !== 'left' && c !== 'right') return -1;
            const g = manette(n);
            const b = g && g.buttons[c === 'left' ? 6 : 7];
            return b ? Math.round(b.value * 1000) / 1000 : 0;
        },
        // quand_manette(f) : f(bouton) à chaque appui sur un bouton d'une manette
        onGamepad(nom) {
            gestionnaires.manette = nom;
            // un bouton déjà tenu quand le gestionnaire est posé ne compte pas comme un appui
            if (boucleManette === null) {
                étatsManettes.clear();
                try { for (const g of [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean)) étatsManettes.set(g.index, g.buttons.map(enfoncé)); }
                catch (e) { /* pas de manette */ }
                boucleManette = requestAnimationFrame(suisManettes);
            }
        },
        // vibre_manette(durée, force, n) : durée en millisecondes, force de 0 à 1 ; rien sans moteur
        vibrateGamepad(durée, force, n) {
            const g = manette(n);
            const v = g && g.vibrationActuator;
            if (!v || !v.playEffect) return;
            const f = Math.max(0, Math.min(1, nombre(force)));
            v.playEffect('dual-rumble', { duration: Math.max(0, nombre(durée)), strongMagnitude: f, weakMagnitude: f }).catch(() => { /* refusé */ });
        },
        stop() {
            minuteries.forEach(arrêteMinuterie);
            minuteries = [];
            animations = [];
            abonnésImage = [];
            règleVeille('programme', false);
            if (imageDemandée !== null) { cancelAnimationFrame(imageDemandée); imageDemandée = null; }
            imagePrécédente = null;
            if (window.Atelier) window.Atelier.signaleAnimation(false);
        },
        enCours() {
            return minuteries.length > 0 || animations.length > 0 || abonnésImage.length > 0 || champs.size > 0 || attenteEnCours !== null || attentes.length > 0 || appelsIA.size > 0 || nœud !== null
                || !!(gestionnaires.clic || gestionnaires.souris || gestionnaires.glisse || gestionnaires.touche || gestionnaires.relâche || gestionnaires.clicObjet || gestionnaires.manette || gestionnaires.secousse || gestionnaires.noteMidi || gestionnaires.contrôleMidi || capteurs.gps !== null);
        },
        stoppeTout(gardeSons) {
            this.arrêteCalculs();
            oublieAttentes();
            retireChamps();
            relâcheTout(false);
            this.stop();
            if (!gardeSons) this.arrêteSons();
            arrêteMédias();
            gestionnaires = { clic: null, souris: null, glisse: null, touche: null, relâche: null, clicObjet: null, manette: null, secousse: null, noteMidi: null, contrôleMidi: null };
        },

        // retire_objet(clef) : enlève un objet du canevas (rien s'il n'existe pas) ;
        // retire_objets() les enlève tous
        removeWidget(clef) {
            const o = champs.get(String(clef).normalize('NFC'));
            if (o) { o.élément.remove(); champs.delete(o.clef); }
        },
        removeWidgets() { retireChamps(); },

        // ---------- Champs de saisie ----------
        // saisie(clef, x, y, fonction) : crée le champ « clef », ou le déplace s'il existe déjà
        textField(clef, x, y, nom) {
            clef = String(clef).normalize('NFC');
            const o = objetDe(clef, 'saisie', () => {
                const e = document.createElement('input');
                e.type = 'text';
                e.className = 'saisie-canevas objet-canevas';
                e.spellcheck = false;
                e.autocomplete = 'off';
                e.setAttribute('aria-label', clef);
                e.addEventListener('keydown', (ev) => {
                    if (ev.key === 'Enter') { ev.preventDefault(); envoieChamp(clef, true); }
                    transmetTouche(ev);
                });
                // on quitte ce champ pour un autre champ de saisie
                e.addEventListener('blur', (ev) => {
                    const vers = ev.relatedTarget;
                    if (vers && vers.classList && vers.classList.contains('saisie-canevas')) envoieChamp(clef, false);
                });
                return e;
            });
            poseObjet(o, nom, x, y, largeurChamp);
        },

        // bouton(clef, x, y, texte, f) : un clic appelle f(clef, texte) ; comme pour les autres
        // objets, la fonction reçoit toujours deux valeurs
        button(clef, x, y, texte, nom) {
            clef = String(clef).normalize('NFC');
            const o = objetDe(clef, 'bouton', (o) => {
                const e = document.createElement('button');
                e.type = 'button';
                e.className = 'objet-canevas bouton-canevas';
                // le bouton rend le focus : la barre d'espace d'un jeu ne le recliquera pas
                réagitAuClic(e, () => { e.blur(); appelleBientôt(o.fonction, [chaîneLispE(o.clef), chaîneLispE(e.textContent)]); });
                return e;
            });
            o.élément.textContent = String(texte).normalize('NFC');
            poseObjet(o, nom, x, y, null);
        },

        // bouton_image(clef, x, y, image, image_appuyée, f) : un bouton qui a l'aspect d'une image
        // (numéro rendu par charge_image ou capture_image), à sa taille ; image_appuyée (ou null) est
        // montrée tant qu'on appuie, sinon le bouton s'enfonce un peu. Un clic appelle f(clef, image).
        // Une image transparente (png, svg) donne un bouton de n'importe quelle forme.
        imageButton(clef, x, y, numéro, appuyée, nom) {
            dernièreErreur = '';
            clef = String(clef).normalize('NFC');
            const inconnue = (n) => { dernièreErreur = T('bouton_image : image inconnue : {0} (utilise le numéro renvoyé par charge_image ou capture_image)', n); };
            const normale = images[numéro];
            if (!normale) { inconnue(numéro); return; }
            const enfoncée = (appuyée === null || appuyée === undefined) ? null : images[appuyée];
            if (appuyée !== null && appuyée !== undefined && !enfoncée) { inconnue(appuyée); return; }
            const o = objetDe(clef, 'bouton_image', (o) => {
                const e = document.createElement('button');
                e.type = 'button';
                e.className = 'objet-canevas bouton-image-canevas';
                const img = document.createElement('img');
                img.alt = '';
                img.draggable = false;
                e.appendChild(img);
                o.montre = (bas) => {
                    img.src = (bas && o.appuyée ? o.appuyée : o.normale).img.src;
                    e.classList.toggle('enfoncé', bas && !o.appuyée);
                };
                e.addEventListener('pointerdown', () => o.montre(true));
                ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => e.addEventListener(t, () => o.montre(false)));
                // le bouton rend le focus : la barre d'espace d'un jeu ne le recliquera pas
                réagitAuClic(e, () => { e.blur(); appelleBientôt(o.fonction, [chaîneLispE(o.clef), o.numéro]); });
                return e;
            });
            o.normale = normale;
            o.appuyée = enfoncée;
            o.numéro = numéro;
            o.montre(false);
            poseObjet(o, nom, x, y, null);
            // la largeur de l'image, en points du canevas : le bouton suit ensuite l'échelle du canevas
            const àLaTaille = () => { o.l = normale.img.naturalWidth || normale.img.width; placeChamp(o); };
            if (normale.img.complete && normale.img.naturalWidth) àLaTaille();
            else normale.img.addEventListener('load', àLaTaille, { once: true });
        },

        // case_à_cocher(clef, x, y, texte, f) : f(clef, Vrai ou Faux) à chaque changement
        checkbox(clef, x, y, texte, nom) {
            clef = String(clef).normalize('NFC');
            const o = objetDe(clef, 'case', (o) => fabriqueCoche(o, 'checkbox', () =>
                appelleBientôt(o.fonction, [chaîneLispE(o.clef), o.entrée.checked ? 'true' : 'false'])));
            o.texte.textContent = String(texte).normalize('NFC');
            o.élément.style.color = état.remplissage;
            poseObjet(o, nom, x, y, null);
        },

        // bouton_radio(clef, groupe, x, y, texte, f) : un seul bouton coché par groupe ;
        // choisir un bouton appelle f(groupe, clef)
        radioButton(clef, groupe, x, y, texte, nom) {
            clef = String(clef).normalize('NFC');
            groupe = String(groupe).normalize('NFC');
            const o = objetDe(clef, 'radio', (o) => fabriqueCoche(o, 'radio', () =>
                appelleBientôt(o.fonction, [chaîneLispE(o.groupe), chaîneLispE(o.clef)])));
            o.groupe = groupe;
            o.entrée.name = 'atelier-radio-' + groupe;
            o.texte.textContent = String(texte).normalize('NFC');
            o.élément.style.color = état.remplissage;
            poseObjet(o, nom, x, y, null);
        },

        // glissière(clef, x, y, mini, maxi, valeur, f) : f(clef, valeur) pendant qu'on la déplace ;
        // entre deux entiers, elle avance d'un en un, sinon par centièmes de l'intervalle
        slider(clef, x, y, mini, maxi, valeur, nom) {
            clef = String(clef).normalize('NFC');
            const o = objetDe(clef, 'glissière', (o) => {
                const e = document.createElement('input');
                e.type = 'range';
                e.className = 'objet-canevas glissière-canevas';
                e.setAttribute('aria-label', clef);
                e.addEventListener('input', () => appelleBientôt(o.fonction, [chaîneLispE(o.clef), String(valeurGlissière(o))]));
                return e;
            });
            const a = nombre(mini, 0), b = nombre(maxi, 100), v = nombre(valeur, a);
            // entière si les bornes et la valeur de départ sont entières : glissière(…, 0, 1, 0.5, …) ne l'est pas
            o.entiers = Number.isInteger(a) && Number.isInteger(b) && Number.isInteger(v);
            o.élément.min = a;
            o.élément.max = b;
            o.élément.step = o.entiers ? 1 : (b - a) / 100;
            o.élément.value = v;
            poseObjet(o, nom, x, y, largeurChamp);
        },

        // zone_défilante(clef, x, y, l, h, largeur, hauteur, f) : une fenêtre de l × h (en points du
        // canevas) sur une surface de dessin de largeur × hauteur, qui défile verticalement si
        // hauteur > h, horizontalement si largeur > l (molette, pavé tactile, doigt, barres). Le
        // programme y dessine avec montre_dessin(d, clef). f (facultative) : f(clef, [x, y]) au clic,
        // en coordonnées de la surface.
        scrollArea(clef, x, y, l, h, largeur, hauteur, nom) {
            dernièreErreur = '';
            clef = String(clef).normalize('NFC');
            const lv = Math.round(nombre(l, NaN)), hv = Math.round(nombre(h, NaN));
            const lc = Math.round(nombre(largeur, NaN)), hc = Math.round(nombre(hauteur, NaN));
            if (!(lv >= 1 && hv >= 1 && lc >= 1 && hc >= 1 && lc <= TAILLE_MAX && hc <= TAILLE_MAX * 4)) {
                dernièreErreur = T('zone_défilante : les tailles sont des nombres plus grands que 0 (« {0} », « {1} », « {2} », « {3} »)', l, h, largeur, hauteur);
                return;
            }
            const o = objetDe(clef, 'défilante', (o) => {
                const e = document.createElement('div');
                e.className = 'objet-canevas défilante-canevas';
                e.setAttribute('aria-label', clef);
                const c = document.createElement('canvas');
                e.appendChild(c);
                o.surface = c;
                o.ctx = c.getContext('2d');
                c.addEventListener('click', (ev) => {
                    if (!o.rappel) return;
                    const r = c.getBoundingClientRect();
                    const px = (ev.clientX - r.left) * o.largeur / r.width, py = (ev.clientY - r.top) * o.hauteur / r.height;
                    appelle(o.rappel, [chaîneLispE(clef), '(list ' + Math.round(px) + ' ' + Math.round(py) + ')']);
                });
                return e;
            });
            const c = o.surface;
            if (c.width !== lc || c.height !== hc) { c.width = lc; c.height = hc; }
            o.largeur = lc; o.hauteur = hc;
            // la surface, à l'échelle du canevas : largeur / l de la zone, hauteur / h
            c.style.width = (lc * 100 / lv) + '%';
            c.style.height = (hc * 100 / hv) + '%';
            o.élément.style.overflowX = lc > lv ? 'auto' : 'hidden';
            o.élément.style.overflowY = hc > hv ? 'auto' : 'hidden';
            o.rappel = String(nom || '') || null;
            o.h = hv;
            poseObjet(o, nom || '', x, y, lv);
        },
        // zone_texte(clef, x, y, l, h, texte) : un texte seul, en lecture seule, qui défile
        // verticalement, et horizontalement si des lignes dépassent (elles ne sont pas coupées)
        textBox(clef, x, y, l, h, texte) {
            dernièreErreur = '';
            clef = String(clef).normalize('NFC');
            const lv = Math.round(nombre(l, NaN)), hv = Math.round(nombre(h, NaN));
            if (!(lv >= 1 && hv >= 1)) { dernièreErreur = T('zone_texte : la largeur et la hauteur sont des nombres plus grands que 0 (« {0} », « {1} »)', l, h); return; }
            const o = objetDe(clef, 'texte', () => {
                const e = document.createElement('div');
                e.className = 'objet-canevas texte-défilant-canevas';
                e.setAttribute('role', 'document');
                e.setAttribute('aria-label', clef);
                e.tabIndex = 0;
                return e;
            });
            o.élément.textContent = String(texte === undefined || texte === null ? '' : texte).normalize('NFC');
            o.h = hv;
            poseObjet(o, '', x, y, lv);
        },

        // zone_édition(clef, x, y, lignes, f) : un texte sur plusieurs lignes (Entrée passe
        // à la ligne) ; f(clef, texte) quand on quitte la zone, ou avec Ctrl+Entrée
        textArea(clef, x, y, lignes, nom) {
            clef = String(clef).normalize('NFC');
            const o = objetDe(clef, 'zone', () => {
                const e = document.createElement('textarea');
                e.className = 'saisie-canevas objet-canevas édition-canevas';
                e.spellcheck = false;
                e.setAttribute('aria-label', clef);
                e.addEventListener('keydown', (ev) => {
                    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); envoieChamp(clef, true); }
                });
                e.addEventListener('blur', () => envoieChamp(clef, false));
                return e;
            });
            o.élément.rows = Math.max(1, Math.round(nombre(lignes, 4)));
            poseObjet(o, nom, x, y, largeurChamp);
        },

        // liste_déroulante(clef, x, y, éléments, f) : f(clef, choix) quand on choisit un élément
        // (les éléments arrivent en JSON : une liste de LispE imbriquée ne passe pas telle quelle)
        dropdown(clef, x, y, éléments, nom) {
            clef = String(clef).normalize('NFC');
            const o = objetDe(clef, 'déroulante', (o) => {
                const e = document.createElement('select');
                e.className = 'objet-canevas déroulante-canevas';
                e.setAttribute('aria-label', clef);
                e.addEventListener('change', () => { e.blur(); appelleBientôt(o.fonction, [chaîneLispE(o.clef), chaîneLispE(e.value)]); });
                return e;
            });
            const liste = lisJSON(éléments, []);
            o.élément.innerHTML = '';
            (Array.isArray(liste) ? liste : [liste]).forEach(v => {
                const op = document.createElement('option');
                op.textContent = op.value = String(v).normalize('NFC');
                o.élément.appendChild(op);
            });
            poseObjet(o, nom, x, y, null);
        },

        // liste_hiérarchique(clef, x, y, lignes, arbre, f) : un arbre que l'on déplie ;
        // un élément est un texte (une feuille) ou [nom, [enfants...]] (une branche).
        // Un clic sur un élément appelle f(clef, chemin), chemin étant la liste des noms
        // depuis la racine : ["Légumes", "Racines", "carotte"]
        treeView(clef, x, y, lignes, arbre, nom) {
            clef = String(clef).normalize('NFC');
            const o = objetDe(clef, 'arbre', () => {
                const e = document.createElement('div');
                e.className = 'objet-canevas arbre-canevas';
                e.setAttribute('role', 'tree');
                e.setAttribute('aria-label', clef);
                return e;
            });
            o.chemin = [];
            o.élément.innerHTML = '';
            const ajoute = (parent, éléments, chemin) => {
                (Array.isArray(éléments) ? éléments : [éléments]).forEach(él => {
                    const branche = Array.isArray(él) && él.length === 2 && !Array.isArray(él[0]) && Array.isArray(él[1]);
                    const nomÉl = String(branche ? él[0] : (Array.isArray(él) ? él.join(' ') : él)).normalize('NFC');
                    const ici = [...chemin, nomÉl];
                    const ligne = document.createElement(branche ? 'summary' : 'div');
                    ligne.className = 'arbre-élément' + (branche ? ' arbre-branche' : '');
                    ligne.textContent = nomÉl;
                    ligne.addEventListener('click', () => {
                        o.élément.querySelectorAll('.arbre-élément.choisi').forEach(x => x.classList.remove('choisi'));
                        ligne.classList.add('choisi');
                        o.chemin = ici;
                        appelleBientôt(o.fonction, [chaîneLispE(o.clef), '(list ' + ici.map(chaîneLispE).join(' ') + ')']);
                    });
                    if (branche) {
                        const d = document.createElement('details');
                        d.appendChild(ligne);
                        const enfants = document.createElement('div');
                        enfants.className = 'arbre-enfants';
                        ajoute(enfants, él[1], ici);
                        d.appendChild(enfants);
                        parent.appendChild(d);
                    } else parent.appendChild(ligne);
                });
            };
            ajoute(o.élément, lisJSON(arbre, []), []);
            o.lignes = Math.max(1, Math.round(nombre(lignes, 6)));
            poseObjet(o, nom, x, y, largeurChamp);
            o.élément.style.height = (o.lignes * 1.45 + 0.4) + 'em';
        },

        // valeur_objet(clef) : le texte d'une saisie, d'une zone ou d'un bouton, le nombre
        // d'une glissière, Vrai / Faux pour une case ou un radio, le chemin d'une liste hiérarchique
        widgetValue(clef) {
            dernièreErreur = '';
            const o = champs.get(String(clef).normalize('NFC'));
            if (!o) { dernièreErreur = T('valeur_objet : il n\'y a pas d\'objet « {0} »', clef); return ''; }
            // evaljs_j rend la valeur telle quelle à LispE : booléen, nombre, texte ou liste
            if (o.genre === 'case' || o.genre === 'radio') return o.entrée.checked;
            if (o.genre === 'glissière') return valeurGlissière(o);
            if (o.genre === 'bouton') return o.élément.textContent;
            if (o.genre === 'bouton_image') return o.numéro;
            if (o.genre === 'arbre') return o.chemin;
            // une zone défilante : la position du défilement, [x, y] en points de sa surface
            if (o.genre === 'défilante') {
                const k = o.surface.clientWidth ? o.largeur / o.surface.clientWidth : 1;
                return [Math.round(o.élément.scrollLeft * k), Math.round(o.élément.scrollTop * k)];
            }
            if (o.genre === 'texte') return o.élément.textContent;
            return o.élément.value.normalize('NFC');
        },
        genreObjet(clef) {
            const o = champs.get(String(clef).normalize('NFC'));
            return o ? o.genre : '';
        },
        // change_objet(clef, valeur) : change la valeur sans appeler la fonction de l'objet
        changeWidget(clef, valeur) {
            dernièreErreur = '';
            const o = champs.get(String(clef).normalize('NFC'));
            if (!o) { dernièreErreur = T('change_objet : il n\'y a pas d\'objet « {0} »', clef); return; }
            if (o.genre === 'case' || o.genre === 'radio') o.entrée.checked = !!valeur;
            else if (o.genre === 'glissière') o.élément.value = nombre(valeur, Number(o.élément.min));
            else if (o.genre === 'bouton') o.élément.textContent = String(valeur);
            else if (o.genre === 'texte') o.élément.textContent = String(valeur).normalize('NFC');
            else if (o.genre === 'défilante') {
                // valeur : [x, y], la position où faire défiler (en points de la surface)
                const [px, py] = lisJSON(valeur, [0, 0]);
                const k = o.largeur ? o.surface.clientWidth / o.largeur : 1;
                o.élément.scrollTo(nombre(px, 0) * k, nombre(py, 0) * k);
            }
            else if (o.genre === 'bouton_image') {
                // valeur : le numéro d'une autre image, qui devient l'aspect du bouton
                if (!images[valeur]) dernièreErreur = T('change_objet : l\'image {0} n\'existe pas', valeur);
                else { o.normale = images[valeur]; o.numéro = valeur; o.montre(false); }
            }
            else if (o.genre === 'arbre') {
                // valeur : le chemin de l'élément à choisir ; ses branches sont dépliées
                const chemin = lisJSON(valeur, []).map(v => String(v).normalize('NFC'));
                // on cherche d'abord : un chemin inconnu ne change rien
                let niveau = o.élément, trouvé = null;
                const àOuvrir = [];
                for (const n of chemin) {
                    trouvé = [...niveau.children].map(c => c.tagName === 'DETAILS' ? c.firstChild : c).find(c => c && c.textContent === n);
                    if (!trouvé) break;
                    if (trouvé.tagName === 'SUMMARY') { àOuvrir.push(trouvé.parentElement); niveau = trouvé.parentElement.lastChild; }
                }
                if (trouvé) {
                    o.élément.querySelectorAll('.arbre-élément.choisi').forEach(x => x.classList.remove('choisi'));
                    àOuvrir.forEach(d => { d.open = true; });
                    trouvé.classList.add('choisi');
                    o.chemin = chemin;
                }
                else dernièreErreur = T('change_objet : « {0} » n\'est pas dans la liste « {1} »', chemin.join(' > '), clef);
            }
            else { o.élément.value = String(valeur); o.envoyé = o.élément.value; }
        },
        // largeur_saisie(l) : la largeur des champs créés ensuite (200 au départ)
        inputWidth(l) {
            largeurChamp = Math.max(20, nombre(l, LARGEUR_CHAMP));
        },
        // active_saisie(clef) : le champ prend la main, son contenu est sélectionné
        // (ce qu'on tape le remplace) ; le champ qu'on quitte envoie sa valeur
        activateInput(clef) {
            dernièreErreur = '';
            const champ = champs.get(String(clef).normalize('NFC'));
            if (!champ) { dernièreErreur = T('active_saisie : il n\'y a pas de champ « {0} »', clef); return; }
            champ.élément.focus();
            champ.élément.select();
        },
        // saisie_active() : la clef du champ qui a la main ("" s'il n'y en a pas)
        activeInput() {
            for (const [clef, champ] of champs) if (champ.élément === document.activeElement) return clef;
            return '';
        },
        // le programme a-t-il ses propres champs de saisie ? (libworld lui laisse alors la parole)
        hasInputs() {
            for (const o of champs.values()) if (o.genre === 'saisie' || o.genre === 'zone') return true;
            return false;
        },

        // ---------- Fichiers ----------
        // ouvre_page(adresse) : un autre nom d'ouvre_onglet (la même permission) ; Pyt.openPage reste
        // pour le LispE écrit avant (une application exportée garde sa propre bibliothèque)
        openPage(adresse) { return this.openTab(adresse); },
        // écrit_fichier(nom, texte) : téléchargé dans le dossier Téléchargements,
        // ce qui fonctionne partout (en ligne, avec server.py, sur une tablette)
        writeFile(nom, texte) {
            dernièreErreur = '';
            nom = String(nom).normalize('NFC').trim();
            if (!nom || /[\\/:*?"<>|]/.test(nom) || nom.startsWith('.')) {
                dernièreErreur = T('nom de fichier invalide : « {0} » (un simple nom, sans répertoire)', nom);
                return;
            }
            if (!nom.includes('.')) nom += '.txt';
            const a = document.createElement('a');
            a.href = URL.createObjectURL(new Blob([String(texte)], { type: 'text/plain;charset=utf-8' }));
            a.download = nom;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        },
        // le message de la dernière erreur (lit_fichier, écrit_fichier, canevas...) ; '' si tout va bien
        lastError() {
            return dernièreErreur;
        },

        // liste_sons(), liste_images(), liste_données() : les noms des fichiers d'un répertoire
        // du projet, triés, tels qu'on les donne à charge_son, charge_image ou charge_données
        // (« ding.wav », ou « sons/bruits/ding.wav » dans un sous-répertoire). avecMédias : on
        // ajoute ceux des médias du site (« médias/sounds/coin.wav », « médias/images/étoile.svg »). evaljs_j en fait une liste.
        listFiles(répertoire, avecMédias) {
            // les répertoires du projet gardent leur nom français dans les chemins
            répertoire = RÉPERTOIRES_PROJET[String(répertoire).normalize('NFC')] || String(répertoire).normalize('NFC');
            const début = répertoire + '/';
            const extensions = typeof FichiersProjet !== 'undefined' && FichiersProjet.RÉPERTOIRES && FichiersProjet.RÉPERTOIRES[répertoire]
                ? FichiersProjet.RÉPERTOIRES[répertoire].extensions : null;
            const projet = (typeof FichiersProjet !== 'undefined' ? FichiersProjet.liste() : [])
                .map(f => f.chemin).filter(c => c.startsWith(début))
                .map(c => c.slice(début.length).includes('/') ? c : c.slice(début.length))
                .sort((a, b) => a.localeCompare(b, 'fr'));
            if (!avecMédias || !window.Atelier || !window.Atelier.médias) return projet;
            const bonne = (c) => !extensions || extensions.includes(c.slice(c.lastIndexOf('.') + 1).toLowerCase());
            return projet.concat(window.Atelier.médias().filter(bonne));
        },

        // importe libworld : (importlib "libworld") évalue la bibliothèque, déjà lue avant le
        // lancement, dans l'interpréteur du programme (voir js/libs.js, atelier.js et appli.js)
        importLib(nom) {
            dernièreErreur = window.Atelier && window.Atelier.importeLib ? window.Atelier.importeLib(String(nom))
                : T('importe {0} : la bibliothèque n\'est pas chargée', String(nom));
        },

        // charge_programme, sauve_programme, vérifie_code : voir atelier.js ; une application Web
        // n'a ni programmes ni transpileur (son programme est déjà traduit en LispE)
        loadProgram(nom) {
            dernièreErreur = '';
            if (!window.Atelier.chargeProgramme) { dernièreErreur = T('charge_programme n\'est pas disponible dans une application Web'); return ''; }
            const r = window.Atelier.chargeProgramme(String(nom));
            if (r.erreur) { dernièreErreur = r.erreur; return ''; }
            return r.contenu;
        },
        saveProgram(nom, code) {
            dernièreErreur = window.Atelier.sauveProgramme ? window.Atelier.sauveProgramme(String(nom), String(code))
                : T('sauve_programme n\'est pas disponible dans une application Web');
        },
        checkCode(code) {
            return window.Atelier.vérifieCode ? window.Atelier.vérifieCode(String(code)) : '';
        },
        // sauve_données(nom, texte) : écrit le fichier dans le répertoire données du projet
        saveData(nom, texte) {
            dernièreErreur = window.Atelier.sauveDonnées(String(nom), String(texte));
        },
        // charge_données(nom) : un fichier du répertoire données du projet (voir atelier.js)
        loadData(nom) {
            dernièreErreur = '';
            const r = window.Atelier.chargeDonnées(nom);
            if (r.erreur) { dernièreErreur = r.erreur; return ''; }
            return r.contenu;
        },

        // ---------- Images ----------
        // capture_image(x, y, l, h) : un rectangle du dessin devient une nouvelle image (son numéro),
        // à placer avec place_image ou à donner à bouton_image ; -1 et une erreur si le navigateur
        // interdit de lire le dessin (une image venue d'un autre site)
        captureImage(x, y, l, h) {
            dernièreErreur = '';
            x = Math.round(nombre(x)); y = Math.round(nombre(y));
            l = Math.round(nombre(l)); h = Math.round(nombre(h));
            if (!(l > 0 && h > 0)) {
                dernièreErreur = T('capture_image : la largeur et la hauteur doivent être plus grandes que 0');
                return -1;
            }
            const copie = document.createElement('canvas');
            copie.width = l;
            copie.height = h;
            let source;
            try {
                copie.getContext('2d').putImageData(dessinComplet().getContext('2d').getImageData(x, y, l, h), 0, 0);
                source = copie.toDataURL('image/png');
            } catch (e) {
                dernièreErreur = T('capture_image : le dessin contient une image venue d\'un autre site, le navigateur interdit de le copier');
                return -1;
            }
            const img = new Image();
            img.src = source;
            images.push({ img, adresse: 'capture_image', erreur: false });
            return images.length - 1;
        },
        // charge_image(adresse) : renvoie le numéro de l'image (0, 1, 2...)
        loadImage(adresse) {
            const img = new Image();
            const entrée = { img, adresse: String(adresse), erreur: false };
            const source = adresseMédia(adresse, 'images');
            images.push(entrée);
            if (!source) {
                entrée.erreur = true;
                signaleErreur(T('Erreur : l\'image « {0} » n\'est pas dans le répertoire images du projet', entrée.adresse));
                return images.length - 1;
            }
            img.onerror = () => {
                entrée.erreur = true;
                signaleErreur(T('Erreur : impossible de charger l\'image « {0} »', entrée.adresse));
            };
            img.src = source;
            return images.length - 1;
        },
        // image_svg(texte) : un dessin SVG écrit par le programme (« <svg …>…</svg> ») devient une
        // image, comme celles de charge_image (son numéro, pour place_image et bouton_image).
        // On ajoute ce que le navigateur exige et qu'un élève oublie : xmlns (sans lui, l'image ne
        // se charge pas) et une taille (width et height, sinon celles du viewBox, sinon 300 × 150,
        // la taille que le navigateur donne à un SVG qui n'en a pas). Agrandie avec place_image,
        // l'image reste nette : le navigateur redessine le SVG à la taille demandée.
        svgImage(texte) {
            dernièreErreur = '';
            let svg = String(texte).trim();
            const ouverture = /<svg\b[^>]*>/i.exec(svg);
            if (!ouverture) {
                dernièreErreur = T('image_svg : il faut un texte SVG, qui commence par <svg …> et finit par </svg>');
                return -1;
            }
            let balise = ouverture[0];
            const attribut = (nom) => { const m = new RegExp('\\s' + nom + '\\s*=\\s*(["\'])(.*?)\\1', 'i').exec(balise); return m ? m[2] : null; };
            const ajoute = (texte) => { balise = balise.replace(/^<svg\b/i, '<svg ' + texte); };
            if (attribut('xmlns') === null) ajoute('xmlns="http://www.w3.org/2000/svg"');
            // une taille en points (« 120 » ou « 120px ») ; « 50% » ou « 3em » ne donnent pas de taille
            const taille = (nom) => { const v = attribut(nom); return (v !== null && /^\s*[\d.]+(px)?\s*$/.test(v)) ? parseFloat(v) : 0; };
            let l = taille('width'), h = taille('height');
            if (!(l > 0 && h > 0)) {
                const vue = (attribut('viewBox') || '').trim().split(/[\s,]+/).map(Number);
                if (vue.length === 4 && vue[2] > 0 && vue[3] > 0) {
                    if (l > 0) h = l * vue[3] / vue[2];
                    else if (h > 0) l = h * vue[2] / vue[3];
                    else { l = vue[2]; h = vue[3]; }
                } else { l = l || 300; h = h || 150; }
                balise = balise.replace(/\s(width|height)\s*=\s*(["']).*?\2/gi, '');
                ajoute(`width="${l}" height="${h}"`);
            }
            svg = svg.slice(0, ouverture.index) + balise + svg.slice(ouverture.index + ouverture[0].length);
            const img = new Image();
            const entrée = { img, adresse: 'image_svg', erreur: false };
            images.push(entrée);
            img.onerror = () => {
                entrée.erreur = true;
                signaleErreur(T('Erreur : image_svg : le navigateur ne sait pas lire ce SVG (une balise mal fermée, un guillemet oublié ?)'));
            };
            img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
            return images.length - 1;
        },
        // place_image(numéro, x, y) ou place_image(numéro, x, y, largeur, hauteur) :
        // (x, y) est le coin en haut à gauche de l'image
        drawImage(numéro, x, y, l, h) {
            dernièreErreur = '';
            const entrée = images[numéro];
            if (!entrée) { dernièreErreur = T('place_image : image inconnue : {0} (utilise le numéro renvoyé par charge_image)', numéro); return; }
            const dessine = () => {
                const lg = (l === null || l === undefined) ? entrée.img.naturalWidth : nombre(l);
                const ht = (h === null || h === undefined) ? entrée.img.naturalHeight * (lg / (entrée.img.naturalWidth || 1)) : nombre(h);
                ctx.drawImage(entrée.img, nombre(x), nombre(y), lg, ht);
            };
            if (entrée.img.complete && entrée.img.naturalWidth > 0) {
                dessine();
            } else if (!entrée.erreur) {
                // pas encore chargée : on la dessine dès qu'elle arrive, sauf si on a effacé entre-temps
                const gén = génération;
                entrée.img.addEventListener('load', () => { if (gén === génération) dessine(); }, { once: true });
            }
        },

        // ---------- Vidéos ----------
        // Comme une image : charge_vidéo rend un numéro, et joue_vidéo la pose sur le canevas. Mais
        // une vidéo n'est pas dessinée dans le dessin : c'est un lecteur <video> posé par-dessus,
        // comme un bouton (il suit l'échelle et le plein écran du canevas, et les clics le
        // traversent) ; il joue tout seul, avec le son, sans que le programme le redessine.
        // charge_vidéo(adresse) : un fichier du répertoire vidéos du projet (son nom seul), du site
        // (médias/videos/…) ou une adresse complète (https://…) ; renvoie le numéro (0, 1, 2...)
        loadVideo(adresse) {
            const v = document.createElement('video');
            v.preload = 'auto';
            v.playsInline = true;
            v.className = 'objet-canevas vidéo-canevas';
            const entrée = { vidéo: v, adresse: String(adresse), erreur: false };
            vidéos.push(entrée);
            const source = adresseMédia(adresse, 'vidéos');
            if (!source) {
                entrée.erreur = true;
                signaleErreur(T('Erreur : la vidéo « {0} » n\'est pas dans le répertoire vidéos du projet', entrée.adresse));
                return vidéos.length - 1;
            }
            v.onerror = () => {
                entrée.erreur = true;
                signaleErreur(T('Erreur : impossible de charger la vidéo « {0} »', entrée.adresse));
            };
            v.src = source;
            return vidéos.length - 1;
        },
        // joue_vidéo(numéro, x, y) ou joue_vidéo(numéro, x, y, largeur, hauteur) : (x, y) est le coin
        // en haut à gauche ; sans largeur, la largeur de la vidéo ; sans hauteur, ses proportions.
        // Arrêtée, elle reprend où elle en était ; finie, elle recommence.
        // id : le numéro de la continuation (joue_vidéo(v, x, y, f) : f(numéro) quand la vidéo est finie),
        // -1 sans ; une nouvelle continuation remplace la précédente, arrête_vidéo l'abandonne
        playVideo(numéro, x, y, l, h, id) {
            dernièreErreur = '';
            const entrée = vidéos[numéro];
            if (!entrée) { dernièreErreur = T('joue_vidéo : vidéo inconnue : {0} (utilise le numéro renvoyé par charge_vidéo)', numéro); return; }
            const v = entrée.vidéo;
            if (entrée.fin) { entrée.fin.annule(); v.removeEventListener('ended', entrée.surFin); entrée.fin = null; }
            const fin = attendsFin(id);
            if (fin) {
                entrée.fin = fin;
                entrée.surFin = () => { if (entrée.fin === fin) entrée.fin = null; fin(numéro); };
                v.addEventListener('ended', entrée.surFin, { once: true });
            }
            const o = objetDe('\u0000vidéo ' + numéro, 'vidéo', () => v);
            o.fonction = '';
            o.x = nombre(x);
            o.y = nombre(y);
            o.l = (l === null || l === undefined) ? null : nombre(l);
            o.h = (h === null || h === undefined) ? null : nombre(h);
            o.police = état.police;
            o.taille = état.taille;
            // sans largeur : celle de la vidéo, en points du canevas, quand on la connaît
            const àLaTaille = () => { if (o.l === null) o.l = v.videoWidth || 320; placeChamp(o); };
            if (v.readyState >= 1) àLaTaille();
            else { placeChamp(o); v.addEventListener('loadedmetadata', àLaTaille, { once: true }); }
            if (v.ended) v.currentTime = 0;
            const p = v.play();
            // sans un geste de l'utilisateur, le navigateur peut refuser le son : la vidéo joue sans
            if (p && p.catch) p.catch((e) => {
                if (!e || e.name !== 'NotAllowedError' || v.muted) return;
                v.muted = true;
                v.play().catch(() => {});
                signaleErreur(T('joue_vidéo : le navigateur refuse le son avant un clic : la vidéo « {0} » joue sans le son', entrée.adresse));
            });
            if (window.Atelier) window.Atelier.signaleAnimation(true);
        },
        // arrête_vidéo(numéro) : la vidéo s'arrête et quitte le canevas (joue_vidéo la reprend)
        stopVideo(numéro) {
            dernièreErreur = '';
            const entrée = vidéos[numéro];
            if (!entrée) { dernièreErreur = T('arrête_vidéo : vidéo inconnue : {0} (utilise le numéro renvoyé par charge_vidéo)', numéro); return; }
            entrée.vidéo.pause();
            if (entrée.fin) { entrée.fin.annule(); entrée.vidéo.removeEventListener('ended', entrée.surFin); entrée.fin = null; }
            const clef = '\u0000vidéo ' + numéro, o = champs.get(clef);
            if (o) { o.élément.remove(); champs.delete(clef); }
            if (window.Atelier) window.Atelier.signaleAnimation(true);
        },
        // le lecteur <video> d'une vidéo (pour une bibliothèque qui la mène, librobot : replay_video), ou null
        videoElement(numéro) {
            const entrée = vidéos[numéro];
            return entrée ? entrée.vidéo : null;
        },
        // vidéo_finie(numéro) : 1 quand la vidéo est allée jusqu'au bout
        videoEnded(numéro) {
            const entrée = vidéos[numéro];
            return entrée && entrée.vidéo.ended ? 1 : 0;
        },

        // ---------- La webcam (voir médias) ----------
        // ouvre_webcam(f, côté) : id, la continuation de f ; face : "user" (caméra avant, montrée en
        // miroir) ou "environment" (arrière). f(Vrai) quand l'image arrive, f(Faux) sinon.
        openWebcam(id, face) {
            const fin = attendsFin(id);
            const répond = (v) => { if (fin) fin(v); };
            if (!pageSûre()) { signaleErreur(T('ouvre_webcam : la webcam ne marche que sur une page sûre (https, ou localhost)')); répond(false); return; }
            face = String(face) === 'environment' ? 'environment' : 'user';
            médias.ouverture = true;
            navigator.mediaDevices.getUserMedia({ video: { facingMode: face }, audio: false }).then(flux => {
                fermeWebcam();
                médias.ouverture = true;      // (fermeWebcam l'a baissé : l'image n'est pas encore arrivée)
                const v = document.createElement('video');
                v.playsInline = true; v.muted = true; v.autoplay = true;
                v.className = 'objet-canevas vidéo-canevas';
                v.srcObject = flux;
                médias.webcam = flux; médias.vidéo = v; médias.miroir = face === 'user';
                const prête = () => { médias.ouverture = false; répond(true); };
                if (v.readyState >= 2) prête(); else v.addEventListener('loadeddata', prête, { once: true });
                v.play().catch(() => { /* muette : le navigateur la laisse jouer */ });
            }).catch(e => { médias.ouverture = false; signaleErreur(raisonRefus(T('ouvre_webcam'), e)); répond(false); });
        },
        // montre_webcam(x, y, l, h) : l'image en direct posée sur le canevas, comme une vidéo
        showWebcam(x, y, l, h) {
            dernièreErreur = '';
            const v = médias.vidéo;
            if (!v) { dernièreErreur = T('montre_webcam : ouvre d\'abord la webcam avec ouvre_webcam(f), et attends f(Vrai)'); return; }
            v.style.transform = médias.miroir ? 'scaleX(-1)' : '';
            const o = objetDe('\u0000webcam', 'vidéo', () => v);
            o.fonction = '';
            o.x = nombre(x); o.y = nombre(y);
            o.l = (l === null || l === undefined) ? (v.videoWidth || 320) : nombre(l);
            o.h = (h === null || h === undefined) ? null : nombre(h);
            o.police = état.police; o.taille = état.taille;
            placeChamp(o);
            if (window.Atelier) window.Atelier.signaleAnimation(true);
        },
        // cache_webcam() : l'image quitte le canevas ; la caméra reste allumée
        hideWebcam() {
            const o = champs.get('\u0000webcam');
            if (o) { o.élément.remove(); champs.delete('\u0000webcam'); }
        },
        // photo_webcam() : une image de la caméra (comme vue à l'écran : en miroir pour l'avant),
        // rendue comme un numéro de charge_image ; -1 et une erreur sans webcam
        webcamPhoto() {
            dernièreErreur = '';
            const v = médias.vidéo;
            if (!v || !(v.videoWidth > 0)) { dernièreErreur = T('photo_webcam : la webcam n\'est pas ouverte, ou pas encore prête (attends f(Vrai) de ouvre_webcam)'); return -1; }
            const c = document.createElement('canvas');
            c.width = v.videoWidth; c.height = v.videoHeight;
            const g = c.getContext('2d');
            if (médias.miroir) { g.translate(c.width, 0); g.scale(-1, 1); }
            g.drawImage(v, 0, 0);
            // un canevas sert d'image : place_image, pixels et appel_ia le lisent comme une image chargée
            c.complete = true; c.naturalWidth = c.width; c.naturalHeight = c.height;
            images.push({ img: c, adresse: 'photo_webcam', erreur: false, retournée: médias.miroir });
            return images.length - 1;
        },
        closeWebcam() { fermeWebcam(); },

        // ---------- Le micro ----------
        // ouvre_micro(f) : f(Vrai) quand le micro écoute ; le son va dans un analyseur (jamais aux
        // haut-parleurs : pas d'écho)
        openMicrophone(id) {
            const fin = attendsFin(id);
            const répond = (v) => { if (fin) fin(v); };
            if (!pageSûre()) { signaleErreur(T('ouvre_micro : le micro ne marche que sur une page sûre (https, ou localhost)')); répond(false); return; }
            navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).then(flux => {
                fermeMicro();
                const ctx = contexteAudio();
                if (!ctx) { coupe(flux); signaleErreur(T('ouvre_micro : ce navigateur n\'a pas Web Audio')); répond(false); return; }
                réveilleAudio();
                const a = ctx.createAnalyser();
                a.fftSize = 2048;
                const source = ctx.createMediaStreamSource(flux);
                source.connect(a);
                médias.micro = flux; médias.source = source; médias.analyseur = a;
                répond(true);
            }).catch(e => { signaleErreur(raisonRefus(T('ouvre_micro'), e)); répond(false); });
        },
        // niveau_micro() : le volume, de 0 (silence) à 1 (très fort) ; 0 sans micro
        microphoneLevel() {
            const t = échantillonsMicro();
            if (!t) return 0;
            let somme = 0;
            for (let i = 0; i < t.length; i++) somme += t[i] * t[i];
            const rms = Math.sqrt(somme / t.length);
            return Math.round(Math.min(1, rms * 4) * 1000) / 1000;
        },
        // note_micro() : la fréquence dominante, en hertz (de 60 à 1000), par autocorrélation ; 0 dans
        // le silence ou quand le son n'a pas de note (un souffle, un bruit)
        microphonePitch() {
            const t = échantillonsMicro();
            if (!t) return 0;
            const n = t.length;
            let somme = 0;
            for (let i = 0; i < n; i++) somme += t[i] * t[i];
            if (Math.sqrt(somme / n) < 0.01) return 0;
            const fe = médias.analyseur.context.sampleRate;
            const min = Math.floor(fe / 1000), max = Math.min(Math.floor(fe / 60), n >> 1);
            let meilleur = -1, valeur = 0;
            const corrélation = (k) => { let c = 0; for (let i = 0; i < n - k; i++) c += t[i] * t[i + k]; return c / (n - k); };
            const zéro = corrélation(0);
            for (let k = min; k <= max; k++) {
                const c = corrélation(k);
                if (c > valeur) { valeur = c; meilleur = k; }
            }
            if (meilleur < 0 || valeur < 0.3 * zéro) return 0;
            // affinage entre deux échantillons (parabole)
            const a = corrélation(meilleur - 1), b = valeur, c = corrélation(meilleur + 1);
            const d = (a - 2 * b + c) ? 0.5 * (a - c) / (a - 2 * b + c) : 0;
            return Math.round(fe / (meilleur + d) * 10) / 10;
        },
        // enregistre_micro(durée, f) : enregistre pendant durée millisecondes ; f(son) reçoit un numéro de
        // son, pour joue_son (ou -1 si l'enregistrement a échoué)
        recordMicrophone(durée, id) {
            const fin = attendsFin(id);
            const répond = (v) => { if (fin) fin(v); };
            if (!médias.micro) { signaleErreur(T('enregistre_micro : ouvre d\'abord le micro avec ouvre_micro(f), et attends f(Vrai)')); répond(-1); return; }
            if (typeof MediaRecorder === 'undefined') { signaleErreur(T('enregistre_micro : ce navigateur ne sait pas enregistrer')); répond(-1); return; }
            const morceaux = [];
            let r;
            try { r = new MediaRecorder(médias.micro); } catch (e) { signaleErreur(T('enregistre_micro : {0}', e.message)); répond(-1); return; }
            médias.enregistreurs.add(r);
            r.ondataavailable = (ev) => { if (ev.data && ev.data.size) morceaux.push(ev.data); };
            r.onstop = () => {
                médias.enregistreurs.delete(r);
                const ctx = contexteAudio();
                new Blob(morceaux, { type: r.mimeType }).arrayBuffer()
                    .then(octets => ctx.decodeAudioData(octets))
                    .then(tampon => { sons.push({ nom: 'enregistre_micro', tampon, élément: null }); répond(sons.length - 1); })
                    .catch(e => { signaleErreur(T('enregistre_micro : l\'enregistrement ne se lit pas ({0})', (e && e.message) || '')); répond(-1); });
            };
            r.start();
            setTimeout(() => { if (r.state !== 'inactive') r.stop(); }, Math.max(100, nombre(durée, 1000)));
        },
        closeMicrophone() { fermeMicro(); },

        // ---------- Les capteurs du téléphone (voir capteurs) ----------
        // ouvre_capteurs(f) : f(Vrai) quand l'orientation ou le mouvement arrivent, f(Faux) sinon
        openSensors(id) {
            const fin = attendsFin(id);
            let rendu = false;
            const répond = (v) => { if (rendu) return; rendu = true; if (fin) fin(v); };
            if (typeof DeviceOrientationEvent === 'undefined' && typeof DeviceMotionEvent === 'undefined') {
                signaleErreur(T('ouvre_capteurs : cet appareil n\'a pas de capteur d\'orientation'));
                répond(false); return;
            }
            const installe = () => {
                if (!capteurs.actifs) {
                    window.addEventListener('deviceorientation', surOrientation);
                    window.addEventListener('devicemotion', surMouvement);
                    capteurs.actifs = true;
                }
                if (capteurs.reçu) { répond(true); return; }
                // un ordinateur sans capteur n'envoie rien : on attend une seconde au plus
                const début = performance.now();
                const guette = () => {
                    if (capteurs.reçu) répond(true);
                    else if (performance.now() - début > 1000) { signaleErreur(T('ouvre_capteurs : cet appareil n\'a pas de capteur d\'orientation')); répond(false); }
                    else setTimeout(guette, 50);
                };
                guette();
            };
            const demande = [DeviceOrientationEvent, typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent : null]
                .filter(E => E && typeof E.requestPermission === 'function');
            if (!demande.length) { installe(); return; }
            // iPhone : la demande n'est acceptée que pendant un clic
            Promise.all(demande.map(E => E.requestPermission())).then(réponses => {
                if (réponses.every(r => r === 'granted')) installe();
                else { signaleErreur(T('ouvre_capteurs : l\'accès aux capteurs a été refusé')); répond(false); }
            }).catch(() => {
                signaleErreur(T('ouvre_capteurs : sur iPhone, appelle-la depuis un clic (un bouton du canevas), puis autorise l\'accès'));
                répond(false);
            });
        },
        // inclinaison() : [x, y] en degrés (-90 à 90), dans le sens de l'écran : x > 0 penché à
        // droite, y > 0 penché vers soi (le haut de l'écran qui se relève)
        deviceTilt() {
            const b = capteurs.beta, g = capteurs.gamma;
            let x = g, y = b;
            const a = angleÉcran();
            if (a === 90) { x = b; y = -g; }
            else if (a === 270) { x = -b; y = g; }
            else if (a === 180) { x = -g; y = -b; }
            const borne = (v) => Math.round(Math.max(-90, Math.min(90, v)) * 10) / 10;
            return [borne(x), borne(y)];
        },
        // boussole() : le cap, de 0 à 360 (0 : le nord) ; -1 si l'appareil ne le donne pas
        compassHeading() { return capteurs.cap < 0 ? -1 : Math.round(capteurs.cap * 10) / 10; },
        // accélération() : [x, y, z] en m/s², sans la pesanteur
        deviceAcceleration() { return capteurs.acc.map(v => Math.round(v * 100) / 100); },
        // quand_secoue(f) : f() quand on secoue l'appareil (ouvre_capteurs d'abord)
        onShake(nom) { gestionnaires.secousse = nom; },

        // ---------- Le GPS ----------
        // position_gps(f) : f([latitude, longitude, précision en mètres]) ; f([]) en cas de refus
        gpsPosition(id) {
            const fin = attendsFin(id);
            const répond = (v) => { if (fin) fin(v); };
            if (!navigator.geolocation) { signaleErreur(T('GPS : ce navigateur ne donne pas la position')); répond([]); return; }
            navigator.geolocation.getCurrentPosition(p => répond(nombreGPS(p)),
                e => { signaleErreur(raisonGPS(e)); répond([]); },
                { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
        },
        // suis_position_gps(f) : f([lat, lon, précision]) à chaque déplacement, jusqu'à arrête_gps() ou ■ Arrêter
        followGps(nom) {
            if (!navigator.geolocation) { signaleErreur(T('GPS : ce navigateur ne donne pas la position')); return; }
            if (capteurs.gps !== null) navigator.geolocation.clearWatch(capteurs.gps);
            nom = String(nom);
            capteurs.gps = navigator.geolocation.watchPosition(p => {
                const [la, lo, pr] = nombreGPS(p);
                appelle(nom, ['(list ' + la + ' ' + lo + ' ' + pr + ')']);
            }, e => { signaleErreur(raisonGPS(e)); }, { enableHighAccuracy: true, maximumAge: 2000 });
        },
        stopGps() {
            if (capteurs.gps !== null && navigator.geolocation) navigator.geolocation.clearWatch(capteurs.gps);
            capteurs.gps = null;
        },

        // ---------- Le MIDI (voir midi) ----------
        // ouvre_midi(f) : f(Vrai) quand l'accès est accordé (même sans appareil branché), f(Faux) sinon
        openMidi(id) {
            const fin = attendsFin(id);
            const répond = (v) => { if (fin) fin(v); };
            if (!navigator.requestMIDIAccess) {
                signaleErreur(T('ouvre_midi : ce navigateur n\'a pas le MIDI (Safari ne l\'a pas : essaie Chrome, Edge ou Firefox)'));
                répond(false); return;
            }
            if (midi.accès) { brancheMidi(midi.accès); répond(true); return; }
            navigator.requestMIDIAccess({ sysex: false }).then(a => {
                midi.accès = a;
                brancheMidi(a);
                a.onstatechange = () => brancheMidi(a);
                répond(true);
            }).catch(() => { signaleErreur(T('ouvre_midi : l\'accès au MIDI a été refusé (autorise-le pour ce site, puis recommence)')); répond(false); });
        },
        // appareils_midi() : les noms des appareils branchés (entrées), en JSON
        midiDevices() {
            const noms = [];
            if (midi.accès) midi.accès.inputs.forEach(e => noms.push(String(e.name || e.id)));
            return JSON.stringify(noms);
        },
        // note_midi_enfoncée(note) : 1 tant que la touche est tenue
        midiNoteHeld(note) { return midi.enfoncées.has(Math.trunc(nombre(note))) ? 1 : 0; },
        onMidiNote(nom) { gestionnaires.noteMidi = nom; },
        onMidiControl(nom) { gestionnaires.contrôleMidi = nom; },
        // envoie_note_midi(note, force, durée) : la note part vers les synthétiseurs MIDI branchés (sorties)
        sendMidiNote(note, force, durée) {
            const n = Math.max(0, Math.min(127, Math.trunc(nombre(note))));
            const v = Math.max(1, Math.min(127, Math.trunc(nombre(force, 100))));
            const sorties = midi.accès ? [...midi.accès.outputs.values()] : [];
            if (!sorties.length) {
                if (!midi.sansSortie) signaleErreur(midi.accès ? T('envoie_note_midi : aucun synthétiseur MIDI branché') : T('envoie_note_midi : ouvre d\'abord le MIDI avec ouvre_midi(f)'));
                midi.sansSortie = true;
                return;
            }
            const t = performance.now();
            sorties.forEach(o => {
                try { o.send([0x90, n, v]); o.send([0x80, n, 0], t + Math.max(10, nombre(durée, 500))); } catch (e) { /* sortie fermée */ }
            });
        },
        // joue_note(note, durée) : un petit synthétiseur (Web Audio) : la note (60 : le do du milieu,
        // 69 : le la à 440 Hz) pendant durée millisecondes, avec une attaque et une extinction douces
        playNote(note, durée) {
            if (horloge.enAvance) return;           // le temps avance d'un coup (avanceTemps) : en silence
            const ctx = contexteAudio();
            if (!ctx) return;
            réveilleAudio();
            const n = Math.max(0, Math.min(127, nombre(note)));
            const f = 440 * Math.pow(2, (n - 69) / 12);
            const d = Math.max(0.05, nombre(durée, 500) / 1000);
            const t = ctx.currentTime;
            const volume = ctx.createGain();
            volume.gain.setValueAtTime(0, t);
            volume.gain.linearRampToValueAtTime(0.22, t + 0.01);
            volume.gain.exponentialRampToValueAtTime(0.08, t + Math.min(d, 0.3));
            volume.gain.setValueAtTime(0.08, t + d);
            volume.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.35);
            volume.connect(ctx.destination);
            [['triangle', 1, 1], ['sine', 2, 0.35], ['sine', 3, 0.12]].forEach(([forme, k, part]) => {
                const o = ctx.createOscillator(), g = ctx.createGain();
                o.type = forme;
                o.frequency.value = f * k;
                g.gain.value = part;
                o.connect(g); g.connect(volume);
                o.start(t);
                o.stop(t + d + 0.4);
                sourcesActives.push(o);
                o.onended = () => { sourcesActives = sourcesActives.filter(x => x !== o); };
            });
        },

        // ---------- La parole ----------
        // écoute_parole(f) : une phrase, reconnue par le navigateur (Web Speech API, comme la dictée de
        // l'éditeur) ; f(texte) reçoit ce qui a été dit, "" si rien n'a été compris. Une écoute à la fois.
        listenSpeech(id) {
            const fin = attendsFin(id);
            let rendu = false;
            const répond = (v) => { if (rendu) return; rendu = true; if (fin) fin(v); };
            const R = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (!R) { signaleErreur(T('écoute_parole : ce navigateur ne reconnaît pas la parole (essaie Chrome, Edge ou Safari)')); répond(''); return; }
            if (médias.parole) { try { médias.parole.onend = null; médias.parole.abort(); } catch (e) { /* rien */ } }
            const r = new R();
            const iso = (typeof Langues !== 'undefined' && Langues.langue(langue).iso) || 'en';
            r.lang = { fr: 'fr-FR', en: 'en-US', ko: 'ko-KR' }[iso] || iso;
            r.continuous = false;
            r.interimResults = true;
            let provisoire = '';
            r.onresult = (ev) => {
                provisoire = '';
                for (let i = ev.resultIndex; i < ev.results.length; i++) {
                    const t = ev.results[i][0].transcript;
                    if (ev.results[i].isFinal) { répond(t.trim().normalize('NFC')); try { r.stop(); } catch (e) { /* rien */ } return; }
                    provisoire += t;
                }
            };
            r.onerror = (ev) => {
                if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') signaleErreur(T('écoute_parole : le navigateur n\'a pas le droit d\'utiliser le micro (autorise-le pour ce site, puis recommence)'));
                else if (ev.error === 'network') signaleErreur(T('écoute_parole : la reconnaissance de la parole a besoin d\'Internet dans ce navigateur'));
            };
            // un navigateur sans service de reconnaissance peut ne jamais finir : 15 s au plus
            const limite = setTimeout(() => { try { r.abort(); } catch (e) { /* rien */ } if (médias.parole === r) médias.parole = null; répond(provisoire.trim().normalize('NFC')); }, 15000);
            r.onend = () => { clearTimeout(limite); if (médias.parole === r) médias.parole = null; répond(provisoire.trim().normalize('NFC')); };
            médias.parole = r;
            try { r.start(); } catch (e) { médias.parole = null; signaleErreur(T('écoute_parole : {0}', e.message)); répond(''); }
        },

        // ---------- Sons ----------
        // Les sons passent par l'API Web Audio : chaque son est décodé une fois en mémoire,
        // puis joué sans délai (un lecteur <audio> met plusieurs dizaines de millisecondes
        // à démarrer). Si le décodage est impossible (son d'un autre site sans autorisation,
        // format inconnu), on se replie sur un lecteur <audio>.
        // charge_son(adresse) : renvoie le numéro du son (0, 1, 2...)
        loadSound(adresse) {
            const nom = adresseMédia(adresse, 'sons');
            const entrée = { nom: String(adresse), tampon: null, élément: null };
            if (!nom) {
                entrée.introuvable = true;
                signaleErreur(T('Erreur : le son « {0} » n\'est pas dans le répertoire sons du projet', adresse));
                sons.push(entrée);
                return sons.length - 1;
            }
            const créeÉlément = () => {
                const élément = new Audio();
                élément.preload = 'auto';
                élément.onerror = () => {
                    entrée.introuvable = true;
                    signaleErreur(T('Erreur : impossible de charger le son « {0} »', entrée.nom));
                };
                élément.src = nom;
                entrée.élément = élément;
            };
            const ctx = contexteAudio();
            if (sonsDécodés.has(nom)) {
                entrée.tampon = sonsDécodés.get(nom);       // décodé avant l'exécution : prêt à jouer
            } else if (!ctx) {
                créeÉlément();
            } else {
                entrée.prêt = téléchargeAvecReprise(nom)
                    .then(r => r.arrayBuffer())
                    .then(données => ctx.decodeAudioData(données))
                    .then(tampon => { entrée.tampon = tampon; sonsDécodés.set(nom, tampon); })
                    .catch(() => créeÉlément());
            }
            sons.push(entrée);
            return sons.length - 1;
        },
        // Avant l'exécution : décode les sons que le programme va charger (noms : les
        // arguments des charge_son("…") de son code). Renvoie une promesse, ou null s'il n'y a
        // rien à attendre ; on n'attend jamais plus de délai ms (réseau lent).
        préchargeSons(noms, délai = 3000) {
            const ctx = contexteAudio();
            if (!ctx) return null;
            // appelé pendant le clic sur « Exécuter » : le navigateur autorise alors le son
            réveilleAudio();
            const àDécoder = [...new Set(noms.map(n => adresseMédia(n, 'sons')).filter(a => a && !sonsDécodés.has(a)))];
            if (!àDécoder.length) return null;
            const tous = Promise.all(àDécoder.map(a => téléchargeAvecReprise(a)
                .then(r => r.arrayBuffer())
                .then(données => ctx.decodeAudioData(données))
                .then(tampon => { sonsDécodés.set(a, tampon); })
                .catch(() => { /* charge_son signalera l'erreur, ou passera par un lecteur <audio> */ })));
            return Promise.race([tous, new Promise(fin => setTimeout(fin, délai))]);
        },
        // joue_son(numéro) : les sons peuvent se superposer (accords, notes répétées)
        // joue_son(numéro) ; joue_son(numéro, f) : f(numéro) quand le son est fini (id : le numéro de la
        // continuation, -1 sans ; voir attendsFin)
        playSound(numéro, id) {
            const entrée = sons[numéro];
            if (!entrée) throw new Error(T('Son inconnu : {0} (utilise le numéro renvoyé par charge_son)', numéro));
            // le temps avance d'un coup (avanceTemps) : en silence, et la suite est appelée tout de suite
            if (horloge.enAvance) { const fin = attendsFin(id); if (fin) setTimeout(() => fin(numéro), 0); return; }
            const ctx = contexteAudio();
            if (entrée.tampon && ctx) {
                réveilleAudio();
                const fin = attendsFin(id);
                const source = ctx.createBufferSource();
                source.buffer = entrée.tampon;
                source.connect(ctx.destination);
                source.onended = () => { sourcesActives = sourcesActives.filter(s => s !== source); if (fin) fin(numéro); };
                sourcesActives.push(source);
                source.start();
            } else if (entrée.élément) {
                const son = entrée.élément;
                let lecture = son;
                if (!son.paused && !son.ended) lecture = son.cloneNode(true);
                else son.currentTime = 0;
                enLecture.push(lecture);
                const fin = attendsFin(id);
                lecture.onended = () => { enLecture = enLecture.filter(x => x !== lecture); if (fin) fin(numéro); };
                const promesse = lecture.play();
                // (un fichier introuvable a déjà été signalé au chargement)
                if (promesse && promesse.catch) promesse.catch(e => {
                    if (fin) fin.annule();
                    if (!entrée.introuvable) signaleErreur(T('Erreur : le son ne peut pas être joué ({0})', e.message));
                });
            } else if (entrée.prêt) {
                // pas encore décodé (on vient juste de le charger) : il joue dès qu'il est prêt
                entrée.prêt.then(() => this.playSound(numéro, id));
            }
        },
        // pour les bibliothèques (libsound) : le contexte Web Audio de l'Atelier, réveillé, et le son
        // décodé d'un numéro rendu par charge_son (une promesse : null s'il ne peut pas être décodé)
        audioContext() { const ctx = contexteAudio(); réveilleAudio(); return ctx; },
        soundBuffer(numéro) {
            const entrée = sons[numéro];
            if (!entrée) return Promise.resolve(null);
            if (entrée.tampon) return Promise.resolve(entrée.tampon);
            return (entrée.prêt || Promise.resolve()).then(() => entrée.tampon || null);
        },
        // pour les bibliothèques (libvision) : ce qu'il y a à analyser. src : "webcam" (l'image en direct
        // d'ouvre_webcam) ou un numéro d'image (charge_image, photo_webcam…). Rend { élément, largeur,
        // hauteur, miroir (l'avant : montré en miroir), place (où montre_webcam la pose : x, y, l, h), webcam }
        // ou null (pas de webcam prête, image inconnue ou pas encore chargée)
        visionSource(src) {
            if (String(src) === 'webcam') {
                const v = médias.vidéo;
                // en train de s'ouvrir (ouvre_webcam n'a pas encore appelé f) : pas encore d'image
                if (!v || !(v.videoWidth > 0)) return médias.ouverture ? { pasPrête: true } : null;
                const o = champs.get('\u0000webcam');
                const place = o ? { x: o.x, y: o.y, l: o.l, h: o.h === null || o.h === undefined ? o.l * v.videoHeight / v.videoWidth : o.h } : null;
                return { élément: v, largeur: v.videoWidth, hauteur: v.videoHeight, miroir: médias.miroir, place, webcam: true };
            }
            // une vidéo (video_source(v) de libvision : "video:3") : son image du moment, et sa place sur le canevas
            const mv = /^video:(\d+)$/.exec(String(src));
            if (mv) {
                const entrée = vidéos[Number(mv[1])];
                if (!entrée || entrée.erreur) return null;
                const v = entrée.vidéo;
                if (!(v.videoWidth > 0) || v.readyState < 2) return { pasPrête: true };
                const o = champs.get('\u0000vidéo ' + mv[1]);
                const place = o && o.l !== null ? { x: o.x, y: o.y, l: o.l, h: o.h === null || o.h === undefined ? o.l * v.videoHeight / v.videoWidth : o.h } : null;
                return { élément: v, largeur: v.videoWidth, hauteur: v.videoHeight, miroir: false, place, webcam: false, vidéo: true };
            }
            const e = images[Number(src)];
            if (!e || !e.img || e.erreur) return null;
            const l = e.img.naturalWidth || e.img.width, h = e.img.naturalHeight || e.img.height;
            if (!(l > 0)) return null;
            return { élément: e.img, largeur: l, hauteur: h, miroir: false, place: null, webcam: false, retournée: !!e.retournée };
        },
        // un canevas devient une image du programme (comme photo_webcam) : son numéro
        addImage(c, adresse) {
            c.complete = true; c.naturalWidth = c.width; c.naturalHeight = c.height;
            images.push({ img: c, adresse: String(adresse || 'image'), erreur: false });
            return images.length - 1;
        },
        // pour les bibliothèques (libmap, libmath, libmusic, libgraph) : un élément HTML posé sur le canevas, comme
        // un bouton (en coordonnées du canevas ; h : la hauteur), retiré à l'exécution suivante ; fabrique() le crée
        // la première fois ; rend l'élément
        overlayElement(clef, fabrique, x, y, l, h) {
            const o = objetDe('\u0000lib:' + clef, 'calque', () => { const e = fabrique(); e.classList.add('objet-canevas'); return e; });
            o.fonction = '';
            o.x = nombre(x); o.y = nombre(y); o.l = nombre(l) || LARGEUR; o.h = nombre(h) || HAUTEUR;
            o.police = état.police; o.taille = état.taille;
            placeChamp(o);
            if (window.Atelier) window.Atelier.signaleAnimation(true);
            return o.élément;
        },
        removeOverlay(clef) {
            const o = champs.get('\u0000lib:' + clef);
            if (o) { o.élément.remove(); champs.delete('\u0000lib:' + clef); }
        },
        // le contexte 2D du canevas, pour dessiner (libvision : draw_hands…), et sa taille
        canvasContext() { return ctx; },
        canvasSize() { return [LARGEUR, HAUTEUR]; },
        arrêteSons() {
            sourcesActives.forEach(s => { try { s.stop(); } catch (e) { /* déjà fini */ } });
            sourcesActives = [];
            enLecture.forEach(x => { try { x.pause(); } catch (e) { /* rien */ } });
            enLecture = [];
        },

        // Image PNG du dessin (impossible si une image vient d'un autre site sans autorisation)
        image() { return dessinComplet().toDataURL('image/png'); },
        // la même, avec les objets du canevas (boutons, champs…) : bouton Image, capture_canvas
        imageWithWidgets() { return dessinAvecObjets().toDataURL('image/png'); }
    };
})();

window.Pyt = Pyt;
