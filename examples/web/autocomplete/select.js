//==========================js/lib/autocomplete/select.js==========================//
// Mode « options d'un <select> » de la bibliothèque CuisineAutocomplete (dépend de core.js).
// - Le <select> natif reste la source de vérité : masqué, toujours dans le formulaire (même name).
// - Recherche « contient », sans casse ni accents, sur les <option> présentes (pas d'AJAX).
// - Multiple : tags supprimables (+ Retour arrière sur champ vide). Simple : un seul choix.
// - Un changement de valeur émet un 'change' natif (bubbles) sur le <select>.
// - Pas de jQuery : un .trigger('change') jQuery n'appelle pas les écouteurs natifs ;
//   l'appelant qui change la valeur sans événement natif appelle CuisineAutocomplete.refresh(select).
//
// API : CuisineAutocomplete.select(select, options) -> instance
//       CuisineAutocomplete.refresh(select)
//       CuisineAutocomplete.autoSelect(selecteur, options)  (selects présents + ajoutés plus tard)
//   options : placeholder, noResultsText, label, maxResults (défaut 200)
// Libellé affiché : attribut label de l'<option> s'il existe (ex. chemin « Parent › Terme »), sinon son texte ;
// la recherche porte sur le texte de l'option. Textes par défaut : window.cuisineAcI18n (CuisineAutocomplete.t).

