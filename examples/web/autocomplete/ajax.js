//==========================js/lib/autocomplete/ajax.js==========================//
// Mode « source distante » de la bibliothèque CuisineAutocomplete (dépend de core.js).
// - source(term, { signal }) renvoie une Promise de tableau d'items { label, value, ... }.
//   Fonctionne aussi avec une source locale : term => Promise.resolve(CuisineAutocomplete.filter(items, term)).
// - minLength, délai (debounce), annulation des requêtes périmées (AbortController + numéro de requête).
// - onSelect(item) : si la fonction renvoie false, le champ n'est pas modifié ; sinon il reçoit item.value (ou item.label).
// - onChange(item|null) : au blur, si le texte a changé depuis le focus (item = dernier choix, null si texte libre).
// - onError(err) : erreur de la source (pas appelé pour une requête annulée).
//
// API : CuisineAutocomplete.ajax(input, options) -> { close(), search(term), list, destroy() }
//   options : source (obligatoire), minLength (2), delay (300), onSelect, onChange, onError,
//             list, appendTo, fixed, autoFocus, noResultsText (null : pas de message), label,
//             styled, loop (voir core.js)

(function (root) {
    'use strict';

    const NS = root.CuisineAutocomplete;
    if (!NS || !NS.create) return;

    function ajax(input, opts) {
        if (!input || typeof opts.source !== 'function') return null;
        const minLength = opts.minLength != null ? opts.minLength : 2;
        const delay = opts.delay != null ? opts.delay : 300;

        let timer = null;
        let seq = 0;
        let controller = null;
        let selectedItem = null;
        let valueAtFocus = input.value;

        const ac = NS.create(input, {
            list: opts.list,
            appendTo: opts.appendTo,
            fixed: opts.fixed,
            autoFocus: !!opts.autoFocus,
            noResultsText: opts.noResultsText,
            label: opts.label,
            styled: opts.styled,
            loop: opts.loop,
            onSelect: function (item) {
                selectedItem = item;
                const keep = opts.onSelect ? opts.onSelect(item) : undefined;
                if (keep !== false) input.value = item.value != null ? item.value : item.label;
            }
        });

        function cancel() {
            clearTimeout(timer);
            if (controller) controller.abort();
            controller = null;
        }

        function search(term) {
            cancel();
            const my = ++seq;
            selectedItem = null;
            controller = typeof AbortController === 'function' ? new AbortController() : null;
            let p;
            try {
                p = Promise.resolve(opts.source(term, { signal: controller ? controller.signal : undefined }));
            } catch (err) {
                p = Promise.reject(err);
            }
            p.then(function (items) {
                if (my !== seq) return; // réponse périmée
                ac.open(Array.isArray(items) ? items : [], term);
            }).catch(function (err) {
                if (my !== seq || (err && err.name === 'AbortError')) return;
                ac.close();
                if (opts.onError) opts.onError(err);
            });
        }

        function onInput() {
            const term = input.value.trim();
            clearTimeout(timer);
            if (term.length < minLength) {
                cancel();
                seq++;
                ac.close();
                return;
            }
            timer = setTimeout(function () { search(term); }, delay);
        }

        function onFocus() { valueAtFocus = input.value; }

        function onBlur() {
            setTimeout(function () {
                if (document.activeElement === input) return;
                if (input.value !== valueAtFocus) {
                    valueAtFocus = input.value;
                    if (opts.onChange) opts.onChange(selectedItem);
                }
            }, 160);
        }

        input.addEventListener('input', onInput);
        input.addEventListener('focus', onFocus);
        input.addEventListener('blur', onBlur);

        return {
            list: ac.list,
            close: ac.close,
            search: search,
            destroy: function () {
                cancel();
                input.removeEventListener('input', onInput);
                input.removeEventListener('focus', onFocus);
                input.removeEventListener('blur', onBlur);
                ac.destroy();
            }
        };
    }

    NS.ajax = ajax;
})(window);
