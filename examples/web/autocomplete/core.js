//==========================js/lib/autocomplete/core.js==========================//
// Bibliothèque d'autocomplétion du site cuisine : base commune, sans jQuery ni dépendance.
// Utilisable hors WordPress. Chargée avant select.js et/ou ajax.js.
//
// - Liste ARIA : input role="combobox" + ul role="listbox", aria-expanded, aria-activedescendant.
// - Clavier : flèches haut/bas, Entrée pour choisir, Échap pour fermer (sans fermer le panneau parent).
// - Souris : mousedown (le champ garde le focus) puis clic pour choisir.
// - Affichage uniquement via textContent.
// - Fermeture au blur.
// - normalize() : comparaison sans casse ni accents ; filter() : recherche « contient ».
// - Textes : window.cuisineAcI18n (wp_localize_script sur cuisine-ac-core, inc/scripts.php) ; aucun texte ici.
//   Hors WordPress sans cuisineAcI18n : nombre seul pour le statut, requête entre guillemets droits.
//
// API : window.CuisineAutocomplete.create(input, options) -> { open(items, query), close(), isOpen(), list, input, destroy() }
//   options :
//     list          ul existant à utiliser (sinon créé) ; ses id, classes et attributs sont gardés
//     styled        false : n'ajoute pas les classes cuisine-ac__* (la liste garde le style de la page) ; défaut true
//     loop          false : les flèches s'arrêtent au premier / dernier choix ; défaut true (retour au début)
//     appendTo      élément où insérer la liste créée (défaut : juste après l'input)
//     fixed         true : liste en position fixe calée sous l'input (utile dans un panneau à overflow caché)
//     autoFocus     true : première option active à l'ouverture
//     preventEnter  true : Entrée ne soumet jamais le formulaire depuis ce champ
//     noResultsText texte affiché si aucun résultat (« Aucun résultat pour « … » ») ; null : la liste se ferme
//                   (phrase complète : %s remplacé par le texte cherché, sinon « texte "cherché" »)
//     label         aria-label du champ (sinon celui du <label> existant)
//     onSelect(item)  appelé au choix d'une option (item = { label, ... })
//     onClose()       appelé à la fermeture