(function (root) {
    'use strict';

    const NS = root.CuisineAutocomplete;
    if (!NS || !NS.create) return;

    const instances = new WeakMap();
    const t = NS.t || function (cle, defaut) { return defaut; };

    // Libellé affiché d'une option : attribut label, sinon texte.
    function libelle(opt) {
        return opt.label || opt.textContent;
    }

    function guessLabel(select) {
        const aria = select.getAttribute('aria-label');
        if (aria) return aria;
        if (select.id) {
            const lab = document.querySelector('label[for="' + select.id + '"]');
            if (lab && lab.textContent.trim()) return lab.textContent.trim();
        }
        const row = select.closest('tr');
        const th = row ? row.querySelector('th') : null;
        if (th && th.textContent.trim()) return th.textContent.trim();
        return select.multiple ? t('selectionMultiple', '') : t('choix', '');
    }

    function enhance(select, opts) {
        if (!select || select.tagName !== 'SELECT') return null;
        if (instances.has(select)) {
            instances.get(select).render();
            return instances.get(select);
        }
        opts = opts || {};
        const multiple = select.multiple;
        const placeholder = opts.placeholder || (multiple ? t('placeholderMultiple', '') : t('placeholder', ''));
        const max = opts.maxResults || 200;

        const wrap = document.createElement('div');
        wrap.className = 'cuisine-ac cuisine-ac--select ' + (multiple ? 'cuisine-ac--multiple' : 'cuisine-ac--single');

        let tags = null;
        if (multiple) {
            tags = document.createElement('ul');
            tags.className = 'cuisine-ac__tags';
            wrap.appendChild(tags);
        }
        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = placeholder;
        wrap.appendChild(input);

        // Le select natif est masqué mais reste dans le formulaire (soumis normalement).
        select.style.display = 'none';
        select.setAttribute('aria-hidden', 'true');
        select.tabIndex = -1;
        select.insertAdjacentElement('afterend', wrap);

        const ac = NS.create(input, {
            appendTo: wrap,
            autoFocus: true,
            preventEnter: true,
            noResultsText: opts.noResultsText || t('aucunResultat', ''),
            label: opts.label || guessLabel(select),
            onSelect: function (item) { choose(item.option); }
        });
        if (multiple) ac.list.setAttribute('aria-multiselectable', 'true');

        function emitChange() {
            select.dispatchEvent(new Event('change', { bubbles: true }));
        }

        function currentText() {
            const opt = select.options[select.selectedIndex];
            return (opt && opt.value !== '') ? libelle(opt) : '';
        }

        function renderSelection() {
            if (multiple) {
                while (tags.firstChild) tags.removeChild(tags.firstChild);
                Array.prototype.forEach.call(select.selectedOptions, function (opt) {
                    if (opt.value === '') return;
                    const li = document.createElement('li');
                    li.className = 'cuisine-ac__tag';
                    const span = document.createElement('span');
                    span.textContent = libelle(opt);
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'cuisine-ac__tag-remove';
                    btn.textContent = '×';
                    btn.setAttribute('aria-label', t('retirer', '%s').replace('%s', libelle(opt).trim()));
                    btn.addEventListener('click', function () {
                        opt.selected = false;
                        emitChange();
                        input.focus();
                    });
                    li.appendChild(span);
                    li.appendChild(btn);
                    tags.appendChild(li);
                });
                input.placeholder = select.selectedOptions.length ? '' : placeholder;
            } else if (document.activeElement !== input) {
                input.value = currentText();
            }
        }

        function search() {
            let q = input.value;
            if (!multiple && q === currentText()) q = '';
            const opts = Array.prototype.filter.call(select.options, function (o) {
                return o.value !== '' && !o.disabled && !(multiple && o.selected);
            });
            const items = NS.filter(opts, q, function (o) { return o.textContent; })
                .slice(0, max)
                .map(function (o) { return { label: libelle(o), value: o.value, option: o, selected: o.selected }; });
            ac.open(items, input.value);
        }

        function choose(opt) {
            if (multiple) {
                opt.selected = true;
                input.value = '';
                emitChange();
                search();
            } else {
                select.value = opt.value;
                input.value = libelle(opt);
                emitChange();
            }
        }

        function restoreSingle() {
            if (multiple) return;
            if (input.value.trim() === '' && select.value !== '') {
                select.value = '';
                emitChange();
            }
            input.value = currentText();
        }

        input.addEventListener('focus', function () {
            if (!multiple) input.select();
            search();
        });
        input.addEventListener('input', search);
        input.addEventListener('blur', function () {
            setTimeout(function () {
                if (document.activeElement !== input) restoreSingle();
            }, 160);
        });
        input.addEventListener('keydown', function (e) {
            if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !ac.isOpen()) {
                e.preventDefault();
                search();
            } else if (e.key === 'Escape') {
                if (multiple) input.value = '';
                else restoreSingle();
            } else if (e.key === 'Backspace' && multiple && input.value === '' && select.selectedOptions.length) {
                select.selectedOptions[select.selectedOptions.length - 1].selected = false;
                emitChange();
                if (ac.isOpen()) search();
            }
        });
        wrap.addEventListener('mousedown', function (e) {
            if (e.target === wrap || e.target === tags) {
                e.preventDefault();
                input.focus();
            }
        });

        const inst = {
            select: select,
            wrap: wrap,
            input: input,
            list: ac.list,
            render: function () {
                renderSelection();
                if (ac.isOpen()) search();
            }
        };
        instances.set(select, inst);

        // Synchronisation depuis le select (change natif, options ajoutées / retirées).
        select.addEventListener('change', inst.render);
        new MutationObserver(inst.render).observe(select, { childList: true, subtree: true });

        renderSelection();
        return inst;
    }

    function refresh(select) {
        if (select && select.jquery) select = select[0]; // accepte aussi un objet jQuery, sans en dépendre
        const inst = select ? instances.get(select) : null;
        if (inst) inst.render();
    }

    function autoSelect(selector, opts) {
        document.querySelectorAll(selector).forEach(function (s) { enhance(s, opts); });
        new MutationObserver(function (mutations) {
            mutations.forEach(function (m) {
                m.addedNodes.forEach(function (node) {
                    if (node.nodeType !== 1) return;
                    if (node.matches(selector)) enhance(node, opts);
                    node.querySelectorAll(selector).forEach(function (s) { enhance(s, opts); });
                });
            });
        }).observe(document.body, { childList: true, subtree: true });
    }

    NS.select = enhance;
    NS.refresh = refresh;
    NS.autoSelect = autoSelect;
})(window);
