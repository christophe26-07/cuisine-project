//==========================js/lib/autocomplete/address.js==========================//
// Code postal + ville + adresse, commun à l'inscription, Mon compte et Mes points de vente (dépend de ajax.js).
// Comportement repris de Mes points de vente (js/vendeur-points-vente.js) :
// - Code postal : suggestions (get_postal_codes_autocomplete, 2 caractères, 300 ms) ; 5 chiffres tapés :
//   villes chargées sans attendre le clic ; code postal modifié : ville et adresse à refaire.
// - Ville : <select> rempli par get_cities_by_postal_code (new Option, pas de HTML), commune du choix
//   pré-sélectionnée (sans casse ni accents) ou la seule ville du code postal.
// - Adresse : seul appel à l'API BAN (ban_search_adresse, 3 caractères, 400 ms, q + postcode), jamais sans
//   code postal ; résultats filtrés par la ville choisie (sinon les 5 premiers) ; au choix : props.name.
//   Champ désactivé tant qu'il n'y a pas de code postal. Pas de banNonce ou pas de champ adresse : pas de BAN.
// - isActive() faux (autre pays) : rien n'est appelé, l'adresse reste un champ libre.
//
// API : CuisineAutocomplete.address(options) -> { reset(), refresh(), setPostal(cp, ville), close(), postalCode() }
//   options : ajaxurl, postalCodesNonce, citiesNonce, banNonce,
//             postal (input), city (select), hiddenPostal (input caché, optionnel), address (input, optionnel),
//             postalList / addressList (ul existants, gardent le style de la page : styled false),
//             cityPlaceholder (« Choisissez une ville »), isActive() (défaut : toujours actif),
//             onError(message), onPostalSelect(item), onCitiesLoaded(villes, villeChoisie),
//             onAddressSelect(feature), onReset()
//   reset()      : vide le code postal courant, la ville et l'adresse (adresse désactivée)
//   refresh()    : relit le code postal du champ (ex. après changement de pays) sans rien vider
//   setPostal()  : code postal connu (ex. formulaire prérempli) : villes rechargées, adresse gardée

