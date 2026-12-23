// =====================================================================
// La 3D de l'Atelier, avec three.js (docs/vendor/three, licence MIT).
//
// Le programme décrit une scène avec les primitives de la bibliothèque (nouvelle_scène,
// cube, sphère, groupe, lumière, caméra...) : chaque primitive ajoute un dictionnaire à
// la liste cachée de la scène. montre_3d(scène) l'envoie ici d'un coup (Pyt.montre3D) :
// la scène est construite, puis three.js la redessine tout seul, à chaque image du
// navigateur, avec son z-buffer. Ensuite, déplace, tourne, colore... (Pyt.change3D) agissent
// sur les objets par leur numéro ; animer() sert à la logique, comme en 2D.
//
// La couche 3D est un canevas posé SOUS le canevas 2D, qui devient transparent : un texte
// écrit en 2D (un score) reste au-dessus de la scène. Les événements arrivent sur la couche
// du haut (celle de la tortue) : les contrôles de caméra (caméra_libre) l'écoutent.
//
// three.js n'est chargé qu'à la première scène (import dynamique) : un programme 2D ne le
// télécharge pas. Ce qui arrive avant la fin du chargement attend son tour (enAttente).
//
// L'éclairage (lighting_gauge) : de 0 (« off », la lumière d'origine) à 3 (« high » : ombres fines,
// occlusion ambiante GTAO), ou « auto » (3 sur un ordinateur, 1 sur un téléphone ou une tablette,
// puis un cran de moins tant que l'image saccade). Par défaut 0 ; libworld demande « auto ».
// Les modules du post-traitement ne sont chargés qu'au niveau 3.
// =====================================================================

