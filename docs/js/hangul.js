// =====================================================================
// The Atelier of the Apps (아틀리에) — les noms hangul et LispE
// ---------------------------------------------------------------------
// Le lecteur de LispE accepte un atome écrit tout en hangul (점수, 점수2), mais coupe un
// atome qui mêle hangul et caractères latins ou soulignés : 펜_올리기 est lu « 펜 » puis
// « _올리기 », 공_x est lu « 공 » puis « _x ». En attendant que LispE reconnaisse le hangul
// comme des lettres, tout texte LispE (la bibliothèque, le programme transpilé, les appels
// de rappel) passe par encode() juste avant d'être évalué : chaque nom hangul « mixte » est
// réécrit en ASCII, _h_ suivi du code de chacun de ses caractères sur quatre chiffres
// hexadécimaux (공_x -> _h_acf5005f0078). decode() fait le chemin inverse, pour les
// messages d'erreur et tout texte venu de LispE que l'élève doit lire.
// Le code LispE montré dans le panneau λ LispE n'est pas encodé : il reste lisible.
// =====================================================================

const HangulLispE = (function () {
    const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힣]/;
    // un nom que LispE relit tel quel : hangul seul, éventuellement suivi de chiffres
    const PUR = /^[ᄀ-ᇿ㄰-㆏가-힣]+[0-9]*$/;
    // les caractères qui forment un nom (atome) dans le code produit par le transpileur
    const CAR_NOM = /[A-Za-z0-9_@À-ɏͰ-Ͽᄀ-ᇿ㄰-㆏가-힣]/;

    function encodeNom(nom) {
        if (!HANGUL.test(nom) || PUR.test(nom)) return nom;
        let r = '_h_';
        for (let i = 0; i < nom.length; i++) r += nom.charCodeAt(i).toString(16).padStart(4, '0');
        return r;
    }

    function decodeNom(code) {
        let r = '';
        for (let i = 0; i < code.length; i += 4) r += String.fromCharCode(parseInt(code.slice(i, i + 4), 16));
        return r;
    }

    // Parcourt du texte LispE en laissant intacts les chaînes ("..." avec \ d'échappement,
    // `...` et «...» sans échappement) et les commentaires (; jusqu'à la fin de la ligne)
    function encode(texte) {
        texte = String(texte);
        if (!HANGUL.test(texte)) return texte;
        let r = '';
        let i = 0;
        const n = texte.length;
        while (i < n) {
            const c = texte[i];
            if (c === '"') {
                let j = i + 1;
                while (j < n && texte[j] !== '"') { if (texte[j] === '\\') j++; j++; }
                r += texte.slice(i, j + 1); i = j + 1; continue;
            }
            if (c === '`' || c === '«') {
                const fin = c === '`' ? '`' : '»';
                let j = texte.indexOf(fin, i + 1);
                if (j < 0) j = n - 1;
                r += texte.slice(i, j + 1); i = j + 1; continue;
            }
            if (c === ';') {
                let j = texte.indexOf('\n', i);
                if (j < 0) j = n;
                r += texte.slice(i, j); i = j; continue;
            }
            if (CAR_NOM.test(c)) {
                let j = i + 1;
                while (j < n && CAR_NOM.test(texte[j])) j++;
                r += encodeNom(texte.slice(i, j)); i = j; continue;
            }
            r += c; i++;
        }
        return r;
    }

    function decode(texte) {
        return String(texte).replace(/_h_((?:[0-9a-f]{4})+)/g, (tout, code) => decodeNom(code));
    }

    // actif : mis à vrai par atelier.js ou appli.js quand la langue le demande (traductions.lisp,
    // (hangul true)) ; sinon les appels passent tels quels
    return { encode, decode, encodeNom, actif: false };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = HangulLispE;

// Dans le navigateur, les fonctions d'évaluation de lispe_functions.js sont enrobées : le code
// est encodé à l'entrée, les textes rendus (et les messages d'erreur) sont décodés à la sortie.
// Ce fichier doit donc être chargé APRÈS lispe/lispe_functions.js.
(function () {
    if (typeof window === 'undefined') return;
    const décodeValeur = (v) => {
        if (typeof v === 'string') return HangulLispE.decode(v);
        if (Array.isArray(v)) return v.map(x => typeof x === 'string' ? HangulLispE.decode(x) : x);
        return v;
    };
    const noms = ['callEvalLispE', 'callEvalLispEAsString', 'callEvalLispEAsInt', 'callEvalLispEAsFloat',
        'callEvalLispEToStrings', 'callEvalLispEToInts', 'callEvalLispEToFloats'];
    for (const nom of noms) {
        const brut = window[nom];
        if (typeof brut !== 'function' || brut.__hangul) continue;
        const enrobée = function (idx, code) {
            if (!HangulLispE.actif) return brut(idx, code);
            try { return décodeValeur(brut(idx, HangulLispE.encode(code))); }
            catch (e) {
                if (e && typeof e.message === 'string') { try { e.message = HangulLispE.decode(e.message); } catch (x) { /* rien */ } }
                throw e;
            }
        };
        enrobée.__hangul = true;
        window[nom] = enrobée;
    }
})();