(function (root) {
    'use strict';

    const NS = root.CuisineAutocomplete;
    if (!NS || !NS.ajax) return;

    // Comparaison des communes : sans casse, accents, apostrophes ni tirets
    function normalizeCity(str) {
        return NS.normalize(str).replace(/['’\-]/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function address(opts) {
        const postal = opts.postal;
        const city = opts.city;
        if (!postal || !city || !opts.ajaxurl) return null;
        const hidden = opts.hiddenPostal || null;
        const addr = opts.address || null;
        const placeholder = opts.cityPlaceholder || 'Choisissez une ville';
        const isActive = typeof opts.isActive === 'function' ? opts.isActive : function () { return true; };
        let current = '';
        let addressCombo = null;

        function call(fn) {
            if (typeof fn === 'function') fn.apply(null, Array.prototype.slice.call(arguments, 1));
        }

        // POST admin-ajax ; « -1 » (nonce refusé) ou « 0 » de WordPress : échec
        function post(params, signal) {
            return fetch(opts.ajaxurl, {
                method: 'POST',
                credentials: 'same-origin',
                body: new URLSearchParams(params),
                signal: signal
            }).then(function (res) {
                return res.text();
            }).then(function (text) {
                try {
                    const json = JSON.parse(text.trim());
                    if (json && typeof json === 'object' && 'success' in json) return json;
                } catch (e) { /* réponse non JSON */ }
                return { success: false, data: null };
            });
        }

        function setCurrent(cp) {
            current = cp;
            if (hidden) hidden.value = cp;
        }

        function lockAddress() {
            if (addr) addr.disabled = isActive() && !current;
        }

        function emptyCity() {
            while (city.firstChild) city.removeChild(city.firstChild);
            city.add(new Option(placeholder, ''));
        }

        function resetCityAndAddress() {
            emptyCity();
            city.disabled = true;
            if (addr) {
                addr.value = '';
                lockAddress();
            }
            if (addressCombo) addressCombo.close();
            call(opts.onReset);
        }

        function loadCities(cp, preferred) {
            post({ action: 'get_cities_by_postal_code', postal_code: cp, nonce: opts.citiesNonce })
                .then(function (res) {
                    if (cp !== current) return; // code postal changé entre-temps
                    emptyCity();
                    if (!res.success || !Array.isArray(res.data)) {
                        call(opts.onError, (res.data && res.data.message) || 'Aucun code postal trouvé.');
                        return;
                    }
                    const prefNorm = normalizeCity(preferred);
                    let selected = '';
                    res.data.forEach(function (name) {
                        const on = prefNorm ? normalizeCity(name) === prefNorm : res.data.length === 1;
                        if (on) selected = name;
                        city.add(new Option(name, name, on, on));
                    });
                    city.disabled = false;
                    if (addr) addr.disabled = false;
                    call(opts.onCitiesLoaded, res.data, selected);
                })
                .catch(function () {
                    if (cp === current) call(opts.onError, 'Erreur serveur. Réessayez.');
                });
        }

        function listOptions(list) {
            return list ? { list: list, styled: false, loop: false } : {};
        }

        // ---------- Code postal ----------
        const postalCombo = NS.ajax(postal, Object.assign(listOptions(opts.postalList), {
            minLength: 2,
            delay: 300,
            source: function (term, ctx) {
                if (!isActive()) return Promise.resolve([]);
                return post({ action: 'get_postal_codes_autocomplete', term: term, nonce: opts.postalCodesNonce }, ctx.signal)
                    .then(function (res) {
                        if (!res.success || !Array.isArray(res.data)) {
                            call(opts.onError, 'Aucun code postal trouvé.');
                            return [];
                        }
                        return res.data.map(function (item) {
                            return {
                                label: item.code_postal + ' – ' + item.nom_de_la_commune,
                                value: item.code_postal,
                                city: item.nom_de_la_commune,
                                latitude: item.latitude,
                                longitude: item.longitude
                            };
                        });
                    });
            },
            onError: function () { call(opts.onError, 'Erreur serveur. Réessayez.'); },
            onSelect: function (item) {
                const cp = String(item.value);
                postal.value = cp;
                if (cp !== current && current) resetCityAndAddress();
                setCurrent(cp);
                loadCities(cp, item.city);
                call(opts.onPostalSelect, item);
                return false;
            }
        }));

        postal.addEventListener('input', function () {
            if (!isActive()) return;
            const term = postal.value.trim();
            // Code postal modifié : ville et adresse à refaire
            if (current && term !== current) {
                setCurrent('');
                resetCityAndAddress();
            }
            // 5 chiffres tapés : villes chargées sans attendre le clic
            if (/^\d{5}$/.test(term) && term !== current) {
                setCurrent(term);
                loadCities(term, '');
            }
        });

        // ---------- Adresse (BAN) ----------
        if (addr && opts.banNonce) {
            addressCombo = NS.ajax(addr, Object.assign(listOptions(opts.addressList), {
                minLength: 3,
                delay: 400,
                source: function (q, ctx) {
                    if (!isActive() || !current) return Promise.resolve([]);
                    const villeNorm = normalizeCity(city.value);
                    return post({ action: 'ban_search_adresse', q: q, postcode: current, nonce: opts.banNonce }, ctx.signal)
                        .then(function (res) {
                            const features = res.success && res.data && Array.isArray(res.data.features) ? res.data.features : [];
                            if (!features.length) return [];
                            const filtered = features.filter(function (feat) {
                                if (!villeNorm) return true;
                                const props = feat.properties || {};
                                const cityNorm = normalizeCity(props.city);
                                const labelNorm = normalizeCity(props.label);
                                return cityNorm.includes(villeNorm) || villeNorm.includes(cityNorm) || labelNorm.includes(villeNorm);
                            });
                            const results = filtered.length ? filtered : features.slice(0, 5);
                            return results.map(function (feat) {
                                return { label: (feat.properties && feat.properties.label) || '', feature: feat };
                            });
                        });
                },
                onSelect: function (item) {
                    const feat = item.feature;
                    const props = feat.properties || {};
                    addr.value = props.name || props.label || '';
                    if (props.postcode) {
                        postal.value = props.postcode;
                        setCurrent(props.postcode);
                    }
                    if (props.city) {
                        const cityNorm = normalizeCity(props.city);
                        const match = Array.prototype.find.call(city.options, function (o) {
                            return o.value && normalizeCity(o.value) === cityNorm;
                        });
                        if (match) city.value = match.value;
                    }
                    call(opts.onAddressSelect, feat);
                    return false;
                }
            }));
        }

        // Au chargement : code postal déjà enregistré gardé, adresse non vidée
        function refresh() {
            const term = postal.value.trim();
            setCurrent(isActive() && /^\d{5}$/.test(term) ? term : '');
            lockAddress();
        }
        refresh();

        return {
            reset: function () {
                setCurrent('');
                if (postalCombo) postalCombo.close();
                resetCityAndAddress();
            },
            refresh: refresh,
            setPostal: function (cp, preferred) {
                cp = String(cp || '').trim();
                postal.value = cp;
                setCurrent(/^\d{5}$/.test(cp) ? cp : '');
                if (!current) return;
                if (addr) addr.disabled = false;
                loadCities(cp, preferred || '');
            },
            close: function () {
                if (postalCombo) postalCombo.close();
                if (addressCombo) addressCombo.close();
            },
            postalCode: function () { return current; }
        };
    }

    NS.address = address;
})(window);