const Scène3D = (function () {
    let THREE = null, OrbitControls = null, Arbres = null, chargement = null;
    let options = null;           // { cadre, élémentÉvénements, couleurCSS, image(numéro), largeur(), hauteur() }
    let rendu = null, scène = null, caméra = null, contrôles = null, couche = null;
    let cible = null;             // le point que regarde la caméra
    let objets = new Map();       // numéro -> Object3D
    let textures = new Map();     // numéro d'image -> THREE.Texture : une image n'est envoyée qu'une fois à la carte graphique
    let enAttente = [];           // ce qui attend la fin du chargement de three.js
    let actif = false;            // une scène est montrée
    let boucle = null;
    let génération = 0;           // change à chaque réinitialisation : un chargement tardif ne construit rien
    let erreur = null;            // (message) => signale une erreur dans la console
    let ambiante = null;          // la lumière d'origine de la couche (niveau 0)
    const genres = new Map();     // genre -> f(e, outils) : les objets que les bibliothèques savent construire
    let passesEnPlus = [];        // les passes de post-traitement d'une bibliothèque (le halo de lib3d)
    let aprèsRendu = [];          // f(rendu, scène) après chaque image : les vues en plus de lib3d (add_view)
    const dessineAprès = () => aprèsRendu.forEach(f => essaie(() => f(rendu, scène)));

    function installe(o) { options = o; erreur = o.erreur || null; }

    // Les messages sont écrits en français ; options.traduit (fourni par canevas.js) les rend dans
    // la langue du programme. Sans lui, les trous {0}, {1}… sont remplis dans le texte français.
    function T(texte, ...args) {
        if (options && options.traduit) return options.traduit(texte, ...args);
        return String(texte).replace(/\{(\d+)\}/g, (tout, i) => (args[Number(i)] !== undefined ? String(args[Number(i)]) : tout));
    }
    // le nom (français) de la fonction de la bibliothèque qui demande chaque changement : la clé
    // du message, où il est remplacé par le nom de la langue du programme
    const NOMS = { move: 'déplace', rotate: 'tourne', orient: 'oriente_3d', color: 'colore', texture: 'texture',
                   hide: 'cache_objet', show: 'montre_objet', glow: 'lumineux' };

    function charge() {
        if (!chargement) {
            const base = new URL('vendor/three/', document.baseURI).href;
            chargement = Promise.all([import(base + 'three.module.min.js'), import(base + 'OrbitControls.js'),
                                      import(new URL('js/arbres3d.js', document.baseURI).href), import(base + 'RoomEnvironment.js')])
                .then(([t, o, a, r]) => { THREE = t; OrbitControls = o.OrbitControls; Arbres = a; post = { RoomEnvironment: r.RoomEnvironment }; })
                .catch((e) => { chargement = null; throw e; });
        }
        return chargement;
    }

    // fait f tout de suite si three.js est prêt, sinon quand il le sera
    function quand(f) {
        if (THREE && rendu) { essaie(f); return; }
        enAttente.push(f);
    }

    function essaie(f) {
        try { f(); } catch (e) { if (erreur) erreur(T('Erreur dans la 3D : {0}', e.message)); }
    }

    const couleur = (c) => new THREE.Color(options.couleurCSS(c === undefined || c === null ? '#ffffff' : c));
    const degrés = (a) => (Number(a) || 0) * Math.PI / 180;
    const nombre = (x, défaut = 0) => { const n = Number(x); return Number.isFinite(n) ? n : défaut; };

    // ---------- La construction d'un objet, d'après son dictionnaire ----------
    function matériau(e) {
        const m = e.glow ? new THREE.MeshBasicMaterial({ color: couleur(e.color) })
                             : new THREE.MeshStandardMaterial({ color: couleur(e.color), roughness: 0.8, metalness: 0.05 });
        if (e.kind === 'ring') { m.side = THREE.DoubleSide; m.transparent = true; }
        return m;
    }

    function construit(e) {
        let o;
        switch (e.kind) {
            case 'group':
                o = new THREE.Group();
                (e.children || []).forEach(enfant => { const x = construit(enfant); if (x) o.add(x); });
                break;
            case 'cube': {
                const c = nombre(e.side, 1);
                o = new THREE.Mesh(new THREE.BoxGeometry(c, c, c), matériau(e));
                break;
            }
            case 'box':
                o = new THREE.Mesh(new THREE.BoxGeometry(nombre(e.width, 1), nombre(e.height, 1), nombre(e.depth, 1)), matériau(e));
                break;
            case 'sphere': {
                // les facettes suivent la taille : une étoile minuscule n'a pas besoin de 1 500 triangles
                const r = nombre(e.radius, 1), n = Math.max(10, Math.min(48, Math.round(12 + r * 10)));
                o = new THREE.Mesh(new THREE.SphereGeometry(r, n, Math.max(6, Math.round(n * 2 / 3))), matériau(e));
                break;
            }
            case 'cylinder':
                o = new THREE.Mesh(new THREE.CylinderGeometry(nombre(e.radius, 1), nombre(e.radius, 1), nombre(e.height, 1), 48), matériau(e));
                break;
            case 'cone':
                o = new THREE.Mesh(new THREE.ConeGeometry(nombre(e.radius, 1), nombre(e.height, 1), 48), matériau(e));
                break;
            case 'ring': {
                // couché à plat (dans le plan horizontal), comme l'anneau de Saturne
                const ri = nombre(e.inner, 1), re = nombre(e.outer, 2);
                const g = new THREE.RingGeometry(ri, re, 96);
                // une texture d'anneau est une bande : du bord intérieur (à gauche) au bord extérieur
                const pos = g.attributes.position, uv = g.attributes.uv;
                for (let i = 0; i < pos.count; i++) {
                    const r = Math.hypot(pos.getX(i), pos.getY(i));
                    uv.setXY(i, (r - ri) / Math.max(1e-6, re - ri), 0.5);
                }
                g.rotateX(-Math.PI / 2);
                o = new THREE.Mesh(g, matériau(e));
                break;
            }
            case 'tree': {
                // un arbre de js/arbres3d.js, le pied en (x, y, z) ; sa graine vient de sa place (deux
                // chênes voisins diffèrent un peu) ; height : sa hauteur, sinon sa taille réelle en mètres
                const a = Arbres.ARBRES[e.species] ? e.species : 'oak';
                o = Arbres.fabriqueArbre(THREE, a, Math.round(nombre(e.x) * 73 + nombre(e.z) * 151 + nombre(e.y) * 7));
                const h = nombre(e.height, 0);
                if (h > 0) o.scale.setScalar(h / Arbres.ARBRES[a].hauteur);
                break;
            }
            case 'light':
                // decay 0 : l'éclairage ne faiblit pas avec la distance (sinon les planètes lointaines seraient noires)
                o = new THREE.PointLight(couleur(e.color || '#ffffff'), nombre(e.intensity, 2.5), 0, 0);
                break;
            case 'camera':
                // la caméra de la scène : sa position, et le point qu'elle regarde
                caméra.position.set(nombre(e.x), nombre(e.y), nombre(e.z));
                cible.set(nombre(e.vx), nombre(e.vy), nombre(e.vz));
                caméra.lookAt(cible);
                if (contrôles) { contrôles.target.copy(cible); contrôles.update(); }
                objets.set(e.id, caméra);
                return null;
            default: {
                // un genre ajouté par une bibliothèque (lib3d : ajouteGenre)
                const f = genres.get(e.kind);
                if (!f) return null;
                o = f(e, { THREE, matériau, couleur, nombre, degrés, construit });
                if (!o) return null;
                break;
            }
        }
        o.position.set(nombre(e.x), nombre(e.y), nombre(e.z));
        if (e.texture !== undefined) appliqueTexture(o, e.texture);
        o.userData.genre = e.kind;          // pour inspecte (outil inspect_3d de l'IA)
        objets.set(e.id, o);
        return o;
    }

    function appliqueTexture(o, numéroImage) {
        if (!o.material) return;
        let t = textures.get(numéroImage);
        if (!t) {
            const img = options.image(numéroImage);
            if (!img) { if (erreur) erreur(T('texture : l\'image {0} n\'existe pas (utilise le numéro rendu par charge_image)', numéroImage)); return; }
            t = new THREE.Texture(img);
            t.colorSpace = THREE.SRGBColorSpace;
            if (img.complete && img.naturalWidth) t.needsUpdate = true;
            else img.addEventListener('load', () => { t.needsUpdate = true; }, { once: true });
            textures.set(numéroImage, t);
        }
        o.material.map = t;
        o.material.color = new THREE.Color(0xffffff);   // la texture garde ses vraies couleurs
        o.material.needsUpdate = true;
    }

    // ---------- La couche 3D ----------
    // ---------- L'éclairage ----------
    const NIVEAUX = { off: 0, low: 1, medium: 2, high: 3 };
    let jauge = null;             // ce que le programme a demandé : null, 'auto' ou 0 à 3
    let niveau = 0;               // le niveau appliqué
    let lumières = null;          // { groupe, ciel, soleil } : l'éclairage des niveaux 1 à 3
    let deBase = [];              // les lumières d'origine (la couche, les bibliothèques) : visibles au niveau 0
    let cadreImposé = null;       // [x0, z0, x1, z1] : la zone des ombres donnée par une bibliothèque
    let environnement = null, post = null, composeur = null, chargementPost = null;
    // l'environnement donné par une bibliothèque (lib3d, set_environment) : { texture, intensité, hdr } ;
    // il remplace celui des niveaux 1 à 3 et éclaire aussi au niveau 0
    let environnementImposé = null;
    // d'où vient le soleil des niveaux 1 à 3 : de l'ouest et du sud, assez haut (des ombres courtes, vers
    // le nord-est), ou la direction du soleil d'une image d'environnement (soleilVers)
    let versSoleil = null;
    let zoneOmbres = null;        // { cx, cz, r, haut } : ce que les ombres doivent couvrir
    const GRANDE_SCÈNE = 60;      // au-delà de ce rayon, les ombres sont en cascade (ou leur zone suit la caméra)
    // Les ombres en cascade d'une grande scène (CSM de three.js) : trois soleils, chacun avec sa carte d'ombres,
    // pour trois tranches de profondeur devant la caméra ; les ombres sont nettes de près et vont jusqu'à
    // PORTÉE_OMBRES. Chaque matériau éclairé reçoit de quoi choisir sa tranche (prépareCascade).
    const PORTÉE_OMBRES = 260, TRANCHES = 3;
    let cascades = null;          // l'objet CSM, quand les cascades sont en place
    let ClasseCSM = null, chargementCSM = null, clefCascades = '';
    let enCascade = new WeakMap();   // matériau -> { avant, clefAvant } : ce qu'il avait avant les cascades
    let mesure = null;            // auto : { début, images, depuis }

    const estMobile = () => {
        const n = navigator, ua = n.userAgent || '';
        if (n.userAgentData && n.userAgentData.mobile) return true;
        if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
        // l'iPad se présente comme un Mac, mais il a un écran tactile
        return /Macintosh/.test(ua) && n.maxTouchPoints > 1;
    };

    // lighting_gauge(x) : '' si tout va bien, sinon le message d'erreur
    function règleÉclairage(x) {
        const t = String(x).trim().toLowerCase();
        let v = null;
        if (t === 'auto') v = 'auto';
        else if (t in NIVEAUX) v = NIVEAUX[t];
        else if (/^[0-3]$/.test(t)) v = Number(t);
        if (v === null) return T('lighting_gauge : le niveau est "off", "low", "medium", "high" (ou 0 à 3) ou "auto", pas « {0} »', x);
        jauge = v;
        quand(() => appliqueÉclairage(niveauVoulu()));
        return '';
    }
    // pour une bibliothèque (libworld) : son réglage, si le programme n'en a pas choisi
    function éclairageParDéfaut(v) {
        if (jauge !== null) return;
        jauge = v;
        quand(() => appliqueÉclairage(niveauVoulu()));
    }
    const niveauVoulu = () => (jauge === 'auto' ? (estMobile() ? 1 : 3) : (jauge || 0));

    // la zone que couvrent les ombres : celle de la bibliothèque, sinon la scène entière
    function cadreOmbres() {
        if (!lumières) return;
        let x0, z0, x1, z1, haut = 10;
        if (cadreImposé) [x0, z0, x1, z1] = cadreImposé;
        else {
            const b = new THREE.Box3();
            scène.traverse(o => { if (o.isMesh && o.visible) b.expandByObject(o); });
            if (b.isEmpty()) return;
            x0 = b.min.x; z0 = b.min.z; x1 = b.max.x; z1 = b.max.z; haut = b.max.y;
        }
        zoneOmbres = { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, r: Math.max(1, Math.hypot(x1 - x0, z1 - z0) / 2), haut };
        placeOmbres();
    }
    // Le soleil et la zone que couvre sa carte d'ombres. Une petite scène est couverte en entier.
    // Dans une grande scène (un village, un terrain), la carte étalée sur tout donnerait des ombres
    // floues : la zone suit alors la caméra, autour de ce qu'elle regarde, et les ombres restent
    // nettes près du joueur ; plus loin, il n'y en a pas. Elle avance par pas d'un point de la carte,
    // pour que le bord des ombres ne tremble pas quand la caméra bouge.
    function placeOmbres() {
        if (!lumières || !zoneOmbres) return;
        if (cascades) return;        // les trois soleils des cascades remplacent celui-ci
        const s = lumières.soleil, z = zoneOmbres;
        const dir = (versSoleil || new THREE.Vector3(-0.45, 1, 0.55)).clone().normalize();
        const centre = new THREE.Vector3(z.cx, 0, z.cz);
        let r = z.r, haut = z.haut;
        const suit = z.r > GRANDE_SCÈNE && !caméra.isOrthographicCamera;
        if (suit) {
            const loin = Math.max(10, Math.min(60, caméra.position.distanceTo(cible)));
            r = Math.max(30, Math.min(90, loin * 1.5));
            haut = Math.min(haut, 200);
            centre.copy(caméra.position).addScaledVector(caméra.getWorldDirection(new THREE.Vector3()), Math.min(loin, r * 0.7));
            const droite = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
            const dessus = new THREE.Vector3().crossVectors(dir, droite);
            const pas = 2 * r / s.shadow.mapSize.x;
            const a = Math.round(centre.dot(droite) / pas) * pas, b = Math.round(centre.dot(dessus) / pas) * pas, c = centre.dot(dir);
            centre.set(0, 0, 0).addScaledVector(droite, a).addScaledVector(dessus, b).addScaledVector(dir, c);
        }
        const recul = r * 1.6 + haut;
        s.position.copy(centre).addScaledVector(dir, recul);
        s.target.position.copy(centre);
        s.target.updateMatrixWorld();
        const c = s.shadow.camera;
        if (c.right !== r || c.far !== recul + r + haut) {
            c.left = -r; c.right = r; c.top = r; c.bottom = -r;
            c.near = 0.5; c.far = recul + r + haut;
            c.updateProjectionMatrix();
        }
        // une scène immense (un système solaire) : des ombres trop floues pour servir ; une vue de
        // dessus (caméra orthogonale, le plan de libworld) : sans ombres, le plan reste lisible
        s.castShadow = niveau >= 2 && z.r < 3000 && !caméra.isOrthographicCamera;
    }
    // ---------- Les ombres en cascade ----------
    const veutCascades = () => niveau >= 2 && lumières && zoneOmbres && zoneOmbres.r > GRANDE_SCÈNE && zoneOmbres.r < 3000 && caméra && caméra.isPerspectiveCamera;
    const ÉCLAIRÉ = (m) => m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial || m.isMeshToonMaterial;
    // un matériau reçoit les cascades ; ce qu'une bibliothèque avait branché sur son shader (le vent de libworld,
    // les vagues de lib3d) est gardé et passe d'abord
    function prépareCascade(m) {
        if (enCascade.has(m) || !ÉCLAIRÉ(m)) return;
        const avant = m.onBeforeCompile, clefAvant = m.customProgramCacheKey;
        cascades.setupMaterial(m);
        const leur = m.onBeforeCompile;
        m.onBeforeCompile = function (sh, r) { avant.call(this, sh, r); leur.call(this, sh, r); };
        // (la clef du programme : celle d'avant, qui distingue deux shaders modifiés différemment)
        const défaut = clefAvant === THREE.Material.prototype.customProgramCacheKey;
        m.customProgramCacheKey = function () { return (défaut ? avant.toString() : clefAvant.call(this)) + '|cascades'; };
        enCascade.set(m, { avant, clefAvant });
        m.needsUpdate = true;
    }
    function retireCascades() {
        if (!cascades) return;
        const c = cascades;
        cascades = null;
        c.shaders.forEach((sh, m) => {
            const x = enCascade.get(m);
            if (x) { m.onBeforeCompile = x.avant; m.customProgramCacheKey = x.clefAvant; }
            if (m.defines) { delete m.defines.USE_CSM; delete m.defines.CSM_CASCADES; delete m.defines.CSM_FADE; }
            m.needsUpdate = true;
        });
        c.shaders.clear();
        enCascade = new WeakMap();
        c.lights.forEach(l => { if (l.shadow.map) l.shadow.map.dispose(); });
        c.remove();
        if (lumières) lumières.soleil.visible = true;
        placeOmbres();
    }
    // à chaque image des niveaux 2 et 3 : les cascades sont mises, menées ou retirées
    function mèneCascades() {
        if (!veutCascades()) { retireCascades(); return; }
        if (ClasseCSM === false) return;        // le module n'a pas pu être lu : la zone des ombres suit la caméra
        if (!ClasseCSM) {
            if (!chargementCSM) chargementCSM = import(new URL('vendor/three/CSM.js', document.baseURI).href).then(m => { ClasseCSM = m.CSM; }).catch(() => { ClasseCSM = false; });
            return;
        }
        const s = lumières.soleil;
        const versLeSol = (versSoleil || new THREE.Vector3(-0.45, 1, 0.55)).clone().normalize().negate();
        if (!cascades) {
            cascades = new ClasseCSM({ maxFar: PORTÉE_OMBRES, cascades: TRANCHES, mode: 'practical', parent: scène, camera: caméra,
                shadowMapSize: s.shadow.mapSize.x, lightDirection: versLeSol, lightIntensity: s.intensity, lightMargin: 300, lightFar: 1500 });
            cascades.fade = true;
            cascades.lights.forEach((l, i) => {
                // (plus la tranche est lointaine, plus un point de sa carte est grand : la marge suit)
                l.shadow.bias = -0.0004 * (i + 1); l.shadow.normalBias = 0.03 * (1 + i * 2); l.shadow.radius = 3;
                l.userData.genre = 'cascade';
            });
            s.visible = false;
            clefCascades = '';
        }
        const c = cascades;
        c.camera = caméra;
        const clef = [caméra.fov, caméra.aspect, caméra.near, caméra.far, s.shadow.mapSize.x].join(' ');
        if (clef !== clefCascades) {
            clefCascades = clef;
            if (c.shadowMapSize !== s.shadow.mapSize.x) {
                c.shadowMapSize = s.shadow.mapSize.x;
                c.lights.forEach(l => { l.shadow.mapSize.set(c.shadowMapSize, c.shadowMapSize); if (l.shadow.map) { l.shadow.map.dispose(); l.shadow.map = null; } });
            }
            c.updateFrustums();
        }
        c.lightDirection.copy(versLeSol);
        c.lights.forEach(l => { l.intensity = s.intensity; l.color.copy(s.color); });
        // les matériaux arrivés depuis (un modèle lu, un objet ajouté) : sans cela, les trois soleils les éclaireraient tous
        scène.traverse(o => { if (o.material) [].concat(o.material).forEach(prépareCascade); });
        c.update();
    }
    // soleilVers(x, y, z) : la direction d'où vient le soleil (null : celle d'origine)
    function soleilVers(v) {
        versSoleil = v && v.lengthSq() > 0 ? v.clone().normalize() : null;
        placeOmbres();
    }
    // imposeEnvironnement({ texture, intensité, hdr, soleil }) ou null : voir environnementImposé
    function imposeEnvironnement(e) {
        environnementImposé = e || null;
        if (rendu) appliqueEnvironnement();
    }
    function appliqueEnvironnement() {
        const e = environnementImposé;
        if (niveau === 0) {
            scène.environment = e ? e.texture : null;
            // une image à grande dynamique dépasse 1 : ses couleurs sont ramenées dans l'écran
            rendu.toneMapping = passesEnPlus.length ? THREE.ACESFilmicToneMapping : (e && e.hdr ? THREE.NeutralToneMapping : THREE.NoToneMapping);
        } else scène.environment = e ? e.texture : environnement;
        scène.environmentIntensity = e ? e.intensité : 0.45;
        // l'image éclaire déjà de partout : la lumière du ciel des niveaux 1 à 3 ferait double emploi
        if (lumières) {
            lumières.ciel.visible = !e;
            // une image sans soleil (un ciel couvert, un crépuscule, un intérieur) : le soleil des niveaux
            // 1 à 3 s'efface presque, il ne reste que des ombres légères
            lumières.soleil.intensity = e && e.soleil === false ? 0.7 : 3.2;
        }
        scène.traverse(o => [].concat(o.material || []).forEach(m => { m.needsUpdate = true; }));
    }
    function cadreÉclairage(x0, z0, x1, z1) { cadreImposé = [x0, z0, x1, z1]; cadreOmbres(); }
    function lumièresDeBase(...l) { deBase.push(...l); l.forEach(o => { o.visible = niveau === 0; }); }

    // les objets portent et reçoivent les ombres (le verre et l'eau n'en portent pas)
    function marqueOmbres() {
        const avec = niveau >= 2;
        scène.traverse(o => {
            if (!o.isMesh || o.userData.ombresFixées) return;
            const m = [].concat(o.material || [])[0];
            const lumineux = m && m.isMeshBasicMaterial, clair = m && m.transparent && m.opacity < 0.6;
            o.castShadow = avec && !lumineux && !clair;
            o.receiveShadow = avec && !lumineux;
        });
    }

    function appliqueÉclairage(n) {
        if (!rendu) return;
        const avant = niveau;
        niveau = n;
        const mobile = estMobile();
        rendu.setPixelRatio(Math.min(n === 0 ? 2 : (n === 3 ? 2 : (mobile ? 1.5 : 2)), window.devicePixelRatio || 1));
        rendu.setSize(options.largeur(), options.hauteur(), false);
        ambiante.visible = n === 0;
        deBase = deBase.filter(o => o.parent);
        deBase.forEach(o => { o.visible = n === 0; });
        if (n === 0) {
            // avec un halo (lib3d, glow_effect), les couleurs au-delà de 1 doivent être ramenées dans l'écran,
            // sinon le halo étale le blanc partout
            rendu.shadowMap.enabled = false;
            if (lumières) lumières.groupe.visible = false;
        } else {
            rendu.toneMapping = THREE.NeutralToneMapping;
            rendu.toneMappingExposure = 1.0;
            if (!environnement) {
                const pmrem = new THREE.PMREMGenerator(rendu);
                environnement = pmrem.fromScene(new post.RoomEnvironment(), 0.04).texture;
                pmrem.dispose();
            }
            if (!lumières) {
                const groupe = new THREE.Group();
                const ciel = new THREE.HemisphereLight('#dfefff', '#6b5a40', 0.6);
                const soleil = new THREE.DirectionalLight('#fff3dd', 3.2);
                soleil.shadow.bias = -0.0004;
                soleil.shadow.normalBias = 0.03;
                soleil.shadow.radius = 4;
                groupe.add(ciel, soleil, soleil.target);
                scène.add(groupe);
                lumières = { groupe, ciel, soleil };
            }
            lumières.groupe.visible = true;
            rendu.shadowMap.enabled = n >= 2;
            rendu.shadowMap.type = THREE.PCFSoftShadowMap;
            const taille = n === 3 ? 4096 : 2048;
            if (lumières.soleil.shadow.mapSize.x !== taille) {
                lumières.soleil.shadow.mapSize.set(taille, taille);
                if (lumières.soleil.shadow.map) { lumières.soleil.shadow.map.dispose(); lumières.soleil.shadow.map = null; }
            }
            cadreOmbres();
        }
        appliqueEnvironnement();
        marqueOmbres();
        // les matériaux sont recompilés : les ombres et le réglage des couleurs ont changé
        if (avant !== n) scène.traverse(o => [].concat(o.material || []).forEach(m => { m.needsUpdate = true; }));
        if (composeur) { composeur.dispose(); composeur = null; }
        if (n === 3 || passesEnPlus.length) préparePost();
        mesure = jauge === 'auto' && n > 1 ? { début: performance.now(), images: 0, depuis: performance.now() } : null;
    }

    // le niveau 3 : l'occlusion ambiante (GTAO), par le post-traitement de three.js
    function préparePost() {
        if (!post.EffectComposer) {
            if (!chargementPost) {
                const base = new URL('vendor/three/', document.baseURI).href, g = génération;
                chargementPost = Promise.all(['EffectComposer.js', 'RenderPass.js', 'GTAOPass.js', 'OutputPass.js'].map(f => import(base + f)))
                    .then(m => { Object.assign(post, ...m); if (g === génération && (niveau === 3 || passesEnPlus.length)) préparePost(); })
                    .catch(e => { chargementPost = null; if (erreur) erreur(T('Erreur dans la 3D : {0}', e.message)); });
            }
            return;
        }
        const L = options.largeur(), H = options.hauteur();
        // un tampon multi-échantillonné : sans lui, le post-traitement perd l'anticrénelage
        const tampon = new THREE.WebGLRenderTarget(L * rendu.getPixelRatio(), H * rendu.getPixelRatio(), { type: THREE.HalfFloatType, samples: 4 });
        composeur = new post.EffectComposer(rendu, tampon);
        composeur.addPass(new post.RenderPass(scène, caméra));
        if (niveau === 3) ajouteOcclusion(L, H);
        passesEnPlus.forEach(f => { const p = f(L, H, scène, caméra); if (p) composeur.addPass(p); });
        composeur.addPass(new post.OutputPass());
        composeur.setSize(L, H);
        composeur.caméra = caméra;
    }
    function ajouteOcclusion(L, H) {
        const ao = new post.GTAOPass(scène, caméra, L, H);
        ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1.2 });
        ao.blendIntensity = 0.9;
        // l'occlusion ambiante dessine d'abord la scène dans un tampon de normales et de profondeur, où tout est
        // opaque : un sprite (une bouffée de fumée, une flamme) ou une surface transparente qui n'écrit pas la
        // profondeur y deviendrait un rectangle plein, entouré d'une ombre. On les cache pendant cette passe.
        const cacheDeBase = ao.overrideVisibility.bind(ao);
        ao.overrideVisibility = function () {
            cacheDeBase();
            scène.traverse(o => {
                const m = o.material;
                if (o.isSprite || (m && !Array.isArray(m) && m.transparent && m.depthWrite === false)) o.visible = false;
            });
        };
        composeur.addPass(ao);
    }

    // auto : si l'image saccade (moins de 30 images par seconde pendant 2 s), un cran de moins
    function surveille(t) {
        if (!mesure) return;
        if (document.hidden) { mesure.début = t; mesure.images = 0; return; }
        mesure.images++;
        const durée = t - mesure.début;
        if (durée < 2000) return;
        const ips = mesure.images * 1000 / durée;
        mesure.début = t; mesure.images = 0;
        // les premières secondes (le chargement des modèles) ne comptent pas
        if (t - mesure.depuis > 3000 && ips < 30) appliqueÉclairage(niveau - 1);
    }

    function créeLaCouche() {
        const L = options.largeur(), H = options.hauteur();
        couche = document.createElement('canvas');
        couche.className = 'couche-3d';
        options.cadre.insertBefore(couche, options.cadre.firstChild);
        rendu = new THREE.WebGLRenderer({ canvas: couche, antialias: true, preserveDrawingBuffer: true });
        rendu.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
        rendu.setSize(L, H, false);
        // les compteurs (inspect_3d) couvrent toute une image, passes du post-traitement comprises
        rendu.info.autoReset = false;
        scène = new THREE.Scene();
        scène.background = new THREE.Color(0x0b0e2a);
        ambiante = new THREE.AmbientLight(0xffffff, 0.35);
        scène.add(ambiante);
        caméra = new THREE.PerspectiveCamera(50, L / H, 0.1, 5000);
        caméra.position.set(0, 6, 18);
        cible = new THREE.Vector3(0, 0, 0);
        caméra.lookAt(cible);
        let compte = 0, vueOmbres = caméra;
        const image = (t) => {
            boucle = requestAnimationFrame(image);
            if (contrôles) contrôles.update();
            if (niveau === 0 && cascades) retireCascades();
            if (niveau > 0) {
                // les objets ajoutés depuis portent leurs ombres ; sans bibliothèque, la zone des ombres suit la scène
                if (++compte % 30 === 0) { marqueOmbres(); if (!cadreImposé && compte % 120 === 0) cadreOmbres(); }
                // dans une grande scène, la zone des ombres suit la caméra
                // dans une grande scène : les ombres en cascade ; à défaut, la zone des ombres suit la caméra
                if (niveau >= 2 || cascades) mèneCascades();
                if (niveau >= 2 && !cascades && zoneOmbres && zoneOmbres.r > GRANDE_SCÈNE) placeOmbres();
                surveille(t);
            }
            if (vueOmbres !== caméra) { vueOmbres = caméra; cadreOmbres(); }
            if (composeur && composeur.caméra !== caméra) { composeur.dispose(); composeur = null; préparePost(); }
            if (!composeur && passesEnPlus.length && post && post.EffectComposer) préparePost();
            rendu.info.reset();
            if (composeur) composeur.render();
            else rendu.render(scène, caméra);
            dessineAprès();
        };
        boucle = requestAnimationFrame(image);
    }

    // montre_3d(scène) : la scène (un groupe et ses objets, en JSON) devient visible
    function montre(texteJSON) {
        const description = JSON.parse(texteJSON);
        const g = génération;
        actif = true;
        charge().then(() => {
            if (g !== génération) return;
            if (!rendu) créeLaCouche();
            essaie(() => {
                const racine = construit(description);
                if (racine) scène.add(racine);
            });
            essaie(() => appliqueÉclairage(niveauVoulu()));
            const suite = enAttente; enAttente = [];
            suite.forEach(essaie);
        }).catch((e) => { actif = false; if (erreur) erreur(T('La 3D n\'a pas pu démarrer : {0}', e.message)); });
    }

    // une primitive appelée après montre_3d : l'objet s'ajoute à la scène montrée
    function ajoute(parent, texteJSON) {
        const e = JSON.parse(texteJSON);
        quand(() => {
            const o = construit(e);
            const p = objets.get(parent);
            if (o) (p && p.isObject3D && p !== caméra ? p : scène).add(o);
        });
    }

    // déplace, tourne, colore, texture, lumineux, cache_objet, montre_objet
    function change(genre, numéro, a, b, c) {
        quand(() => {
            if (genre === 'lookAt') {
                // la caméra regarde le point (a, b, c)
                cible.set(nombre(a), nombre(b), nombre(c));
                if (contrôles) contrôles.target.copy(cible);
                caméra.lookAt(cible);
                return;
            }
            const o = objets.get(numéro);
            // une clé par fonction (« déplace : il n'y a pas… {0} ») : son nom change avec la langue
            if (!o) { if (erreur) erreur(T((NOMS[genre] || genre) + ' : il n\'y a pas d\'objet 3D numéro {0}', numéro)); return; }
            switch (genre) {
                case 'move':
                    o.position.set(nombre(a), nombre(b), nombre(c));
                    if (o === caméra) caméra.lookAt(cible);
                    break;
                case 'rotate': o.rotation.x += degrés(a); o.rotation.y += degrés(b); o.rotation.z += degrés(c); break;
                case 'orient': o.rotation.set(degrés(a), degrés(b), degrés(c)); break;
                case 'color': if (o.material) o.material.color = couleur(a); else if (o.color) o.color = couleur(a); break;
                case 'texture': appliqueTexture(o, a); break;
                case 'hide': o.visible = false; break;
                case 'show': o.visible = true; break;
                case 'glow':
                    // éclairé par lui-même (le Soleil) : la couleur et la texture sans ombre
                    if (o.material && !o.material.isMeshBasicMaterial) {
                        const m = new THREE.MeshBasicMaterial({ color: o.material.color, map: o.material.map || null, side: o.material.side });
                        o.material.dispose();
                        o.material = m;
                    }
                    break;
            }
        });
    }

    function fond(c) { quand(() => { scène.background = couleur(c); }); }

    // Pour une bibliothèque de l'Atelier (lib/…, voir js/libs.js) : f reçoit three.js, la scène,
    // la caméra (qu'elle peut remplacer par changeCaméra) et le rendu, une fois la couche prête.
    // Elle commence par montre('{"kind":"group","children":[]}'), comme montre_3d.
    function avec(f) {
        quand(() => f({
            THREE, scène, rendu, couche, options,
            caméra: () => caméra,
            // pour lib3d : les objets par leur numéro, le point visé, les contrôles de la caméra libre
            objet: (n) => objets.get(Number(n)),
            enregistre: (n, o) => { o.userData.genre = o.userData.genre || 'copy'; objets.set(Number(n), o); },
            oublie: (n) => objets.delete(Number(n)),
            numéroDe: (o) => { for (const [n, x] of objets) if (x === o) return n; return null; },
            cible: () => cible,
            contrôles: () => contrôles,
            // f(rendu, scène) après chaque image (les vues en plus) ; rend une fonction qui l'enlève
            aprèsChaqueRendu(f) { aprèsRendu.push(f); return () => { aprèsRendu = aprèsRendu.filter(x => x !== f); }; },
            // une passe de post-traitement en plus : f(L, H, scène, caméra) -> passe (le halo)
            ajoutePasse(f) {
                passesEnPlus.push(f);
                if (niveau === 0) rendu.toneMapping = THREE.ACESFilmicToneMapping;
                if (composeur) { composeur.dispose(); composeur = null; }
                préparePost();
            },
            // l'éclairage : le réglage de la bibliothèque (si le programme n'en a pas choisi), la zone
            // des ombres [x0, z0, x1, z1], et ses propres lumières, qui ne servent qu'au niveau 0
            éclairageParDéfaut, cadreÉclairage, lumièresDeBase, niveauÉclairage: () => niveau,
            // une image d'environnement (lib3d) et la direction de son soleil
            imposeEnvironnement, soleilVers,
            changeCaméra(c) {
                caméra = c;
                if (contrôles) { contrôles.dispose(); contrôles = null; }
            },
            // la souris (ou le doigt) fait tourner la caméra autour de ce point ; sans rotation, elle glisse
            contrôlesLibres(point, rotation = true) {
                if (contrôles) contrôles.dispose();
                contrôles = new OrbitControls(caméra, options.élémentÉvénements);
                contrôles.target.copy(point);
                contrôles.enableRotate = rotation;
                contrôles.enableDamping = true;
                if (!rotation) contrôles.screenSpacePanning = true;
                contrôles.update();
            }
        }));
    }

    // caméra_libre() : la souris (ou le doigt) fait tourner la caméra autour de ce qu'elle regarde ; la molette zoome
    function caméraLibre() {
        quand(() => {
            if (contrôles) return;
            contrôles = new OrbitControls(caméra, options.élémentÉvénements);
            contrôles.target.copy(cible);
            contrôles.enableDamping = true;
            contrôles.update();
        });
    }

    // L'objet 3D sous le point (px, py) du canevas (en points du canevas), ou -1
    function objetSous(px, py) {
        if (!rendu || !actif) return -1;
        const L = options.largeur(), H = options.hauteur();
        const souris = new THREE.Vector2(px / L * 2 - 1, -(py / H) * 2 + 1);
        const rayon = new THREE.Raycaster();
        rayon.setFromCamera(souris, caméra);
        const touchés = rayon.intersectObjects(scène.children, true);
        for (const t of touchés) {
            // l'objet touché, ou le premier de ses parents qui a un numéro
            for (let o = t.object; o; o = o.parent) {
                for (const [n, x] of objets) if (x === o) return n;
            }
        }
        return -1;
    }

    // la taille du canevas a changé (canevas(l, h))
    function dimensionne(L, H) {
        if (!rendu) return;
        rendu.setSize(L, H, false);
        if (composeur) composeur.setSize(L, H);
        // une caméra orthogonale (la vue de dessus d'une bibliothèque) sait se recadrer
        if (caméra.userData.recadre) caméra.userData.recadre(L, H);
        else caméra.aspect = L / H;
        caméra.updateProjectionMatrix();
    }

    // Avant chaque exécution : plus de scène, plus de couche 3D
    function réinitialise() {
        génération++;
        actif = false;
        enAttente = [];
        if (boucle) cancelAnimationFrame(boucle);
        boucle = null;
        if (contrôles) contrôles.dispose();
        contrôles = null;
        if (rendu) {
            scène.traverse(o => {
                if (o.geometry) o.geometry.dispose();
                // un matériau, ou une liste (un par face : les murs de libworld)
                [].concat(o.material || []).forEach(m => m.dispose());
            });
            textures.forEach(t => t.dispose());
            rendu.dispose();
            if (couche) couche.remove();
        }
        if (composeur) composeur.dispose();
        if (environnement) environnement.dispose();
        rendu = scène = caméra = couche = cible = ambiante = null;
        jauge = null; niveau = 0; lumières = null; deBase = []; cadreImposé = null;
        environnement = null; composeur = null; mesure = null;
        environnementImposé = null; versSoleil = null; zoneOmbres = null;
        cascades = null; clefCascades = ''; enCascade = new WeakMap();
        objets = new Map();
        textures = new Map();
        passesEnPlus = [];
        aprèsRendu = [];
    }

    // dessine la scène tout de suite, sans attendre l'image suivante (après un saut dans le temps)
    function rends() {
        if (!rendu || !actif) return;
        essaie(() => { if (contrôles) contrôles.update(); rendu.info.reset(); if (composeur) composeur.render(); else rendu.render(scène, caméra); });
        dessineAprès();
    }

    // Pour l'outil inspect_3d de l'IA : la caméra, les objets numérotés (avec leur place dans le
    // monde et à l'écran) et ce que coûte le rendu. Rien n'est changé.
    function inspecte(numéros) {
        if (!rendu || !actif || !THREE) return null;
        const L = options.largeur(), H = options.hauteur();
        const r = (x) => Math.round(x * 100) / 100;
        const v3 = (v) => [r(v.x), r(v.y), r(v.z)];
        caméra.updateMatrixWorld();
        scène.updateMatrixWorld();
        const vue = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(caméra.projectionMatrix, caméra.matrixWorldInverse));
        const cam = { position: v3(caméra.position), looks_at: cible ? v3(cible) : undefined,
            direction: v3(caméra.getWorldDirection(new THREE.Vector3())),
            kind: caméra.isOrthographicCamera ? 'orthographic' : 'perspective',
            fov_degrees: caméra.isPerspectiveCamera ? r(caméra.fov) : undefined, near: r(caméra.near), far: r(caméra.far),
            free_camera: !!contrôles };
        const liste = [];
        const voulus = Array.isArray(numéros) && numéros.length ? new Set(numéros.map(Number)) : null;
        for (const [n, o] of objets) {
            if (o === caméra || (voulus && !voulus.has(Number(n)))) continue;
            let visible = true;
            for (let x = o; x; x = x.parent) if (!x.visible) { visible = false; break; }
            const boîte = new THREE.Box3().setFromObject(o);
            const d = { number: Number(n), kind: o.userData.genre || (o.isGroup ? 'group' : o.type),
                position: v3(o.position), world_position: v3(o.getWorldPosition(new THREE.Vector3())),
                rotation_degrees: [o.rotation.x, o.rotation.y, o.rotation.z].map(a => r(a * 180 / Math.PI)),
                visible };
            if (o.name) d.name = o.name;
            // un modèle GLB de lib3d : ses animations, et celle qui joue
            if (o.userData.glb) { d.model = o.userData.glb.fichier; d.loaded = !!o.userData.glb.prêt; d.animations = o.userData.animations || []; if (o.userData.animation) d.playing = o.userData.animation; }
            if (o.scale.x !== 1 || o.scale.y !== 1 || o.scale.z !== 1) d.scale = v3(o.scale);
            const parent = [...objets].find(([, x]) => x === o.parent);
            if (parent) d.parent = Number(parent[0]);
            if (o.material && o.material.color) d.color = '#' + o.material.color.getHexString();
            if (!boîte.isEmpty()) {
                d.size = v3(boîte.getSize(new THREE.Vector3()));
                d.in_view = vue.intersectsBox(boîte);
                // le rectangle occupé à l'écran (points du canevas), d'après les 8 coins de la boîte
                let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, devant = false;
                for (let i = 0; i < 8; i++) {
                    const p = new THREE.Vector3(i & 1 ? boîte.max.x : boîte.min.x, i & 2 ? boîte.max.y : boîte.min.y, i & 4 ? boîte.max.z : boîte.min.z).project(caméra);
                    if (p.z < 1) devant = true;
                    const sx = (p.x + 1) / 2 * L, sy = (1 - p.y) / 2 * H;
                    x0 = Math.min(x0, sx); y0 = Math.min(y0, sy); x1 = Math.max(x1, sx); y1 = Math.max(y1, sy);
                }
                if (d.in_view && devant) {
                    d.screen_box = [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)];
                    d.fully_on_screen = x0 >= 0 && y0 >= 0 && x1 <= L && y1 <= H;
                }
            }
            liste.push(d);
        }
        const i = rendu.info;
        return { canvas: [L, H], camera: cam, objects: liste, background: scène.background && scène.background.isColor ? '#' + scène.background.getHexString() : undefined,
                 lighting_level: niveau,
                 render: { draw_calls: i.render.calls, triangles: i.render.triangles, geometries: i.memory.geometries, textures: i.memory.textures } };
    }
    // un point du monde → le point du canevas où il apparaît (null s'il est derrière la caméra)
    function projette(x, y, z) {
        if (!rendu || !actif) return null;
        caméra.updateMatrixWorld();
        const p = new THREE.Vector3(nombre(x), nombre(y), nombre(z)).project(caméra);
        if (p.z > 1) return null;
        return [Math.round((p.x + 1) / 2 * options.largeur()), Math.round((1 - p.y) / 2 * options.hauteur())];
    }

    // le canevas de la couche 3D (null s'il n'y en a pas) : preserveDrawingBuffer garde sa dernière image lisible
    return { installe, montre, ajoute, change, fond, caméraLibre, objetSous, dimensionne, réinitialise, avec, règleÉclairage,
             rends, inspecte, projette, actif: () => actif, canevas: () => couche,
             // pour lib3d : un genre d'objet de plus (construit par f(e, outils)), un objet par son numéro
             ajouteGenre: (genre, f) => genres.set(genre, f), prêt: () => !!(THREE && rendu && actif),
             objet: (n) => objets.get(Number(n)) };
})();