(function (root) {
    'use strict';

    const NS = root.CuisineAutocomplete = root.CuisineAutocomplete || {};
    let uid = 0;

    // Textes traduits (domaine theme_cuisine) : resultat / resultats (« %d »), citation (« %s »), et ceux de select.js.
    function t(cle, defaut) {
        const i18n = root.cuisineAcI18n || {};
        return typeof i18n[cle] === 'string' && i18n[cle] !== '' ? i18n[cle] : defaut;
    }

    function normalize(str) {
        return String(str == null ? '' : str)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    // Recherche « contient », insensible à la casse et aux accents.
    function filter(items, term, getText) {
        const q = normalize(term);
        getText = getText || function (it) { return it && it.label != null ? it.label : it; };
        if (!q) return items.slice();
        return items.filter(function (it) {
            return normalize(getText(it)).indexOf(q) !== -1;
        });
    }

    function clear(node) {
        while (node.firstChild) node.removeChild(node.firstChild);
    }

    function create(input, opts) {
        opts = opts || {};
        const id = 'cuisine-ac-' + (++uid);
        const created = !opts.list;
        const list = opts.list || document.createElement('ul');
        if (!list.id) list.id = id + '-list';
        const styled = opts.styled !== false;
        const loop = opts.loop !== false;
        if (styled) list.classList.add('cuisine-ac__list');
        list.setAttribute('role', 'listbox');
        list.hidden = true;
        if (created) {
            if (opts.appendTo) opts.appendTo.appendChild(list);
            else input.insertAdjacentElement('afterend', list);
        }
        if (opts.fixed && styled) list.classList.add('cuisine-ac__list--fixed');

        // Annonce du nombre de résultats pour les lecteurs d'écran.
        const status = document.createElement('span');
        status.className = 'cuisine-ac__status';
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        // Masqué visuellement même sans la feuille de style de la bibliothèque
        status.style.cssText = 'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;';
        list.insertAdjacentElement('afterend', status);

        if (styled) input.classList.add('cuisine-ac__input');
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');
        input.setAttribute('aria-controls', list.id);
        input.setAttribute('autocomplete', 'off');
        if (opts.label) input.setAttribute('aria-label', opts.label);

        const state = { items: [], active: -1 };

        function nodes() {
            return Array.prototype.slice.call(list.querySelectorAll('[role="option"]:not([aria-disabled="true"])'));
        }

        function setActive(index) {
            const all = nodes();
            all.forEach(function (n, i) {
                const on = i === index;
                n.classList.toggle('is-active', on);
                n.setAttribute('aria-selected', on || (state.items[i] && state.items[i].selected) ? 'true' : 'false');
            });
            state.active = index;
            if (index >= 0 && all[index]) {
                input.setAttribute('aria-activedescendant', all[index].id);
                all[index].scrollIntoView({ block: 'nearest' });
            } else {
                input.removeAttribute('aria-activedescendant');
            }
        }

        function place() {
            if (list.hidden) return;
            if (!opts.fixed) {
                if (created && !opts.appendTo) list.style.minWidth = input.offsetWidth + 'px';
                return;
            }
            const r = input.getBoundingClientRect();
            list.style.left = r.left + 'px';
            list.style.minWidth = r.width + 'px';
            const below = window.innerHeight - r.bottom;
            const h = list.offsetHeight;
            if (h > below - 8 && r.top > below) {
                list.style.top = Math.max(4, r.top - h - 4) + 'px';
            } else {
                list.style.top = (r.bottom + 4) + 'px';
            }
        }

        function close() {
            const wasOpen = !list.hidden;
            list.hidden = true;
            clear(list);
            state.items = [];
            state.active = -1;
            input.setAttribute('aria-expanded', 'false');
            input.removeAttribute('aria-activedescendant');
            if (opts.fixed) {
                window.removeEventListener('scroll', place, true);
                window.removeEventListener('resize', place);
            }
            if (wasOpen && opts.onClose) opts.onClose();
        }

        function choose(index) {
            const item = state.items[index];
            if (!item) return;
            close();
            if (opts.onSelect) opts.onSelect(item);
        }

        function open(items, query) {
            clear(list);
            state.items = items || [];
            state.active = -1;
            if (!state.items.length) {
                if (opts.noResultsText == null) {
                    close();
                    status.textContent = '';
                    return;
                }
                const li = document.createElement('li');
                if (styled) li.className = 'cuisine-ac__empty';
                li.setAttribute('role', 'option');
                li.setAttribute('aria-disabled', 'true');
                const q = String(query || '').trim();
                // Phrase complète avec %s (texte cherché) si le texte en contient un ; sinon ancien format « texte "q" ».
                const txt = String(opts.noResultsText);
                li.textContent = txt.indexOf('%s') !== -1
                    ? txt.replace('%s', q)
                    : (q ? txt + ' ' + t('citation', '"%s"').replace('%s', q) : txt);
                list.appendChild(li);
            } else {
                state.items.forEach(function (item, i) {
                    const li = document.createElement('li');
                    if (styled) li.className = 'cuisine-ac__option';
                    li.id = list.id + '-' + i;
                    li.setAttribute('role', 'option');
                    li.setAttribute('aria-selected', item.selected ? 'true' : 'false');
                    li.textContent = item.label;
                    // mousedown : le champ garde le focus (pas de blur avant le clic)
                    li.addEventListener('mousedown', function (e) { e.preventDefault(); });
                    li.addEventListener('click', function () { choose(i); });
                    list.appendChild(li);
                });
            }
            const wasHidden = list.hidden;
            list.hidden = false;
            input.setAttribute('aria-expanded', 'true');
            status.textContent = state.items.length
                ? t(state.items.length > 1 ? 'resultats' : 'resultat', '%d').replace('%d', String(state.items.length))
                : (list.firstChild ? list.firstChild.textContent : '');
            if (opts.fixed && wasHidden) {
                window.addEventListener('scroll', place, true);
                window.addEventListener('resize', place);
            }
            place();
            setActive(opts.autoFocus && state.items.length ? 0 : -1);
        }

        function onKeydown(e) {
            const count = state.items.length;
            if (e.key === 'Enter') {
                if (!list.hidden && state.active >= 0 && state.items[state.active]) {
                    e.preventDefault();
                    choose(state.active);
                } else if (opts.preventEnter) {
                    e.preventDefault();
                }
                return;
            }
            if (list.hidden) return;
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (count) setActive(state.active + 1 >= count ? (loop ? 0 : count - 1) : state.active + 1);
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (count) setActive(loop ? (state.active <= 0 ? count - 1 : state.active - 1) : Math.max(state.active - 1, 0));
            } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation(); // ferme la liste, pas le panneau
                close();
            }
        }

        function onBlur() {
            setTimeout(function () {
                if (document.activeElement !== input) close();
            }, 150);
        }

        input.addEventListener('keydown', onKeydown);
        input.addEventListener('blur', onBlur);

        return {
            input: input,
            list: list,
            open: open,
            close: close,
            isOpen: function () { return !list.hidden; },
            items: function () { return state.items; },
            destroy: function () {
                close();
                input.removeEventListener('keydown', onKeydown);
                input.removeEventListener('blur', onBlur);
                ['role', 'aria-autocomplete', 'aria-expanded', 'aria-controls'].forEach(function (a) { input.removeAttribute(a); });
                if (styled) input.classList.remove('cuisine-ac__input');
                status.remove();
                if (created) list.remove();
            }
        };
    }

    NS.t = t;
    NS.normalize = normalize;
    NS.filter = filter;
    NS.create = create;
})(window);
